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
 *   path this module does not foresee leaves the slot hidden, never bare.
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
 * - A stylesheet that fails, or one still pending after the bound, never opens
 *   the gate: the state is `failed`, and the shell shows its error card.
 *
 * The gate is not made `inert` while closed: what is hidden stays focusable,
 * so focus set during mount survives the reveal. What that costs, and what
 * the closed gate still keeps from the visitor, the package contract writes
 * down in plain words (`mfe-package-contract.md`).
 *
 * The watch writes to the gate element, marks the hosts it discovers with one
 * attribute and, while the gate is closed, appends its own sheet to each
 * shadow root it observes. It changes nothing else inside a shadow root and
 * intercepts nothing of the mount. A framework that hides the fragment's
 * `:host` until the same condition holds leaves this watch nothing to add:
 * the gate opens in the same reading.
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

/** The attribute the gate carries while it is open, and its one value. */
export const MFE_STYLES_ATTRIBUTE = 'data-mfe-styles';
export const MFE_STYLES_APPLIED = 'applied';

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

export interface MfeStylesWatchOptions {
  /** Told the state once at the start and each time it changes. */
  readonly onState?: (state: MfeStylesState) => void;
  /** The bound in milliseconds; `MFE_STYLES_BOUND_MS` unless a test sets it. */
  readonly boundMs?: number;
}

/** What the watch knows of one link, for the address it last saw on it. */
interface LinkRecord {
  href: string;
  /** The `load` or `error` the link fired for that address, if any. */
  outcome: 'load' | 'error' | undefined;
  /**
   * The address changed after the link was first seen. The link may still
   * hold the earlier address's sheet, so only its own `load` counts.
   */
  hrefChanged: boolean;
}

type LinkReading = 'applied' | 'pending' | 'failed';

/**
 * Whether a sheet and every sheet it imports, at any depth, are there. The
 * browser attaches a link's sheet before the files it `@import`s arrive, so
 * an attached sheet alone is not enough. A sheet whose rules cannot be read
 * (another origin) is taken as loaded: it is attached, and its imports cannot
 * be seen from here. The walk stops at the first rule that is neither an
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
 * `rel` and `disabled`, and a `rel` change counts even when the link stops
 * being a stylesheet). Text updates, class changes and unrelated element
 * insertions inside a host cannot, so their batch skips the reading.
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

  const onLinkEvent = (event: Event) => {
    const link = event.currentTarget as HTMLLinkElement;
    const record = records.get(link);
    if (record === undefined) return;
    // A `load` counts only while the link holds a sheet that is not another
    // address's. A `load` queued for an earlier address can arrive after the
    // address changed, when the browser has already dropped the old sheet
    // (no sheet) or still holds it (another address's): either way it says
    // nothing about the address the link has now, so it is ignored and the
    // link's own later `load`, or the bound, decides. An `error` is taken as
    // it comes: it never opens the gate.
    // The slot is still read again: the sheet itself may show the link
    // applied (a first load whose sheet is reported under another address,
    // after a redirect), and nothing else would read it before the bound.
    if (event.type === 'load') {
      const sheet = link.sheet;
      if (sheet === null || (sheet.href !== null && sheet.href !== link.href)) {
        check();
        return;
      }
    }
    if (record.href !== link.href) {
      record.href = link.href;
      record.hrefChanged = true;
    }
    record.outcome = event.type === 'error' ? 'error' : 'load';
    check();
  };

  const readLink = (link: HTMLLinkElement): LinkReading => {
    // The resolved address identifies what the link asks for; the attribute
    // says whether it asks at all.
    const href = link.href;
    let record = records.get(link);
    if (record === undefined) {
      record = { href, outcome: undefined, hrefChanged: false };
      records.set(link, record);
      link.addEventListener('load', onLinkEvent, { signal: listeners.signal });
      link.addEventListener('error', onLinkEvent, { signal: listeners.signal });
    } else if (record.href !== href) {
      record.href = href;
      record.outcome = undefined;
      record.hrefChanged = true;
    }
    // A link with no address, or a disabled one, requests nothing, so
    // nothing of it can arrive late.
    if (!link.getAttribute('href') || link.hasAttribute('disabled')) return 'applied';
    if (record.outcome === 'error') return 'failed';
    if (record.outcome === 'load') return 'applied';
    if (!record.hrefChanged && link.sheet && sheetComplete(link.sheet)) return 'applied';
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

  /**
   * Uses what the mutation records carry before the slot is read. A changed
   * `href` or `rel` on a link the watch knows starts a new request, even
   * when the address ends where it was (A to B to A, or `rel` removed and
   * set back between two readings), so the link's remembered outcome is
   * forgotten and only its own next `load` counts. A `disabled` change
   * starts nothing: the link requests nothing while it is disabled, so
   * `readLink` answers applied for it anyway, and an earlier `load` for the
   * same address still stands. A style element whose text changed starts
   * its imports again, so an earlier failure of it no longer stands.
   */
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const target = mutation.target;
      if (mutation.type === 'attributes' && target instanceof HTMLLinkElement) {
        if (mutation.attributeName !== 'href' && mutation.attributeName !== 'rel') continue;
        const record = records.get(target);
        if (record !== undefined) {
          record.outcome = undefined;
          record.hrefChanged = true;
        }
      } else if (mutation.type === 'characterData' || mutation.type === 'childList') {
        const style = target instanceof HTMLStyleElement ? target : target.parentElement;
        if (style instanceof HTMLStyleElement) failedStyles.delete(style);
      }
    }
    // adoptedStyleSheets and CSSOM edits emit no mutation records, so they are seen only at the next relevant check (as before the filter they were seen only incidentally).
    if (batchChangesReading(mutations, gate)) check();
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
    for (const host of hosts) {
      const root = host.shadowRoot;
      if (root === null) continue;
      if (!observedRoots.has(root)) {
        observedRoots.add(root);
        observer.observe(root, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['href', 'rel', 'disabled'],
          characterData: true,
        });
      }
      for (const link of Array.from(root.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet" i]'))) {
        const reading = readLink(link);
        if (reading === 'failed') failed = true;
        else if (reading === 'pending') pending = true;
      }
      // Style elements: the ones the framework clones from the host
      // document, and any the fragment inserts itself. The watch's own sheet
      // is not one of them: it is import-free by construction and must never
      // count towards the reading.
      for (const style of Array.from(root.querySelectorAll('style'))) {
        if (style.hasAttribute(MFE_GATE_SHEET_ATTRIBUTE)) continue;
        const reading = readStyle(style);
        if (reading === 'failed') failed = true;
        else if (reading === 'pending') pending = true;
      }
      // Sheets adopted by the shadow root, where the browser has them.
      if ('adoptedStyleSheets' in root) {
        for (const sheet of root.adoptedStyleSheets) {
          if (!sheetComplete(sheet)) pending = true;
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
    // may reach the screen a frame later.
    const open = state === 'applied';
    if (open !== (gate.getAttribute(MFE_STYLES_ATTRIBUTE) === MFE_STYLES_APPLIED)) {
      if (open) gate.setAttribute(MFE_STYLES_ATTRIBUTE, MFE_STYLES_APPLIED);
      else gate.removeAttribute(MFE_STYLES_ATTRIBUTE);
    }

    // The pointer suppression and the protection sheet follow the mark in the
    // same task. While the gate is closed, every host the reading discovered
    // is marked for the closed-gate CSS and every observed shadow root holds
    // the watch's own sheet. At the reveal both go; a re-close puts them
    // back; stopping takes them away. A host that has left the slot loses
    // both at this reading: it may live on elsewhere, and a sheet left in it
    // would keep it hidden there.
    for (const host of guardedHosts) {
      if (open || !hosts.includes(host)) releaseHost(host);
    }
    if (!open) {
      for (const host of hosts) {
        if (!host.hasAttribute(MFE_GATE_HOST_ATTRIBUTE)) host.setAttribute(MFE_GATE_HOST_ATTRIBUTE, '');
        if (host.shadowRoot !== null) insertOwnedSheet(host.shadowRoot);
        guardedHosts.add(host);
      }
    }

    if (state !== reported) {
      reported = state;
      options.onState?.(state);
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
