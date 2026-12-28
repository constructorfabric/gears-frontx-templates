/**
 * The style watch of a slot the shell mounts fragments into (the screen slot,
 * the modal slot): it decides when the gate element around the slot may show
 * what the slot holds.
 *
 * Why it exists: the MFE handler appends a fragment's
 * `<link rel="stylesheet">` elements to the fragment's shadow root and mounts
 * the fragment in the same synchronous call, and nobody waits for the links.
 * Without a gate the fragment is painted bare for as long as its stylesheets
 * travel.
 *
 * How the gate stays closed by construction, not by timing:
 *
 * - The gate is hidden by CSS unless it carries `data-mfe-styles="applied"`
 *   (`MfeStyleGate.module.css`). Only `check()` below writes that mark, so a
 *   path this module does not foresee leaves the slot hidden, never bare; in
 *   the failed state the mark reads `failed`, so a check outside the page can
 *   date a failure mark on the page to this gate's own failure.
 * - The mark is written only after a positive reading of the slot as it is at
 *   that moment: at least one fragment host (an element inside the gate with
 *   an open shadow root) is there, and in every host's shadow root every
 *   stylesheet link is applied and every style element and adopted sheet
 *   holds all its imports. Nothing is remembered per mount, so an event from
 *   a fragment that has left the slot cannot open the gate over the next one.
 * - The reading runs in a mutation observer callback for every change of the
 *   slot and of each host's shadow root that can change the reading (a text
 *   update inside a host, for one, skips it). That callback is a microtask,
 *   which the browser runs before it paints the change, so a link that appears
 *   after the reveal closes the gate before the frame that would show it.
 * - While the gate is closed, the reading also takes the pointer away from
 *   what it holds: every host it discovered is marked for the closed-gate CSS
 *   (`MFE_GATE_HOST_ATTRIBUTE`), and every observed shadow root holds one
 *   import-free sheet of the watch's own, which hides a native modal, a
 *   popover and their backdrops that the fragment opens before the reveal.
 *   The mark, the host marks and that sheet are written to the DOM by the
 *   reading itself, in the same task. React state only follows (the loader
 *   and the error card): a React render may land a frame later, the mark may
 *   not.
 * - A stylesheet that fails, or one still pending after the bound, gives the
 *   state `failed`, and the shell shows its error card. In that state, before
 *   it is reported, the watch also closes every open modal dialog and hides
 *   every open popover in the shadow roots it guards: the closed-gate sheet
 *   hides a native modal and takes its pointer away, but opacity and
 *   pointer-events do not end a dialog's modality over the rest of the page,
 *   so an open one would leave the error card inert. While the state stays
 *   `failed`, a modal dialog or a popover the still mounted fragment opens
 *   later is ended the same way, a dialog on the change of its `open`
 *   attribute and a popover on its `toggle` event. One inside a shadow root
 *   nested in the fragment, in the document body (a portal) or in the host's
 *   own light DOM is out of reach in both cases, and such a dialog keeps the
 *   error card inert. A popover whose `toggle` event the fragment itself
 *   stops on its shadow root before the watch hears it stays open too; it is
 *   not modal, so it does not block the page. This stays in the shell's gate
 *   layer: the watch already writes its own sheet into the shadow roots it
 *   guards. A later stylesheet load that opens the screen (the bound case
 *   above) then shows the screen without that dialog or popover. An `error`
 *   is never undone without a new request (an `href` or `rel` change): after
 *   such a change the watch cannot tell whose `error` it saw, so a later
 *   `load` replacing it could open the gate over a blocked one.
 * - A fragment that changes `href` or `rel` of a stylesheet link it already
 *   inserted is outside this guarantee; it inserts a new link instead. No
 *   event names its request: a `load` of the earlier request that arrives
 *   while the link holds a fresh sheet is taken for the current request's
 *   and opens the gate until that request fails, and an `error` of the
 *   earlier request that arrives after the new sheet loaded closes the gate
 *   on a working fragment; a later `load` does not open it again, only the
 *   next address change and that request's own `load` do.
 *
 * The gate is not made `inert` while closed: what is hidden stays focusable,
 * so focus set during mount survives the reveal. What that costs, and what
 * the closed gate still keeps from the visitor, the package contract writes
 * down in plain words (`mfe-package-contract.md`).
 *
 * The watch writes to the gate element, marks the hosts it discovers with one
 * attribute and, while the gate is closed, appends its own sheet to each
 * shadow root it observes; in the failed state it also closes every modal
 * dialog and hides every popover that is open in those shadow roots or opens
 * there later. It changes nothing else inside a shadow root and intercepts
 * nothing of the mount. A framework that hides the fragment's `:host` until
 * the same condition holds leaves this watch nothing to add: the gate opens
 * in the same reading.
 */

/** What the slot holds, as far as its stylesheets go. */
export type MfeStylesState =
  /** No fragment host is in the slot. */
  | 'empty'
  /** A fragment is mounted and at least one of its stylesheets is on its way. */
  | 'pending'
  /** Every stylesheet of every mounted fragment is applied: the slot is shown. */
  | 'applied'
  /** A stylesheet failed, or is still on its way after the bound. */
  | 'failed';

/**
 * The attribute the gate carries, with one of two values: `applied` while the
 * slot is shown, `failed` while its stylesheets failed (MFE_STYLES_FAILED
 * below).
 */
export const MFE_STYLES_ATTRIBUTE = 'data-mfe-styles';
export const MFE_STYLES_APPLIED = 'applied';

/**
 * The value the gate carries while the slot's stylesheets have failed. The
 * closed gate is hidden by the absence of `applied` either way, but the value
 * dates a failure mark on the page (MfeStyleGate.tsx) to a gate whose
 * stylesheets really failed: the watch writes this attribute in the DOM at
 * once, and React takes the mark out a render later, so between two screens
 * an old mark can stand next to the new host.
 */
export const MFE_STYLES_FAILED = 'failed';

/**
 * The attribute the watch puts on every fragment host it discovers while the
 * gate is closed: the closed-gate CSS (`MfeStyleGate.module.css`) reads it to
 * take the host's pointer away, and the reveal takes the attribute back off.
 */
const MFE_GATE_HOST_ATTRIBUTE = 'data-mfe-style-gate-host';

/**
 * The attribute that marks the sheet the watch keeps in every shadow root it
 * observes while the gate is closed, so the readiness check never counts it
 * as a fragment stylesheet and its own arrival never wakes the reading.
 */
const MFE_GATE_SHEET_ATTRIBUTE = 'data-mfe-style-gate-sheet';

/**
 * The rules of the sheet the watch keeps in every observed shadow root while
 * the whole gate is closed. An outer `opacity` cannot paint over the top
 * layer, so a native modal, a popover or a backdrop the fragment opens while
 * the gate is closed would show unhidden: these rules hide them where they
 * live and take their pointer away. The sheet is import-free by construction,
 * and the closed-gate CSS in the light DOM takes the pointer off the hosts;
 * this sheet covers what sits inside the shadow roots.
 *
 * Five separate rules, not one comma-separated list: a browser that does not
 * know one selector of a comma list (no popover support) drops the whole rule
 * with the others in it, so every selector here carries its declarations
 * alone. `dialog:modal`, not a bare `:modal`, because a bare `:modal` also
 * matches a fullscreen element. Every rule takes the pointer away as well,
 * the backdrops included: a backdrop is hit-tested for the element it draws
 * for, so a hidden modal or popover behind it must not take a click.
 */
const CLOSED_GATE_SHEET_CSS = [
  ':host { opacity: 0 !important; pointer-events: none !important; transition: none !important; }',
  'dialog:modal { opacity: 0 !important; pointer-events: none !important; transition: none !important; }',
  ':popover-open { opacity: 0 !important; pointer-events: none !important; transition: none !important; }',
  'dialog::backdrop { opacity: 0 !important; pointer-events: none !important; transition: none !important; }',
  ':popover-open::backdrop { opacity: 0 !important; pointer-events: none !important; transition: none !important; }',
].join('\n');

/** How long a fragment's stylesheets may stay on their way before the slot shows the error card. */
export const MFE_STYLES_BOUND_MS = 10_000;

/**
 * The address of a sheet for the console: without its query and hash, which a
 * sheet server may hold a token in, and without its login, which may hold a
 * secret too. The login ends at the last `@` before the path, where an address
 * parser ends it, so a password with a raw `@` leaves nothing behind.
 */
function sheetAddress(address: string): string {
  const cut = address.search(/[?#]/);
  const kept = cut === -1 ? address : address.slice(0, cut);
  return kept.replace(/^(\w+:\/\/)[^/]*@/, '$1');
}

/**
 * One sheet that did not arrive, as a failed reading records it: a link's,
 * with its address cut of the query and hash, or an import of a style element
 * or of an adopted sheet, which has no address and is named by kind.
 */
type MissingSheet = { address: string } | { label: string };

/** The line's name of one sheet that did not arrive, with its outcome. */
function describeMissingSheet(sheet: MissingSheet, outcome: string): string {
  return 'address' in sheet ? `${sheet.address} ${outcome}` : `${sheet.label} ${outcome}`;
}

/** The addresses of the sheets that did not arrive: an import has none. */
function sheetAddresses(sheets: readonly MissingSheet[]): string[] {
  return sheets.flatMap((sheet) => ('address' in sheet ? [sheet.address] : []));
}

/**
 * Whether `element` carries the pseudo-class state named: a pseudo-class the
 * environment does not know (`:modal`, `:popover-open`) can name nothing
 * there, so a `matches` that cannot answer it reads as absent instead of
 * ending the pass with a thrown selector.
 */
function carriesPseudoState(element: Element, pseudoClass: string): boolean {
  try {
    return element.matches(pseudoClass);
  } catch {
    return false;
  }
}

/**
 * Ends what a fragment can leave over the closed gate inside `root`, one of
 * the shadow roots the watch already keeps its own sheet in: every open
 * modal dialog (`dialog:modal`) is closed and every open popover
 * (`:popover-open`) is hidden. The sheet hides them and takes their pointer
 * away, but a modal dialog sits in the top layer and its modality holds over
 * the rest of the page whatever the CSS says, so what it blocks stays inert.
 * The state is read through `matches`, one element at a time, so an
 * environment that implements neither feature answers "not shown" per
 * element and ends nothing, the same as an element that was already ended.
 * The native methods are called, never the element's own: a fragment that
 * replaces `close` or `hidePopover` on its element with one that throws or
 * does nothing would keep its modal over the error card. Each element is
 * ended on its own, and a throw of the native method ends only that element's
 * turn: `hidePopover` throws NotSupportedError when a `beforetoggle` handler
 * of the fragment removed the popover attribute. The rest are still ended,
 * and the failure that called this is still reported, so the error card and
 * its Retry show.
 */
function closeTopLayerContent(root: ShadowRoot): void {
  for (const dialog of Array.from(root.querySelectorAll('dialog'))) {
    if (!carriesPseudoState(dialog, ':modal')) continue;
    try {
      HTMLDialogElement.prototype.close.call(dialog);
    } catch {
      // Left to the fragment; the next element is ended all the same.
    }
  }
  for (const popover of Array.from(root.querySelectorAll<HTMLElement>('[popover]'))) {
    if (!carriesPseudoState(popover, ':popover-open')) continue;
    try {
      HTMLElement.prototype.hidePopover.call(popover);
    } catch {
      // Left to the fragment; the next element is ended all the same.
    }
  }
}

export interface MfeStylesWatchOptions {
  /**
   * Told the state once at the start and each time it changes. A `failed`
   * state is told once, when it is first reached: the second argument then
   * holds the addresses of the sheets the watch knew not to have arrived at
   * that moment - the ones that failed, and the ones still on their way if
   * the bound passed first - as the watch read them from the links, each
   * already without the query and hash that may carry a secret; a style
   * element's failed `@import` has no address and names nothing here. A
   * sheet that fails after that is not reported again on its own: the
   * failure reaches the listener once, with the sheets known then.
   */
  readonly onState?: (state: MfeStylesState, failedSheetAddresses: string[]) => void;
  /** The bound in milliseconds; `MFE_STYLES_BOUND_MS` unless a test sets it. */
  readonly boundMs?: number;
}

/**
 * What the watch observed of one link, for its current request. A link is
 * applied only on that evidence: its own `load`, seen by this watch, while it
 * still holds the sheet it held at that `load`. A sheet alone proves nothing:
 * a browser can attach one to a link whose request it blocked, before the
 * `error` arrives, and an empty sheet reads the same as a blocked one.
 */
interface LinkRecord {
  href: string;
  /** The `load` or `error` the link fired for its current request, if any. */
  outcome: 'load' | 'error' | undefined;
  /** The sheet the link held at its observed `load`: the evidence lasts while the link holds it. */
  loadedSheet: CSSStyleSheet | null;
  /**
   * The request changed (`href` or `rel`) after the link was first seen. A
   * `load` queued for the earlier request can still arrive, so a `load` counts
   * only with a sheet attached that is not `staleSheet`.
   */
  invalidated: boolean;
  /** The sheet the link held when its request changed. */
  staleSheet: CSSStyleSheet | null;
}

type LinkReading = 'applied' | 'pending' | 'failed';

/**
 * Whether a sheet and every sheet it imports, at any depth, are there: the
 * reading of a style element and of an adopted sheet, never of a link (a
 * link counts only on its observed `load`, see `LinkRecord`). A sheet whose
 * rules cannot be read (another origin) is taken as complete: its imports
 * cannot be seen from here. The walk stops at the first rule that is neither an
 * import nor a `@layer` statement rule, since CSS allows `@import` only
 * before every other rule but a `@layer` statement one (`@charset` is not
 * exposed in the CSSOM).
 */
function sheetComplete(sheet: CSSStyleSheet): boolean {
  let rules: CSSRuleList;
  try {
    rules = sheet.cssRules;
  } catch {
    return true;
  }
  for (let index = 0; index < rules.length; index += 1) {
    const rule = rules[index];
    // `styleSheet` is a property of `@import` rules only. The layer check
    // reads the constructor name because `instanceof CSSLayerStatementRule`
    // cannot hold where the class is not exposed (jsdom) or the rule is a
    // fake, and it holds in browsers, whose DOM classes are not renamed.
    if (!('styleSheet' in rule)) {
      if (rule.constructor.name !== 'CSSLayerStatementRule') break;
      continue;
    }
    const imported = (rule as CSSImportRule).styleSheet;
    if (!imported || !sheetComplete(imported)) return false;
  }
  return true;
}

/** The fragment hosts in the slot: the elements under the gate with an open shadow root. */
function hostsIn(gate: HTMLElement): Element[] {
  return Array.from(gate.querySelectorAll('*')).filter((element) => element.shadowRoot !== null);
}

function sameHosts(a: readonly Element[], b: readonly Element[]): boolean {
  return a.length === b.length && a.every((host, index) => host === b[index]);
}

/** Whether a node is a stylesheet link or a style element, or holds one inside. */
function carriesSheetNode(node: Node): boolean {
  // The watch's own sheet does not count: its insertion and its removal must
  // not wake the reading.
  if (node instanceof Element && node.hasAttribute(MFE_GATE_SHEET_ATTRIBUTE)) return false;
  if (node instanceof HTMLLinkElement || node instanceof HTMLStyleElement) return true;
  return node instanceof Element && node.querySelector('link, style') !== null;
}

/**
 * The nonce the host document gives its own inline styles, if it gives one:
 * the same nonce the lifecycle's cloned styles carry, so the sheet the watch
 * inserts survives the page's CSP where those do.
 */
function hostNonce(): string | null {
  for (const node of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
    // The nonce is a property of the style and link elements the page owns;
    // the query above already narrows the element kind.
    const nonce = (node as HTMLStyleElement).nonce;
    if (nonce) return nonce;
  }
  return null;
}

/**
 * Whether a mutation batch can change what `check()` reads. Only these can:
 * a child-list change anywhere in the gate's light-DOM subtree (a fragment
 * host may come or go), a link or style element arriving in or leaving an
 * observed shadow root, alone or inside a wrapper, a child-list or
 * character-data change inside a style element, and any attribute change on
 * a link (the observer's `attributeFilter` already narrows these to `href`,
 * `rel`, `disabled` and `open`, and a `rel` change counts even when the link
 * stops being a stylesheet). Text updates, class changes, unrelated element
 * insertions inside a host and the `open` change of a dialog cannot, so their
 * batch skips the reading; in the failed state the observer callback ends an
 * opened modal dialog without one.
 */
function batchChangesReading(mutations: readonly MutationRecord[], gate: HTMLElement): boolean {
  for (const mutation of mutations) {
    const target = mutation.target;
    if (mutation.type === 'attributes') {
      if (target instanceof HTMLLinkElement) return true;
    } else if (mutation.type === 'childList') {
      if (gate.contains(target) || target instanceof HTMLStyleElement) return true;
      if (Array.from(mutation.addedNodes).some(carriesSheetNode)) return true;
      if (Array.from(mutation.removedNodes).some(carriesSheetNode)) return true;
    } else if (target.parentElement instanceof HTMLStyleElement) {
      return true;
    }
  }
  return false;
}

/**
 * Watches `gate`, an element of the shell around a slot, and keeps its mark
 * in step with the stylesheets of the fragments mounted inside: the mark
 * opens the gate, and while the gate is closed the watch takes the pointer
 * away from what the gate holds and keeps its own sheet in every shadow root
 * it observes. Returns the function that stops the watch; it leaves the gate
 * closed and takes the host marks and the sheets away.
 */
export function watchMfeStyles(gate: HTMLElement, options: MfeStylesWatchOptions = {}): () => void {
  const boundMs = options.boundMs ?? MFE_STYLES_BOUND_MS;
  const records = new WeakMap<HTMLLinkElement, LinkRecord>();
  // The style elements the watch listens to, and those whose import failed.
  const seenStyles = new WeakSet<HTMLStyleElement>();
  const failedStyles = new WeakSet<HTMLStyleElement>();
  const observedRoots = new WeakSet<ShadowRoot>();
  // Every listener the watch adds goes when it stops.
  const listeners = new AbortController();
  let stopped = false;
  let reported: MfeStylesState | undefined;
  // The bound of the fragments now in the slot: another fragment entering
  // the slot starts its own.
  let boundHosts: Element[] = [];
  let boundTimer: ReturnType<typeof setTimeout> | undefined;
  let boundPassed = false;
  // The hosts the watch has marked and given its own sheet while the gate is
  // closed, kept until each is released (a reveal, the host leaving the slot,
  // or stopping), and the nonce for the sheets, read once from the host
  // document.
  const guardedHosts = new Set<Element>();
  let cachedNonce: string | null | undefined;

  /**
   * Puts the watch's own sheet into `root`, once: an already inserted sheet
   * stays, so a check that runs again inserts nothing and the sheet's own
   * arrival schedules no reading of its own.
   */
  const insertOwnedSheet = (root: ShadowRoot): void => {
    if (root.querySelector(`style[${MFE_GATE_SHEET_ATTRIBUTE}]`) !== null) return;
    const sheet = document.createElement('style');
    sheet.setAttribute(MFE_GATE_SHEET_ATTRIBUTE, '');
    if (cachedNonce === undefined) cachedNonce = hostNonce();
    if (cachedNonce !== null) sheet.setAttribute('nonce', cachedNonce);
    sheet.textContent = CLOSED_GATE_SHEET_CSS;
    root.appendChild(sheet);
  };

  const removeOwnedSheet = (root: ShadowRoot): void => {
    root.querySelector(`style[${MFE_GATE_SHEET_ATTRIBUTE}]`)?.remove();
  };

  /** Takes the mark and the watch's own sheet off a host it guarded. */
  const releaseHost = (host: Element): void => {
    host.removeAttribute(MFE_GATE_HOST_ATTRIBUTE);
    if (host.shadowRoot !== null) removeOwnedSheet(host.shadowRoot);
    guardedHosts.delete(host);
  };

  const clearBound = () => {
    if (boundTimer !== undefined) clearTimeout(boundTimer);
    boundTimer = undefined;
    boundPassed = false;
  };

  /** Forgets what was observed of a link's earlier request: only its own next `load` counts. */
  const invalidate = (link: HTMLLinkElement, record: LinkRecord): void => {
    record.href = link.href;
    record.outcome = undefined;
    record.loadedSheet = null;
    record.invalidated = true;
    record.staleSheet = link.sheet;
  };

  const onLinkEvent = (event: Event) => {
    const link = event.currentTarget as HTMLLinkElement;
    const record = records.get(link);
    if (record === undefined) return;
    // An `error` is taken as it comes: it never opens the gate, and no later
    // `load` overrides it until the next request change.
    if (event.type === 'error') {
      record.outcome = 'error';
      record.loadedSheet = null;
      check();
      return;
    }
    // A `load` counts only with a sheet attached. Before any request change
    // it is the link's own, whatever address its sheet reports (a redirect).
    // After one, a `load` or an `error` queued for the earlier request can
    // still arrive. A `load` while the link holds no sheet or the earlier
    // request's sheet says nothing about the request it has now; a `load`
    // with a fresh sheet is the current request's, whatever address that
    // sheet reports (a redirect again). An `error` taken since the change
    // still stands, even if it was the earlier request's: the gate fails
    // closed rather than let a late `load` open it over a blocked request.
    const sheet = link.sheet;
    const ownLoad =
      sheet !== null &&
      record.outcome !== 'error' &&
      (!record.invalidated || sheet !== record.staleSheet);
    if (ownLoad) {
      record.outcome = 'load';
      record.loadedSheet = sheet;
    }
    check();
  };

  /**
   * A required link (an address, enabled, a stylesheet) is applied only on
   * its observed `load` with the sheet it held then still attached, failed on
   * its observed `error`, and pending otherwise, whatever sheet it holds: a
   * link whose `load` this watch never saw stays pending until the bound
   * turns it into a failure.
   */
  const readLink = (link: HTMLLinkElement): LinkReading => {
    // The resolved address identifies what the link asks for; the attribute
    // says whether it asks at all.
    const href = link.href;
    let record = records.get(link);
    if (record === undefined) {
      record = { href, outcome: undefined, loadedSheet: null, invalidated: false, staleSheet: null };
      records.set(link, record);
      link.addEventListener('load', onLinkEvent, { signal: listeners.signal });
      link.addEventListener('error', onLinkEvent, { signal: listeners.signal });
    } else if (record.href !== href) {
      invalidate(link, record);
    }
    // A link with no address, or a disabled one, requests nothing, so it
    // does not block: `applied` here means nothing to wait for.
    if (!link.getAttribute('href') || link.hasAttribute('disabled')) return 'applied';
    if (record.outcome === 'error') return 'failed';
    if (record.outcome === 'load' && link.sheet !== null && link.sheet === record.loadedSheet) return 'applied';
    return 'pending';
  };

  /**
   * A style element fires `load` when its imports have arrived and `error`
   * when one failed. The `error` is remembered until the element's text
   * changes; a `load` only reads the slot again, the sheet answers for it.
   */
  const onStyleEvent = (event: Event) => {
    if (event.type === 'error') failedStyles.add(event.currentTarget as HTMLStyleElement);
    check();
  };

  /**
   * A style element blocks while it holds a sheet whose imports are not all
   * there. One with no sheet yet, or with no imports, requests nothing.
   */
  const readStyle = (style: HTMLStyleElement): LinkReading => {
    if (!seenStyles.has(style)) {
      seenStyles.add(style);
      style.addEventListener('load', onStyleEvent, { signal: listeners.signal });
      style.addEventListener('error', onStyleEvent, { signal: listeners.signal });
    }
    if (failedStyles.has(style)) return 'failed';
    const sheet = style.sheet;
    return sheet !== null && !sheetComplete(sheet) ? 'pending' : 'applied';
  };

  /** Ends the open modal dialogs and popovers in every guarded host's shadow root. */
  const endTopLayerContent = (): void => {
    for (const host of guardedHosts) {
      if (host.shadowRoot !== null) closeTopLayerContent(host.shadowRoot);
    }
  };

  /**
   * A dialog's `open` attribute changed, or a popover (or a `details`, which
   * is left alone) toggled; a dialog fires `toggle` too in current browsers,
   * and it finds nothing left open. Only the failed state ends anything: what
   * a pending or shown fragment opens stays open. The change the ending
   * itself makes comes back here and finds nothing open, so it goes no
   * further. A fragment that opens its dialog again from the dialog's `close`
   * event does so in a later task, so the page keeps its turn in between; one
   * that does it from a mutation observer of its own on `open` leaves no task
   * in between and holds the page.
   */
  const onTopLayerChange = (): void => {
    if (reported === 'failed') endTopLayerContent();
  };

  /**
   * Uses what the mutation records carry before the slot is read. A changed
   * `href` or `rel` on a link the watch knows starts a new request, even
   * when the address ends where it was (A to B to A, or `rel` removed and
   * set back between two readings), so the link's remembered outcome is
   * forgotten and only its own next `load` counts. A `disabled` change
   * resets nothing: the link requests nothing while it is disabled, so
   * `readLink` does not wait for it, and an earlier `load` still stands once
   * it is enabled again, as long as the link holds the sheet of that `load`
   * (a browser that drops the sheet on disabling makes the link wait for its
   * next `load`). A style element whose text changed starts
   * its imports again, so an earlier failure of it no longer stands.
   */
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const target = mutation.target;
      if (mutation.type === 'attributes' && target instanceof HTMLLinkElement) {
        if (mutation.attributeName !== 'href' && mutation.attributeName !== 'rel') continue;
        const record = records.get(target);
        if (record !== undefined) invalidate(target, record);
      } else if (mutation.type === 'characterData' || mutation.type === 'childList') {
        const style = target instanceof HTMLStyleElement ? target : target.parentElement;
        if (style instanceof HTMLStyleElement) failedStyles.delete(style);
      }
    }
    // adoptedStyleSheets and CSSOM edits emit no mutation records, so they are seen only at the next relevant check (as before the filter they were seen only incidentally).
    if (batchChangesReading(mutations, gate)) check();
    // After the reading, so a batch that also changed the state or the hosts is judged by what they are now.
    if (mutations.some(({ attributeName, target }) => attributeName === 'open' && target instanceof HTMLDialogElement)) {
      onTopLayerChange();
    }
  });

  /**
   * Reads the slot as it is now and writes the result. Called for every
   * mutation batch that can change the reading, every link event and the
   * bound; never from a remembered answer.
   */
  function check(): void {
    if (stopped) return;
    const hosts = hostsIn(gate);
    if (!sameHosts(hosts, boundHosts)) {
      boundHosts = hosts;
      clearBound();
    }

    let pending = false;
    let failed = false;
    // What did not arrive, for the console line a failure writes and for the
    // failure report: one list per reading, a link entered with its address,
    // an import named for having none. The report takes the addresses only.
    const failedSheets: MissingSheet[] = [];
    const pendingSheets: MissingSheet[] = [];
    for (const host of hosts) {
      const root = host.shadowRoot;
      if (root === null) continue;
      if (!observedRoots.has(root)) {
        observedRoots.add(root);
        observer.observe(root, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['href', 'rel', 'disabled', 'open'],
          characterData: true,
        });
        // `toggle` does not bubble, so only a capture listener hears it here.
        root.addEventListener('toggle', onTopLayerChange, { capture: true, signal: listeners.signal });
      }
      for (const link of Array.from(root.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet" i]'))) {
        const reading = readLink(link);
        if (reading === 'failed') {
          failed = true;
          failedSheets.push({ address: sheetAddress(link.href) });
        } else if (reading === 'pending') {
          pending = true;
          pendingSheets.push({ address: sheetAddress(link.href) });
        }
      }
      // Style elements: the ones the framework clones from the host
      // document, and any the fragment inserts itself. The watch's own sheet
      // is not one of them: it is import-free by construction and must never
      // count towards the reading.
      for (const style of Array.from(root.querySelectorAll('style'))) {
        if (style.hasAttribute(MFE_GATE_SHEET_ATTRIBUTE)) continue;
        const reading = readStyle(style);
        if (reading === 'failed') {
          failed = true;
          failedSheets.push({ label: 'an @import of a style element' });
        } else if (reading === 'pending') {
          pending = true;
          pendingSheets.push({ label: 'an @import of a style element' });
        }
      }
      // Sheets adopted by the shadow root, where the browser has them.
      if ('adoptedStyleSheets' in root) {
        for (const sheet of root.adoptedStyleSheets) {
          if (!sheetComplete(sheet)) {
            pending = true;
            pendingSheets.push({ label: 'an @import of an adopted sheet' });
          }
        }
      }
    }

    if (pending && !boundPassed && boundTimer === undefined) {
      boundTimer = setTimeout(() => {
        boundTimer = undefined;
        boundPassed = true;
        check();
      }, boundMs);
    } else if (!pending) {
      clearBound();
    }

    let state: MfeStylesState;
    if (hosts.length === 0) state = 'empty';
    else if (failed || (pending && boundPassed)) state = 'failed';
    else if (pending) state = 'pending';
    else state = 'applied';

    // The DOM first, in this same task: what React does with the state below
    // may reach the screen a frame later. The failed state is written as its
    // own value for the same reason: a check outside the page must be able to
    // date a failure mark on the page (MfeStyleGate.tsx) to a gate whose
    // stylesheets really failed, not to a mark React has not taken out yet.
    if (state === 'applied') {
      if (gate.getAttribute(MFE_STYLES_ATTRIBUTE) !== MFE_STYLES_APPLIED) {
        gate.setAttribute(MFE_STYLES_ATTRIBUTE, MFE_STYLES_APPLIED);
      }
    } else if (state === 'failed') {
      if (gate.getAttribute(MFE_STYLES_ATTRIBUTE) !== MFE_STYLES_FAILED) {
        gate.setAttribute(MFE_STYLES_ATTRIBUTE, MFE_STYLES_FAILED);
      }
    } else if (gate.hasAttribute(MFE_STYLES_ATTRIBUTE)) {
      gate.removeAttribute(MFE_STYLES_ATTRIBUTE);
    }

    // The pointer suppression and the protection sheet follow the mark in the
    // same task. While the gate is closed, every host the reading discovered
    // is marked for the closed-gate CSS and every observed shadow root holds
    // the watch's own sheet. At the reveal both go; a re-close puts them
    // back; stopping takes them away. A host that has left the slot loses
    // both at this reading: it may live on elsewhere, and a sheet left in it
    // would keep it hidden there.
    for (const host of guardedHosts) {
      if (state === 'applied' || !hosts.includes(host)) releaseHost(host);
    }
    if (state !== 'applied') {
      for (const host of hosts) {
        if (!host.hasAttribute(MFE_GATE_HOST_ATTRIBUTE)) host.setAttribute(MFE_GATE_HOST_ATTRIBUTE, '');
        if (host.shadowRoot !== null) insertOwnedSheet(host.shadowRoot);
        guardedHosts.add(host);
      }
    }

    // In the failed state, before it is reported: the shell shows its error
    // card over the slot, and a modal dialog or a popover the fragment opened
    // before the failure would keep that card inert, since the top layer
    // holds the page inert while it is open. The watch already writes its own
    // sheet into these shadow roots, so ending what the fragment left in the
    // top layer stays in the shell's gate layer; the shell reaches no deeper
    // into a fragment than it already does. Every host a failed reading
    // discovered is guarded above, so the shadow roots here are the guarded
    // ones. A later stylesheet load that opens the screen (the bound case in
    // the header) then shows it without that dialog or popover. Closing and
    // hiding wake no reading of their own. What the fragment opens after this
    // reading, while the state stays failed, `onTopLayerChange` ends.
    if (state === 'failed') endTopLayerContent();

    if (state !== reported) {
      reported = state;
      if (state === 'failed') {
        // One line per failure, naming what did not arrive: the card says
        // only that the styles could not be loaded. The cause (a network
        // error, a 404, a blocking policy) is the browser's to report, and a
        // link address is named without its query and hash.
        const missing = [
          ...failedSheets.map((sheet) => describeMissingSheet(sheet, '(failed)')),
          ...(boundPassed
            ? pendingSheets.map((sheet) => describeMissingSheet(sheet, `(not loaded after ${boundMs} ms)`))
            : []),
        ];
        console.warn(`[mfeStyleWatch] a fragment stays hidden: its stylesheets did not load: ${missing.join(', ')}`);
      }
      options.onState?.(
        state,
        state === 'failed'
          ? sheetAddresses([...failedSheets, ...(boundPassed ? pendingSheets : [])])
          : [],
      );
    }
  }

  observer.observe(gate, { childList: true, subtree: true });
  check();

  return () => {
    stopped = true;
    observer.disconnect();
    listeners.abort();
    clearBound();
    gate.removeAttribute(MFE_STYLES_ATTRIBUTE);
    for (const host of guardedHosts) releaseHost(host);
  };
}
