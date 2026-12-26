// The type check runs without the node types, so the two imports of the test's own garbage collection carry their errors.
// @ts-expect-error node:v8 has no type declarations here
import v8 from 'node:v8';
// @ts-expect-error node:vm has no type declarations here
import vm from 'node:vm';
import { act, fireEvent } from '@testing-library/react';
import type { ActionHandler, ChildMfeBridge } from '@gears-frontx/mfes';
import { LANGUAGE_PROPERTY_ID, OVERLAY_CONTAINER_PROPERTY_ID, PICK_MARK_ACTION_ID, RENDER_WIDGET_ACTION_ID, THEME_PROPERTY_ID, WIDGET_TEXTS_PROPERTY_ID, WIDGETS_DOMAIN_ID } from '@gears-frontx/frontx-dashboard-root/contract';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { Popover, PopoverContent, PopoverTrigger } from '@gears-frontx/ui-kit';
import { useEffect, useRef } from 'react';

import { formatValue } from './format';
import { createWidgetLifecycle, textsOf } from './lifecycle';
import { DEFAULT_WIDGET_TEXTS, type WidgetTexts } from './states';

// The vitest config processes CSS modules only, so the kit's theme.css reaches the widget as an empty
// string here (a built widget bundle inlines the real file). The fixture keeps the :root input the
// tokens style is supposed to receive and move onto :host.
vi.mock('@gears-frontx/ui-kit/theme.css?inline', () => ({
  default: ':root { --kit-fixture-surface: white; } :root[data-theme="dark"] { --kit-fixture-surface: black; } @media (prefers-color-scheme: dark) { :root:not([data-theme=\'light\']) { --kit-fixture-surface: black; } }',
}));

// A garbage collection for the test that holds none of the product's table back: exposed on a fresh context.
v8.setFlagsFromString('--expose_gc');
const gc = vm.runInNewContext('gc') as () => void;

function mountPoint() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  return { host, shadow: host.attachShadow({ mode: 'open' }) };
}

/** A child bridge stub: shared properties start from `properties`, and `change` calls back their subscribers as the host would. */
function bridge(properties: Record<string, unknown> = {}) {
  const handlers = new Map<string, ActionHandler>();
  const subscribers = new Map<string, (property: { value: unknown }) => void>();
  const child = {
    registerActionHandler: (type: string, handler: ActionHandler) => handlers.set(type, handler),
    getProperty: (id: string) => (id in properties ? { value: properties[id] } : undefined),
    subscribeToProperty: (id: string, callback: (property: { value: unknown }) => void) => {
      subscribers.set(id, callback);
      return () => subscribers.delete(id);
    },
  } as unknown as ChildMfeBridge;
  const send = (payload: unknown) => act(async () => handlers.get(RENDER_WIDGET_ACTION_ID)!.handleAction(RENDER_WIDGET_ACTION_ID, payload as Record<string, unknown>));
  const change = (id: string, value: unknown) => act(async () => subscribers.get(id)?.({ value }));
  return { child, send, change };
}

function Boom(): never {
  throw new Error('cannot draw');
}

afterEach(() => vi.restoreAllMocks());

describe('the widget lifecycle', () => {
  it('shows the widget its own cannot-be-shown state when drawing throws, and draws again on a new payload', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const lifecycle = createWidgetLifecycle((payload) => ((payload.render as { ok?: boolean }).ok ? <output>drawn</output> : <Boom />));
    const { shadow } = mountPoint();
    const { child, send } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(shadow.textContent).toContain('This widget cannot be shown');
    await send({ render: { ok: true } });
    expect(shadow.querySelector('output')?.textContent).toBe('drawn');
  });

  it('shows nothing after a remount until the next payload', async () => {
    const lifecycle = createWidgetLifecycle((payload) => <output>{String((payload.render as { v: number }).v)}</output>);
    const { shadow } = mountPoint();
    const { child, send } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: { v: 42 } });
    expect(shadow.querySelector('output')?.textContent).toBe('42');
    await act(async () => lifecycle.unmount(shadow));
    await act(async () => lifecycle.mount(shadow, child));
    expect(shadow.querySelector('output')).toBeNull();
    await send({ render: { v: 7 } });
    expect(shadow.querySelector('output')?.textContent).toBe('7');
  });

  it('contains a renderer that throws on its payload', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const lifecycle = createWidgetLifecycle(() => {
      throw new Error('bad payload');
    });
    const { shadow } = mountPoint();
    const { child, send } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(shadow.textContent).toContain('This widget cannot be shown');
  });

  it.each([
    ['undefined', undefined],
    ['a value whose toString throws', { toString: () => { throw new Error('no text'); } }],
  ])('contains a renderer that throws %s', async (_name, thrown) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const lifecycle = createWidgetLifecycle(() => {
      throw thrown;
    });
    const { shadow } = mountPoint();
    const { child, send } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(shadow.textContent).toContain('This widget cannot be shown');
  });
});

describe('the render_widget handler across bridges', () => {
  it('registers on the new bridge when the same lifecycle mounts again, as after a dashboard is left and opened again', async () => {
    // The FrontX MF handler keeps one lifecycle per extension id; the extension registered again brings a new bridge.
    const lifecycle = createWidgetLifecycle((payload) => <output>{String((payload.render as { text?: string }).text)}</output>);
    const { shadow } = mountPoint();
    const first = bridge();
    await act(async () => lifecycle.mount(shadow, first.child));
    await first.send({ render: { text: 'first' } });
    await act(async () => lifecycle.unmount(shadow));
    const second = bridge();
    await act(async () => lifecycle.mount(shadow, second.child));
    await second.send({ render: { text: 'second' } });
    expect(shadow.textContent).toContain('second');
    await act(async () => lifecycle.unmount(shadow));
  });
});

describe('the pick_mark the widget sends', () => {
  it('hands the pick to the bridge as a pick_mark action for the widgets domain, naming the mount context extension and the payload role', async () => {
    const chains: unknown[] = [];
    const { child, send } = bridge();
    (child as ChildMfeBridge & { executeActionsChain: (chain: unknown) => void }).executeActionsChain = (chain: unknown) => {
      chains.push(chain);
    };
    const picks: Array<((pick: { row: number; series?: number; values: unknown[] }) => void) | undefined> = [];
    const lifecycle = createWidgetLifecycle((_payload, context) => {
      picks.push(context.pickMark);
      return <button type="button" onClick={() => context.pickMark?.({ row: 2, series: 1, values: ['x', 7] })}>mark</button>;
    });
    const { shadow } = mountPoint();
    await act(async () => lifecycle.mount(shadow, child, { extensionId: 'ext-9', domainId: 'domain-9' }));
    await send({ render: {}, role: 'cell' });
    fireEvent.click(shadow.querySelector('button')!);
    expect(chains).toEqual([
      {
        action: {
          type: PICK_MARK_ACTION_ID,
          target: WIDGETS_DOMAIN_ID,
          payload: { extension: 'ext-9', role: 'cell', row: 2, series: 1, values: ['x', 7] },
        },
      },
    ]);
    await act(async () => lifecycle.unmount(shadow));
    // After the unmount the bridge is the extension's own; a pick of a widget still drawn (a stale frame) sends nothing.
    const stale = shadow.querySelector('button');
    expect(stale).toBeNull();
    // The pick function the mounted render handed the widget is the frame's own: called after the widget left, it
    // sends nothing, or a stale frame could pick on the next widget's account.
    await act(async () => picks[0]?.({ row: 2, series: 1, values: ['x', 7] }));
    expect(chains).toHaveLength(1);
  });

  it('sends nothing from a pick function an earlier mount handed out, after the lifecycle mounts again', async () => {
    const chains: unknown[] = [];
    const picks: Array<((pick: { row: number; series?: number; values: unknown[] }) => void) | undefined> = [];
    const lifecycle = createWidgetLifecycle((_payload, context) => {
      picks.push(context.pickMark);
      return <output>drawn</output>;
    });
    const { shadow } = mountPoint();
    const first = bridge();
    (first.child as ChildMfeBridge & { executeActionsChain: (chain: unknown) => void }).executeActionsChain = (chain: unknown) => {
      chains.push(['first', chain]);
    };
    await act(async () => lifecycle.mount(shadow, first.child, { extensionId: 'ext-9', domainId: 'domain-9' }));
    await first.send({ render: {}, role: 'cell' });
    const kept = picks.at(-1);
    expect(kept).toBeTypeOf('function');
    await act(async () => lifecycle.unmount(shadow));
    // The FrontX MF handler keeps one lifecycle per extension id: the dashboard opened again mounts it again, with a
    // new bridge, and sets the extension id once more.
    const second = bridge();
    (second.child as ChildMfeBridge & { executeActionsChain: (chain: unknown) => void }).executeActionsChain = (chain: unknown) => {
      chains.push(['second', chain]);
    };
    await act(async () => lifecycle.mount(shadow, second.child, { extensionId: 'ext-9', domainId: 'domain-9' }));
    await second.send({ render: {}, role: 'cell' });
    // A renderer that kept the first mount's pick function sends nothing through it, on either bridge.
    await act(async () => kept?.({ row: 2, values: ['x', 7] }));
    expect(chains).toEqual([]);
    // The second mount's own pick function sends through the second bridge.
    await act(async () => picks.at(-1)?.({ row: 1, values: ['y', 3] }));
    expect(chains).toEqual([['second', { action: { type: PICK_MARK_ACTION_ID, target: WIDGETS_DOMAIN_ID, payload: { extension: 'ext-9', role: 'cell', row: 1, values: ['y', 3] } } }]]);
    await act(async () => lifecycle.unmount(shadow));
  });

  it.each([
    ['a mount again with no unmount between, as after a failed mount', 'mount'],
    ['the unmount', 'unmount'],
  ] as const)('sends nothing from a pick the widget makes in its own effect cleanup during %s', async (_name, teardown) => {
    const chains: unknown[] = [];
    // A widget that picks while React tears it down: its cleanup calls the pick function of its last render.
    function PicksOnCleanup({ pick }: { pick: ((pick: { row: number; values: unknown[] }) => void) | undefined }) {
      const latest = useRef(pick);
      latest.current = pick;
      useEffect(() => () => latest.current?.({ row: 0, values: ['x', 1] }), []);
      return <output>drawn</output>;
    }
    const lifecycle = createWidgetLifecycle((_payload, context) => <PicksOnCleanup pick={context.pickMark} />);
    const { shadow } = mountPoint();
    const first = bridge();
    (first.child as ChildMfeBridge & { executeActionsChain: (chain: unknown) => void }).executeActionsChain = (chain: unknown) => {
      chains.push(['first', chain]);
    };
    await act(async () => lifecycle.mount(shadow, first.child, { extensionId: 'ext-9', domainId: 'domain-9' }));
    await first.send({ render: {}, role: 'cell' });
    expect(shadow.querySelector('output')?.textContent).toBe('drawn');
    if (teardown === 'mount') {
      const second = bridge();
      (second.child as ChildMfeBridge & { executeActionsChain: (chain: unknown) => void }).executeActionsChain = (chain: unknown) => {
        chains.push(['second', chain]);
      };
      await act(async () => lifecycle.mount(shadow, second.child, { extensionId: 'ext-9', domainId: 'domain-9' }));
    } else {
      await act(async () => lifecycle.unmount(shadow));
    }
    // The earlier mount's widget is gone by now: a pick it makes while it leaves is no pick of the cell.
    expect(chains).toEqual([]);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('gives the widget no pick function when the mount carries no extension id, as a direct mount outside the runtime', async () => {
    const picked: unknown[] = [];
    const { child, send } = bridge();
    const lifecycle = createWidgetLifecycle((_payload, context) => {
      picked.push(context.pickMark);
      return <output>drawn</output>;
    });
    const { shadow } = mountPoint();
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {}, role: 'cell' });
    expect(picked).toEqual([undefined]);
  });
});

describe('the property subscriptions', () => {
  it('stops the earlier subscriptions when it mounts again with no unmount between, as after a failed mount', async () => {
    const stopped = vi.fn();
    const lifecycle = createWidgetLifecycle(() => null);
    const { shadow } = mountPoint();
    const { child } = bridge();
    (child as unknown as { subscribeToProperty: () => () => void }).subscribeToProperty = () => stopped;
    await act(async () => lifecycle.mount(shadow, child));
    expect(stopped).not.toHaveBeenCalled();
    await act(async () => lifecycle.mount(document.createElement('div').attachShadow({ mode: 'open' }), child));
    // The theme, the language, the overlay container and the widget texts.
    expect(stopped).toHaveBeenCalledTimes(4);
  });

  it('draws again in the new theme scope and language when they change after mount', async () => {
    const lifecycle = createWidgetLifecycle((_payload, { locale }) => <output>{formatValue(1234.5, undefined, locale)}</output>);
    const { shadow } = mountPoint();
    const { child, send, change } = bridge({ [THEME_PROPERTY_ID]: 'light', [LANGUAGE_PROPERTY_ID]: 'en' });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(shadow.querySelector('[data-theme]')?.getAttribute('data-theme')).toBe('light');
    expect(shadow.querySelector('output')?.textContent).toBe('1,234.5');
    await change(THEME_PROPERTY_ID, 'dark');
    await change(LANGUAGE_PROPERTY_ID, 'de');
    expect(shadow.querySelector('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
    expect(shadow.querySelector('output')?.textContent).toBe('1.234,5');
    await act(async () => lifecycle.unmount(shadow));
  });

  it('gives the widget en when the host language is not a BCP-47 tag, so Intl sorting and dates still work', async () => {
    const lifecycle = createWidgetLifecycle((_payload, { locale }) => <output>{new Intl.Collator(locale).compare('a', 'b')}</output>);
    const { shadow } = mountPoint();
    const { child, send } = bridge({ [LANGUAGE_PROPERTY_ID]: 'pt_BR' });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(shadow.querySelector('output')?.textContent).toBe('-1');
    await act(async () => lifecycle.unmount(shadow));
  });
});

describe('a repeated mount', () => {
  it('unmounts the earlier React root when it mounts again with no unmount between', async () => {
    const lifecycle = createWidgetLifecycle(() => null);
    const { shadow } = mountPoint();
    const { child } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    expect(shadow.querySelector('div')).not.toBeNull();
    const next = document.createElement('div').attachShadow({ mode: 'open' });
    await act(async () => lifecycle.mount(next, child));
    expect(shadow.querySelector('div')).toBeNull();
    expect(next.querySelector('div')).not.toBeNull();
    await act(async () => lifecycle.unmount(next));
  });
});

describe('a repeated mount and the last payload', () => {
  it('shows nothing from the earlier payload until the next render_widget', async () => {
    const lifecycle = createWidgetLifecycle((payload) => <output>{String((payload.render as { text?: string }).text)}</output>);
    const { shadow } = mountPoint();
    const { child, send } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: { text: 'earlier' } });
    expect(shadow.textContent).toContain('earlier');
    const next = document.createElement('div').attachShadow({ mode: 'open' });
    await act(async () => lifecycle.mount(next, child));
    expect(next.textContent).not.toContain('earlier');
    await send({ render: { text: 'later' } });
    expect(next.textContent).toContain('later');
    await act(async () => lifecycle.unmount(next));
  });
});

describe('the kit tokens style the mount adds', () => {
  it('adds exactly one style to the shadow root, as its first child', async () => {
    const lifecycle = createWidgetLifecycle(() => null);
    const { shadow } = mountPoint();
    const { child } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    const tokens = shadow.querySelectorAll('style[data-kit-tokens]');
    expect(tokens).toHaveLength(1);
    expect(shadow.firstChild).toBe(tokens[0]);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('adds no second style on a mount after an unmount', async () => {
    const lifecycle = createWidgetLifecycle(() => null);
    const { shadow } = mountPoint();
    const { child } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    await act(async () => lifecycle.unmount(shadow));
    await act(async () => lifecycle.mount(shadow, child));
    expect(shadow.querySelectorAll('style[data-kit-tokens]')).toHaveLength(1);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('declares the kit tokens on :host and never on :root', async () => {
    const lifecycle = createWidgetLifecycle(() => null);
    const { shadow } = mountPoint();
    const { child } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    const text = shadow.querySelector('style[data-kit-tokens]')?.textContent ?? '';
    expect(text).toContain(':host');
    expect(text).toContain(':host([data-theme="dark"])');
    expect(text).toContain(":host(:not([data-theme='light']))");
    expect(text).not.toContain(':root');
    await act(async () => lifecycle.unmount(shadow));
  });
});

describe('kit overlays', () => {
  it('opens a kit popup inside the widget shadow root, in its theme scope, never in the page body', async () => {
    const lifecycle = createWidgetLifecycle((_payload, { container }) => (
      <Popover defaultOpen>
        <PopoverTrigger>Details</PopoverTrigger>
        <PopoverContent container={container ?? undefined}>Popup text</PopoverContent>
      </Popover>
    ));
    const { host, shadow } = mountPoint();
    const { child, send } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    const popup = Array.from(shadow.querySelectorAll('*')).find((node) => node.textContent === 'Popup text' && node.children.length === 0);
    expect(popup).toBeTruthy();
    // The popup sits in the overlay layer, the themed last child of the themed widget root, not inline beside its
    // trigger (whose nearest themed ancestor is the widget root itself) and not in the light DOM of the page.
    const layer = popup?.closest('[data-theme]');
    const widgetRoot = shadow.querySelector('[data-theme]');
    expect(layer).toBeTruthy();
    expect(layer).not.toBe(widgetRoot);
    expect(layer?.parentElement).toBe(widgetRoot);
    expect(widgetRoot?.lastElementChild).toBe(layer);
    expect(document.body.textContent).not.toContain('Popup text');
    expect(host.textContent).toBe('');
    await act(async () => lifecycle.unmount(shadow));
  });
});

/**
 * A holder of the host's element shaped as the root publishes it: the element in a private field behind a getter. The
 * class is this file's own, as the root's class is to a widget bundle, so the widget can read its shape only.
 */
class Holder {
  readonly #element: unknown;
  constructor(element: unknown) {
    this.#element = element;
  }
  get element() {
    return this.#element;
  }
}
const holding = (element: unknown) => new Holder(element);

describe('kit overlays with a host overlay container', () => {
  const popupOf = (root: ParentNode) => Array.from(root.querySelectorAll('*')).find((node) => node.textContent === 'Popup text' && node.children.length === 0);
  const popupWidget = () =>
    createWidgetLifecycle((_payload, { container }) => (
      <Popover defaultOpen>
        <PopoverTrigger>Details</PopoverTrigger>
        <PopoverContent container={container ?? undefined}>Popup text</PopoverContent>
      </Popover>
    ));
  /** An element in the page body, removed when the test ends, whether it passes or not. */
  const pageElement = () => {
    const element = document.body.appendChild(document.createElement('div'));
    onTestFinished(() => element.remove());
    return element;
  };
  /** A widget mount point whose host element leaves the page when the test ends. */
  const ownMountPoint = () => {
    const point = mountPoint();
    onTestFinished(() => point.host.remove());
    return point;
  };

  it('opens a kit popup in a shadow root of its own inside the host element, with the widget styles, theme and language', async () => {
    const outside = pageElement();
    const lifecycle = popupWidget();
    const { shadow } = ownMountPoint();
    // A stylesheet the FrontX handler puts into the widget's shadow root before it mounts the widget.
    shadow.append(Object.assign(document.createElement('style'), { id: 'widget-css', textContent: '.popup { color: red; }' }));
    const { child, send } = bridge({ [THEME_PROPERTY_ID]: 'dark', [LANGUAGE_PROPERTY_ID]: 'de', [OVERLAY_CONTAINER_PROPERTY_ID]: holding(outside) });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    const overlayRoot = outside.firstElementChild?.shadowRoot;
    expect(overlayRoot).toBeTruthy();
    expect(popupOf(overlayRoot!)).toBeTruthy();
    expect(popupOf(shadow)).toBeUndefined();
    const layer = popupOf(overlayRoot!)?.closest('[data-theme]');
    expect(layer?.getAttribute('data-theme')).toBe('dark');
    expect(layer?.getAttribute('lang')).toBe('de');
    // The widget's stylesheets come along: the kit tokens and the bundle's own CSS.
    expect(overlayRoot!.querySelector('style[data-kit-tokens]')?.textContent).toContain(':host');
    expect(overlayRoot!.querySelector('style#widget-css')?.textContent).toBe('.popup { color: red; }');
    await act(async () => lifecycle.unmount(shadow));
    expect(outside.childElementCount).toBe(0);
  });

  it('moves an open popup out to the host element when the host names one, and back into the widget shadow root when it drops it', async () => {
    const outside = pageElement();
    const lifecycle = popupWidget();
    const { shadow } = ownMountPoint();
    const { child, send, change } = bridge();
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(popupOf(shadow)).toBeTruthy();
    await change(OVERLAY_CONTAINER_PROPERTY_ID, holding(outside));
    expect(popupOf(outside.firstElementChild!.shadowRoot!)).toBeTruthy();
    expect(popupOf(shadow)).toBeUndefined();
    await change(OVERLAY_CONTAINER_PROPERTY_ID, null);
    expect(outside.childElementCount).toBe(0);
    expect(popupOf(shadow)).toBeTruthy();
    await act(async () => lifecycle.unmount(shadow));
  });

  it('moves the popup from one host element to the next when the host names another, leaving nothing in the first', async () => {
    const [first, second] = [pageElement(), pageElement()];
    const lifecycle = popupWidget();
    const { shadow } = ownMountPoint();
    const { child, send, change } = bridge({ [OVERLAY_CONTAINER_PROPERTY_ID]: holding(first) });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(popupOf(first.firstElementChild!.shadowRoot!)).toBeTruthy();
    await change(OVERLAY_CONTAINER_PROPERTY_ID, holding(second));
    expect(first.childElementCount).toBe(0);
    expect(popupOf(second.firstElementChild!.shadowRoot!)).toBeTruthy();
    expect(popupOf(shadow)).toBeUndefined();
    await act(async () => lifecycle.unmount(shadow));
    expect(second.childElementCount).toBe(0);
  });

  it('keeps a popup the user opened open when the host names another element or drops it, and draws its content again in the new place', async () => {
    const [first, second] = [pageElement(), pageElement()];
    let mounts = 0;
    const Content = () => {
      useEffect(() => void (mounts += 1), []);
      return <input aria-label="Note" />;
    };
    const lifecycle = createWidgetLifecycle((_payload, { container }) => (
      <Popover>
        <PopoverTrigger>Details</PopoverTrigger>
        <PopoverContent container={container ?? undefined}>
          <Content />
        </PopoverContent>
      </Popover>
    ));
    const { shadow } = ownMountPoint();
    const { child, send, change } = bridge({ [OVERLAY_CONTAINER_PROPERTY_ID]: holding(first) });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    const noteIn = (root: ParentNode) => root.querySelector<HTMLInputElement>('input[aria-label="Note"]');
    expect(noteIn(first.firstElementChild!.shadowRoot!)).toBeNull();
    await act(async () => fireEvent.click(Array.from(shadow.querySelectorAll('button')).find((button) => button.textContent === 'Details')!));
    const typed = noteIn(first.firstElementChild!.shadowRoot!)!;
    expect(typed).toBeTruthy();
    typed.value = 'typed';
    expect(mounts).toBe(1);
    await change(OVERLAY_CONTAINER_PROPERTY_ID, holding(second));
    expect(first.childElementCount).toBe(0);
    const moved = noteIn(second.firstElementChild!.shadowRoot!);
    expect(moved).toBeTruthy();
    expect(moved).not.toBe(typed);
    expect(moved!.value).toBe('');
    expect(mounts).toBe(2);
    await change(OVERLAY_CONTAINER_PROPERTY_ID, null);
    expect(second.childElementCount).toBe(0);
    expect(noteIn(shadow)).toBeTruthy();
    expect(mounts).toBe(3);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('gives two widgets sharing one host element a shadow root each, and removes only its own on unmount', async () => {
    const outside = pageElement();
    const [one, other] = [popupWidget(), popupWidget()];
    const [onePoint, otherPoint] = [ownMountPoint(), ownMountPoint()];
    const [oneBridge, otherBridge] = [bridge({ [OVERLAY_CONTAINER_PROPERTY_ID]: holding(outside) }), bridge({ [OVERLAY_CONTAINER_PROPERTY_ID]: holding(outside) })];
    await act(async () => one.mount(onePoint.shadow, oneBridge.child));
    await act(async () => other.mount(otherPoint.shadow, otherBridge.child));
    await oneBridge.send({ render: {} });
    await otherBridge.send({ render: {} });
    const [oneHost, otherHost] = Array.from(outside.children);
    expect(outside.childElementCount).toBe(2);
    expect(popupOf(oneHost.shadowRoot!)).toBeTruthy();
    expect(popupOf(otherHost.shadowRoot!)).toBeTruthy();
    expect(popupOf(onePoint.shadow)).toBeUndefined();
    expect(popupOf(otherPoint.shadow)).toBeUndefined();
    await act(async () => one.unmount(onePoint.shadow));
    expect(Array.from(outside.children)).toEqual([otherHost]);
    expect(oneHost.isConnected).toBe(false);
    expect(popupOf(otherHost.shadowRoot!)).toBeTruthy();
    await act(async () => other.unmount(otherPoint.shadow));
    expect(outside.childElementCount).toBe(0);
  });

  it.each<[string, (target: HTMLElement) => unknown]>([
    ['a selector string', () => '#overlays'],
    ['a plain object', () => ({ nodeType: 1, append: () => undefined })],
    ['a holder of a selector string', () => holding('#overlays')],
    ['a holder of an object shaped as an element', () => holding({ nodeType: 1, append: () => undefined })],
    ['the bare element, without a holder', (target) => target],
    // An object with the holder's prototype but without its private field, as a structural copy of a holder would
    // be: reading its element throws.
    ['a copy of a holder whose element throws', () => Object.create(Holder.prototype) as unknown],
    // A check of a proxy's prototype runs its trap, so these throw on the element check, not on the read.
    [
      'a holder of a revoked proxy',
      () => {
        const { proxy, revoke } = Proxy.revocable({}, {});
        revoke();
        return holding(proxy);
      },
    ],
    [
      'a holder of a proxy of the element whose getPrototypeOf throws',
      (target) =>
        holding(
          new Proxy(target, {
            getPrototypeOf() {
              throw new Error('getPrototypeOf');
            },
          }),
        ),
    ],
  ])('takes %s as no host element: the widget keeps its popup in its own shadow root, and the page element #overlays stays empty', async (_name, valueOf) => {
    const target = Object.assign(pageElement(), { id: 'overlays' });
    const lifecycle = popupWidget();
    const { shadow } = ownMountPoint();
    const { child, send } = bridge({ [OVERLAY_CONTAINER_PROPERTY_ID]: valueOf(target) });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(shadow.textContent).toContain('Details');
    expect(popupOf(shadow)).toBeTruthy();
    expect(target.childElementCount).toBe(0);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('opens the popup in its own shadow root on a later mount with no host element, and in the new host element once the host names one', async () => {
    const [outside, next] = [pageElement(), pageElement()];
    const lifecycle = popupWidget();
    const { shadow } = ownMountPoint();
    try {
      const first = bridge({ [OVERLAY_CONTAINER_PROPERTY_ID]: holding(outside) });
      await act(async () => lifecycle.mount(shadow, first.child));
      await first.send({ render: {} });
      expect(popupOf(outside.firstElementChild!.shadowRoot!)).toBeTruthy();
      await act(async () => lifecycle.unmount(shadow));
      expect(outside.childElementCount).toBe(0);
      const second = bridge();
      await act(async () => lifecycle.mount(shadow, second.child));
      await second.send({ render: {} });
      expect(popupOf(shadow)).toBeTruthy();
      expect(outside.childElementCount).toBe(0);
      await second.change(OVERLAY_CONTAINER_PROPERTY_ID, holding(next));
      expect(popupOf(next.firstElementChild!.shadowRoot!)).toBeTruthy();
      expect(popupOf(shadow)).toBeUndefined();
    } finally {
      // Runs whether an assertion above failed or not; a second unmount is harmless.
      await act(async () => lifecycle.unmount(shadow));
    }
  });

  it('takes an element of another document as no host element: the widget keeps its popup in its own shadow root', async () => {
    const foreign = document.implementation.createHTMLDocument();
    const outside = foreign.body.appendChild(foreign.createElement('div'));
    const lifecycle = popupWidget();
    const { shadow } = ownMountPoint();
    const { child, send } = bridge({ [OVERLAY_CONTAINER_PROPERTY_ID]: holding(outside) });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(popupOf(shadow)).toBeTruthy();
    expect(outside.childElementCount).toBe(0);
    await act(async () => lifecycle.unmount(shadow));
  });
});

describe('the sheets the overlay layer copies from the widget root', () => {
  const HIDE = ':host { opacity: 0 !important; pointer-events: none !important; }';
  const REVEAL = ':host { transition: none !important; }';

  /** A page element for the layer, and a widget mount point, both removed when the test ends. */
  function sheetPoint() {
    const outside = document.body.appendChild(document.createElement('div'));
    const point = mountPoint();
    onTestFinished(() => {
      outside.remove();
      point.host.remove();
    });
    return { outside, shadow: point.shadow };
  }

  /** A mounted widget whose root holds a stylesheet link and the loader's temporary hiding style. */
  async function mountedSheets(properties: Record<string, unknown> = {}) {
    const { outside, shadow } = sheetPoint();
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/widgets/one.css', id: 'widget-sheet' });
    const hiding = Object.assign(document.createElement('style'), { id: 'loader-style', textContent: HIDE });
    shadow.append(link, hiding);
    const lifecycle = createWidgetLifecycle((payload) => <output>{String((payload.render as { text?: string }).text ?? '')}</output>);
    const { child, send, change } = bridge({ [OVERLAY_CONTAINER_PROPERTY_ID]: holding(outside), ...properties });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: { text: 'drawn' } });
    return { outside, shadow, link, hiding, lifecycle, change };
  }

  const layerOf = (outside: HTMLElement) => outside.firstElementChild!.shadowRoot!;
  const copiesOf = (layer: ShadowRoot) => Array.from(layer.children).filter((child): child is Element => child.matches('style, link[rel="stylesheet"]'));
  const label = (sheet: Element) => (sheet.hasAttribute('data-kit-tokens') ? 'tokens' : sheet.id || sheet.getAttribute('href') || '');
  /** Lets the change of the root reach the layer: the observer reads it in a microtask. */
  const settle = (mutate: () => void) => act(async () => {
    mutate();
    await new Promise((done) => setTimeout(done, 0));
  });

  it('copies the hiding style at the first draw, drops that copy when the style is taken out of the root, and keeps the copy of an unchanged link', async () => {
    const { outside, shadow, link, hiding, lifecycle } = await mountedSheets();
    const layer = layerOf(outside);
    expect(layer.querySelector('#loader-style')?.textContent).toBe(HIDE);
    const linkCopy = layer.querySelector('link#widget-sheet')!;
    expect(linkCopy).toBeTruthy();
    await settle(() => hiding.remove());
    expect(layer.querySelector('#loader-style')).toBeNull();
    expect(layer.querySelector('link#widget-sheet')).toBe(linkCopy);
    expect(shadow.contains(link)).toBe(true);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('keeps nothing of the hiding style when its text changes and it is taken out in one task', async () => {
    const { outside, shadow, hiding, lifecycle } = await mountedSheets();
    const layer = layerOf(outside);
    expect(layer.querySelector('#loader-style')).not.toBeNull();
    await settle(() => {
      hiding.textContent = REVEAL;
      hiding.remove();
    });
    const kept = copiesOf(layer).map((sheet) => `${sheet.tagName} ${label(sheet)}: ${sheet.getAttribute('href') ?? sheet.textContent}`).join(' | ');
    expect(kept).not.toContain('opacity');
    expect(kept).not.toContain('transition: none');
    expect(layer.querySelector('#loader-style')).toBeNull();
    await act(async () => lifecycle.unmount(shadow));
  });

  // A sheet the loader gives up on is not followed: a failed link stays in the root, and its copy in the layer.
  it('puts the copy of a style added later, first, in the middle and last at its place in the order, and does not move the copies of the others', async () => {
    const { outside, shadow, hiding, lifecycle } = await mountedSheets();
    const layer = layerOf(outside);
    const [tokensCopy, linkCopy, hidingCopy] = copiesOf(layer);
    const order = () => copiesOf(layer).map(label);
    expect(order()).toEqual(['tokens', 'widget-sheet', 'loader-style']);
    const first = Object.assign(document.createElement('style'), { id: 'added-first', textContent: '.first { color: red; }' });
    const middle = Object.assign(document.createElement('style'), { id: 'added-middle', textContent: '.middle { color: green; }' });
    const last = Object.assign(document.createElement('style'), { id: 'added-last', textContent: '.last { color: blue; }' });
    await settle(() => shadow.prepend(first));
    expect(order()).toEqual(['added-first', 'tokens', 'widget-sheet', 'loader-style']);
    // The change of the root is watched in the layer itself: an unchanged copy that is put in again shows up as
    // a removal, and a link that is inserted again loads again, so an open overlay would lose its styles.
    const records: MutationRecord[] = [];
    const watch = new MutationObserver((list) => void records.push(...list));
    watch.observe(layer, { childList: true });
    await settle(() => shadow.insertBefore(middle, hiding));
    expect(order()).toEqual(['added-first', 'tokens', 'widget-sheet', 'added-middle', 'loader-style']);
    expect(records.flatMap((record) => [...record.removedNodes])).toEqual([]);
    watch.disconnect();
    await settle(() => shadow.append(last));
    expect(order()).toEqual(['added-first', 'tokens', 'widget-sheet', 'added-middle', 'loader-style', 'added-last']);
    // The copies of the others are the same nodes.
    const copies = copiesOf(layer);
    expect(copies[1]).toBe(tokensCopy);
    expect(copies[2]).toBe(linkCopy);
    expect(copies[4]).toBe(hidingCopy);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('copies anew the text of a style, the href of a link and the data of the style\'s text node, each in its own step, in the place of the old copy, and keeps every other copy', async () => {
    const { outside, shadow, link, hiding, lifecycle } = await mountedSheets();
    const layer = layerOf(outside);
    const [tokensCopy, linkCopy, hidingCopy] = copiesOf(layer);
    // One change per step, each with its own expectations: the observer of a sheet has to follow every kind on
    // its own, since the record of one change can wake the reconcile that then finds the other as well.
    await settle(() => {
      hiding.textContent = '.x { color: green; }';
    });
    let copies = copiesOf(layer);
    expect(copies.map(label)).toEqual(['tokens', 'widget-sheet', 'loader-style']);
    expect(copies[0]).toBe(tokensCopy);
    expect(layer.querySelector('style#loader-style')).not.toBe(hidingCopy);
    expect(layer.querySelector('style#loader-style')?.textContent).toBe('.x { color: green; }');
    expect(layer.querySelector('link#widget-sheet')).toBe(linkCopy);
    expect(layer.querySelector('link#widget-sheet')?.getAttribute('href')).toBe('/widgets/one.css');
    await settle(() => {
      link.href = '/widgets/two.css';
    });
    copies = copiesOf(layer);
    expect(copies.map(label)).toEqual(['tokens', 'widget-sheet', 'loader-style']);
    expect(copies[0]).toBe(tokensCopy);
    expect(layer.querySelector('link#widget-sheet')).not.toBe(linkCopy);
    expect(layer.querySelector('link#widget-sheet')?.getAttribute('href')).toBe('/widgets/two.css');
    expect(layer.querySelector('style#loader-style')?.textContent).toBe('.x { color: green; }');
    // The text node's own data changes, with no node added or taken away: characterData alone.
    await settle(() => {
      (hiding.firstChild as Text).data = '.y { color: yellow; }';
    });
    expect(layer.querySelector('style#loader-style')?.textContent).toBe('.y { color: yellow; }');
    expect(layer.querySelector('link#widget-sheet')?.getAttribute('href')).toBe('/widgets/two.css');
    await act(async () => lifecycle.unmount(shadow));
  });

  it('gives a sheet that is taken out and put back in a later task a copy again', async () => {
    const { outside, shadow, hiding, lifecycle } = await mountedSheets();
    const layer = layerOf(outside);
    await settle(() => hiding.remove());
    expect(layer.querySelector('#loader-style')).toBeNull();
    await settle(() => shadow.append(hiding));
    expect(layer.querySelector('#loader-style')?.textContent).toBe(HIDE);
    expect(copiesOf(layer).map(label)).toEqual(['tokens', 'widget-sheet', 'loader-style']);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('holds the copies of the sheets and the element of the overlays, and nothing else', async () => {
    const { outside, shadow, lifecycle } = await mountedSheets();
    const layer = layerOf(outside);
    // Every child is compared, none filtered out: the drawn widget stays in the root, and the layer takes the
    // copies of the sheets and the overlays element alone.
    const held = [...layer.children].map((child) => (child.matches('style, link[rel="stylesheet"]') ? `${child.tagName}:${label(child)}` : `${child.tagName}:${child.className}`));
    expect([...held].sort()).toEqual(['DIV:', 'LINK:widget-sheet', 'STYLE:loader-style', 'STYLE:tokens']);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('puts the adopted style sheets of the root into the layer', async () => {
    const { outside, shadow } = sheetPoint();
    // jsdom takes `adoptedStyleSheets` as an own property only after a first assignment, so the check the
    // lifecycle reads it with sees it only then.
    shadow.adoptedStyleSheets = [];
    const sheet = new CSSStyleSheet();
    sheet.insertRule('output { color: red; }');
    shadow.adoptedStyleSheets = [sheet];
    const lifecycle = createWidgetLifecycle((payload) => <output>{String((payload.render as { text?: string }).text ?? '')}</output>);
    const { child } = bridge({ [OVERLAY_CONTAINER_PROPERTY_ID]: holding(outside) });
    await act(async () => lifecycle.mount(shadow, child));
    const layer = layerOf(outside);
    expect([...(layer.adoptedStyleSheets ?? [])]).toEqual([sheet]);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('keeps one layer across an unmount, another container and a second mount without an unmount, and a sheet change after a layer is gone touches no old layer', async () => {
    const { outside, hiding, lifecycle, change } = await mountedSheets();
    const oldLayer = layerOf(outside);
    const oldHidingCopy = oldLayer.querySelector('#loader-style');
    const next = sheetPoint();
    await change(OVERLAY_CONTAINER_PROPERTY_ID, holding(next.outside));
    expect(outside.childElementCount).toBe(0);
    expect(next.outside.childElementCount).toBe(1);
    expect(layerOf(next.outside)).not.toBe(oldLayer);
    // The old layer is out of the page, and a change of the sheets in the root does not touch it.
    await settle(() => hiding.remove());
    expect(oldLayer.querySelector('#loader-style')).toBe(oldHidingCopy);
    expect(layerOf(next.outside).querySelector('#loader-style')).toBeNull();
    // A second mount with no unmount between: the layer of the earlier mount goes with its root.
    const previous = layerOf(next.outside);
    const again = sheetPoint();
    await act(async () => lifecycle.mount(again.shadow, bridge({ [OVERLAY_CONTAINER_PROPERTY_ID]: holding(next.outside) }).child));
    expect(next.outside.childElementCount).toBe(1);
    expect(layerOf(next.outside)).not.toBe(previous);
    await act(async () => lifecycle.unmount(again.shadow));
    expect(next.outside.childElementCount).toBe(0);
  });
});

describe('the texts the lifecycle hands the widget', () => {
  /** A widget with words of its own by language, as a custom widget resolves them, and a count of its mounts. */
  function OwnWords({ locale }: { locale: string }) {
    useEffect(() => void (mounts += 1), []);
    const own = textsOf(locale, { de: { empty: 'Keine Daten vorhanden' } }, DEFAULT_WIDGET_TEXTS);
    return <output>{own.empty}</output>;
  }
  let mounts = 0;

  it('draws the same payload again in the new language when the language changes after the mount, with no new render_widget and no remount', async () => {
    mounts = 0;
    const draws: { payload: unknown; locale: string; texts: WidgetTexts }[] = [];
    const lifecycle = createWidgetLifecycle((payload, { locale, texts }) => {
      draws.push({ payload, locale, texts });
      return <OwnWords locale={locale} />;
    });
    const { shadow } = mountPoint();
    const { child, send, change } = bridge({ [LANGUAGE_PROPERTY_ID]: 'en' });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(shadow.querySelector('output')?.textContent).toBe('No data to show');
    expect(mounts).toBe(1);
    const drawn = draws.length;
    await change(LANGUAGE_PROPERTY_ID, 'de-CH');
    expect(shadow.querySelector('output')?.textContent).toBe('Keine Daten vorhanden');
    expect(shadow.querySelector('[lang]')?.getAttribute('lang')).toBe('de-CH');
    expect(draws.length).toBe(drawn + 1);
    // The same payload is drawn again: no request and no new render_widget stands behind the new words.
    expect(draws.at(-1)!.payload).toBe(draws[0].payload);
    // The widget is not remounted either, so what a widget keeps (sort, page) stays.
    expect(mounts).toBe(1);
    await change(LANGUAGE_PROPERTY_ID, 'en');
    expect(shadow.querySelector('output')?.textContent).toBe('No data to show');
    await act(async () => lifecycle.unmount(shadow));
  });

  it('keeps the identity of the texts over a redraw that changes neither the language nor the table', async () => {
    mounts = 0;
    const texts: WidgetTexts[] = [];
    const lifecycle = createWidgetLifecycle((_payload, { texts: words }) => {
      texts.push(words);
      return <OwnWords locale="en" />;
    });
    const { shadow } = mountPoint();
    const { child, send, change } = bridge({ [THEME_PROPERTY_ID]: 'light', [LANGUAGE_PROPERTY_ID]: 'en' });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    await change(THEME_PROPERTY_ID, 'dark');
    expect(texts.length).toBe(2);
    expect(texts[1]).toBe(texts[0]);
    await act(async () => lifecycle.unmount(shadow));
  });

  it('gives the widget English for a language no table names', async () => {
    const seen: WidgetTexts[] = [];
    const lifecycle = createWidgetLifecycle((_payload, { texts }) => {
      seen.push(texts);
      return <output>{texts.empty}</output>;
    });
    const { shadow } = mountPoint();
    const { child, send } = bridge({ [LANGUAGE_PROPERTY_ID]: 'fr', [WIDGET_TEXTS_PROPERTY_ID]: { table: { de: { empty: 'Keine Daten vorhanden' } } } });
    await act(async () => lifecycle.mount(shadow, child));
    await send({ render: {} });
    expect(seen.at(-1)!.empty).toBe(DEFAULT_WIDGET_TEXTS.empty);
    expect(shadow.querySelector('output')?.textContent).toBe('No data to show');
    expect(shadow.querySelector('[lang]')?.getAttribute('lang')).toBe('fr');
    await act(async () => lifecycle.unmount(shadow));
  });
});

describe('the words after the unmount', () => {
  it('reads the table of the bridge again on a mount after the unmount', async () => {
    const lifecycle = createWidgetLifecycle((_payload, { texts }) => <output>{texts.empty}</output>);
    const { shadow } = mountPoint();
    const first = bridge({ [LANGUAGE_PROPERTY_ID]: 'de', [WIDGET_TEXTS_PROPERTY_ID]: { table: { de: { empty: 'Erste Worte' } } } });
    await act(async () => lifecycle.mount(shadow, first.child));
    await first.send({ render: {} });
    expect(shadow.querySelector('output')?.textContent).toBe('Erste Worte');
    await act(async () => lifecycle.unmount(shadow));
    const second = bridge({ [LANGUAGE_PROPERTY_ID]: 'de', [WIDGET_TEXTS_PROPERTY_ID]: { table: { de: { empty: 'Zweite Worte' } } } });
    await act(async () => lifecycle.mount(shadow, second.child));
    await second.send({ render: {} });
    expect(shadow.querySelector('output')?.textContent).toBe('Zweite Worte');
    await act(async () => lifecycle.unmount(shadow));
  });

  it('keeps none of the product tables after their unmounts', async () => {
    const kept: ReturnType<typeof createWidgetLifecycle>[] = [];
    const refs: WeakRef<object>[] = [];
    const hosts: HTMLElement[] = [];
    const round = async () => {
      // A fresh table per round, kept only by what the lifecycle keeps: the local is dropped, and with it the
      // bridge's record of the holder, which in the product the host owns.
      let table: object = { de: { empty: 'Keine Daten vorhanden' } };
      refs.push(new WeakRef(table));
      const lifecycle = createWidgetLifecycle(() => null);
      const properties: Record<string, unknown> = { [LANGUAGE_PROPERTY_ID]: 'de', [WIDGET_TEXTS_PROPERTY_ID]: { table } };
      const { child } = bridge(properties);
      const host = document.body.appendChild(document.createElement('div'));
      hosts.push(host);
      await act(async () => lifecycle.mount(host.attachShadow({ mode: 'open' }), child));
      delete properties[WIDGET_TEXTS_PROPERTY_ID];
      await act(async () => lifecycle.unmount(host.shadowRoot!));
      // The lifecycle lives for the page's life: it is kept, as the FrontX MF handler keeps one per extension id.
      kept.push(lifecycle);
      table = {};
    };
    for (let at = 0; at < 20; at += 1) await round();
    for (const host of hosts) host.remove();
    for (let at = 0; at < 10; at += 1) {
      gc();
      await new Promise((done) => setTimeout(done, 0));
    }
    expect(refs.map((ref) => ref.deref())).toEqual(Array.from({ length: refs.length }, () => undefined));
  });
});

describe('the table the lifecycle reads the texts from', () => {
  /** A holder shaped as the root publishes it, with anything in its `table`. */
  class TableHolder {
    readonly #table: unknown;
    constructor(table: unknown) {
      this.#table = table;
    }
    get table() {
      return this.#table;
    }
  }
  // Each shape stands for a value the shared property may carry that is no holder of a table: a bare table, a holder
  // whose `table` throws (a proxy can), and a holder with something else in `table`. The throwing holder is built in
  // the test body: the case list is read to name the tests, and reading it would throw.
  const wrongOf = (shape: string): unknown => {
    switch (shape) {
      case 'a bare table':
        return { de: { empty: 'Keine Daten vorhanden' } };
      case 'a holder whose table throws':
        return {
          get table(): never {
            throw new Error('no table');
          },
        };
      default:
        return new TableHolder('no table');
    }
  };
  const SHAPES = ['a bare table', 'a holder whose table throws', 'a holder with something else in table'] as const;

  it.each([...SHAPES.map((shape) => [shape, 'at the mount', true] as const), ...SHAPES.map((shape) => [shape, 'as a later change', false] as const)])(
    'takes %s %s as no words: the widget is still drawn and speaks the built-in English',
    async (shape, _when, atMount) => {
      const value = wrongOf(shape);
      const seen: WidgetTexts[] = [];
      const lifecycle = createWidgetLifecycle((_payload, { texts }) => {
        seen.push(texts);
        return <output>{texts.empty}</output>;
      });
      const { shadow } = mountPoint();
      // The widget reads German, so a shape wrongly read as the table would show the German word inside it.
      const { child, send, change } = bridge({ [LANGUAGE_PROPERTY_ID]: 'de', ...(atMount ? { [WIDGET_TEXTS_PROPERTY_ID]: value } : {}) });
      await act(async () => lifecycle.mount(shadow, child));
      await send({ render: {} });
      if (!atMount) await change(WIDGET_TEXTS_PROPERTY_ID, value);
      expect(shadow.querySelector('output')?.textContent).toBe(DEFAULT_WIDGET_TEXTS.empty);
      expect(seen.at(-1)!.empty).toBe(DEFAULT_WIDGET_TEXTS.empty);
      await act(async () => lifecycle.unmount(shadow));
    },
  );
});
