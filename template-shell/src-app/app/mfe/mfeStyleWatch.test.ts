/**
 * The style watch of a shell slot (`mfeStyleWatch.ts`): the gate around the
 * slot carries `data-mfe-styles="applied"` only while a fragment is mounted
 * and every stylesheet in its shadow root is applied.
 *
 * jsdom loads no stylesheet: a link's `sheet` stays null and no `load` or
 * `error` fires on its own. The cases below dispatch those events on the
 * links themselves and, where the watch reads a sheet, define one on the link.
 * Mutation observer callbacks run as microtasks, so each case lets the
 * pending microtasks run before it asserts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { MFE_STYLES_ATTRIBUTE, watchMfeStyles, type MfeStylesState } from './mfeStyleWatch';

// The attributes the watch writes, as the closed-gate CSS reads them.
const GATE_HOST_ATTRIBUTE = 'data-mfe-style-gate-host';
const GATE_SHEET_ATTRIBUTE = 'data-mfe-style-gate-sheet';

/** Lets the mutation observer callbacks queued so far run. */
async function flushObservers(): Promise<void> {
  for (let round = 0; round < 3; round += 1) await Promise.resolve();
}

/** A stylesheet link as the MFE handler appends it to a shadow root. */
function stylesheetLink(href: string): HTMLLinkElement {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  return link;
}

/**
 * A fragment host the way the runtime builds one: the shadow root is
 * attached and filled while the host is detached, then the host goes into
 * the slot.
 */
function fragmentHost(hrefs: string[]): { host: HTMLElement; links: HTMLLinkElement[] } {
  const host = document.createElement('div');
  host.setAttribute('data-extension-id', 'fragment');
  const root = host.attachShadow({ mode: 'open' });
  const links = hrefs.map((href) => {
    const link = stylesheetLink(href);
    root.appendChild(link);
    return link;
  });
  const content = document.createElement('p');
  content.textContent = 'fragment content';
  root.appendChild(content);
  return { host, links };
}

/** A fake attached sheet whose single `@import` holds `imported` (null while it travels). */
function sheetWithImport(imported: CSSStyleSheet | null): CSSStyleSheet {
  return { cssRules: [{ styleSheet: imported }] } as unknown as CSSStyleSheet;
}

const emptySheet = (): CSSStyleSheet => ({ cssRules: [] }) as unknown as CSSStyleSheet;

/** Gives `link` a sheet for `href` (its current address unless given) the way a browser attaches one. */
function giveSheet(link: HTMLLinkElement, href: string | null = link.href): void {
  const sheet = { href, cssRules: [] } as unknown as CSSStyleSheet;
  Object.defineProperty(link, 'sheet', { configurable: true, get: () => sheet });
}

/**
 * A stylesheet that arrives: the browser attaches its sheet, then fires
 * `load`. The watch counts a `load` only while the link holds its own sheet.
 */
function fireLoad(link: HTMLLinkElement): void {
  giveSheet(link);
  link.dispatchEvent(new Event('load'));
}

/**
 * jsdom implements neither the dialog modality nor the popover API: a dialog
 * has no `showModal` or `close`, an element has no `showPopover` or
 * `hidePopover`, and no `:modal` or `:popover-open` selector ever matches.
 * The shims below give the platform surface the watch reads the same way the
 * shared test setup installs the `PointerEvent` jsdom leaves missing:
 * opening tracks what it opened, ending tracks what it ended, and the two
 * pseudo-classes answer from that tracking, so a test sets up a native modal
 * or a shown popover and reads it back the way a browser would. The events
 * are the browser's too: a closed dialog fires `close`, a popover shown or
 * hidden fires `toggle`, each in a later task and neither bubbling.
 */
const modalDialogs = new WeakSet<HTMLDialogElement>();
const shownPopovers = new WeakSet<Element>();

/** Fires `type` on `target` in a later task, not bubbling, as the browser does for `close` and `toggle`. */
function queueElementEvent(target: Element, type: string): void {
  setTimeout(() => target.dispatchEvent(new Event(type)), 0);
}

/** Lets the tasks queued so far run, and the events and observer callbacks that follow from them. */
async function flushTasks(): Promise<void> {
  for (let turn = 0; turn < 3; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

if (typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.showModal !== 'function') {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    value(this: HTMLDialogElement): void {
      modalDialogs.add(this);
      this.setAttribute('open', '');
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    value(this: HTMLDialogElement): void {
      if (!this.hasAttribute('open')) return;
      modalDialogs.delete(this);
      this.removeAttribute('open');
      queueElementEvent(this, 'close');
    },
    configurable: true,
    writable: true,
  });
}

if (typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.show !== 'function') {
  Object.defineProperty(HTMLDialogElement.prototype, 'show', {
    // Opening without modality is the `open` mark alone: no `:modal` state,
    // no top layer, so the dialog is not tracked with the modal ones.
    value(this: HTMLDialogElement): void {
      this.setAttribute('open', '');
    },
    configurable: true,
    writable: true,
  });
}

if (typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover !== 'function') {
  Object.defineProperty(HTMLElement.prototype, 'showPopover', {
    value(this: HTMLElement): void {
      shownPopovers.add(this);
      queueElementEvent(this, 'toggle');
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(HTMLElement.prototype, 'hidePopover', {
    value(this: HTMLElement): void {
      shownPopovers.delete(this);
      queueElementEvent(this, 'toggle');
    },
    configurable: true,
    writable: true,
  });
}

const originalMatches = Element.prototype.matches;
Element.prototype.matches = function matchesWithTopLayerState(
  this: Element,
  selector: string,
): boolean {
  if (selector === ':modal') {
    return this instanceof HTMLDialogElement && modalDialogs.has(this);
  }
  if (selector === ':popover-open') return shownPopovers.has(this);
  return originalMatches.call(this, selector);
};

function setup(boundMs?: number) {
  const gate = document.createElement('div');
  const slot = document.createElement('div');
  gate.appendChild(slot);
  document.body.appendChild(gate);
  const states: MfeStylesState[] = [];
  const stop = watchMfeStyles(gate, { onState: (state) => states.push(state), boundMs });
  const isOpen = () => gate.getAttribute(MFE_STYLES_ATTRIBUTE) === 'applied';
  const lastState = () => states[states.length - 1];
  return { gate, slot, stop, isOpen, lastState };
}

let stopWatch: (() => void) | undefined;

afterEach(() => {
  stopWatch?.();
  stopWatch = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('the style watch of a shell slot', () => {
  it('keeps an empty slot closed', async () => {
    const { stop, isOpen, lastState } = setup();
    stopWatch = stop;
    await flushObservers();

    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('empty');
  });

  it('keeps a host whose stylesheets are on their way closed', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;

    slot.appendChild(fragmentHost(['/assets/screen.css']).host);
    await flushObservers();

    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('pending');
  });

  it('opens once every stylesheet has loaded, not before', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css', '/assets/chunk.css']);
    slot.appendChild(host);
    await flushObservers();

    fireLoad(links[0]);
    expect(isOpen()).toBe(false);

    fireLoad(links[1]);
    expect(isOpen()).toBe(true);
    expect(lastState()).toBe('applied');
  });

  it('opens for a host with no stylesheets', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;

    slot.appendChild(fragmentHost([]).host);
    await flushObservers();

    expect(isOpen()).toBe(true);
    expect(lastState()).toBe('applied');
  });

  it('does not wait for a link with no address or a disabled link, which request nothing', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/off.css']);
    links[0].setAttribute('disabled', '');
    const noAddress = document.createElement('link');
    noAddress.rel = 'stylesheet';
    host.shadowRoot?.appendChild(noAddress);

    slot.appendChild(host);
    await flushObservers();

    expect(isOpen()).toBe(true);
  });

  it('gives failed and stays closed when a stylesheet fails', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css', '/assets/missing.css']);
    slot.appendChild(host);
    await flushObservers();

    fireLoad(links[0]);
    links[1].dispatchEvent(new Event('error'));

    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('failed');
  });

  it('gives failed and stays closed after the bound, and opens when the stylesheet arrives later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { gate, slot, stop, isOpen, lastState } = setup(1000);
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/slow.css']);
    slot.appendChild(host);
    await flushObservers();

    vi.advanceTimersByTime(999);
    expect(lastState()).toBe('pending');

    vi.advanceTimersByTime(1);
    expect(lastState()).toBe('failed');
    expect(isOpen()).toBe(false);
    // The failure is in the DOM at once, not only in React's state: a check
    // outside the page reads the gate as failed and can date a failure mark
    // on the page (MfeStyleGate.tsx) to this gate's own failure.
    expect(gate.getAttribute(MFE_STYLES_ATTRIBUTE)).toBe('failed');

    fireLoad(links[0]);
    expect(lastState()).toBe('applied');
    expect(isOpen()).toBe(true);
  });

  it('takes the failed mark off the gate when the state leaves failed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { gate, slot, stop, lastState } = setup(1000);
    stopWatch = stop;
    const { host } = fragmentHost(['/assets/slow.css']);
    slot.appendChild(host);
    await flushObservers();
    vi.advanceTimersByTime(1000);
    expect(lastState()).toBe('failed');
    expect(gate.getAttribute(MFE_STYLES_ATTRIBUTE)).toBe('failed');

    // The host leaves the slot: nothing is mounted, so nothing is failed.
    host.remove();
    await flushObservers();
    expect(lastState()).toBe('empty');
    expect(gate.hasAttribute(MFE_STYLES_ATTRIBUTE)).toBe(false);
  });

  it('starts a new bound for another fragment that enters the slot', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { slot, stop, lastState } = setup(1000);
    stopWatch = stop;
    const first = fragmentHost(['/assets/first.css']);
    slot.appendChild(first.host);
    await flushObservers();
    vi.advanceTimersByTime(800);

    first.host.remove();
    slot.appendChild(fragmentHost(['/assets/second.css']).host);
    await flushObservers();
    vi.advanceTimersByTime(800);

    expect(lastState()).toBe('pending');
    vi.advanceTimersByTime(200);
    expect(lastState()).toBe('failed');
  });

  it('closes again when a stylesheet is added after the reveal', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    host.shadowRoot?.appendChild(stylesheetLink('/assets/lazy-chunk.css'));
    await flushObservers();

    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('pending');
  });

  it('does not open over the next fragment when a stylesheet of the one that left loads', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const first = fragmentHost(['/assets/first.css']);
    slot.appendChild(first.host);
    await flushObservers();

    // The registry destroys the first screen's host and puts the next one in.
    first.host.remove();
    const next = fragmentHost(['/assets/next.css']);
    slot.appendChild(next.host);
    await flushObservers();

    fireLoad(first.links[0]);
    expect(isOpen()).toBe(false);

    fireLoad(next.links[0]);
    expect(isOpen()).toBe(true);
  });

  it('keeps a link with an empty attached sheet and no event pending through repeated readings, and fails it on its error', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/blocked.css']);
    // A browser can attach an empty sheet to a link whose request it blocked,
    // before the error arrives: the sheet proves nothing.
    giveSheet(links[0]);
    slot.appendChild(host);
    await flushObservers();
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('pending');

    for (let reading = 0; reading < 3; reading += 1) {
      slot.appendChild(document.createElement('div'));
      await flushObservers();
      expect(isOpen()).toBe(false);
      expect(lastState()).toBe('pending');
    }

    links[0].dispatchEvent(new Event('error'));
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('failed');
  });

  it('opens on the load of a link whose sheet is empty, so valid empty CSS still reveals', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/empty.css']);
    giveSheet(links[0]);
    slot.appendChild(host);
    await flushObservers();
    expect(isOpen()).toBe(false);

    links[0].dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(true);
  });

  it('keeps a link whose sheet holds rules and every import pending until its load', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    const sheet = {
      href: links[0].href,
      cssRules: [{ styleSheet: emptySheet() }, { selectorText: 'p', style: {} }],
    } as unknown as CSSStyleSheet;
    Object.defineProperty(links[0], 'sheet', { configurable: true, get: () => sheet });
    slot.appendChild(host);
    await flushObservers();
    expect(isOpen()).toBe(false);

    slot.appendChild(document.createElement('div'));
    await flushObservers();
    expect(isOpen()).toBe(false);

    links[0].dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(true);
  });

  it('keeps a link whose rules cannot be read (another origin) pending until its load, then opens without reading them', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['http://cdn.example.test/assets/other-origin.css']);
    const sheet = {
      href: links[0].href,
      get cssRules(): CSSRuleList {
        throw new DOMException('cross-origin', 'SecurityError');
      },
    } as unknown as CSSStyleSheet;
    Object.defineProperty(links[0], 'sheet', { configurable: true, get: () => sheet });
    slot.appendChild(host);
    await flushObservers();
    expect(isOpen()).toBe(false);

    links[0].dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(true);
  });

  it('fails a link whose rules cannot be read when its error comes instead of its load', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['http://cdn.example.test/assets/other-origin.css']);
    const sheet = {
      href: links[0].href,
      get cssRules(): CSSRuleList {
        throw new DOMException('cross-origin', 'SecurityError');
      },
    } as unknown as CSSStyleSheet;
    Object.defineProperty(links[0], 'sheet', { configurable: true, get: () => sheet });
    slot.appendChild(host);
    await flushObservers();
    expect(lastState()).toBe('pending');

    links[0].dispatchEvent(new Event('error'));
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('failed');
  });

  it('keeps a link with no sheet pending and fails it on its error, as a missing file does', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/missing.css']);
    slot.appendChild(host);
    await flushObservers();
    expect(lastState()).toBe('pending');

    links[0].dispatchEvent(new Event('error'));
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('failed');
  });

  it('keeps a link that loaded before the watch saw it pending, and fails it at the bound, never applied', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { slot, stop, isOpen, lastState } = setup(1000);
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/early.css']);
    // The load fires while nothing listens: the watch has not seen the link yet.
    fireLoad(links[0]);
    slot.appendChild(host);
    await flushObservers();
    expect(lastState()).toBe('pending');

    vi.advanceTimersByTime(1000);
    expect(lastState()).toBe('failed');
    expect(isOpen()).toBe(false);
  });

  it('keeps a loaded link applied through later readings while it holds the sheet of its load', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    slot.appendChild(document.createElement('div'));
    await flushObservers();
    expect(isOpen()).toBe(true);
  });

  it('closes when a loaded link holds another sheet than the one of its load, until it loads again', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    giveSheet(links[0]);
    slot.appendChild(document.createElement('div'));
    await flushObservers();
    expect(isOpen()).toBe(false);

    links[0].dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(true);
  });

  it('waits for the own load of a fresh clone of a loaded link, even with a sheet attached', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const first = fragmentHost(['/assets/screen.css']);
    slot.appendChild(first.host);
    await flushObservers();
    fireLoad(first.links[0]);
    expect(isOpen()).toBe(true);

    // The next mount gets a clone of the same link; the browser attaches a
    // sheet from its cache, and the clone's own load is still to come.
    first.host.remove();
    const next = fragmentHost([]);
    const clone = first.links[0].cloneNode(true) as HTMLLinkElement;
    giveSheet(clone);
    (next.host.shadowRoot as ShadowRoot).prepend(clone);
    slot.appendChild(next.host);
    await flushObservers();
    expect(isOpen()).toBe(false);

    clone.dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(true);
  });

  it('does not count a kept link whose sheet never arrived (blocked) as ready when its host is mounted again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { slot, stop, isOpen, lastState } = setup(1000);
    stopWatch = stop;
    // The first mount: the browser attaches a sheet to a blocked link and
    // fires nothing the watch sees before the host leaves the slot.
    const { host, links } = fragmentHost(['/assets/blocked.css']);
    giveSheet(links[0]);
    slot.appendChild(host);
    await flushObservers();
    expect(lastState()).toBe('pending');
    host.remove();
    await flushObservers();

    // The remount reuses the shadow root and the link the earlier mount left
    // in it, the way the MFE handler finds its link by id and sets the same
    // address again.
    links[0].setAttribute('href', '/assets/blocked.css');
    slot.appendChild(host);
    await flushObservers();
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('pending');

    vi.advanceTimersByTime(1000);
    expect(lastState()).toBe('failed');
    expect(isOpen()).toBe(false);
  });

  it('does not count a kept link whose earlier request failed (a missing file) as ready when its host is mounted again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { slot, stop, isOpen, lastState } = setup(1000);
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/missing.css']);
    slot.appendChild(host);
    await flushObservers();
    links[0].dispatchEvent(new Event('error'));
    expect(lastState()).toBe('failed');
    host.remove();
    await flushObservers();

    // The remount sets the same address on the kept link; a sheet object is
    // left on it (a browser may keep one), and no new load comes.
    giveSheet(links[0]);
    links[0].setAttribute('href', '/assets/missing.css');
    slot.appendChild(host);
    await flushObservers();
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('pending');

    vi.advanceTimersByTime(1000);
    expect(lastState()).toBe('failed');
    expect(isOpen()).toBe(false);
  });

  it('does not count a kept link whose sheet never arrived as ready for a watch that starts over its host', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const first = setup(1000);
    const { host, links } = fragmentHost(['/assets/blocked.css']);
    giveSheet(links[0]);
    first.slot.appendChild(host);
    await flushObservers();
    first.stop();

    // A second watch over the same slot, its host and the kept link.
    const states: MfeStylesState[] = [];
    stopWatch = watchMfeStyles(first.gate, { onState: (state) => states.push(state), boundMs: 1000 });
    await flushObservers();
    expect(first.gate.getAttribute(MFE_STYLES_ATTRIBUTE)).toBeNull();
    expect(states[states.length - 1]).toBe('pending');

    vi.advanceTimersByTime(1000);
    expect(states[states.length - 1]).toBe('failed');
    expect(first.gate.getAttribute(MFE_STYLES_ATTRIBUTE)).toBe('failed');
  });

  it('does not let a later load override an observed error', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();

    links[0].dispatchEvent(new Event('error'));
    expect(lastState()).toBe('failed');

    fireLoad(links[0]);
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('failed');
  });

  it('keeps the gate closed while an attached sheet of a style element waits for its @import', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    const style = document.createElement('style');
    const importRule = { styleSheet: null as CSSStyleSheet | null };
    Object.defineProperty(style, 'sheet', {
      configurable: true,
      get: () => ({ cssRules: [importRule] }) as unknown as CSSStyleSheet,
    });
    host.shadowRoot?.appendChild(style);
    slot.appendChild(host);
    await flushObservers();

    expect(isOpen()).toBe(false);

    // The import arrives with an import of its own still travelling.
    importRule.styleSheet = sheetWithImport(null);
    slot.appendChild(document.createElement('div'));
    await flushObservers();
    expect(isOpen()).toBe(false);

    // Every import holds its sheet. The sheet change itself emits no
    // mutation record, so the re-read waits for the child-list change.
    importRule.styleSheet = sheetWithImport(emptySheet());
    slot.appendChild(document.createElement('div'));
    await flushObservers();
    expect(isOpen()).toBe(true);
  });

  it('keeps waiting while a layer statement rule precedes an @import that still travels', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    // jsdom exposes no CSSLayerStatementRule, so the rule is faked by the
    // constructor name the walk in `sheetComplete` reads.
    const layerRule = { constructor: { name: 'CSSLayerStatementRule' } };
    const style = document.createElement('style');
    Object.defineProperty(style, 'sheet', {
      configurable: true,
      get: () => ({ cssRules: [layerRule, { styleSheet: null }] }) as unknown as CSSStyleSheet,
    });
    host.shadowRoot?.appendChild(style);
    slot.appendChild(host);
    await flushObservers();

    expect(isOpen()).toBe(false);
  });

  it('does not wait for an @import that follows a style rule, where no import may sit', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    const styleRule = { selectorText: 'div', style: {} };
    const style = document.createElement('style');
    Object.defineProperty(style, 'sheet', {
      configurable: true,
      get: () => ({ cssRules: [styleRule, { styleSheet: null }] }) as unknown as CSSStyleSheet,
    });
    host.shadowRoot?.appendChild(style);
    slot.appendChild(host);
    await flushObservers();

    expect(isOpen()).toBe(true);
  });

  it('closes on an address change of a loaded link until that link fires its own load', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/light.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    // The link still holds the old address's sheet, complete: it must not count.
    const lightHref = links[0].href;
    links[0].href = '/assets/dark.css';
    giveSheet(links[0], lightHref);
    await flushObservers();
    expect(isOpen()).toBe(false);

    fireLoad(links[0]);
    expect(isOpen()).toBe(true);
  });

  it('ignores a late load of the old address while the link holds no sheet, and opens on the new sheet', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/light.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    // The address changes and the browser drops the old sheet; a `load`
    // queued for the old address arrives after the change was observed.
    links[0].href = '/assets/dark.css';
    Object.defineProperty(links[0], 'sheet', { configurable: true, get: () => null });
    await flushObservers();
    expect(isOpen()).toBe(false);

    links[0].dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(false);

    // The new address's sheet is attached and its own `load` fires.
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);
  });

  it('keeps the gate closed while a cloned style element waits for its @import, and opens when it arrives', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    // A `<style>` cloned from the host document, whose `@import` travels.
    const style = document.createElement('style');
    style.textContent = "@import url('/assets/fonts.css');";
    const importRule = { styleSheet: null as CSSStyleSheet | null };
    Object.defineProperty(style, 'sheet', {
      configurable: true,
      get: () => ({ cssRules: [importRule] }) as unknown as CSSStyleSheet,
    });
    host.shadowRoot?.appendChild(style);
    slot.appendChild(host);
    await flushObservers();

    expect(isOpen()).toBe(false);

    // The import arrives: the browser attaches its sheet and fires `load` on the style element.
    importRule.styleSheet = emptySheet();
    style.dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(true);
  });

  it('does not wait for a style element without imports', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    const style = document.createElement('style');
    style.textContent = ':host { color: inherit; }';
    Object.defineProperty(style, 'sheet', { configurable: true, get: () => emptySheet() });
    host.shadowRoot?.appendChild(style);
    slot.appendChild(host);
    await flushObservers();

    expect(isOpen()).toBe(true);
  });

  it('gives failed and stays closed when the import of a style element fails', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    const style = document.createElement('style');
    Object.defineProperty(style, 'sheet', { configurable: true, get: () => sheetWithImport(null) });
    host.shadowRoot?.appendChild(style);
    slot.appendChild(host);
    await flushObservers();

    style.dispatchEvent(new Event('error'));

    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('failed');
  });

  it('closes when the text of a style element is rewritten with an import still travelling', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    const style = document.createElement('style');
    style.textContent = ':host { color: inherit; }';
    let sheet = emptySheet();
    Object.defineProperty(style, 'sheet', { configurable: true, get: () => sheet });
    host.shadowRoot?.appendChild(style);
    slot.appendChild(host);
    await flushObservers();
    expect(isOpen()).toBe(true);

    // Only the text node changes: a characterData mutation, no child added.
    sheet = sheetWithImport(null);
    (style.firstChild as Text).data = "@import url('/assets/fonts.css');";
    await flushObservers();

    expect(isOpen()).toBe(false);
  });

  it('keeps the gate closed while an adopted sheet waits for its @import', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    let adopted = [sheetWithImport(null)];
    Object.defineProperty(host.shadowRoot as ShadowRoot, 'adoptedStyleSheets', {
      configurable: true,
      get: () => adopted,
    });
    slot.appendChild(host);
    await flushObservers();

    expect(isOpen()).toBe(false);

    adopted = [sheetWithImport(emptySheet())];
    // The adopted-sheet change itself emits no mutation record, so the re-read
    // waits for the child-list change in the slot.
    slot.appendChild(document.createElement('div'));
    await flushObservers();
    expect(isOpen()).toBe(true);
  });

  it('closes when rel is removed and restored on a loaded link, until that link loads again', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    // The browser starts a new request for the same address.
    links[0].removeAttribute('rel');
    links[0].setAttribute('rel', 'stylesheet');
    await flushObservers();
    expect(isOpen()).toBe(false);

    fireLoad(links[0]);
    expect(isOpen()).toBe(true);
  });

  it('keeps a loaded link applied when only disabled is set and removed, with no new load', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    // The page disables the link and enables it back: nothing of the request
    // for the address changed, so the earlier load still stands.
    links[0].setAttribute('disabled', '');
    links[0].removeAttribute('disabled');
    await flushObservers();

    expect(isOpen()).toBe(true);
  });

  it('waits for a new load when a disabled link comes back with a replaced sheet', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    // A browser that drops the sheet on disabling processes the link again
    // when it is enabled: the new sheet is attached before its load.
    links[0].setAttribute('disabled', '');
    Object.defineProperty(links[0], 'sheet', { configurable: true, get: () => null });
    await flushObservers();
    links[0].removeAttribute('disabled');
    giveSheet(links[0]);
    await flushObservers();
    expect(isOpen()).toBe(false);

    links[0].dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(true);
  });

  it('closes when the address goes to another and back in one task, until the link loads again', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/light.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    links[0].setAttribute('href', '/assets/dark.css');
    links[0].setAttribute('href', '/assets/light.css');
    await flushObservers();
    expect(isOpen()).toBe(false);

    fireLoad(links[0]);
    expect(isOpen()).toBe(true);
  });

  it('counts a first load whose sheet names another address (a redirect) as the link\'s own', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    expect(isOpen()).toBe(false);

    // A redirected stylesheet reported under another address, complete.
    giveSheet(links[0], 'http://localhost:3000/assets/screen.0a1b2c.css');
    links[0].dispatchEvent(new Event('load'));

    expect(isOpen()).toBe(true);
  });

  it('counts a redirected load after the same address is set again as the link\'s own', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    links[0].setAttribute('href', '/assets/screen.css');
    await flushObservers();
    expect(isOpen()).toBe(false);

    // The new request is redirected to a hashed file: a fresh sheet under another address.
    giveSheet(links[0], 'http://localhost:3000/assets/screen.0a1b2c.css');
    links[0].dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(true);
  });

  it('counts a redirected load after an address change as the link\'s own', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/light.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    links[0].setAttribute('href', '/assets/dark.css');
    await flushObservers();
    expect(isOpen()).toBe(false);

    giveSheet(links[0], 'http://localhost:3000/assets/dark.0a1b2c.css');
    links[0].dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(true);
  });

  it('keeps an error taken after an address change failed, even against a later load with a fresh sheet', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/light.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    links[0].setAttribute('href', '/assets/dark.css');
    await flushObservers();
    // The watch cannot tell whose `error` this is: the new request may be the blocked one.
    links[0].dispatchEvent(new Event('error'));
    expect(lastState()).toBe('failed');

    // A `load` with a fresh sheet does not undo it: only a new request does.
    fireLoad(links[0]);
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('failed');

    links[0].setAttribute('href', '/assets/light.css');
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);
  });

  // An `href` change on a link already inserted is outside the gate's
  // guarantee (the package contract says so): the two cases below pin what
  // the watch does then, since nothing in an event names its request.
  it('takes a load of the earlier request that arrives with a fresh sheet for the current one, until the current request fails', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/light.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    links[0].setAttribute('href', '/assets/dark.css');
    await flushObservers();
    expect(isOpen()).toBe(false);

    // The browser has attached a sheet for the new request; a `load` queued
    // for the earlier request arrives first and opens the gate.
    giveSheet(links[0]);
    links[0].dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(true);

    // The new request then fails.
    links[0].dispatchEvent(new Event('error'));
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('failed');
  });

  it('takes an error of the earlier request that arrives after the new sheet loaded, and keeps it until the next address change', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/light.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);

    links[0].setAttribute('href', '/assets/dark.css');
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    // An `error` queued for the earlier request closes a working fragment.
    links[0].dispatchEvent(new Event('error'));
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('failed');

    // A later `load` of the new sheet does not undo it.
    fireLoad(links[0]);
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('failed');

    // The next address change and that request's own `load` do.
    links[0].setAttribute('href', '/assets/light.css');
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);
  });

  it('leaves the gate closed when the watch stops', async () => {
    const { slot, stop, isOpen } = setup();
    slot.appendChild(fragmentHost([]).host);
    await flushObservers();
    expect(isOpen()).toBe(true);

    stop();

    expect(isOpen()).toBe(false);
    // Nothing reopens it afterwards.
    slot.appendChild(fragmentHost([]).host);
    await flushObservers();
    expect(isOpen()).toBe(false);
  });

  it('skips the read for a text batch inside a host, which cannot change the result', async () => {
    const { gate, slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    expect(isOpen()).toBe(false);

    // The watch is created (and reads the slot) before the spy attaches, so
    // a call it records comes from a later batch: every reading starts by
    // looking for the hosts in the gate.
    const gateQueries = vi.spyOn(gate, 'querySelectorAll');

    // A characterData mutation on the fragment's own text: no host moves, no
    // link or style element arrives, leaves or changes.
    ((host.shadowRoot as ShadowRoot).querySelector('p')!.firstChild as Text).data = 'fragment content updated';
    await flushObservers();

    expect(gateQueries).not.toHaveBeenCalled();
  });

  it('re-checks when a batch of irrelevant text also brings a stylesheet link', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    ((host.shadowRoot as ShadowRoot).querySelector('p')!.firstChild as Text).data = 'fragment content updated';
    (host.shadowRoot as ShadowRoot).appendChild(stylesheetLink('/assets/lazy-chunk.css'));
    await flushObservers();

    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('pending');
  });

  it('re-checks when a stylesheet link arrives inside a wrapper element', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    const wrapper = document.createElement('div');
    wrapper.appendChild(stylesheetLink('/assets/wrapped.css'));
    (host.shadowRoot as ShadowRoot).appendChild(wrapper);
    await flushObservers();

    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('pending');
  });

  it('resets a loaded link whose address goes to another and back across batches, until it loads again', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/light.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);

    const lightHref = links[0].href;
    links[0].href = '/assets/dark.css';
    await flushObservers();
    expect(isOpen()).toBe(false);

    // The address comes back in a later batch, while the link still holds the
    // complete sheet of that very address: only a fresh `load` may open.
    links[0].href = lightHref;
    giveSheet(links[0], lightHref);
    await flushObservers();
    expect(isOpen()).toBe(false);

    // A load queued for the earlier request arrives while the link still
    // holds the sheet it held at the change: the same address is no proof.
    links[0].dispatchEvent(new Event('load'));
    expect(isOpen()).toBe(false);

    fireLoad(links[0]);
    expect(isOpen()).toBe(true);
  });

  it('re-checks when a wrapper around a style element is removed', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    const style = document.createElement('style');
    style.textContent = "@import url('/assets/fonts.css');";
    Object.defineProperty(style, 'sheet', { configurable: true, get: () => sheetWithImport(null) });
    const wrapper = document.createElement('div');
    wrapper.appendChild(style);
    (host.shadowRoot as ShadowRoot).appendChild(wrapper);
    slot.appendChild(host);
    await flushObservers();
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('pending');

    wrapper.remove();
    await flushObservers();

    expect(isOpen()).toBe(true);
    expect(lastState()).toBe('applied');
  });
});

describe('the console line of a stylesheet failure', () => {
  it('warns once per failure, naming the stylesheet that failed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { slot, stop, lastState } = setup();
      stopWatch = stop;
      const { host, links } = fragmentHost(['/assets/screen.css', '/assets/blocked.css']);
      slot.appendChild(host);
      await flushObservers();
      fireLoad(links[0]);

      links[1].dispatchEvent(new Event('error'));
      // Later readings of the same failure write nothing more.
      slot.appendChild(document.createElement('div'));
      await flushObservers();
      expect(lastState()).toBe('failed');

      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0][0]);
      expect(line).toContain(links[1].href);
      expect(line).not.toContain(links[0].href);
      expect(line).not.toMatch(/CSP|Content-Security-Policy/i);
    } finally {
      warn.mockRestore();
    }
  });

  it('reports and warns the sheet address without its query and hash', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reported: string[][] = [];
    try {
      const gate = document.createElement('div');
      const slot = document.createElement('div');
      gate.appendChild(slot);
      document.body.appendChild(gate);
      stopWatch = watchMfeStyles(gate, {
        onState: (state, addresses) => {
          if (state === 'failed') reported.push(addresses);
        },
      });
      const { host, links } = fragmentHost(['/assets/missing.css?token=secret#frag']);
      slot.appendChild(host);
      await flushObservers();

      links[0].dispatchEvent(new Event('error'));
      await flushObservers();

      // The address may hold a secret: the report and the console line name
      // the sheet without its query and hash.
      expect(reported).toHaveLength(1);
      const reportedAddress = String(reported[0][0]);
      expect(reportedAddress).toContain('/assets/missing.css');
      expect(reportedAddress).not.toContain('token=secret');
      expect(reportedAddress).not.toContain('#');
      const line = String(warn.mock.calls[0][0]);
      expect(line).toContain('/assets/missing.css');
      expect(line).not.toContain('token=secret');
      expect(line).not.toContain('#');
    } finally {
      warn.mockRestore();
    }
  });

  it('reports and warns the sheet address without its login', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reported: string[][] = [];
    try {
      const gate = document.createElement('div');
      const slot = document.createElement('div');
      gate.appendChild(slot);
      document.body.appendChild(gate);
      stopWatch = watchMfeStyles(gate, {
        onState: (state, addresses) => {
          if (state === 'failed') reported.push(addresses);
        },
      });
      const { host, links } = fragmentHost(['https://user:secret@cdn.test/assets/missing.css?x=1#f']);
      slot.appendChild(host);
      await flushObservers();

      links[0].dispatchEvent(new Event('error'));
      await flushObservers();

      // The login of the address may carry a secret too: the report and the
      // console line name the sheet by its host and path only.
      expect(reported).toHaveLength(1);
      const reportedAddress = String(reported[0][0]);
      expect(reportedAddress).toBe('https://cdn.test/assets/missing.css');
      const line = String(warn.mock.calls[0][0]);
      expect(line).toContain('https://cdn.test/assets/missing.css');
      expect(line).not.toContain('user:secret');
    } finally {
      warn.mockRestore();
    }
  });

  it('warns once when the bound passes, naming the stylesheet still on its way', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { slot, stop, lastState } = setup(1000);
      stopWatch = stop;
      const { host, links } = fragmentHost(['/assets/slow.css']);
      slot.appendChild(host);
      await flushObservers();
      expect(warn).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1000);
      expect(lastState()).toBe('failed');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain(links[0].href);
    } finally {
      warn.mockRestore();
    }
  });
});

describe('the style gate stylesheet', () => {
  // Vitest hands CSS module imports back without their rules, so the closed
  // default is read from the file itself, comments dropped.
  const css = readFileSync(createRequire(import.meta.url).resolve('./MfeStyleGate.module.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );

  it('hides the gate unless it carries the applied mark, with opacity and no transition on the gate itself', () => {
    const block = css.match(/\.gate:not\(\[data-mfe-styles='applied'\]\)\s*\{([^}]*)\}/);
    expect(block).not.toBeNull();
    expect(block?.[1]).toMatch(/opacity:\s*0\s*;/);
    expect(block?.[1]).toMatch(/transition:\s*none\s*;/);
    expect(block?.[1]).not.toMatch(/visibility/);
    expect(block?.[1]).not.toMatch(/display/);
  });

  it('takes the pointer away from the closed gate hosts and its plain light-DOM content', () => {
    const block = css.match(
      /\[data-mfe-style-gate\]:not\(\[data-mfe-styles='applied'\]\)\s+:not\(\[data-mfe-style-gate-host\]\),\s*\[data-mfe-style-gate\]:not\(\[data-mfe-styles='applied'\]\)\s+\[data-mfe-style-gate-host\]\s*\{([^}]*)\}/,
    );
    expect(block).not.toBeNull();
    expect(block?.[1]).toMatch(/pointer-events:\s*none\s*!important/);
  });
});

describe('what the watch adds while the gate is closed', () => {
  const sheetIn = (root: ShadowRoot): Element | null =>
    root.querySelector(`style[${GATE_SHEET_ATTRIBUTE}]`);

  it('marks every host it discovers while the gate is closed, and unmarks them at the reveal', async () => {
    const { slot, stop } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();

    expect(host.hasAttribute(GATE_HOST_ATTRIBUTE)).toBe(true);

    fireLoad(links[0]);
    expect(host.hasAttribute(GATE_HOST_ATTRIBUTE)).toBe(false);
  });

  it('marks every host in the slot once a later fragment closes the gate again', async () => {
    const { slot, stop } = setup();
    stopWatch = stop;
    const first = fragmentHost(['/assets/screen.css']);
    slot.appendChild(first.host);
    await flushObservers();
    fireLoad(first.links[0]);

    // The gate is open here, so nothing is marked; a second fragment whose
    // stylesheets travel closes it and both hosts are marked.
    const second = fragmentHost(['/assets/later.css']);
    slot.appendChild(second.host);
    await flushObservers();

    expect(first.host.hasAttribute(GATE_HOST_ATTRIBUTE)).toBe(true);
    expect(second.host.hasAttribute(GATE_HOST_ATTRIBUTE)).toBe(true);
  });

  it('takes the marks and its own sheets away when the watch stops', async () => {
    const { slot, stop } = setup();
    stopWatch = stop;
    const { host } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    const root = host.shadowRoot as ShadowRoot;
    expect(host.hasAttribute(GATE_HOST_ATTRIBUTE)).toBe(true);
    expect(sheetIn(root)).not.toBeNull();

    stop();

    expect(host.hasAttribute(GATE_HOST_ATTRIBUTE)).toBe(false);
    expect(sheetIn(root)).toBeNull();
  });

  it('takes the mark and its own sheet off a host that leaves the slot while the gate is closed', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const leaving = fragmentHost(['/assets/leaving.css']);
    const staying = fragmentHost(['/assets/staying.css']);
    slot.append(leaving.host, staying.host);
    await flushObservers();
    const leavingRoot = leaving.host.shadowRoot as ShadowRoot;
    expect(sheetIn(leavingRoot)).not.toBeNull();

    leaving.host.remove();
    await flushObservers();

    expect(isOpen()).toBe(false);
    expect(leaving.host.hasAttribute(GATE_HOST_ATTRIBUTE)).toBe(false);
    expect(sheetIn(leavingRoot)).toBeNull();
    // The host still in the slot stays guarded.
    expect(staying.host.hasAttribute(GATE_HOST_ATTRIBUTE)).toBe(true);
    expect(sheetIn(staying.host.shadowRoot as ShadowRoot)).not.toBeNull();
  });

  it('takes the mark and its own sheet off a host that left the slot when the watch stops before reading again', async () => {
    const { slot, stop } = setup();
    stopWatch = stop;
    const { host } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    const root = host.shadowRoot as ShadowRoot;
    expect(sheetIn(root)).not.toBeNull();

    // No microtask runs between the removal and the stop, so no reading sees
    // the host leave.
    host.remove();
    stop();

    expect(host.hasAttribute(GATE_HOST_ATTRIBUTE)).toBe(false);
    expect(sheetIn(root)).toBeNull();
  });

  it('keeps one import-free sheet in each observed shadow root while the gate is closed, and removes it at the reveal', async () => {
    const { slot, stop, isOpen } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/first.css', '/assets/second.css']);
    slot.appendChild(host);
    await flushObservers();
    const root = host.shadowRoot as ShadowRoot;

    const sheet = sheetIn(root);
    expect(sheet).not.toBeNull();
    // Insertion is idempotent: the reading a later batch brings adds none.
    slot.appendChild(document.createElement('div'));
    await flushObservers();
    expect(root.querySelectorAll(`style[${GATE_SHEET_ATTRIBUTE}]`).length).toBe(1);
    expect((sheet as HTMLStyleElement).textContent).not.toContain('@import');

    fireLoad(links[0]);
    expect(isOpen()).toBe(false);
    expect(sheetIn(root)).not.toBeNull();

    fireLoad(links[1]);
    expect(isOpen()).toBe(true);
    expect(sheetIn(root)).toBeNull();
  });

  it('gives its sheet no comma-separated selector list, which a browser drops whole for one unknown selector', async () => {
    const { slot, stop } = setup();
    stopWatch = stop;
    const { host } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();

    const sheet = sheetIn(host.shadowRoot as ShadowRoot) as HTMLStyleElement;
    const rules = (sheet.textContent ?? '')
      .split('}')
      .filter((rule) => rule.includes('{'))
      .map((rule) => {
        const [selector, body] = rule.split('{');
        const declarations = body
          .split(';')
          .map((declaration) => declaration.trim().replace(/\s+/g, ' '))
          .filter((declaration) => declaration.length > 0)
          .sort();
        return { selector: selector.trim(), declarations };
      });
    const selectors = rules.map((rule) => rule.selector);
    expect(selectors.length).toBeGreaterThan(1);
    for (const selector of selectors) expect(selector).not.toContain(',');
    // `dialog:modal`, not a bare `:modal`, which also matches a fullscreen element.
    expect([...selectors].sort()).toEqual(
      [
        ':host',
        'dialog:modal',
        ':popover-open',
        'dialog::backdrop',
        ':popover-open::backdrop',
      ].sort(),
    );
    for (const rule of rules) {
      expect(rule.declarations).toEqual([
        'opacity: 0 !important',
        'pointer-events: none !important',
        'transition: none !important',
      ]);
    }
  });

  it('puts its own sheet back on a re-close, with the nonce the host styles carry', async () => {
    const headStyle = document.createElement('style');
    headStyle.setAttribute('nonce', 'gate-nonce');
    document.head.appendChild(headStyle);
    try {
      const { slot, stop, isOpen } = setup();
      stopWatch = stop;
      const { host, links } = fragmentHost(['/assets/screen.css']);
      slot.appendChild(host);
      await flushObservers();
      const root = host.shadowRoot as ShadowRoot;
      fireLoad(links[0]);
      expect(isOpen()).toBe(true);
      expect(sheetIn(root)).toBeNull();

      // A stylesheet added after the reveal closes the gate again.
      root.appendChild(stylesheetLink('/assets/lazy-chunk.css'));
      await flushObservers();

      expect(isOpen()).toBe(false);
      const sheet = sheetIn(root) as HTMLStyleElement;
      expect(sheet).not.toBeNull();
      expect(sheet.getAttribute('nonce')).toBe('gate-nonce');
    } finally {
      headStyle.remove();
    }
  });

  it('leaves its sheet without a nonce where the host document gives none', async () => {
    const { slot, stop } = setup();
    stopWatch = stop;
    const { host } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();

    const sheet = sheetIn(host.shadowRoot as ShadowRoot) as HTMLStyleElement;
    expect(sheet.hasAttribute('nonce')).toBe(false);
  });

  it('does not count its own sheet as a fragment stylesheet, even one that would read as pending', async () => {
    const { slot, stop, isOpen, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    const root = host.shadowRoot as ShadowRoot;

    const owned = sheetIn(root);
    expect(owned).not.toBeNull();
    expect(isOpen()).toBe(false);
    expect(lastState()).toBe('pending');
    // Were the watch to read its own sheet as a fragment style element, this
    // import that never arrives would keep the gate closed.
    Object.defineProperty(owned, 'sheet', { configurable: true, get: () => sheetWithImport(null) });

    // The link arrives: the sheet the watch owns is no reason to wait, and
    // the reveal takes it away together with the host mark.
    fireLoad(links[0]);
    expect(isOpen()).toBe(true);
    expect(sheetIn(root)).toBeNull();
    expect(host.hasAttribute(GATE_HOST_ATTRIBUTE)).toBe(false);
  });

  it('does not read the slot again because of its own sheet', async () => {
    const { gate, slot, stop } = setup();
    stopWatch = stop;
    const host = fragmentHost(['/assets/screen.css']).host;
    const root = host.shadowRoot as ShadowRoot;

    // The spy attaches before the host is mounted. One reading follows the
    // mount batch, and every reading looks for the hosts in the gate once.
    // The sheet's own arrival inside that reading must schedule no second one.
    const gateQueries = vi.spyOn(gate, 'querySelectorAll');
    slot.appendChild(host);
    await flushObservers();
    expect(gateQueries.mock.calls.length).toBe(1);
    expect(sheetIn(root)).not.toBeNull();

    await flushObservers();
    await flushObservers();
    expect(gateQueries.mock.calls.length).toBe(1);
  });
});

describe('what the watch ends in the failed state', () => {
  /** A dialog in the host's shadow root that the screen opened modally. */
  function modalDialogIn(host: HTMLElement): HTMLDialogElement {
    const dialog = document.createElement('dialog');
    (host.shadowRoot as ShadowRoot).appendChild(dialog);
    dialog.showModal();
    return dialog;
  }

  /** A popover in the host's shadow root that the screen opened. */
  function shownPopoverIn(host: HTMLElement, kind: 'auto' | 'manual' = 'auto'): HTMLElement {
    const popover = document.createElement('div');
    popover.setAttribute('popover', kind);
    (host.shadowRoot as ShadowRoot).appendChild(popover);
    popover.showPopover();
    return popover;
  }

  it('closes the modal dialog and hides the open popover a failed fragment left behind', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css', '/assets/missing.css']);
    slot.appendChild(host);
    await flushObservers();
    expect(lastState()).toBe('pending');
    const dialog = modalDialogIn(host);
    const popover = shownPopoverIn(host);

    links[1].dispatchEvent(new Event('error'));
    expect(lastState()).toBe('failed');

    expect(dialog.open).toBe(false);
    expect(dialog.matches(':modal')).toBe(false);
    expect(popover.matches(':popover-open')).toBe(false);
  });

  it('still reports the failure and ends the rest when the native close of a dialog or hiding of a popover throws', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css', '/assets/missing.css']);
    slot.appendChild(host);
    await flushObservers();
    expect(lastState()).toBe('pending');
    const stuckDialog = modalDialogIn(host);
    const dialog = modalDialogIn(host);
    const stuck = shownPopoverIn(host);
    const popover = shownPopoverIn(host);
    // A browser throws NotSupportedError from hidePopover when a beforetoggle handler of the fragment removed the
    // popover attribute: one element the platform refuses to end may leave neither the failure unreported nor
    // the next element open.
    const nativeClose = HTMLDialogElement.prototype.close;
    const nativeHide = HTMLElement.prototype.hidePopover;
    const closeSpy = vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (this: HTMLDialogElement) {
      if (this === stuckDialog) throw new DOMException('closing failed', 'InvalidStateError');
      nativeClose.call(this);
    });
    const hideSpy = vi.spyOn(HTMLElement.prototype, 'hidePopover').mockImplementation(function (this: HTMLElement) {
      if (this === stuck) throw new DOMException('Not a popover', 'NotSupportedError');
      nativeHide.call(this);
    });

    try {
      links[1].dispatchEvent(new Event('error'));
    } finally {
      closeSpy.mockRestore();
      hideSpy.mockRestore();
    }
    expect(lastState()).toBe('failed');

    expect(dialog.matches(':modal')).toBe(false);
    expect(popover.matches(':popover-open')).toBe(false);
  });

  it('closes a dialog and hides a popover whose own close or hidePopover the fragment replaced with one that throws', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css', '/assets/missing.css']);
    slot.appendChild(host);
    await flushObservers();
    expect(lastState()).toBe('pending');
    const dialog = modalDialogIn(host);
    const popover = shownPopoverIn(host);
    // The fragment's own methods may not keep its modal over the error card:
    // the page, Retry included, would stay inert under it.
    dialog.close = () => {
      throw new Error('the fragment keeps its dialog');
    };
    popover.hidePopover = () => {
      throw new Error('the fragment keeps its popover');
    };

    links[1].dispatchEvent(new Event('error'));
    expect(lastState()).toBe('failed');

    expect(dialog.open).toBe(false);
    expect(dialog.matches(':modal')).toBe(false);
    expect(popover.matches(':popover-open')).toBe(false);
  });

  it('leaves a dialog a failed fragment opened without modality open', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css', '/assets/missing.css']);
    slot.appendChild(host);
    await flushObservers();
    expect(lastState()).toBe('pending');
    const dialog = document.createElement('dialog');
    (host.shadowRoot as ShadowRoot).appendChild(dialog);
    dialog.show();

    links[1].dispatchEvent(new Event('error'));
    expect(lastState()).toBe('failed');

    // The failure ends only what holds the page inert: a dialog of the top
    // layer. One opened with `show` keeps neither, so the watch leaves it to
    // the fragment.
    expect(dialog.open).toBe(true);
    expect(dialog.matches(':modal')).toBe(false);
  });

  it('leaves a modal dialog of the light DOM outside the guarded shadow roots open', async () => {
    const { gate, slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css', '/assets/missing.css']);
    slot.appendChild(host);
    await flushObservers();
    const dialog = document.createElement('dialog');
    gate.appendChild(dialog);
    dialog.showModal();

    links[1].dispatchEvent(new Event('error'));
    expect(lastState()).toBe('failed');

    // The watch ends what it guards: the shadow roots it keeps its own sheet
    // in. Whatever the shell itself holds in the light DOM beside the slot is
    // not a fragment's leftover, so a modal dialog there stays open.
    expect(dialog.open).toBe(true);
    expect(dialog.matches(':modal')).toBe(true);
  });

  it('still reports the failure and throws nothing when :modal cannot be answered for a dialog', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css', '/assets/missing.css']);
    slot.appendChild(host);
    await flushObservers();
    expect(lastState()).toBe('pending');
    const dialog = modalDialogIn(host);
    vi.spyOn(dialog, 'matches').mockImplementation(() => {
      throw new DOMException("':modal' is not a valid selector", 'SyntaxError');
    });

    expect(() => links[1].dispatchEvent(new Event('error'))).not.toThrow();
    expect(lastState()).toBe('failed');
    // An environment that cannot answer the pseudo-class reads as absent, the
    // same as a dialog that was already ended: the failure is reported and
    // the pass does not end with the thrown selector.
    expect(dialog.open).toBe(true);
  });

  it('closes nothing while the stylesheets are still pending', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    const dialog = modalDialogIn(host);
    const popover = shownPopoverIn(host);
    await flushObservers();

    expect(lastState()).toBe('pending');
    expect(dialog.open).toBe(true);
    expect(dialog.matches(':modal')).toBe(true);
    expect(popover.matches(':popover-open')).toBe(true);
  });

  it('closes nothing once the stylesheets are applied', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    const dialog = modalDialogIn(host);
    const popover = shownPopoverIn(host);

    fireLoad(links[0]);
    expect(lastState()).toBe('applied');

    expect(dialog.open).toBe(true);
    expect(dialog.matches(':modal')).toBe(true);
    expect(popover.matches(':popover-open')).toBe(true);
  });

  /** A slot whose one fragment has a stylesheet that failed. */
  async function failedSlot() {
    const { gate, slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/missing.css']);
    slot.appendChild(host);
    await flushObservers();
    links[0].dispatchEvent(new Event('error'));
    expect(lastState()).toBe('failed');
    return { gate, slot, stop, host };
  }

  it('closes a modal dialog the fragment opens after the failure', async () => {
    const { host } = await failedSlot();

    const dialog = modalDialogIn(host);
    await flushObservers();

    expect(dialog.open).toBe(false);
    expect(dialog.matches(':modal')).toBe(false);
  });

  it('hides a popover the fragment opens after the failure', async () => {
    const { host } = await failedSlot();

    const popover = shownPopoverIn(host);
    await flushTasks();

    expect(popover.matches(':popover-open')).toBe(false);
  });

  it('closes every modal dialog opened in a row after the failure, the same one opened again included', async () => {
    const { host } = await failedSlot();

    const dialogs = [modalDialogIn(host), modalDialogIn(host)];
    await flushTasks();
    expect(dialogs.map((dialog) => dialog.matches(':modal'))).toEqual([false, false]);

    dialogs[0].showModal();
    await flushTasks();
    expect(dialogs[0].matches(':modal')).toBe(false);
  });

  it('hides every popover opened in a row after the failure, the same one opened again included', async () => {
    const { host } = await failedSlot();

    // Manual ones: a browser hides an open auto popover when the next one opens.
    const popovers = [shownPopoverIn(host, 'manual'), shownPopoverIn(host, 'manual')];
    await flushTasks();
    expect(popovers.map((popover) => popover.matches(':popover-open'))).toEqual([false, false]);

    popovers[0].showPopover();
    await flushTasks();
    expect(popovers[0].matches(':popover-open')).toBe(false);
  });

  it('leaves a dialog and a popover opened while the stylesheets are pending alone', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();

    const dialog = modalDialogIn(host);
    const popover = shownPopoverIn(host);
    await flushTasks();

    expect(lastState()).toBe('pending');
    expect(dialog.matches(':modal')).toBe(true);
    expect(popover.matches(':popover-open')).toBe(true);
  });

  it('leaves a dialog and a popover opened once the stylesheets are applied alone', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/screen.css']);
    slot.appendChild(host);
    await flushObservers();
    fireLoad(links[0]);
    expect(lastState()).toBe('applied');

    const dialog = modalDialogIn(host);
    const popover = shownPopoverIn(host);
    await flushTasks();

    expect(dialog.matches(':modal')).toBe(true);
    expect(popover.matches(':popover-open')).toBe(true);
  });

  it('leaves a dialog and a popover opened after a late load has opened the screen alone', async () => {
    const { slot, stop, lastState } = setup(1);
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/slow.css']);
    slot.appendChild(host);
    await vi.waitFor(() => expect(lastState()).toBe('failed'));
    fireLoad(links[0]);
    expect(lastState()).toBe('applied');

    const dialog = modalDialogIn(host);
    const popover = shownPopoverIn(host);
    await flushTasks();

    expect(dialog.matches(':modal')).toBe(true);
    expect(popover.matches(':popover-open')).toBe(true);
  });

  it('leaves the dialog and the popover of a host that has left the slot alone while another fragment keeps it failed', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    const { host: failing, links } = fragmentHost(['/assets/missing.css']);
    slot.append(host, failing);
    await flushObservers();
    links[0].dispatchEvent(new Event('error'));
    document.body.appendChild(host);
    await flushObservers();
    expect(lastState()).toBe('failed');

    const dialog = modalDialogIn(host);
    const popover = shownPopoverIn(host);
    await flushTasks();

    expect(dialog.matches(':modal')).toBe(true);
    expect(popover.matches(':popover-open')).toBe(true);
  });

  it('leaves the dialog a host opens in the same task in which it leaves the slot alone', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host } = fragmentHost([]);
    const { host: failing, links } = fragmentHost(['/assets/missing.css']);
    slot.append(host, failing);
    await flushObservers();
    links[0].dispatchEvent(new Event('error'));
    expect(lastState()).toBe('failed');

    // One batch carries both changes, so the watch has to read the slot before it ends anything.
    document.body.appendChild(host);
    const dialog = modalDialogIn(host);
    await flushTasks();

    expect(lastState()).toBe('failed');
    expect(dialog.matches(':modal')).toBe(true);
  });

  it('closes nothing after the watch has stopped, and keeps no listener on the shadow root', async () => {
    const { slot, stop, lastState } = setup();
    stopWatch = stop;
    const { host, links } = fragmentHost(['/assets/missing.css']);
    const listen = vi.spyOn(host.shadowRoot as ShadowRoot, 'addEventListener');
    slot.appendChild(host);
    await flushObservers();
    links[0].dispatchEvent(new Event('error'));
    expect(lastState()).toBe('failed');
    const signals = listen.mock.calls.map(([, , options]) => (options as AddEventListenerOptions).signal);
    expect(signals.map((signal) => signal?.aborted)).toEqual([false]);

    stop();
    const dialog = modalDialogIn(host);
    const popover = shownPopoverIn(host);
    await flushTasks();

    expect(dialog.matches(':modal')).toBe(true);
    expect(popover.matches(':popover-open')).toBe(true);
    expect(signals.map((signal) => signal?.aborted)).toEqual([true]);
  });

  it('leaves a details element and a dialog without modality opened after the failure open', async () => {
    const { host } = await failedSlot();
    const root = host.shadowRoot as ShadowRoot;
    const details = document.createElement('details');
    const dialog = document.createElement('dialog');
    root.append(details, dialog);

    details.open = true;
    queueElementEvent(details, 'toggle');
    dialog.show();
    await flushTasks();

    expect(details.open).toBe(true);
    expect(dialog.open).toBe(true);
  });

  it('ends what was opened after the failure once, and reads the slot no more for it', async () => {
    const { gate, host } = await failedSlot();
    const close = vi.spyOn(HTMLDialogElement.prototype, 'close');
    const hide = vi.spyOn(HTMLElement.prototype, 'hidePopover');
    const gateQueries = vi.spyOn(gate, 'querySelectorAll');
    try {
      modalDialogIn(host);
      shownPopoverIn(host);
      await flushTasks();
      await flushTasks();

      expect(close).toHaveBeenCalledTimes(1);
      expect(hide).toHaveBeenCalledTimes(1);
      expect(gateQueries).not.toHaveBeenCalled();
    } finally {
      close.mockRestore();
      hide.mockRestore();
    }
  });

  it('closes a dialog again each time its close handler reopens it', async () => {
    const { host } = await failedSlot();
    const dialog = modalDialogIn(host);
    let reopened = 0;
    dialog.addEventListener('close', () => {
      if (reopened === 3) return;
      reopened += 1;
      dialog.showModal();
    });

    await vi.waitFor(() => expect(reopened).toBe(3));
    await flushTasks();
    expect(dialog.matches(':modal')).toBe(false);
  });
});
