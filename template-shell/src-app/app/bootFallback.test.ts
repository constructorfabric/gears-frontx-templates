/**
 * The boot fallback's cases, in jsdom. Two halves share one page contract:
 *
 * - The inline script of `index.html`: the page's own arming of the
 *   fallback. Its body is read out of the template's `index.html` and
 *   evaluated in jsdom, so the tested text is the shipped text.
 * - `dismissBootFallback` (`bootFallback.ts`): the app's one call after it
 *   has mounted.
 *
 * The page is re-created for every case, the way a fresh page load would
 * run it, and in the order the shipped file itself runs: the head script is
 * evaluated on a document whose body holds no fallback markup yet, the
 * markup arrives afterwards, and a case that reaches the pre-parse path
 * dispatches `DOMContentLoaded` itself. A test derives that order from
 * `index.html` itself, so the harness cannot drift from the file.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';

import { dismissBootFallback, revealBootFallback } from './bootFallback';

// The app entry's own module is replaced wholesale: the render-path cases
// below decide what the app renders, and App.tsx's own suite covers the app.
// The holder is read at render time, so each case points it at its own
// component before it imports the entry.
const appState = vi.hoisted(() => ({
  component: null as null | ((props: { StudioOverlay?: unknown }) => unknown),
}));
vi.mock('./App', () => ({
  default: (props: { StudioOverlay?: unknown }) => appState.component?.(props) ?? null,
}));

// The module URL the runner hands out is a file URL, except when it is a
// plain path (the transform server's own scheme) - accept both.
const moduleUrl = import.meta.url;
const modulePath = moduleUrl.startsWith('file:')
  ? fileURLToPath(moduleUrl)
  : moduleUrl;
const TEMPLATE_INDEX = path.resolve(path.dirname(modulePath), '../../index.html');
const templateHtml = fs.readFileSync(TEMPLATE_INDEX, 'utf-8');

/** The inline script's body, exactly as the build ships it. */
const scriptTag = /<script\b[^>]*data-boot-fallback-script[^>]*>/;
const scriptBody = new RegExp(
  scriptTag.source + '([\\s\\S]*?)</script>'
).exec(templateHtml)![1];
/** The fallback element's markup, exactly as the build ships it. */
const fallbackMarkup = /(<div[^>]*data-boot-fallback[\s\S]*?<\/div>)/.exec(
  templateHtml
)![1];

/** The contract the page's inline script exposes on `window`. */
interface BootFallbackGlobal {
  show(detail?: string): void;
  slow(): void;
  dismiss(): void;
  note(detail: string): void;
}

/** The current page's fallback global. */
function fb(): BootFallbackGlobal {
  return (window as unknown as { __bootFallback: BootFallbackGlobal })
    .__bootFallback;
}

/**
 * What the page's inline script wired while it was evaluated: a fresh page
 * carries none of a previous page's listeners, so the harness records the
 * registrations the script makes and takes them back on the next page.
 */
interface WiredListener {
  target: EventTarget;
  type: string;
  listener: EventListenerOrEventListenerObject;
  capture: boolean;
}
let wired: WiredListener[] = [];

/** Evaluates the script, recording every listener it installs. */
function evalScriptRecordingWiring(): void {
  const targets: EventTarget[] = [window, document];
  const restore = targets.map((target) => {
    const original = target.addEventListener.bind(target);
    target.addEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions
    ): void => {
      wired.push({
        target,
        type,
        listener,
        capture:
          typeof options === 'object'
            ? (options as AddEventListenerOptions).capture === true
            : options === true,
      });
      original(type, listener as EventListener, options);
    }) as typeof target.addEventListener;
    return () => {
      target.addEventListener = original as typeof target.addEventListener;
    };
  });
  try {
    window.eval(scriptBody);
  } finally {
    restore.forEach((restoreOne) => restoreOne());
  }
}

/** Takes back the listeners the previous page's script installed. */
function unwire(): void {
  for (const { target, type, listener, capture } of wired) {
    target.removeEventListener(type, listener as EventListener, capture);
  }
  wired = [];
}

/** A blank page at `address`: no markup, no global, no listeners. */
function page(address: string): void {
  unwire();
  window.history.replaceState(null, '', address);
  document.body.innerHTML = '';
  delete (window as unknown as { __bootFallback?: unknown }).__bootFallback;
}

/** The parser reached the body's fallback markup. */
function mountMarkup(): void {
  document.body.innerHTML = fallbackMarkup;
}

/** The document finished parsing: pending reveals apply here. */
function domReady(): void {
  document.dispatchEvent(new window.Event('DOMContentLoaded'));
}

/** A fresh page, in the shipped file's order: script first, markup second. */
function boot(address: string): void {
  page(address);
  evalScriptRecordingWiring();
  mountMarkup();
}

/** The fallback element of the current page, or null before the markup. */
function el(): HTMLElement | null {
  return document.querySelector('[data-boot-fallback]');
}

/** Whether the fallback is on display right now. */
function shown(): boolean {
  const element = el();
  if (element === null) return false;
  // What decides on screen is the computed display: the reveal writes an
  // inline `display: flex`, which beats the `hidden` attribute, so the
  // attribute alone cannot say whether the overlay is up.
  return window.getComputedStyle(element).display !== 'none';
}

/** The text paragraph's current copy. */
function text(): string {
  return (
    document.querySelector('[data-boot-fallback-text]') as HTMLElement
  ).textContent as string;
}

/** The technical detail's current copy, or '' while it is hidden. */
function detail(): string {
  const element = document.querySelector(
    '[data-boot-fallback-detail]'
  ) as HTMLElement;
  return element.hidden ? '' : (element.textContent as string);
}

/** The reload link of the current page. */
function link(): HTMLAnchorElement {
  return document.querySelector(
    '[data-boot-fallback-reload]'
  ) as HTMLAnchorElement;
}

/** Dispatches an `error` event the way a failed resource reports one. */
function failResource(element: Element): void {
  document.body.appendChild(element);
  element.dispatchEvent(new window.Event('error'));
}

beforeEach(() => {
  // The watchdog must never fire on a real clock: every case controls time.
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the inline boot-fallback script of the page', () => {
  it('runs in the head, before the element it reveals exists', () => {
    // Derived from the shipped file, not hardcoded: the harness boots in
    // this order, so it can only stay faithful while the file keeps it.
    const scriptMatch = scriptTag.exec(templateHtml);
    const markupMatch = /<div[^>]*data-boot-fallback[\s\S]*?<\/div>/.exec(
      templateHtml
    );
    const headEnd = templateHtml.indexOf('</head>');
    expect(scriptMatch).not.toBeNull();
    expect(markupMatch).not.toBeNull();
    expect(scriptMatch!.index).toBeLessThan(headEnd);
    expect(markupMatch!.index).toBeGreaterThan(headEnd);
  });

  it('arms itself on a page that has not failed yet and stays hidden', () => {
    boot('/');

    expect(fb()).toBeDefined();
    expect(typeof fb().show).toBe('function');
    expect(typeof fb().dismiss).toBe('function');
    expect(el()!.hasAttribute('hidden')).toBe(true);
    expect(el()!.style.display).toBe('none');
    expect(text()).toBe('This page could not be loaded.');
    expect(
      (document.querySelector('[data-boot-fallback-advice]') as HTMLElement)
        .textContent
    ).toBe('Check the connection and reload the page.');
    expect(link().getAttribute('href')).toBe('');
    expect(detail()).toBe('');
    expect(shown()).toBe(false);
  });

  it("reveals on the entry module script's error, with the failed file's address", () => {
    boot('/');

    const entry = document.createElement('script');
    entry.setAttribute('src', '/assets/index-a1b2c3.js');
    failResource(entry);

    expect(shown()).toBe(true);
    expect(text()).toBe('This page could not be loaded.');
    expect(detail()).toBe('http://localhost:3000/assets/index-a1b2c3.js');
  });

  it("reveals on a modulepreload link's error", () => {
    boot('/');

    const preload = document.createElement('link');
    preload.rel = 'modulepreload';
    preload.href = '/shared/react-dom@19/client.x1y2.js';
    failResource(preload);

    expect(shown()).toBe(true);
    expect(detail()).toBe(
      'http://localhost:3000/shared/react-dom@19/client.x1y2.js'
    );
  });

  it("ignores a failing icon link: a non-boot rel must not reveal the overlay", () => {
    boot('/');

    // The page's own `<link rel="icon" href="/frontx-mark.svg">` 404s on a sub-path
    // deployment; the failure overlay must not flash for it on every boot.
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.href = '/frontx-mark.svg';
    failResource(icon);

    expect(shown()).toBe(false);
  });

  it('ignores a failing image', () => {
    boot('/');

    const image = document.createElement('img');
    image.setAttribute('src', '/broken.png');
    failResource(image);

    expect(shown()).toBe(false);
  });

  it('ignores a file of another origin', () => {
    boot('/');

    const outside = document.createElement('script');
    outside.setAttribute('src', 'https://other.example/remote.js');
    failResource(outside);

    expect(shown()).toBe(false);
  });

  it('keeps a reveal asked for while the markup does not exist yet, and applies it on DOMContentLoaded', () => {
    // The shipped order, held apart here: the script runs while the body is
    // still empty, so a boot file can fail during parsing.
    page('/products');
    evalScriptRecordingWiring();

    expect(fb()).toBeDefined();
    expect(el()).toBeNull();
    expect(shown()).toBe(false);

    const entry = document.createElement('script');
    entry.setAttribute('src', '/assets/index-a1b2c3.js');
    failResource(entry);
    expect(el()).toBeNull();
    expect(shown()).toBe(false);

    // The markup arrives, but the document has not finished parsing: the
    // reveal is still held back.
    mountMarkup();
    expect(el()).not.toBeNull();
    expect(shown()).toBe(false);

    domReady();
    expect(shown()).toBe(true);
    expect(text()).toBe('This page could not be loaded.');
    expect(detail()).toBe('http://localhost:3000/assets/index-a1b2c3.js');
  });

  it('reveals nothing after the app has dismissed it', () => {
    boot('/?screen=orders');
    fb().show('/shared/react@19.js 404');
    expect(shown()).toBe(true);

    fb().dismiss();
    expect(shown()).toBe(false);
    // The dismissal must win over the inline reveal style: the overlay is
    // fixed and sits on the topmost layer, so a computed `display: flex`
    // here would keep covering the working app.
    expect(window.getComputedStyle(el()!).display).toBe('none');

    const later = document.createElement('script');
    later.setAttribute('src', '/assets/index-a1b2c3.js');
    failResource(later);
    fb().show('another failure');
    fb().slow();

    expect(shown()).toBe(false);
    // The container is what `hidden` drives: nothing of it can show.
    expect(el()!.hasAttribute('hidden')).toBe(true);
  });

  it('reveals the softer copy after 30 s without a mount, and a later dismiss hides it', () => {
    boot('/');

    vi.advanceTimersByTime(29_999);
    expect(shown()).toBe(false);

    vi.advanceTimersByTime(1);
    expect(shown()).toBe(true);
    expect(text()).toBe('Loading is taking longer than expected.');
    expect(link().getAttribute('href')).toContain('_reload=');

    fb().dismiss();
    expect(shown()).toBe(false);
    expect(window.getComputedStyle(el()!).display).toBe('none');
    expect(el()!.hasAttribute('hidden')).toBe(true);
  });

  it("keeps a noted detail for the watchdog's reveal", () => {
    boot('/');

    fb().note('/shared/react-dom@19/client.x1y2.js 503');
    expect(shown()).toBe(false);

    vi.advanceTimersByTime(30_000);
    expect(shown()).toBe(true);
    expect(text()).toBe('Loading is taking longer than expected.');
    expect(detail()).toBe('/shared/react-dom@19/client.x1y2.js 503');
  });

  it('builds the reload address at reveal time: screen and fragment kept, the reserved parameter once', () => {
    boot('/?screen=orders#settings');

    expect(link().getAttribute('href')).toBe('');

    fb().show('/assets/index-a1b2c3.js');
    const first = new URL(link().getAttribute('href') as string);
    expect(first.pathname).toBe('/');
    expect(first.searchParams.get('screen')).toBe('orders');
    expect(first.hash).toBe('#settings');
    expect(first.searchParams.get('_reload')).toMatch(/^\d+$/);

    // A second reveal replaces the parameter, it never stacks.
    fb().show('one more failure');
    const second = new URL(link().getAttribute('href') as string);
    expect(second.searchParams.get('_reload')).toMatch(/^\d+$/);
    expect(
      [...second.searchParams.keys()].filter((key) => key === '_reload')
    ).toHaveLength(1);
    expect(second.searchParams.get('screen')).toBe('orders');
  });

  it('dismiss removes the reserved parameter from the address and keeps the rest', () => {
    boot('/?screen=orders');

    fb().show('/assets/index-a1b2c3.js');
    // The visitor followed the reload link: the address it carries is the
    // one the reloaded page is opened on.
    window.history.replaceState(null, '', link().getAttribute('href') as string);
    expect(window.location.search).toContain('_reload=');

    fb().dismiss();
    expect(window.location.search).toBe('?screen=orders');
  });
});

describe("dismissBootFallback (the app's one call after mount)", () => {
  it("removes the reserved parameter and dismisses the page's fallback, keeping everything else", () => {
    boot('/?screen=orders&_reload=1#settings');
    expect(shown()).toBe(false);

    fb().show('a failure');
    expect(shown()).toBe(true);

    dismissBootFallback();

    expect(shown()).toBe(false);
    expect(window.getComputedStyle(el()!).display).toBe('none');
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe('?screen=orders');
    expect(window.location.hash).toBe('#settings');
  });

  it("never throws when the page's global is absent", () => {
    window.history.replaceState(
      null,
      '',
      '/?screen=orders&_reload=1751472000000'
    );
    delete (window as unknown as { __bootFallback?: unknown }).__bootFallback;

    expect(() => dismissBootFallback()).not.toThrow();
    expect(window.location.search).toBe('?screen=orders');
  });

  it('never throws when the global carries no dismiss', () => {
    window.history.replaceState(null, '', '/');
    (window as unknown as { __bootFallback?: unknown }).__bootFallback = {};

    expect(() => dismissBootFallback()).not.toThrow();
  });

  it('leaves an address alone that carries no reserved parameter', () => {
    boot('/?screen=orders&keep=1');
    const replace = vi.spyOn(window.history, 'replaceState');

    dismissBootFallback();

    expect(replace).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?screen=orders&keep=1');
    replace.mockRestore();
  });
});

describe('revealBootFallback (the render catch, when the app never came up)', () => {
  it('reveals the page fallback with the detail the app hands over', () => {
    boot('/?screen=orders');
    expect(shown()).toBe(false);

    revealBootFallback('render failed: root is null');

    expect(shown()).toBe(true);
    expect(text()).toBe('This page could not be loaded.');
    expect(detail()).toBe('render failed: root is null');
    // The reserved parameter was never on the address: the app failed
    // before any reload link was followed, so nothing is removed.
    expect(window.location.search).toBe('?screen=orders');
  });

  it("never throws when the page's global is absent", () => {
    delete (window as unknown as { __bootFallback?: unknown }).__bootFallback;

    expect(() => revealBootFallback('render failed: x')).not.toThrow();
  });

  it('never throws when the global carries no show', () => {
    (window as unknown as { __bootFallback?: unknown }).__bootFallback = {};

    expect(() => revealBootFallback('render failed: x')).not.toThrow();
  });
});

describe('the render path (main.tsx)', () => {
  /** The fake fallback global the render path is watched through. */
  let show: ReturnType<typeof vi.fn>;
  let dismiss: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    // The entry's first commit is scheduled through the framework's own
    // scheduler, which needs real time; the watchdog of the page's script is
    // not involved here (the fake global carries it out of the picture).
    vi.useRealTimers();
    document.body.innerHTML = '<div id="root"></div>';
    show = vi.fn();
    dismiss = vi.fn();
    (window as unknown as { __bootFallback?: unknown }).__bootFallback = { show, dismiss };
  });

  afterEach(() => {
    delete (window as unknown as { __bootFallback?: unknown }).__bootFallback;
  });

  /** Imports the entry fresh and waits out its first commit. */
  async function renderEntry(): Promise<void> {
    vi.resetModules();
    await import('./main');
    await vi.waitFor(() => {
      if (show.mock.calls.length === 0 && dismiss.mock.calls.length === 0) {
        throw new Error('neither show nor dismiss has run yet');
      }
    }, { timeout: 10_000 });
  }

  it('dismisses after the first commit when the app renders', async () => {
    appState.component = () => createElement('div', null, 'a screen that renders');
    await renderEntry();

    // StrictMode's dev double mount runs the effect twice; the dismissal is
    // idempotent and a production build mounts once.
    expect(dismiss).toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it('does not dismiss when the first render throws, and reveals with a detail', async () => {
    appState.component = () => {
      throw new Error('first render failed on the spot');
    };
    await renderEntry();

    expect(dismiss).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith(expect.stringContaining('first render failed on the spot'));
  });
});
