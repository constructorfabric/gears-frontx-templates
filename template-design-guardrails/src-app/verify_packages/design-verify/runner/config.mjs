/**
 * Pure configuration layer for the design-verify runner: CLI argument
 * parsing, verification-matrix expansion, and the screenshot naming
 * convention. No I/O — everything here is unit-testable without a browser.
 */
import path from 'node:path';
import { createHash } from 'node:crypto';
import { keptQuery, withoutAddressSecrets, withoutLogins } from './cdp.mjs';
import { SHELL_THEME_KEY, STUDIO_THEME_KEY } from './theme.mjs';

export const DEFAULTS = Object.freeze({
  // Vite's own default host: `localhost` may resolve to ::1 only, where a
  // 127.0.0.1 address never answers.
  url: 'http://localhost:5173/',
  routes: ['/'],
  menus: [],
  // APP-005's desktop, tablet and phone widths, then LAY-002's 320 px floor.
  widths: [1440, 768, 390, 320],
  themes: ['light', 'dark'],
  themeKey: SHELL_THEME_KEY,
  outDir: 'design-verify-report',
  cdpUrl: '',
  chromePath: '',
  startServer: '',
  serverCwd: '',
  serverTimeoutMs: 120_000,
  sweepTimeoutMs: 20_000,
  settleMs: 700,
  screenshots: false,
  failOnFindings: false,
  noShell: false,
  baseline: '',
  waivers: '',
  designMd: '',
});

const LIST_FLAGS = new Set(['--routes', '--menu', '--widths', '--themes']);
const VALUE_FLAGS = new Set([
  ...LIST_FLAGS,
  '--url',
  '--theme-key',
  '--out',
  '--cdp-url',
  '--chrome',
  '--start-server',
  '--server-cwd',
  '--server-timeout-ms',
  '--sweep-timeout-ms',
  '--settle-ms',
  '--baseline',
  '--waivers',
  '--design-md',
]);
const BOOL_FLAGS = new Set(['--fail-on-findings', '--screenshots', '--no-screenshots', '--no-shell', '--help']);

/**
 * `Number.parseInt` swallows suffixes (`700ms` -> 700, `1.5` -> 1); only a
 * string that is entirely digits counts as an integer here.
 *
 * @param {string} raw
 * @returns {number | null}
 */
export function parseWholeInteger(raw) {
  const trimmed = raw.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

/**
 * @param {string[]} argv raw args after the script name
 * @returns {{config: typeof DEFAULTS & {help: boolean}, errors: string[]}}
 */
export function parseArgs(argv) {
  const config = { ...DEFAULTS, help: false };
  const errors = [];
  let menuGiven = false;
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (BOOL_FLAGS.has(flag)) {
      if (flag === '--fail-on-findings') config.failOnFindings = true;
      else if (flag === '--screenshots') config.screenshots = true;
      else if (flag === '--no-screenshots') config.screenshots = false;
      else if (flag === '--no-shell') config.noShell = true;
      else config.help = true;
      continue;
    }
    if (!VALUE_FLAGS.has(flag)) {
      errors.push(`unknown flag: ${withoutAddressSecrets(flag)}`);
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      errors.push(`flag ${flag} needs a value`);
      continue;
    }
    i += 1;
    switch (flag) {
      case '--routes':
        config.routes = value.split(',').map((r) => r.trim()).filter(Boolean);
        break;
      case '--menu':
        config.menus = value.split(',').map((m) => m.trim()).filter(Boolean);
        menuGiven = true;
        break;
      case '--widths': {
        const widths = value.split(',').map((w) => parseWholeInteger(w));
        if (widths.some((w) => w === null || w <= 0)) {
          errors.push(`--widths must be positive integers, got: ${withoutAddressSecrets(value)}`);
        } else {
          config.widths = widths;
        }
        break;
      }
      case '--themes':
        config.themes = value.split(',').map((t) => t.trim()).filter(Boolean);
        break;
      case '--url':
        config.url = value;
        break;
      case '--theme-key':
        // Studio's key holds a JSON string and the runner writes it as one, so
        // it cannot also be the raw key the shell restores from.
        if (value === STUDIO_THEME_KEY) {
          errors.push(
            `--theme-key ${value} is FrontX Studio's own key (a JSON string the runner writes as well); ` +
              `pass the key the shell restores its theme from, ${SHELL_THEME_KEY} in the template shell`,
          );
        } else {
          config.themeKey = value;
        }
        break;
      case '--out':
        config.outDir = value;
        break;
      case '--cdp-url':
        config.cdpUrl = value;
        break;
      case '--chrome':
        config.chromePath = value;
        break;
      case '--start-server':
        config.startServer = value;
        break;
      case '--server-cwd':
        config.serverCwd = value;
        break;
      case '--baseline':
        config.baseline = value;
        break;
      case '--waivers':
        config.waivers = value;
        break;
      case '--design-md':
        config.designMd = value;
        break;
      case '--server-timeout-ms':
      case '--sweep-timeout-ms':
      case '--settle-ms': {
        const ms = parseWholeInteger(value);
        if (ms === null || ms < 0) {
          errors.push(`${flag} must be a non-negative integer, got: ${withoutAddressSecrets(value)}`);
        } else if (flag === '--server-timeout-ms') config.serverTimeoutMs = ms;
        else if (flag === '--sweep-timeout-ms') config.sweepTimeoutMs = ms;
        else config.settleMs = ms;
        break;
      }
      default:
    }
  }
  if (config.routes.length === 0) errors.push('--routes resolved to an empty list');
  if (config.themes.length === 0) errors.push('--themes resolved to an empty list');
  // An empty --menu would fall back to the routes and measure a screen the
  // person never asked for, clean: refused like an empty --routes. A run
  // without the flag still walks --routes.
  if (menuGiven && config.menus.length === 0) errors.push('--menu resolved to an empty list');
  return { config, errors };
}

export const USAGE = `design-verify runner - drive the dev-only design-defect checker across a
width x theme matrix in headless Chrome and emit findings.json.

Usage: node runner/cli.mjs [flags]

  --url <base>              App base URL (default ${DEFAULTS.url})
  --routes "/?screen=login,/?screen=tasks"
                            Screens to verify by URL navigation, as composed
                            addresses: "/?screen=<name>" names a screen, with
                            optional ";key=value" parameters after the name
                            (default "/")
  --menu "A,B"              Verify screens by clicking these sidebar menu
                            labels instead: the person's path, walked one
                            click at a time, each click judged by the screen
                            it opened. Replaces --routes when given;
                            screenshots are named by the label
  --widths 1440,390         Viewport widths in CSS px (default ${DEFAULTS.widths.join(',')})
  --themes light,dark       Theme ids to exercise (default ${DEFAULTS.themes.join(',')})
  --theme-key <key>         localStorage key the app restores its theme from,
                            as a raw theme id (default ${DEFAULTS.themeKey},
                            the shell's key); FrontX Studio's own key is
                            written as well and refused here. This key only
                            seeds the theme; it never confirms it. Every state
                            is measured only when the page's data-theme-id on
                            <html> (stamped by the app, in the template shell
                            by src-app/app/themes/themeIdAttribute.ts) equals
                            the requested id: another id, an id the app has
                            not registered, or no data-theme-id is an
                            environment failure for that state, never clean
  --out <dir>               Report directory (default ${DEFAULTS.outDir})
  --cdp-url <http>          Attach to an already-running Chrome DevTools
                            endpoint (e.g. http://127.0.0.1:9222) instead of
                            launching one
  --chrome <path>           Chrome/Chromium executable to launch (default:
                            $CHROME_PATH, then common install locations)
  --start-server "<cmd>"    Start the dev server with this shell command and
                            stop it afterwards (default: attach to --url).
                            When --url already answers, the run starts
                            nothing and exits 2: a server it did not start
                            may be another project's. Stop that server, pass
                            a free --url, or drop --start-server to measure
                            the running server on purpose. The command must
                            keep running: when it exits before --url answers,
                            the wait ends at once, and when it is found
                            ended after --url answered, nothing the run
                            started serves --url. Then, or when the wait
                            times out, the run prints at most the last 40
                            lines of the last 8 KB the command wrote, and
                            exits 2
  --server-cwd <dir>        Directory to run --start-server in (default:
                            $INIT_CWD - where npm was invoked, so the app
                            root when using "npm run verify:ui" from there -
                            then the current directory)
  --server-timeout-ms <ms>  Max wait for the app URL (default ${DEFAULTS.serverTimeoutMs})
  --sweep-timeout-ms <ms>   Max wait for the checker's console line, for the
                            screen, and for the shell's container (default ${DEFAULTS.sweepTimeoutMs})
  --settle-ms <ms>          Settle delay after a resize (default ${DEFAULTS.settleMs})
  --screenshots             Capture PNGs per state (default off during the fix
                            loop: findings.json is the evidence channel; pass
                            it on the closing full pass for the final visual
                            review)
  --no-screenshots          Explicitly skip PNG capture
  --no-shell                Say that this project's pages have no screen
                            container on purpose: an address without a screen
                            name is measured as it is once the wait has sat
                            out the grace, even when the page carries the
                            shell's boot fallback markup. It silences nothing
                            else: a visible boot fallback and a screen's own
                            failure mark still fail, and a page that has the
                            shell's screen container - this read, or an
                            earlier read of the same load - fails at once
                            with the remedy to drop the flag
  --baseline <file>         Compare against a prior findings.json: the report
                            and summary split findings into new, resolved, and
                            carried-over relative to it. With
                            --fail-on-findings, only NEW findings gate the
                            exit code - known findings stay advisory
  --waivers <file>          Per-screen waiver file (default design-waivers.json
                            at the project root, when present): a finding a
                            waiver covers moves to the state's waived list
  --design-md <file>        Also measure the text contrast of every DESIGN.md
                            components pair in each theme, on the rendered
                            app: a pair below its WCAG threshold is a finding
                            (state "DESIGN.md", check design-md-contrast)
  --fail-on-findings        Exit 1 when any finding is reported (default:
                            advisory - findings never fail the run; exit 2 is
                            reserved for environment failures and for a
                            requested screenshot that could not be captured
                            or written, either way)
  --help                    Print this message

Relative --out, --baseline, --waivers, --design-md and --server-cwd paths
resolve against the project root: $INIT_CWD (where npm was invoked), else
the current directory.
`;

/**
 * The report and input paths, resolved against the project root.
 *
 * @template {{outDir: string, baseline: string, waivers: string, designMd: string, serverCwd: string}} C
 * @param {C} config
 * @param {string} root
 * @returns {C}
 */
export function resolvePaths(config, root) {
  const at = (p) => (p ? path.resolve(root, p) : p);
  return {
    ...config,
    outDir: at(config.outDir),
    baseline: at(config.baseline),
    waivers: at(config.waivers),
    designMd: at(config.designMd),
    serverCwd: at(config.serverCwd),
  };
}

/**
 * Resolve the directory --start-server runs in. npm executes workspace
 * scripts with cwd set to the workspace package, so a bare process.cwd()
 * would run "npm run dev:all" inside design-verify, where no such script
 * exists; $INIT_CWD (set by npm to the invocation directory) points back at
 * the app root in the documented "npm run verify:ui" invocation.
 *
 * @param {{serverCwd?: string}} config
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [cwd]
 */
export function resolveServerCwd(config, env = process.env, cwd = process.cwd()) {
  return config.serverCwd || env.INIT_CWD || cwd;
}

/** The first `?` or `#` of an address: where its query or fragment begins. */
const QUERY_OR_FRAGMENT = /[?#]/;
/** The digest mark a label carries when the cut removed something. */
const LABEL_MARK = / \[[0-9a-f]{8}\]$/;

/**
 * The label a route is printed and stored under: one identity per route. The
 * label is the address without its login, its query and its fragment, cut by
 * the structure of the route alone - its first `?`, then its first `#` - and
 * never by a scan for addresses in a text, so a quote or a space in a query
 * value ends nothing. A screen's own name stays in the label, as before
 * (runner/cdp.mjs keptQuery), so `/?screen=orders` keeps its label whole.
 *
 * When the cut removed something (a token, a fragment, a login beside a
 * query), the label ends with ` [xxxxxxxx]`: the first 8 hex digits of the
 * SHA-256 of the part the cut took away, exactly as the route gave it. Two
 * routes that differ only behind their first `?` or `#` keep two labels this
 * way, and the same route keeps one label whatever the order of `--routes`.
 * The mark is a digest: it holds no value, and a short guessable value could
 * still be confirmed by someone who tries values against it. A route with
 * nothing cut keeps the label it always had, with no mark.
 *
 * A label given back to this function comes out unchanged: its digest mark
 * is recognised, so a waiver may name the printed label and a baseline's
 * stored label reads back as itself. A text is a label only when what stands
 * before the mark is itself unchanged by this function; anything else is a
 * route and is cut like any route, so a route that merely ends in the mark
 * shape keeps no text a cut should have taken.
 *
 * @param {string} route the route or label as it was given or printed
 */
export function routeLabel(route) {
  const mark = LABEL_MARK.exec(route);
  if (mark !== null) {
    const before = route.slice(0, mark.index);
    if (routeLabel(before) === before) return route;
  }
  const at = route.search(QUERY_OR_FRAGMENT);
  if (at === -1) return withoutLogins(route);
  const head = route.slice(0, at);
  const cut = route.slice(at);
  const label = `${withoutLogins(head)}${keptQuery(cut)}`;
  if (label === route) return route;
  const digest = createHash('sha256').update(cut).digest('hex').slice(0, 8);
  return `${label} [${digest}]`;
}

/**
 * Expand the verification matrix in sweep order: per route, per theme
 * (each theme change loads the page again), per width (cheap resize innermost).
 * Each state carries the label its route is printed and stored under, decided
 * once by `routeLabel`: one identity per route, so two routes that differ
 * only behind their first `?` or `#` keep two labels, and two identical
 * routes are the same state twice.
 *
 * @param {{routes: string[], themes: string[], widths: number[]}} config
 */
export function expandMatrix(config) {
  const states = [];
  config.routes.forEach((route) => {
    const label = routeLabel(route);
    for (const theme of config.themes) {
      for (const width of config.widths) {
        states.push({ route, label, theme, width });
      }
    }
  });
  return states;
}

/** @param {string} route */
export function routeSlug(route) {
  const slug = route.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug === '' ? 'root' : slug;
}

/** Stable screenshot naming: <route>-<theme>-<width>.png */
export function shotName(route, theme, width) {
  return `${routeSlug(route)}-${theme}-${width}.png`;
}
