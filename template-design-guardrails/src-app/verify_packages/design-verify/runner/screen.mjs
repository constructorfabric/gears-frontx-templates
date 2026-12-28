/**
 * Whether a state's page shows its screen, in the composed app the shell
 * renders. Everything here is pure: the page expression is evaluated over
 * CDP, the rest decides on what the page and the console gave back.
 *
 * The shell (template-shell src-app/app/mfe/MfeScreenContainer.tsx) holds the
 * screen in a `[data-mfe-screen-container]` element. The mounted screen's host
 * inside it carries `data-extension-id="<extension id>"`, and the screen is
 * shown when what the host holds (its shadow root, or its children) has at
 * least one visible item that stands outside every `aria-busy="true"` element
 * of the screen. SCREEN_STATE_EXPRESSION says what a visible item is and which
 * one rule decides that something is drawn. The screen is loading while it
 * holds visible items and every one of them sits inside busy elements (a
 * placeholder, however wrapped), and empty when it holds none; the host's
 * nearest `[data-mfe-style-gate]` must report `data-mfe-styles="applied"`;
 * without such a gate the content alone decides. When the mounted screen
 * itself holds no visible item outside a busy element, the page's dialogs are
 * walked with the same rule, the shell's own modal layer
 * (`data-modal-layer`, open while it carries `role="dialog"`) left out.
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

import { withoutAddressSecrets } from './cdp.mjs';
import { shownLine } from './report.mjs';

/** The attribute naming the screen container the shell renders. */
export const SCREEN_CONTAINER_ATTRIBUTE = 'data-mfe-screen-container';

/** The attribute naming a mounted screen's host element. */
export const EXTENSION_ID_ATTRIBUTE = 'data-extension-id';

/**
 * The elements that are never the screen's content, wherever they sit: the
 * lifecycle's cloned styles and stylesheet links are in the root before the
 * first render, so a screen that throws on that render leaves only them, the
 * style gate's parked sheet is one of those styles, and a template's or a
 * script's or a meta's contents are never shown. Nothing inside them counts,
 * so the walk never descends into one.
 */
const NO_CONTENT_SELECTOR = 'style, link, script, template, meta';

/** The elements that draw by themselves whatever they hold, so their own box decides. */
const SELF_DRAWING_SELECTOR =
  'svg, canvas, img, picture, video, audio, iframe, object, embed, input, textarea, select, progress, meter';

/** The element whose `data-mfe-styles` says whether the fragment's stylesheets are in. */
const GATE_ATTRIBUTE = 'data-mfe-style-gate';

const FAILURE_ID_ATTRIBUTE = 'data-frontx-screen-load-failed';
const FAILURE_STAGE_ATTRIBUTE = 'data-frontx-screen-load-stage';
const FAILURE_MESSAGE_ATTRIBUTE = 'data-frontx-screen-load-message';

/**
 * The page expression that reads the screen state. Returns
 * `{container, failed, mounted, search, anyShadowRoot, shell, bootFallback, busy, empty}`:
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
 *   busy          the mounted screen's id while it holds visible items and
 *                 every one of them sits inside busy elements, else null
 *   empty         the id of a mounted screen whose root holds no visible
 *                 item at all, else null
 *   modalLayer    whether the shell's modal layer stands open over the
 *                 page (`role="dialog"` on the element that carries
 *                 `data-modal-layer`)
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
  // A screen is shown when its root holds a visible item outside every
  // aria-busy="true" element of the screen. A visible item is
  //   - text that is not white space, in an element that is drawn, with a box;
  //   - a drawn leaf (no element children, shadow root or text) with a box of
  //     its own;
  //   - a drawn element with a box that draws by itself, holds an open shadow
  //     root or paints a background image (a background colour alone paints
  //     nothing the walk can read);
  //   - text of a drawn ::before or ::after, whatever box its element has.
  // An element with children never counts by its own box otherwise, so a
  // padded wrapper around nothing is no screen: its shadow root and its
  // children are walked. Nothing inside
  // ${NO_CONTENT_SELECTOR} is an item.
  //
  // The one rule for what is drawn, for an element, a host, a dialog and a
  // pseudo element alike: computed visibility "visible" and display other
  // than none, and for a pseudo element (edge) its own and its element's,
  // which has to be laid out. Opacity is not read, so a screen that fades in
  // is there. checkVisibility() does not fit: it reads false for display:
  // contents, whose text and children are drawn, and takes no pseudo
  // element. An element below display: none keeps its own computed display;
  // the box each item needs says it is not laid out. A hidden element is
  // still walked, since visibility can be set back inside it.
  const isDrawn = (el, edge) => {
    const style = getComputedStyle(el, edge);
    if (style.visibility !== 'visible' || style.display === 'none') return false;
    return edge === undefined || (isDrawn(el) && el.getClientRects().length > 0);
  };
  const hasBox = (node) => {
    const box = node.getBoundingClientRect();
    return box != null && Number(box.width) > 0 && Number(box.height) > 0;
  };
  const isText = (node) => node.nodeType === 3 && String(node.textContent ?? '').trim() !== '';
  const EDGES = ['::before', '::after'];
  // A pseudo element that is not drawn but takes room in the flow: a box
  // around nothing else is not the element's own.
  const takesRoomUndrawn = (el, edge) => {
    const { content, display, position } = getComputedStyle(el, edge);
    const generated = Boolean(content) && content !== 'none' && content !== 'normal' && display !== 'none';
    return generated && position !== 'absolute' && position !== 'fixed' && !isDrawn(el, edge);
  };
  const isLeaf = (el) =>
    !el.shadowRoot &&
    el.children.length === 0 &&
    !Array.from(el.childNodes).some(isText) &&
    !EDGES.some((edge) => takesRoomUndrawn(el, edge));
  // A surface around a busy part is the placeholder's own, so neither a
  // background nor the box of a shadow host counts there.
  const holdsBusy = (root) =>
    Array.from(root.querySelectorAll('*')).some(
      (el) => el.getAttribute('aria-busy') === 'true' || (el.shadowRoot ? holdsBusy(el.shadowRoot) : false),
    );
  const isSurface = (el) => {
    const image = getComputedStyle(el).backgroundImage;
    const paints = typeof image === 'string' && image !== '' && image !== 'none';
    return (paints || Boolean(el.shadowRoot)) && !holdsBusy(el) && !(el.shadowRoot && holdsBusy(el.shadowRoot));
  };
  // The computed content of a pseudo element is a list of strings and other
  // items (a counter, an image), then its alternative text behind a slash,
  // which draws nothing. White space in a string draws nothing either:
  // content: " " on ::after is a common way to clear floats.
  const drawsText = (el, edge) => {
    const items = String(getComputedStyle(el, edge).content ?? '').match(/"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|[^\\s"']+/g) ?? [];
    const alternative = items.indexOf('/');
    return items
      .slice(0, alternative === -1 ? items.length : alternative)
      .some((item) => item !== 'none' && item !== 'normal' && item.replace(/^["']|["']$/g, '').trim() !== '');
  };
  // One walk of what an element holds, its shadow root first, stopping at
  // the first visible item outside a busy element.
  const visibleItems = (root, rootBusy) => {
    const found = { any: false, free: false };
    const count = (busy) => {
      found.any = true;
      if (!busy) found.free = true;
    };
    const visit = (parent, busy) => {
      for (const tree of parent.shadowRoot ? [parent.shadowRoot, parent] : [parent]) {
        for (const node of Array.from(tree.childNodes)) {
          if (found.free) return;
          if (isText(node)) {
            const range = document.createRange();
            range.selectNodeContents(node);
            if (hasBox(range) && isDrawn(parent)) count(busy);
          }
          if (node.nodeType !== 1 || node.matches('${NO_CONTENT_SELECTOR}')) continue;
          const nodeBusy = busy || node.getAttribute('aria-busy') === 'true';
          const drawnByBox =
            isDrawn(node) && hasBox(node) && (isLeaf(node) || node.matches('${SELF_DRAWING_SELECTOR}') || isSurface(node));
          if (drawnByBox || EDGES.some((edge) => drawsText(node, edge) && isDrawn(node, edge))) {
            count(nodeBusy);
          } else {
            visit(node, nodeBusy);
          }
        }
      }
    };
    visit(root, rootBusy);
    return found;
  };
  // A screen can draw all of its content in a dialog attached to
  // document.body, so when the mounted screen itself has no visible item
  // outside a busy element, the page's dialogs are walked the same way:
  // [role="dialog"], [role="alertdialog"] and an open dialog element,
  // outside the screen container, the boot fallback and the shell's own
  // modal layer (data-modal-layer, template-shell src-app/app/mfe/
  // MfeScreenContainer.tsx), which is never the screen's content. A dialog
  // that is busy, or stands inside a busy element, is busy as a whole.
  const screenDialogs = () =>
    Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')).filter(
      (dialog) =>
        dialog.closest('[data-mfe-screen-container]') === null &&
        dialog.closest('[data-boot-fallback]') === null &&
        dialog.closest('[data-modal-layer]') === null,
    );
  // The dialogs belong to the page, not to one host of the loop below, so
  // one walk of them is shared by every host and by both legs of the rule.
  let dialogItems = null;
  const walkedDialogs = () => {
    if (dialogItems !== null) return dialogItems;
    const found = { any: false, free: false };
    for (const dialog of screenDialogs()) {
      const items = visibleItems(dialog, dialog.closest('[aria-busy="true"]') !== null);
      if (items.free) {
        found.free = true;
        break;
      }
      if (items.any) found.any = true;
    }
    dialogItems = found;
    return found;
  };
  let mounted = null;
  let busy = null;
  let empty = null;
  if (container) {
    // The first host the gate lets through: when every host root shows
    // nothing, the page's dialogs are judged against it.
    let firstHost = null;
    for (const host of container.querySelectorAll('[${EXTENSION_ID_ATTRIBUTE}]')) {
      const gate = host.closest('[${GATE_ATTRIBUTE}]');
      if (gate && gate.getAttribute('data-mfe-styles') !== 'applied') continue;
      if (firstHost === null) firstHost = host;
      const items = visibleItems(host, false);
      if (!items.any) continue;
      mounted = host.getAttribute('${EXTENSION_ID_ATTRIBUTE}');
      // The screen is still loading when every visible item it holds sits
      // inside busy elements: a placeholder alone, however it is wrapped. A
      // part that is busy inside a screen with anything else in it does not
      // stop the check. Its dialogs are asked with it, and one free item in
      // one of them shows the screen.
      if (!items.free && !walkedDialogs().free) busy = mounted;
      empty = null;
      break;
    }
    if (mounted === null && firstHost !== null) {
      // Every host root shows nothing: the screen's content may stand in a
      // dialog of the page. One free item in one of its dialogs shows the
      // screen; only busy items there leave it loading; nothing at all
      // leaves it empty.
      const dialogs = walkedDialogs();
      const firstId = firstHost.getAttribute('${EXTENSION_ID_ATTRIBUTE}');
      if (dialogs.free) {
        mounted = firstId;
        empty = null;
      } else if (dialogs.any) {
        mounted = firstId;
        busy = mounted;
        empty = null;
      } else if (empty === null) {
        empty = firstId;
      }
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
  // The shell's modal layer over the screen (data-modal-layer,
  // template-shell src-app/app/mfe/MfeScreenContainer.tsx): it is open while
  // the layer itself carries role="dialog". The wait names it at its
  // deadline when the screen under it shows nothing - the dialog open over
  // the screen is the shell's, and it is no content of the screen.
  const modalLayerElement = document.querySelector('[data-modal-layer]');
  const modalLayer =
    modalLayerElement !== null && modalLayerElement.getAttribute('role') === 'dialog';
  return {
    container: container !== null,
    failed,
    mounted,
    search: location.search,
    pathname: location.pathname,
    anyShadowRoot: Array.from(document.querySelectorAll('*')).some((el) => el.shadowRoot !== undefined && el.shadowRoot !== null),
    shell: bootFallbackElement !== null,
    bootFallback,
    busy,
    empty,
    modalLayer,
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

/** A path without the marks that make no other page: a `/` at its end, an escape of a plain character. @param {string} path */
function plainPath(path) {
  return path.replace(/\/+$/, '').replace(/%[0-9a-f]{2}/gi, (escape) => {
    const character = String.fromCharCode(parseInt(escape.slice(1), 16));
    return /[\w.~-]/.test(character) ? character : escape.toUpperCase();
  });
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
 * place the cause lives. It is found in the line as the page printed it, and
 * is cut only then, by what that line is (runner/report.mjs shownLine).
 *
 * @param {{extensionId: string, stage: string, message: string}} mark
 * @param {string[]} consoleLines the console lines of this page load, raw
 * @returns {string} the cause as it may be printed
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
    if (cause) return shownLine(line, cause);
    // A styles line names no screen, so the latest one is this mark's own:
    // an older line of the stage is another screen's sheet and says nothing
    // about this mark.
    if (mark.stage === 'styles') break;
  }
  return withoutAddressSecrets(mark.message ?? '');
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
 * happens for it: the wait holds it to its deadline, and the deadline is the
 * failure (`shellNoContainer` marks the verdict so the caller's deadline
 * names the shell), unless the person said `noShell` - that this project's
 * pages have no screen container on purpose.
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
 *   mounted: string | null, search: string, pathname?: string, anyShadowRoot: boolean,
 *   shell?: boolean, bootFallback?: string | null, busy?: string | null, empty?: string | null,
 *   modalLayer?: boolean, consoleLines?: string[]}} read
 *   `shell`: whether the page holds the shell's boot fallback element;
 *   `bootFallback`: the trimmed text of that fallback when its overlay is
 *   visible (an empty text counts), else null; `busy`: the mounted screen's
 *   id while every visible item it holds sits inside busy elements, else
 *   null; `empty`: the id of a mounted screen whose root holds no visible
 *   item at all, else null; `modalLayer`: whether the shell's modal layer
 *   stands open over the page (`role="dialog"` on the element that carries
 *   `data-modal-layer`)
 * @param {{mode: 'route', route: string, screen: string | null, isRoot: boolean, path?: string}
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
 * @returns {{status: 'open' | 'waiting' | 'failed', noShell?: true, busy?: string,
 *   empty?: string, modalLayer?: true, shellNoContainer?: true, message?: string}}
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
  // The person said this project's pages have no screen container on
  // purpose. A page load that has one - this read, or an earlier read of the
  // same load - is not what the word describes, so the call is wrong: the
  // state fails at once, for every kind of request, and the flag has to be
  // dropped. A failure mark and a visible boot fallback are named first, as
  // they would be without the flag.
  if (wait.noShell === true && (read.container || wait.containerSeen === true)) {
    return {
      status: 'failed',
      message: 'this page has the shell\'s screen container, so --no-shell does not apply to it: drop the flag',
    };
  }
  // The mounted screen still shows only its loading placeholder, or is
  // mounted and shows nothing: nothing on it can be measured yet, so what
  // would open holds instead, and the wait's deadline names that screen.
  const busy = typeof read.busy === 'string' && read.busy !== '' ? read.busy : null;
  const empty = typeof read.empty === 'string' && read.empty !== '' ? read.empty : null;
  // The shell's modal layer stands open over a screen that shows nothing:
  // the wait names it at the deadline, since the dialog over the screen is
  // the shell's and reads as no content of the screen.
  const shown = (isShown) =>
    isShown
      ? (busy !== null ? { status: 'waiting', busy } : { status: 'open' })
      : empty !== null
        ? (read.modalLayer === true
            ? { status: 'waiting', empty, modalLayer: true }
            : { status: 'waiting', empty })
        : { status: 'waiting' };
  // Whether the page belongs to this shell: a read of this page load saw the
  // shell's boot fallback element, or this read does.
  const shell = wait.shell ?? read.shell === true;
  if (!read.container) {
    if (request.mode === 'route') {
      if (request.screen !== null) return { status: 'waiting' };
      // The page carries the shell's own markup, so it is this shell's page
      // and never a project without the shell, however long it stands without
      // the container: the wait holds it to its deadline (shellNoContainer
      // makes that deadline name the shell), and the shell's own --no-shell
      // word measures a page that has no container on purpose as it is.
      if (shell && !wait.noShell) return { status: 'waiting', shellNoContainer: true };
      const without = wait.withoutContainerMs ?? 0;
      if (without < (wait.acceptAfterMs ?? NO_SHELL_GRACE_MS)) return { status: 'waiting' };
      // Without the shell only the path says which page this is.
      if (request.path !== undefined && plainPath(read.pathname) !== plainPath(request.path)) {
        const [opened, asked] = [read.pathname, request.path].map(withoutAddressSecrets);
        return {
          status: 'failed',
          message:
            `the page opened "${opened}", not "${asked}": ` +
            'if that page is the one to measure, name it in --routes by its path under --url',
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
