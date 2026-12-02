/**
 * Lifecycle base for demo-mfe screens built from `@gears-frontx/ui-kit`.
 *
 * Three of this package's five entries render kit components and therefore
 * need the kit's design tokens inside their own shadow root; they extend this
 * class instead of `ThemeAwareReactLifecycle` directly. The other two,
 * `lifecycle-theme` and `lifecycle-widgets-host`, deliberately do not: their
 * CSS Modules paint from the shell's tokens alone, they render no kit
 * components, and so they need no kit CSS inside their shadow root.
 *
 * Mounting also puts the shell's kit scope on the shadow host, so the host
 * follows the shell theme and not the OS colour scheme; the screens keep
 * scoping their own roots through their own data-theme on top of that.
 */

import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { ChildMfeBridge, MfeMountContext } from '@gears-frontx/react/mfe';
import { ThemeAwareReactLifecycle } from '@gears-frontx/react/mfe';
import { PortalContainerProvider } from '@gears-frontx/ui-kit';
import { FRONTX_SHARED_PROPERTY_THEME } from '../shellContract';
import kitThemeCss from '@gears-frontx/ui-kit/theme.css?inline';
import { anchorKitThemeOnShadowHost } from './anchorKitThemeOnShadowHost';
import { kitThemeScopeFor } from './kitThemeScope';
import { DEFAULT_THEME_ID, readBridgeProperty } from './readBridgeProperty';

/**
 * `@gears-frontx/ui-kit`'s design tokens, scoped to a shadow root.
 *
 * Rewritten once at module load rather than per mount: the source never
 * changes, and every mounted instance appends the same text.
 *
 * The alternative — loading `theme.css` into the host document instead — is
 * rejected on purpose: the host document's token declarations belong to the
 * shell (which imports the kit's CSS at its own entry), and this MFE cannot
 * assume which shell build hosts it. Anchoring the kit's tokens on the
 * shadow host keeps the screens correct in any host.
 */
const kitThemeCssForShadowRoot = anchorKitThemeOnShadowHost(kitThemeCss);

/**
 * A `ThemeAwareReactLifecycle` whose shadow root carries the kit's tokens.
 *
 * Mounting also wraps the screen in the kit's `PortalContainerProvider` with
 * the mount container as its value: every screen built from the template then
 * gets kit popups inside its own shadow root with no action by the author,
 * instead of on the kit's document-body default outside the shadow root,
 * where the kit's styles do not reach. An overlay's own `container` prop
 * outranks the provider, so an explicit prop keeps winning.
 */
export abstract class KitThemedLifecycle extends ThemeAwareReactLifecycle {
  /*
   * The container the current mount handed over, cleared again at unmount.
   * The base class renders the screen during super.mount(), so renderContent
   * reads it from this field rather than receiving it any other way.
   */
  private portalContainer: HTMLElement | ShadowRoot | undefined;

  /*
   * The base class keeps one React root per instance, so one subscription is
   * kept: every mount cancels the previous one, so a remount (same or another
   * container) never leaks a listener.
   */
  private unsubscribeFromTheme: (() => void) | null = null;

  /**
   * The host itself carries the shell's kit scope, so it follows the shell
   * theme and not the OS colour scheme: the kit's dark block is rewritten onto
   * `:host` (anchorKitThemeOnShadowHost), and a featureless host matches its
   * `prefers-color-scheme` fallback, which is how an OS set to dark painted
   * the host dark inside a light shell. Reading the current theme and
   * subscribing here mirrors the screens, and unmount cancels the subscription.
   */
  override mount(
    container: Element | ShadowRoot,
    bridge: ChildMfeBridge,
    mountContext?: MfeMountContext
  ): void {
    // Every mount cancels the previous subscription first, so a stale listener
    // cannot keep stamping a host the new subscription owns.
    this.unsubscribeFromTheme?.();
    this.unsubscribeFromTheme = null;

    // Recorded before super.mount() on purpose: the base class renders the
    // screen during that call, so the first commit has to find the container
    // already here.
    this.portalContainer =
      container instanceof HTMLElement || container instanceof ShadowRoot ? container : undefined;

    super.mount(container, bridge, mountContext);

    const host = container instanceof ShadowRoot ? container.host : container;
    host.setAttribute(
      'data-theme',
      kitThemeScopeFor(readBridgeProperty(bridge, FRONTX_SHARED_PROPERTY_THEME, DEFAULT_THEME_ID))
    );
    this.unsubscribeFromTheme = bridge.subscribeToProperty(
      FRONTX_SHARED_PROPERTY_THEME,
      (property) => {
        if (typeof property.value === 'string') {
          host.setAttribute('data-theme', kitThemeScopeFor(property.value));
        }
      }
    );
  }

  /**
   * Cancels the theme subscription before the base teardown. The attribute is
   * left in place on purpose: the host belongs to the shell's domain slot,
   * where the last scope is harmless.
   */
  override async unmount(container: Element | ShadowRoot): Promise<void> {
    this.unsubscribeFromTheme?.();
    this.unsubscribeFromTheme = null;
    this.portalContainer = undefined;
    return super.unmount(container);
  }

  /**
   * The base class adopts the host document's stylesheets into the shadow root;
   * the kit's tokens are not among them, and this is the hook the base class
   * documents for exactly that gap.
   *
   * These tokens compose with the base resets the same base class injects:
   * `injectBaseResets` paints `:host` with `var(--foreground)` and
   * `var(--background)` (full CSS colours since the shell's token migration),
   * and the kit declares those same names as complete colours on the same
   * `:host`, so the host paints in the kit's palette for the active theme.
   * Every kit-themed screen here still paints its own root through its
   * `.screen` rule; a screen that leaves part of the host uncovered has to
   * paint the host itself.
   */
  protected override initializeStyles(container: Element | ShadowRoot): void {
    const style = document.createElement('style');
    style.textContent = kitThemeCssForShadowRoot;
    container.appendChild(style);
  }

  /**
   * The screen itself, without the portal plumbing around it. Subclasses
   * render what mount puts on the screen; renderContent wraps it.
   */
  protected abstract renderScreen(bridge: ChildMfeBridge): ReactNode;

  /**
   * Wraps the screen in the kit's `PortalContainerProvider` with the mount
   * container as its value: a `ShadowRoot` when the lifecycle is mounted into
   * one, the element otherwise. Kit overlays resolve their popup target
   * through that provider, so every screen gets kit popups inside its own
   * shadow root with no action by the author, and an overlay's own
   * `container` prop keeps winning over the provider. With no container of
   * either kind recorded, the screen renders without the provider and the
   * kit's own default applies.
   */
  protected override renderContent(bridge: ChildMfeBridge): ReactNode {
    const screen = this.renderScreen(bridge);
    if (this.portalContainer === undefined) {
      return screen;
    }
    return createElement(PortalContainerProvider, { value: this.portalContainer }, screen);
  }
}
