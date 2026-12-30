import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { menuItemTestId, BLANK_HOME_EXTENSION_ID, HELLO_WORLD_EXTENSION_ID } from './extensionIds.mjs';
import { SHELL_PORT } from './ports.mjs';
import { waitForMountedScreen, waitForRevealedScreen } from './mountedScreen';

/**
 * Compatibility: a microfrontend built by an older producer is rejected, and
 * only that microfrontend fails to load.
 *
 * `template-shell/__repo-tests__/fixtures/old-producer-blank-mfe` is a real older build: its manifest holds
 * `shared[]` and the older-producer fields and no `exposes`, `units` or
 * `lists`. It is served from its own origin next to the current shell. The
 * shell registers entities eagerly and asks `provideManifest` for the manifest
 * that serves an entry the first time that entry loads, so the older build
 * reaches the shell the way every manifest does: through the `manifestUrl` of
 * the blank package's record in `generated-packages.json`, whose answer is
 * replaced by the older manifest. The type system rejects that manifest when
 * the handler registers it, the load of the blank MFE fails, and every other
 * microfrontend of the package list loads.
 *
 * The generator's refusal of a build without `exposes` is covered by
 * `template-shell/__repo-tests__/mfe-manifest-older-producer.test.ts`.
 *
 * Runs on HTTP/1.1 only: the fixture origin is plain HTTP.
 */

test.skip(process.env.E2E_PROTOCOL === 'h2', 'the older-producer origin is plain HTTP');

const SHELL = `http://localhost:${SHELL_PORT}`;
const OLD_ORIGIN = 'http://localhost:3098';
const FIXTURE = resolve(
  import.meta.dirname,
  '..',
  'template-shell',
  '__repo-tests__',
  'fixtures',
  'old-producer-blank-mfe',
);
const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

interface Manifest {
  id: string;
  metaData: { publicPath: string };
  shared?: unknown[];
  exposes?: Record<string, unknown>;
}
interface PackageRecord {
  extensions?: Array<{ id: string; entry: string }>;
  manifestUrl: string;
}

/** The older build's own manifest, as the older producer wrote it. */
const emitted = JSON.parse(readFileSync(join(FIXTURE, 'emitted', 'mfe-manifest.json'), 'utf-8')) as {
  manifest: Manifest;
  entries: Array<Record<string, unknown>>;
};

let server: Server;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(new URL(req.url ?? '/', OLD_ORIGIN).pathname);
    } catch {
      res.writeHead(400, { 'access-control-allow-origin': '*' });
      res.end('bad request');
      return;
    }
    const path = normalize(decoded).replace(/^([/\\])+/, '');
    const file = join(FIXTURE, 'emitted', path);
    if (path.startsWith('..') || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'access-control-allow-origin': '*' });
      res.end('not found');
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'access-control-allow-origin': '*',
    });
    res.end(readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(3098, done));
});

test.afterAll(async () => {
  // The browser opens connections ahead of its requests; close() waits for
  // one that carried none for good.
  await new Promise((done) => {
    server.close(done);
    server.closeAllConnections();
  });
});

/** True for the package the older build replaces: the current blank microfrontend. */
const isBlank = (record: PackageRecord): boolean =>
  record.extensions?.some((extension) => extension.id === BLANK_HOME_EXTENSION_ID) === true;

/**
 * Answers the `manifestUrl` of the blank package's record with the older
 * manifest: the older build's own manifest, its `publicPath` resolved to the
 * origin that serves it, carries the `exposes` naming the entry (the older
 * producer wrote none, so the current served manifest is what binds the entry
 * to it). Every other package's manifest is served untouched.
 */
async function serveOlderManifestForBlank(page: Page): Promise<void> {
  const records = (await (await page.request.get(`${SHELL}/generated-packages.json`)).json()) as PackageRecord[];
  const blank = records.find(isBlank);
  if (blank === undefined) throw new Error('the package list names no record for the blank microfrontend');
  await page.route(`**/${blank.manifestUrl}`, async (route) => {
    const served = (await (await route.fetch()).json()) as Manifest;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-cache' },
      body: JSON.stringify({
        ...emitted.manifest,
        metaData: { ...emitted.manifest.metaData, publicPath: `${OLD_ORIGIN}/` },
        exposes: served.exposes,
      }),
    });
  });
}

test('the manifest the older build wrote carries shared[] and no exposes or unit table', () => {
  expect(emitted.manifest.metaData.publicPath).toBe('auto');
  expect(Array.isArray(emitted.manifest.shared) && emitted.manifest.shared.length > 0).toBe(true);
  expect('exposes' in emitted.manifest).toBe(false);
  expect('units' in emitted.manifest).toBe(false);
  expect('lists' in emitted.manifest).toBe(false);
});

test('the older manifest is rejected: only the blank MFE fails to load and every other MFE loads', async ({ page }) => {
  await serveOlderManifestForBlank(page);
  const oldRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().startsWith(OLD_ORIGIN)) oldRequests.push(new URL(r.url()).pathname);
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${SHELL}/`);
  await expect(page.locator('#root')).not.toBeEmpty({ timeout: 60_000 });

  // Another microfrontend of the package list loads and mounts.
  await page.getByTestId(menuItemTestId(HELLO_WORLD_EXTENSION_ID)).click();
  await waitForMountedScreen(page, HELLO_WORLD_EXTENSION_ID, 60_000);
  await waitForRevealedScreen(page, HELLO_WORLD_EXTENSION_ID, { timeout: 60_000 });

  // The blank MFE's load is refused for its manifest: the screen slot shows
  // the load failure, the blank screen never mounts, and nothing of the older
  // build is fetched from its origin.
  await page.getByTestId(menuItemTestId(BLANK_HOME_EXTENSION_ID)).click();
  await expect(page.getByText('This screen could not be loaded')).toBeVisible({ timeout: 30_000 });
  await expect(
    page.locator(`[data-mfe-screen-container] [data-extension-id="${BLANK_HOME_EXTENSION_ID}"]`),
  ).toHaveCount(0);
  expect(oldRequests).toEqual([]);

  // The failure stays with the blank MFE: the shell is alive and the other
  // microfrontend loads again.
  await page.getByTestId(menuItemTestId(HELLO_WORLD_EXTENSION_ID)).click();
  await waitForMountedScreen(page, HELLO_WORLD_EXTENSION_ID, 60_000);
  await waitForRevealedScreen(page, HELLO_WORLD_EXTENSION_ID, { timeout: 60_000 });
  expect(errors).toEqual([]);
});
