/*
 * The races of one extension id between cells: a cell that takes the id of one
 * that left during its registration, a release or a dispose that runs during a
 * cell's wait, and the deadline of the wait. Fake time throughout; the served
 * file is the demo one, the widget under test the catalog metric card.
 */
import { ActionHandler, type ChildMfeBridge, type MfeEntryLifecycle } from '@gears-frontx/mfes';
import { BUNDLE_TYPES, IN_BUNDLE_PARTS } from '@gears-frontx/frontx-dashboard-widgets/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RENDER_WIDGET_ACTION_ID, WIDGETS_DOMAIN_ID, type WidgetInstance } from '../contract';
import { DEMO_SERVED_FILE as DEMO_WITHOUT_BUNDLES, DEMO_DASHBOARD_ID } from '../mock/mockHost';
import { composeServedFile } from './served';
import { SharedRequests } from './binding';
import { DashboardRoot } from './DashboardRoot';

/** The demo file with the catalog bundles' parts, as a product serves it. */
const DEMO_FILE = composeServedFile(DEMO_WITHOUT_BUNDLES, IN_BUNDLE_PARTS);
const METRIC_ENTRY = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.dashboard.mfe.metric_card.v1';
const METRIC = String(BUNDLE_TYPES.metric_card!.at(-1)!.$id).replace('gts://', '');
const MOUNT_FAILURE = 'mount_ext failed: the widget of a cell that left did not finish within 30000 ms';
const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How one mount and its unmount run: a number of ms, or `never` for one that never settles. */
type Ends = number | 'never';
type Plan = { mount: Ends; unmount: Ends };
const runOf = (ends: Ends) => (ends === 'never' ? new Promise<void>(() => undefined) : later(ends));

describe('a cell waits until the registry finished what the root began for its extension', () => {
  let root: DashboardRoot;
  let uuid = 0;
  let started = 0;
  let plans: Plan[] = [{ mount: 0, unmount: 0 }];
  const errors: string[] = [];
  const entry = (): MfeEntryLifecycle => {
    let output: HTMLElement | undefined;
    // Each generated extension evaluates the entry on its own, so this plan is this widget's alone.
    let plan = plans[0]!;
    return {
      async mount(container: Element | ShadowRoot, bridge: ChildMfeBridge) {
        plan = plans[Math.min(started, plans.length - 1)]!;
        started += 1;
        await runOf(plan.mount);
        output = container.appendChild(document.createElement('output'));
        bridge.registerActionHandler(RENDER_WIDGET_ACTION_ID, ActionHandler.fromFunction(async () => void (output!.textContent = 'drawn')));
      },
      async unmount() {
        await runOf(plan.unmount);
        output?.remove();
      },
    } as MfeEntryLifecycle;
  };
  const widgetOf = () =>
    ({ id: `${METRIC}1a2b3c4d-0000-4000-8000-${String((uuid += 1)).padStart(12, '0')}`, title: 'w', render: {}, data: { params: {}, transform: "{'value': 1}" } }) as unknown as WidgetInstance;

  interface Cell {
    states: string[];
    failures: { kind: string; message: string }[];
    container?: HTMLElement;
    drawn: () => boolean;
    leave: () => void;
  }
  const start = (widget: WidgetInstance, dashboardId = DEMO_DASHBOARD_ID): Cell => {
    const cell: Cell = { states: [], failures: [], drawn: () => false, leave: () => undefined };
    const run = root.runCell({
      dashboardId,
      widget,
      role: 'cell',
      shared: new SharedRequests({}, root.host, root.origin),
      update: (change) => {
        if ('container' in change) {
          cell.container = change.container;
          change.placed();
        } else {
          cell.states.push(change.state);
          if (change.failure) cell.failures.push({ kind: change.failure.kind, message: change.failure.message });
        }
      },
    });
    cell.leave = run.leave;
    cell.drawn = () => cell.states.at(-1) === 'shown' && cell.container?.shadowRoot?.querySelector('output')?.textContent === 'drawn';
    return cell;
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    errors.length = 0;
    vi.spyOn(console, 'error').mockImplementation((line) => void errors.push(String(line)));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    root = new DashboardRoot({ host: { loadFile: async () => DEMO_FILE, request: () => new Promise(() => undefined) }, entries: { [METRIC_ENTRY]: entry }, origin: 'http://localhost' });
    root.attach(document.body.appendChild(document.createElement('div')));
    started = 0;
    plans = [{ mount: 0, unmount: 0 }];
    expect((await root.load(DEMO_DASHBOARD_ID)).ok).toBe(true);
  });
  afterEach(async () => {
    // A root whose unregister never ends never finishes its dispose: everything that can end has ended after this.
    const disposing = root.dispose().catch(() => undefined);
    await vi.advanceTimersByTimeAsync(120_000);
    await Promise.race([disposing, Promise.resolve()]);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('draws the second cell whenever the first left during its registration, at every step of it', async () => {
    const real = root.registry!.registerExtension.bind(root.registry);
    let asked = 0;
    let settled = 0;
    vi.spyOn(root.registry!, 'registerExtension').mockImplementation(async (extension) => {
      asked += 1;
      try {
        return await real(extension as never);
      } finally {
        settled += 1;
      }
    });
    const steps = async (count: number) => {
      for (let at = 0; at < count; at += 1) await Promise.resolve();
    };
    let inRegistration = 0;
    let drawn = 0;
    const lost: string[] = [];
    for (let leaveAt = 0; leaveAt < 8; leaveAt += 1)
      for (let after = 0; after < 8; after += 1) {
        const widget = widgetOf();
        const before = { asked, settled };
        const first = start(widget);
        await steps(leaveAt);
        // The pair is of the registration race when the first cell's registerExtension had been asked but had not
        // settled when it left. A first widget that was already mounting is outside this table.
        const leftInRegistration = asked > before.asked && settled === before.settled;
        first.leave();
        await steps(after);
        const second = start(widget);
        if (leftInRegistration) inRegistration += 1;
        await vi.advanceTimersByTimeAsync(1_000);
        if (leftInRegistration) {
          if (second.drawn()) drawn += 1;
          else lost.push(`left after ${leaveAt} microtasks, second ${after} later: ${second.states.join(',')}`);
        }
      }
    expect(inRegistration).toBeGreaterThan(0);
    expect(drawn).toBe(inRegistration);
    expect(lost).toEqual([]);
  });

  it('draws when the registry takes 20 ms to register and to unregister, at every moment of the join', async () => {
    for (const name of ['registerExtension', 'unregisterExtension'] as const) {
      const real = root.registry![name].bind(root.registry) as (given: never) => Promise<void>;
      vi.spyOn(root.registry!, name).mockImplementation(async (given: unknown) => (await later(20), real(given as never)));
    }
    const cells: [string, Cell][] = [];
    for (const startAt of [5, 15, 21, 25, 35, 39, 41, 60]) {
      const widget = widgetOf();
      const first = start(widget);
      setTimeout(first.leave, 10);
      let second: Cell | undefined;
      setTimeout(() => void (second = start(widget)), startAt);
      await vi.advanceTimersByTimeAsync(1_000);
      cells.push([`second at ${startAt}`, second!]);
    }
    expect(cells).toHaveLength(8);
    expect(cells.filter(([, cell]) => !cell.drawn()).map(([name]) => name)).toEqual([]);
  });

  it('lets two cells of one id that start in one tick wait for the same entry: one registration, both draw', async () => {
    const real = root.registry!.registerExtension.bind(root.registry);
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const registering = vi.spyOn(root.registry!, 'registerExtension').mockImplementationOnce(async (extension) => (await gate, real(extension as never)));
    const widget = widgetOf();
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    expect(registering).toHaveBeenCalledTimes(1);
    const [second, third] = [start(widget, 'two'), start(widget, 'three')];
    await vi.advanceTimersByTimeAsync(1);
    expect(second.states).toContain('loading');
    expect(third.states).toContain('loading');
    open();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(first.drawn()).toBe(true);
    expect(second.drawn()).toBe(true);
    expect(third.drawn()).toBe(true);
    expect(root.registry!.getExtensionsForDomain(WIDGETS_DOMAIN_ID)).toHaveLength(1);
  });

  it('holds only the hung id back: the other widgets draw at once, a new cell of that id fails once after 30 s', async () => {
    plans = [
      { mount: 10, unmount: 'never' },
      { mount: 10, unmount: 0 },
    ];
    const hung = widgetOf();
    const good = widgetOf();
    const foreign = widgetOf();
    const [firstHung, firstGood] = [start(hung, 'one'), start(good, 'one')];
    await vi.advanceTimersByTimeAsync(200);
    expect(firstHung.drawn()).toBe(true);
    expect(firstGood.drawn()).toBe(true);
    firstHung.leave();
    firstGood.leave();
    void root.release('one');
    await vi.advanceTimersByTimeAsync(50);
    const againSame = start(good, 'one');
    const againOther = start(good, 'two');
    const stranger = start(foreign, 'three');
    const newcomer = start(hung, 'two');
    await vi.advanceTimersByTimeAsync(100);
    expect(againSame.drawn()).toBe(true);
    expect(againOther.drawn()).toBe(true);
    expect(stranger.drawn()).toBe(true);
    expect(newcomer.states.at(-1)).toBe('loading');
    await vi.advanceTimersByTimeAsync(29_000);
    expect(newcomer.states.at(-1)).toBe('loading');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(newcomer.states.at(-1)).toBe('cannot-be-shown');
    expect(newcomer.failures).toHaveLength(1);
    expect(newcomer.failures[0]!.kind).toBe('mount');
    expect(newcomer.failures[0]!.message).toContain(MOUNT_FAILURE);
    expect(errors.filter((line) => line.includes(MOUNT_FAILURE))).toHaveLength(1);
  });

  it('refuses a cell whose entry is prolonged again and again, 30 s after it began to wait', async () => {
    const realRegister = root.registry!.registerExtension.bind(root.registry);
    const realUnregister = root.registry!.unregisterExtension.bind(root.registry);
    vi.spyOn(root.registry!, 'registerExtension').mockImplementation(async (extension) => (await later(10_000), realRegister(extension as never)));
    vi.spyOn(root.registry!, 'unregisterExtension').mockImplementation(async (id) => (await later(10_000), realUnregister(id as never)));
    const widget = widgetOf();
    // Three cells take the id one after the other and each leaves in the middle of its registration, so the entry
    // stays busy from the start to long past the waiter's deadline.
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    const second = start(widget, 'two');
    const third = start(widget, 'three');
    setTimeout(first.leave, 5_000);
    setTimeout(second.leave, 25_000);
    setTimeout(third.leave, 45_000);
    await vi.advanceTimersByTimeAsync(5_000);
    const waiter = start(widget, 'nine');
    await vi.advanceTimersByTimeAsync(1);
    expect(waiter.states.at(-1)).toBe('loading');
    await vi.advanceTimersByTimeAsync(29_000);
    expect(waiter.states.at(-1)).toBe('loading');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(waiter.states.at(-1)).toBe('cannot-be-shown');
    expect(waiter.failures).toHaveLength(1);
    expect(waiter.failures[0]!.kind).toBe('mount');
    expect(waiter.failures[0]!.message).toContain(MOUNT_FAILURE);
  }, 60_000);

  it('ends every wait at once on dispose: no line, no mount, no timer, and a late end changes nothing', async () => {
    const real = root.registry!.registerExtension.bind(root.registry);
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    vi.spyOn(root.registry!, 'registerExtension').mockImplementationOnce(async (extension) => (await gate, real(extension as never)));
    const widget = widgetOf();
    const other = widgetOf();
    start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    expect(root.registry!.registerExtension).toHaveBeenCalledTimes(1);
    const waiting = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1);
    expect(waiting.states).toContain('loading');
    const shown = start(other, 'one');
    await vi.advanceTimersByTimeAsync(100);
    expect(shown.drawn()).toBe(true);
    const before = errors.length;
    const disposing = root.dispose();
    await vi.advanceTimersByTimeAsync(100);
    expect(waiting.states.at(-1)).toBe('loading');
    expect(waiting.container).toBeUndefined();
    open();
    await vi.advanceTimersByTimeAsync(1_000);
    await disposing;
    expect(waiting.states.at(-1)).toBe('loading');
    expect(waiting.failures).toEqual([]);
    expect(waiting.container).toBeUndefined();
    expect(errors.length).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(waiting.states.at(-1)).toBe('loading');
    expect(errors.length).toBe(before);
  });

  it('draws a cell whose release runs during its wait, and registers the extension once', async () => {
    const real = root.registry!.unregisterExtension.bind(root.registry);
    vi.spyOn(root.registry!, 'unregisterExtension').mockImplementation(async (id) => (await later(20), real(id as never)));
    const widget = widgetOf();
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(100);
    expect(first.drawn()).toBe(true);
    first.leave();
    await vi.advanceTimersByTimeAsync(2);
    void root.release('one');
    await vi.advanceTimersByTimeAsync(8);
    const second = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1);
    expect(second.states).toContain('loading');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(second.drawn()).toBe(true);
    expect(root.registry!.getExtensionsForDomain(WIDGETS_DOMAIN_ID)).toHaveLength(1);
  });

  it('asks registerExtension one microtask after a first showing starts: an id with no work waits for nothing', async () => {
    const registering = vi.spyOn(root.registry!, 'registerExtension');
    registering.mockClear();
    const widget = widgetOf();
    start(widget);
    let steps = 0;
    while (!registering.mock.calls.length && steps < 100) {
      await Promise.resolve();
      steps += 1;
    }
    expect(steps).toBe(1);
  });
});
