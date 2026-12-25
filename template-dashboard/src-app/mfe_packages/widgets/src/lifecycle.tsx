import { Component, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { ActionHandler, ChildMfeBridge, MfeEntryLifecycle, MfeMountContext } from '@gears-frontx/mfes';
import kitThemeCss from '@gears-frontx/ui-kit/theme.css?inline';
import {
  intlLocaleOf,
  kitScopeOf,
  LANGUAGE_PROPERTY_ID,
  OVERLAY_CONTAINER_PROPERTY_ID,
  PICK_MARK_ACTION_ID,
  RENDER_WIDGET_ACTION_ID,
  THEME_PROPERTY_ID,
  WIDGET_TEXTS_PROPERTY_ID,
  WIDGETS_DOMAIN_ID,
  type MarkPick,
  type OverlayContainerValue,
  type RenderWidgetPayload,
  type WidgetTexts,
  type WidgetTextsByLanguage,
  type WidgetTextsValue,
} from '@gears-frontx/frontx-dashboard-root/contract';

import { DEFAULT_WIDGET_TEXTS, WidgetCannotBeShown } from './states';
import { resolveTexts } from './texts';
import styles from './widgets.module.css';

// A custom bundle imports `createWidgetLifecycle` from this entry; the package root would bring every catalog widget.
export { textsOf } from './texts';

/*
 * The MFE lifecycle every catalog widget entry shares (widget contract
 * FEATURE, "Entry declaration" and "Widget-author obligations"): it mounts the
 * widget into the shadow root the registry gives it, registers the
 * `render_widget` handler before `mount` resolves, follows the theme and
 * language shared properties, and resolves each `render_widget` as soon as it
 * holds the payload, before drawing.
 */

/** What a widget renderer gets besides its payload. */
export interface WidgetContext {
  /** The host language. */
  locale: string;
  /**
   * The words the widget draws or speaks, in the language `locale` names: the product's table for the nearest tag
   * it has, then the product's own `en` words, then the built-in English, key by key. A custom widget with words of
   * its own resolves them from its own table with `textsOf` instead.
   */
  texts: WidgetTexts;
  /**
   * The element kit overlays (Dialog, Tooltip, Select, Popover, DropdownMenu)
   * open in, carrying the kit theme scope and the language. Without a host
   * overlay container it sits inside this widget's shadow root; with one, in a
   * shadow root of its own inside the host's element, whose sheets follow this
   * widget's own while the widget is mounted. Either way the overlay keeps the
   * widget's styles.
   */
  container: HTMLElement | null;
  /**
   * Sends the host's `pick_mark` action to the widgets domain with one mark pick, for a widget whose render carries
   * `drill_down: "host"`; the payload carries the mark's `row`, its `series` when the widget knows one, and as
   * `values` that row of the widget's values table, calculated columns included, and names this extension and its role
   * as the sender. `undefined` when the extension id or the role is not known (a direct mount outside the runtime, or
   * no `render_widget` yet), so a renderer draws no host-picking mark then.
   */
  pickMark?: (pick: Pick<MarkPick, 'row' | 'series' | 'values'>) => void;
}

export type WidgetRenderer = (payload: RenderWidgetPayload, context: WidgetContext) => ReactNode;

/**
 * The kit's design tokens, for this widget's shadow root: document styles stop
 * at the shadow boundary, and a widget bundle cannot assume which host page
 * loads it. The kit declares its base tokens on `:root`, which matches nothing
 * inside a shadow root, so they move to `:host`; the light and dark blocks
 * already match the widget root's `data-theme`. The widget's own CSS and the
 * kit component CSS it uses come with its bundle: the FrontX MF handler puts
 * the entry's stylesheets into the same shadow root.
 */
const KIT_TOKENS = kitThemeCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/:root\b((?:\[[^\]]*\]|:not\([^()]*\))*)/g, (_match, tail: string) => (tail ? `:host(${tail})` : ':host'));

class Store<T> {
  private value: T;
  private readonly listeners = new Set<() => void>();
  constructor(value: T) {
    this.value = value;
  }
  get = () => this.value;
  set(value: T) {
    this.value = value;
    for (const listener of this.listeners) listener();
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

/**
 * Contains a widget that throws while drawing: its area shows the widget's own cannot-be-shown state and the
 * cell frame stays (widget contract FEATURE, widget-author obligations). A new payload draws again.
 */
class DrawingBoundary extends Component<{ payload: unknown; texts: WidgetTexts; children: ReactNode }, { failed: string | null; payload?: unknown }> {
  state: { failed: string | null; payload?: unknown } = { failed: null };
  // The text is taken once, safely: any thrown value, undefined or one whose toString throws, still shows the state.
  static getDerivedStateFromError(failed: unknown) {
    let text = 'unprintable error';
    try {
      text = String(failed);
    } catch {
      // Kept as unprintable.
    }
    return { failed: text };
  }
  static getDerivedStateFromProps(props: { payload: unknown }, state: { payload?: unknown }) {
    return props.payload === state.payload ? null : { failed: null, payload: props.payload };
  }
  render() {
    if (this.state.failed !== null) return <WidgetCannotBeShown texts={this.props.texts} problem={`drawing failed: ${this.state.failed}`} />;
    return this.props.children;
  }
}

/** Calls the renderer inside the boundary, so a renderer that throws on its payload is contained as well. */
function Drawn({ render, payload, context }: { render: WidgetRenderer; payload: RenderWidgetPayload; context: WidgetContext }) {
  return <>{render(payload, context)}</>;
}

/**
 * The host's overlay container as the shared property carries it: the `element` of the holder the root publishes
 * (`OverlayContainerValue` in the contract), when it is an element of the widget's own document, or none for anything
 * else (a bare element, an element of another document, a holder whose `element` or a check of it throws). The shape is read, not the
 * holder's class: the root's class is not this bundle's.
 */
const elementOf = (value: unknown, own: Document): HTMLElement | null => {
  // Every read is inside the try: a proxy can throw on the field, on the check of its prototype or on its document.
  try {
    const element = typeof value === 'object' && value !== null ? (value as Partial<OverlayContainerValue>).element : null;
    return element instanceof HTMLElement && element.ownerDocument === own ? element : null;
  } catch {
    return null;
  }
};

/**
 * The product's words as the shared property carries them: the `table` of the holder the root publishes
 * (`WidgetTextsValue` in the contract), or none for anything else (a bare table, a holder whose `table` throws or
 * holds something else). The shape is read, not the holder's class: the root's class is not this bundle's.
 */
const tableOf = (value: unknown): WidgetTextsByLanguage => {
  // Every read is inside the try: a proxy can throw on the field or on the check of its kind.
  try {
    const table = typeof value === 'object' && value !== null ? (value as Partial<WidgetTextsValue>).table : undefined;
    return typeof table === 'object' && table !== null ? (table as WidgetTextsByLanguage) : {};
  } catch {
    return {};
  }
};

/** The direct children of the widget root whose copy the overlay layer keeps: its stylesheets. */
const OVERLAY_SHEET_SELECTOR = 'style, link[rel="stylesheet"]';

/**
 * A shadow root inside the host's overlay container for this widget's overlays, or null without a container. It
 * copies the stylesheets of the widget's own shadow root (the kit tokens, the kit component CSS and the widget CSS
 * the bundle brings), so an overlay drawn there is styled as inside the widget, and the page's styles stay out.
 * The copies follow the widget's own sheets while the widget is mounted: a sheet that arrives or leaves takes its
 * copy with it, and a sheet whose text or attributes change gets a new copy, so no copy outlives its original. What
 * is not followed, as before: the list of `adoptedStyleSheets`, which is taken once, and the rules a sheet adds
 * with `insertRule` after it is copied. The layer is removed when the widget unmounts or the host names another
 * container.
 */
function useOverlayRoot(outside: HTMLElement | null, styled: Element | ShadowRoot): ShadowRoot | null {
  const [overlayRoot, setOverlayRoot] = useState<ShadowRoot | null>(null);
  useLayoutEffect(() => {
    if (!outside) return setOverlayRoot(null);
    // The container's own document makes the host, whatever guard picked the container.
    const host = outside.ownerDocument.createElement('div');
    host.dataset.widgetOverlays = '';
    const shadow = host.attachShadow({ mode: 'open' });
    if ('adoptedStyleSheets' in styled) shadow.adoptedStyleSheets = [...styled.adoptedStyleSheets];
    // The layer's copy of each sheet, by that sheet.
    const copies = new Map<Element, Element>();
    // Brings the copies to the sheets the root holds now. The state is read from the root, not from the records one
    // by one: a sheet can change and leave in one task, and then the records and the state differ. The copy of an
    // unchanged original stays the same node and is not moved: inserting a link again loads it again, and an open
    // overlay would lose its styles until it does.
    const reconcile = () => {
      const sheets = Array.from(styled.children).filter((child) => child.matches(OVERLAY_SHEET_SELECTOR));
      for (const [sheet, copy] of copies) {
        if (sheets.includes(sheet)) continue;
        copy.remove();
        copies.delete(sheet);
      }
      // From the last to the first, so each new copy goes right before the copy of the sheet that follows it.
      let next: Element | null = null;
      for (const sheet of sheets.reverse()) {
        const held = copies.get(sheet);
        if (held?.isEqualNode(sheet)) {
          next = held;
          continue;
        }
        const copy = sheet.cloneNode(true) as Element;
        if (held) held.replaceWith(copy);
        else shadow.insertBefore(copy, next);
        copies.set(sheet, copy);
        observer.observe(sheet, { attributes: true, childList: true, characterData: true, subtree: true });
        next = copy;
      }
    };
    // One observer for the mount: it watches the direct children of the root, so it sees a sheet that arrives or
    // leaves, and each sheet itself, so it sees its attributes and its text change. Drawing the widget touches
    // neither, so it does not wake it.
    const observer = new MutationObserver(reconcile);
    // The first copies and the start of the watching are one synchronous block, and both before the layer is
    // attached, so no change of the root can fall between them.
    reconcile();
    observer.observe(styled, { childList: true });
    outside.append(host);
    setOverlayRoot(shadow);
    return () => {
      observer.disconnect();
      host.remove();
    };
  }, [outside, styled]);
  return overlayRoot;
}

function WidgetHost({
  payload,
  theme,
  language,
  widgetTexts,
  overlayContainer,
  styled,
  render,
  bridge,
  extension,
  live,
}: {
  payload: Store<RenderWidgetPayload | undefined>;
  theme: Store<string | undefined>;
  language: Store<string | undefined>;
  widgetTexts: Store<WidgetTextsByLanguage>;
  overlayContainer: Store<HTMLElement | null>;
  styled: Element | ShadowRoot;
  render: WidgetRenderer;
  bridge: ChildMfeBridge | undefined;
  extension: Store<string | undefined>;
  /** Whether the mount that drew this host is still the lifecycle's current one. */
  live: () => boolean;
}) {
  const current = useSyncExternalStore(payload.subscribe, payload.get);
  const scope = kitScopeOf(useSyncExternalStore(theme.subscribe, theme.get));
  const locale = intlLocaleOf(useSyncExternalStore(language.subscribe, language.get));
  // The words follow the language and the product's table: a new one of either resolves a new object (the same
  // language and table resolve the same one) and draws the same payload again, with no request and no new payload.
  const texts = resolveTexts(locale, useSyncExternalStore(widgetTexts.subscribe, widgetTexts.get), DEFAULT_WIDGET_TEXTS);
  const overlayRoot = useOverlayRoot(useSyncExternalStore(overlayContainer.subscribe, overlayContainer.get), styled);
  const [overlays, setOverlays] = useState<HTMLElement | null>(null);
  // Kit overlays open in this layer, in the theme scope and the language. Each overlay gets it as an explicit
  // `container`, which wins over any portal container the kit itself provides.
  const layer = <div ref={setOverlays} data-theme={scope} lang={locale} />;
  // The sender this mount stands for: the runtime hands its id at mount and the payload's role names the cell role,
  // so a pick can name the cell it comes from. The bridge hands an actions chain to the host registry while this
  // extension is mounted and a render_widget has arrived; outside that, the send does nothing.
  const sender = useSyncExternalStore(extension.subscribe, extension.get);
  const role = current?.role;
  const pickMark =
    sender === undefined || bridge === undefined || role === undefined
      ? undefined
      : (pick: Pick<MarkPick, 'row' | 'series' | 'values'>) => {
          // The frame's own liveness, read when the pick fires rather than when the frame drew: a pick of a widget
          // still drawn (a stale frame) sends nothing after the unmount, and neither does a pick function an earlier
          // mount handed out once the lifecycle mounts again, which sets the extension store anew.
          if (!live()) return;
          bridge.executeActionsChain({
            action: {
              type: PICK_MARK_ACTION_ID,
              target: WIDGETS_DOMAIN_ID,
              payload: {
                extension: sender,
                role,
                row: pick.row,
                ...(pick.series !== undefined ? { series: pick.series } : {}),
                values: pick.values,
              },
            },
          });
        };
  return (
    <div data-theme={scope} lang={locale} className={styles.widgetRoot}>
      {current ? (
        <DrawingBoundary payload={current} texts={texts}>
          <Drawn render={render} payload={current} context={{ locale, texts, container: overlays, pickMark }} />
        </DrawingBoundary>
      ) : null}
      {overlayRoot ? createPortal(layer, overlayRoot) : layer}
    </div>
  );
}

/** One lifecycle per generated extension: the entry's factory calls this for each, so no two widgets share state. */
export function createWidgetLifecycle(render: WidgetRenderer): MfeEntryLifecycle {
  const payload = new Store<RenderWidgetPayload | undefined>(undefined);
  const theme = new Store<string | undefined>(undefined);
  const language = new Store<string | undefined>(undefined);
  // The product's words by language tag, beside the stores for the theme and the language. Empty until the shared
  // property gives the holder of a table, so every widget speaks the built-in English before that.
  const widgetTexts = new Store<WidgetTextsByLanguage>({});
  const overlayContainer = new Store<HTMLElement | null>(null);
  // The generated extension id the runtime hands at mount, or undefined when the mount carries none: a `pick_mark`
  // payload names it as the sender.
  const extension = new Store<string | undefined>(undefined);
  let root: Root | undefined;
  // The bridge the handler is registered on. The FrontX MF handler keeps one lifecycle per extension id for the page's
  // life, and an extension registered again (a dashboard left and opened again) comes with a new bridge.
  let registeredOn: ChildMfeBridge | undefined;
  let unsubscribe: (() => void)[] = [];
  // The current mount's own token: the unmount and the next mount replace it, so a pick function keeps working only
  // for the mount that handed it out.
  let mounted: object | undefined;

  return {
    mount(container: Element | ShadowRoot, bridge: ChildMfeBridge, mountContext?: MfeMountContext) {
      if (registeredOn !== bridge) {
        // Once per bridge: a bridge keeps the handler across unmounts and hands it to the next mount.
        bridge.registerActionHandler(
          RENDER_WIDGET_ACTION_ID,
          // A plain handler object: the bridge only calls `handleAction`, so the widget bundle carries no FrontX runtime.
          { handleAction: async (_type, received) => payload.set(received as unknown as RenderWidgetPayload) } satisfies ActionHandler,
        );
        registeredOn = bridge;
      }
      extension.set(mountContext?.extensionId);
      theme.set(bridge.getProperty(THEME_PROPERTY_ID)?.value as string | undefined);
      language.set(bridge.getProperty(LANGUAGE_PROPERTY_ID)?.value as string | undefined);
      overlayContainer.set(elementOf(bridge.getProperty(OVERLAY_CONTAINER_PROPERTY_ID)?.value, container.ownerDocument));
      // The product's words, when the domain shares the property: an older root gives none, and the built-in English stands.
      widgetTexts.set(tableOf(bridge.getProperty(WIDGET_TEXTS_PROPERTY_ID)?.value));
      // A mount after a failed one comes with no unmount between them: drop the earlier subscriptions and React root first.
      // The earlier mount's token goes before its root, so a pick its widget makes in an effect cleanup sends nothing.
      mounted = undefined;
      for (const stop of unsubscribe) stop();
      root?.unmount();
      payload.set(undefined);
      unsubscribe = [
        bridge.subscribeToProperty(THEME_PROPERTY_ID, (property) => theme.set(property.value as string)),
        bridge.subscribeToProperty(LANGUAGE_PROPERTY_ID, (property) => language.set(property.value as string)),
        bridge.subscribeToProperty(OVERLAY_CONTAINER_PROPERTY_ID, (property) => overlayContainer.set(elementOf(property.value, container.ownerDocument))),
        bridge.subscribeToProperty(WIDGET_TEXTS_PROPERTY_ID, (property) => widgetTexts.set(tableOf(property.value))),
      ];
      // `:scope` matches nothing on a shadow root, so the root's own children are looked at instead.
      if (!Array.from(container.children).some((child) => child.matches('style[data-kit-tokens]'))) {
        const tokens = document.createElement('style');
        tokens.dataset.kitTokens = '';
        tokens.textContent = KIT_TOKENS;
        container.prepend(tokens);
      }
      const token = {};
      mounted = token;
      root = createRoot(container);
      root.render(
        <WidgetHost payload={payload} theme={theme} language={language} widgetTexts={widgetTexts} overlayContainer={overlayContainer} styled={container} render={render} bridge={bridge} extension={extension} live={() => mounted === token} />,
      );
    },
    unmount() {
      // A remount shows nothing until the root sends its next render_widget, never the last mount's payload.
      payload.set(undefined);
      extension.set(undefined);
      // Before the root goes, as in mount: a pick the widget makes in an effect cleanup sends nothing.
      mounted = undefined;
      for (const stop of unsubscribe) stop();
      unsubscribe = [];
      root?.unmount();
      root = undefined;
      // The lifecycle lives for the page's life: it keeps no host element and none of the product's words after
      // the widget leaves. Both stores are emptied after the root is gone, so the widget is never drawn once more,
      // in the built-in English or otherwise, and a later mount reads the bridge's values again.
      overlayContainer.set(null);
      widgetTexts.set({});
    },
  };
}
