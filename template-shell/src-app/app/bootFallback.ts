/**
 * The app's side of the boot fallback (`index.html`). The inline script of
 * the page exposes `window.__bootFallback`; once the app has mounted, the
 * fallback must go away and stay away: this module calls its `dismiss()` and
 * removes the fallback's reserved `_reload` parameter from the address, so a
 * reload the visitor made from the fallback does not stay in the address the
 * app now owns. Every step is guarded: the global can be absent (a policy
 * that blocks the inline script, or an older stored page the newer app
 * bundle was served to) and none of this may ever break the boot.
 *
 * The reserved parameter is deliberately outside the router's address
 * grammar (a domain route key matches `[a-z][a-z0-9-]*`; this one starts
 * with an underscore), so the router reads it as a foreign segment and
 * leaves it alone.
 */

/** The reserved query parameter the fallback's reload link carries. */
const RELOAD_PARAM = '_reload';

/** The contract the page's inline script exposes on `window`. */
interface BootFallbackGlobal {
  show?: (detail?: string) => void;
  dismiss?: () => void;
}

/**
 * Reveal the boot fallback because the app itself failed to render
 * (`main.tsx`'s render catch): the page stays blank there, which is exactly
 * what the fallback is for. `detail` names the failure in the fallback's
 * detail line. Only reached when the render never happened, so the call to
 * `dismissBootFallback()` after a successful render was not reached either:
 * the page's script still honours a reveal. Never throws - with the global
 * absent (a policy that blocked the inline script) or broken, the blank
 * page and the console error stay as they are.
 */
export function revealBootFallback(detail?: string): void {
  try {
    const fallback = (window as unknown as { __bootFallback?: BootFallbackGlobal })
      .__bootFallback;
    fallback?.show?.(detail);
  } catch {
    // A broken or absent fallback global must never break the failure path.
  }
}

/**
 * Dismiss the boot fallback after the app has mounted: hides the fallback
 * (when the page's inline script ran) and drops the reserved `_reload`
 * parameter from the address with `history.replaceState`, keeping every
 * other parameter, the path and the fragment. Never throws - with the
 * global absent, an unreadable address or an unavailable history, the boot
 * continues as if the fallback did not exist.
 */
export function dismissBootFallback(): void {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has(RELOAD_PARAM)) {
      url.searchParams.delete(RELOAD_PARAM);
      window.history.replaceState(window.history.state, '', url.href);
    }
  } catch {
    // The address or the history is unavailable: the fallback, if any, was
    // never revealed on this address anyway.
  }
  try {
    const fallback = (window as unknown as { __bootFallback?: BootFallbackGlobal })
      .__bootFallback;
    fallback?.dismiss?.();
  } catch {
    // A broken or absent fallback global must never break the boot.
  }
}
