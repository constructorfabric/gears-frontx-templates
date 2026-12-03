/**
 * Unit tests for the style-adoption half of ThemeAwareReactLifecycle.
 *
 * The cascade inside a shadow root is settled by document order once specificity
 * ties, so these cases assert the position of the adopted host stylesheets rather
 * than any computed colour: jsdom does not resolve a shadow-tree cascade, and the
 * position is the whole mechanism the invariant rests on.
 */
import type React from 'react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act } from '@testing-library/react';
import type { FrontXApp } from '@gears-frontx/framework';
import type { ChildMfeBridge } from '@gears-frontx/framework/mfe';

// Each test loads a fresh module copy: a runtime builds one app.
let app: FrontXApp;
let ProbeLifecycle: ReturnType<typeof defineProbeLifecycle>;
let ThemeAwareReactLifecycle: typeof import('../ThemeAwareReactLifecycle')['ThemeAwareReactLifecycle'];

beforeEach(async () => {
  vi.resetModules();
  const { createFrontX } = await import('@gears-frontx/framework');
  ({ ThemeAwareReactLifecycle } = await import('../ThemeAwareReactLifecycle'));
  // The runtime's one app, shared by every lifecycle a case constructs.
  app = createFrontX().build();
  ProbeLifecycle = defineProbeLifecycle();
});

/**
 * Stands in for a host base reset. Neutral, test-owned CSS with the shape that
 * matters here: an attribute selector at specificity (0,1,0) that ties with a
 * single-class component rule.
 */
const HOST_RESET_CSS = "button, [type='submit'] { background-color: transparent; }";

const HOST_LINK_HREF = 'https://shell.test/assets/shell.css';

/** Stands in for the MFE's compiled stylesheet, which MfeHandlerMF injects before mount. */
const MFE_BUTTON_CSS = '._variantDefault { background-color: var(--primary); }';

const MFE_LINK_HREF = 'https://remote.test/assets/blank-mfe.css';

/** Stands in for a CSS module that reaches the shadow root after mounting has started. */
const LATE_MODULE_CSS = '._lazyPanel { padding: 1rem; }';

function defineProbeLifecycle() {
  return class extends ThemeAwareReactLifecycle {
    /** Widens the protected hook so a case can exercise adoption without a full mount. */
    adoptInto(shadowRoot: ShadowRoot): void {
      this.adoptHostStylesIntoShadowRoot(shadowRoot);
    }

    protected renderContent(_bridge: ChildMfeBridge): React.ReactNode {
      return null;
    }
  };
}

function adoptIntoLifecycle(shadowRoot: ShadowRoot): void {
  new ProbeLifecycle(app).adoptInto(shadowRoot);
}

/** Nothing in these cases reaches the bridge - renderContent ignores it. */
const noopBridge = {} as ChildMfeBridge;

function appendHostStyle(css: string): HTMLStyleElement {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  return style;
}

/** The adopted block sits at the front of the shadow root, so its first node is the first style. */
function firstAdoptedStyle(shadowRoot: ShadowRoot): HTMLStyleElement | null {
  return shadowRoot.querySelector('style');
}

function appendHostLink(href: string): void {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

function shadowRootHoldingMfeStyle(css: string): ShadowRoot {
  const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = css;
  shadowRoot.appendChild(style);
  return shadowRoot;
}

/**
 * Ids and text mirroring what `@gears-frontx/mfes` itself puts in a shadow root:
 * `createShadowRoot` appends the isolation style when it attaches the root, and
 * `MfeHandlerMF.upsertStyleElement` appends the MFE's compiled stylesheet under
 * an id-keyed handle before every mount. Spelled out rather than imported
 * because both are local constants over there, and the point of the remount case
 * is to hold the lifecycle against the values that actually reach it.
 */
const SHADOW_ISOLATION_STYLE_ID = '__frontx-shadow-isolation__';
const SHADOW_ISOLATION_CSS = ':host {\n  all: initial;\n  display: block;\n}';
const MFE_RUNTIME_STYLE_ID = '__frontx-mfe-runtime-style-0';

/** The shadow root a mount really arrives at: isolation style already appended. */
function shadowRootWithIsolationStyle(): ShadowRoot {
  const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
  const isolation = document.createElement('style');
  isolation.id = SHADOW_ISOLATION_STYLE_ID;
  isolation.textContent = SHADOW_ISOLATION_CSS;
  shadowRoot.appendChild(isolation);
  return shadowRoot;
}

/** Mirrors MfeHandlerMF appending the MFE's stylesheet ahead of each mount. */
function appendMfeRuntimeStyle(shadowRoot: ShadowRoot, css: string): void {
  const style = document.createElement('style');
  style.id = MFE_RUNTIME_STYLE_ID;
  style.textContent = css;
  shadowRoot.appendChild(style);
}

/** Mirrors MfeHandlerMF removing its injected stylesheets on unmount. */
function removeMfeRuntimeStyles(shadowRoot: ShadowRoot): void {
  shadowRoot.querySelectorAll(`[id^="__frontx-mfe-runtime-style-"]`).forEach((el) => el.remove());
}

function shadowRootHoldingMfeLink(href: string): ShadowRoot {
  const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  shadowRoot.appendChild(link);
  return shadowRoot;
}

/**
 * Identifies each stylesheet node in cascade order: inline CSS for a style, href for a link.
 * The startup transition suppression node is left out: it is temporary, holds
 * only an `!important` transition override whose position decides no tie, and
 * has its own tests.
 */
function cascadeOrder(shadowRoot: ShadowRoot): string[] {
  return Array.from(
    shadowRoot.querySelectorAll(
      'style:not([data-frontx-initial-transition-suppression]), link[rel="stylesheet"]'
    )
  ).map((el) =>
    el instanceof HTMLLinkElement ? el.href : (el.textContent ?? '')
  );
}

describe('ThemeAwareReactLifecycle.adoptHostStylesIntoShadowRoot', () => {
  afterEach(() => {
    document.head.querySelectorAll('style, link[rel="stylesheet"]').forEach((el) => el.remove());
  });

  it('places the adopted host stylesheet ahead of an MFE stylesheet already in the shadow root, so a tied host rule cannot win on document order', () => {
    appendHostStyle(HOST_RESET_CSS);
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);

    adoptIntoLifecycle(shadowRoot);

    expect(cascadeOrder(shadowRoot)).toEqual([HOST_RESET_CSS, MFE_BUTTON_CSS]);
  });

  it('places adopted host <link> stylesheets ahead of the MFE <link> that MfeHandlerMF injected before mount', () => {
    appendHostLink(HOST_LINK_HREF);
    const shadowRoot = shadowRootHoldingMfeLink(MFE_LINK_HREF);

    adoptIntoLifecycle(shadowRoot);

    expect(cascadeOrder(shadowRoot)).toEqual([HOST_LINK_HREF, MFE_LINK_HREF]);
  });

  it('adopts a host <link> and <style> in the order the host declares them, not grouped by kind', () => {
    // The link is declared first here on purpose: collecting <style> and <link>
    // through separate queries would concatenate the groups and hand the style
    // the later position, reversing which of the two wins a specificity tie.
    appendHostLink(HOST_LINK_HREF);
    appendHostStyle(HOST_RESET_CSS);
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);

    adoptIntoLifecycle(shadowRoot);

    expect(cascadeOrder(shadowRoot)).toEqual([
      HOST_LINK_HREF,
      HOST_RESET_CSS,
      MFE_BUTTON_CSS,
    ]);
  });

  it('puts a stylesheet arriving after adoption last, behind both the adopted block and the MFE stylesheet', () => {
    // Stands for whatever initializeStyles() or a lazily imported CSS module
    // appends once mounting is under way: only the adopted block is moved to
    // the front, so everything arriving later keeps falling behind it.
    appendHostStyle(HOST_RESET_CSS);
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);

    adoptIntoLifecycle(shadowRoot);
    const lateStyle = document.createElement('style');
    lateStyle.textContent = ':host { color: red; }';
    shadowRoot.appendChild(lateStyle);

    expect(cascadeOrder(shadowRoot)).toEqual([
      HOST_RESET_CSS,
      MFE_BUTTON_CSS,
      ':host { color: red; }',
    ]);
  });

  it('copies the text of a host <style> that has text as written, because serialising its rules can drop declarations', () => {
    // Serialising this rule from the CSSOM gives margin-top, -right and -bottom
    // as empty values, so a copy rebuilt from cssRules would lose the 8px
    // margins. jsdom keeps them, so the case pins the text instead.
    const hostCss = '._inset { margin: var(--space-2); margin-left: 0; }';
    appendHostStyle(hostCss);
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);

    adoptIntoLifecycle(shadowRoot);

    expect(cascadeOrder(shadowRoot)).toEqual([hostCss, MFE_BUTTON_CSS]);
  });

  it('adopts the rules a host <style> holds only through insertRule, which its text does not carry', () => {
    // The shape CSS-in-JS libraries such as emotion and styled-components
    // write in production: an empty element whose sheet is filled through the
    // CSSOM. A copy of its text is an empty <style>.
    const hostStyle = appendHostStyle('');
    hostStyle.sheet?.insertRule('._fromCssInJs { color: red; }', 0);
    hostStyle.sheet?.insertRule('._fromCssInJs:hover { color: blue; }', 1);
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);

    adoptIntoLifecycle(shadowRoot);

    expect(hostStyle.textContent).toBe('');
    const [adopted, mfe] = cascadeOrder(shadowRoot);
    expect(adopted).toContain('color: red');
    expect(adopted).toContain('color: blue');
    // Rule order inside a sheet settles specificity ties, so the copy keeps it.
    expect(adopted.indexOf('color: red')).toBeLessThan(adopted.indexOf('color: blue'));
    expect(mfe).toBe(MFE_BUTTON_CSS);
  });

  it('adopts the inserted rules of a host <style> whose text is only whitespace', () => {
    // Whitespace parses to no rules, so the sheet holds only what was inserted;
    // copying the text would carry none of it.
    const hostStyle = appendHostStyle('\n');
    hostStyle.sheet?.insertRule('._fromCssInJs { color: red; }', 0);
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);

    adoptIntoLifecycle(shadowRoot);

    const [adopted, mfe] = cascadeOrder(shadowRoot);
    expect(adopted).toContain('color: red');
    expect(mfe).toBe(MFE_BUTTON_CSS);
  });

  it('keeps the media query of a host <style>, so a print-only host style stays print-only inside the MFE', () => {
    const hostStyle = appendHostStyle(HOST_RESET_CSS);
    hostStyle.media = 'print';
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);

    adoptIntoLifecycle(shadowRoot);

    expect(firstAdoptedStyle(shadowRoot)?.media).toBe('print');
  });

  it('carries the nonce of a host <style>, so a nonce-based CSP admits the copy as it admitted the original', () => {
    const hostStyle = appendHostStyle(HOST_RESET_CSS);
    hostStyle.nonce = 'host-style-nonce';
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);

    adoptIntoLifecycle(shadowRoot);

    expect(firstAdoptedStyle(shadowRoot)?.nonce).toBe('host-style-nonce');
  });

  it('carries no other attribute of a host <style>, so a library looking for its own tag in the shadow root does not find the copy', () => {
    // styled-components, rendering into a shadow root, puts its tag right after
    // the last style[data-styled] there. A copy carrying the host's attribute
    // would pull the MFE's rules ahead of the base resets and the MFE's own CSS.
    const hostStyle = appendHostStyle(HOST_RESET_CSS);
    hostStyle.id = 'host-style';
    hostStyle.setAttribute('data-styled', 'active');
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);

    adoptIntoLifecycle(shadowRoot);

    expect(shadowRoot.querySelector('style[data-styled]')).toBeNull();
    expect(firstAdoptedStyle(shadowRoot)?.getAttributeNames()).toEqual([
      'data-frontx-adopted-host-style',
    ]);
  });

  it('copies the text of a host <style> that has no sheet, and keeps the copy as inert as the original', () => {
    // A type other than CSS leaves the element without a sheet, so there are
    // no rules to read and the text is all there is. Carried over without its
    // type, that text would be parsed as CSS inside the MFE.
    const hostStyle = document.createElement('style');
    hostStyle.type = 'text/plain';
    hostStyle.textContent = 'not css';
    document.head.appendChild(hostStyle);
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);

    adoptIntoLifecycle(shadowRoot);

    expect(hostStyle.sheet).toBeNull();
    const adopted = firstAdoptedStyle(shadowRoot);
    expect(adopted?.textContent).toBe('not css');
    expect(adopted?.type).toBe('text/plain');
  });
});

describe('ThemeAwareReactLifecycle remount', () => {
  afterEach(() => {
    document.head.querySelectorAll('style, link[rel="stylesheet"]').forEach((el) => el.remove());
  });

  it('leaves the same stylesheets in the same order after a second mount into the shadow root the first one used', async () => {
    // The second mount is not hypothetical: createShadowRoot() hands back an
    // existing element.shadowRoot rather than attaching a new one, and
    // unmount() removes no styles, so a remounted container arrives here
    // already carrying a full adopted block plus the base resets.
    appendHostLink(HOST_LINK_HREF);
    appendHostStyle(HOST_RESET_CSS);
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);
    const lifecycle = new ProbeLifecycle(app);

    await act(async () => {
      lifecycle.mount(shadowRoot, noopBridge);
    });
    const afterFirstMount = cascadeOrder(shadowRoot);

    await act(async () => {
      lifecycle.unmount(shadowRoot);
      lifecycle.mount(shadowRoot, noopBridge);
    });

    // Equality across the two mounts covers both halves at once: the length
    // pins that nothing accumulated - the defect was one extra adopted block
    // per mount, each cloned <link> resolved again - and the sequence pins that
    // replacing the block did not disturb the two ordering invariants the cases
    // above establish.
    expect(cascadeOrder(shadowRoot)).toEqual(afterFirstMount);
    // Named explicitly rather than left to the equality, because an adoption
    // that wiped the shadow root instead of replacing its own block would
    // satisfy the equality and still take the MFE's own CSS with it.
    expect(cascadeOrder(shadowRoot)).toContain(MFE_BUTTON_CSS);
    expect(cascadeOrder(shadowRoot)).toEqual([
      HOST_LINK_HREF,
      HOST_RESET_CSS,
      expect.stringContaining('box-sizing: border-box'),
      MFE_BUTTON_CSS,
    ]);
  });

  it('leaves one identical order when the MFE stylesheet is removed and re-appended around the remount', async () => {
    // The real remount, not a repeated mount: MfeHandlerMF wraps this lifecycle,
    // removes the MFE's stylesheet on unmount and appends a fresh one before the
    // next mount, so the node the shell's blocks have to stay ahead of is a new
    // node in a new position. A base-resets node merely left where the first
    // mount put it lands behind that stylesheet the first time and ahead of it
    // the second - one component, two cascades - which is what the full-order
    // equality below rules out.
    appendHostStyle(HOST_RESET_CSS);
    const shadowRoot = shadowRootWithIsolationStyle();
    appendMfeRuntimeStyle(shadowRoot, MFE_BUTTON_CSS);
    const lifecycle = new ProbeLifecycle(app);

    await act(async () => {
      lifecycle.mount(shadowRoot, noopBridge);
    });
    const afterFirstMount = cascadeOrder(shadowRoot);

    await act(async () => {
      removeMfeRuntimeStyles(shadowRoot);
      lifecycle.unmount(shadowRoot);
      appendMfeRuntimeStyle(shadowRoot, MFE_BUTTON_CSS);
      lifecycle.mount(shadowRoot, noopBridge);
    });

    // Spelled out on the first mount too, so the equality holds the pair against
    // a stated order rather than against whatever the first mount happened to do.
    expect(afterFirstMount).toEqual([
      HOST_RESET_CSS,
      SHADOW_ISOLATION_CSS,
      expect.stringContaining('box-sizing: border-box'),
      MFE_BUTTON_CSS,
    ]);
    expect(cascadeOrder(shadowRoot)).toEqual(afterFirstMount);
  });

  it('inserts the fresh adopted block before removing the block the previous mount left', async () => {
    // Between the two there is no paint, but there is synchronous work: anything
    // reading computed styles off the shadow tree in that window - the render
    // this method is called from, a subclass hook, a resize observer - would see
    // it with no host CSS at all. Records are queued in mutation order, so the
    // first addition arriving before the first removal is the claim.
    appendHostStyle(HOST_RESET_CSS);
    const shadowRoot = shadowRootWithIsolationStyle();
    adoptIntoLifecycle(shadowRoot);

    const mutationKinds: string[] = [];
    const observer = new MutationObserver((records) => {
      records.forEach((record) => {
        if (record.addedNodes.length > 0) mutationKinds.push('added');
        if (record.removedNodes.length > 0) mutationKinds.push('removed');
      });
    });
    observer.observe(shadowRoot, { childList: true });

    adoptIntoLifecycle(shadowRoot);
    await act(async () => {
      await Promise.resolve();
    });
    observer.disconnect();

    expect(mutationKinds).toContain('added');
    expect(mutationKinds).toContain('removed');
    expect(mutationKinds.indexOf('added')).toBeLessThan(mutationKinds.indexOf('removed'));
  });

  it('keeps the base resets behind a stylesheet that arrived between the two mounts', async () => {
    // Appending the resets on the second mount instead of positioning them at
    // the shell-owned head would move them past this one, and the resets are
    // context like the adopted block is: moved to the back they start winning
    // the specificity ties against the MFE's CSS that the front-insertion above
    // exists to make the MFE win.
    appendHostStyle(HOST_RESET_CSS);
    const shadowRoot = shadowRootHoldingMfeStyle(MFE_BUTTON_CSS);
    const lifecycle = new ProbeLifecycle(app);

    await act(async () => {
      lifecycle.mount(shadowRoot, noopBridge);
    });

    // Stands for a lazily imported component's CSS module, which lands in the
    // shadow root once mounting is under way rather than before it.
    const lateStyle = document.createElement('style');
    lateStyle.textContent = LATE_MODULE_CSS;
    shadowRoot.appendChild(lateStyle);

    await act(async () => {
      lifecycle.unmount(shadowRoot);
      lifecycle.mount(shadowRoot, noopBridge);
    });

    const order = cascadeOrder(shadowRoot);
    const resetsIndex = order.findIndex((css) => css.includes('box-sizing: border-box'));
    expect(resetsIndex).toBeGreaterThan(-1);
    expect(resetsIndex).toBeLessThan(order.indexOf(LATE_MODULE_CSS));
  });
});
