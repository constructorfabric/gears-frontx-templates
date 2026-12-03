import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MfManifest } from '@gears-frontx/react/mfe';

/**
 * The host serves manifests on demand: bootstrap registers entries and no
 * manifest, and the MFE handler asks `provideManifest` for the manifest that
 * serves an entry the first time that entry loads. These cases run the real
 * handler and the real type system; only the network is stubbed.
 */

const ENTRY_TYPE = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~';
const MANIFEST_TYPE = 'gts.frontx.mfes.mfe.mf_manifest.v1~';
const entryId = (name: string) => `${ENTRY_TYPE}frontx.ondemand.mfe.${name}.v1`;
const manifestId = (name: string) => `${MANIFEST_TYPE}frontx.ondemand.mfe.${name}.v1`;

/** One package of the aggregate: a manifest and the one entry it serves. */
function pkg(name: string) {
  const manifest: MfManifest = {
    id: manifestId(name),
    metaData: { publicPath: 'http://localhost:3999/' },
    exposes: { './screen': { entries: [entryId(name)], module: `assets/${name}.js`, css: [] } },
    units: [],
    lists: { './screen': { units: [], ownChunks: [] } },
  };
  const entry = { id: entryId(name), requiredProperties: [], actions: [], domainActions: [] };
  return { manifest, entries: [entry], extensions: [] };
}

/** The manifest instances a store holds: the type's own schema id also matches the query. */
const manifestsOf = (store: { query(pattern: string): string[] }): string[] =>
  store.query(`${MANIFEST_TYPE}*`).filter((id) => id !== MANIFEST_TYPE);

describe('the shell serves manifests on demand', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  let aggregateRequests: number;

  beforeEach(() => {
    vi.resetModules();
    aggregateRequests = 0;
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('generated-mfe-manifests.json')) {
        aggregateRequests += 1;
        return new Response(JSON.stringify([pkg('alpha'), pkg('beta')]));
      }
      if (url.includes('generated-menu-icons.json')) return new Response('{}');
      // The entry's own chunk: not served, the case only watches the manifest step.
      return new Response('', { status: 404 });
    });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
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
    const { provideManifest, bootstrapMFE } = await import('./bootstrap');
    const provider = vi.fn(provideManifest);
    const handler = new mfe.MfeHandlerMF(FRONTX_MFE_ENTRY_MF, FRONTX_MFE_MANIFEST_MF, { provideManifest: provider });
    const app = react
      .createFrontX()
      .useAll(react.presets.full())
      .use(mfe.microfrontends({ typeSystem: gtsPlugin, mfeHandlers: [handler] }))
      .build();
    const registry = app.mfeRegistry!;
    return { app, registry, provider, handler, bootstrapMFE, gtsPlugin };
  }

  it('registers the entries at boot and no manifest, and asks for none', async () => {
    const { app, registry, provider, bootstrapMFE, gtsPlugin } = await build();
    const registered = vi.spyOn(registry.typeSystem, 'register');

    await bootstrapMFE(app, []);

    const ids = registered.mock.calls.map(([instance]) => (instance as { id: string }).id);
    expect(ids).toEqual([entryId('alpha'), entryId('beta')]);
    expect(ids.some((id) => id.startsWith(MANIFEST_TYPE))).toBe(false);
    expect(manifestsOf(gtsPlugin)).toEqual([]);
    expect(provider).not.toHaveBeenCalled();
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

  it('fetches the aggregate once for the bootstrap and every manifest it serves', async () => {
    const { app, provider, bootstrapMFE } = await build();
    await bootstrapMFE(app, []);

    const first = await provider.getMockImplementation()!(entryId('alpha'));
    const second = await provider.getMockImplementation()!(entryId('beta'));

    expect(first.id).toBe(manifestId('alpha'));
    expect(second.id).toBe(manifestId('beta'));
    expect(aggregateRequests).toBe(1);
    expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining('generated-mfe-manifests.json'), {
      priority: 'high',
    });
  });

  it('refuses an entry no manifest of the aggregate serves, naming the entry', async () => {
    const { provider } = await build();

    await expect(provider.getMockImplementation()!(entryId('gamma'))).rejects.toThrow(
      new RegExp(`serves the entry '${entryId('gamma')}'`),
    );
  });
});
