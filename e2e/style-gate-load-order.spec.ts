import { test, expect, type Page } from '@playwright/test';
import {
  BLANK_HOME_EXTENSION_ID,
  HELLO_WORLD_EXTENSION_ID,
  PROFILE_EXTENSION_ID,
  WIDGETS_HOST_EXTENSION_ID,
  menuItemTestId,
} from './extensionIds.mjs';
import { SHELL_PORT } from './ports.mjs';
import { waitForRevealedScreen } from './mountedScreen';

/**
 * The style gate opens a fragment only on a stylesheet link's own `load`,
 * seen by the watch (`mfeStyleWatch.ts`). That rule turns a working screen
 * into the error card if any real path lets a link finish loading before the
 * watch listens to it. These cases run the paths where that could happen and
 * record, for every link, when it entered a shadow root, when the watch put
 * its `load` listener on it, when it loaded, and when the gate opened:
 *
 *  1. stylesheets from the browser cache: a second visit, a history step
 *     back, and visits after a page load that warmed the cache;
 *  2. the default lifecycle path, which appends the links in the same
 *     synchronous call that mounts the fragment (every mount below);
 *  3. a nested host: the widgets host screen, whose inner fragments mount
 *     into shadow roots of their own after the gate is already watching;
 *  4. a watch starting over a slot that already holds a host with a loaded
 *     link: every watch start is recorded with what its slot held.
 *
 * The real fixtures are served by `e2e/server.mjs` with hashed assets
 * cacheable, and nothing here intercepts a request, so the browser cache is
 * in play (request interception would turn it off).
 */

const scheme = process.env.E2E_PROTOCOL === 'h2' ? 'https' : 'http';
const SHELL = `${scheme}://localhost:${SHELL_PORT}`;

interface LinkEntry {
  id: number;
  href: string;
  /** Whether the link's host sits directly in a shell gate (not inside another fragment). */
  gated: boolean;
  /** Whether that gate is the screen's (not the modal layer's). */
  screen: boolean;
  /** Whether the link was still in the document when the record was read. */
  connected: boolean;
  insertedAt: number;
  /** Whether the link was in the document when it was inserted (a link out of the document requests nothing). */
  connectedAtInsert: boolean;
  /** When the link's host entered a shell gate, if it did after the recorder started. */
  hostEnteredGateAt?: number;
  /** When the watch put its `load` listener on the link. */
  listenerAt?: number;
  loadAt?: number;
  errorAt?: number;
}

interface LoadOrderRecord {
  links: LinkEntry[];
  transitions: Array<{ at: number; from: string | null; to: string | null }>;
  watchStarts: Array<{ at: number; hosts: number; links: number; loadedLinks: number }>;
}

declare global {
  interface Window {
    __loadOrder?: LoadOrderRecord;
    __loadOrderNodes?: HTMLLinkElement[];
  }
}

function installLoadOrderRecorder(): void {
  const record: LoadOrderRecord = { links: [], transitions: [], watchStarts: [] };
  window.__loadOrder = record;
  const nodes: HTMLLinkElement[] = [];
  window.__loadOrderNodes = nodes;
  const entries = new WeakMap<HTMLLinkElement, LinkEntry>();
  let recorderAdding = false;
  let nextId = 0;

  const isStylesheet = (link: HTMLLinkElement): boolean => /(^|\s)stylesheet(\s|$)/i.test(link.rel);

  const noteLink = (link: HTMLLinkElement): void => {
    if (entries.has(link)) return;
    const entry: LinkEntry = { id: (nextId += 1), href: link.href, gated: false, screen: false, connected: true, insertedAt: performance.now(), connectedAtInsert: link.isConnected };
    entries.set(link, entry);
    record.links.push(entry);
    nodes.push(link);
    recorderAdding = true;
    link.addEventListener('load', () => (entry.loadAt ??= performance.now()));
    link.addEventListener('error', () => (entry.errorAt ??= performance.now()));
    recorderAdding = false;
  };
  const linksIn = (node: Node): HTMLLinkElement[] => {
    if (node instanceof HTMLLinkElement) return [node];
    if (node instanceof Element || node instanceof DocumentFragment) {
      return Array.from(node.querySelectorAll<HTMLLinkElement>('link'));
    }
    return [];
  };
  const afterInsert = (parent: Node, inserted: Node[]): void => {
    const root = parent instanceof ShadowRoot ? parent : parent.getRootNode();
    if (!(root instanceof ShadowRoot)) return;
    for (const node of inserted) for (const link of linksIn(node)) noteLink(link);
  };

  const originalAppend = Node.prototype.appendChild;
  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.appendChild = function <T extends Node>(this: Node, node: T): T {
    const inserted = node instanceof DocumentFragment ? Array.from(node.childNodes) : [node];
    const result = originalAppend.call(this, node) as T;
    afterInsert(this, inserted);
    return result;
  };
  Node.prototype.insertBefore = function <T extends Node>(this: Node, node: T, child: Node | null): T {
    const inserted = node instanceof DocumentFragment ? Array.from(node.childNodes) : [node];
    const result = originalInsertBefore.call(this, node, child) as T;
    afterInsert(this, inserted);
    return result;
  };
  for (const proto of [Element.prototype, DocumentFragment.prototype] as Array<{
    append(...nodes: Array<Node | string>): void;
    prepend(...nodes: Array<Node | string>): void;
  }>) {
    for (const name of ['append', 'prepend'] as const) {
      const original = proto[name];
      proto[name] = function (this: Node, ...args: Array<Node | string>): void {
        const inserted = args.flatMap((node) =>
          typeof node === 'string' ? [] : node instanceof DocumentFragment ? Array.from(node.childNodes) : [node],
        );
        original.apply(this, args);
        afterInsert(this, inserted);
      };
    }
  }

  // The watch's listener: the first `load` listener with an abort signal on
  // a stylesheet link.
  const originalAddEventListener = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ): void {
    // The watch passes an abort signal with every listener; the lifecycle's
    // transition suppression, which listens to the clones of the shell's
    // head links before inserting them, passes none.
    const watchListener = typeof options === 'object' && options.signal !== undefined;
    if (!recorderAdding && watchListener && type === 'load' && this instanceof HTMLLinkElement && isStylesheet(this)) {
      noteLink(this);
      const entry = entries.get(this);
      if (entry !== undefined) entry.listenerAt ??= performance.now();
    }
    originalAddEventListener.call(this, type, listener, options);
  };

  // A watch starts by observing its gate element: what the slot holds then.
  const originalObserve = MutationObserver.prototype.observe;
  MutationObserver.prototype.observe = function (this: MutationObserver, target: Node, options?: MutationObserverInit): void {
    if (target instanceof Element && target.hasAttribute('data-mfe-style-gate')) {
      const hosts = Array.from(target.querySelectorAll('*')).filter((element) => element.shadowRoot !== null);
      const links = hosts.flatMap((host) => Array.from(host.shadowRoot!.querySelectorAll<HTMLLinkElement>('link')));
      record.watchStarts.push({
        at: performance.now(),
        hosts: hosts.length,
        links: links.length,
        loadedLinks: links.filter((link) => entries.get(link)?.loadAt !== undefined || link.sheet !== null).length,
      });
    }
    originalObserve.call(this, target, options);
  };

  // When each fragment host entered a gate's light DOM.
  const hostEntered = new WeakMap<Element, number>();
  (window as unknown as { __hostEntered: WeakMap<Element, number> }).__hostEntered = hostEntered;
  new MutationObserver((mutations) => {
    const at = performance.now();
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (!(node instanceof Element) || node.closest('[data-mfe-style-gate]') === null) continue;
        for (const element of [node, ...node.querySelectorAll('*')]) {
          if (element.shadowRoot !== null) hostEntered.set(element, at);
        }
      }
    }
  }).observe(document, { subtree: true, childList: true });

  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const gate = mutation.target as Element;
      if (gate.closest('[data-mfe-screen-container]') === null) continue;
      record.transitions.push({ at: performance.now(), from: mutation.oldValue, to: gate.getAttribute('data-mfe-styles') });
    }
  }).observe(document, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-mfe-styles'] });
}

const loadOrder = (page: Page): Promise<LoadOrderRecord> =>
  page.evaluate(() => {
    const record = window.__loadOrder as LoadOrderRecord;
    const nodes = window.__loadOrderNodes ?? [];
    record.links.forEach((entry, index) => {
      const link = nodes[index];
      entry.href = link.href;
      const root = link.getRootNode();
      entry.gated = root instanceof ShadowRoot && root.host.closest('[data-mfe-style-gate]') !== null;
      entry.screen = entry.gated && (root as ShadowRoot).host.closest('[data-mfe-screen-container]') !== null;
      entry.connected = link.isConnected;
      if (root instanceof ShadowRoot) {
        entry.hostEnteredGateAt = (window as unknown as { __hostEntered: WeakMap<Element, number> }).__hostEntered.get(root.host);
      }
    });
    return JSON.parse(JSON.stringify(record)) as LoadOrderRecord;
  });

const mark = (page: Page): Promise<number> => page.evaluate(() => performance.now());

/**
 * Where the browser took each stylesheet request from, through the DevTools
 * protocol: the network, the disk cache or the memory cache. A link that
 * made no request at all was answered from the renderer's own cache.
 */
class NetworkLog {
  private readonly urls = new Map<string, string>();
  readonly sources: Array<{ url: string; source: 'network' | 'disk cache' | 'memory cache' }> = [];

  async start(page: Page): Promise<void> {
    const session = await page.context().newCDPSession(page);
    session.on('Network.requestWillBeSent', (event) => this.urls.set(event.requestId, event.request.url));
    const fromMemory = new Set<string>();
    session.on('Network.requestServedFromCache', (event) => fromMemory.add(event.requestId));
    session.on('Network.responseReceived', (event) => {
      if (event.type !== 'Stylesheet') return;
      const url = this.urls.get(event.requestId) ?? event.response.url;
      let source: 'network' | 'disk cache' | 'memory cache' = 'network';
      if (fromMemory.has(event.requestId)) source = 'memory cache';
      else if (event.response.fromDiskCache) source = 'disk cache';
      this.sources.push({ url, source });
    });
    await session.send('Network.enable');
  }

  /** Where `url` came from among the requests logged after `since`. */
  sourceOf(url: string, since: number): string {
    const found = this.sources.slice(since).filter((entry) => entry.url === url);
    return found.length === 0 ? 'no request' : found.map((entry) => entry.source).join('+');
  }
}

/**
 * Checks one screen mount (the links inserted after `from` into a host in
 * the screen's gate): every one got the watch's listener before its `load`,
 * every one loaded, none failed, and the gate opened at or after the last of
 * those loads. With `cached`, every one of those stylesheets came from a
 * cache, not the network. Writes the mount's timeline rows.
 */
function checkMount(
  run: { record: LoadOrderRecord; rows: string[]; net: NetworkLog; since: number },
  from: number,
  label: string,
  cached: boolean,
): void {
  const { record, rows, net, since } = run;
  const links = record.links.filter((entry) => entry.insertedAt >= from && entry.screen && entry.href !== '');
  expect(links.length, `${label}: the mount inserted gated stylesheet links`).toBeGreaterThan(0);
  for (const link of links) {
    expect(link.errorAt, `${label}: ${link.href} fired no error`).toBeUndefined();
    expect(link.listenerAt, `${label}: the watch listens to ${link.href}`).toBeDefined();
    expect(link.loadAt, `${label}: ${link.href} loaded`).toBeDefined();
    expect(link.listenerAt!, `${label}: the watch listened to ${link.href} before its load`).toBeLessThan(link.loadAt!);
    // A link inserted out of the document requests nothing until its host
    // is connected; the host enters the gate, the watch's observer reads it
    // in a microtask, and only then can a load task run.
    if (!link.connectedAtInsert) {
      expect(link.hostEnteredGateAt, `${label}: the host of ${link.href} entered the gate`).toBeDefined();
      expect(link.hostEnteredGateAt!, `${label}: ${link.href} loaded after its host entered the gate`).toBeLessThan(link.loadAt!);
    }
    const source = net.sourceOf(link.href, since);
    if (cached) expect(source, `${label}: ${link.href} came from a cache`).not.toContain('network');
    rows.push(
      `${label} link#${link.id} ${link.href.replace(/^.*\/assets\//, '')} inserted ${link.insertedAt.toFixed(1)} (${link.connectedAtInsert ? 'connected' : 'not connected'}) host in gate ${link.hostEnteredGateAt?.toFixed(1) ?? 'before'} listener ${link.listenerAt!.toFixed(1)} load ${link.loadAt!.toFixed(1)} from ${source}`,
    );
  }
  const lastLoad = Math.max(...links.map((link) => link.loadAt!));
  const reveal = record.transitions.find((transition) => transition.at >= from && transition.to === 'applied');
  expect(reveal, `${label}: the gate opened`).toBeDefined();
  expect(reveal!.at, `${label}: the gate opened at or after the last load`).toBeGreaterThanOrEqual(lastLoad);
  rows.push(`${label} gate applied ${reveal!.at.toFixed(1)}`);
}

/** Runs `step`, waits for `extensionId` to reveal, and checks the mount it made. */
async function mountBy(
  page: Page,
  net: NetworkLog,
  rows: string[],
  step: () => Promise<unknown>,
  extensionId: string,
  label: string,
  cached: boolean,
  fromZero = false,
): Promise<void> {
  const since = net.sources.length;
  const from = fromZero ? 0 : await mark(page);
  await step();
  await waitForRevealedScreen(page, extensionId);
  checkMount({ record: await loadOrder(page), rows, net, since }, fromZero ? 0 : from, label, cached);
}

/** No watch ever started over a slot that held a host. */
function checkWatchStarts(record: LoadOrderRecord, rows: string[]): void {
  for (const start of record.watchStarts) {
    rows.push(`watch start ${start.at.toFixed(1)} hosts ${start.hosts} links ${start.links} loaded ${start.loadedLinks}`);
    expect(start.loadedLinks, 'a watch started over a loaded link').toBe(0);
  }
}

/** No gate turned into the error card and the watch wrote no failure line. */
async function checkNoFailure(page: Page, warnings: string[]): Promise<void> {
  expect(warnings.filter((text) => text.startsWith('[mfeStyleWatch]'))).toEqual([]);
  await expect(page.getByText('This screen could not be shown')).toHaveCount(0);
}

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(installLoadOrderRecorder);
});

test('(1) stylesheets from the cache: a second visit, a step back, and a page load with the cache warm', async ({ page }, testInfo) => {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  });
  const rows: string[] = [];
  const net = new NetworkLog();
  await net.start(page);
  const menu = (extensionId: string) => () => page.getByTestId(menuItemTestId(extensionId)).click();

  await mountBy(page, net, rows, () => page.goto(`${SHELL}/`), HELLO_WORLD_EXTENSION_ID, 'boot hello-world', false, true);
  await mountBy(page, net, rows, menu(BLANK_HOME_EXTENSION_ID), BLANK_HOME_EXTENSION_ID, 'first blank-home', false);
  await mountBy(page, net, rows, menu(PROFILE_EXTENSION_ID), PROFILE_EXTENSION_ID, 'first profile', false);
  // Second visits: every stylesheet is already in the cache.
  await mountBy(page, net, rows, menu(BLANK_HOME_EXTENSION_ID), BLANK_HOME_EXTENSION_ID, 'second blank-home', true);
  await mountBy(page, net, rows, menu(HELLO_WORLD_EXTENSION_ID), HELLO_WORLD_EXTENSION_ID, 'second hello-world', true);
  // History steps back to screens already seen.
  await mountBy(page, net, rows, () => page.goBack(), BLANK_HOME_EXTENSION_ID, 'back to blank-home', true);
  await mountBy(page, net, rows, () => page.goBack(), PROFILE_EXTENSION_ID, 'back to profile', true);
  // The reload drops the record, so the watch starts so far are checked first.
  checkWatchStarts(await loadOrder(page), rows);
  // A new page load with every stylesheet already in the browser cache.
  await mountBy(page, net, rows, () => page.reload(), PROFILE_EXTENSION_ID, 'warm reload profile', true, true);
  await mountBy(page, net, rows, menu(BLANK_HOME_EXTENSION_ID), BLANK_HOME_EXTENSION_ID, 'warm blank-home', true);
  await mountBy(page, net, rows, menu(HELLO_WORLD_EXTENSION_ID), HELLO_WORLD_EXTENSION_ID, 'warm hello-world', true);

  checkWatchStarts(await loadOrder(page), rows);
  await checkNoFailure(page, warnings);
  await testInfo.attach('timeline', { body: rows.join('\n'), contentType: 'text/plain' });
});

test('(3) a nested host: the inner fragments mount after the gate is watching, and the screen reveals', async ({ page }, testInfo) => {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  });
  const rows: string[] = [];
  const net = new NetworkLog();
  await net.start(page);
  const menu = (extensionId: string) => () => page.getByTestId(menuItemTestId(extensionId)).click();

  await mountBy(page, net, rows, () => page.goto(`${SHELL}/`), HELLO_WORLD_EXTENSION_ID, 'boot hello-world', false, true);
  for (const [label, cached] of [['first widgets-host', false], ['second widgets-host', true]] as const) {
    const from = await mark(page);
    await mountBy(page, net, rows, menu(WIDGETS_HOST_EXTENSION_ID), WIDGETS_HOST_EXTENSION_ID, label, cached);
    await expect(page.locator('[data-fixture-id="widgets-fixture-b"]').first()).toBeVisible({ timeout: 30_000 });
    // The inner fragments' links live in shadow roots inside the outer
    // fragment's own; the gate's watch reads the hosts in its light DOM only,
    // so these never hold the gate. Recorded for the timeline.
    const inner = (await loadOrder(page)).links.filter(
      (entry) => entry.insertedAt >= from && entry.connected && !entry.gated && entry.href !== '',
    );
    expect(inner.length, `${label}: the inner fragments inserted links`).toBeGreaterThan(0);
    for (const link of inner) {
      expect(link.errorAt).toBeUndefined();
      rows.push(
        `${label} inner link#${link.id} ${link.href.replace(/^.*\/assets\//, '')} inserted ${link.insertedAt.toFixed(1)} listener ${link.listenerAt?.toFixed(1) ?? 'none'} load ${link.loadAt?.toFixed(1) ?? 'none'}`,
      );
    }
    await mountBy(page, net, rows, menu(BLANK_HOME_EXTENSION_ID), BLANK_HOME_EXTENSION_ID, `${label} then blank-home`, cached);
  }

  checkWatchStarts(await loadOrder(page), rows);
  await checkNoFailure(page, warnings);
  await testInfo.attach('timeline', { body: rows.join('\n'), contentType: 'text/plain' });
});

test('(4) a watch never starts over a loaded link: container re-renders, a narrow layout and back, the modal gate', async ({ page }, testInfo) => {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  });
  const rows: string[] = [];
  const net = new NetworkLog();
  await net.start(page);
  const menu = (extensionId: string) => () => page.getByTestId(menuItemTestId(extensionId)).click();

  await page.setViewportSize({ width: 1280, height: 720 });
  await mountBy(page, net, rows, () => page.goto(`${SHELL}/`), HELLO_WORLD_EXTENSION_ID, 'boot hello-world', false, true);
  // Both gates (the screen's and the modal layer's) start their watch once,
  // in the commit that puts them in the page, before any fragment exists.
  expect((await loadOrder(page)).watchStarts.length).toBe(2);

  // A layout change around a mounted, revealed screen: the shell re-renders
  // the tree the gate sits in. The screen stays revealed, or is revealed
  // again by a watch that saw its links load.
  for (const width of [480, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await waitForRevealedScreen(page, HELLO_WORLD_EXTENSION_ID);
    rows.push(`viewport ${width}: hello-world revealed`);
  }
  await mountBy(page, net, rows, menu(BLANK_HOME_EXTENSION_ID), BLANK_HOME_EXTENSION_ID, 'after resize blank-home', false);

  const record = await loadOrder(page);
  checkWatchStarts(record, rows);
  await checkNoFailure(page, warnings);
  await testInfo.attach('timeline', { body: rows.join('\n'), contentType: 'text/plain' });
});
