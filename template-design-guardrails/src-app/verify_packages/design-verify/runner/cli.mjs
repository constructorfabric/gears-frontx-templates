#!/usr/bin/env node
/**
 * design-verify runner - one command that turns the dev-only runtime
 * design-defect checker into repeatable evidence: drive the app in headless
 * Chrome across a routes x themes x widths matrix, call
 * `window.__frontxDesignDefects()` in every state, and emit findings.json
 * plus screenshots on a stable naming convention.
 *
 * This replaces the ad-hoc CDP scripts agents previously authored per run
 * (the guardrails pilot wrote and re-ran /tmp/verify.mjs + /tmp/shots.mjs
 * from scratch - minutes of throwaway harness work every time). The runner
 * is the owned form of that harness; the design skill's ban on
 * improvised browser automation stands, and this is the sanctioned path.
 *
 * Invocation (from the shell project root):
 *   npm run verify:ui --workspace=@gears-frontx/design-verify -- \
 *     --routes "/?screen=login,/?screen=tasks" [--design-md DESIGN.md]
 *
 * The default widths are 1440, 768, 390 and 320 CSS px and the default
 * themes light and dark.
 *
 * Every finding carries the gate the frontx-design skill's
 * rules/render-check.json gives its rule id, and a finding the per-screen
 * waiver file covers moves to its state's waived list (runner/waivers.mjs).
 *
 * See --help (runner/config.mjs USAGE) for every flag. Exit codes: 0 ran
 * (findings are advisory), 1 findings + --fail-on-findings, 2 environment
 * failure, an input the run cannot honour (a bad flag, baseline or waiver
 * file, a missing skill rule file) or a requested screenshot that could not
 * be produced - an unverified state is never reported as a pass.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs, expandMatrix, resolvePaths, resolveServerCwd, shotName, USAGE } from './config.mjs';
import { CdpSession, newTarget, withoutAddressSecrets } from './cdp.mjs';
import { findChrome, launchChrome } from './chrome.mjs';
import { isUrlReachable, waitForUrl, startServer } from './server.mjs';
import {
  buildReport,
  diffReports,
  exitCode,
  gateLookup,
  measuredScreens,
  pageErrorsSuffix,
  printable,
  summaryLines,
  sweepState,
} from './report.mjs';
import { appliedThemeExpression, themeSeedExpression } from './theme.mjs';
import { ContractError, designMdParser, isEntryPoint, projectRoot, readSkillJson } from './skill.mjs';
import { contrastPairs, contrastState, contrastThemeTracker, ContrastInputError, probeExpression } from './contrast.mjs';
import { coversRendered, loadWaivers, waiverReport, WaiverError } from './waivers.mjs';
import { NO_SHELL_GRACE_MS, SCREEN_STATE_EXPRESSION, menuRequest, screenRequest, screenVerdict } from './screen.mjs';

const SWEEP_LINE = /\[design-defects\]/;
/** The pause before a second look at a started command that the URL answered for. */
const SERVER_EXIT_RECHECK_MS = 500;
/** How long a headless Chrome may take to announce its DevTools endpoint. */
const CHROME_LAUNCH_TIMEOUT_MS = 20_000;
/** The exit code a shell reports for a death by each signal the run stops on. */
const SIGNAL_EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
const VERIFY_PKG_FAILURE = /\[verify-packages\].*(none installed|failed to load)/;

/** @param {string} base @param {string} route */
function joinUrl(base, route) {
  return `${base.replace(/\/$/, '')}/${route.replace(/^\//, '')}`;
}

/**
 * Loads an address in the session's page: leaves for about:blank first, then
 * navigates. The leave makes the navigation a real load even when the page
 * already stands at that address, or at one that differs from it only by a
 * fragment - such a navigation is a same-document one in Chrome and loads
 * nothing, so the app would keep the page it booted without the theme the
 * runner seeded. Each navigate of the two waits for its own commit
 * (runner/cdp.mjs navigate): the reply only says the navigation started, and
 * a command sent while the browser is still committing the blank page can
 * lose its reply - chrome-headless-shell does that on every load. A page is
 * loaded this way twice per state, before and after the theme seed, and to
 * the same address both times: the router rewrites the page's address once a
 * screen opens or fails, so a reload would open whatever screen the
 * rewritten address names, not the one asked for.
 *
 * @param {import('./cdp.mjs').CdpSession} session
 * @param {string} url the address as the person asked for it
 * @returns {Promise<void>}
 */
async function loadAddress(session, url) {
  await session.navigate('about:blank');
  await session.navigate(url);
}

/**
 * Menu-mode activation: click the sidebar item with this label and report
 * which screen it stands for. Menu mode walks the person's path one item at
 * a time - the click is what opens the screen, so the item's extension id,
 * read from its `menu-item-` test id, is what the screen state is judged
 * against. The shell names its menu items with that test id, so the label is
 * looked for among them first; only a page that carries no match there - a
 * project without this shell - falls back to the first `li`, `button` or
 * `a` with the label anywhere on it.
 *
 * @param {import('./cdp.mjs').CdpSession} session
 * @param {string} label
 * @returns {Promise<{extensionId?: string | null, error?: string}>}
 *   the clicked item's extension id (null when no `menu-item-` test id was
 *   found for the label), or why the item could not be clicked
 */
async function activateMenu(session, label) {
  const click = await session.evaluate(
    `(() => {
      const wanted = ${JSON.stringify(label)}.trim().toLowerCase();
      const withLabel = (selector) => Array.from(document.querySelectorAll(selector))
        .find((e) => e.textContent.trim().toLowerCase() === wanted);
      let el = withLabel('[data-testid^="menu-item-"]');
      if (!el) {
        el = withLabel('li,button,a');
        if (!el) return 'not-found';
        // The label matched no menu-item- element by itself: an element of
        // the shell's menu still counts when an ancestor of the label
        // carries its test id (the item holds more text than the label).
        el = el.closest('[data-testid^="menu-item-"]') ?? el;
      }
      // The click goes to the clickable element the item holds; the id stays
      // on the element the test id names, so it is read there and not from
      // the click target.
      const target = el.querySelector('button,a') ?? el;
      target.click();
      const testId = el.getAttribute('data-testid') ?? '';
      return testId.startsWith('menu-item-') ? testId.slice('menu-item-'.length) : '';
    })()`,
  );
  if (click.error !== undefined || click.value === 'not-found') {
    return { error: `menu item "${label}" could not be clicked: ${click.error ?? click.value}` };
  }
  return { extensionId: click.value === '' ? null : String(click.value) };
}

/**
 * The wait every screen state gets: poll the page's screen state
 * (runner/screen.mjs) every 250 ms up to `timeoutMs`, ending at once on an
 * open or failed verdict. A read that fails says nothing about the screen, so
 * it counts as waiting and is tried again until the deadline; the timeout
 * message then carries the last read error. A timeout is a failure like any
 * other: the state was never shown what was asked for, so it is never
 * reported as a pass.
 *
 * A page that lost the container race - the shell still behind its start or
 * sign-in state - is waited for like any other: an address that names a
 * screen never opens without the container, and an address without one is
 * only measured as a project without this shell once the grace
 * (runner/screen.mjs NO_SHELL_GRACE_MS, at most this wait's timeout) has
 * passed without it. A page that carries the shell's boot fallback element is
 * never accepted that way: the wait holds it to the deadline, and the
 * deadline is its failure, unless the person said --no-shell. The grace is
 * clocked from the start of this wait, and
 * this wait begins after the page load and the wait for the checker's
 * console line, so a page is accepted without the shell no earlier than the
 * grace after its load agreed - a project without this shell only waits
 * longer, never shorter. A container read once, here or by an earlier wait
 * of the same page load (`pageShell`), makes the page one of this shell, so
 * a read without the container after that is a page that lost it and is
 * waited for to the deadline; the shell's boot fallback element read once
 * does the same for the shell itself. A page accepted without the shell
 * carries that in `pageShell` too, and loses the acceptance again once a
 * read sees the container, so the page's later widths are held to the
 * normal rules. A menu request whose item carries an extension id waits for
 * the container like an address that names a screen; only an item without
 * an id falls back to a mounted shadow root, and only while no container
 * was seen on this page load (runner/screen.mjs screenVerdict).
 *
 * @param {import('./cdp.mjs').CdpSession} session
 * @param {Parameters<typeof screenVerdict>[1]} request
 * @param {{timeoutMs: number, label?: string, pageShell?: {containerSeen: boolean, noShell: boolean, shellSeen?: boolean},
 *   consoleLines?: () => string[], noShell?: boolean}} timing
 *   `consoleLines`: the console lines the failure cause is read from; for a
 *   state that reuses a loaded page this is every line since that page's
 *   load (runner/cli.mjs main loop), because the screen can fail while
 *   another width of the same page is being swept and the line then sits
 *   outside both the load's window and this state's own lines; the whole
 *   session console when not given; `label`: the clicked menu item, for the
 *   menu timeout; `pageShell`: what the waits of this page load have seen of
 *   the shell, `containerSeen` once a read saw the container, `noShell` once
 *   the page was accepted without it and `shellSeen` once a read saw the
 *   shell's boot fallback element; `noShell`: the run's --no-shell, the
 *   person's word that this project's pages have no screen container
 * @returns {Promise<ReturnType<typeof screenVerdict>>}
 */
export async function waitForScreen(session, request, { timeoutMs, label, pageShell, consoleLines, noShell }) {
  const windowLines = consoleLines ?? (() => session.consoleLines);
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  // The shell's container and boot fallback element as this page load has
  // shown them, seeded from what the earlier waits of the same page load saw
  // (pageShell) and written back there for the waits after this one.
  let containerSeen = pageShell?.containerSeen === true;
  let shellSeen = pageShell?.shellSeen === true;
  let acceptedWithoutShell = pageShell?.noShell === true;
  // The last read error is what the timeout names: a read that fails is not a
  // verdict, and after the deadline it is the only evidence the wait holds.
  // A screen the last read showed as still loading is what the deadline
  // names instead: all of its content reporting busy says more than a bare
  // timeout does. So does one that is mounted and shows nothing - and one
  // that shows nothing under the shell's open modal dialog names the layer,
  // since the dialog over the screen is the shell's and no content of the
  // screen.
  let lastReadError;
  let lastBusy;
  let lastEmpty;
  let lastEmptyModalLayer = false;
  // The page belongs to this shell and has drawn no container: the deadline
  // names the shell, not a bare timeout.
  let lastShellNoContainer = false;
  for (;;) {
    let read;
    try {
      read = await session.evaluate(SCREEN_STATE_EXPRESSION);
    } catch (error) {
      // The read runs right after the theme reload and the menu click, so the
      // page's context can still be destroyed by a router or an auth redirect
      // that is still moving it. Such a read says nothing about the screen.
      // A session that is closed says even less about the screen and can
      // never answer again: the connection to the browser is gone and the run
      // ends with it, instead of polling a socket that drops every command
      // until the command timer fires.
      if (session.closed) throw session.closed;
      read = { error: error instanceof Error ? error.message : String(error) };
    }
    // One reading of the clock per round: the grace and the deadline are
    // judged on the same moment, so the clock cannot tick over between the
    // two and turn a page accepted at the grace into a timeout.
    const now = Date.now();
    if (read.error !== undefined) {
      lastReadError = read.error;
    } else {
      // A read that came back after a failed one replaces it: the timeout
      // names an error only while the last read failed.
      lastReadError = undefined;
      if (read.value?.container) {
        // The shell drew its container: the page is one of this shell from
        // here on, and an acceptance earned before the container came is
        // gone.
        containerSeen = true;
        acceptedWithoutShell = false;
        if (pageShell) {
          pageShell.containerSeen = true;
          pageShell.noShell = false;
        }
      }
      if (read.value?.shell) {
        // The page holds the shell's boot fallback element: it belongs to
        // this shell for the whole load, whatever it shows later.
        shellSeen = true;
        if (pageShell) pageShell.shellSeen = true;
      }
      // The three shell states, read before the call: a page whose container
      // was seen is never a project without the shell, so its time without
      // the container stays at the start; a page already accepted is read as
      // accepted at once; otherwise the time is what this wait has clocked.
      // The container state goes to the verdict too, so a menu request
      // without an id keeps its shadow-root fallback only while this page
      // load has shown no container.
      let withoutContainerMs = now - startedAt;
      if (containerSeen) withoutContainerMs = 0;
      if (acceptedWithoutShell) withoutContainerMs = Number.POSITIVE_INFINITY;
      const verdict = screenVerdict(
        { ...read.value, consoleLines: windowLines() },
        request,
        {
          withoutContainerMs,
          acceptAfterMs: Math.min(NO_SHELL_GRACE_MS, timeoutMs),
          containerSeen,
          shell: shellSeen,
          noShell: noShell === true,
        },
      );
      if (verdict.status !== 'waiting') {
        if (verdict.noShell) {
          acceptedWithoutShell = true;
          if (pageShell) pageShell.noShell = true;
        }
        return verdict;
      }
      // A wait the verdict explains: the screen it names is still loading,
      // or is mounted and shows nothing. It is what the deadline reports; a
      // verdict that waits for another reason clears both.
      lastBusy = verdict.busy;
      lastEmpty = verdict.empty;
      lastEmptyModalLayer = verdict.modalLayer === true;
      lastShellNoContainer = verdict.shellNoContainer === true;
    }
    if (now >= deadline) {
      if (lastBusy !== undefined) {
        return {
          status: 'failed',
          message:
            `screen "${lastBusy}" is still loading: all of its content still reports aria-busy="true" ` +
            `after ${timeoutMs}ms`,
        };
      }
      if (lastEmpty !== undefined) {
        if (lastEmptyModalLayer) {
          return {
            status: 'failed',
            message:
              `screen "${lastEmpty}" is mounted and shows nothing after ${timeoutMs}ms; ` +
              'the shell\'s modal dialog is open over it and is not the screen\'s content',
          };
        }
        return {
          status: 'failed',
          message: `screen "${lastEmpty}" is mounted and shows nothing after ${timeoutMs}ms`,
        };
      }
      if (lastShellNoContainer) {
        return {
          status: 'failed',
          message:
            'this page belongs to this shell, but the shell drew no screen container ' +
            `within ${timeoutMs}ms; --no-shell measures a page that has no screen container on purpose`,
        };
      }
      const why = lastReadError === undefined ? '' : `: ${lastReadError}`;
      return {
        status: 'failed',
        message:
          request.mode === 'menu'
            ? `menu item "${label}" was clicked but no screen mounted within ${timeoutMs}ms${why}`
            : `no screen opened at "${request.route}" within ${timeoutMs}ms${why}`,
      };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

/**
 * The console lines one state's evidence window covers. A state that loads
 * its page owns everything from its own start on, the navigation included.
 * A width that reuses the loaded page owns the page load's lines - the load
 * is what produced the page it is about to sweep - and its own lines, not
 * the other widths' sweep lines between the two, which are those widths'
 * evidence and would repeat here once per width.
 *
 * @param {string[]} lines the session console
 * @param {boolean} reusesPage whether the state keeps the page already loaded
 * @param {number} loadFromIndex the window start the page load recorded
 * @param {number} loadUntilIndex the console end the page load recorded
 * @param {number} ownFrom the first line printed while this state ran
 * @returns {string[]}
 */
function consoleWindow(lines, reusesPage, loadFromIndex, loadUntilIndex, ownFrom) {
  return reusesPage
    ? [...lines.slice(loadFromIndex, loadUntilIndex), ...lines.slice(ownFrom)]
    : lines.slice(ownFrom);
}

/**
 * The state's screenshot, written under its stable name. The width is set to
 * the record's own first: a state that failed during its page load never ran
 * its setWidth, so without this the file named with its width could hold the
 * previous state's picture; for a state already at its width the call changes
 * nothing. A call that really changes the width gives the layout `settleMs` -
 * the settle the loop gives at every other width change - before the picture;
 * a width that already stands was settled when it was set. A capture that
 * failed is reported, not thrown - a missing picture is evidence the report
 * names, never a crashed run.
 *
 * @param {import('./cdp.mjs').CdpSession} session
 * @param {{route: string, theme: string, width?: number}} record
 * @param {string} outDir
 * @param {number} [settleMs] how long the layout is given after a width the
 *   call really changes (the runner's settle time)
 * @returns {Promise<{screenshot: string} | {screenshotError: string}>}
 */
export async function screenshotState(session, record, outDir, settleMs = 0) {
  const file = shotName(record.route, record.theme, record.width);
  try {
    if (record.width !== undefined) {
      // The session keeps the width its emulation stands at, so only a real
      // change costs the settle; a width that stands was settled already.
      const changed = session.width !== record.width;
      await session.setWidth(record.width);
      if (changed && settleMs > 0) await new Promise((r) => setTimeout(r, settleMs));
    }
    fs.writeFileSync(path.join(outDir, file), Buffer.from(await session.screenshot(), 'base64'));
    return { screenshot: file };
  } catch (error) {
    return { screenshotError: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The runner. Inputs are checked before any server, browser or sweep work,
 * so an input the run cannot honour returns 2 at once.
 *
 * @param {string[]} [argv]
 * @returns {Promise<number>} exit code
 */
export async function main(argv = process.argv.slice(2)) {
  const parsed = parseArgs(argv);
  if (parsed.config.help) {
    console.log(USAGE);
    return 0;
  }
  if (parsed.errors.length > 0) {
    // An error can quote the flag's own value (`unknown flag: --url=...`),
    // and the value can carry a login or a query: the printed line is
    // cleaned by the one cutter.
    for (const error of parsed.errors) console.error(`design-verify: ${withoutAddressSecrets(error)}`);
    console.error('run with --help for usage');
    return 2;
  }
  const root = projectRoot();
  const config = resolvePaths(parsed.config, root);
  const mode = config.menus.length > 0 ? 'menu' : 'route';
  const menuMode = mode === 'menu';
  // The base address as it is printed and stored: a login or a query the
  // person passed in `--url` is cut by the one cutter (runner/cdp.mjs). The
  // navigation itself keeps the address as given.
  const shownUrl = withoutAddressSecrets(config.url);

  // The gate of every rule id and the waiver file, before any sweeping: a
  // waiver the run cannot honour fails now, not after minutes of work.
  // The DESIGN.md pairs too, so a broken DESIGN.md fails before any browser work.
  let gateFor;
  let reportedGates;
  let waivers;
  let contrastSpec;
  /** @type {import('./contrast.mjs').ContrastPair[] | undefined} */
  let pairs;
  let parser;
  try {
    const registry = readSkillJson('rules/quality-gates.json');
    const renderCheck = readSkillJson('rules/render-check.json');
    gateFor = gateLookup(renderCheck);
    reportedGates = renderCheck.ruleGates.map((row) => row.gate);
    waivers = loadWaivers(config.waivers || undefined, root, registry);
    if (config.designMd) {
      contrastSpec = renderCheck.designMdContrast;
      parser = await designMdParser();
      pairs = contrastPairs(parser.readDesignMd(config.designMd).front, contrastSpec);
    }
  } catch (error) {
    const known =
      error instanceof ContractError ||
      error instanceof WaiverError ||
      error instanceof ContrastInputError ||
      (parser !== undefined && error instanceof parser.InputError);
    if (!known) throw error;
    console.error(`design-verify: ${error.message}`);
    return 2;
  }
  // The matrix decides the labels (runner/config.mjs) and holds the route
  // as given: the navigation and the screen request read the screen name
  // from it, and the report, the findings.json and the screenshots carry the
  // label alone.
  const matrix = expandMatrix({ ...config, routes: menuMode ? config.menus : config.routes });
  const coversState = coversRendered(mode);
  const themeTracker = contrastThemeTracker(pairs ? config.themes : []);

  // Read the baseline up front: a bad path should fail before minutes of
  // sweeping, not after.
  let baselineReport;
  if (config.baseline) {
    try {
      baselineReport = JSON.parse(fs.readFileSync(config.baseline, 'utf8'));
    } catch (error) {
      console.error(
        `design-verify: --baseline ${config.baseline} could not be read: ` +
          `${error instanceof Error ? error.message : String(error)}`,
      );
      return 2;
    }
  }

  const cleanups = [];
  /** @type {ReturnType<typeof startServer> | undefined} */
  let server;
  /** @type {ReturnType<typeof launchChrome> | undefined} */
  let chromeLaunch;
  let interrupted = false;
  try {
    if (config.startServer) {
      if (await isUrlReachable(config.url)) {
        // Whatever answers is not a server this run started, and nothing an
        // HTTP answer carries tells this project's dev server from another
        // project's on the same port: measuring it would report on the wrong
        // app. A second server would die on the occupied port (or bind
        // elsewhere), so the run starts nothing and refuses.
        console.error(
          withoutAddressSecrets(
            `design-verify: ${config.url} already answers, but this run did not start that server, ` +
              `so it cannot tell whether it is this project's app. Either stop the server holding it ` +
              `and run again; or pass --url with a free port and start the server there (the template ` +
              `shell's dev:all takes the host port from FRONTX_VERIFY_HOST_PORT); or run without ` +
              `--start-server to measure the running server on purpose`,
          ),
        );
        return 2;
      }
      const serverCwd = resolveServerCwd(config);
      // The command's own text can carry a secret of the person's inputs: the
      // addresses in it are cut by the one cutter (its query, hash and login
      // go), its other arguments are printed as given (`--token=...` of the
      // command stays). The command itself runs as given.
      console.log(`design-verify: starting dev server: ${withoutAddressSecrets(config.startServer)} (in ${serverCwd})`);
      server = startServer(config.startServer, { cwd: serverCwd });
      cleanups.push(server.stop);
      // The command runs in its own process group, which a Ctrl-C at the
      // terminal does not reach, and a signal ends this process without the
      // finally below: left running, the server would keep --url, and the
      // next run would refuse it. Stop it here at once. A Chrome still starting
      // is not in the cleanups yet: wait for its launch to settle (a failed or
      // timed-out launch stops its own Chrome) and stop what it started, with
      // its temporary profile. Then exit as a shell reports a death by that
      // signal. The handlers go with the first cleanup, so a second signal
      // during the wait ends the run at once.
      const stopOnSignal = async (signal) => {
        interrupted = true;
        const ran = [...cleanups].reverse();
        for (const cleanup of ran) cleanup();
        if (chromeLaunch) {
          const launched = await Promise.race([
            chromeLaunch.catch(() => undefined),
            new Promise((r) => setTimeout(r, CHROME_LAUNCH_TIMEOUT_MS + 1_000)),
          ]);
          // A launch that settled before the signal put its stop among the
          // cleanups that just ran.
          if (launched && !ran.includes(launched.stop)) launched.stop();
        }
        process.exit(SIGNAL_EXIT_CODES[signal]);
      };
      for (const signal of Object.keys(SIGNAL_EXIT_CODES)) process.once(signal, stopOnSignal);
      cleanups.push(() => {
        for (const signal of Object.keys(SIGNAL_EXIT_CODES)) process.off(signal, stopOnSignal);
      });
    }
    console.log(`design-verify: waiting for ${shownUrl} (max ${config.serverTimeoutMs}ms)`);
    // The server's own words say why it never answered (a port in use, a
    // failed build); a healthy start never prints them. The lines can name
    // an address of the app or of the runner's own inputs, so they are
    // cleaned by the one cutter too.
    const printServerOutput = async () => {
      if (server.ended() === undefined) {
        console.error(
          `design-verify: the server command is still running and is stopped now; its last output:\n${withoutAddressSecrets(server.output() || '(no output)')}`,
        );
        return;
      }
      await server.settled();
      console.error(`design-verify: the server command's last output:\n${withoutAddressSecrets(server.output() || '(no output)')}`);
    };
    try {
      await waitForUrl(config.url, { timeoutMs: config.serverTimeoutMs, ended: server?.ended });
    } catch (error) {
      if (!server) throw error;
      console.error(`design-verify: ${error instanceof Error ? error.message : String(error)}`);
      await printServerOutput();
      return 2;
    }
    // The URL answered, but the precheck above can miss a slow server that
    // already held it: a command that died on the taken port then leaves that
    // server to be measured. The run refuses once its own command has ended.
    const refuseIfServerEnded = async () => {
      const ended = server && !interrupted ? server.ended() : undefined;
      if (ended === undefined) return false;
      console.error(
        withoutAddressSecrets(
          `design-verify: ${config.url} answered, but after the answer the server command this run started ` +
            `was found ended (${ended}): nothing this run started serves ${config.url} now, so it is not measured. ` +
            `Run again, or pass --url with a free port`,
        ),
      );
      await printServerOutput();
      return true;
    };
    // Its exit can arrive just after the answer, so the check is made once
    // more after a short pause, and again right before the browser attaches.
    if (server && server.ended() === undefined) await new Promise((r) => setTimeout(r, SERVER_EXIT_RECHECK_MS));
    if (await refuseIfServerEnded()) return 2;

    let endpoint = config.cdpUrl;
    if (!endpoint) {
      const execPath = findChrome({ chromePath: config.chromePath });
      console.log(`design-verify: launching headless Chrome: ${execPath}`);
      chromeLaunch = launchChrome(execPath, { timeoutMs: CHROME_LAUNCH_TIMEOUT_MS });
      const chrome = await chromeLaunch.catch((error) => {
        if (!interrupted) throw error;
      });
      // The only await the signal handler waits on with this path: once a
      // signal was taken, the handler stops what started and owns the exit
      // code, so this path must not return or throw ahead of it.
      if (interrupted) await new Promise(() => {});
      cleanups.push(chrome.stop);
      endpoint = chrome.endpoint;
    }
    if (await refuseIfServerEnded()) return 2;
    const session = new CdpSession(await newTarget(endpoint));
    cleanups.push(() => session.close());
    await session.connect();

    fs.mkdirSync(config.outDir, { recursive: true });
    const states = [];
    let currentKey = '';
    /** The screen request the loaded page is judged against, kept across the widths that reuse the page. */
    let pageRequest = menuMode ? menuRequest(null, config.menus[0] ?? '') : screenRequest(config.routes[0] ?? '/');
    /** The first console line of the loaded page's evidence window. */
    let pageFromIndex = 0;
    /** The console end of the loaded page's evidence window. */
    let pageUntilIndex = 0;
    /**
     * What the waits of the loaded page have seen of the shell:
     * `containerSeen` once a read saw the container, `noShell` once the page
     * was accepted without it, `shellSeen` once a read saw the shell's boot
     * fallback element. Shared by the load's wait and every width's
     * pre-sweep wait, so the grace counts from the page load and an
     * acceptance ends when the container shows.
     */
    let pageShell = { containerSeen: false, noShell: false, shellSeen: false };

    /**
     * Finishes one sweep state: stores the console window it covers, takes
     * its screenshot when screenshots are on, pushes it and prints its line.
     * Every path of the loop ends here, the ones that `continue` too, so an
     * environment failure carries the same evidence as a measured state.
     *
     * @param {StateRecord} record
     * @param {() => string[]} windowLines the console lines of this state's
     *   window, read once here and stored on the record
     * @param {() => string[]} causeLines the lines the printed page errors
     *   are read from: every line since the load of this state's page
     * @returns {Promise<StateRecord>}
     */
    const finishState = async (record, windowLines, causeLines) => {
      record.consoleLines = windowLines();
      if (config.screenshots) {
        Object.assign(record, await screenshotState(session, record, config.outDir, config.settleMs));
      }
      states.push(record);
      const count = record.findings?.length;
      const undecided = record.needsReview?.length ?? 0;
      const waivedCount = record.waived?.length ?? 0;
      // An environment failure also prints what the page itself reported
      // while it failed (runner/report.mjs pageErrorsSuffix): the lines are
      // read from every line since the page's load, so a failure whose line
      // another width's sweep printed is named too. The record's own window
      // stays what is stored.
      const evidence = pageErrorsSuffix({ ...record, consoleLines: causeLines() });
      // One printable pass per printed line: the page's own words may carry
      // control characters and the terminal must not obey them.
      console.log(
        printable(
          `design-verify: ${record.route} ${record.theme} ${record.width}px - ` +
            (record.environmentError
              ? `ENVIRONMENT: ${record.environmentError}`
              : count === 0 && undecided === 0
                ? 'clean'
                : `${count} finding(s)` + (undecided > 0 ? `, ${undecided} needing review` : '')) +
            (waivedCount > 0 ? `, ${waivedCount} waived` : '') +
            (record.screenshotError ? ` - SCREENSHOT FAILED: ${record.screenshotError}` : '') +
            evidence,
        ),
      );
      return record;
    };

    /**
     * One read of the page, judged by the same rule the waits of this page
     * judge it by: the request given, what this page load has shown of the
     * shell (`pageShell`), and the cause lines the failure is read from. A
     * read that fails says nothing about the screen, so it reads as waiting
     * and the ordinary wait after it decides.
     *
     * @param {Parameters<typeof screenVerdict>[1]} request
     * @param {() => string[]} causeLines
     * @returns {Promise<ReturnType<typeof screenVerdict>>}
     */
    const screenNow = async (request, causeLines) => {
      const read = await session.evaluate(SCREEN_STATE_EXPRESSION);
      if (read.error !== undefined) return { status: 'waiting' };
      return screenVerdict(
        { ...read.value, consoleLines: causeLines() },
        request,
        {
          withoutContainerMs: pageShell.noShell === true ? Number.POSITIVE_INFINITY : 0,
          acceptAfterMs: Math.min(NO_SHELL_GRACE_MS, config.sweepTimeoutMs),
          containerSeen: pageShell.containerSeen === true,
          shell: pageShell.shellSeen === true,
          noShell: config.noShell === true,
        },
      );
    };

    /**
     * The sweep command, run once. A lost connection ends the run as before;
     * a call the browser refused - the page navigated away or its context was
     * destroyed while it was addressed - is handed back, since the screen
     * read that follows judges what the page can still say.
     *
     * @returns {Promise<{sweep?: {value?: any, error?: string}, rejected?: Error}>}
     */
    const sweepOnce = async () => {
      try {
        return { sweep: await session.evaluate('window.__frontxDesignDefects()', { awaitPromise: true }) };
      } catch (error) {
        if (session.closed) throw error;
        return { rejected: error };
      }
    };

    /**
     * What the page itself says went wrong, read when a command of a state
     * was rejected: the same verdict the state's screen is judged by, when
     * the page answers and carries a failure. A rejection names the command;
     * the page's own failure is the cause a person can act on. The read can
     * fail the same way the command did, and then it says nothing.
     *
     * @param {Parameters<typeof screenVerdict>[1]} request
     * @param {() => string[]} causeLines
     * @returns {Promise<string | undefined>}
     */
    const pageCause = async (request, causeLines) => {
      try {
        const read = await session.evaluate(SCREEN_STATE_EXPRESSION);
        if (read.error !== undefined) return undefined;
        const verdict = screenVerdict({ ...read.value, consoleLines: causeLines() }, request);
        return verdict.status === 'failed' ? verdict.message : undefined;
      } catch {
        return undefined;
      }
    };

    /** The message of a rejected command, cleaned like every printed line. */
    const commandMessage = (error) =>
      printable(withoutAddressSecrets(error instanceof Error ? error.message : String(error)));

    /**
     * What theme the page was in when a state failed, read the way the sweep
     * reads it, so a failed state tells a page in another theme from one
     * whose theme never took. The read can fail the way the state did - the
     * page may be the very thing that broke - and then the field stays out
     * and the state's own error is all it says. A theme already noted on the
     * record is kept.
     *
     * @param {{appliedTheme?: string | null}} record
     */
    const noteAppliedTheme = async (record) => {
      if (record.appliedTheme !== undefined) return;
      try {
        const applied = await session.evaluate(appliedThemeExpression(config.themeKey));
        // A read with an error says nothing; the field stays out.
        if (applied.value) record.appliedTheme = applied.value.id ?? null;
      } catch {
        // The page answered nothing; the field stays out.
      }
    };

    // A rejected command while the session is alive costs one state; a lost
    // connection (a command timeout included) stops the run after the state
    // it hit. One catch around the work of one state decides which.
    let connectionLost = false;

    for (const state of matrix) {
      // `route` stays the address as the person gave it: the navigation and
      // the screen request read the screen name from it. `label` is what the
      // state prints and stores (runner/config.mjs decided it once); a menu
      // label is no address and is shown as given.
      const { route, theme, width } = state;
      const label = menuMode ? route : state.label;
      const pageKey = JSON.stringify([route, theme]);
      /** @type {StateRecord} */
      const record = { route: label, theme, width };
      // The request this state is judged by, read by the catch too: the
      // address or menu label as the person gave it, or the clicked item once
      // the activation answered. The request carries the label, so the wait's
      // messages name no token; the screen name and the root decision come
      // from the route as given.
      let request = menuMode ? menuRequest(null, route) : { ...screenRequest(route), route: label };
      // The state's console window starts before its own page load, so lines
      // printed while the page loads are in it. A width that reuses the
      // loaded page covers the load's window and its own lines only
      // (consoleWindow): the other widths' sweep lines are their evidence.
      const reusesPage = pageKey === currentKey;
      const ownFrom = session.consoleLines.length;
      const windowLines = () =>
        consoleWindow(session.consoleLines, reusesPage, pageFromIndex, pageUntilIndex, ownFrom);
      // What the failure cause and the printed page errors are read from:
      // every line since the load of the page this state is about, the load
      // included. A screen that failed while another width of the same page
      // was being swept left its line between the load's window and this
      // state's own lines, and the state's window would name no cause.
      const causeFrom = reusesPage ? pageFromIndex : ownFrom;
      const causeLines = () => session.consoleLines.slice(causeFrom);

      try {
        if (!reusesPage) {
          // A new page load: the waits start over on what the shell has shown.
          pageShell = { containerSeen: false, noShell: false, shellSeen: false };
          // The address as the person gave it, read before any navigation: the
          // router rewrites the page's address once a screen opens. The
          // request carries the label, so the wait's messages name no token;
          // the screen name and the root decision come from the route as
          // given.
          request = menuMode ? menuRequest(null, route) : { ...screenRequest(route), route: label };
          const address = menuMode ? config.url : joinUrl(config.url, route);
          await loadAddress(session, address);
          // The app restores its theme from localStorage at boot, so store it on
          // the app's origin and load the requested address again for it to take
          // effect (the checker re-sweeps). The requested address again, not a
          // reload: the router may have rewritten the page's address once a
          // screen opened or failed. runner/theme.mjs says which keys and how
          // each state checks that the theme took.
          await session.waitForConsoleLine(SWEEP_LINE, ownFrom, config.sweepTimeoutMs);
          const set = await session.evaluate(themeSeedExpression(config.themeKey, theme));
          if (set.error) {
            record.environmentError = `could not set theme: ${set.error}`;
            currentKey = '';
            await noteAppliedTheme(record);
            await finishState(record, windowLines, causeLines);
            continue;
          }
          const beforeSecondLoad = session.consoleLines.length;
          await loadAddress(session, address);
          const sweepLine = await session.waitForConsoleLine(
            SWEEP_LINE,
            beforeSecondLoad,
            config.sweepTimeoutMs,
          );
          const failure = session.consoleLines
            .slice(beforeSecondLoad)
            .find((line) => VERIFY_PKG_FAILURE.test(line));
          if (failure) {
            record.environmentError = failure;
            currentKey = '';
            await noteAppliedTheme(record);
            await finishState(record, windowLines, causeLines);
            continue;
          }
          if (!sweepLine) {
            console.warn(
              printable(
                `design-verify: no [design-defects] line within ${config.sweepTimeoutMs}ms ` +
                  `at ${label} (${theme}) - attempting on-demand sweep anyway`,
              ),
            );
          }
          if (menuMode) {
            const activation = await activateMenu(session, route);
            if (activation.error) {
              // The item is not there, so no click opened anything; but the
              // page's own failure is still this state's failure, not the
              // activation's: the shell's mark for an unknown screen (an empty
              // id), and the boot fallback's when the app did not start - the
              // item is gone with the rest of the app. Anything else would
              // only restate the activation error more vaguely.
              const read = await session.evaluate(SCREEN_STATE_EXPRESSION);
              let marked;
              if (read.error === undefined) {
                const value = read.value ?? {};
                const mark = value.failed;
                const ownFailure =
                  (mark != null && (mark.extensionId ?? '') === '') || value.bootFallback != null;
                if (ownFailure) {
                  const verdict = screenVerdict(
                    { ...value, consoleLines: windowLines() },
                    menuRequest(null, route),
                  );
                  if (verdict.status === 'failed') marked = verdict.message;
                }
              }
              record.environmentError = marked ?? activation.error;
              currentKey = '';
              await noteAppliedTheme(record);
              await finishState(record, windowLines, causeLines);
              continue;
            }
            request = menuRequest(activation.extensionId, route);
          }
          const verdict = await waitForScreen(session, request, {
            consoleLines: causeLines,
            timeoutMs: config.sweepTimeoutMs,
            label: route,
            pageShell,
            noShell: config.noShell,
          });
          if (verdict.status === 'failed') {
            record.environmentError = verdict.message;
            currentKey = '';
            await noteAppliedTheme(record);
            await finishState(record, windowLines, causeLines);
            continue;
          }
          // The page of this route and theme is loaded and shows what was
          // asked for, so the widths after this one can reuse it. Every failed
          // path above cleared the key, so a broken page is never inherited.
          currentKey = pageKey;
          pageRequest = request;
          pageFromIndex = ownFrom;
          // Tokens are page-wide: probe the DESIGN.md pairs once per theme, on
          // the first page of that theme whose screen the wait saw open. A page
          // that never shows its screen costs its theme nothing; a page accepted
          // without the shell counts, since it is the page the project shows.
          // Whatever stops the probe in between - the width command, the read
          // of the applied theme, the screen read after it, or the probe
          // command itself - leaves this page without a stored contrast
          // state, and every way out like that gives the theme back for the
          // next page of the theme to probe.
          if (themeTracker.shouldProbe(theme)) {
            let stored = false;
            try {
              await session.setWidth(width);
              await new Promise((r) => setTimeout(r, config.settleMs));
              const applied = await session.evaluate(appliedThemeExpression(config.themeKey));
              const probe = await session.evaluate(probeExpression(pairs));
              // The probe paints and reads the page for a while, so the screen is
              // read once more after it, by the same rule the load's wait used:
              // when the screen no longer shows, what the probe read says nothing
              // about the theme. It is neither stored nor printed, and the theme
              // is measured by the next page of this theme instead - this width
              // goes on into its own wait, which names the failure. No page left
              // to probe the theme is named in the report as one whose probe did
              // not hold.
              const after = await screenNow(request, causeLines);
              if (after.status === 'open') {
                const contrast = contrastState({
                  theme,
                  width,
                  pairs,
                  applied,
                  themeKey: config.themeKey,
                  probe,
                  spec: contrastSpec,
                  gateFor,
                });
                contrast.consoleLines = windowLines();
                states.push(contrast);
                console.log(
                  printable(
                    `design-verify: DESIGN.md contrast ${theme} - ` +
                      (contrast.environmentError
                        ? `ENVIRONMENT: ${contrast.environmentError}`
                        : `${contrast.contrast.length} pair(s) measured, ${contrast.findings.length} below threshold` +
                          (contrast.needsReview.length > 0 ? `, ${contrast.needsReview.length} needing review` : '')),
                  ),
                );
                stored = true;
              }
            } finally {
              if (!stored) themeTracker.release(theme);
            }
          }
          // Where the load's own evidence ends: a width that reuses the page
          // takes the load's lines up to here, not the widths swept since.
          pageUntilIndex = session.consoleLines.length;
        }

        await session.setWidth(width);
        await new Promise((r) => setTimeout(r, config.settleMs));
        // The screen is checked once more right before the sweep, at every
        // width, with the same wait the load used: a screen that failed after it
        // opened, left the page or whose styles gate closed again is a failure
        // of this state too, not only of the one that loaded the page. A page
        // the load accepted without the shell is not waited for again, until a
        // read sees the container (pageShell carries both). Only an open
        // verdict lets the sweep run: a waiting one that never opens, a failed
        // one or an unreadable page is an environment failure, so a page
        // without the screen is never swept and never reported clean.
        const screen = await waitForScreen(session, pageRequest, {
          consoleLines: causeLines,
          timeoutMs: config.sweepTimeoutMs,
          label: route,
          pageShell,
          noShell: config.noShell,
        });
        if (screen.status !== 'open') {
          record.environmentError = screen.message;
          // This page failed, so the next width loads its own page again rather
          // than inherit the broken one and repeat its failure.
          currentKey = '';
          await noteAppliedTheme(record);
          await finishState(record, windowLines, causeLines);
          continue;
        }

        let applied = await session.evaluate(appliedThemeExpression(config.themeKey));
        let result = await sweepOnce();
        // The sweep runs over the page for seconds, and the page can go bad
        // while it runs. Whatever the sweep gave back - a result, an error or a
        // refused call - the screen is read once more by the same rule the
        // pre-sweep wait used, and only an open verdict lets the sweep's result
        // stand: a screen that is not there says nothing about it. A healthy
        // screen costs this one read and no delay.
        let after = await screenNow(pageRequest, causeLines);
        if (after.status !== 'open') {
          // The ordinary wait decides what this width is: a screen that comes
          // back within the deadline makes the sweep untrusted and taken again;
          // one that does not is this width's environment failure, with the
          // cause the page named, and the next width loads its page again.
          const waited = await waitForScreen(session, pageRequest, {
            consoleLines: causeLines,
            timeoutMs: config.sweepTimeoutMs,
            label: route,
            pageShell,
            noShell: config.noShell,
          });
          if (waited.status !== 'open') {
            record.environmentError = waited.message;
            // The theme was read before the sweep, so the failed state keeps
            // what the page said then instead of reading a broken page again.
            if (applied.value) record.appliedTheme = applied.value.id ?? null;
            currentKey = '';
            await finishState(record, windowLines, causeLines);
            continue;
          }
          // The screen showed its placeholder again: what the sweep read is not
          // trusted, so the page is swept once more and read once more. At most
          // two sweeps per width; one that again loses the screen while it is
          // measured is a width that was never measured.
          const appliedAgain = await session.evaluate(appliedThemeExpression(config.themeKey));
          result = await sweepOnce();
          after = await screenNow(pageRequest, causeLines);
          if (after.status !== 'open') {
            record.environmentError = 'the screen did not stay open while it was measured';
            // The theme was read again before this sweep; the failed state
            // keeps what the page said then.
            if (appliedAgain.value) record.appliedTheme = appliedAgain.value.id ?? null;
            currentKey = '';
            await finishState(record, windowLines, causeLines);
            continue;
          }
          applied = appliedAgain;
        }
        // A sweep that itself failed on a page whose screen is open keeps
        // today's error.
        if (result.rejected !== undefined) throw result.rejected;
        sweepState(record, {
          applied,
          themeKey: config.themeKey,
          sweep: result.sweep,
          gateFor,
          waivers: waivers.waivers,
          coversState,
        });
        await finishState(record, windowLines, causeLines);
      } catch (error) {
        // One place catches for the work of one state: a rejected command must
        // not cost the run its report and the states measured before it. A
        // lost connection (a command timeout included) stops the run after the
        // state it hit, with what was measured kept; any other rejection is an
        // environment failure of this one state, named by the page when the
        // page can still say what happened, and the next state loads its page
        // again.
        if (session.closed) {
          record.environmentError = printable(session.closed.message);
          await finishState(record, windowLines, causeLines);
          connectionLost = true;
        } else {
          record.environmentError = (await pageCause(request, causeLines)) ?? commandMessage(error);
          currentKey = '';
          await noteAppliedTheme(record);
          await finishState(record, windowLines, causeLines);
        }
      }
      if (connectionLost) break;
    }

    // A theme left with no page whose screen opened was never probed: say so
    // rather than leave its pairs out of the report. A run that lost the
    // browser says nothing about the themes it never reached - the states
    // behind them were never made.
    if (!connectionLost) states.push(...themeTracker.unprobedStates());

    const report = buildReport(
      {
        baseUrl: shownUrl,
        themeKey: config.themeKey,
        waivers: waiverReport(waivers, {
          mode,
          gates: reportedGates,
          exercised: measuredScreens(states),
          // The routes the run was asked to sweep, as the labels the matrix
          // gave them: every state the run was asked for is named the way the
          // report names it, a state the run never reached included.
          requested: menuMode ? config.menus : [...new Set(matrix.map((s) => s.label))],
        }),
      },
      states,
    );
    const diff = baselineReport ? diffReports(baselineReport, report) : undefined;
    if (diff) report.baselineComparison = { baseline: config.baseline, ...diff };
    const reportPath = path.join(config.outDir, 'findings.json');
    // JSON.stringify escapes only U+0000 to U+001F, and a report can carry a
    // C1 character (U+007F to U+009F) from a page error: escaped here, since
    // such a character can only stand inside a string, the file stays valid
    // JSON and a terminal that accepts 8-bit controls never reads one.
    const json = JSON.stringify(report, null, 2).replace(/[\u007f-\u009f]/g, (character) =>
      `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
    fs.writeFileSync(reportPath, `${json}\n`);
    for (const line of summaryLines(report, diff)) console.log(line);
    console.log(`design-verify: report written to ${reportPath}`);
    return exitCode(report, config, diff);
  } finally {
    for (const cleanup of cleanups.reverse()) cleanup();
  }
}

/**
 * @typedef {{route: string, theme: string, width: number,
 *   findings?: Array<{id?: string, detail?: string, target?: string}>,
 *   needsReview?: Array<{id?: string, detail?: string, target?: string}>,
 *   environmentError?: string, appliedTheme?: string | null, screenshot?: string, screenshotError?: string,
 *   consoleLines?: string[]}} StateRecord
 *
 * `route` is the state's label (runner/config.mjs routeLabel): the address
 * as the person gave it, cut to its path and its screen's own name, so a
 * login or a token in `--url` or `--routes` reaches no printed line, no
 * findings.json and no screenshot name.
 */

if (isEntryPoint(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      // The last line anything prints: a failure of the CDP request, of a
      // command or of the run itself can name an address the person passed
      // in (`Request cannot be constructed from a URL that includes
      // credentials: http://u:...@host/...`), so it is cleaned by the one
      // cutter.
      console.error(`design-verify: ${withoutAddressSecrets(error instanceof Error ? error.message : String(error))}`);
      process.exit(2);
    },
  );
}
