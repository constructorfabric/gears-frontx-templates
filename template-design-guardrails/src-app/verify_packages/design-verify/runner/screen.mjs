/**
 * Whether a state's page shows its screen, in the composed app the shell
 * renders. Everything here is pure: the page expression is evaluated over
 * CDP, the rest decides on what the page and the console gave back.
 *
 * The shell (template-shell src-app/app/mfe/MfeScreenContainer.tsx) holds the
 * screen in a `[data-mfe-screen-container]` element. The mounted screen's host
 * inside it carries `data-extension-id="<extension id>"`, and the screen is
 * shown when the host's shadow root (or the host itself without one) holds a
 * child that is neither a style nor a link element - the React lifecycle puts
 * its cloned styles and stylesheet links into the shadow root before it
 * renders, so a screen that throws on its first render leaves only them, and
 * the style gate's parked sheet (`style[data-mfe-style-gate-sheet]`) is one of
 * those styles - and the host's nearest
 * `[data-mfe-style-gate]` reports `data-mfe-styles="applied"`; without such a
 * gate the content is enough.
 *
 * A screen the shell could not load leaves a failure mark - on the container
 * itself or on an element inside it: `data-frontx-screen-load-failed` holds
 * the extension id (empty when none is known), `data-frontx-screen-load-stage`
 * the stage (bootstrap, mount or styles) and `data-frontx-screen-load-message`
 * a fixed text of that stage. The styles mark of the shell
 * (`MfeStyleGate.tsx`) always carries an empty id; this module reads the id
 * from the mounted host of the mark's own gate frame, and counts the mark
 * only while that gate reports `data-mfe-styles="failed"`, so a mark React
 * has not taken out yet is not read as the next screen's failure. The mark
 * never carries the error itself, which
 * may hold private data: the shell prints the error on the console, so the
 * cause is read from there (see failureCause).
 */

/** The attribute naming the screen container the shell renders. */
export const SCREEN_CONTAINER_ATTRIBUTE = 'data-mfe-screen-container';

/** The attribute naming a mounted screen's host element. */
export const EXTENSION_ID_ATTRIBUTE = 'data-extension-id';

/**
 * The children of a shadow root (or of a host without one) that are never the
 * screen's content: the lifecycle's cloned styles and stylesheet links are in
 * the root before the first render, so a screen that throws on that render
 * leaves only them, and the style gate's parked sheet is one of those styles.
 */
const NO_CONTENT_SELECTOR = 'style, link';

/** The element whose `data-mfe-styles` says whether the fragment's stylesheets are in. */
const GATE_ATTRIBUTE = 'data-mfe-style-gate';

const FAILURE_ID_ATTRIBUTE = 'data-frontx-screen-load-failed';
const FAILURE_STAGE_ATTRIBUTE = 'data-frontx-screen-load-stage';
const FAILURE_MESSAGE_ATTRIBUTE = 'data-frontx-screen-load-message';

/**
 * The page expression that reads the screen state. Returns
 * `{container, failed, mounted, search, anyShadowRoot}`:
 *
 *   container     whether the page has the shell's screen container
 *   failed        the failure mark as `{extensionId, stage, message}`, or
 *                 null; a styles mark whose gate does not read `failed` is
 *                 stale and reads as null, and a styles mark without an id
 *                 takes one from its gate frame's mounted host
 *   mounted       the extension id of the shown screen's host, or null
 *   search        the page's address query, which the router rewrites
 *   anyShadowRoot whether any element on the page has a shadow root
 *
 * Deliberately free of `instanceof` and helpers: the runner evaluates it in
 * the page, and the tests run it in a `vm` context over another realm's DOM.
 */
export const SCREEN_STATE_EXPRESSION = `(() => {
  const container = document.querySelector('[${SCREEN_CONTAINER_ATTRIBUTE}]');
  let failed = null;
  if (container) {
    const marked = [container, ...container.querySelectorAll('*')].find((el) =>
      el.hasAttribute('${FAILURE_ID_ATTRIBUTE}'),
    );
    if (marked) {
      const stage = marked.getAttribute('${FAILURE_STAGE_ATTRIBUTE}') ?? '';
      let extensionId = marked.getAttribute('${FAILURE_ID_ATTRIBUTE}') ?? '';
      // The shell's styles mark carries no id (MfeStyleGate.tsx knows none):
      // its id comes from the mounted host of the gate frame whose child the
      // mark's wrapper is. The mark counts only while that gate reads
      // data-mfe-styles="failed": the watch writes the gate's attribute in
      // the DOM at once and React takes the mark out a moment later, so
      // between two screens an old mark can stand next to the new host. A
      // mark whose gate reads anything else is such a leftover and is no
      // failure; a mark with no gate frame of its own keeps the empty id and
      // counts as any other mark.
      let stale = false;
      if (stage === 'styles' && extensionId === '') {
        const gate = Array.from(container.querySelectorAll('[${GATE_ATTRIBUTE}]')).find(
          (frame) => frame.parentElement !== null && frame.parentElement === marked.parentElement,
        );
        if (gate === undefined) {
          stale = false;
        } else if (gate.getAttribute('data-mfe-styles') === 'failed') {
          const host = gate.querySelectorAll('[${EXTENSION_ID_ATTRIBUTE}]')[0];
          if (host) extensionId = host.getAttribute('${EXTENSION_ID_ATTRIBUTE}') ?? '';
        } else {
          stale = true;
        }
      }
      if (!stale) {
        failed = {
          extensionId,
          stage,
          message: marked.getAttribute('${FAILURE_MESSAGE_ATTRIBUTE}') ?? '',
        };
      }
    }
  }
  let mounted = null;
  if (container) {
    for (const host of container.querySelectorAll('[${EXTENSION_ID_ATTRIBUTE}]')) {
      const root = host.shadowRoot ?? host;
      if (!Array.from(root.children).some((child) => !child.matches('${NO_CONTENT_SELECTOR}'))) continue;
      const gate = host.closest('[${GATE_ATTRIBUTE}]');
      if (gate && gate.getAttribute('data-mfe-styles') !== 'applied') continue;
      mounted = host.getAttribute('${EXTENSION_ID_ATTRIBUTE}');
      break;
    }
  }
  return {
    container: container !== null,
    failed,
    mounted,
    search: location.search,
    anyShadowRoot: Array.from(document.querySelectorAll('*')).some((el) => el.shadowRoot !== undefined && el.shadowRoot !== null),
  };
})()`;

/**
 * What the person asked the runner to show, read from the routes-mode address
 * as they gave it - before any navigation, since the router rewrites the
 * page's address. `screen` is the name from the `screen` query entry (the
 * value is the name, then optional `;key=value` parameters), or null when the
 * address names none; a `#fragment` is never part of the name, or the request
 * would never match the screen the page settled on. `isRoot` is true when the
 * path is empty or `/`.
 *
 * @param {string} route
 * @returns {{mode: 'route', route: string, screen: string | null, isRoot: boolean}}
 */
export function screenRequest(route) {
  // Built the way the runner's joinUrl builds the address the page is
  // loaded from: the route with at most one leading slash behind a host. A
  // route that starts with `//` read as a host of its own in a URL
  // constructor - `//?screen=orders` throws, `//login` reads as the root -
  // and `--routes` is not validated, so one malformed route would abort the
  // run before any state was recorded.
  const url = new URL(`http://x/${route.replace(/^\//, '')}`);
  return { mode: 'route', route, screen: searchNames(url.search), isRoot: url.pathname === '/' };
}

/**
 * The menu-mode request: the extension id of the clicked item, from its test
 * id, or null when the item carries none.
 *
 * @param {string | null} extensionId
 * @returns {{mode: 'menu', extensionId: string | null}}
 */
export function menuRequest(extensionId) {
  return { mode: 'menu', extensionId };
}

/** The screen name the page's own query names, or null. @param {string} search */
function searchNames(search) {
  const raw = new URLSearchParams(search).get('screen');
  return raw ? raw.split(';')[0] || null : null;
}

/**
 * The console line the shell prints when a screen load fails, per stage. The
 * mount line carries the extension id between the prefix and its colon.
 */
const FAILURE_CONSOLE_PREFIX = {
  bootstrap: '[MFE Bootstrap] Failed to bootstrap MFE:',
  mount: '[MFE Bootstrap] Failed to load screen',
  styles: '[MFE Bootstrap] Failed to load the styles of a screen',
};

/**
 * The error behind a failure mark: the last console line of this page load
 * that carries the shell's prefix for the mark's stage, its first line
 * without the prefix. A mount line names the screen it belongs to
 * (`Failed to load screen <id>:`), so with a known extension id only that
 * screen's line counts and another screen's failure in the same page is not
 * read as the cause. A prefixed line with no text after the prefix says
 * nothing (the styles line printed without the sheet addresses): the other
 * stages skip such a line, while the styles stage stops there, since its
 * lines carry no screen id and the latest one is this mark's own - an older
 * screen's line is never read as the cause. With no line left, the mark's
 * own message. The mark never carries the error, so the console is the only
 * place the cause lives.
 *
 * @param {{extensionId: string, stage: string, message: string}} mark
 * @param {string[]} consoleLines the console lines of this page load
 * @returns {string}
 */
export function failureCause(mark, consoleLines) {
  const prefix = FAILURE_CONSOLE_PREFIX[mark.stage] ?? '';
  const id = mark.extensionId ?? '';
  for (let i = consoleLines.length - 1; i >= 0; i -= 1) {
    const line = consoleLines[i];
    const at = prefix === '' ? -1 : line.indexOf(prefix);
    if (at === -1) continue;
    const rest = line.slice(at + prefix.length);
    let cause;
    if (mark.stage === 'mount') {
      // The id stands between the prefix and its closing colon, the cause
      // after the colon.
      const colon = rest.indexOf(':');
      if (colon === -1) continue;
      if (id && rest.slice(0, colon).trim() !== id) continue;
      cause = rest.slice(colon + 1);
    } else {
      cause = rest;
    }
    cause = cause.trim().split('\n')[0].trim();
    if (cause) return cause;
    // A styles line names no screen, so the latest one is this mark's own:
    // an older line of the stage is another screen's sheet and says nothing
    // about this mark.
    if (mark.stage === 'styles') break;
  }
  return mark.message ?? '';
}

/**
 * How long a page may sit without the screen container before the wait counts
 * it as a project without this shell. The runner caps this at its own
 * timeout, so a wait shorter than the grace still ends at its deadline.
 */
export const NO_SHELL_GRACE_MS = 5_000;

/**
 * Why a screen is not shown, or whether it is. Decides on one read of the
 * page (`SCREEN_STATE_EXPRESSION`) plus the console lines of this page load,
 * and the request (`screenRequest` or `menuRequest`).
 *
 *   open     the page shows what was asked for; the state may be swept
 *   waiting  nothing decided yet; the caller may poll and try again
 *   failed   a failure mark, or an address that can name no screen
 *
 * A failure mark wins over everything: a screen that failed after it opened
 * is still a failure. In menu mode only a mark for the clicked item, or one
 * whose item is unknown, counts - the page's first screen may have failed on
 * its own, which is not the clicked screen's failure.
 *
 * A page without the container is not yet a page without the shell: the shell
 * may still be behind its start or sign-in state. An address that names a
 * screen therefore waits for the container, and the wait's timeout is the
 * failure. An address without a screen name waits too, until the page has
 * gone without the container for the grace the caller passes; then the page
 * belongs to a project without this shell and is measured as it is. A page
 * accepted that way carries `noShell`, so the caller does not wait for it
 * again at its other widths, while a container that appears later is judged
 * by the normal rules.
 *
 * A menu request whose item carries an extension id waits for the container
 * the same way: a shadow root of something else on the page - a widget behind
 * a redirect to sign-in - is not that item's screen, and the wait's timeout
 * is the failure. Only an item whose test id carries no id falls back to a
 * mounted shadow root, and only while no container was seen on this page
 * load (`wait.containerSeen`): once the shell drew its container, the page is
 * one of this shell even when the container goes again, and any shadow root
 * stops reading as the screen.
 *
 * @param {{container: boolean, failed: {extensionId: string, stage: string, message: string} | null,
 *   mounted: string | null, search: string, anyShadowRoot: boolean, consoleLines?: string[]}} read
 * @param {{mode: 'route', route: string, screen: string | null, isRoot: boolean}
 *   | {mode: 'menu', extensionId: string | null}} request
 * @param {{withoutContainerMs?: number, containerSeen?: boolean, acceptAfterMs?: number}} [wait]
 *   `withoutContainerMs`: how long this wait has read the page without the
 *   container (Infinity for a page already accepted); `containerSeen`: whether
 *   a read of this page load has seen the container; `acceptAfterMs`: how
 *   long that makes it a project without this shell, at most the wait's
 *   timeout. Defaults keep the page waiting for the full grace.
 * @returns {{status: 'open' | 'waiting' | 'failed', noShell?: true, message?: string}}
 */
export function screenVerdict(read, request, wait = {}) {
  const mark = read.failed;
  if (mark) {
    const id = mark.extensionId ?? '';
    const counts =
      request.mode === 'route' ||
      (request.extensionId === null ? id === '' : id === '' || id === request.extensionId);
    if (counts) {
      const known = id ? `, ${id}` : '';
      return {
        status: 'failed',
        message: `screen failed to load (${mark.stage}${known}): ${failureCause(mark, read.consoleLines ?? [])}`,
      };
    }
  }
  if (!read.container) {
    if (request.mode === 'route') {
      if (request.screen !== null) return { status: 'waiting' };
      const without = wait.withoutContainerMs ?? 0;
      if (without < (wait.acceptAfterMs ?? NO_SHELL_GRACE_MS)) return { status: 'waiting' };
      return { status: 'open', noShell: true };
    }
    // A menu request with an extension id is judged by the shell's container,
    // like an address that names a screen: a shadow root of something else -
    // a widget behind a redirect to sign-in - says nothing about that screen,
    // and only the wait's timeout ends it.
    if (request.extensionId !== null) return { status: 'waiting' };
    // An item whose test id carries no id falls back to a mounted shadow
    // root, and only while no container was seen on this page load: once the
    // shell drew its container, the page is one of this shell even when the
    // container goes again, and any shadow root stops reading as the screen.
    if (wait.containerSeen === true) return { status: 'waiting' };
    return read.anyShadowRoot ? { status: 'open' } : { status: 'waiting' };
  }
  if (request.mode === 'route') {
    if (request.screen === null) {
      if (!request.isRoot) {
        return {
          status: 'failed',
          message: `the address "${request.route}" names no screen; a screen's address is "/?screen=<name>"`,
        };
      }
      return read.mounted !== null ? { status: 'open' } : { status: 'waiting' };
    }
    const named = searchNames(read.search);
    return read.mounted !== null && named === request.screen ? { status: 'open' } : { status: 'waiting' };
  }
  if (request.extensionId === null) {
    return read.mounted !== null ? { status: 'open' } : { status: 'waiting' };
  }
  return read.mounted === request.extensionId ? { status: 'open' } : { status: 'waiting' };
}
