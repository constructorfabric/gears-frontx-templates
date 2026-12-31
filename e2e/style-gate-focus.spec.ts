import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { SHELL_PORT } from './ports.mjs';

/**
 * Browser evidence for the shell's style gate (finding 1 of the style-gate
 * triage, part 2): what the closed gate keeps and what it hides, measured in a
 * real browser.
 *
 * `fixtures/style-gate-focus-mfe` is a test-only microfrontend whose one
 * stylesheet the spec holds at the fixture origin, so a mounted fragment sits
 * behind a closed gate for as long as a case needs. The fixture is served from
 * its own origin by this spec and reaches the shell the way every package
 * does: a record in the package list `generated-packages.json` names its
 * `manifestUrl`, and that address answers with the package's served manifest,
 * whose `exposes` binds each entry to its module and stylesheets. Both are
 * added here by request interception.
 *
 * Cases, per the triage table:
 *  (a) focus at mount survives the reveal, deep active element before and
 *      after (an effect focus and a React autoFocus);
 *  (b) focus inside the content survives a re-close (a delayed stylesheet
 *      appended after the reveal, two animation frames, then the release);
 *  (c) real coordinate clicks on hidden content do nothing, while the
 *      documented `pointer-events: auto` descendant still takes its click;
 *  (d) in a shell modal, Tab and Shift+Tab from the panel, the close button
 *      and a preserved hidden focus never land on hidden controls;
 *  (e) a dialog, a popover and their backdrop opened while the gate is closed
 *      paint nothing over the page behind until the reveal (pixel check).
 *  (i) under the error card a stylesheet held past the bound brings, Tab and
 *      Shift+Tab from Retry never reach the gate or the fragment, the gate
 *      takes no room, and the late load opens the gate and the card goes.
 */

const SHELL = `http://localhost:${SHELL_PORT}`;
const FIXTURE_PORT = 3097;
const FIXTURE_ORIGIN = `http://localhost:${FIXTURE_PORT}`;
const FIXTURE = resolve(import.meta.dirname, 'fixtures', 'style-gate-focus-mfe');
const SCREENSHOT_DIR = resolve(import.meta.dirname, '..', 'test-results', 'style-gate-focus');
const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
};


interface Expose {
  entries: string[];
  module: string;
  css?: string[];
}

/** The fixture's enriched manifest, as the producer writes it (`dist/mfe-manifest.json`). */
const emitted = JSON.parse(readFileSync(join(FIXTURE, 'emitted', 'mfe-manifest.json'), 'utf-8')) as {
  manifest: {
    id: string;
    metaData: { publicPath: string; sharedBase?: string };
    exposes: Record<string, Expose>;
    units: unknown[];
    lists: Record<string, unknown>;
  };
  entries: Array<{
    id: string;
    requiredProperties: string[];
    optionalProperties?: string[];
    actions: string[];
    domainActions: string[];
  }>;
  extensions: Array<{ id: string; entry: string; route?: string }>;
  domains?: Array<Record<string, unknown>>;
  schemas?: Array<Record<string, unknown>>;
};

/** The expose record of an exposed module, from the fixture's manifest. */
function exposeOf(exposedModule: string): Expose {
  const expose = emitted.manifest.exposes[exposedModule];
  if (expose === undefined) throw new Error(`the fixture's manifest exposes no ${exposedModule}`);
  return expose;
}

/** The one stylesheet the fixture's exposed modules carry, from its own manifest. */
const PROBE_CSS = exposeOf('./focus-effect').css?.[0];
if (PROBE_CSS === undefined) throw new Error('the fixture manifest names no stylesheet for ./focus-effect');
for (const [key, expose] of Object.entries(emitted.manifest.exposes)) {
  // Holding this one path must keep every case's gate closed.
  if (expose.css?.length !== 1 || expose.css[0] !== PROBE_CSS) {
    throw new Error(`the fixture's ${key} does not carry exactly the one probe stylesheet ${PROBE_CSS}`);
  }
}
const PROBE_CSS_PATH = `/${PROBE_CSS}`;
const RECHECK_CSS_PATH = '/assets/recheck-probe.css';

/** The extension an exposed module backs: the one whose entry the module's expose record names. */
function extensionOf(exposedModule: string): { id: string; entry: string; route?: string } {
  const entryId = exposeOf(exposedModule).entries[0];
  const extension = emitted.extensions.find((candidate) => candidate.entry === entryId);
  if (extension === undefined) throw new Error(`the fixture declares no extension for ${exposedModule}`);
  return extension;
}

/**
 * The token the address's `?screen=` carries for the screen an exposed module
 * backs: the extension's route without its leading slash, the name rule the
 * router itself uses (`releaseRecovery.ts`).
 */
function screenTokenOf(exposedModule: string): string {
  const route = extensionOf(exposedModule).route;
  if (typeof route !== 'string' || !route.startsWith('/')) {
    throw new Error(`the fixture declares no routed extension for ${exposedModule}`);
  }
  return route.slice(1);
}

/**
 * The probe package as the publish step (`packages:publish`) would list and
 * serve it: the record carries the entities and the `manifestUrl`, relative to
 * the package list; the served manifest carries the expose records, the unit
 * table and the fetch lists, its publicPath resolved to the fixture origin.
 */
const PROBE_MANIFEST_URL = 'mfe/style-gate-focus-mfe/mfe-manifest.json';
const probeRecord = {
  ...(emitted.domains !== undefined ? { domains: emitted.domains } : {}),
  entries: emitted.entries.map(({ id, requiredProperties, optionalProperties, actions, domainActions }) => ({
    id,
    requiredProperties,
    ...(optionalProperties !== undefined ? { optionalProperties } : {}),
    actions,
    domainActions,
  })),
  extensions: emitted.extensions,
  ...(emitted.schemas !== undefined ? { schemas: emitted.schemas } : {}),
  manifestUrl: PROBE_MANIFEST_URL,
};
const probeManifest = {
  id: emitted.manifest.id,
  metaData: {
    publicPath: `${FIXTURE_ORIGIN}/`,
    ...(emitted.manifest.metaData.sharedBase !== undefined ? { sharedBase: emitted.manifest.metaData.sharedBase } : {}),
  },
  exposes: emitted.manifest.exposes,
  units: emitted.manifest.units,
  lists: emitted.manifest.lists,
};

let server: Server;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', FIXTURE_ORIGIN).pathname);
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('bad request');
      return;
    }
    const path = normalize(pathname).replace(/^([/\\])+/, '');
    const emittedDir = join(FIXTURE, 'emitted');
    const file = join(emittedDir, path);
    // On Windows `/\..` normalizes to a UNC root, so the join alone does not
    // keep the path inside the build: answer 404 for anything outside it.
    const rel = relative(emittedDir, file);
    const inside = !rel.startsWith('..') && !isAbsolute(rel);
    const found = inside && existsSync(file) && statSync(file).isFile();
    res.writeHead(found ? 200 : 404, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      // The shell imports the fixture's modules from this origin, and a
      // cross-origin module script needs CORS: only the shell's own origin.
      'access-control-allow-origin': SHELL,
      'cache-control': 'no-cache',
    });
    res.end(found ? readFileSync(file) : 'not found');
  });
  await new Promise<void>((done) => server.listen(FIXTURE_PORT, '127.0.0.1', done));
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test.afterAll(async () => {
  // The browser opens connections ahead of its requests; close() waits for
  // one that carried none for good.
  await new Promise((done) => {
    server.close(done);
    server.closeAllConnections();
  });
});

test.use({ viewport: { width: 1280, height: 720 } });

/** Every gate armed in the current test, released in the cleanup. */
const armedGates = new Set<CssGate>();

/**
 * Holds the fixture's stylesheets at the network so a mounted fragment stays
 * behind a closed gate, and releases them by path. Armed before the
 * navigation; every path a test releases is released again in the cleanup.
 */
class CssGate {
  private holding = new Set<string>();
  private pending = new Map<string, () => void>();

  async arm(page: Page): Promise<void> {
    armedGates.add(this);
    await page.route(`${FIXTURE_ORIGIN}/assets/**`, async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (this.holding.has(pathname)) {
        await new Promise<void>((resolveHeld) => this.pending.set(pathname, resolveHeld));
      }
      await route.continue();
    });
  }

  hold(pathname: string): void {
    this.holding.add(pathname);
  }

  release(pathname: string): void {
    this.holding.delete(pathname);
    this.pending.get(pathname)?.();
    this.pending.delete(pathname);
  }

  releaseAll(): void {
    for (const pathname of [...this.holding]) this.release(pathname);
  }
}

/**
 * Serves the shell a package list extended with the probe package's record, and
 * answers that record's `manifestUrl` with the probe package's manifest.
 */
async function serveProbePackage(page: Page): Promise<void> {
  await page.route('**/generated-packages.json', async (route) => {
    const served = (await (await route.fetch()).json()) as unknown[];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-cache' },
      body: JSON.stringify([...served, probeRecord]),
    });
  });
  await page.route(`${SHELL}/${PROBE_MANIFEST_URL}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-cache' },
      body: JSON.stringify(probeManifest),
    });
  });
}

/** The innermost active element, read through open shadow roots, named. */
async function deepActive(page: Page): Promise<string> {
  return page.evaluate(() => {
    let active = document.activeElement;
    while (active instanceof Element && active.shadowRoot?.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    if (!(active instanceof Element)) return 'none';
    if (active.hasAttribute('data-probe-focus')) return 'probe-focus';
    if (active.hasAttribute('data-probe-hidden-action')) return 'probe-hidden-action';
    if (active.closest('[data-modal-layer]') !== null) {
      if (active.tagName === 'BUTTON') return 'close';
      if (active.getAttribute('tabindex') === '-1') return 'panel';
    }
    return active.tagName.toLowerCase();
  });
}

/**
 * Waits until the gate of `scope` is closed while the probe content is mounted
 * in it, or open, and answers the gate element.
 */
async function waitGate(page: Page, scope: 'screen' | 'modal', open: boolean): Promise<void> {
  const selector = scope === 'screen' ? '[data-mfe-screen-container]' : '[data-modal-layer]';
  await page.waitForFunction(
    ({ selector, open }) => {
      const gate = document.querySelector(`${selector} [data-mfe-style-gate]`);
      if (gate === null) return false;
      if (open) return gate.getAttribute('data-mfe-styles') === 'applied';
      // The probe content renders into a fragment's shadow root, which the
      // document's own querySelector does not pierce.
      let mounted = false;
      for (const host of document.querySelectorAll(`${selector} [data-extension-id]`)) {
        if (host.shadowRoot?.querySelector('[data-probe-root]') != null) mounted = true;
      }
      // The gate reads `failed` while its stylesheets have failed, so closed
      // here means anything but `applied`.
      return gate.getAttribute('data-mfe-styles') !== 'applied' && mounted;
    },
    { selector, open },
    { timeout: 30_000 },
  );
}

/** Two animation frames, so a closed gate has been on screen for a paint. */
async function twoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function saveShot(page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }): Promise<Buffer> {
  const shot = await page.screenshot(clip === undefined ? {} : { clip });
  writeFileSync(join(SCREENSHOT_DIR, name), shot);
  return shot;
}

/** The number of bytes the two PNG screenshots differ in, decoded in the page. */
async function differingBytes(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(async ({ a, b }) => {
    const decode = async (base64: string): Promise<Uint8ClampedArray> => {
      const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    };
    const [left, right] = await Promise.all([decode(a), decode(b)]);
    if (left.length !== right.length) return -1;
    let differing = 0;
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) differing += 1;
    }
    return differing;
  }, { a: a.toString('base64'), b: b.toString('base64') });
}

test.afterEach(async ({ page }) => {
  // A held request that is never released would keep its route handler
  // waiting: release them all before the routes go.
  for (const gate of armedGates) gate.releaseAll();
  armedGates.clear();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test.describe.configure({ mode: 'serial' });

for (const mode of ['effect', 'autofocus'] as const) {
  test(`(a) focus at mount from ${mode === 'effect' ? 'a useEffect focus' : 'a React autoFocus'} survives the reveal`, async ({ page }) => {
    const css = new CssGate();
    await css.arm(page);
    css.hold(PROBE_CSS_PATH);
    await serveProbePackage(page);
    await page.goto(`${SHELL}/?screen=${screenTokenOf(mode === 'effect' ? './focus-effect' : './focus-autofocus')}`);
    await waitGate(page, 'screen', false);

    // The mount focus is in place while the gate is closed.
    expect(await deepActive(page)).toBe('probe-focus');
    await saveShot(page, `a-${mode}-closed.png`);

    css.release(PROBE_CSS_PATH);
    await waitGate(page, 'screen', true);
    // The same deep element, after the reveal.
    expect(await deepActive(page)).toBe('probe-focus');
    await saveShot(page, `a-${mode}-revealed.png`);
  });
}

test('(b) focus inside the content survives a re-close and its reveal', async ({ page }) => {
  const css = new CssGate();
  await css.arm(page);
  css.hold(PROBE_CSS_PATH);
  await serveProbePackage(page);
  await page.goto(`${SHELL}/?screen=${screenTokenOf('./focus-effect')}`);
  await waitGate(page, 'screen', false);
  css.release(PROBE_CSS_PATH);
  await waitGate(page, 'screen', true);
  expect(await deepActive(page)).toBe('probe-focus');

  // A later stylesheet closes the gate again; the focus stays through the
  // close and through two painted frames of it.
  css.hold(RECHECK_CSS_PATH);
  await page.evaluate((href) => {
    const host = document.querySelector('[data-mfe-screen-container] [data-extension-id]');
    if (host === null || host.shadowRoot === null) throw new Error('no fragment host');
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    host.shadowRoot.appendChild(link);
  }, `${FIXTURE_ORIGIN}${RECHECK_CSS_PATH}`);
  await waitGate(page, 'screen', false);
  await twoFrames(page);
  expect(await deepActive(page)).toBe('probe-focus');
  await saveShot(page, 'b-reclosed.png');

  css.release(RECHECK_CSS_PATH);
  await waitGate(page, 'screen', true);
  expect(await deepActive(page)).toBe('probe-focus');
});

test('(c) real clicks on hidden content do nothing; the pointer-events auto descendant still takes its click', async ({ page }) => {
  const css = new CssGate();
  await css.arm(page);
  css.hold(PROBE_CSS_PATH);
  await serveProbePackage(page);
  await page.goto(`${SHELL}/?screen=${screenTokenOf('./focus-effect')}`);
  await waitGate(page, 'screen', false);

  const counter = page.locator('[data-probe-counter]');
  const box = await counter.boundingBox();
  if (box === null) throw new Error('the hidden counter button has no box');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  // What the hit point answers once the click has gone out: the hidden
  // button is untouchable, so the hit goes to the element the shell paints
  // behind the closed gate, never to the fragment host or anything in it.
  await page.mouse.click(x, y);
  const hit = await page.evaluate(
    ({ x, y }) => {
      const element = document.elementFromPoint(x, y);
      if (element === null) return { name: 'nothing', inFragment: false };
      return {
        name: `${element.tagName.toLowerCase()}${element.hasAttribute('data-mfe-style-gate') ? '(gate)' : ''}`,
        inFragment: element.closest('[data-extension-id]') !== null,
      };
    },
    { x, y },
  );
  expect(hit.inFragment).toBe(false);

  await page.mouse.click(x, y);
  await page.mouse.click(x, y);
  expect(await page.locator('[data-probe-count]').textContent()).toBe('0');

  // The documented exception: a descendant that declares its own
  // `pointer-events: auto` overrides what it inherits, and takes the click.
  const auto = page.locator('[data-probe-auto]');
  const autoBox = await auto.boundingBox();
  if (autoBox === null) throw new Error('the auto descendant has no box');
  await page.mouse.click(autoBox.x + autoBox.width / 2, autoBox.y + autoBox.height / 2);
  expect(await page.locator('[data-probe-auto-count]').textContent()).toBe('1');
  await saveShot(page, 'c-closed-gate.png');

  // The hit record for the report: the elementFromPoint answer at the hidden
  // button's coordinates, after the clicks - what the shell paints behind the
  // closed gate takes the click the hidden button cannot.
  const evidence = { hiddenButtonHit: hit.name, clickPoint: { x, y } };
  writeFileSync(join(SCREENSHOT_DIR, 'c-click-evidence.json'), JSON.stringify(evidence, null, 2));

  // The positive control: once the gate is open the same button takes a real
  // click. The stylesheet the reveal applies moves it, so it is measured
  // again; the count it shows proves the three clicks above did not land.
  css.release(PROBE_CSS_PATH);
  await waitGate(page, 'screen', true);
  const openBox = await counter.boundingBox();
  if (openBox === null) throw new Error('the revealed counter button has no box');
  await page.mouse.click(openBox.x + openBox.width / 2, openBox.y + openBox.height / 2);
  expect(await page.locator('[data-probe-count]').textContent()).toBe('1');
});

test('(d) in a shell modal, Tab and Shift+Tab from the panel, the close button and a preserved hidden focus never land on hidden controls', async ({ page }) => {
  const css = new CssGate();
  await css.arm(page);
  css.hold(PROBE_CSS_PATH);
  await serveProbePackage(page);
  // The popup domain's page-load address: the router reads it and dispatches
  // the `mount_ext` itself, and the modal opens around its closed gate.
  await page.goto(`${SHELL}/?popup=gate-popup`);
  await waitGate(page, 'modal', false);

  css.release(PROBE_CSS_PATH);
  await waitGate(page, 'modal', true);

  // A user's focus inside the modal's content, then a later stylesheet closes
  // the gate again around it.
  await page.locator('[data-probe-focus]').focus();
  css.hold(RECHECK_CSS_PATH);
  await page.evaluate((href) => {
    const host = document.querySelector('[data-modal-layer] [data-extension-id]');
    if (host === null || host.shadowRoot === null) throw new Error('no fragment host in the modal');
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    host.shadowRoot.appendChild(link);
  }, `${FIXTURE_ORIGIN}${RECHECK_CSS_PATH}`);
  await waitGate(page, 'modal', false);
  await twoFrames(page);
  expect(await deepActive(page)).toBe('probe-focus');
  await saveShot(page, 'd-modal-closed.png');

  const landed: string[] = [];
  const press = async (key: string): Promise<string> => {
    await page.keyboard.press(key);
    const where = await deepActive(page);
    landed.push(`${key} -> ${where}`);
    expect(where).not.toBe('probe-hidden-action');
    return where;
  };

  // From the preserved hidden focus: forward wraps to the panel, backward
  // steps to the close button.
  expect(await press('Tab')).toBe('panel');
  await page.locator('[data-probe-focus]').focus();
  expect(await press('Shift+Tab')).toBe('close');

  // From the close button: the two allowed controls, wrapping.
  await page.locator('[data-modal-layer] button[type="button"]').first().focus();
  expect(await deepActive(page)).toBe('close');
  expect(await press('Tab')).toBe('panel');
  expect(await press('Shift+Tab')).toBe('close');

  // From the panel: to the close button and back.
  await page.evaluate(() => {
    const panel = document.querySelector('[data-modal-layer] div[tabindex="-1"]');
    if (!(panel instanceof HTMLElement)) throw new Error('no modal panel');
    panel.focus();
  });
  expect(await deepActive(page)).toBe('panel');
  expect(await press('Tab')).toBe('close');
  expect(await press('Tab')).toBe('panel');
  expect(await press('Shift+Tab')).toBe('close');
  expect(await press('Shift+Tab')).toBe('panel');

  writeFileSync(join(SCREENSHOT_DIR, 'd-modal-tab-landings.json'), JSON.stringify(landed, null, 2));
  css.release(RECHECK_CSS_PATH);
});

test('(e) a dialog, a popover and the backdrop opened while the gate is closed paint nothing until the reveal', async ({ page }) => {
  const css = new CssGate();
  await serveProbePackage(page);

  // The page behind, with no probe screen and no top-layer content: the shell
  // header band the probe's dialog and popover are pinned over.
  await page.goto(`${SHELL}/`);
  await page.waitForFunction(() => document.querySelector('[data-mfe-screen-container]') !== null, undefined, { timeout: 60_000 });
  const band = { x: 0, y: 0, width: 1280, height: 48 };
  const reference = await saveShot(page, 'e-band-reference.png', band);

  await css.arm(page);
  css.hold(PROBE_CSS_PATH);
  await page.goto(`${SHELL}/?screen=${screenTokenOf('./toplayer')}`);
  await page.waitForFunction(
    () => {
      const gate = document.querySelector('[data-mfe-screen-container] [data-mfe-style-gate]');
      // The dialog and the popover live inside the fragment's shadow root,
      // which the document's own querySelector does not pierce.
      const host = document.querySelector('[data-mfe-screen-container] [data-extension-id]');
      const dialog = host?.shadowRoot?.querySelector('[data-probe-dialog]');
      const popover = host?.shadowRoot?.querySelector('[data-probe-popover]');
      return (
        gate !== null &&
        gate.getAttribute('data-mfe-styles') !== 'applied' &&
        dialog instanceof HTMLDialogElement &&
        dialog.open &&
        popover != null &&
        popover.matches(':popover-open')
      );
    },
    undefined,
    { timeout: 30_000 },
  );

  // Closed gate: the dialog, the popover and the backdrop paint nothing over
  // the header band - not one differing byte against the page behind.
  const closed = await saveShot(page, 'e-band-closed.png', band);
  expect(await differingBytes(page, reference, closed)).toBe(0);

  css.release(PROBE_CSS_PATH);
  await waitGate(page, 'screen', true);

  // The reveal: the same dialog and popover now paint, which is the control
  // that shows the comparison above could have seen them.
  const revealed = await saveShot(page, 'e-band-revealed.png', band);
  expect(await differingBytes(page, reference, revealed)).toBeGreaterThan(0);
});

/**
 * The reveal on evidence (cases f to h): the gate opens for a stylesheet link
 * only on that link's own observed `load`. A recorder installed before the
 * page's own scripts notes, on one clock (`performance.now()`), every link
 * that enters a fragment's shadow root with its `load` or `error`, every
 * change of a gate's `data-mfe-styles`, and, on every animation frame, whether
 * the screen gate is open and whether fragment content is in its shadow root.
 * With `syncContent`, the moment a stylesheet link is inserted into a shadow
 * root the recorder inserts a content element into that root in the same
 * call: a fragment that renders before its stylesheet's fate is known. A
 * link's address is read when the record is taken: the handler sets it after
 * the insertion.
 */
interface EvidenceRecord {
  links: Array<{ id: number; href: string; mark: number; insertedAt: number; loadAt?: number; errorAt?: number }>;
  transitions: Array<{ at: number; screen: boolean; from: string | null; to: string | null }>;
  frames: Array<{ at: number; open: boolean; content: boolean }>;
  contentAt?: number;
  marks: number[];
}

declare global {
  interface Window {
    __evidence?: EvidenceRecord;
    __evidenceNodes?: HTMLLinkElement[];
  }
}

function installEvidenceRecorder(options: { syncContent: boolean }): void {
  const record: EvidenceRecord = { links: [], transitions: [], frames: [], marks: [0] };
  window.__evidence = record;
  const nodes: HTMLLinkElement[] = [];
  window.__evidenceNodes = nodes;
  const seen = new WeakSet<Node>();
  let nextId = 0;

  const noteLink = (link: HTMLLinkElement): void => {
    if (seen.has(link)) {
      // The same node entering again would be reuse, not a fresh clone: it
      // gets a second entry the spec can see.
      record.links.push({ id: -1, href: link.href, mark: record.marks.length - 1, insertedAt: performance.now() });
      nodes.push(link);
      return;
    }
    seen.add(link);
    const entry = { id: (nextId += 1), href: link.href, mark: record.marks.length - 1, insertedAt: performance.now() } as EvidenceRecord['links'][number];
    record.links.push(entry);
    nodes.push(link);
    link.addEventListener('load', () => (entry.loadAt ??= performance.now()));
    link.addEventListener('error', () => (entry.errorAt ??= performance.now()));
  };
  const linksIn = (node: Node): HTMLLinkElement[] => {
    if (node instanceof HTMLLinkElement) return /(^|\s)stylesheet(\s|$)/i.test(node.rel) ? [node] : [];
    if (node instanceof Element || node instanceof DocumentFragment) {
      return Array.from(node.querySelectorAll<HTMLLinkElement>('link')).filter((link) => /(^|\s)stylesheet(\s|$)/i.test(link.rel));
    }
    return [];
  };
  const addContent = (root: ShadowRoot): void => {
    if (root.querySelector('[data-sync-content]') !== null) return;
    const content = document.createElement('p');
    content.setAttribute('data-sync-content', '');
    content.textContent = 'content rendered before the stylesheet settles';
    originalAppend.call(root, content);
    record.contentAt ??= performance.now();
  };
  const afterInsert = (parent: Node, nodes: Node[]): void => {
    const root = parent instanceof ShadowRoot ? parent : parent.getRootNode();
    if (!(root instanceof ShadowRoot)) return;
    for (const node of nodes) {
      for (const link of linksIn(node)) {
        noteLink(link);
        if (options.syncContent) addContent(root);
      }
    }
  };

  // The originals: the recorder's own content element goes in through them.
  const originalAppend = Node.prototype.appendChild;
  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.appendChild = function <T extends Node>(this: Node, node: T): T {
    const nodes = node instanceof DocumentFragment ? Array.from(node.childNodes) : [node];
    const result = originalAppend.call(this, node) as T;
    afterInsert(this, nodes);
    return result;
  };
  Node.prototype.insertBefore = function <T extends Node>(this: Node, node: T, child: Node | null): T {
    const nodes = node instanceof DocumentFragment ? Array.from(node.childNodes) : [node];
    const result = originalInsertBefore.call(this, node, child) as T;
    afterInsert(this, nodes);
    return result;
  };
  for (const proto of [Element.prototype, DocumentFragment.prototype] as Array<{ append(...nodes: Array<Node | string>): void; prepend(...nodes: Array<Node | string>): void }>) {
    for (const name of ['append', 'prepend'] as const) {
      const original = proto[name];
      proto[name] = function (this: Node, ...nodes: Array<Node | string>): void {
        const inserted = nodes.flatMap((node) =>
          typeof node === 'string' ? [] : node instanceof DocumentFragment ? Array.from(node.childNodes) : [node],
        );
        original.apply(this, nodes);
        afterInsert(this, inserted);
      };
    }
  }

  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const gate = mutation.target as Element;
      record.transitions.push({
        at: performance.now(),
        screen: gate.closest('[data-mfe-screen-container]') !== null,
        from: mutation.oldValue,
        to: gate.getAttribute('data-mfe-styles'),
      });
    }
  }).observe(document, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-mfe-styles'] });

  const frame = (): void => {
    const gate = document.querySelector('[data-mfe-screen-container] [data-mfe-style-gate]');
    let content = false;
    for (const host of document.querySelectorAll('[data-mfe-screen-container] [data-extension-id]')) {
      const root = host.shadowRoot;
      if (root !== null && root.querySelector('[data-sync-content], [data-probe-root]') !== null) content = true;
    }
    record.frames.push({ at: performance.now(), open: gate?.getAttribute('data-mfe-styles') === 'applied', content });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/**
 * Gives the shell page `policy` as its Content-Security-Policy, through a
 * `<meta>` element put into the head as soon as the parser creates it, so
 * it governs every stylesheet the fragments request later. Not a response
 * header: a document a route answers loses its loopback address space, and
 * the browser then refuses its fetches to the fixture origin. The page's
 * violation reports are recorded in `window.__violations`.
 */
async function serveShellWithPolicy(page: Page, policy: string): Promise<void> {
  await page.addInitScript((policy) => {
    const violations: string[] = [];
    (window as unknown as { __violations: string[] }).__violations = violations;
    document.addEventListener('securitypolicyviolation', (event) => {
      violations.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
    const observer = new MutationObserver(() => {
      if (document.head === null) return;
      observer.disconnect();
      const meta = document.createElement('meta');
      meta.httpEquiv = 'Content-Security-Policy';
      meta.content = policy;
      document.head.insertBefore(meta, document.head.firstChild);
    });
    observer.observe(document, { childList: true, subtree: true });
  }, policy);
}

const violations = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __violations: string[] }).__violations);

/** The extension id of the screen an exposed module backs. */
function extensionIdOf(exposedModule: string): string {
  return extensionOf(exposedModule).id;
}

/** Waits `count` animation frames in the page. */
async function frames(page: Page, count: number): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let left = count;
        const step = (): void => {
          left -= 1;
          if (left <= 0) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count,
  );
}

const evidence = (page: Page): Promise<EvidenceRecord> =>
  page.evaluate(() => {
    const record = window.__evidence as EvidenceRecord;
    const nodes = window.__evidenceNodes ?? [];
    record.links.forEach((link, index) => {
      link.href = nodes[index].href;
    });
    return JSON.parse(JSON.stringify(record)) as EvidenceRecord;
  });

test('(f) a stylesheet the page policy blocks never opens the gate over content rendered before its error', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  });
  await serveProbePackage(page);
  // The fixture's origin is left out of style-src: the browser blocks its
  // stylesheet. Scripts are not restricted.
  await serveShellWithPolicy(page, "style-src 'self' 'unsafe-inline'");
  await page.addInitScript(installEvidenceRecorder, { syncContent: true });

  await page.goto(`${SHELL}/?screen=${screenTokenOf('./focus-effect')}`);
  await expect(page.getByRole('heading', { name: 'This screen could not be shown' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Its styles could not be loaded.')).toBeVisible();
  await frames(page, 30);

  const record = await evidence(page);
  writeFileSync(join(SCREENSHOT_DIR, 'f-csp-evidence.json'), JSON.stringify(record, null, 2));
  const blocked = record.links.filter((link) => link.href === `${FIXTURE_ORIGIN}${PROBE_CSS_PATH}`);
  expect(blocked.length).toBeGreaterThan(0);
  const errorAt = Math.min(...blocked.map((link) => link.errorAt ?? Number.POSITIVE_INFINITY));
  expect(Number.isFinite(errorAt)).toBe(true);
  expect(blocked.every((link) => link.loadAt === undefined)).toBe(true);

  // The content was in the shadow root before the error decided anything.
  expect(record.contentAt).toBeDefined();
  expect(record.contentAt as number).toBeLessThan(errorAt);

  // Frames were sampled from before the insertion through the error and
  // after it, with the content in place. The error can come before the next
  // frame; the transition record below covers that window, since an open
  // mark between two frames would still be recorded there.
  expect(record.frames.some((frame) => frame.at < (record.contentAt as number))).toBe(true);
  expect(record.frames.filter((frame) => frame.at > errorAt && frame.content).length).toBeGreaterThanOrEqual(30);
  // Not one sampled frame had the screen gate open, and the gate never
  // carried the open mark at all, even between two frames.
  expect(record.frames.filter((frame) => frame.open)).toEqual([]);
  expect(record.transitions.filter((transition) => transition.screen && transition.to === 'applied')).toEqual([]);

  // The page policy is what blocked it.
  expect(await violations(page)).toContain(`style-src-elem ${FIXTURE_ORIGIN}${PROBE_CSS_PATH}`);

  // The shell names the address that did not load, and claims no cause.
  const lines = warnings.filter((line) => line.includes('[mfeStyleWatch]'));
  expect(lines.length).toBe(1);
  expect(lines[0]).toContain(`${FIXTURE_ORIGIN}${PROBE_CSS_PATH}`);
  expect(lines[0]).not.toMatch(/CSP|Content-Security-Policy/i);
});

test('(g) a screen mounted, left and mounted again reveals each time only after its own stylesheet links load', async ({ page }) => {
  await serveProbePackage(page);
  await page.addInitScript(installEvidenceRecorder, { syncContent: false });
  const effectId = extensionIdOf('./focus-effect');
  const autofocusId = extensionIdOf('./focus-autofocus');

  await page.goto(`${SHELL}/?screen=${screenTokenOf('./focus-effect')}`);
  await waitGate(page, 'screen', true);
  for (const next of [autofocusId, effectId]) {
    await page.evaluate(() => window.__evidence?.marks.push(performance.now()));
    await page.getByTestId(`menu-item-${next}`).click();
    await page.waitForFunction(
      (id) => {
        const host = document.querySelector(`[data-mfe-screen-container] [data-extension-id="${id}"]`);
        const gate = host?.closest('[data-mfe-style-gate]');
        return host?.shadowRoot?.querySelector('[data-probe-root]') != null && gate?.getAttribute('data-mfe-styles') === 'applied';
      },
      next,
      { timeout: 30_000 },
    );
  }

  const record = await evidence(page);
  writeFileSync(join(SCREENSHOT_DIR, 'g-reuse-evidence.json'), JSON.stringify(record, null, 2));
  // No link node entered a shadow root twice: every mount got fresh nodes.
  expect(record.links.filter((link) => link.id === -1)).toEqual([]);
  expect(record.marks.length).toBe(3);
  for (let mark = 0; mark < record.marks.length; mark += 1) {
    const links = record.links.filter((link) => link.mark === mark);
    // The fixture's own stylesheet is among them on every mount, the second
    // effect mount included.
    expect(links.some((link) => link.href === `${FIXTURE_ORIGIN}${PROBE_CSS_PATH}`)).toBe(true);
    const firstInsert = Math.min(...links.map((link) => link.insertedAt));
    const reveal = record.transitions.find(
      (transition) => transition.screen && transition.to === 'applied' && transition.at > firstInsert,
    );
    expect(reveal).toBeDefined();
    // Every link of this mount had its own load, and the reveal followed the
    // last of them.
    for (const link of links) {
      expect(link.loadAt, `${link.href} (mount ${mark})`).toBeDefined();
      expect(link.loadAt as number).toBeLessThanOrEqual((reveal as { at: number }).at);
    }
  }
});

test('(h) a stylesheet from another origin without CORS reveals on its load, with its rules unreadable', async ({ page }) => {
  await serveProbePackage(page);
  await serveShellWithPolicy(page, `style-src 'self' 'unsafe-inline' ${FIXTURE_ORIGIN}`);
  // The stylesheet is answered without any CORS header.
  await page.route(`${FIXTURE_ORIGIN}${PROBE_CSS_PATH}`, async (route) => {
    const response = await route.fetch();
    const headers = Object.fromEntries(
      Object.entries(response.headers()).filter(([name]) => !name.toLowerCase().startsWith('access-control-')),
    );
    await route.fulfill({ response, headers });
  });
  await page.addInitScript(installEvidenceRecorder, { syncContent: false });

  await page.goto(`${SHELL}/?screen=${screenTokenOf('./focus-effect')}`);
  await waitGate(page, 'screen', true);

  const reading = await page.evaluate((href) => {
    const host = document.querySelector('[data-mfe-screen-container] [data-extension-id]');
    const root = host?.shadowRoot;
    const link = Array.from(root?.querySelectorAll('link') ?? []).find((candidate) => candidate.href === href);
    let rulesError = 'none';
    try {
      void link?.sheet?.cssRules;
    } catch (error) {
      rulesError = (error as DOMException).name;
    }
    const probe = root?.querySelector('.probe');
    const style = probe ? getComputedStyle(probe) : null;
    return { hasSheet: link?.sheet != null, rulesError, display: style?.display, padding: style?.paddingTop };
  }, `${FIXTURE_ORIGIN}${PROBE_CSS_PATH}`);
  const record = await evidence(page);
  writeFileSync(join(SCREENSHOT_DIR, 'h-cross-origin-evidence.json'), JSON.stringify({ reading, record }, null, 2));

  expect(await violations(page)).toEqual([]);
  expect(reading.hasSheet).toBe(true);
  expect(reading.rulesError).toBe('SecurityError');
  // The rules apply all the same: `.probe` is a flex row with 8px padding.
  expect(reading.display).toBe('flex');
  expect(reading.padding).toBe('8px');
  const link = record.links.find((candidate) => candidate.href === `${FIXTURE_ORIGIN}${PROBE_CSS_PATH}`);
  expect(link?.loadAt).toBeDefined();
  const reveal = record.transitions.find((transition) => transition.screen && transition.to === 'applied');
  expect(reveal).toBeDefined();
  expect(link?.loadAt as number).toBeLessThanOrEqual((reveal as { at: number }).at);
});

/**
 * Where the deep active element sits: inside the screen's gate (the fragment
 * included, through its shadow host), or outside it, named by its tag.
 */
async function activeOutsideGate(page: Page): Promise<{ inGate: boolean; name: string }> {
  return page.evaluate(() => {
    let active = document.activeElement;
    while (active instanceof Element && active.shadowRoot?.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    if (!(active instanceof Element)) return { inGate: false, name: 'none' };
    const gate = document.querySelector('[data-mfe-screen-container] [data-mfe-style-gate]');
    let node: Node | null = active;
    while (node !== null) {
      if (node === gate) break;
      const root = node.getRootNode();
      node = node.parentNode ?? (root instanceof ShadowRoot ? root.host : null);
    }
    const label = active.getAttribute('aria-label') ?? active.textContent?.trim().slice(0, 40) ?? '';
    return { inGate: node !== null, name: `${active.tagName.toLowerCase()} ${label}`.trim() };
  });
}

test('(i) error card: nothing of the fragment is reachable or laid out, and a late load opens the gate', async ({ page }) => {
  const css = new CssGate();
  await css.arm(page);
  css.hold(PROBE_CSS_PATH);
  await serveProbePackage(page);
  await page.goto(`${SHELL}/?screen=${screenTokenOf('./focus-effect')}`);
  await waitGate(page, 'screen', false);

  // The stylesheet is still held after the bound: the error card shows.
  const container = page.locator('[data-mfe-screen-container]');
  const card = container.getByRole('alert');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await twoFrames(page);
  const gate = container.locator('[data-mfe-style-gate]');
  // The watch writes the failed state into the DOM at once; the card shows it.
  expect(await gate.getAttribute('data-mfe-styles')).toBe('failed');

  // The gate under the card takes no room.
  const box = await gate.evaluate((element) => ({
    display: getComputedStyle(element).display,
    height: element.getBoundingClientRect().height,
  }));
  expect.soft(box.display === 'none' || box.height === 0, JSON.stringify(box)).toBe(true);
  await saveShot(page, 'i-card.png');

  // Tab and Shift+Tab from Retry never reach the gate or the fragment in it.
  const retry = container.getByRole('button', { name: 'Retry' });
  for (const key of ['Tab', 'Shift+Tab']) {
    await retry.focus();
    expect((await activeOutsideGate(page)).inGate).toBe(false);
    for (let step = 1; step <= 6; step += 1) {
      await page.keyboard.press(key);
      const active = await activeOutsideGate(page);
      expect.soft(active.inGate, `${key} x${step} reached ${active.name}`).toBe(false);
    }
  }

  // A late load opens the gate and the card goes. Where focus lands is not
  // asserted: it was given up with the room.
  css.release(PROBE_CSS_PATH);
  await waitGate(page, 'screen', true);
  await expect(card).toHaveCount(0);
  await saveShot(page, 'i-late-open.png');
});
