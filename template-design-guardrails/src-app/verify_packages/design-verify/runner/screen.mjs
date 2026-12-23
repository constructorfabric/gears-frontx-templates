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
 * `{container, failed, mounted, search, anyShadowRoot, shell, bootFallback, busy}`:
 *
 *   container     whether the page has the shell's screen container
 *   failed        the failure mark as `{extensionId, stage, message}`, or
 *                 null; a styles mark whose gate does not read `failed` is
 *                 stale and reads as null, and a styles mark without an id
 *                 takes one from its gate frame's mounted host
 *   mounted       the extension id of the shown screen's host, or null
 *   search        the page's address query, which the router rewrites
 *   anyShadowRoot whether any element on the page has a shadow root
 *   shell         whether the page holds the shell's boot fallback element
 *   bootFallback  the trimmed text of the fallback when its overlay is
 *                 visible (an empty text counts), else null
 *   busy          the mounted screen's id while its whole content is still
 *                 loading, else null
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
  // An element is busy when it says aria-busy="true", or when it carries no
  // text of its own (its direct text nodes, trimmed) and every element child
  // that is not a style or link is busy in turn: a wrapper around a loading
  // placeholder counts, a busy card beside a title does not.
  const busyElement = (el) => {
    if (el.getAttribute('aria-busy') === 'true') return true;
    const ownText = Array.from(el.childNodes).some(
      (node) => node.nodeType === 3 && String(node.textContent ?? '').trim() !== '',
    );
    if (ownText) return false;
    const elementChildren = Array.from(el.children).filter((child) => !child.matches('${NO_CONTENT_SELECTOR}'));
    return elementChildren.length > 0 && elementChildren.every(busyElement);
  };
  let mounted = null;
  let busy = null;
  if (container) {
    for (const host of container.querySelectorAll('[${EXTENSION_ID_ATTRIBUTE}]')) {
      const root = host.shadowRoot ?? host;
      const content = Array.from(root.children).filter((child) => !child.matches('${NO_CONTENT_SELECTOR}'));
      if (content.length === 0) continue;
      const gate = host.closest('[${GATE_ATTRIBUTE}]');
      if (gate && gate.getAttribute('data-mfe-styles') !== 'applied') continue;
      mounted = host.getAttribute('${EXTENSION_ID_ATTRIBUTE}');
      // The screen is still loading when its whole content is busy: a
      // placeholder alone, however it is wrapped. A part that is busy inside
      // a screen with anything else in it does not stop the check.
      if (content.every(busyElement)) busy = mounted;
      break;
    }
  }
  // The shell's boot fallback (template-shell/index.html): the element stands
  // outside the root, so it survives the app's mount and only the app's own
  // dismiss decides it. A page that holds it belongs to this shell, and one
  // the app has not dismissed yet covers the whole page - the reveal takes
  // the hidden attribute off and writes an inline display of its own, the
  // dismissal writes both back, so both are read; the text may be empty and
  // the overlay still counts as visible.
  const bootFallbackElement = document.querySelector('[data-boot-fallback]');
  let bootFallback = null;
  if (
    bootFallbackElement &&
    !bootFallbackElement.hasAttribute('hidden') &&
    ((bootFallbackElement.style && bootFallbackElement.style.display) || '') !== 'none'
  ) {
    const text = bootFallbackElement.querySelectorAll('[data-boot-fallback-text]')[0];
    bootFallback = text ? String(text.textContent ?? '').trim() : '';
  }
  return {
    container: container !== null,
    failed,
    mounted,
    search: location.search,
    anyShadowRoot: Array.from(document.querySelectorAll('*')).some((el) => el.shadowRoot !== undefined && el.shadowRoot !== null),
    shell: bootFallbackElement !== null,
    bootFallback,
    busy,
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
 * id, or null when the click found no element that carries one - and the
 * label that was asked for, which a failure names.
 *
 * @param {string | null} extensionId
 * @param {string} [label]
 * @returns {{mode: 'menu', extensionId: string | null, label: string}}
 */
export function menuRequest(extensionId, label = '') {
  return { mode: 'menu', extensionId, label };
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
 * by the normal rules. A page that carries the shell's boot fallback element
 * (`shell`) belongs to this shell whatever it shows, so that acceptance never
 * happens for it: past the grace it is a shell that drew no container, which
 * is a failure unless the person said `noShell` - that this project's pages
 * have no screen container on purpose.
 *
 * Before all of that, a page whose boot fallback overlay is visible is a
 * failure at once, in every mode and for every request, container or not:
 * the overlay covers the whole page, so the app did not start and nothing
 * else on the page can be measured. A failure mark of a screen still comes
 * first, since it says which screen failed and why.
 *
 * A menu request whose item carries an extension id waits for the container
 * the same way: a shadow root of something else on the page - a widget behind
 * a redirect to sign-in - is not that item's screen, and the wait's timeout
 * is the failure. Only an item whose test id carries no id - the click found
 * no element that carries one - falls back to a mounted shadow root, and
 * only while no container was seen on this page load (`wait.containerSeen`):
 * where the shell's container is, or was, the label was looked for among the
 * shell's own menu items first, and a label none of them carries is a
 * failure at once - whatever the page already shows is not the screen the
 * label stands for. A page without the container keeps the fallback, unless
 * it belongs to the shell (`shell`) and the person did not say `noShell`:
 * then the wait holds the page to the container.
 *
 * @param {{container: boolean, failed: {extensionId: string, stage: string, message: string} | null,
 *   mounted: string | null, search: string, anyShadowRoot: boolean,
 *   shell?: boolean, bootFallback?: string | null, busy?: string | null, consoleLines?: string[]}} read
 *   `shell`: whether the page holds the shell's boot fallback element;
 *   `bootFallback`: the trimmed text of that fallback when its overlay is
 *   visible (an empty text counts), else null; `busy`: the mounted screen's
 *   id while its whole content is still loading, else null
 * @param {{mode: 'route', route: string, screen: string | null, isRoot: boolean}
 *   | {mode: 'menu', extensionId: string | null, label?: string}} request
 * @param {{withoutContainerMs?: number, containerSeen?: boolean, acceptAfterMs?: number,
 *   shell?: boolean, noShell?: boolean}} [wait]
 *   `withoutContainerMs`: how long this wait has read the page without the
 *   container (Infinity for a page already accepted); `containerSeen`: whether
 *   a read of this page load has seen the container; `acceptAfterMs`: how
 *   long that makes it a project without this shell, at most the wait's
 *   timeout; `shell`: whether a read of this page load has seen the shell's
 *   boot fallback element, kept for the load like `containerSeen` (defaults
 *   to the read's own `shell`); `noShell`: the person's word that this
 *   project's pages have no screen container on purpose. Defaults keep the
 *   page waiting for the full grace.
 * @returns {{status: 'open' | 'waiting' | 'failed', noShell?: true, busy?: string, message?: string}}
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
  // The boot fallback overlay is fixed over the whole page, so nothing the
  // request names can be measured while it stands: the app did not start.
  // An empty text still counts, since the overlay itself is up.
  if (read.bootFallback != null) {
    return { status: 'failed', message: `the app did not start: "${read.bootFallback}"` };
  }
  // The mounted screen still shows only its loading placeholder: nothing on
  // it can be measured yet, so what would open holds instead, and the wait's
  // deadline names that screen.
  const busy = typeof read.busy === 'string' && read.busy !== '' ? read.busy : null;
  const shown = (isShown) =>
    isShown ? (busy !== null ? { status: 'waiting', busy } : { status: 'open' }) : { status: 'waiting' };
  // Whether the page belongs to this shell: a read of this page load saw the
  // shell's boot fallback element, or this read does.
  const shell = wait.shell ?? read.shell === true;
  if (!read.container) {
    if (request.mode === 'route') {
      if (request.screen !== null) return { status: 'waiting' };
      const without = wait.withoutContainerMs ?? 0;
      if (without < (wait.acceptAfterMs ?? NO_SHELL_GRACE_MS)) return { status: 'waiting' };
      // The page carries the shell's own markup, so it is this shell's page:
      // a shell that drew no container in the grace is a shell that did not
      // come up, not a project without a shell. With --no-shell the person
      // said this project's pages have no screen container on purpose, and
      // the page is measured as it is.
      if (shell && !wait.noShell) {
        const grace = wait.acceptAfterMs ?? NO_SHELL_GRACE_MS;
        return {
          status: 'failed',
          message:
            `this page belongs to this shell, but the shell drew no screen container within ${grace}ms; ` +
            '--no-shell measures a page that has no screen container on purpose',
        };
      }
      return { status: 'open', noShell: true };
    }
    // A menu request with an extension id is judged by the shell's container,
    // like an address that names a screen: a shadow root of something else -
    // a widget behind a redirect to sign-in - says nothing about that screen,
    // and only the wait's timeout ends it.
    if (request.extensionId !== null) return { status: 'waiting' };
    // An item whose test id carries no id clicked something outside the
    // shell's menu. While no container was seen on this page load the page
    // may still be a project without this shell, and the mounted shadow root
    // is what the click opened - unless the page belongs to this shell and
    // the person did not say --no-shell, in which case the wait holds it to
    // the container. Once the container was seen, the label was already
    // looked for among the shell's menu items, so it is a failure.
    if (shell && !wait.noShell) return { status: 'waiting' };
    if (wait.containerSeen === true) {
      return {
        status: 'failed',
        message:
          `"${request.label}" is not a menu item of the shell: ` +
          'no menu-item- element has this label',
      };
    }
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
      return shown(read.mounted !== null);
    }
    const named = searchNames(read.search);
    return shown(read.mounted !== null && named === request.screen);
  }
  if (request.extensionId === null) {
    // The container is there, so the label was looked for among the shell's
    // own menu items and none carries it: whatever the page already shows is
    // not the screen the label stands for.
    return {
      status: 'failed',
      message:
        `"${request.label}" is not a menu item of the shell: ` +
        'no menu-item- element has this label',
    };
  }
  return shown(read.mounted === request.extensionId);
}
