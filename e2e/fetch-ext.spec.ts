import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { HELLO_WORLD_EXTENSION_ID } from './extensionIds.mjs';
import { SHELL_PORT } from './ports.mjs';
import { waitForMountedScreen } from './mountedScreen';

/**
 * fetch_ext on init: an extension that declares the fetch_ext action on its
 * `init` lifecycle stage has its files requested when it is registered, nothing
 * of it is evaluated before its mount, and the mount issues no second request
 * for them.
 *
 * The extension is registered at run time through the host's registry, on the
 * entry of the blank fixture (untouched until then), with an `init` hook whose
 * chain is one fetch_ext action. What is observable: the requests to the
 * fixture's origin, and the modules the browser parses from blob URLs (how the
 * runtime evaluates a unit).
 */

const scheme = process.env.E2E_PROTOCOL === 'h2' ? 'https' : 'http';
const SHELL = `${scheme}://localhost:${SHELL_PORT}`;
const MFE_PACKAGES = resolve(import.meta.dirname, '..', 'template-mfe', 'src-app', 'mfe_packages');

const FETCH_EXT = 'gts.frontx.mfes.comm.action.v1~frontx.mfes.ext.fetch_ext.v1~';
const MOUNT_EXT = 'gts.frontx.mfes.comm.action.v1~frontx.mfes.ext.mount_ext.v1~';
const INIT = 'gts.frontx.mfes.lifecycle.stage.v1~frontx.mfes.lifecycle.init.v1';
const SCREEN_DOMAIN = 'gts.frontx.mfes.ext.domain.v1~frontx.screensets.layout.screen.v1';
const BLANK_ENTRY = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.blank.mfe.home.v1';
const FETCHED_EXTENSION_ID =
  'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~frontx.e2e.screens.fetched.v1';

function blankOrigin(): string {
  const pkg = JSON.parse(readFileSync(resolve(MFE_PACKAGES, '_blank-mfe', 'package.json'), 'utf-8'));
  const match = /--port\s+(\d+)/.exec(pkg.scripts?.preview ?? '');
  if (match === null) throw new Error('_blank-mfe: scripts.preview names no --port');
  return `${scheme}://localhost:${Number(match[1])}`;
}

const BLANK_ORIGIN = blankOrigin();
const LIFECYCLE_CHUNK = /\/assets\/lifecycle-[^/]*\.js$/;

async function boot(page: Page): Promise<void> {
  await page.goto(`${SHELL}/`);
  await expect(page.locator('#root')).not.toBeEmpty({ timeout: 60_000 });
  await waitForMountedScreen(page, HELLO_WORLD_EXTENSION_ID, 60_000);
  await page.waitForLoadState('networkidle');
}

/** Runs `body` in the page with the shell's registry, read from the React tree the way a component reads it. */
async function withRegistry<T>(page: Page, body: string, args: Record<string, string>): Promise<T> {
  return page.evaluate(
    async ({ body, args }) => {
      type Fiber = { memoizedProps?: any; child?: Fiber; sibling?: Fiber };
      const root = document.getElementById('root') as any;
      const key = Object.keys(root).find((k) => k.startsWith('__reactContainer$'));
      if (!key) throw new Error('no React container on #root');
      let registry: any;
      const stack: Fiber[] = [root[key]];
      while (stack.length > 0 && registry === undefined) {
        const fiber = stack.pop()!;
        const props = fiber.memoizedProps;
        registry = props?.app?.mfeRegistry ?? props?.value?.mfeRegistry ?? props?.value?.app?.mfeRegistry;
        if (fiber.sibling) stack.push(fiber.sibling);
        if (fiber.child) stack.push(fiber.child);
      }
      if (!registry) throw new Error('the shell registry was not found in the React tree');
      const run = new Function('registry', 'args', `return (async () => { ${body} })();`);
      return run(registry, args);
    },
    { body, args },
  );
}

/** Registers the extension, declaring fetch_ext on its init stage, through the shell's registry. */
async function registerFetchingExtension(page: Page): Promise<void> {
  await withRegistry(
    page,
    `await registry.registerExtension({
      id: args.id,
      domain: args.domain,
      entry: args.entry,
      route: '/fetched',
      presentation: { label: 'Fetched', icon: 'lucide:home', order: 900 },
      lifecycle: [{
        stage: args.init,
        actions_chain: { action: { type: args.fetch, target: args.domain, payload: { subject: args.id } } },
      }],
    });`,
    { id: FETCHED_EXTENSION_ID, domain: SCREEN_DOMAIN, entry: BLANK_ENTRY, init: INIT, fetch: FETCH_EXT },
  );
}

/** Mounts the extension the way the shell does: a mount_ext action on its domain. */
async function mountFetchedExtension(page: Page): Promise<void> {
  await withRegistry(
    page,
    `void registry.executeActionsChain({
      action: { type: args.mount, target: args.domain, payload: { subject: args.id } },
    });`,
    { id: FETCHED_EXTENSION_ID, domain: SCREEN_DOMAIN, mount: MOUNT_EXT },
  );
}

test('an extension that declares fetch_ext on init: files at registration, nothing evaluated before mount, no second request at mount', async ({
  page,
}) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Debugger.enable');
  /** Modules the browser parsed from blob URLs: how the runtime evaluates a unit. */
  const evaluated: string[] = [];
  cdp.on('Debugger.scriptParsed', (e: { url?: string }) => {
    if (typeof e.url === 'string' && e.url.startsWith('blob:')) evaluated.push(e.url);
  });
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(BLANK_ORIGIN)) requests.push(request.url());
  });

  await boot(page);
  expect(requests).toEqual([]);

  const evaluatedBefore = evaluated.length;
  await registerFetchingExtension(page);

  // Registration: the extension's files are requested.
  await expect.poll(() => requests.filter((url) => LIFECYCLE_CHUNK.test(new URL(url).pathname)).length, {
    timeout: 60_000,
  }).toBeGreaterThan(0);
  await page.waitForLoadState('networkidle');
  const requestedAtRegistration = [...requests];
  expect(requestedAtRegistration.length).toBeGreaterThan(0);

  // Nothing is evaluated and nothing is mounted before the mount.
  expect(evaluated).toHaveLength(evaluatedBefore);
  await expect(page.locator(`[data-extension-id="${FETCHED_EXTENSION_ID}"]`)).toHaveCount(0);

  // The mount: the extension evaluates now, and its entry files are not requested again.
  await mountFetchedExtension(page);
  await waitForMountedScreen(page, FETCHED_EXTENSION_ID, 60_000);
  await page.waitForLoadState('networkidle');

  expect(evaluated.length).toBeGreaterThan(evaluatedBefore);
  const addedByMount = requests.slice(requestedAtRegistration.length);
  const repeated = addedByMount.filter((url) => requestedAtRegistration.includes(url));
  expect(repeated).toEqual([]);
  expect(addedByMount.filter((url) => LIFECYCLE_CHUNK.test(new URL(url).pathname))).toEqual([]);
  // The screen's own locale files and stylesheets are the only new requests.
  const allowed = [/\/assets\/[a-z]{2}(?:-[A-Za-z]+)?-[\w-]{8}\.js$/, /\.css$/];
  expect(addedByMount.filter((url) => !allowed.some((p) => p.test(new URL(url).pathname)))).toEqual([]);
});
