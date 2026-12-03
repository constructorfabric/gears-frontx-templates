/**
 * The release recovery's own cases. They read the same stores a reloaded
 * page would (`sessionStorage`, where the one-self-reload latch and the
 * sign-in chain's guard stamp live) and stub the navigation jsdom does not
 * implement (`location.replace`), the way the container's suite does. The
 * module keeps its state per page, so every case loads it fresh.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTOMATIC_RELOAD_WINDOW_MS } from './automaticReload';

const LIST_URL = 'https://site.example/app/generated-mfe-manifests.json';
const SITE_BASE = 'https://site.example/app/';
const LATCH_KEY = 'frontx:release-recovery:v1:https://site.example/app/';
// The sessionStorage key the sign-in chain's guard stamps its last allowed
// reload under (`automaticReload.ts`), as a decimal string.
const GUARD_STAMP_KEY = 'frontx.sign-in-chain.automatic-reload-at';
const TARGET = `${SITE_BASE}?screen=orders`;
const TARGET_REPORTS = `${SITE_BASE}?screen=reports`;
const EXT_ID =
  'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~frontx.demo.screens.orders.v1';

/** The list text with the extension carrying one route; two texts differ iff their routes do. */
function listText(route: string): string {
  return JSON.stringify([
    {
      manifest: { metaData: { publicPath: 'mfe/demo/' } },
      entries: [],
      extensions: [{ id: EXT_ID, domain: 'screen-domain', entry: 'entry.orders', route }],
    },
  ]);
}

const LIST_A = listText('/orders');
const LIST_B = listText('/orders-renamed');

/** `releaseRecovery` freshly imported, so every case starts with empty module state. */
async function load(): Promise<typeof import('./releaseRecovery')> {
  vi.resetModules();
  return import('./releaseRecovery');
}

const realLocation = window.location;

/** The address the check reloads to, with `replace` recorded; jsdom navigates nowhere. */
function useLocation(href: string): { replace: ReturnType<typeof vi.fn> } {
  const replace = vi.fn();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...realLocation, href, replace },
  });
  return { replace };
}

/** Serves one list text per fetch, the way a real server answers each request. */
function serveList(text: string, init?: ResponseInit): ReturnType<typeof vi.spyOn> {
  const spy = vi.spyOn(globalThis, 'fetch');
  spy.mockImplementation(async () => new Response(text, init));
  return spy;
}

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
});

describe('the release recovery', () => {
  it('keeps today\'s card when the fetched list is unchanged, fetching it once with revalidation', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    const fetchSpy = serveList(LIST_A);
    const { replace } = useLocation(SITE_BASE);

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('unchanged');

    expect(replace).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(LIST_URL, { cache: 'no-cache', signal: expect.any(AbortSignal) });
  });

  it('reloads onto the requested screen when the list changed, latching before the navigation', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    serveList(LIST_B);
    useLocation(SITE_BASE);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('reloading');

    const [key, value] = setItem.mock.calls[0];
    expect(key).toBe(LATCH_KEY);
    expect(JSON.parse(value)).toEqual({ at: expect.any(Number), url: TARGET });
    // The latch is recorded before the navigation, so a tab that reads it
    // back after the reload knows it has already reloaded itself once.
    expect(setItem.mock.invocationCallOrder[0]).toBeLessThan(
      (window.location.replace as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0],
    );
    expect(window.location.replace).toHaveBeenCalledTimes(1);
    expect(window.location.replace).toHaveBeenCalledWith(TARGET);
  });

  it('reloads the document when the target is the current address apart from its fragment', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    serveList(LIST_B);
    // A replace onto the same address with a fragment is a fragment
    // navigation: no document is fetched, and the tab would stay on the old
    // release with every card stood down.
    const here = `${SITE_BASE}#section`;
    const { replace } = useLocation(here);
    const reload = vi.fn();
    (window.location as unknown as { reload: () => void }).reload = reload;

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: here })).toBe('reloading');

    expect(reload).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('offers the card instead of reloading when the tab has already reloaded itself once', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    serveList(LIST_B);
    const { replace } = useLocation(SITE_BASE);
    sessionStorage.setItem(LATCH_KEY, JSON.stringify({ at: Date.now(), url: TARGET }));

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('new-version');

    expect(replace).not.toHaveBeenCalled();
  });

  it('offers the card in prompt mode without writing the latch', async () => {
    const recovery = await load();
    recovery.releaseRecoveryConfig.mode = 'prompt';
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    serveList(LIST_B);
    const { replace } = useLocation(SITE_BASE);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('new-version');

    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(LATCH_KEY)).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('offers the card when the app prevented the reload event', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    serveList(LIST_B);
    const { replace } = useLocation(SITE_BASE);
    const holdUnsavedInput = (event: Event) => event.preventDefault();
    window.addEventListener(recovery.RELEASE_RELOAD_EVENT, holdUnsavedInput);
    try {
      expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('new-version');
      expect(replace).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(recovery.RELEASE_RELOAD_EVENT, holdUnsavedInput);
    }
  });

  it('offers the card when storage throws on write: no reload it cannot record', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    serveList(LIST_B);
    const { replace } = useLocation(SITE_BASE);
    // The spies go on `Storage.prototype`: a jsdom `sessionStorage` is a proxy
    // that swallows an own-property spy (the same caveat
    // `automaticReload.test.ts` works around).
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage is blocked');
    });

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('new-version');

    expect(replace).not.toHaveBeenCalled();
  });

  it('offers the card when storage throws on read', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    serveList(LIST_B);
    const { replace } = useLocation(SITE_BASE);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage is blocked');
    });

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('new-version');

    expect(replace).not.toHaveBeenCalled();
  });

  it('keeps today\'s card when the request fails', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const { replace } = useLocation(SITE_BASE);

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('unchanged');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('keeps today\'s card when the request answers 404', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    serveList(LIST_B, { status: 404 });
    const { replace } = useLocation(SITE_BASE);

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('unchanged');

    expect(replace).not.toHaveBeenCalled();
  });

  it('keeps today\'s card when the answer is not valid JSON', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    serveList('<html>maintenance page</html>');
    const { replace } = useLocation(SITE_BASE);

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('unchanged');

    expect(replace).not.toHaveBeenCalled();
  });

  it.each([
    ['null', 'null'],
    ['an object', '{ "error": "under maintenance" }'],
    ['a bare JSON string', '"text"'],
  ])('keeps today\'s card when the answer is %s, though it differs from the remembered list', async (_name, body) => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    serveList(body);
    const { replace } = useLocation(SITE_BASE);
    // The spies go on `Storage.prototype`, for the jsdom caveat recorded in
    // the storage cases below.
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    // A body that parses but is not a list of packages cannot confirm a
    // release: reloading onto it would fail the reloaded page's bootstrap
    // the same way, so the visit keeps today's card and storage stays
    // untouched.
    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('unchanged');

    expect(replace).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(LATCH_KEY)).toBeNull();
    expect(sessionStorage.getItem(GUARD_STAMP_KEY)).toBeNull();
  });

  it('gives up after the time limit and keeps today\'s card', async () => {
    vi.useFakeTimers();
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    useLocation(SITE_BASE);
    // A fetch that never answers on its own and rejects when the check's
    // AbortController fires: the case measures the limit, not the network.
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const pending = recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET });

    await vi.advanceTimersByTimeAsync(5000);

    expect(await pending).toBe('unchanged');
    expect(window.location.replace).not.toHaveBeenCalled();
  });

  it('makes one request for two concurrent calls', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    useLocation(SITE_BASE);
    let resolveFetch: ((response: Response) => void) | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise<Response>((resolve) => { resolveFetch = resolve; }),
    );
    const first = recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET });
    const second = recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET_REPORTS });
    expect(vi.spyOn(globalThis, 'fetch').mock.calls.length).toBe(1);

    resolveFetch?.(new Response(LIST_B, { status: 200 }));

    expect(await first).toBe('unchanged');
    expect(await second).toBe('reloading');
  });

  it('does not reload for a stale call: only the latest target is reloaded to', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    const { replace } = useLocation(SITE_BASE);
    let resolveFetch: ((response: Response) => void) | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise<Response>((resolve) => { resolveFetch = resolve; }),
    );
    // The first call names the screen the visitor asked for; the second one
    // arrives while the check still runs, because they navigated on.
    const stale = recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET });
    const latest = recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET_REPORTS });
    resolveFetch?.(new Response(LIST_B, { status: 200 }));

    // The visitor left the first screen behind, so its check must not reload
    // for it; the navigation goes to the latest call's target only.
    expect(await stale).toBe('unchanged');
    expect(await latest).toBe('reloading');
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(TARGET_REPORTS);
  });

  it('does nothing for a cancelled check: no navigation, no latch, no guard stamp', async () => {
    const recovery = await load();
    recovery.rememberReleaseList(LIST_URL, LIST_A);
    const { replace } = useLocation(SITE_BASE);
    let resolveFetch: ((response: Response) => void) | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise<Response>((resolve) => { resolveFetch = resolve; }),
    );
    // The visitor leaves the failed screen behind (Back, a new mount, a Retry
    // that succeeds) while the list fetch still runs: the container supersedes
    // the check, and the fetch's answer must not reload onto the screen they
    // left.
    const pending = recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET });
    recovery.cancelReleaseCheck(TARGET);
    resolveFetch?.(new Response(LIST_B, { status: 200 }));

    expect(await pending).toBe('unchanged');
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(LATCH_KEY)).toBeNull();
    expect(sessionStorage.getItem(GUARD_STAMP_KEY)).toBeNull();
  });

  describe('one automatic reload when both causes fire', () => {
    /** A fixed clock, so "inside the window" and "outside it" are exact. */
    function useFixedClock(): void {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    }

    /** The guard's record as the last writer left it, 0 when there is none. */
    function guardStamp(): number {
      return Number(sessionStorage.getItem(GUARD_STAMP_KEY)) || 0;
    }

    it('reloads nothing for the release inside the window after a guard reload, and offers the card', async () => {
      useFixedClock();
      const recovery = await load();
      recovery.rememberReleaseList(LIST_URL, LIST_A);
      serveList(LIST_B);
      const { replace } = useLocation(SITE_BASE);
      // The chain's fallback has just taken the window's one reload, so the
      // guard's record holds its stamp (`automaticReload.ts`).
      const { claimAutomaticReload } = await import('./automaticReload');
      expect(claimAutomaticReload()).toBe(true);
      const stampBefore = sessionStorage.getItem(GUARD_STAMP_KEY);

      expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('new-version');

      expect(replace).not.toHaveBeenCalled();
      // The refused reload wrote nothing: the record is still the guard's own.
      expect(sessionStorage.getItem(GUARD_STAMP_KEY)).toBe(stampBefore);
    });

    it('stamps the guard\'s record before its navigation, so the guard refuses when it is asked inside the window', async () => {
      useFixedClock();
      const recovery = await load();
      recovery.rememberReleaseList(LIST_URL, LIST_A);
      serveList(LIST_B);
      const { replace } = useLocation(SITE_BASE);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      // The spies go on `Storage.prototype`, for the jsdom caveat recorded in
      // the storage case above.
      const setItem = vi.spyOn(Storage.prototype, 'setItem');

      expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('reloading');
      expect(replace).toHaveBeenCalledTimes(1);

      // The record is the guard's own, in the guard's own format, and it was
      // written before the navigation it stands for.
      expect(guardStamp()).toBe(Date.now());
      const stampOrder = setItem.mock.invocationCallOrder[
        setItem.mock.calls.findIndex(([key]) => key === GUARD_STAMP_KEY)
      ];
      expect(stampOrder).toBeLessThan(replace.mock.invocationCallOrder[0]);

      // The chain's fallback now asks for its reload inside the window: the
      // guard reads the release reload as the tab's recent automatic reload
      // and refuses, so the tab took exactly one.
      const { claimAutomaticReload } = await import('./automaticReload');
      expect(claimAutomaticReload()).toBe(false);
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(String(consoleError.mock.calls[0][0])).toContain('reloading once more would loop');
    });

    it('reloads once for the release outside the window after a guard reload', async () => {
      useFixedClock();
      const recovery = await load();
      recovery.rememberReleaseList(LIST_URL, LIST_A);
      serveList(LIST_B);
      const { replace } = useLocation(SITE_BASE);
      const { claimAutomaticReload } = await import('./automaticReload');
      expect(claimAutomaticReload()).toBe(true);

      await vi.advanceTimersByTimeAsync(AUTOMATIC_RELOAD_WINDOW_MS);
      expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('reloading');

      expect(replace).toHaveBeenCalledTimes(1);
      expect(replace).toHaveBeenCalledWith(TARGET);
    });
  });

  it('keeps today\'s card when no list was remembered, fetching nothing', async () => {
    const recovery = await load();
    const fetchSpy = serveList(LIST_B);
    useLocation(SITE_BASE);

    expect(await recovery.checkReleaseAfterLoadFailure({ targetUrl: TARGET })).toBe('unchanged');

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(window.location.replace).not.toHaveBeenCalled();
  });

  describe('navigateLoadingDocument', () => {
    /** A location stub holding every navigation method, each recorded. */
    function useNavigationStub(href: string): {
      replace: ReturnType<typeof vi.fn>;
      assign: ReturnType<typeof vi.fn>;
      reload: ReturnType<typeof vi.fn>;
    } {
      const replace = vi.fn();
      const assign = vi.fn();
      const reload = vi.fn();
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...realLocation, href, replace, assign, reload },
      });
      return { replace, assign, reload };
    }

    it('reloads the document when the target is the current address apart from its fragment', async () => {
      const recovery = await load();
      const { replace, assign, reload } = useNavigationStub(`${TARGET}#section`);

      recovery.navigateLoadingDocument(`${TARGET}#other`, 'assign');

      // An assign or a replace onto the current address apart from its
      // fragment only moves the fragment: no document is fetched.
      expect(reload).toHaveBeenCalledTimes(1);
      expect(assign).not.toHaveBeenCalled();
      expect(replace).not.toHaveBeenCalled();
    });

    it('navigates with the method the caller asks for when the target is another document', async () => {
      const recovery = await load();
      const { replace, assign, reload } = useNavigationStub(SITE_BASE);

      recovery.navigateLoadingDocument(TARGET, 'assign');
      recovery.navigateLoadingDocument(TARGET, 'replace');

      expect(assign).toHaveBeenCalledTimes(1);
      expect(assign).toHaveBeenCalledWith(TARGET);
      expect(replace).toHaveBeenCalledTimes(1);
      expect(replace).toHaveBeenCalledWith(TARGET);
      expect(reload).not.toHaveBeenCalled();
    });
  });

  describe('the address of the failed screen', () => {
    it('builds it from the failed extension\'s route, the way the router derives the token', async () => {
      const recovery = await load();
      recovery.rememberReleaseList(LIST_URL, LIST_A);
      useLocation(SITE_BASE);

      expect(recovery.screenTargetUrl(EXT_ID)).toBe(TARGET);
    });

    it('keeps foreign query parameters and the hash, and replaces a stale entry of the domain', async () => {
      const recovery = await load();
      recovery.rememberReleaseList(LIST_URL, LIST_A);
      useLocation(`${SITE_BASE}?screen=home&utm_source=mail#section`);

      const url = new URL(recovery.screenTargetUrl(EXT_ID) ?? '');
      expect(url.searchParams.get('screen')).toBe('orders');
      expect(url.searchParams.get('utm_source')).toBe('mail');
      expect(url.hash).toBe('#section');
    });

    it('names no screen when the route yields no valid token', async () => {
      const recovery = await load();
      recovery.rememberReleaseList(LIST_URL, listText('/Orders'));
      useLocation(SITE_BASE);

      expect(recovery.screenTargetUrl(EXT_ID)).toBeUndefined();
    });

    it('names no screen when the extension is not in the remembered list', async () => {
      const recovery = await load();
      recovery.rememberReleaseList(LIST_URL, LIST_A);
      useLocation(SITE_BASE);

      expect(recovery.screenTargetUrl('ext.other')).toBeUndefined();
    });
  });
});
