/**
 * Unit tests for the startup transition suppression ThemeAwareReactLifecycle
 * puts into a screen's shadow root.
 *
 * jsdom loads no stylesheet and fires no `load`/`error` on a `<link>`, so each
 * case dispatches those events itself. Animation frames and the deadline run on
 * fake timers, so a case decides exactly when each frame and the deadline pass.
 */
import React from 'react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act } from '@testing-library/react';
import type { FrontXApp } from '@gears-frontx/framework';
import type { ChildMfeBridge } from '@gears-frontx/framework/mfe';

const SUPPRESSION_SELECTOR = 'style[data-frontx-initial-transition-suppression]';
const SUPPRESSION_CSS = '*, *::before, *::after { transition: none !important; }';
const DEADLINE_MS = 2000;

const HOST_LINK_HREF = 'https://shell.test/assets/shell.css';
const MFE_LINK_HREF = 'https://remote.test/assets/screen.css';
const LATE_LINK_HREF = 'https://remote.test/assets/lazy-panel.css';

let app: FrontXApp;
let ThemeAwareReactLifecycle: typeof import('../ThemeAwareReactLifecycle')['ThemeAwareReactLifecycle'];

beforeEach(async () => {
  vi.resetModules();
  const { createFrontX } = await import('@gears-frontx/framework');
  ({ ThemeAwareReactLifecycle } = await import('../ThemeAwareReactLifecycle'));
  app = createFrontX().build();
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.head.querySelectorAll('style, link[rel="stylesheet"]').forEach((el) => el.remove());
});

/** Nothing in these cases reaches the bridge. */
const noopBridge = {} as ChildMfeBridge;

function defineLifecycle(content: () => React.ReactNode) {
  return class extends ThemeAwareReactLifecycle {
    protected renderContent(_bridge: ChildMfeBridge): React.ReactNode {
      return content();
    }
  };
}

function newShadowRoot(): ShadowRoot {
  return document.createElement('div').attachShadow({ mode: 'open' });
}

function stylesheetLink(href: string): HTMLLinkElement {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  return link;
}

/** Mirrors MfeHandlerMF appending the screen's stylesheet link just before it calls mount. */
function appendFrameworkLink(shadowRoot: ShadowRoot, href = MFE_LINK_HREF): HTMLLinkElement {
  const link = stylesheetLink(href);
  shadowRoot.appendChild(link);
  return link;
}

function appendHostLink(href = HOST_LINK_HREF): void {
  document.head.appendChild(stylesheetLink(href));
}

/** The clone adoptHostStylesIntoShadowRoot made of the host link. */
function adoptedClone(shadowRoot: ShadowRoot, href = HOST_LINK_HREF): HTMLLinkElement {
  const clone = Array.from(shadowRoot.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).find(
    (link) => link.href === href && link.hasAttribute('data-frontx-adopted-host-style')
  );
  if (!clone) throw new Error(`no adopted clone of ${href}`);
  return clone;
}

function suppression(root: ParentNode): HTMLStyleElement | null {
  return root.querySelector<HTMLStyleElement>(SUPPRESSION_SELECTOR);
}

function fire(link: HTMLLinkElement, type: 'load' | 'error'): void {
  act(() => {
    link.dispatchEvent(new Event(type));
  });
}

function nextFrame(): void {
  act(() => {
    vi.advanceTimersToNextFrame();
  });
}

async function mount(
  lifecycle: { mount(container: Element | ShadowRoot, bridge: ChildMfeBridge): void },
  container: Element | ShadowRoot
): Promise<void> {
  await act(async () => {
    lifecycle.mount(container, noopBridge);
  });
}

describe('ThemeAwareReactLifecycle startup transition suppression', () => {
  it('puts the suppression style into the shadow root before the first render output appears', async () => {
    const seenAtFirstOutput: boolean[] = [];
    function Probe(): React.JSX.Element {
      React.useLayoutEffect(() => {
        // Runs as soon as the rendered DOM is inserted, before any paint.
        const root = document.querySelector('[data-probe-host]')?.shadowRoot;
        seenAtFirstOutput.push(Boolean(root && suppression(root)));
      }, []);
      return <p>content</p>;
    }
    const host = document.createElement('div');
    host.setAttribute('data-probe-host', '');
    document.body.appendChild(host);
    const shadowRoot = host.attachShadow({ mode: 'open' });
    const Lifecycle = defineLifecycle(() => <Probe />);

    await mount(new Lifecycle(app), shadowRoot);

    expect(seenAtFirstOutput).toEqual([true]);
    expect(suppression(shadowRoot)?.textContent).toBe(SUPPRESSION_CSS);
    host.remove();
  });

  it('removes the style only after the first commit, every initial link event and two frames', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let ready = false;
    void gate.then(() => {
      ready = true;
    });
    function Suspends(): React.JSX.Element {
      if (!ready) throw gate;
      return <p>content</p>;
    }
    appendHostLink();
    const shadowRoot = newShadowRoot();
    const frameworkLink = appendFrameworkLink(shadowRoot);
    const Lifecycle = defineLifecycle(() => <Suspends />);

    await mount(new Lifecycle(app), shadowRoot);
    const clone = adoptedClone(shadowRoot);

    // Every link settled and frames pass, but the tree has not committed:
    // root.render() returned long ago, yet nothing was committed.
    fire(frameworkLink, 'load');
    fire(clone, 'load');
    nextFrame();
    nextFrame();
    nextFrame();
    expect(shadowRoot.querySelector('p')).toBeNull();
    expect(suppression(shadowRoot)).not.toBeNull();

    await act(async () => {
      release();
      await gate;
    });
    expect(shadowRoot.querySelector('p')).not.toBeNull();
    expect(suppression(shadowRoot)).not.toBeNull();

    nextFrame();
    expect(suppression(shadowRoot)).not.toBeNull();
    nextFrame();
    expect(suppression(shadowRoot)).toBeNull();
  });

  it('waits for the cloned host link as well as the framework link after the commit', async () => {
    appendHostLink();
    const shadowRoot = newShadowRoot();
    const frameworkLink = appendFrameworkLink(shadowRoot);
    const Lifecycle = defineLifecycle(() => <p>content</p>);

    await mount(new Lifecycle(app), shadowRoot);
    const clone = adoptedClone(shadowRoot);

    fire(frameworkLink, 'load');
    nextFrame();
    nextFrame();
    expect(suppression(shadowRoot)).not.toBeNull();

    fire(clone, 'load');
    nextFrame();
    expect(suppression(shadowRoot)).not.toBeNull();
    nextFrame();
    expect(suppression(shadowRoot)).toBeNull();
  });

  it('counts an error event as settled', async () => {
    const shadowRoot = newShadowRoot();
    const frameworkLink = appendFrameworkLink(shadowRoot);
    const Lifecycle = defineLifecycle(() => <p>content</p>);

    await mount(new Lifecycle(app), shadowRoot);
    fire(frameworkLink, 'error');
    nextFrame();
    nextFrame();

    expect(suppression(shadowRoot)).toBeNull();
  });

  it('removes the style at the deadline and warns once when a link never settles', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const shadowRoot = newShadowRoot();
    appendFrameworkLink(shadowRoot);
    const Lifecycle = defineLifecycle(() => <p>content</p>);

    await mount(new Lifecycle(app), shadowRoot);
    act(() => {
      vi.advanceTimersByTime(DEADLINE_MS - 1);
    });
    expect(suppression(shadowRoot)).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(suppression(shadowRoot)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/transition suppression.*2000 ms.*stylesheet/i);
  });

  it('bounds a link that had finished loading before mount by the deadline, since it fires no further event', async () => {
    // The known gap: a link already loaded when mount starts fires nothing
    // more, and readiness is never read from link.sheet, so only the deadline
    // ends suppression for it.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const shadowRoot = newShadowRoot();
    appendFrameworkLink(shadowRoot, 'https://remote.test/assets/loaded-earlier.css');
    const Lifecycle = defineLifecycle(() => <p>content</p>);

    await mount(new Lifecycle(app), shadowRoot);
    nextFrame();
    nextFrame();
    expect(suppression(shadowRoot)).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(DEADLINE_MS);
    });
    expect(suppression(shadowRoot)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('cancels everything on unmount before completion, so a late event or timer does nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const shadowRoot = newShadowRoot();
    const frameworkLink = appendFrameworkLink(shadowRoot);
    const Lifecycle = defineLifecycle(() => <p>content</p>);
    const lifecycle = new Lifecycle(app);

    await mount(lifecycle, shadowRoot);
    expect(suppression(shadowRoot)).not.toBeNull();
    await act(async () => {
      await lifecycle.unmount(shadowRoot);
    });
    expect(suppression(shadowRoot)).toBeNull();

    fire(frameworkLink, 'load');
    shadowRoot.appendChild(stylesheetLink(LATE_LINK_HREF));
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      vi.advanceTimersByTime(DEADLINE_MS * 2);
    });

    expect(suppression(shadowRoot)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a remount on the same shadow root unaffected by the previous mount', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const shadowRoot = newShadowRoot();
    const firstLink = appendFrameworkLink(shadowRoot);
    const Lifecycle = defineLifecycle(() => <p>content</p>);
    const lifecycle = new Lifecycle(app);

    await mount(lifecycle, shadowRoot);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    // MfeHandlerMF removes its link on unmount and appends a fresh one before the next mount.
    await act(async () => {
      await lifecycle.unmount(shadowRoot);
    });
    firstLink.remove();
    const secondLink = appendFrameworkLink(shadowRoot);
    await mount(lifecycle, shadowRoot);

    // The first mount's deadline would have passed here; its link settles late too.
    fire(firstLink, 'load');
    act(() => {
      vi.advanceTimersByTime(600);
    });
    nextFrame();
    nextFrame();
    expect(shadowRoot.querySelectorAll(SUPPRESSION_SELECTOR)).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();

    fire(secondLink, 'load');
    nextFrame();
    nextFrame();
    expect(suppression(shadowRoot)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('awaits a stylesheet link added during startup and restarts the two-frame settle', async () => {
    const shadowRoot = newShadowRoot();
    const frameworkLink = appendFrameworkLink(shadowRoot);
    const Lifecycle = defineLifecycle(() => <p>content</p>);

    await mount(new Lifecycle(app), shadowRoot);
    fire(frameworkLink, 'load');
    nextFrame();
    // One frame into the settle, a lazily imported stylesheet arrives.
    const lateLink = stylesheetLink(LATE_LINK_HREF);
    await act(async () => {
      shadowRoot.appendChild(lateLink);
      await Promise.resolve();
    });
    nextFrame();
    nextFrame();
    expect(suppression(shadowRoot)).not.toBeNull();

    fire(lateLink, 'load');
    nextFrame();
    expect(suppression(shadowRoot)).not.toBeNull();
    nextFrame();
    expect(suppression(shadowRoot)).toBeNull();
  });

  it('does not suppress again for a stylesheet link added after removal', async () => {
    const shadowRoot = newShadowRoot();
    const Lifecycle = defineLifecycle(() => <p>content</p>);

    await mount(new Lifecycle(app), shadowRoot);
    nextFrame();
    nextFrame();
    expect(suppression(shadowRoot)).toBeNull();

    await act(async () => {
      shadowRoot.appendChild(stylesheetLink(LATE_LINK_HREF));
      await Promise.resolve();
    });
    nextFrame();
    nextFrame();
    expect(suppression(shadowRoot)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('adds no suppression style to a container that is not a shadow root', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const Lifecycle = defineLifecycle(() => <p>content</p>);

    await mount(new Lifecycle(app), container);

    expect(document.querySelector(SUPPRESSION_SELECTOR)).toBeNull();
    expect(container.querySelector(SUPPRESSION_SELECTOR)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    container.remove();
  });
});
