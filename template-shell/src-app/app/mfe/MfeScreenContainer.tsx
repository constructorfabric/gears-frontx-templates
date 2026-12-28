// @cpt-flow:cpt-frontx-flow-request-lifecycle-query-client-lifecycle:p2

/**
 * MFE Screen Container Component
 *
 * Implements the screen domain: on first mount it starts the MFE bootstrap
 * with the registrations of the domains this shell implements (the screen
 * domain, `screenDomain.ts`, and the popup domain presented as a modal
 * extension domain, `modalDomain.ts`), so the domains and their types are
 * registered before the package records are walked, then renders the per-domain
 * `<ExtensionDomainSlot>` for the screen domain and the dialog layer that
 * holds the popup domain's slot. A shell that renders no screen container has
 * neither domain. The registry starts and stops each routed domain when its
 * slot attaches and detaches its root - this container builds no routing
 * wiring of its own. Mount/unmount actions are
 * dispatched by other components (e.g., the menu) through
 * `registry.executeActionsChain`.
 *
 * A screen that fails to load or mount (`screenLoadFailure`, reported by the
 * screen domain's mount handler) and a failed bootstrap (the boot file
 * unreachable) show the `LoadFailed` error state instead of an empty page. The
 * container also carries the page mark of the failure on its own element
 * (`screenLoadMark` below): a check run outside the page reads it from the
 * settled document. A failed screen's card waits for the release check below to answer (no card
 * renders while it is out); a failed bootstrap is not a release check and its
 * card shows at once. Its
 * Retry mounts the failed screen again with the failed action's own history
 * intent, so a failed menu click still adds its entry and a mount the address
 * drove writes nothing. A failed bootstrap is not safe to repeat in the same
 * page (`bootstrapOnce.ts`), so its Retry reloads the page.
 *
 * Both slots sit inside a style gate (`MfeStyleGate.tsx`, `mfeStyleWatch.ts`):
 * a mounted fragment stays hidden, and takes no pointer, until every
 * stylesheet in its shadow root is applied, so it is never painted without
 * its styles. A stylesheet that fails or does not arrive in time shows
 * `LoadFailed` in the slot's place.
 *
 * When the bootstrap has settled and the address names no screen, the first
 * item of the menu is opened in the address's place (`defaultScreen.ts`), with
 * the `replace` history intent, so the visit gains no history entry. A deep
 * link always wins over it.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { useFrontX } from '@gears-frontx/react';
import { ExtensionDomainSlot, type MfeRegistry } from '@gears-frontx/react/mfe';
import { bootstrapOnce } from './bootstrapOnce';
import { registerScreenDomain } from './screenDomain';
import {
  modalState,
  registerModalDomain,
  type ModalExtensionPresentation,
  type RegistryModalExtension,
} from './modalDomain';
import { markModalSlotAttached, markModalSlotDetached } from './modalSlotAttached';
import { useShellWord } from '@/app/i18n/useShellWord';
import { useLoadFailedText, useNewVersionText, type LoadFailedProps } from './loadFailedText';
import { screenLoadFailure, useScreenLoadFailure, type ScreenLoadFailure } from './screenLoadFailure';
import { SCREEN_LOAD_STAGE_MESSAGE } from './screenLoadStage';
import {
  cancelReleaseCheck,
  checkReleaseAfterLoadFailure,
  navigateLoadingDocument,
  screenTargetUrl,
} from './releaseRecovery';
import { addressScreenEntry, firstScreenId, type RegistryScreenExtension } from './defaultScreen';
import { screenState } from './screenState';
import { MfeStyleGate } from './MfeStyleGate';
import { MFE_STYLES_APPLIED, MFE_STYLES_ATTRIBUTE } from './mfeStyleWatch';
import { FRONTX_SCREEN_DOMAIN, screenDomain, popupDomain } from '../../../src/index';
import { FRONTX_ACTION_MOUNT_EXT, FRONTX_ACTION_UNMOUNT_EXT } from '@gears-frontx/gts-plugin';
import styles from './MfeScreenContainer.module.css';

/**
 * Whether an element is a style gate whose stylesheets are not applied yet
 * (`MfeStyleGate.tsx`): the gate element carries the gate attribute from its
 * first commit, and the watch writes the applied mark on it when the slot's
 * stylesheets are in. While the mark is missing the gate hides what it holds,
 * but the content is not `inert`: it stays focusable, so the layer's Tab
 * handling and its tab-stop walk keep the closed gate out.
 */
function isClosedStyleGate(element: Element): boolean {
  return (
    element.hasAttribute('data-mfe-style-gate') &&
    element.getAttribute(MFE_STYLES_ATTRIBUTE) !== MFE_STYLES_APPLIED
  );
}

/** The closed style gates under `root`, if any. */
function closedGateIn(root: ParentNode): Element | null {
  return (
    Array.from(root.querySelectorAll('[data-mfe-style-gate]')).find(isClosedStyleGate) ?? null
  );
}

/**
 * The error state without a UI kit, for projects created without one. The
 * page's one level-one heading is the header's, so the title is level two.
 */
function PlainLoadFailed({ onRetry, reason }: LoadFailedProps) {
  const text = useLoadFailedText(reason);
  return (
    <div role="alert">
      <h2>{text.title}</h2>
      <p>{text.description}</p>
      <button type="button" onClick={onRetry}>
        {text.retry}
      </button>
    </div>
  );
}

/**
 * The card the release recovery offers when the site was released and the
 * tab is not reloading itself (`releaseRecovery.ts`): the visit is told a new
 * version is available and gets the control that fetches it. The control
 * navigates onto the requested screen's address, loading a document
 * (`navigateLoadingDocument` there); it reads and writes no latch, so
 * the click works however many detections came before it. Rendered without a
 * UI kit, like `PlainLoadFailed` above, with the same English fallbacks
 * (`loadFailedText.ts`).
 */
function PlainNewVersion({ onReload }: { onReload: () => void }) {
  const text = useNewVersionText();
  return (
    <div role="alert">
      <h2>{text.title}</h2>
      <button type="button" onClick={onReload}>
        {text.reload}
      </button>
    </div>
  );
}

/**
 * How long the container waits, once the check has answered that the page is
 * reloading itself for the new release, before it concludes the navigation
 * did not happen - a `beforeunload` prompt the visitor cancelled, a blocked
 * navigation - and puts the new-version card up for that same failure.
 */
const RELOAD_GRACE_MS = 3000;

export interface MfeScreenContainerProps {
  /** The error state a failed screen or bootstrap shows; `App.tsx` passes the UI Kit one (`ScreenLoadFailed`). */
  LoadFailed?: ComponentType<LoadFailedProps>;
  /**
   * The card the release recovery offers when the site was released and the
   * tab is not reloading itself (`releaseRecovery.ts`); `App.tsx` passes the
   * UI Kit one (`ScreenNewVersion`), so a kit-styled app gets its styled card
   * and not the plain one below.
   */
  NewVersion?: ComponentType<{ onReload: () => void }>;
}

/**
 * The attributes a check run outside the page reads to learn that a screen
 * could not be shown, and why as far as the shell says on the page: which
 * stage failed (`data-frontx-screen-load-stage`), the fixed text of that
 * stage (`data-frontx-screen-load-message`) and the extension id when the
 * failure names one (`data-frontx-screen-load-failed`, empty when it does
 * not). They carry no error text: an error may hold an address with a secret
 * or application data, so it goes to the console only. A mount failure marks
 * the container from the moment it is reported, before the release check
 * answers (the check delays the card, not the mark), and the mark goes when
 * the failure is cleared (a Retry, a newer mount, a history step). A failed
 * bootstrap marks it too, with an empty id; it wins over a mount failure,
 * whose card it also replaces.
 */
function screenLoadMark(
  bootstrapFailed: boolean,
  loadFailure: ScreenLoadFailure | undefined,
): Record<string, string> | undefined {
  if (bootstrapFailed) {
    return {
      'data-frontx-screen-load-failed': '',
      'data-frontx-screen-load-stage': 'bootstrap',
      'data-frontx-screen-load-message': SCREEN_LOAD_STAGE_MESSAGE.bootstrap,
    };
  }
  if (!loadFailure) return undefined;
  return {
    'data-frontx-screen-load-failed': loadFailure.extensionId,
    'data-frontx-screen-load-stage': 'mount',
    'data-frontx-screen-load-message': SCREEN_LOAD_STAGE_MESSAGE.mount,
  };
}

/**
 * Reads a mounted modal's presentation off the registry. The derived modal
 * type (`modalDomain.ts`) requires `size` and `cancelable`, so an admitted
 * modal carries both; the layer's fallbacks (medium, not closable from the
 * UI) only keep it consistent if the registry cannot answer for the mounted
 * id.
 */
function readModalPresentation(registry: MfeRegistry, extensionId: string): ModalExtensionPresentation | undefined {
  const extensions = registry.getExtensionsForDomain(popupDomain.id) as RegistryModalExtension[];
  return extensions.find((candidate) => candidate.id === extensionId)?.presentation;
}

/**
 * The close button's words, from the shell namespace (`app/i18n/shell`): the
 * button is the shell's own chrome around the modal, not the modal
 * extension's, so it is translated with the rest of the shell's words and
 * carries the plain English word until that dictionary has loaded.
 */
const MODAL_CLOSE_KEY = 'shell:modal.close';
const MODAL_CLOSE_TEXT = 'Close';

/**
 * Whether Tab can actually stop at `element`: a non-negative `tabIndex`, not
 * disabled, not an `<input type="hidden">`, and rendered. Rendered is
 * `checkVisibility()` where the browser has it (which also catches
 * `visibility: hidden`), else a box on the page whose computed visibility is
 * neither `hidden` nor `collapse`: an element under `display: none` has no
 * client rects, and one that is `visibility: hidden` keeps its box.
 */
function isTabStop(element: HTMLElement): boolean {
  if (element.tabIndex < 0) return false;
  if ((element as HTMLElement & { disabled?: boolean }).disabled) return false;
  if (element instanceof HTMLInputElement && element.type === 'hidden') return false;
  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true });
  }
  const visibility = getComputedStyle(element).visibility;
  if (visibility === 'hidden' || visibility === 'collapse') return false;
  return element.getClientRects().length > 0;
}

/**
 * The elements under `root` that Tab stops at, in document order, including
 * the ones inside open shadow roots: a host with a shadow root is walked
 * through that root. Subtrees under `hidden` or `inert` are skipped, and so
 * is every subtree inside a style gate that is not applied: while the gate is
 * closed its content is hidden (`MfeStyleGate.tsx`), so none of it is a Tab
 * stop of the layer, however focusable it stays for the fragment's own sake.
 * Positive `tabindex` values are taken in document order.
 */
function collectTabbable(root: Element): HTMLElement[] {
  const found: HTMLElement[] = [];
  const visit = (parent: Element | ShadowRoot) => {
    for (const child of Array.from(parent.children)) {
      if (child.hasAttribute('hidden') || child.hasAttribute('inert')) continue;
      if (isClosedStyleGate(child)) continue;
      if (child instanceof HTMLElement && isTabStop(child)) found.push(child);
      visit(child.shadowRoot ?? child);
    }
  };
  visit(root);
  return found;
}

/** The focused element, read through open shadow roots down to the innermost one. */
function deepActiveElement(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** The node itself, or the shadow host in the document that contains it. */
function hostInDocument(node: Node): Node {
  let current = node;
  for (let root = current.getRootNode(); root instanceof ShadowRoot; root = current.getRootNode()) {
    current = root.host;
  }
  return current;
}

/**
 * The dialog layer of the popup domain: the presentation the shell puts
 * around the domain's slot (`modalDomain.ts`). It always renders the slot, so
 * the routed domain is started and can be mounted into whatever the layer
 * shows; what follows the mount is the layer itself. A mounted modal opens
 * the layer as a dialog (`role="dialog"`, `aria-modal`): presentation size
 * `full` covers the whole viewport, `medium` centres a panel over a backdrop
 * of the app behind it. A cancelable modal also renders a close button and
 * answers Escape, both by sending `unmount_ext` for the mounted extension; a
 * non-cancelable one renders neither. Focus that leaves the layer is brought
 * back into it, and Tab and Shift+Tab wrap between its first and last
 * controls, through the shadow root the modal renders into. While the slot's
 * style gate is closed, the wrap runs over the panel and the visible controls
 * outside the gate (the close button, the error card's Retry): the gate's
 * content is hidden but focusable, so the browser's own Tab move would land
 * in it.
 *
 * The layer renders through a portal into `document.body`, not where the
 * component tree puts it: the tree mounts the container inside the layout's
 * content column, and that column is `inert` while the narrow menu overlays
 * it (`layout/Layout.tsx`), which would keep a modal that opens beside the
 * menu out of the accessibility tree, its panel off focus, and taps going
 * through to the menu. The body is inside the theme scope: the tokens the
 * layer paints with are declared on `:root` and `[data-theme]` (the kit's
 * `theme.css`, and the registry's own sheet at `:root:root`), so they inherit
 * into it, and every rule the layer's CSS module carries travels with the
 * classes. The focus handling is document-level, so it needs no change.
 */
function ModalExtensionLayer({
  registry,
  LoadFailed,
}: {
  registry: MfeRegistry;
  LoadFailed: ComponentType<LoadFailedProps>;
}) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const mountedId = useSyncExternalStore(modalState.subscribe, modalState.getSnapshot);
  const presentation = mountedId ? readModalPresentation(registry, mountedId) : undefined;
  const open = mountedId !== undefined;
  const size = presentation?.size ?? 'medium';
  const cancelable = presentation?.cancelable ?? false;
  const closeLabel = useShellWord(MODAL_CLOSE_KEY, MODAL_CLOSE_TEXT);

  const unmountMountedModal = useCallback(() => {
    if (!mountedId) return;
    registry.executeActionsChain({
      action: {
        type: FRONTX_ACTION_UNMOUNT_EXT,
        target: popupDomain.id,
        payload: { subject: mountedId },
      },
    });
  }, [registry, mountedId]);

  // Escape closes a cancelable modal, with the same action a close button
  // sends. An Escape a control inside the modal has already handled and
  // prevented does not close it. A non-cancelable modal registers no listener
  // at all: Escape does nothing for it.
  useEffect(() => {
    if (!open || !cancelable) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) unmountMountedModal();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, cancelable, unmountMountedModal]);

  // The modal takes focus when it opens and keeps it: focus that lands
  // outside the layer is brought back to the panel, so keyboard focus cannot
  // reach the app the modal covers. On close, focus returns to where it was.
  useEffect(() => {
    if (!open) return;
    const layer = layerRef.current;
    const panel = panelRef.current;
    if (!layer || !panel) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.focus();
    const keepFocusInside = (event: FocusEvent) => {
      if (event.target instanceof Node && !layer.contains(event.target)) {
        panel.focus();
      }
    };
    // Tab and Shift+Tab wrap inside the layer. Without this, Tab past the last
    // control moves focus to the browser's own UI, which raises no `focusin`
    // in the document and so escapes the check above, and Shift+Tab from the
    // first control lands outside and is sent to the panel, not to the last
    // control. The modal renders inside a shadow root, so the controls are
    // collected through open shadow roots and the focused one is read through
    // them too.
    const wrapTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const tabbable = collectTabbable(layer);
      const first = tabbable[0];
      const last = tabbable[tabbable.length - 1];
      const active = deepActiveElement();
      const inside = active instanceof Node && layer.contains(hostInDocument(active));

      // While a style gate of the layer is closed, its content is hidden but
      // not `inert` (`MfeStyleGate.tsx`), so the walk above no longer bounds
      // the browser's own move: from the last control, from the panel, or from
      // focus preserved inside the closed gate (a mounted fragment's own focus
      // survives the close), a native Tab would land in that hidden content or
      // leave the layer. Every move is then decided here, over the allowed
      // visible controls of the modal - the panel, then the walk's tab stops
      // (the close button, and the error card's Retry when a stylesheet
      // failed: the card sits beside the gate, not in it), in document order,
      // wrapping - and the native default is prevented, so no Tab reaches a
      // hidden control. Focus events are not touched: focus that a fragment
      // sets inside the closed gate stays where it was put.
      if (closedGateIn(layer) !== null) {
        const controls: HTMLElement[] = [panel, ...tabbable];
        const current = active instanceof HTMLElement ? controls.indexOf(active) : -1;
        const next =
          current < 0
            ? // Focus sits outside the allowed controls: in the hidden content
              // of the closed gate, or outside the layer. The move goes to the
              // end of the allowed run the hidden content follows: the gate is
              // the panel's last content, so Tab wraps to the first control
              // and Shift+Tab steps back to the last one.
              controls[event.shiftKey ? controls.length - 1 : 0]
            : controls[(current + (event.shiftKey ? -1 : 1) + controls.length) % controls.length];
        event.preventDefault();
        next.focus();
        return;
      }

      if (!first || !last) {
        event.preventDefault();
        panel.focus();
      } else if (event.shiftKey && (!inside || active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || active === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('focusin', keepFocusInside, true);
    document.addEventListener('keydown', wrapTab, true);
    return () => {
      document.removeEventListener('focusin', keepFocusInside, true);
      document.removeEventListener('keydown', wrapTab, true);
      // This passive cleanup runs after the commit that switched the layer to
      // `display: none`, and by then the browser may already have moved focus
      // to the body while fixing up the hidden panel. Focus still returns to
      // where it was in that case.
      const active = document.activeElement;
      if (!active || active === document.body || layer.contains(active)) {
        previous?.focus();
      }
    };
  }, [open]);

  const sizeClassName = size === 'full' ? styles.modalFull : styles.modalMedium;
  const layerClassName = [styles.modalLayer, open ? sizeClassName : styles.modalLayerClosed].join(' ');

  return createPortal(
    <div
      ref={layerRef}
      className={layerClassName}
      data-modal-layer=""
      data-modal-open={open ? 'true' : 'false'}
      role={open ? 'dialog' : undefined}
      aria-modal={open || undefined}
      aria-label={open ? presentation?.label : undefined}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={size === 'full' ? styles.modalPanelFull : styles.modalPanelMedium}
      >
        {open && cancelable ? (
          <button
            type="button"
            className={styles.modalClose}
            onClick={unmountMountedModal}
          >
            {closeLabel}
          </button>
        ) : null}
        {/* The style gate keeps the modal hidden until its stylesheets are
            applied (`MfeStyleGate.tsx`); no ancestor of the panel is made
            `inert`, so the panel keeps taking focus. */}
        {/* The slot reports its root to `modalSlotAttached`: a `mount_ext` into
            the popup domain sent before this attach fails with "no root
            attached for domain" (the sign-in chain's live walk, issue 112), so
            its senders wait for the signal instead. */}
        <MfeStyleGate LoadFailed={LoadFailed} variant="modal">
          <ExtensionDomainSlot
            registry={registry}
            domainId={popupDomain.id}
            className={styles.modalSlot}
            onAttached={markModalSlotAttached}
            onDetached={markModalSlotDetached}
          />
        </MfeStyleGate>
      </div>
    </div>,
    // Outside the layout's content column, which the narrow menu makes inert
    // (the doc comment above); the body is inside the theme scope.
    document.body,
  );
}

export function MfeScreenContainer({
  LoadFailed = PlainLoadFailed,
  NewVersion = PlainNewVersion,
}: MfeScreenContainerProps = {}) {
  const app = useFrontX();
  const [bootstrapped, setBootstrapped] = useState(false);
  const [bootstrapFailed, setBootstrapFailed] = useState(false);
  const loadFailure = useScreenLoadFailure();
  // Whether the address named a screen when the bootstrap settled. Read at the
  // settle, before the flip below renders the slot: once the slot starts the
  // routed domain, the router's page-load step has already cleared every entry
  // from the address, so this is the last moment a deep link can still be seen
  // in it. The default screen defers to what was recorded here.
  const addressNamedScreen = useRef(false);

  useEffect(() => {
    let cancelled = false;
    bootstrapOnce(app, [registerScreenDomain, registerModalDomain])
      .then(() => {
        if (cancelled) return;
        addressNamedScreen.current = addressScreenEntry() !== undefined;
        setBootstrapped(true);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('[MFE Bootstrap] Failed to bootstrap MFE:', error);
        setBootstrapFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [app]);

  // The default screen. Runs once the bootstrap has settled and the slot is
  // rendered, so the screen domain is started and the mount writes the address
  // itself. An address that named no screen has opened nothing at this point:
  // mount the menu's first screen, with the `replace` history intent, so the
  // visit gains no history entry and the address reads as if that screen had
  // been opened all along. A deep link recorded at the settle wins over it,
  // and so does a screen that is already mounted or arriving. No screens
  // registered means there is nothing to select and nothing is sent; a failed
  // bootstrap never reaches this effect, since `bootstrapped` stays down.
  useEffect(() => {
    if (!bootstrapped) return;
    if (addressNamedScreen.current) return;
    if (screenState.getSnapshot() !== undefined) return;
    const registry = app.mfeRegistry;
    if (!registry) return;
    const first = firstScreenId(
      registry.getExtensionsForDomain(FRONTX_SCREEN_DOMAIN) as RegistryScreenExtension[],
    );
    if (!first) return;
    registry.executeActionsChain({
      action: {
        type: FRONTX_ACTION_MOUNT_EXT,
        target: FRONTX_SCREEN_DOMAIN,
        payload: { subject: first, history: 'replace' },
      },
    });
  }, [app, bootstrapped]);

  // A history step (back, forward) leaves the failed navigation behind, so its
  // error state and Retry go with it, and so does the report of a mount still
  // loading for it; whatever the new address names mounts and reports on its
  // own.
  useEffect(() => {
    // In the capture phase, so the new visit starts before the router's own
    // `popstate` listener (bubble phase) mounts whatever the new address names.
    const leave = () => screenLoadFailure.leave();
    window.addEventListener('popstate', leave, { capture: true });
    return () => window.removeEventListener('popstate', leave, { capture: true });
  }, []);

  const retryScreen = () => {
    if (!loadFailure) return;
    const { extensionId, history } = loadFailure;
    screenLoadFailure.clear();
    app.mfeRegistry?.executeActionsChain({
      action: {
        type: FRONTX_ACTION_MOUNT_EXT,
        target: FRONTX_SCREEN_DOMAIN,
        payload: { subject: extensionId, history },
      },
    });
  };

  // The release recovery (`releaseRecovery.ts`): once a screen's load has
  // failed terminally, the shell asks the published list whether the site was
  // released. While the check for this failure is still out, no card renders
  // at all, so the visit never sees a card the answer would replace; the
  // wait is bounded by the check's own time limit (`CHECK_TIMEOUT_MS` there,
  // 5 s, which resolves 'unchanged'). Three pieces of state carry the answer
  // to the render: the page is reloading itself for the new release (no card
  // while it lasts; the grace timer below puts the new-version card up when
  // the navigation does not happen), a new version is available without a
  // reload (the alternative card below), and which failure the answer was
  // given for. The check's outcomes are the module's
  // (`ReleaseRecoveryOutcome`); no value is added to any state union here.
  const [reloadingForRelease, setReloadingForRelease] = useState(false);
  const [newVersionAvailable, setNewVersionAvailable] = useState(false);
  const newVersionUrl = useRef<string | undefined>(undefined);
  // Which failure the two flags above answer. The flags are reset at render,
  // not in the effect body: a synchronous reset there both costs a flash of
  // the stale answer and is lint-banned (`react-hooks/set-state-in-effect`).
  // A new failure renders before any effect runs, so the flags carry the
  // previous failure's answer into that first render; comparing the identity
  // of the failure the answer was given for turns them off for every failure
  // they do not belong to, without a state write.
  const [releaseAnswerFor, setReleaseAnswerFor] = useState<ScreenLoadFailure | undefined>(undefined);

  useEffect(() => {
    if (!loadFailure) return;
    // The address of the screen the visitor asked for, built from the failed
    // extension. A failed mount has left the address at the bare base, so the
    // live address alone names no screen; when even the failed extension's
    // route cannot be derived, the reload falls back to it and opens the boot
    // screen.
    const targetUrl = screenTargetUrl(loadFailure.extensionId) ?? window.location.href;
    let cancelled = false;
    // The grace timer of a 'reloading' answer, cleared in the cleanup below:
    // when it fires and the failure is still this one, the navigation the
    // check asked for did not happen, and the new-version card goes up for
    // the same target address.
    let reloadGrace: ReturnType<typeof setTimeout> | undefined;
    checkReleaseAfterLoadFailure({ targetUrl }).then((outcome) => {
      if (cancelled) return;
      // Both flags are written on every answer, so an earlier failure's
      // answer never carries over to this one.
      if (outcome === 'new-version') newVersionUrl.current = targetUrl;
      setReloadingForRelease(outcome === 'reloading');
      setNewVersionAvailable(outcome === 'new-version');
      setReleaseAnswerFor(loadFailure);
      if (outcome === 'reloading') {
        // A timer callback is not the effect body, so the state writes here
        // are allowed (`react-hooks/set-state-in-effect`).
        reloadGrace = setTimeout(() => {
          newVersionUrl.current = targetUrl;
          setReloadingForRelease(false);
          setNewVersionAvailable(true);
        }, RELOAD_GRACE_MS);
      }
    });
    return () => {
      cancelled = true;
      if (reloadGrace !== undefined) clearTimeout(reloadGrace);
      // The failure is gone (a new mount cleared it, Back, a Retry that
      // succeeded) while the check may still run: supersede it, so a changed
      // list cannot reload the tab onto the screen the visitor left.
      cancelReleaseCheck(targetUrl);
    };
  }, [loadFailure]);

  // The two flags hold the answer for the failure they were given for only;
  // every other failure (each report is a fresh object, so a Retry that fails
  // again is a new one) and no failure at all see both off, the way the
  // effect's own reset used to.
  const releaseAnswerCurrent = releaseAnswerFor !== undefined && releaseAnswerFor === loadFailure;
  const reloadingForThisFailure = reloadingForRelease && releaseAnswerCurrent;
  const newVersionForThisFailure = newVersionAvailable && releaseAnswerCurrent;

  // The alternative card's control: it fetches the new release at the
  // requested screen's address, and reads and writes no latch
  // (`releaseRecovery.ts`). The navigation loads a document even when the
  // target is the current address apart from its fragment, where an assign
  // would only move the fragment.
  const reloadToNewVersion = () => {
    if (newVersionUrl.current !== undefined) navigateLoadingDocument(newVersionUrl.current, 'assign');
  };

  // One error state at a time, and none while the release check for this
  // failure is still out: a card shown before the answer would only be
  // replaced by the answer's own card. A failed bootstrap is not a release
  // check, so its card shows at once.
  const cardAnswered = bootstrapFailed || releaseAnswerCurrent;
  let retryFailed: (() => void) | undefined;
  if (bootstrapFailed) retryFailed = () => window.location.reload();
  else if (loadFailure) retryFailed = retryScreen;

  return (
    <>
      <div className={styles.container} data-mfe-screen-container {...screenLoadMark(bootstrapFailed, loadFailure)}>
        {retryFailed && cardAnswered && !reloadingForThisFailure ? (
          <div className={styles.errorState}>
            {newVersionForThisFailure ? (
              <NewVersion onReload={reloadToNewVersion} />
            ) : (
              <LoadFailed onRetry={retryFailed} />
            )}
          </div>
        ) : null}
        {bootstrapped && app.mfeRegistry ? (
          // A mounted screen stays hidden until its stylesheets are applied
          // (`MfeStyleGate.tsx`); the slot stays the host's parent.
          <MfeStyleGate LoadFailed={LoadFailed} variant="screen">
            <ExtensionDomainSlot
              registry={app.mfeRegistry}
              domainId={screenDomain.id}
              className={styles.slot}
            />
          </MfeStyleGate>
        ) : null}
      </div>
      {bootstrapped && app.mfeRegistry ? (
        <ModalExtensionLayer registry={app.mfeRegistry} LoadFailed={LoadFailed} />
      ) : null}
    </>
  );
}
