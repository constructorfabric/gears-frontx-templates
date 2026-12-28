/**
 * Pure configuration layer for the design-verify runner: CLI argument
 * parsing, verification-matrix expansion, and the screenshot naming
 * convention. No I/O — everything here is unit-testable without a browser.
 */
import path from 'node:path';
import { createHash } from 'node:crypto';
import { shownAddress, withoutAddressSecrets, withoutLogins } from './cdp.mjs';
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
 * Whether `--url` or `--cdp-url` can open the address. The scheme is asked as
 * well: `new URL()` reads `localhost:8900` as the scheme `localhost:`.
 *
 * @param {string} address
 */
const isHttpAddress = (address) =>
  URL.canParse(address) && ['http:', 'https:'].includes(new URL(address).protocol);

/**
 * Whether `new URL()` reads a login in the address (`http:/u:p@h/` holds one,
 * `http://h/@scope/x` does not).
 *
 * @param {string} address
 */
const hasLogin = (address) => {
  const { username, password } = new URL(address);
  return username !== '' || password !== '';
};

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
      // `--url=<address>` is no flag of the runner, but it holds its address.
      const [, name, address] = /^(--url=|--cdp-url=)(.*)$/s.exec(flag) ?? [];
      const shown = isHttpAddress(address ?? '') ? shownAddress(address) : 'an address that cannot be read';
      errors.push(`unknown flag: ${name ? name + shown : withoutAddressSecrets(flag)}`);
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      errors.push(`flag ${flag} needs a value`);
      continue;
    }
    i += 1;
    // The run opens nothing but http and https. The value is not named: what
    // it holds cannot be told apart. An empty --cdp-url is the default, a
    // Chrome of the run's own.
    if ((flag === '--url' || (flag === '--cdp-url' && value !== '')) && !isHttpAddress(value)) {
      errors.push(
        `${flag} is not an address that can be read: it has to start with http:// or https://, like http://localhost:5173/`,
      );
      continue;
    }
    // fetch refuses an address with a login, so no run could reach it.
    if ((flag === '--url' || (flag === '--cdp-url' && value !== '')) && hasLogin(value)) {
      errors.push(`${flag}: a login in the address is not supported`);
      continue;
    }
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
  // As a path under --url it opens another page than the one it names. Like
  // `new URL()`, the look passes over tabs and line breaks.
  if (config.routes.some((route) => /^https?:/i.test(route.replace(/[\t\n\r]/g, '')))) {
    errors.push('--routes takes paths under --url, not full addresses: put the address into --url');
  }
  if (config.themes.length === 0) errors.push('--themes resolved to an empty list');
  // An empty --menu would fall back to the routes and measure a screen the
  // person never asked for, clean: refused like an empty --routes. A run
  // without the flag still walks --routes.
  if (menuGiven && config.menus.length === 0) errors.push('--menu resolved to an empty list');
  // joinUrl writes the route behind --url, so behind a query or a fragment it
  // would open another page than the one it reports. Asked of the text:
  // `new URL()` reads a bare `?` or `#` as none.
  if (!menuGiven && /[?#]/.test(config.url)) {
    errors.push(
      '--url with a "?" or "#" cannot be joined with a route: put that part into --routes, ' +
        'like "/?token=<value>&screen=<name>"; --menu opens --url as given',
    );
  }
  return { config, errors };
}

export const USAGE = `design-verify runner - drive the dev-only design-defect checker across a
width x theme matrix in headless Chrome and emit findings.json.

Usage: node runner/cli.mjs [flags]

  --url <base>              App base URL (default ${DEFAULTS.url}). Without
                            --menu it holds no "?" or "#": they go into
                            --routes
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

/** A screen name of the router's grammar. */
const SCREEN_NAME = /^[a-z][a-z0-9-]*$/;
/**
 * The mark of a cut: the first 8 hex digits of the SHA-256 of the text the cut
 * took away. A route gives the exact text; a selector gives it with its
 * generated ids replaced and its pieces parted (runner/report.mjs). The mark
 * holds no value, but a short guessable value can be confirmed against it.
 *
 * @param {string | Uint8Array} cut
 * @returns {string}
 */
export const cutMark = (cut) => ` [${createHash('sha256').update(cut).digest('hex').slice(0, 8)}]`;
/** The end of a route that reads like the mark a cut label carries. */
const ENDS_LIKE_A_MARK = / \[[0-9a-f]{8}\]$/;

/**
 * The label a route is printed, stored and compared under. It is built once,
 * from the route's own structure: the path without a login, then
 * `?screen=<name>` when the query's `screen` entry (the first one, up to its
 * `;`, as the router reads it) is a screen name, then the mark (cutMark) when
 * anything was cut, login included, so two routes that differ only in what a
 * label may not show keep two labels. A route that itself ends in the shape
 * of a mark carries one too, so it never equals another route's label. A
 * label is no route: it is not given to this function again.
 *
 * @param {string} route the route as it was given
 * @returns {string}
 */
export function routeLabel(route) {
  const [head] = route.split(/[?#]/, 1);
  const rest = route.slice(head.length);
  const [query] = rest.split('#', 1);
  const screen = query.slice(1).split('&').find((entry) => entry.startsWith('screen='));
  const name = screen?.slice('screen='.length).split(';')[0] ?? '';
  const logins = [];
  const label = withoutLogins(head, logins) + (SCREEN_NAME.test(name) ? `?screen=${name}` : '');
  if (label === route && !ENDS_LIKE_A_MARK.test(route)) return label;
  return label + cutMark(logins.join('') + rest);
}

/**
 * Expand the verification matrix in sweep order: per route, per theme
 * (each theme change loads the page again), per width (cheap resize innermost).
 * Every `--routes` entry gets its label here, once; a `--menu` name is no
 * route and is its own label, whatever it holds.
 *
 * @param {{routes: string[], menus?: string[], themes: string[], widths: number[]}} config
 * @returns {Array<{route: string, label: string, theme: string, width: number}>}
 */
export function expandMatrix({ routes, menus = [], themes, widths }) {
  const screens =
    menus.length > 0
      ? menus.map((name) => ({ route: name, label: name }))
      : routes.map((route) => ({ route, label: routeLabel(route) }));
  return screens.flatMap((screen) =>
    themes.flatMap((theme) => widths.map((width) => ({ ...screen, theme, width }))),
  );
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
