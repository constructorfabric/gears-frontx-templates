/**
 * Temporary workaround for constructorfabric/gears-frontx#785.
 *
 * The framework mounts and renders a screen before the stylesheet links in its
 * shadow root have loaded, so the first style of every element is computed
 * without them. When the sheets apply, kit colour transitions run from those
 * pre-stylesheet values and the first visible frames show them animating. This
 * helper turns transitions off inside one shadow root for the startup window
 * only:
 *
 * - The style below goes into the shadow root before the first render.
 * - It is removed once React's first commit has happened AND every tracked
 *   stylesheet link has fired `load` or `error`, after two nested animation
 *   frames, so a style pass with the sheets applied runs while transitions
 *   are still off.
 * - Tracked links: those already in the shadow root when the helper starts
 *   (the framework appends the screen's links just before mount), the host
 *   clones the lifecycle hands to `trackLink` before inserting them, and any
 *   stylesheet link added to the shadow root while suppression is active
 *   (which restarts the two-frame settle). A tracked link removed from the
 *   shadow root counts as settled, since it can no longer apply.
 * - Readiness is only an observed `load` or `error` event, never `link.sheet`
 *   (the sheet exists before its imports load and after an error).
 * - Known gap: a link that had already finished loading before mount fires
 *   no further event. It stays pending, and the deadline ends suppression for
 *   it. With the framework's mount path this does not occur (its links are
 *   appended in the same task as mount, and the previous mount's host clones
 *   are removed by adoption), so the deadline is the bound for any other case.
 * - A link without an `href` or with the `disabled` attribute requests nothing
 *   and never fires `load` or `error`, so it is not tracked; if its `href` is
 *   set or `disabled` removed while suppression is active, it is tracked then.
 * - Deadline: 2 seconds from insertion; on expiry the style is removed and one
 *   warning is logged, unless the commit had happened and no link was pending
 *   (only the settle frames had not run).
 * - `dispose` cancels listeners, the timer, the frames and the observer and
 *   removes the style; every callback of a disposed instance does nothing.
 *
 * Removal condition: styles are ready before the first render, including the
 * cloned host styles. Remove this file and its call site in
 * ThemeAwareReactLifecycle then.
 */

const MARKER_ATTR = 'data-frontx-initial-transition-suppression';
const SUPPRESSION_CSS = '*, *::before, *::after { transition: none !important; }';
const DEADLINE_MS = 2000;
const STYLESHEET_LINK = 'link[rel~="stylesheet"]';

export interface InitialTransitionSuppression {
  /** Starts awaiting a stylesheet link; call before the link is inserted. */
  trackLink(link: Element): void;
  /** Reports React's first commit of this mount. */
  markCommitted(): void;
  /** Cancels everything and removes the style if still present. */
  dispose(): void;
}

function forEachStylesheetLink(node: Node, visit: (link: Element) => void): void {
  if (!(node instanceof Element)) return;
  if (node.matches(STYLESHEET_LINK)) visit(node);
  node.querySelectorAll(STYLESHEET_LINK).forEach(visit);
}

export function startInitialTransitionSuppression(shadowRoot: ShadowRoot): InitialTransitionSuppression {
  const style = document.createElement('style');
  style.setAttribute(MARKER_ATTR, '');
  style.textContent = SUPPRESSION_CSS;
  shadowRoot.appendChild(style);

  const seen = new WeakSet<Element>();
  const pending = new Map<Element, () => void>();
  let committed = false;
  let done = false;
  let frame: number | null = null;

  const cancelFrames = (): void => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };

  const finish = (): void => {
    done = true;
    cancelFrames();
    clearTimeout(timer);
    observer.disconnect();
    pending.forEach((removeListeners) => removeListeners());
    pending.clear();
    style.remove();
  };

  const settleWhenReady = (): void => {
    cancelFrames();
    if (done || !committed || pending.size > 0) return;
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        frame = null;
        finish();
      });
    });
  };

  const settle = (link: Element): void => {
    const removeListeners = pending.get(link);
    if (!removeListeners) return;
    removeListeners();
    pending.delete(link);
    settleWhenReady();
  };

  const trackLink = (link: Element): void => {
    if (done || seen.has(link)) return;
    // A link with no address, or a disabled one, requests nothing and so never
    // fires load or error: it is not awaited.
    if (!link.getAttribute('href') || link.hasAttribute('disabled')) return;
    seen.add(link);
    const onSettled = (): void => settle(link);
    link.addEventListener('load', onSettled);
    link.addEventListener('error', onSettled);
    pending.set(link, () => {
      link.removeEventListener('load', onSettled);
      link.removeEventListener('error', onSettled);
    });
    cancelFrames();
  };

  const observer = new MutationObserver((records) => {
    records.forEach((record) => {
      if (record.type === 'attributes') {
        const target = record.target;
        if (target instanceof Element && target.matches(STYLESHEET_LINK) && target.getRootNode() === shadowRoot) {
          trackLink(target);
        }
        return;
      }
      record.addedNodes.forEach((node) => forEachStylesheetLink(node, trackLink));
      record.removedNodes.forEach((node) =>
        forEachStylesheetLink(node, (link) => {
          if (link.getRootNode() !== shadowRoot) settle(link);
        })
      );
    });
  });
  observer.observe(shadowRoot, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href', 'disabled'],
  });

  const timer = setTimeout(() => {
    if (done) return;
    const waitingFor = [
      committed ? null : 'the first React commit',
      pending.size > 0 ? `${pending.size} stylesheet link(s) that fired neither load nor error` : null,
    ].filter(Boolean);
    // Empty when only the two settle frames did not run (requestAnimationFrame
    // is paused in a hidden tab): nothing awaited is missing, so no warning.
    if (waitingFor.length > 0) {
      console.warn(
        `[ThemeAwareReactLifecycle] Initial transition suppression removed at its ${DEADLINE_MS} ms deadline, still waiting for ${waitingFor.join(' and ')}; colour transitions may be visible on this screen's first frames.`
      );
    }
    finish();
  }, DEADLINE_MS);

  shadowRoot.querySelectorAll(STYLESHEET_LINK).forEach(trackLink);

  return {
    trackLink,
    markCommitted: () => {
      if (committed) return;
      committed = true;
      settleWhenReady();
    },
    dispose: () => {
      if (!done) finish();
    },
  };
}
