/**
 * Whether a state's page shows its screen, in the composed app the shell
 * renders. Everything here is pure: the page expression is evaluated over
 * CDP, the rest decides on what the page and the console gave back.
 *
 * The shell (template-shell src-app/app/mfe/MfeScreenContainer.tsx) holds the
 * screen in a `[data-mfe-screen-container]` element. The mounted screen's host
 * inside it carries `data-extension-id="<extension id>"`, and the screen is
 * shown when the host's shadow root (or the host itself without one) holds at
 * least one visible item that stands outside every `aria-busy="true"` element
 * of the screen. A visible item is a rendered text node, or a leaf element
 * with a box of its own, or an element that draws by itself whatever it holds
 * (svg, canvas, img and the rest), or an element with a box that paints a
 * computed `background-image` other than none (a background colour alone
 * paints nothing the walk can read), or an element whose `::before` or
 * `::after` computes to text and that is rendered, or what the open shadow
 * root of a boxless element holds; nothing inside style, link, script,
 * template or meta is ever an item, and an item that reads `visibility:
 * hidden` is not visible, while the element children and the shadow root of a
 * hidden element are walked, since visibility can be set back inside them.
 * Opacity is not read: a screen that fades in is there. An element with
 * children never counts by its own box, only what is inside it counts - an
 * element that paints a background image or draws pseudo text is the
 * exception, since the painting is its own content. The screen is loading
 * while it holds visible items and every one of them sits inside busy
 * elements (a placeholder, however wrapped), and empty when it holds none;
 * the host's nearest `[data-mfe-style-gate]` must report
 * `data-mfe-styles="applied"`; without such a gate the content alone decides.
 * When the mounted screen itself holds no visible item outside a busy
 * element, the page's dialogs are walked with the same rule: one visible
 * item outside a busy element in a `[role="dialog"]`, `[role="alertdialog"]`
 * or open `dialog` of the document - outside the screen container, the boot
 * fallback and the shell's own modal layer - shows the screen, and the
 * shell's modal layer (`data-modal-layer`, open while it carries
 * `role="dialog"`) is never the screen's content.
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
  // One rule decides whether the screen is shown: its root holds a visible
  // item that stands outside every aria-busy="true" element of the screen
  // (looked up to the screen's root, never beyond it). A visible item is a
  // text node whose trimmed text is not empty and that is rendered (a Range
  // around it has a client rectangle with width and height), or a leaf
  // element whose box has width and height above zero, or an element that
  // draws by itself whatever it holds, or an element with a box that paints
  // a computed background image other than none - the painting is its own
  // content, so a hero picture with an empty child is there, while a
  // background colour alone paints nothing the walk can read - or an element
  // whose ::before or ::after computes to text (a counter or an attr()
  // computes to its text; none, normal, the empty strings and white space
  // between the quotes hold none) and
  // that is rendered, whatever box it has. A leaf is an element with no
  // element children and no text of its own. An element with children never
  // counts by its own box, only what is inside it counts, so a padded wrapper
  // around nothing visible is not a shown screen, and an element that holds
  // an open shadow root but has no box of its own (display: contents, or a
  // host whose shadow content is out of flow) is read through that shadow
  // root and then through its light children, while one with a box counts by
  // the box. Nothing inside
  // ${NO_CONTENT_SELECTOR} is an item, and an item whose computed
  // visibility reads hidden is not visible; opacity is not read, so a screen
  // that fades in is there. A hidden element is no item and text directly
  // inside it is not visible, but its element children and its shadow root
  // are walked, since visibility can be set back inside them. One walk per
  // read, stopping at the first visible item outside a busy element.
  const isSelfDrawing = (el) => el.matches('${SELF_DRAWING_SELECTOR}') || (el.shadowRoot !== undefined && el.shadowRoot !== null);
  const hasBox = (el) => {
    const box = el.getBoundingClientRect();
    return box != null && Number(box.width) > 0 && Number(box.height) > 0;
  };
  // A background image paints the element whatever it holds, so an element
  // with one and a box of its own draws itself: a hero picture with an empty
  // child is a shown screen. A background colour paints nothing the walk can
  // read and counts for nothing here.
  const hasBackgroundImage = (el) => {
    const image = getComputedStyle(el).backgroundImage;
    return typeof image === 'string' && image !== '' && image !== 'none';
  };
  // Text a pseudo element draws ('::before', '::after'): its computed
  // content, when it holds text. The none, normal and empty computed values
  // hold no text, and white space between the quotes holds none either:
  // content: " " on ::after is a common way to clear floats, and an
  // empty wrapper with it shows nothing. A counter or an attr() computes to
  // its text, so it counts. The element must be rendered: a box the browser
  // gives an element it does not lay out is no drawing.
  const drawsPseudoText = (el) => {
    for (const edge of ['::before', '::after']) {
      let content;
      try {
        content = getComputedStyle(el, edge).content;
      } catch {
        content = undefined;
      }
      if (typeof content !== 'string') continue;
      if (content === '' || content === 'none' || content === 'normal') continue;
      if (content.replace(/^["']|["']$/g, '').trim() !== '') return true;
    }
    return false;
  };
  const ownText = (el) =>
    Array.from(el.childNodes).some((node) => node.nodeType === 3 && String(node.textContent ?? '').trim() !== '');
  const isLeaf = (el) => el.children.length === 0 && !ownText(el);
  const isHidden = (el) => getComputedStyle(el).visibility === 'hidden';
  const visibleItems = (root, rootBusy) => {
    const found = { any: false, free: false };
    // hidden is whether the element the walk sits under reads
    // visibility: hidden: its own text keeps its rectangle there, so it is
    // not visible whatever the Range says.
    const visit = (parent, busy, hidden) => {
      for (const node of Array.from(parent.childNodes)) {
        if (found.free) return;
        if (node.nodeType === 3) {
          if (hidden || String(node.textContent ?? '').trim() === '') continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const rect = range.getBoundingClientRect();
          if (rect != null && Number(rect.width) > 0 && Number(rect.height) > 0) {
            found.any = true;
            if (!busy) found.free = true;
          }
          continue;
        }
        if (node.nodeType !== 1 || node.matches('${NO_CONTENT_SELECTOR}')) continue;
        const insideBusy = busy || node.getAttribute('aria-busy') === 'true';
        // A hidden element is no item and its own text is not visible, but
        // its element children and its shadow root are walked: visibility
        // can be set back inside them.
        if (isHidden(node)) {
          if (node.shadowRoot) visit(node.shadowRoot, insideBusy, true);
          visit(node, insideBusy, true);
          continue;
        }
        // A leaf with a box, or an element that draws by itself, is an item
        // by its box; text a pseudo element draws is an item of its own,
        // with no box needed - the element must only be rendered.
        const draws =
          ((isSelfDrawing(node) || isLeaf(node)) && hasBox(node)) || drawsPseudoText(node);
        if (draws && node.getClientRects().length > 0) {
          found.any = true;
          if (!insideBusy) found.free = true;
          continue;
        }
        // A box that paints a background image is an item by its box, also
        // when it has children: the picture is the content.
        if (hasBackgroundImage(node) && hasBox(node)) {
          found.any = true;
          if (!insideBusy) found.free = true;
          continue;
        }
        // No box of its own, so it is no item: what it holds decides, its
        // shadow root first and then its light children. An element with a
        // shadow root and a box is an item above and is never walked.
        if (node.shadowRoot) visit(node.shadowRoot, insideBusy, false);
        visit(node, insideBusy, false);
      }
    };
    visit(root, rootBusy === true, false);
    return found;
  };
  // A screen that mounts and draws all of its content in a dialog attached
  // to document.body holds nothing in its own root, so when the mounted
  // screen itself has no visible item outside a busy element, the page's
  // dialogs are walked with the same visibleItems: [role="dialog"],
  // [role="alertdialog"] and an open dialog element, in the document,
  // outside the screen container and outside the boot fallback. A dialog
  // that is, or stands inside, an element with data-modal-layer is the
  // shell's own modal layer (template-shell src-app/app/mfe/
  // MfeScreenContainer.tsx writes the attribute on the layer) and is never
  // the screen's content, whatever the layer holds and whatever a style
  // gate inside it reports. A dialog that itself carries aria-busy="true",
  // or stands inside an element that does, is busy as a whole: the walk
  // over it then reads every item it holds as busy.
  const screenDialogs = () =>
    Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')).filter(
      (dialog) =>
        dialog.closest('[data-mfe-screen-container]') === null &&
        dialog.closest('[data-boot-fallback]') === null &&
        dialog.closest('[data-modal-layer]') === null,
    );
  const isBusyWhole = (dialog) =>
    dialog.getAttribute('aria-busy') === 'true' || dialog.closest('[aria-busy="true"]') !== null;
  // The dialogs belong to the page, not to one host of the loop below, so
  // one walk of them is shared by every host and by both legs of the rule.
  let dialogItems = null;
  const walkedDialogs = () => {
    if (dialogItems !== null) return dialogItems;
    const found = { any: false, free: false };
    for (const dialog of screenDialogs()) {
      const items = visibleItems(dialog, isBusyWhole(dialog));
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
      const items = visibleItems(host.shadowRoot ?? host);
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
 *   mounted: string | null, search: string, anyShadowRoot: boolean,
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
