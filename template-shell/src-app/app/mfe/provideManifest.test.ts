import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MfManifest } from '@gears-frontx/react/mfe';

/**
 * The host serves manifests on demand: bootstrap registers the records'
 * entries and no manifest, and the MFE handler asks `provideManifest` for the
 * manifest that serves an entry the first time that entry loads. The provider
 * fetches the address the entry's package record names, as served and bare.
 * These cases run the real handler and the real type system; only the network
 * is stubbed.
 */

const ENTRY_TYPE = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~';
const MANIFEST_TYPE = 'gts.frontx.mfes.mfe.mf_manifest.v1~';
const entryId = (name: string) => `${ENTRY_TYPE}frontx.ondemand.mfe.${name}.v1`;
const manifestId = (name: string) => `${MANIFEST_TYPE}frontx.ondemand.mfe.${name}.v1`;

const ALPHA_URL = 'mfe/alpha/mfe-manifest.json';
const BETA_URL = 'https://cdn.example/beta/mfe-manifest.json';

/** The extra entry of the alpha package: two entries share its manifest. */
const alphaExtraEntry = entryId('alphaextra');

/** The bare manifest a package serves: no wrapper keys, its own `publicPath`. */
function bareManifest(name: string): MfManifest {
  return {
    id: manifestId(name),
    metaData: { publicPath: `http://localhost:3999/${name}/`, sharedBase: 'shared/' },
    exposes: { './screen': { entries: [entryId(name)], module: `assets/${name}.js`, css: [] } },
    units: [],
    lists: { './screen': { units: [], ownChunks: [] } },
  };
}

/** One package record: its entries and the address that serves its manifest, and no manifest. */
function record(name: string, manifestUrl: string, extraEntries: string[] = []) {
  const entry = (id: string) => ({ id, requiredProperties: [], actions: [], domainActions: [] });
  return {
    manifestUrl,
    entries: [entry(entryId(name)), ...extraEntries.map(entry)],
    extensions: [],
  };
}

/** The manifest instances a store holds: the type's own schema id also matches the query. */
const manifestsOf = (store: { query(pattern: string): string[] }): string[] =>
  store.query(`${MANIFEST_TYPE}*`).filter((id) => id !== MANIFEST_TYPE);

describe('the shell serves manifests on demand', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  /** Each request's address, in order. */
  let requests: string[];
  /** What each manifest address answers; a case replaces an answer to make it fail. */
  let manifestAnswers: Map<string, () => Response | Promise<Response>>;
  let bootRecords: unknown[];

  beforeEach(() => {
    vi.resetModules();
    requests = [];
    bootRecords = [record('alpha', ALPHA_URL, [alphaExtraEntry]), record('beta', BETA_URL)];
    manifestAnswers = new Map([
      [`/${ALPHA_URL}`, () => new Response(JSON.stringify(bareManifest('alpha')))],
      [BETA_URL, () => new Response(JSON.stringify(bareManifest('beta')))],
    ]);
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith('/generated-packages.json')) return new Response(JSON.stringify(bootRecords));
      if (url.includes('generated-menu-icons.json')) return new Response('{}');
      for (const [address, answer] of manifestAnswers) {
        if (url.endsWith(address)) return answer();
      }
      // The entry's own chunk: not served, the case only watches the manifest step.
      return new Response('', { status: 404 });
    });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** A real app whose handler is built as `main.tsx` builds it, the provider wrapped in a spy. */
  async function build() {
    const react = await import('@gears-frontx/react');
    const mfe = await import('@gears-frontx/react/mfe');
    const { gtsPlugin } = await import('@gears-frontx/gts-plugin');
    const { FRONTX_MFE_ENTRY_MF, FRONTX_MFE_MANIFEST_MF } = await import('../../../src/index');
    const bootstrap = await import('./bootstrap');
    const provider = vi.fn(bootstrap.provideManifest);
    const handler = new mfe.MfeHandlerMF(FRONTX_MFE_ENTRY_MF, FRONTX_MFE_MANIFEST_MF, { provideManifest: provider, errorsHandlingStrategy: new mfe.TransientRetryErrorsHandlingStrategy() });
    const app = react
      .createFrontX()
      .useAll(react.presets.full())
      .use(mfe.microfrontends({ typeSystem: gtsPlugin, mfeHandlers: [handler] }))
      .build();
    const registry = app.mfeRegistry!;
    const bootFileAddress = bootstrap.bootFileUrl(import.meta.env.BASE_URL, import.meta.url);
    return { app, registry, provider, handler, bootstrapMFE: bootstrap.bootstrapMFE, provideManifest: bootstrap.provideManifest, gtsPlugin, bootFileAddress };
  }

  /** The requests that asked for a manifest. */
  const manifestRequests = () => requests.filter((url) => url.endsWith('mfe-manifest.json'));

  it('registers the entries at boot and no manifest, and asks for none', async () => {
    const { app, registry, provider, bootstrapMFE, gtsPlugin } = await build();
    const registered = vi.spyOn(registry.typeSystem, 'register');

    await bootstrapMFE(app, []);

    const ids = registered.mock.calls.map(([instance]) => (instance as { id: string }).id);
    expect(ids).toEqual([entryId('alpha'), alphaExtraEntry, entryId('beta')]);
    expect(ids.some((id) => id.startsWith(MANIFEST_TYPE))).toBe(false);
    expect(manifestsOf(gtsPlugin)).toEqual([]);
    expect(provider).not.toHaveBeenCalled();
    expect(manifestRequests()).toEqual([]);
  });

  it('is asked once per entry, however often the entry loads again', async () => {
    const { app, provider, handler, bootstrapMFE, gtsPlugin } = await build();
    await bootstrapMFE(app, []);
    const entryOf = (name: string) => gtsPlugin.getSchema(entryId(name)) as never;

    const loads = ['alpha', 'alpha', 'beta', 'beta', 'alpha'];
    for (const [index, name] of loads.entries()) {
      // The chunk is not served, so every load fails after its manifest step.
      // The handler waits between attempts to fetch it; the clock is faked so the case does not.
      vi.useFakeTimers({ toFake: ['setTimeout'] });
      const load = handler.load(entryOf(name), `ext.${name}.${index}`).then(
        () => 'loaded',
        () => 'failed',
      );
      await vi.runAllTimersAsync();
      vi.useRealTimers();
      await expect(load).resolves.toBe('failed');
    }

    expect(provider.mock.calls.map(([id]) => id)).toEqual([entryId('alpha'), entryId('beta')]);
    // The handler registered what the provider returned.
    expect(manifestsOf(gtsPlugin).sort()).toEqual([manifestId('alpha'), manifestId('beta')]);
  });

  it('finds the record whose entries include the entry and fetches that record\'s manifestUrl', async () => {
    const { app, provideManifest, bootstrapMFE, bootFileAddress } = await build();
    await bootstrapMFE(app, []);

    const beta = await provideManifest(entryId('beta'));
    const alpha = await provideManifest(alphaExtraEntry);

    expect(beta.id).toBe(manifestId('beta'));
    expect(alpha.id).toBe(manifestId('alpha'));
    expect(manifestRequests()).toEqual([BETA_URL, new URL(ALPHA_URL, bootFileAddress).href]);
  });

  it('resolves a relative manifestUrl against the boot file address and keeps an absolute one as it is', async () => {
    const { app, provideManifest, bootstrapMFE, bootFileAddress } = await build();
    await bootstrapMFE(app, []);

    await provideManifest(entryId('alpha'));
    await provideManifest(entryId('beta'));

    expect(manifestRequests()).toEqual([new URL(ALPHA_URL, bootFileAddress).href, BETA_URL]);
    expect(new URL(ALPHA_URL, bootFileAddress).href).not.toBe(ALPHA_URL);
  });

  it('rejects an entry no record lists, naming the entry, and makes no request', async () => {
    const { app, provideManifest, bootstrapMFE } = await build();
    await bootstrapMFE(app, []);
    const before = requests.length;

    await expect(provideManifest(entryId('gamma'))).rejects.toThrow(new RegExp(entryId('gamma')));

    expect(requests).toHaveLength(before);
  });

  it('starts the manifest fetch synchronously inside the call, with high priority and revalidation', async () => {
    const { app, provideManifest, bootstrapMFE, bootFileAddress } = await build();
    await bootstrapMFE(app, []);
    fetchSpy.mockClear();

    const pending = provideManifest(entryId('alpha'));

    // No await has happened: the request is already out.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(new URL(ALPHA_URL, bootFileAddress).href, {
      priority: 'high',
      cache: 'no-cache',
      signal: expect.any(AbortSignal),
    });
    await pending;
  });

  it('hands the runtime the bare manifest exactly as served', async () => {
    const { app, provideManifest, bootstrapMFE } = await build();
    await bootstrapMFE(app, []);

    const handed = await provideManifest(entryId('alpha'));

    // Same keys, same values: no unwrapping, no field added or removed, no publicPath rewrite.
    expect(handed).toStrictEqual(bareManifest('alpha'));
  });

  it('shares one in-flight fetch between concurrent calls for the entries of one package', async () => {
    const { app, provideManifest, bootstrapMFE } = await build();
    await bootstrapMFE(app, []);
    let release: (response: Response) => void = () => undefined;
    manifestAnswers.set(`/${ALPHA_URL}`, () => new Promise<Response>((resolve) => { release = resolve; }));

    const first = provideManifest(entryId('alpha'));
    const second = provideManifest(alphaExtraEntry);
    expect(first).toBe(second);
    release(new Response(JSON.stringify(bareManifest('alpha'))));

    expect(await first).toStrictEqual(await second);
    expect(manifestRequests()).toHaveLength(1);
  });

  it('keeps no manifest after resolution: the next call fetches again', async () => {
    const { app, provideManifest, bootstrapMFE } = await build();
    await bootstrapMFE(app, []);

    await provideManifest(entryId('alpha'));
    await provideManifest(entryId('alpha'));

    expect(manifestRequests()).toHaveLength(2);
  });

  it.each([
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch')), /Failed to fetch/],
    ['a non-2xx answer', () => new Response('nope', { status: 503, statusText: 'Unavailable' }), /503 Unavailable/],
    ['a body that is not JSON', () => new Response('<html>'), /JSON/],
  ])('rejects on %s naming the package and the address, retries nothing, and the next call fetches again', async (_name, answer, reason) => {
    const { app, provideManifest, bootstrapMFE, bootFileAddress } = await build();
    await bootstrapMFE(app, []);
    const address = new URL(ALPHA_URL, bootFileAddress).href;
    manifestAnswers.set(`/${ALPHA_URL}`, answer);

    const failure = await provideManifest(entryId('alpha')).then(
      () => undefined,
      (error: unknown) => error as Error,
    );

    expect(failure?.message).toContain(ALPHA_URL);
    expect(failure?.message).toContain(address);
    expect(failure?.message).toMatch(reason);
    // One request, no shell retry.
    expect(manifestRequests()).toHaveLength(1);

    // The failed fetch was dropped: the next call asks again and can succeed.
    manifestAnswers.set(`/${ALPHA_URL}`, () => new Response(JSON.stringify(bareManifest('alpha'))));
    await expect(provideManifest(entryId('alpha'))).resolves.toStrictEqual(bareManifest('alpha'));
    expect(manifestRequests()).toHaveLength(2);
  });

  it('waits for a slow manifest within its time limit and hands it over', async () => {
    const { app, provideManifest, bootstrapMFE } = await build();
    await bootstrapMFE(app, []);
    vi.useFakeTimers();
    try {
      manifestAnswers.set(
        `/${ALPHA_URL}`,
        () => new Promise<Response>((resolve) => setTimeout(() => resolve(new Response(JSON.stringify(bareManifest('alpha')))), 20_000)),
      );

      const pending = provideManifest(entryId('alpha'));
      await vi.advanceTimersByTimeAsync(20_000);

      await expect(pending).resolves.toStrictEqual(bareManifest('alpha'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a stalled request after its time limit: the retry sends a new request and succeeds', async () => {
    const { app, provideManifest, bootstrapMFE } = await build();
    await bootstrapMFE(app, []);
    const bootstrap = await import('./bootstrap');
    vi.useFakeTimers();
    try {
      manifestAnswers.set(`/${ALPHA_URL}`, () => new Promise<Response>(() => undefined));

      const stalled = provideManifest(entryId('alpha'));
      const joined = provideManifest(alphaExtraEntry);
      // Concurrent calls share the one request while it runs.
      expect(joined).toBe(stalled);
      expect(manifestRequests()).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(bootstrap.MANIFEST_REQUEST_TIMEOUT_MS);
      const stalledCall = fetchSpy.mock.calls.find(([input]: [RequestInfo | URL]) => String(input).endsWith('mfe-manifest.json'));
      expect((stalledCall?.[1] as RequestInit).signal?.aborted).toBe(true);

      manifestAnswers.set(`/${ALPHA_URL}`, () => new Response(JSON.stringify(bareManifest('alpha'))));
      await expect(provideManifest(entryId('alpha'))).resolves.toStrictEqual(bareManifest('alpha'));
      expect(manifestRequests()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('records the boot disables alone', () => {
    const errorLogs = () =>
      (console.error as unknown as ReturnType<typeof vi.fn>).mock.calls.map(([message]) => String(message));

    it.each([
      ['no manifestUrl', undefined],
      ['an empty manifestUrl', ''],
      ['a manifestUrl that is not a string', 42],
    ])('disables a record with %s, naming its index, and registers every other record', async (_label, manifestUrl) => {
      const broken = { ...record('beta', BETA_URL), manifestUrl };
      bootRecords = [record('alpha', ALPHA_URL), broken];
      const { app, registry, provideManifest, bootstrapMFE } = await build();
      const registered = vi.spyOn(registry.typeSystem, 'register');

      await bootstrapMFE(app, []);

      const ids = registered.mock.calls.map(([instance]) => (instance as { id: string }).id);
      expect(ids).toEqual([entryId('alpha')]);
      expect(errorLogs().some((line) => line.includes('#1') && line.includes(JSON.stringify(manifestUrl) ?? 'undefined'))).toBe(
        true,
      );
      await expect(provideManifest(entryId('beta'))).rejects.toThrow(entryId('beta'));
      await expect(provideManifest(entryId('alpha'))).resolves.toBeDefined();
    });

    it('disables a record that repeats the manifestUrl of an earlier one, naming it', async () => {
      bootRecords = [record('alpha', ALPHA_URL), record('beta', ALPHA_URL)];
      const { app, registry, provideManifest, bootstrapMFE } = await build();
      const registered = vi.spyOn(registry.typeSystem, 'register');

      await bootstrapMFE(app, []);

      const ids = registered.mock.calls.map(([instance]) => (instance as { id: string }).id);
      expect(ids).toEqual([entryId('alpha')]);
      expect(errorLogs().some((line) => line.includes('#1') && line.includes(ALPHA_URL))).toBe(true);
      await expect(provideManifest(entryId('beta'))).rejects.toThrow(entryId('beta'));
    });

    it('serves an entry id a disabled record and an enabled one both list from the enabled record', async () => {
      // The first record has no manifestUrl, so it is disabled; the second lists the same entry.
      bootRecords = [
        { ...record('alpha', ALPHA_URL), manifestUrl: undefined },
        record('alpha', BETA_URL),
      ];
      manifestAnswers.set(BETA_URL, () => new Response(JSON.stringify(bareManifest('alpha'))));
      const { app, provideManifest, bootstrapMFE } = await build();

      await bootstrapMFE(app, []);
      await provideManifest(entryId('alpha'));

      expect(manifestRequests()).toEqual([BETA_URL]);
    });
  });

  describe('release recovery', () => {
    const TARGET = `${window.location.origin}/?screen=alpha`;
    const alphaWithScreen = () => ({
      ...record('alpha', ALPHA_URL),
      extensions: [{ id: 'ext.alpha', domain: 'domain.unknown', entry: entryId('alpha'), route: '/alpha' }],
    });

    it('a rejected provideManifest still drives the recovery for the failed screen: a changed boot file is a new release', async () => {
      bootRecords = [alphaWithScreen()];
      const { app, provideManifest, bootstrapMFE } = await build();
      const recovery = await import('./releaseRecovery');
      recovery.releaseRecoveryConfig.mode = 'prompt';
      await bootstrapMFE(app, []);
      manifestAnswers.set(`/${ALPHA_URL}`, () => new Response('', { status: 500 }));
      await expect(provideManifest(entryId('alpha'))).rejects.toThrow(ALPHA_URL);
      // The site was released while the tab was open.
      bootRecords = [alphaWithScreen(), record('beta', BETA_URL)];

      await expect(recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).resolves.toBe('new-version');
    });

    it('a manifest republished under an identical boot file is a new release', async () => {
      bootRecords = [alphaWithScreen()];
      const { app, provideManifest, bootstrapMFE } = await build();
      const recovery = await import('./releaseRecovery');
      recovery.releaseRecoveryConfig.mode = 'prompt';
      await bootstrapMFE(app, []);
      await provideManifest(entryId('alpha'));
      manifestAnswers.set(
        `/${ALPHA_URL}`,
        () => new Response(JSON.stringify({ ...bareManifest('alpha'), metaData: { publicPath: 'http://localhost:3999/alpha-2/' } })),
      );

      await expect(recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).resolves.toBe('new-version');
    });

    it('an unchanged boot file and manifest keep today\'s card', async () => {
      bootRecords = [alphaWithScreen()];
      const { app, provideManifest, bootstrapMFE } = await build();
      const recovery = await import('./releaseRecovery');
      recovery.releaseRecoveryConfig.mode = 'prompt';
      await bootstrapMFE(app, []);
      await provideManifest(entryId('alpha'));

      await expect(recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).resolves.toBe('unchanged');
    });
  });
});
