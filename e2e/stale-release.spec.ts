import { test, expect, chromium, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { LAZY_IMPORT_EXTENSION_ID, menuItemTestId } from './extensionIds.mjs';
import { waitForMountedScreen, waitForRevealedScreen } from './mountedScreen';
import {
  defaultReleaseA,
  prepareStaleRelease,
  rewriteFile,
  startStand,
  type Stand,
} from './staleRelease';
import { serverLogSettled, startStaleReleaseServer } from './staleReleaseServer.mjs';

/**
 * The visitor who holds an earlier release: a two-release end-to-end suite
 * for issue 134. A tab is opened on built release A; a changed release B is
 * published over the folder (`over`, the publish step keeps A's files) or in
 * place of it (`replace`, A's files are gone); the tab then asks for screens
 * whose chunks the release change renamed.
 *
 * Expectations are the TARGET behaviour. The cases marked `// red until:`
 * fail today and must keep failing until the fix they name lands; they are
 * not weakened and not flipped to `test.fail`.
 *
 * The suite builds nothing: it takes release A from `STALE_RELEASE_A` (by
 * default the dist the existing e2e server serves) and release B from
 * `STALE_RELEASE_B`; without that env the helper derives B from A in a temp
 * folder by renaming the host entry chunk, one screen's lifecycle chunk and
 * one boot shared unit (see staleRelease.ts). Both releases are served by the
 * tiny server of staleReleaseServer.mjs under two header modes.
 *
 * A release is a shell dist holding the package list `generated-packages.json`
 * and, per package, its bare manifest at `mfe/<package>/mfe-manifest.<hash>.json`,
 * named by the hash of its bytes. A tab registers the entities of the list it
 * fetched at boot and is handed a package's manifest, at the address that list
 * gives, when one of its screens first mounts; a release that changes code
 * changes the manifests, and with them their addresses in the list.
 */

/** The card the shell shows instead of a screen that did not load. */
const FAILURE_CARD_TEXT = 'This screen could not be loaded';

/** The reserved reload parameter of the boot fallback's reload link. */
const RESERVED_RELOAD_PARAM = '_reload';

/** One port per test: no two stands of the suite ever meet on a port. */
const PORT = {
  over: 4181,
  replace: 4182,
  prompt: 4183,
  naive: 4184,
  storedPage: 4185,
  blockedUnit: 4186,
  bfcache: 4187,
  guard: 4188,
  fallbackBoot: 4189,
  fallbackReload: 4190,
  otherOrigin: 4192,
  codeOnly: 4193,
  published: 4194,
};

/** The derivation is the same for the whole suite, so it runs once. */
let cachedRelease: ReturnType<typeof prepareStaleRelease> | undefined;
function staleRelease() {
  cachedRelease ??= prepareStaleRelease();
  return cachedRelease;
}

/** The derivation whose renamed screen belongs to a package other than the boot screen's; also run once. */
let cachedOtherPackageRelease: ReturnType<typeof prepareStaleRelease> | undefined;
function otherPackageRelease() {
  cachedOtherPackageRelease ??= prepareStaleRelease({ otherPackage: true });
  return cachedOtherPackageRelease;
}

let stand: Stand | undefined;

// The cases boot the shell up to three times and wait out two 11 s reload
// windows, which the configured 120 s test timeout does not always cover.
test.beforeEach(() => {
  test.setTimeout(240_000);
});

test.afterEach(async () => {
  if (stand) {
    await stand.dispose();
    stand = undefined;
  }
});

// The derived release B is the whole suite's fixture, so it stays servable
// until every test is done; only then is its temp folder removed.
test.afterAll(async () => {
  // The preparation is a promise; one that failed has already removed its
  // partial copy and has nothing to clean.
  const release = await cachedRelease?.catch(() => undefined);
  release?.cleanup();
  const otherPackage = await cachedOtherPackageRelease?.catch(() => undefined);
  otherPackage?.cleanup();
});

/** Console errors, page errors and the document requests the page made. */
function watchPage(page: Page) {
  const consoleErrors: string[] = [];
  const documents: string[] = [];
  page.on('console', (m) => {
    // Resource-load failures are asserted through the server's request log
    // below; the console's generic line would only duplicate them.
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('request', (r) => {
    if (r.resourceType() === 'document') documents.push(r.url());
  });
  return { consoleErrors, documents };
}

/** Opens the site and waits for the shell to have rendered. */
async function bootShell(page: Page, origin: string) {
  await page.goto(`${origin}/`);
  await expect(page.locator('#root')).not.toBeEmpty({ timeout: 60_000 });
}

/** Mounts a screen the way a visitor does: through the menu item's test id. */
async function mountScreen(page: Page, extensionId: string) {
  await page.getByTestId(menuItemTestId(extensionId)).click();
}

/** The extension id of the screen the container currently holds. */
function mountedScreenId(page: Page) {
  return page.evaluate(() => {
    const host = document.querySelector('[data-mfe-screen-container] [data-extension-id]');
    return host ? (host as HTMLElement).dataset.extensionId ?? '' : '';
  });
}

/** Every 4xx the server answered since `mark`. */
function notFoundSince(current: Stand, mark: number) {
  return current.server.log().slice(mark).filter((entry) => entry.status >= 400);
}

/**
 * The boot fallback's contract: an element marked `data-boot-fallback` is
 * visible within 10 s, it offers a control whose accessible name says the
 * page can be reloaded (a link or a button), and no screen is mounted in
 * `#root`. The locators pierce shadow roots.
 */
async function expectBootFallback(page: Page) {
  const fallback = page.locator('[data-boot-fallback]');
  await expect(fallback).toBeVisible({ timeout: 10_000 });
  await expect(
    fallback
      .getByRole('link', { name: /reload/i })
      .or(fallback.getByRole('button', { name: /reload/i }))
      .first(),
  ).toBeVisible();
  await expect(page.locator('#root [data-mfe-screen-container] [data-extension-id]')).toHaveCount(0);
}

test('T1 a tab opened on A keeps working after B is published over it (over, strict)', async ({ page }) => {
  const release = await staleRelease();
  stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.over });
  const { consoleErrors } = watchPage(page);
  await bootShell(page, stand.origin);
  await waitForMountedScreen(page, release.bootScreen.extensionId);
  await waitForRevealedScreen(page, release.bootScreen.extensionId);

  stand.publishOver();

  const mark = stand.server.mark();
  for (const screen of [release.screen, ...release.moreScreens]) {
    await mountScreen(page, screen.extensionId);
    await waitForMountedScreen(page, screen.extensionId);
    await waitForRevealedScreen(page, screen.extensionId);
  }
  expect(notFoundSince(stand, mark)).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('T2 a tab opened on A recovers onto the renamed screen after B replaces A (replace, strict)', async ({ page }) => {
  const release = await staleRelease();
  stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.replace });
  const { documents } = watchPage(page);
  await bootShell(page, stand.origin);
  await waitForMountedScreen(page, release.bootScreen.extensionId);
  await waitForRevealedScreen(page, release.bootScreen.extensionId);

  stand.publishReplace();

  const documentsBefore = documents.length;
  await mountScreen(page, release.screen.extensionId);
  // Within 15 s the requested screen is mounted; the page may reload once by
  // itself to get there.
  // red until: recovery on a changed release
  await waitForMountedScreen(page, release.screen.extensionId, 15_000);
  await waitForRevealedScreen(page, release.screen.extensionId, { timeout: 15_000 });
  expect(new URL(page.url()).searchParams.get('screen')).toBe(release.screen.token);
  expect(documents.length - documentsBefore).toBe(1);
  await expect(page.getByText(FAILURE_CARD_TEXT)).toHaveCount(0);
});

// The recovery asks before it navigates: a cancelable `frontx:release-reload`
// event on `window`, with the address it would reload to in `detail.url`. An
// app that holds unsaved input prevents the event, and the shell offers the
// card with a Reload control instead - which is how this case reaches the
// card on a built site without a second build and without switching the
// recovery's mode.
test('T3 the recovery of a changed release asks with a Reload control instead of reloading (replace, strict)', async ({
  page,
}) => {
  const release = await staleRelease();
  stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.prompt });
  const { documents } = watchPage(page);
  await page.addInitScript(() => {
    window.addEventListener('frontx:release-reload', (event) => event.preventDefault());
  });
  await bootShell(page, stand.origin);
  await waitForMountedScreen(page, release.bootScreen.extensionId);
  await waitForRevealedScreen(page, release.bootScreen.extensionId);

  stand.publishReplace();

  const documentsBefore = documents.length;
  await mountScreen(page, release.screen.extensionId);
  await expect(page.getByText('A new version is available')).toBeVisible({ timeout: 15_000 });
  const reload = page.getByRole('button', { name: /reload/i }).or(page.getByRole('link', { name: /reload/i }));
  await expect(reload).toBeVisible();
  // The address is not read here: the shell writes a screen into it only
  // once that screen has mounted, and this one has not. It is read after the
  // click, when the reload has brought the screen.
  await expect(page.getByText(FAILURE_CARD_TEXT)).toHaveCount(0);
  // The ask replaced the navigation: no document request happened before the
  // visitor clicks.
  expect(documents.length).toBe(documentsBefore);

  await reload.click();
  await waitForMountedScreen(page, release.screen.extensionId, 15_000);
  await waitForRevealedScreen(page, release.screen.extensionId, { timeout: 15_000 });
  expect(new URL(page.url()).searchParams.get('screen')).toBe(release.screen.token);
});

test('T4 a naive host serves a fresh list after a reload and the site recovers (replace, naive)', async ({ page }) => {
  const release = await staleRelease();
  stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.naive, mode: 'naive' });
  watchPage(page);
  await bootShell(page, stand.origin);
  await waitForMountedScreen(page, release.bootScreen.extensionId);
  await waitForRevealedScreen(page, release.bootScreen.extensionId);

  stand.publishReplace();

  // A new navigation, not a reload: the stored copies of the fixed-name files
  // come back while they are fresh.
  await page.goto(`${stand.origin}/`);
  await expect(page.locator('#root')).not.toBeEmpty({ timeout: 60_000 });
  await mountScreen(page, release.screen.extensionId);

  const mark = stand.server.mark();
  await page.reload();
  await expect(page.locator('#root')).not.toBeEmpty({ timeout: 60_000 });
  await serverLogSettled(stand.server);
  // red until: the list is fetched with no-cache
  const mounted = await mountedScreenId(page);
  expect([release.screen.extensionId, release.bootScreen.extensionId]).toContain(mounted);
  // The screen the reload produced is only user-visible once its style gate
  // has opened.
  await waitForRevealedScreen(page, mounted);
  await expect(page.getByText(FAILURE_CARD_TEXT)).toHaveCount(0);
  expect(notFoundSince(stand, mark)).toEqual([]);
});

test('T5 a stored page of A on a folder of B falls back instead of going blank (stored page)', async ({ page }) => {
  const release = await staleRelease();
  stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.storedPage });
  // The published folder is B, but index.html is A's: what a stored page or a
  // caching host hands the browser after the release. The case relies on A's
  // page booting into nothing - B has dropped A's host entry - which a real
  // release B that kept A's shell assets would not do; the stand's 404 switch
  // makes that precondition hold either way.
  stand.publishReplace();
  rewriteFile(join(stand.published, 'index.html'), readFileSync(join(release.releaseA, 'index.html')));
  stand.server.force404(basename(release.picks.hostEntry));

  await page.goto(`${stand.origin}/`);
  // red until: the boot fallback
  await expectBootFallback(page);
  await expect(page.locator('[data-mfe-screen-container] [data-extension-id]')).toHaveCount(0);
});

test('T6 a blocked boot shared unit falls back instead of going blank (boot unit blocked)', async ({ page }) => {
  const release = await staleRelease();
  stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.blockedUnit });
  // One boot shared unit of release A never reaches the browser.
  await page.route(`**/${release.picks.bootUnit}`, (route) => route.abort());

  await page.goto(`${stand.origin}/`);
  // red until: the boot fallback
  await expectBootFallback(page);
});

test('T7 a tab restored from the back-forward cache recovers onto the renamed screen (replace, strict)', async () => {
  const release = await staleRelease();
  const otherDir = mkdtempSync(join(tmpdir(), 'stale-release-other-'));
  writeFileSync(
    join(otherDir, 'index.html'),
    '<!doctype html><html><body><p>another origin page</p></body></html>',
  );
  const other = await startStaleReleaseServer({ root: otherDir, port: PORT.otherOrigin });
  // The browser the runner provides is launched with
  // `--disable-back-forward-cache` and never restores a page from the cache
  // (measured: pageshow reports persisted=false after a back step, with the
  // headless shell build and with that flag dropped). The full chromium build
  // in new headless mode does restore, so this case brings its own browser
  // without the flag.
  const browser = await chromium.launch({
    channel: 'chromium',
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
  });
  try {
    stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.bfcache });
    const page = await (await browser.newContext()).newPage();
    const { documents } = watchPage(page);
    await page.addInitScript(() => {
      window.addEventListener('pageshow', (event) => {
        (window as unknown as { __pageshowPersisted?: boolean }).__pageshowPersisted = (
          event as PageTransitionEvent
        ).persisted;
      });
    });
    await bootShell(page, stand.origin);
    await waitForMountedScreen(page, release.bootScreen.extensionId);
    await waitForRevealedScreen(page, release.bootScreen.extensionId);

    await page.goto(`${other.origin}/`);
    stand.publishReplace();
    // The restore from the cache answers late: the goBack call can time out
    // while the restore still happens, so the poll below is the measurement.
    await page.goBack({ timeout: 30_000 }).catch(() => {});

    // The tab came back from the back-forward cache with release A's realm
    // still alive.
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __pageshowPersisted?: boolean }).__pageshowPersisted ?? null), {
        timeout: 15_000,
      })
      .toBe(true);

    const documentsBefore = documents.length;
    await mountScreen(page, release.screen.extensionId);
    // red until: recovery
    await waitForMountedScreen(page, release.screen.extensionId, 15_000);
    await waitForRevealedScreen(page, release.screen.extensionId, { timeout: 15_000 });
    expect(new URL(page.url()).searchParams.get('screen')).toBe(release.screen.token);
    expect(documents.length - documentsBefore).toBe(1);
    await expect(page.getByText(FAILURE_CARD_TEXT)).toHaveCount(0);
  } finally {
    await browser.close();
    await other.close();
  }
});

test('T8 the recovery reloads once, then shows the card and keeps it (replace, strict)', async ({ page }) => {
  const release = await staleRelease();
  stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.guard });
  const { documents } = watchPage(page);
  await bootShell(page, stand.origin);
  await waitForMountedScreen(page, release.bootScreen.extensionId);
  await waitForRevealedScreen(page, release.bootScreen.extensionId);

  stand.publishReplace();
  // The renamed screen's new chunk of release B is gone too, and it is gone
  // before the tab asks for the screen: taken away only after the reload was
  // seen, the reloaded page may already hold the chunk and mount the screen.
  stand.server.force404(basename(release.screenChunkRelB));

  const documentsBefore = documents.length;
  await mountScreen(page, release.screen.extensionId);
  // The first automatic reload happens.
  // red until: recovery
  await expect
    .poll(() => documents.length, { timeout: 15_000 })
    .toBeGreaterThan(documentsBefore);

  // The reloaded page is on release B and holds B's list, so its own failed
  // mount finds the list unchanged: no reload, the failure card. The window
  // one automatic reload grants the next (AUTOMATIC_RELOAD_WINDOW_MS, 10 s)
  // has to pass before the absence of a second reload is a measurement and
  // not a wait.
  const afterFirstReload = documents.length;
  await page.waitForTimeout(11_000);
  expect(documents.length).toBe(afterFirstReload);
  await expect(page.getByText(FAILURE_CARD_TEXT)).toBeVisible();

  // The list changes once more (one more release), and the visitor retries:
  // the tab has already reloaded itself once, so this time it only asks.
  const listFile = join(stand.published, 'generated-packages.json');
  rewriteFile(listFile, Buffer.concat([readFileSync(listFile), Buffer.from('\n')]));
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('A new version is available')).toBeVisible({ timeout: 15_000 });
  // And it stays an ask: no document is fetched.
  await page.waitForTimeout(11_000);
  expect(documents.length).toBe(afterFirstReload);
  await expect(page.getByText('A new version is available')).toBeVisible();
});

test('T9 after a normal boot the fallback element is hidden and the address holds no reserved parameter', async ({
  page,
}) => {
  const release = await staleRelease();
  stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.fallbackBoot });
  const { consoleErrors } = watchPage(page);

  await bootShell(page, stand.origin);
  await waitForMountedScreen(page, release.bootScreen.extensionId);
  await waitForRevealedScreen(page, release.bootScreen.extensionId);

  // The app dismissed the fallback and the address it now owns is the one
  // the page was opened on: no reserved reload parameter, ever.
  await expect(page.locator('[data-boot-fallback]')).toBeHidden();
  expect(new URL(page.url()).searchParams.has(RESERVED_RELOAD_PARAM)).toBe(false);
  expect(consoleErrors).toEqual([]);
});

test('T10 an address with the reserved parameter mounts the screen it names and ends without the parameter', async ({
  page,
}) => {
  const release = await staleRelease();
  stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.fallbackReload });
  watchPage(page);

  // The address a reload from the fallback left behind: the screen token
  // the visitor asked for plus the reserved parameter.
  await page.goto(`${stand.origin}/?screen=${release.screen.token}&${RESERVED_RELOAD_PARAM}=1`);
  await waitForMountedScreen(page, release.screen.extensionId);
  await waitForRevealedScreen(page, release.screen.extensionId);

  expect(new URL(page.url()).searchParams.get('screen')).toBe(release.screen.token);
  expect(new URL(page.url()).searchParams.has(RESERVED_RELOAD_PARAM)).toBe(false);
});

// A package a tab opens for the first time after a release was published over
// the one the tab booted on. The package list names each manifest by the hash
// of its bytes, so the tab asks for the manifest of the list it booted with
// (A's files are kept by the publish step) and never receives B's manifest
// against the entries and schemas it registered from A.
test('T11 a package first opened after B is published over A is served the manifest A\'s list names (over, strict)', async ({
  page,
}) => {
  const release = await otherPackageRelease();
  const manifestUrlOf = (releaseDir: string) => {
    const records = JSON.parse(readFileSync(join(releaseDir, 'generated-packages.json'), 'utf-8')) as Array<{
      manifestUrl: string;
      extensions: Array<{ id: string }>;
    }>;
    return records.find((record) => record.extensions.some((e) => e.id === release.screen.extensionId))?.manifestUrl;
  };
  const manifestUrlA = manifestUrlOf(release.releaseA);
  const manifestUrlB = manifestUrlOf(release.releaseB);
  expect(manifestUrlA).toBe(release.screen.manifestUrl);
  expect(manifestUrlB).toBeDefined();
  test.skip(manifestUrlA === manifestUrlB, 'a real release B that left this package unchanged');
  // The release changed the package's manifest, so the list names it at another address.
  expect(readFileSync(join(release.releaseB, manifestUrlB!)).equals(readFileSync(join(release.releaseA, manifestUrlA!)))).toBe(false);

  stand = await startStand({ releaseA: release.releaseA, releaseB: release.releaseB, port: PORT.codeOnly });
  const { consoleErrors } = watchPage(page);
  await bootShell(page, stand.origin);
  await waitForMountedScreen(page, release.bootScreen.extensionId);
  await waitForRevealedScreen(page, release.bootScreen.extensionId);

  stand.publishOver();

  const mark = stand.server.mark();
  await mountScreen(page, release.screen.extensionId);
  await waitForMountedScreen(page, release.screen.extensionId);
  await waitForRevealedScreen(page, release.screen.extensionId);

  const asked = stand.server.log().slice(mark).map((entry) => entry.path);
  expect(asked).toContain(`/${manifestUrlA}`);
  expect(asked).not.toContain(`/${manifestUrlB}`);
  expect(notFoundSince(stand, mark)).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

// A package published into a built shell dist, without a shell rebuild: the
// command lays the package under `mfe/<package>/`, writes its bare manifest
// there and puts its record into the package list. Loading the shell from that
// dist mounts the package's screen, and its manifest is the first request for it.
test('T12 a package published into a built dist mounts, and its manifest is its first request', async ({ page }) => {
  const releaseA = defaultReleaseA();
  // The composed workspace the dist was built in: `packages:publish` reads its MFE packages.
  const shellRoot = dirname(releaseA);
  const dir = mkdtempSync(join(tmpdir(), 'stale-release-publish-'));
  try {
    const dist = join(dir, 'dist');
    cpSync(releaseA, dist, { recursive: true });

    // The built dist lacks the package: its folder and its record are gone.
    const listFile = join(dist, 'generated-packages.json');
    const records = JSON.parse(readFileSync(listFile, 'utf-8')) as Array<{
      extensions: Array<{ id: string }>;
      manifestUrl: string;
    }>;
    const extra = records.find((record) => record.extensions.some((e) => e.id === LAZY_IMPORT_EXTENSION_ID));
    expect(extra, 'the built dist lists the package to publish').toBeDefined();
    const manifestUrl = extra!.manifestUrl;
    const packageDir = manifestUrl.split('/')[1];
    rmSync(join(dist, 'mfe', packageDir), { recursive: true, force: true });
    writeFileSync(listFile, JSON.stringify(records.filter((record) => record !== extra)));
    expect(existsSync(join(dist, manifestUrl))).toBe(false);

    // The shell is not rebuilt: only the publish command runs. Every fixture
    // ships as a template example, which the command skips without the opt-in.
    execFileSync('npm', ['run', 'packages:publish', '--', '--dist', dist], {
      cwd: shellRoot,
      env: { ...process.env, FRONTX_INCLUDE_TEMPLATE_EXAMPLES: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const published = JSON.parse(readFileSync(listFile, 'utf-8')) as typeof records;
    const record = published.find((r) => r.extensions.some((e) => e.id === LAZY_IMPORT_EXTENSION_ID));
    expect(record?.manifestUrl).toBe(manifestUrl);
    const served = JSON.parse(readFileSync(join(dist, manifestUrl), 'utf-8')) as Record<string, unknown> & {
      metaData: { publicPath: string };
    };
    for (const key of ['manifest', 'entries', 'extensions', 'domains', 'schemas', 'labelDictionaries']) {
      expect(Object.keys(served), `the published manifest carries ${key}`).not.toContain(key);
    }
    expect(served.metaData.publicPath).toBe(`mfe/${packageDir}/`);

    const server = await startStaleReleaseServer({ root: dist, port: PORT.published });
    try {
      await bootShell(page, server.origin);
      await mountScreen(page, LAZY_IMPORT_EXTENSION_ID);
      await waitForMountedScreen(page, LAZY_IMPORT_EXTENSION_ID, 60_000);
      await waitForRevealedScreen(page, LAZY_IMPORT_EXTENSION_ID, { timeout: 60_000 });
      // The whole log from the server's start: nothing of the package precedes its manifest.
      const own = server
        .log()
        .map((entry) => entry.path)
        .filter((path) => path.startsWith(`/mfe/${packageDir}/`));
      expect(own[0]).toBe(`/${manifestUrl}`);
      expect(own.length).toBeGreaterThan(1);
    } finally {
      await server.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
