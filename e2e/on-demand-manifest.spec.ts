import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { BLANK_HOME_EXTENSION_ID, HELLO_WORLD_EXTENSION_ID, menuItemTestId } from './extensionIds.mjs';
import { SHELL_PORT } from './ports.mjs';
import { waitForMountedScreen } from './mountedScreen';

/**
 * On-demand manifests: the shell fetches the manifest aggregate once, and a
 * screen's manifest is supplied only when that screen first mounts.
 *
 * `provideManifest` answers from the aggregate already in hand, so its calls
 * leave no request of their own. What is observable on the wire is the aggregate
 * (one request per page) and the microfrontend's own origin: nothing of the
 * blank MFE is requested before its screen first mounts, its first mount loads
 * it, and a second mount, or several concurrent mounts of the same entry, load
 * it once.
 */

const scheme = process.env.E2E_PROTOCOL === 'h2' ? 'https' : 'http';
const SHELL = `${scheme}://localhost:${SHELL_PORT}`;
const MFE_PACKAGES = resolve(import.meta.dirname, '..', 'template-mfe', 'src-app', 'mfe_packages');

/** The port a fixture MFE is served from: its package's `preview --port`. */
function fixturePort(packageName: string): number {
  const pkg = JSON.parse(readFileSync(resolve(MFE_PACKAGES, packageName, 'package.json'), 'utf-8'));
  const match = /--port\s+(\d+)/.exec(pkg.scripts?.preview ?? '');
  if (match === null) throw new Error(`${packageName}: scripts.preview names no --port`);
  return Number(match[1]);
}

const BLANK_ORIGIN = `${scheme}://localhost:${fixturePort('_blank-mfe')}`;

/** What one page puts on the wire, as it happens. */
function watch(page: Page) {
  const aggregate: string[] = [];
  const blank: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/generated-mfe-manifests.json') && request.url().startsWith(SHELL)) {
      aggregate.push(request.url());
    }
    if (request.url().startsWith(BLANK_ORIGIN)) blank.push(url.pathname);
  });
  return {
    aggregate,
    blank,
    /** The requests for the blank MFE's own lifecycle chunk. */
    lifecycleChunks: () => blank.filter((path) => path.startsWith('/assets/lifecycle-') && path.endsWith('.js')),
  };
}

async function boot(page: Page): Promise<void> {
  await page.goto(`${SHELL}/`);
  await expect(page.locator('#root')).not.toBeEmpty({ timeout: 60_000 });
  // Boot is done once the shell's own first screen is mounted.
  await page.getByTestId(menuItemTestId(HELLO_WORLD_EXTENSION_ID)).click();
  await waitForMountedScreen(page, HELLO_WORLD_EXTENSION_ID, 60_000);
}

test('the aggregate is fetched once and a screen is supplied only on its first mount', async ({ page }) => {
  const wire = watch(page);
  await boot(page);

  // Boot registered every screen and fetched the aggregate once; the blank
  // MFE was not asked for.
  expect(wire.aggregate).toHaveLength(1);
  expect(wire.blank).toEqual([]);

  // Its first mount supplies its manifest and loads it.
  await page.getByTestId(menuItemTestId(BLANK_HOME_EXTENSION_ID)).click();
  await waitForMountedScreen(page, BLANK_HOME_EXTENSION_ID, 60_000);
  expect(wire.lifecycleChunks()).toHaveLength(1);
  // The screen's own lazy chunks (its locale) land after the mount.
  await page.waitForLoadState('networkidle');
  const afterFirstMount = wire.blank.length;

  // Leaving and coming back mounts it again without a second supply or load.
  await page.getByTestId(menuItemTestId(HELLO_WORLD_EXTENSION_ID)).click();
  await waitForMountedScreen(page, HELLO_WORLD_EXTENSION_ID, 60_000);
  await page.getByTestId(menuItemTestId(BLANK_HOME_EXTENSION_ID)).click();
  await waitForMountedScreen(page, BLANK_HOME_EXTENSION_ID, 60_000);
  expect(wire.blank).toHaveLength(afterFirstMount);
  expect(wire.aggregate).toHaveLength(1);
});

test('concurrent mounts of one entry supply its manifest and load it once', async ({ page }) => {
  const wire = watch(page);
  await boot(page);
  expect(wire.blank).toEqual([]);

  // Two mounts of the same screen in the same task, before either settles.
  await page.getByTestId(menuItemTestId(BLANK_HOME_EXTENSION_ID)).evaluate((item) => {
    (item as HTMLElement).click();
    (item as HTMLElement).click();
  });
  await waitForMountedScreen(page, BLANK_HOME_EXTENSION_ID, 60_000);

  expect(wire.lifecycleChunks()).toHaveLength(1);
  expect(wire.aggregate).toHaveLength(1);
});
