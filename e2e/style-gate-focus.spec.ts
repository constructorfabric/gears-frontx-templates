import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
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
 * its own origin by this spec and reaches the shell the way every manifest
 * does, through the aggregate `generated-mfe-manifests.json`, extended here by
 * request interception.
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


/** The one stylesheet the fixture's entries carry, from its own manifest. */
const emitted = JSON.parse(readFileSync(join(FIXTURE, 'emitted', 'mfe-manifest.json'), 'utf-8')) as {
  manifest: { id: string; metaData: { publicPath: string } };
  entries: Array<{ id: string; exposedModule: string; exposeAssets: { css: { sync: string[] } } }>;
  extensions: Array<Record<string, unknown>>;
  domains?: Array<Record<string, unknown>>;
};
const PROBE_CSS_PATH = `/${emitted.entries[0].exposeAssets.css.sync[0]}`;
const RECHECK_CSS_PATH = '/assets/recheck-probe.css';

/**
 * The token the address's `?screen=` carries for the screen an exposed module
 * backs: the extension's route without its leading slash, the name rule the
 * router itself uses (`releaseRecovery.ts`).
 */
function screenTokenOf(exposedModule: string): string {
  const entry = emitted.entries.find((candidate) => candidate.exposedModule === exposedModule);
  if (entry === undefined) throw new Error(`the fixture declares no entry for ${exposedModule}`);
  const extension = emitted.extensions.find((candidate) => (candidate as { entry?: string }).entry === entry.id) as
    | { route?: string }
    | undefined;
  const route = extension?.route;
  if (typeof route !== 'string' || !route.startsWith('/')) {
    throw new Error(`the fixture declares no routed extension for ${exposedModule}`);
  }
  return route.slice(1);
}

/** The package the aggregate gains, its publicPath resolved to the fixture origin. */
const probePackage = {
  ...emitted,
  manifest: {
    ...emitted.manifest,
    metaData: { ...emitted.manifest.metaData, publicPath: `${FIXTURE_ORIGIN}/` },
  },
};

let server: Server;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? '/', FIXTURE_ORIGIN).pathname)).replace(
      /^([/\\])+/,
      '',
    );
    const file = join(FIXTURE, 'emitted', path);
    res.writeHead(existsSync(file) && statSync(file).isFile() ? 200 : 404, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'access-control-allow-origin': '*',
      'cache-control': 'no-cache',
    });
    res.end(existsSync(file) && statSync(file).isFile() ? readFileSync(file) : 'not found');
  });
  await new Promise<void>((done) => server.listen(FIXTURE_PORT, done));
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test.afterAll(async () => {
  await new Promise((done) => server.close(done));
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

/** Serves the shell an aggregate extended with the probe package. */
async function serveAggregate(page: Page): Promise<void> {
  await page.route('**/generated-mfe-manifests.json', async (route) => {
    const served = (await (await route.fetch()).json()) as unknown[];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-cache' },
      body: JSON.stringify([...served, probePackage]),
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
      return !gate.hasAttribute('data-mfe-styles') && mounted;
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
    await serveAggregate(page);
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
  await serveAggregate(page);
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
  await serveAggregate(page);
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
  await serveAggregate(page);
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
  await serveAggregate(page);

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
        !gate.hasAttribute('data-mfe-styles') &&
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
