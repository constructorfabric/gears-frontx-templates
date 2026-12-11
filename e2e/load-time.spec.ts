import { test, type CDPSession, type Page } from '@playwright/test';

const scheme = process.env.E2E_PROTOCOL === 'h2' ? 'https' : 'http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { menuItemTestId, BLANK_HOME_EXTENSION_ID, HELLO_WORLD_EXTENSION_ID } from './extensionIds.mjs';
import { SHELL_PORT } from './ports.mjs';
import { waitForMountedScreen, waitForRevealedScreen, waitForSettledStylesheets, hasStyleGate } from './mountedScreen';
import { applyEnvCpuThrottle } from './cpuThrottle';

/**
 * Timing measurement: boot and MFE load-to-mount on the pinned throttled CDP
 * profile. The spec only measures and writes the medians; the load matrix
 * runner (`scripts/load-matrix/LoadMatrixRunner.mjs`) measures the merge base
 * and the tree under test through it and judges head against base at the
 * noise margin, the contract being
 * `cpt-frontx-workspace-templates-constraint-merge-base-gates`
 * (architecture/workspace-templates/DESIGN.md). There is no absolute
 * millisecond budget and no stored value.
 *
 * The server serves `E2E_SERVE_ROOT` (default: this repository). The spec
 * writes `load-time-results[-<profile>][-h2].json` (medians of `RUNS`
 * measured runs) into `E2E_RESULTS_DIR` (default `e2e/results`).
 *
 * Pinned throttle profile (the base and head are always measured under the
 * same one): Chrome DevTools "Fast 4G" network preset — ≈9 Mbps down, ≈1.5
 * Mbps up, 150 ms RTT — plus 4x CPU slowdown. MFE load is timed from the
 * mount action (menu click, issued after the default screen has mounted and
 * revealed) to the MFE mounted/rendered in the screen container, not to the
 * first remote-entry response. Next to load-to-mount the spec records
 * load-to-reveal (the same timer run until the screen's own
 * `[data-mfe-style-gate]` reports `data-mfe-styles="applied"`) and the
 * per-sample mount-to-reveal difference; a served tree without the style
 * gate (the merge base predates it) records the reveal as not measured.
 */

const SHELL = `${scheme}://localhost:${SHELL_PORT}`;
const RUNS = Number(process.env.LOAD_GATE_RUNS ?? 30);
const RESULTS_DIR = path.resolve(process.env.E2E_RESULTS_DIR ?? path.join('e2e', 'results'));
const RESULTS_FILE = path.join(
  RESULTS_DIR,
  `load-time-results` +
    `${process.env.E2E_PROFILE ? `-${process.env.E2E_PROFILE}` : ''}` +
    `${scheme === 'https' ? '-h2' : ''}.json`,
);

// Chrome DevTools "Fast 4G" preset: ~9 Mbps download, ~1.5 Mbps upload,
// 150 ms RTT, plus the decided 4x CPU slowdown. `E2E_PROFILE=office-lan`
// selects the second matrix cell: no network emulation and no CPU
// throttle (developer-machine office LAN). The pinned gate profile is
// unchanged; office-lan only adds a measurement column.
const PROFILES = {
  'fast-4g': {
    name: 'chrome-devtools-fast-4g',
    cpuThrottlingRate: 4,
    latency: 150,
    downloadThroughput: Math.round(9_000_000 / 8),
    uploadThroughput: Math.round(1_500_000 / 8),
  },
  'office-lan': {
    name: 'office-lan',
    cpuThrottlingRate: 1,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  },
} as const;
type ProfileName = keyof typeof PROFILES;
const PROFILE_NAME: ProfileName =
  (process.env.E2E_PROFILE as ProfileName) in PROFILES
    ? (process.env.E2E_PROFILE as ProfileName)
    : 'fast-4g';
const PROFILE = PROFILES[PROFILE_NAME];

async function applyThrottle(cdp: CDPSession) {
  if (PROFILE.cpuThrottlingRate > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: PROFILE.cpuThrottlingRate });
  }
  await cdp.send('Network.enable');
  if (PROFILE.downloadThroughput > 0) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: PROFILE.latency,
      downloadThroughput: PROFILE.downloadThroughput,
      uploadThroughput: PROFILE.uploadThroughput,
    });
  }
  await applyEnvCpuThrottle(cdp);
}

const BOOT_TIMEOUT = 300_000;
const MOUNT_TIMEOUT = 120_000;

type BootStage = 'document' | 'manifest' | 'unit' | 'static' | 'other';

interface NetRequest {
  url: string;
  stage: BootStage;
  start: number; // CDP monotonic seconds
  end?: number;
  bytes: number;
}

function stageOf(url: string): BootStage {
  const pathname = url.split('?')[0];
  if (pathname.includes('/shared/')) {
    return 'unit';
  }
  // Both shapes of the boot file and the manifests: the tree under test's
  // package list and its per-package manifests, and the merge base's aggregate.
  if (
    pathname.includes('generated-packages') ||
    pathname.includes('generated-mfe-manifests') ||
    pathname.includes('mfe-manifest')
  )
    return 'manifest';
  if (pathname.endsWith('/') || pathname.endsWith('.html')) return 'document';
  if (/\.(js|css|svg|png|woff2?|ttf|ico|json)$/.test(pathname)) return 'static';
  return 'other';
}

/** Attaches CDP Network listeners; call collect() after boot to read stats. */
function watchNetwork(cdp: CDPSession) {
  const requests = new Map<string, NetRequest>();
  cdp.on('Network.requestWillBeSent', (e: any) => {
    requests.set(e.requestId, {
      url: e.request.url,
      stage: stageOf(e.request.url),
      start: e.timestamp,
      bytes: 0,
    });
  });
  const finish = (e: any) => {
    const r = requests.get(e.requestId);
    if (r && r.end === undefined) {
      r.end = e.timestamp;
      r.bytes += e.encodedDataLength ?? 0;
    }
  };
  cdp.on('Network.loadingFinished', finish);
  cdp.on('Network.loadingFailed', finish);
  return requests;
}

/**
 * Sequential fetch rounds: a request's round is 1 + the deepest round of
 * any request that completed before it started — the designed model's
 * sequentiality (list data → one parallel batch → one round per lazy
 * target) measured as waterfall depth.
 */
export function waterfallDepth(requests: NetRequest[]): number {
  const sorted = [...requests]
    .filter((r) => r.end !== undefined)
    .sort((a, b) => a.start - b.start);
  const ended: { end: number; depth: number }[] = [];
  let max = 0;
  for (const r of sorted) {
    let d = 1;
    for (const e of ended) {
      if (e.end <= r.start && e.depth + 1 > d) d = e.depth + 1;
    }
    ended.push({ end: r.end!, depth: d });
    if (d > max) max = d;
  }
  return max;
}

interface BootBreakdown {
  requestCount: number;
  sequentialFetchRounds: number;
  unitFetchRounds: number;
  totalBytes: number;
  stages: Record<string, { count: number; bytes: number; transferMs: number; spanMs: number }>;
}

function bootBreakdown(requests: Map<string, NetRequest>): BootBreakdown {
  const all = [...requests.values()].filter((r) => r.end !== undefined);
  const stages: BootBreakdown['stages'] = {};
  for (const r of all) {
    const s = (stages[r.stage] ??= { count: 0, bytes: 0, transferMs: 0, spanMs: 0 });
    s.count += 1;
    s.bytes += r.bytes;
    s.transferMs += (r.end! - r.start) * 1000;
  }
  for (const stage of Object.keys(stages)) {
    const rs = all.filter((r) => r.stage === stage);
    stages[stage].spanMs =
      (Math.max(...rs.map((r) => r.end!)) - Math.min(...rs.map((r) => r.start))) * 1000;
    stages[stage].transferMs = Math.round(stages[stage].transferMs);
    stages[stage].spanMs = Math.round(stages[stage].spanMs);
  }
  return {
    requestCount: all.length,
    sequentialFetchRounds: waterfallDepth(all),
    unitFetchRounds: waterfallDepth(all.filter((r) => r.stage === 'unit')),
    totalBytes: all.reduce((n, r) => n + r.bytes, 0),
    stages,
  };
}

async function measureBoot(page: Page): Promise<number> {
  const t0 = Date.now();
  await page.goto(`${SHELL}/`, { waitUntil: 'commit' });
  await page.waitForFunction(() => {
    const el = document.getElementById('root');
    return el !== null && el.childElementCount > 0;
  }, undefined, { timeout: BOOT_TIMEOUT });
  return Date.now() - t0;
}

async function measureMfeLoad(page: Page): Promise<{ mount: number; reveal: number | null }> {
  // The shell mounts the default screen (the menu's first item, Hello World)
  // after boot; the timer starts only once it has, so the sample covers the
  // clicked MFE's load alone. The default screen's stylesheets are waited for
  // too, by the settle point both trees share (with or without the style
  // gate): every stylesheet link of its shadow root holds its sheet and all
  // the sheet's imports, so a sample does not start while they travel.
  await waitForMountedScreen(page, HELLO_WORLD_EXTENSION_ID, MOUNT_TIMEOUT);
  await waitForSettledStylesheets(page, HELLO_WORLD_EXTENSION_ID, MOUNT_TIMEOUT);
  // A tree without the style gate (the merge base predates it) cannot
  // measure a reveal: the wait is skipped and the reveal recorded as not
  // measured.
  const gate = await hasStyleGate(page);
  const t0 = Date.now();
  await page.getByTestId(menuItemTestId(BLANK_HOME_EXTENSION_ID)).click();
  await waitForMountedScreen(page, BLANK_HOME_EXTENSION_ID, MOUNT_TIMEOUT);
  const mount = Date.now() - t0;
  if (!gate) {
    return { mount, reveal: null };
  }
  await waitForRevealedScreen(page, BLANK_HOME_EXTENSION_ID, { timeout: MOUNT_TIMEOUT });
  return { mount, reveal: Date.now() - t0 };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

test('timing measurement: boot and MFE load-to-mount', async ({
  browser,
}) => {
  test.setTimeout(Math.max(1_800_000, RUNS * 40_000));
  const bootSamples: number[] = [];
  const mfeSamples: number[] = [];
  const mfeRevealSamples: (number | null)[] = [];
  const bootBreakdowns: BootBreakdown[] = [];

  for (let i = 0; i < RUNS; i++) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await applyThrottle(cdp);
    const net = watchNetwork(cdp);
    const b = await measureBoot(page);
    bootSamples.push(b);
    if (i === 0) bootBreakdowns.push(bootBreakdown(net));
    const { mount, reveal } = await measureMfeLoad(page);
    mfeSamples.push(mount);
    mfeRevealSamples.push(reveal);
    console.log(`run ${i + 1}/${RUNS}: boot=${b}ms mfe=${mount}ms reveal=${reveal ?? 'not measured'}ms`);
    await context.close();
  }

  // Load-to-reveal and the per-sample mount-to-reveal difference. A tree
  // without the style gate records no reveal: the fields are then absent
  // from the result and the runner reports the comparison as observational.
  const revealed = mfeRevealSamples.filter((r): r is number => r !== null);
  const mountToReveal = revealed.map((r, i) => r - mfeSamples[i]);
  const revealMeasured = revealed.length === mfeRevealSamples.length && revealed.length > 0;

  const result = {
    profile: PROFILE,
    runs: RUNS,
    medianBoot: median(bootSamples),
    medianMfe: median(mfeSamples),
    revealMeasured,
    ...(revealMeasured
      ? {
          medianMfeReveal: median(revealed),
          medianMfeMountToReveal: median(mountToReveal),
          mfeRevealSamples,
          mfeMountToRevealSamples: mountToReveal,
        }
      : {}),
    minBoot: Math.min(...bootSamples),
    minMfe: Math.min(...mfeSamples),
    bootBreakdowns,
    measuredAt: new Date().toISOString(),
  };
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(result, null, 2));
  console.log(
    `median boot=${result.medianBoot}ms median mfe=${result.medianMfe}ms` +
      (revealMeasured ? ` median mfe reveal=${result.medianMfeReveal}ms` : ' reveal=not measured'),
  );
});
