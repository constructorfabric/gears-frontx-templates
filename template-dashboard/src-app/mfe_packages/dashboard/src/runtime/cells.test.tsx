/*
 * Cells and the extension slots they hold: exclusive ids on replacement, late
 * settlements, mount and unmount ends, self-unmount, picks, disposal and
 * generated orders. Fake time throughout; the served file is the demo one,
 * the widget under test the catalog metric card.
 */
import { ActionHandler, MfeHandlerMF, type ActionsChain, type ChildMfeBridge, type MfeEntryLifecycle } from '@gears-frontx/mfes';
import { BUNDLE_TYPES, IN_BUNDLE_PARTS } from '@gears-frontx/frontx-dashboard-widgets/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PICK_MARK_ACTION_ID, RENDER_WIDGET_ACTION_ID, WIDGETS_DOMAIN_ID, type WidgetInstance } from '../contract';
import { BUNDLE_SCHEMAS, WIDGETS_DOMAIN } from '../gts';
import { DEMO_SERVED_FILE as DEMO_WITHOUT_BUNDLES, DEMO_DASHBOARD_ID } from '../mock/mockHost';
import { composeServedFile } from './served';
import { SharedRequests, type VariableValues } from './binding';
import { DashboardRoot } from './DashboardRoot';

/** The demo file with the catalog bundles' parts, as a product serves it. */
const DEMO_FILE = composeServedFile(DEMO_WITHOUT_BUNDLES, IN_BUNDLE_PARTS);
const METRIC_ENTRY = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.dashboard.mfe.metric_card.v1';
const METRIC = String(BUNDLE_TYPES.metric_card!.at(-1)!.$id).replace('gts://', '');
const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
type MicroOp = 'leave' | 'replace' | 'release' | 'dispose';
const PRELUDE_OPS: readonly MicroOp[] = ['leave', 'replace', 'release', 'dispose'];
const preludeOf = (index: number): { op: MicroOp; depth: number } => ({
  op: PRELUDE_OPS[index % 4]!,
  depth: Math.floor(index / 4),
});
const GENERATED_PARTS: readonly (readonly [number, number])[] = [
  [0, 29],
  [30, 59],
  [60, 89],
  [90, 119],
  [120, 149],
  [150, 179],
  [180, 209],
  [210, 239],
  [240, 269],
  [270, 299],
];
const extraIndexForPart = (part: number) => 300 + part;

/** How one mount and its unmount run: a number of ms, `now` for one that takes no timer, or `never` for one that never settles. */
type Ends = number | 'now' | 'never';
/**
 * A plan may reject its unmount once its time passed (`unmountFails`), as a widget whose unmount fails does, register no
 * `render_widget` handler (`noRenderHandler`), hang its `render_widget` (`renderHangs`), or refuse it (`refusesRender`,
 * or from its `refusesFrom`th call on).
 */
type Plan = {
  mount: Ends;
  unmount: Ends;
  unmountFails?: boolean;
  noRenderHandler?: boolean;
  refusesRender?: boolean;
  refusesFrom?: number;
  renderHangs?: boolean;
  mountRejects?: boolean;
  renderAfter?: Promise<void>;
  renderRejects?: boolean;
  echo?: boolean;
  swapsRegister?: boolean;
  drawsFirst?: boolean;
  onReplacedRegister?: (same: boolean) => void;
  onRender?: (payload: Record<string, unknown>, extensionId: string) => void;
  onExtensionId?: (id: string) => void;
  onMounted?: () => void;
  onUnmountStart?: (extensionId: string) => void;
  onUnmounted?: (extensionId: string) => void;
  onMountRejected?: () => void;
  onRenderStart?: (payload: Record<string, unknown>) => void;
  onRenderSettle?: () => void;
};
const runOf = (ends: Ends) => (ends === 'never' ? new Promise<void>(() => undefined) : ends === 'now' ? undefined : later(ends));

describe('a cell has its own extension while the registry finishes the work of others', () => {
  let root: DashboardRoot;
  let uuid = 0;
  let started = 0;
  let unmounted = 0;
  /** The extension ids read from the mount context and the bridges of the widgets, in mount order. */
  let mountIds: string[] = [];
  let bridges: ChildMfeBridge[] = [];
  let planForMount: ((extensionId: string) => Plan) | null = null;
  let mountPlan = new Map<string, Plan>();
  let bridgeById = new Map<string, ChildMfeBridge>();
  let mountedOk = 0;
  let unmountFailures = 0;
  let unmountFailedAt: number | undefined;
  let plans: Plan[] = [{ mount: 0, unmount: 0 }];
  /** Set by a test whose widget's mount or unmount never ends: the dispose of the root never settles then. */
  let aStepNeverEnds = false;
  /** The element under the page that `beforeEach` attaches the root to; `afterEach` takes it away. */
  let page: HTMLDivElement;
  const errors: string[] = [];
  const entry = (): MfeEntryLifecycle => {
    let output: HTMLElement | undefined;
    // Each generated extension evaluates the entry on its own, so this plan is this widget's alone.
    let plan = plans[0]!;
    let extensionId = '';
    let renderCalls = 0;
    return {
      async mount(container: Element | ShadowRoot, bridge: ChildMfeBridge, context?: { extensionId?: string }) {
        extensionId = context?.extensionId ?? bridge.extensionId;
        plan = planForMount ? planForMount(extensionId) : plans[Math.min(started, plans.length - 1)]!;
        const active = plan;
        started += 1;
        bridges.push(bridge);
        if (context?.extensionId) mountIds.push(context.extensionId);
        active.onExtensionId?.(extensionId);
        mountPlan.set(extensionId, active);
        bridgeById.set(extensionId, bridge);
        if (active.mountRejects) {
          active.onMountRejected?.();
          return Promise.reject();
        }
        try {
          await runOf(active.mount);
        } catch (error) {
          active.onMountRejected?.();
          throw error;
        }
        mountedOk += 1;
        active.onMounted?.();
        output = container.appendChild(document.createElement('output'));
        const renderHandler = ActionHandler.fromFunction(async (_type, payload) => {
          renderCalls += 1;
          try {
            active.onRenderStart?.(payload ?? {});
            if (active.renderAfter) await active.renderAfter;
            const value = (payload as { data?: { value?: unknown } } | undefined)?.data?.value;
            if (active.drawsFirst) output!.textContent = active.echo ? `drawn:${String(value)}` : 'drawn';
            if (active.renderHangs) return await new Promise<void>(() => undefined);
            if (active.renderRejects || active.refusesRender || (active.refusesFrom !== undefined && renderCalls >= active.refusesFrom)) throw new Error('refused');
            active.onRender?.(payload ?? {}, extensionId);
            output!.textContent = active.echo ? `drawn:${String(value)}` : 'drawn';
          } finally {
            active.onRenderSettle?.();
          }
        });
        if (active.swapsRegister) {
          const saved = bridge.registerActionHandler;
          const own = (actionTypeId: string, handler: ActionHandler) => saved(actionTypeId, handler);
          bridge.registerActionHandler = own;
          active.onReplacedRegister?.(bridge.registerActionHandler === own);
          if (!active.noRenderHandler) saved(RENDER_WIDGET_ACTION_ID, renderHandler);
        } else if (!active.noRenderHandler) {
          bridge.registerActionHandler(RENDER_WIDGET_ACTION_ID, renderHandler);
        }
      },
      async unmount() {
        const active = plan;
        active.onUnmountStart?.(extensionId);
        try {
          await runOf(active.unmount);
          if (active.unmountFails) {
            unmountFailedAt = Date.now();
            unmountFailures += 1;
            throw new Error('the widget failed');
          }
          output?.remove();
          unmounted += 1;
        } finally {
          active.onUnmounted?.(extensionId);
        }
      },
    } as MfeEntryLifecycle;
  };
  const widgetOf = (data: Record<string, unknown> = { params: {}, transform: "{'value': 1}" }) =>
    ({ id: `${METRIC}1a2b3c4d-0000-4000-8000-${String((uuid += 1)).padStart(12, '0')}`, title: 'w', render: {}, data }) as unknown as WidgetInstance;

  interface Cell {
    states: string[];
    failures: { kind: string; message: string; retryable: boolean }[];
    container?: HTMLElement;
    drawn: () => boolean;
    ended: () => boolean;
    leave: () => void;
    rerun: (values: VariableValues) => void;
  }
  const start = (widget: WidgetInstance, dashboardId = DEMO_DASHBOARD_ID, rootFor = root): Cell => {
    const cell: Cell = { states: [], failures: [], drawn: () => false, ended: () => false, leave: () => undefined, rerun: () => undefined };
    const run = rootFor.runCell({
      dashboardId,
      widget,
      role: 'cell',
      shared: new SharedRequests({}, rootFor.host, rootFor.origin),
      update: (change) => {
        if ('container' in change) {
          cell.container = change.container;
          change.placed();
        } else {
          cell.states.push(change.state);
          if (change.failure) cell.failures.push({ kind: change.failure.kind, message: change.failure.message, retryable: change.failure.retryable });
        }
      },
    });
    cell.leave = run.leave;
    cell.rerun = run.rerun;
    cell.ended = run.ended;
    cell.drawn = () => cell.states.at(-1) === 'shown' && cell.container?.isConnected === true && cell.container.shadowRoot?.querySelector('output')?.textContent?.startsWith('drawn') === true;
    return cell;
  };
  /** The real extension id of a cell, read from the container the domain gave it. */
  const idOf = (cell: Cell) => cell.container?.dataset.widgetExtension ?? '';
  /** Spies on `executeActionsChain`, calls through, and returns the count of `unmount_ext` chains sent. */
  const countUnmountExt = () => {
    const unmountExt = root.registry!.typeSystem.resolveUnmountExtActionId();
    const sent: ActionsChain[] = [];
    const real = root.registry!.executeActionsChain.bind(root.registry);
    vi.spyOn(root.registry!, 'executeActionsChain').mockImplementation((chain) => {
      sent.push(chain);
      real(chain);
    });
    return () => sent.filter((chain) => chain.action.type === unmountExt).length;
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    errors.length = 0;
    unmounted = 0;
    mountIds = [];
    bridges = [];
    planForMount = null;
    mountPlan = new Map();
    bridgeById = new Map();
    mountedOk = 0;
    unmountFailures = 0;
    unmountFailedAt = undefined;
    aStepNeverEnds = false;
    vi.spyOn(console, 'error').mockImplementation((line) => void errors.push(String(line)));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    root = new DashboardRoot({ host: { loadFile: async () => DEMO_FILE, request: () => new Promise(() => undefined) }, entries: { [METRIC_ENTRY]: entry }, origin: 'http://localhost' });
    page = document.body.appendChild(document.createElement('div'));
    root.attach(page);
    started = 0;
    plans = [{ mount: 0, unmount: 0 }];
    expect((await root.load(DEMO_DASHBOARD_ID)).ok).toBe(true);
  });
  afterEach(async () => {
    page.remove();
    // A root whose unregister never ends never finishes its dispose: everything that can end has ended after this.
    let settled = false;
    void root.dispose().then(
      () => (settled = true),
      () => (settled = true),
    );
    await vi.advanceTimersByTimeAsync(120_000);
    // Restored before the assertion: a failing expectation must not leak the fake timers or the console
    // spies into the next test and hide the failure there.
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (!aStepNeverEnds) expect(settled).toBe(true);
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

  it('fails a cell at once with one mount failure when its widget mount rejects without a reason', async () => {
    plans = [{ mount: 0, unmount: 0, mountRejects: true }];
    const cell = start(widgetOf(), 'one');
    await vi.advanceTimersByTimeAsync(1);
    expect(cell.states.at(-1)).toBe('cannot-be-shown');
    expect(cell.failures).toHaveLength(1);
    expect(cell.failures[0]!.kind).toBe('mount');
    expect(cell.failures[0]!.message).toContain('the mount rejected without a reason');
  });

  it('fails a widget whose mount never ends at the root timeout of 30000 ms with one mount failure', async () => {
    plans = [{ mount: 'never', unmount: 'now' }];
    // The mount of the widget never ends, so the dispose in afterEach never settles.
    aStepNeverEnds = true;
    const cell = start(widgetOf(), 'one');
    for (let step = 0; step < 50; step += 1) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(cell.failures).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(cell.failures).toHaveLength(1);
    expect(cell.failures[0]!.kind).toBe('mount');
    expect(cell.failures[0]!.message).toContain('mount_ext did not finish within 30000 ms');
  });

  it('ends a registration wait at once on dispose: no line, no mount, no timer, and a late end changes nothing', async () => {
    const real = root.registry!.registerExtension.bind(root.registry);
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    vi.spyOn(root.registry!, 'registerExtension').mockImplementationOnce(async (extension) => (await gate, real(extension as never)));
    const widget = widgetOf();
    const other = widgetOf();
    start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    expect(root.registry!.registerExtension).toHaveBeenCalledTimes(1);
    const shown = start(other, 'one');
    await vi.advanceTimersByTimeAsync(100);
    expect(shown.drawn()).toBe(true);
    const before = errors.length;
    const disposing = root.dispose();
    await vi.advanceTimersByTimeAsync(100);
    expect(shown.failures).toEqual([]);
    expect(errors.length).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
    open();
    await vi.advanceTimersByTimeAsync(1_000);
    await disposing;
    expect(shown.failures).toEqual([]);
    expect(errors.length).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('takes every other widget off the page on dispose while the unmount of one never ends', async () => {
    plans = [{ mount: 10, unmount: 'never' }, { mount: 10, unmount: 5 }];
    aStepNeverEnds = true;
    const cells = [start(widgetOf(), 'one'), start(widgetOf(), 'one'), start(widgetOf(), 'two')];
    await vi.advanceTimersByTimeAsync(200);
    expect(cells.map((cell) => cell.drawn())).toEqual([true, true, true]);
    void root.dispose();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(cells.map((cell) => cell.container!.isConnected)).toEqual([true, false, false]);
  });

  it('draws a cell whose release of another dashboard runs during its unregister, with one registered extension', async () => {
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
    await vi.advanceTimersByTimeAsync(1_000);
    expect(second.drawn()).toBe(true);
    expect(second.failures).toEqual([]);
    expect(idOf(second)).not.toBe(idOf(first));
    expect(root.registry!.getExtensionsForDomain(WIDGETS_DOMAIN_ID)).toHaveLength(1);
  });

  it('asks registerExtension with no timer turn after a first showing starts: an id with no work waits for nothing', async () => {
    const registering = vi.spyOn(root.registry!, 'registerExtension');
    registering.mockClear();
    const widget = widgetOf();
    start(widget);
    // The ask is there already, on the microtasks alone: the loop gives the schedule its microtasks and fires no
    // timer, so a timer turn is not needed for it.
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
    expect(registering).toHaveBeenCalledTimes(1);
  });

  it('draws the second cell of an id whose first cell left while its widget mounted, at every moment after that mount ended', async () => {
    // One mount of 100 ms and one unmount of 50 ms for every widget of the test: the first cell's
    // unmount waits for its mount, so the `mounted` event of that mount settles before the unmount
    // begins, and the second cell starts while that unmount runs.
    plans = [{ mount: 100, unmount: 50 }];
    const lost: string[] = [];
    for (const leaveAt of [0, 1, 100])
      for (const startAt of [101, 120, 149]) {
        const widget = widgetOf();
        const first = start(widget, 'one');
        // The leave runs from a timer of its own, so at 100 ms it runs before the mount's own timer
        // and the `mounted` event of that mount settles after the leave, as the race under test needs.
        setTimeout(first.leave, leaveAt);
        let second: Cell | undefined;
        setTimeout(() => void (second = start(widget, 'two')), startAt);
        // The registration is microtask work: it completes before any timer fires, so the leave at
        // 0 ms still reaches an id whose mount is in flight.
        for (let step = 0; step < 50; step += 1) await Promise.resolve();
        await vi.advanceTimersByTimeAsync(1_000);
        if (!second!.drawn() || second!.failures.length)
          lost.push(`left at ${leaveAt}, second at ${startAt}: ${second!.states.join(',')} / ${second!.failures.map((one) => `${one.kind}: ${one.message}`).join('; ')}`);
      }
    expect(lost).toEqual([]);
  });

  it('draws a cell that starts during a failing unmount at once and one that starts after it', async () => {
    plans = [
      { mount: 100, unmount: 50, unmountFails: true },
      { mount: 'now', unmount: 'now' },
    ];
    const widget = widgetOf();
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(100);
    expect(first.drawn()).toBe(true);
    first.leave();
    for (let step = 0; step < 50; step += 1) await Promise.resolve();
    const during = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1);
    expect(during.drawn()).toBe(true);
    await vi.advanceTimersByTimeAsync(49);
    expect(during.drawn()).toBe(true);
    expect(during.failures).toEqual([]);
    expect(unmountFailedAt).toBeDefined();
    const after = start(widget, 'three');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(after.drawn()).toBe(true);
    expect(after.failures).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('draws a cell that starts after the unmount of a first that left during its mount failed', async () => {
    // The leave runs from a timer while the widget mounts, so the unmount begins when that mount
    // ends: it runs from 100 to 150 ms and fails then. A cell that starts at 200 ms mounts the id
    // again and draws. The draw is the part that counts: when the domain does not report the
    // unmount as it begins, the root takes the mount the first cell got as still good and shows
    // this cell at once with an empty widget instead.
    plans = [{ mount: 100, unmount: 50, unmountFails: true }];
    const widget = widgetOf();
    const first = start(widget, 'one');
    setTimeout(first.leave, 0);
    let second: Cell | undefined;
    setTimeout(() => void (second = start(widget, 'two')), 200);
    // The registration is microtask work: it completes before any timer fires, so the leave at
    // 0 ms still reaches an id whose mount is in flight.
    for (let step = 0; step < 50; step += 1) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(second!.drawn()).toBe(true);
    expect(second!.failures).toEqual([]);
  });

  it('frees the id as soon as the failed mount ended when its dashboard is released while the failing unmount runs', async () => {
    plans = [
      { mount: 100, unmount: 50, unmountFails: true },
      { mount: 'now', unmount: 'now' },
    ];
    const widget = widgetOf();
    const first = start(widget, 'one');
    setTimeout(first.leave, 0);
    let during: Cell | undefined;
    setTimeout(() => void (during = start(widget, 'one')), 120);
    for (let step = 0; step < 50; step += 1) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(130);
    expect(during!.states.at(-1)).not.toBe('cannot-be-shown');
    const firstId = mountIds[0]!;
    const duringId = idOf(during!);
    expect(firstId).not.toBe('');
    expect(duringId).toBe(mountIds[1]);
    expect(duringId).not.toBe(firstId);
    // The dashboard of the cell that starts while the failing unmount runs is released while that unmount runs.
    during!.leave();
    void root.release('one');
    await vi.advanceTimersByTimeAsync(20);
    expect(unmountFailedAt).toBeDefined();
    // The next cell takes the id of the cell that started during the failing unmount, whose own end count settled.
    const second = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(50);
    expect(second.drawn()).toBe(true);
    expect(second.failures).toEqual([]);
    expect(idOf(second)).toBe(duringId);
    // Once the end of the failed unmount has been counted down, the first id is free again and the last cell takes it.
    const last = start(widget, 'three');
    await vi.advanceTimersByTimeAsync(50);
    expect(last.drawn()).toBe(true);
    expect(last.failures).toEqual([]);
    expect(idOf(last)).toBe(firstId);
    expect(idOf(last)).not.toBe(duringId);
  });

  it('leaves a new cell drawn when the chain of a cell that left before its render_widget settled times out', async () => {
    plans = [
      { mount: 'now', unmount: 'now', renderHangs: true },
      { mount: 'now', unmount: 'now' },
    ];
    const widget = widgetOf();
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(100);
    expect(first.failures).toEqual([]);
    first.leave();
    await vi.advanceTimersByTimeAsync(100);
    const second = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(100);
    expect(second.drawn()).toBe(true);
    expect(second.failures).toEqual([]);
    const unmountedBefore = unmounted;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(second.drawn()).toBe(true);
    expect(unmounted).toBe(unmountedBefore);
    expect(second.failures).toEqual([]);
    expect(first.failures).toEqual([]);
    expect(errors).toEqual([]);
  });

  /** Runs one pair of cells of a new widget per moment: the first leaves `leaveAt` microtasks after its start, the second starts `after` later. */
  const pairs = async () => {
    const seen: { at: string; first: Cell; second: Cell; mounts: number }[] = [];
    for (let leaveAt = 0; leaveAt < 40; leaveAt += 1)
      for (const after of [0, 1]) {
        const widget = widgetOf();
        const before = started;
        const first = start(widget, 'one');
        for (let step = 0; step < leaveAt; step += 1) await Promise.resolve();
        first.leave();
        if (after) await Promise.resolve();
        const second = start(widget, 'two');
        await vi.advanceTimersByTimeAsync(1_000);
        seen.push({ at: `left after ${leaveAt} microtasks, second ${after} later`, first, second, mounts: started - before });
      }
    // The moments reach from before the first mount ended to after its unmount began.
    expect(seen[0]!.mounts).toBe(1);
    expect(seen.at(-1)!.mounts).toBe(2);
    return seen;
  };

  it('draws the second cell whenever the first left around the end of its mount, at every step of it', async () => {
    plans = [{ mount: 'now', unmount: 'now' }];
    const seen = await pairs();
    expect(seen.filter(({ second }) => !second.drawn()).map(({ at, second }) => `${at}: ${second.states.join(',')}`)).toEqual([]);
    expect(seen.flatMap(({ second }) => second.failures)).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('shows no failure and writes no line for the leave a second cell replaced during the mount', async () => {
    plans = [{ mount: 100, unmount: 0 }];
    const others = (['warn', 'info', 'log', 'debug'] as const).map((level) => vi.spyOn(console, level).mockClear().mockImplementation(() => undefined));
    const widget = widgetOf();
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(50);
    first.leave();
    await vi.advanceTimersByTimeAsync(10);
    const second = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(started).toBe(2);
    expect(second.drawn()).toBe(true);
    expect(idOf(second)).not.toBe(idOf(first));
    for (const cell of [first, second]) {
      expect(cell.states).not.toContain('cannot-be-shown');
      expect(cell.failures).toEqual([]);
    }
    expect(errors).toEqual([]);
    for (const other of others) expect(other).not.toHaveBeenCalled();
  });

  it('fails the second cell when its render_widget falls back, whenever the first left before its own', async () => {
    plans = [{ mount: 'now', unmount: 'now', refusesRender: true }];
    const seen = await pairs();
    const wrong = seen.filter(({ second }) => second.states.at(-1) !== 'cannot-be-shown' || second.failures.map(({ kind }) => kind).join() !== 'render_widget');
    expect(wrong.map(({ at, second }) => `${at}: ${second.states.join(',')} / ${second.failures.map(({ kind }) => kind).join()}`)).toEqual([]);
  });

  it('fails both cells when their widget refuses render_widget, each with its own failure and line, and unmounts each once', async () => {
    plans = [{ mount: 100, unmount: 'now', refusesRender: true }];
    const widget = widgetOf();
    const one = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(50);
    const two = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1_000);
    for (const [cell, name] of [
      [one, 'one'],
      [two, 'two'],
    ] as const) {
      expect(cell.states.at(-1)).toBe('cannot-be-shown');
      expect(cell.failures).toHaveLength(1);
      expect(cell.failures[0]!.kind).toBe('render_widget');
      expect(cell.failures[0]!.message).toContain(`dashboard ${name},`);
    }
    expect(errors).toHaveLength(2);
    expect(unmounted).toBe(2);
  });

  it('shows a cell whose widget registers no render_widget handler cannot-be-shown, with one failure and one unmount', async () => {
    plans = [{ mount: 'now', unmount: 'now', noRenderHandler: true }];
    const cell = start(widgetOf(), 'one');
    await vi.advanceTimersByTimeAsync(100);
    expect(cell.states.at(-1)).toBe('cannot-be-shown');
    expect(cell.failures).toHaveLength(1);
    expect(cell.failures[0]!.kind).toBe('render_widget');
    expect(cell.failures[0]!.message).toContain('the render_widget chain ended in fallback or timed out');
    expect(errors).toHaveLength(1);
    expect(unmounted).toBe(1);
  });

  it('keeps the first widget mounted when only the second cell fails render_widget, and unmounts each once', async () => {
    plans = [
      { mount: 'now', unmount: 'now' },
      { mount: 'now', unmount: 'now', refusesRender: true },
    ];
    const widget = widgetOf();
    const one = start(widget, 'one');
    const two = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(one.failures).toEqual([]);
    expect(one.drawn()).toBe(true);
    expect(two.states.at(-1)).toBe('cannot-be-shown');
    expect(two.failures).toHaveLength(1);
    expect(two.failures[0]!.kind).toBe('render_widget');
    expect(unmounted).toBe(1);
    one.leave();
    await vi.advanceTimersByTimeAsync(10);
    expect(unmounted).toBe(2);
  });

  it('reports one failure when both render_widget chains of a cell fall back', async () => {
    plans = [{ mount: 'now', unmount: 'now', renderHangs: true }];
    vi.spyOn(root.host, 'request').mockResolvedValue({ value: 1 });
    const widget = widgetOf({ request: { method: 'GET', path: '/api/one' }, transform: "{'value': 1}" });
    const cell = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(100);
    cell.rerun({});
    await vi.advanceTimersByTimeAsync(100);
    expect(cell.failures).toEqual([]);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(cell.failures).toHaveLength(1);
    expect(cell.failures[0]!.kind).toBe('render_widget');
    expect(cell.failures[0]!.message).toContain('the render_widget chain ended in fallback or timed out');
    expect(errors.filter((line) => line.includes('the render_widget chain ended in fallback or timed out'))).toHaveLength(1);
  });

  it('sends history none on every mount_ext and unmount_ext', async () => {
    const actions: ActionsChain['action'][] = [];
    const real = root.registry!.executeActionsChain.bind(root.registry);
    vi.spyOn(root.registry!, 'executeActionsChain').mockImplementation((chain) => {
      actions.push(chain.action);
      real(chain);
    });
    const widget = widgetOf();
    const cell = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(100);
    cell.leave();
    await vi.advanceTimersByTimeAsync(100);
    const subjectActions = actions.filter((action) => action.payload && 'subject' in action.payload);
    expect(subjectActions.length).toBe(2);
    for (const action of subjectActions) expect(action.payload!.history).toBe('none');
  });

  it('lets go of the extension when the first mount fails, so a second cell that fails render_widget unmounts its own widget once', async () => {
    plans = [
      { mount: 0, unmount: 0, mountRejects: true },
      { mount: 0, unmount: 'now', refusesRender: true },
    ];
    const unmountsSent = countUnmountExt();
    const widget = widgetOf();
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    expect(first.states.at(-1)).toBe('cannot-be-shown');
    expect(first.failures).toHaveLength(1);
    expect(first.failures[0]!.kind).toBe('mount');
    expect(unmounted).toBe(0);
    const second = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(first.states.at(-1)).toBe('cannot-be-shown');
    expect(first.failures).toHaveLength(1);
    expect(second.states.at(-1)).toBe('cannot-be-shown');
    expect(second.failures).toHaveLength(1);
    expect(second.failures[0]!.kind).toBe('render_widget');
    expect(unmounted).toBe(1);
    expect(unmountsSent()).toBe(1);
  });

  it('does not unmount a widget whose only mount rejects, writes no extra line, and draws a later cell', async () => {
    plans = [
      { mount: 0, unmount: 'now', mountRejects: true },
      { mount: 0, unmount: 'now' },
    ];
    const widget = widgetOf();
    const cell = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    expect(cell.states.at(-1)).toBe('cannot-be-shown');
    expect(cell.failures).toHaveLength(1);
    expect(cell.failures[0]!.kind).toBe('mount');
    expect(unmounted).toBe(0);
    expect(errors).toEqual([expect.stringContaining('the mount rejected without a reason')]);
    const next = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(next.drawn()).toBe(true);
    expect(next.failures).toEqual([]);
  });

  it('sends no unmount_ext when the extension registration is rejected, and draws a later cell', async () => {
    const real = root.registry!.registerExtension.bind(root.registry);
    vi.spyOn(root.registry!, 'registerExtension')
      .mockRejectedValueOnce(new Error('registration refused'))
      .mockImplementation((extension) => real(extension as never));
    const unmountsSent = countUnmountExt();
    const widget = widgetOf();
    const cell = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    expect(cell.states.at(-1)).toBe('cannot-be-shown');
    expect(cell.failures).toHaveLength(1);
    expect(cell.failures[0]!.kind).toBe('mount');
    expect(unmountsSent()).toBe(0);
    const next = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(next.drawn()).toBe(true);
    expect(next.failures).toEqual([]);
  });

  it('lets go of the extension when its registration is rejected, so a second cell that fails render_widget unmounts the widget once', async () => {
    plans = [{ mount: 0, unmount: 'now', refusesRender: true }];
    vi.spyOn(root.registry!, 'registerExtension').mockRejectedValueOnce(new Error('registration refused'));
    const widget = widgetOf();
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    expect(first.failures.map(({ kind }) => kind)).toEqual(['mount']);
    const second = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(second.failures.map(({ kind }) => kind)).toEqual(['render_widget']);
    expect(unmounted).toBe(1);
  });

  it('sends no further unmount_ext when a cell whose mount rejected leaves', async () => {
    plans = [{ mount: 0, unmount: 'now', mountRejects: true }];
    const unmountsSent = countUnmountExt();
    const cell = start(widgetOf(), 'one');
    await vi.advanceTimersByTimeAsync(1);
    expect(cell.states.at(-1)).toBe('cannot-be-shown');
    expect(unmountsSent()).toBe(1);
    cell.leave();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(unmountsSent()).toBe(1);
    expect(unmounted).toBe(0);
  });

  it('unmounts the widget once when its only cell timed out and the mount ends at 45 s', async () => {
    plans = [{ mount: 45_000, unmount: 'now' }];
    const unmountsSent = countUnmountExt();
    const cell = start(widgetOf(), 'one');
    await vi.advanceTimersByTimeAsync(29_999);
    expect(cell.failures).toEqual([]);
    expect(unmountsSent()).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(cell.failures).toHaveLength(1);
    expect(cell.failures[0]!.kind).toBe('mount');
    expect(unmountsSent()).toBe(1);
    expect(unmounted).toBe(0);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(unmounted).toBe(1);
    expect(unmountsSent()).toBe(1);
  });

  it('unmounts the widget once when its only cell timed out and the mount ends after the unmount_ext chain timed out', async () => {
    plans = [{ mount: 70_000, unmount: 'now' }];
    const unmountsSent = countUnmountExt();
    const cell = start(widgetOf(), 'one');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(cell.failures).toHaveLength(1);
    expect(cell.failures[0]!.kind).toBe('mount');
    expect(unmountsSent()).toBe(1);
    expect(unmounted).toBe(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(unmounted).toBe(0);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(unmounted).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(unmounted).toBe(1);
    expect(unmountsSent()).toBe(1);
  });

  it('sends no further unmount_ext when the cell whose late mount is still running leaves at 50 s', async () => {
    plans = [{ mount: 70_000, unmount: 'now' }];
    const unmountsSent = countUnmountExt();
    const cell = start(widgetOf(), 'one');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(cell.failures).toHaveLength(1);
    expect(cell.failures[0]!.kind).toBe('mount');
    expect(unmountsSent()).toBe(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(unmounted).toBe(0);
    cell.leave();
    await vi.advanceTimersByTimeAsync(1);
    expect(unmountsSent()).toBe(1);
    await vi.advanceTimersByTimeAsync(19_998);
    expect(unmounted).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(unmounted).toBe(1);
    expect(unmountsSent()).toBe(1);
  });

  describe('every running cell gets an extension of its own', () => {
    const UNEXPECTED = 'the widget was unmounted by an unmount_ext the root did not send';

    it('draws a replacement at once with its own id when the old render_widget is refused after the leave', async () => {
      let refuse!: () => void;
      const gate = new Promise<void>((resolve) => (refuse = resolve));
      plans = [
        { mount: 'now', unmount: 'now', renderAfter: gate, renderRejects: true },
        { mount: 'now', unmount: 'now' },
      ];
      const widget = widgetOf();
      const first = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      expect(first.states).toContain('shown');
      const oldId = idOf(first);
      expect(oldId).not.toBe('');
      first.leave();
      const second = start(widget, 'two');
      await vi.advanceTimersByTimeAsync(1);
      expect(second.drawn()).toBe(true);
      const newId = idOf(second);
      expect(newId).not.toBe(oldId);
      refuse();
      await vi.advanceTimersByTimeAsync(31_000);
      expect(second.drawn()).toBe(true);
      expect(second.states).not.toContain('cannot-be-shown');
      expect(second.failures).toEqual([]);
      expect(errors).toEqual([]);
    });

    it('draws a replacement at once with its own id when the old render_widget times out after 30 s', async () => {
      plans = [
        { mount: 'now', unmount: 'now', renderHangs: true },
        { mount: 'now', unmount: 'now' },
      ];
      const widget = widgetOf();
      const first = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      expect(first.states).toContain('shown');
      const oldId = idOf(first);
      first.leave();
      const second = start(widget, 'two');
      await vi.advanceTimersByTimeAsync(1);
      expect(second.drawn()).toBe(true);
      const newId = idOf(second);
      expect(newId).not.toBe(oldId);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(second.drawn()).toBe(true);
      expect(second.states).not.toContain('cannot-be-shown');
      expect(second.failures).toEqual([]);
      expect(errors).toEqual([]);
    });

    it('replaces a cell at every microtask step of its registration, its mount and its unmount', async () => {
      const lost: string[] = [];
      // Registration: leave at each microtask step and start the replacement 0 or 1 microtask later.
      for (let leaveAt = 0; leaveAt < 24; leaveAt += 1)
        for (const after of [0, 1]) {
          const widget = widgetOf();
          const first = start(widget, 'one');
          for (let step = 0; step < leaveAt; step += 1) await Promise.resolve();
          first.leave();
          if (after) await Promise.resolve();
          const second = start(widget, 'two');
          await vi.advanceTimersByTimeAsync(100);
          if (!second.drawn() || second.failures.length || first.states.includes('cannot-be-shown')) lost.push(`registration left ${leaveAt} after ${after}: ${second.states.join(',')} / ${second.failures.map((one) => one.kind).join()}`);
          const oldId = idOf(first);
          if (oldId && idOf(second) === oldId) lost.push(`registration left ${leaveAt} after ${after}: same id`);
        }
      // Mount and unmount: the file's pairs() walks the microtask steps through both.
      plans = [{ mount: 'now', unmount: 'now' }];
      const seen = await pairs();
      for (const { at, first, second } of seen) {
        if (!second.drawn() || second.failures.length || first.states.includes('cannot-be-shown')) lost.push(`mount/unmount ${at}: ${second.states.join(',')} / ${second.failures.map((one) => one.kind).join()}`);
        const oldId = idOf(first);
        if (oldId && idOf(second) === oldId) lost.push(`mount/unmount ${at}: same id`);
      }
      expect(lost).toEqual([]);
      expect(errors).toEqual([]);
    });

    it('gives the first number to a third cell after everything of the first two ended', async () => {
      plans = [{ mount: 'now', unmount: 'now' }];
      const widget = widgetOf();
      const first = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      const firstId = idOf(first);
      expect(firstId).not.toBe('');
      first.leave();
      const second = start(widget, 'two');
      await vi.advanceTimersByTimeAsync(1);
      expect(second.drawn()).toBe(true);
      expect(idOf(second)).not.toBe(firstId);
      second.leave();
      await vi.advanceTimersByTimeAsync(100);
      const third = start(widget, 'three');
      await vi.advanceTimersByTimeAsync(100);
      expect(third.drawn()).toBe(true);
      expect(idOf(third)).toBe(firstId);
      expect(errors).toEqual([]);
    });

    it('keeps a number out of use while the old mount hangs, even past 30 s', async () => {
      plans = [
        { mount: 'never', unmount: 'now' },
        { mount: 'now', unmount: 'now' },
      ];
      aStepNeverEnds = true;
      const widget = widgetOf();
      const first = start(widget, 'one');
      for (let step = 0; step < 100; step += 1) await Promise.resolve();
      const oldId = mountIds[0]!;
      expect(oldId).toBeDefined();
      await vi.advanceTimersByTimeAsync(31_000);
      expect(first.failures.map((one) => one.kind)).toEqual(['mount']);
      const second = start(widget, 'two');
      await vi.advanceTimersByTimeAsync(100);
      expect(second.drawn()).toBe(true);
      expect(idOf(second)).not.toBe(oldId);
      expect(second.failures).toEqual([]);
    });

    it('keeps a number out of use while the old unmount hangs, even past 30 s', async () => {
      plans = [
        { mount: 'now', unmount: 'never' },
        { mount: 'now', unmount: 'now' },
      ];
      aStepNeverEnds = true;
      const widget = widgetOf();
      const first = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      const oldId = idOf(first);
      expect(oldId).not.toBe('');
      first.leave();
      await vi.advanceTimersByTimeAsync(31_000);
      const second = start(widget, 'two');
      await vi.advanceTimersByTimeAsync(100);
      expect(second.drawn()).toBe(true);
      expect(idOf(second)).not.toBe(oldId);
      expect(second.failures).toEqual([]);
      expect(errors).toEqual([]);
    });

    it('keeps a number out of use while the old render_widget handler hangs, even past 30 s', async () => {
      plans = [
        { mount: 'now', unmount: 'now', renderHangs: true },
        { mount: 'now', unmount: 'now' },
      ];
      const widget = widgetOf();
      const first = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      const oldId = idOf(first);
      expect(oldId).not.toBe('');
      first.leave();
      await vi.advanceTimersByTimeAsync(31_000);
      const second = start(widget, 'two');
      await vi.advanceTimersByTimeAsync(100);
      expect(second.drawn()).toBe(true);
      expect(idOf(second)).not.toBe(oldId);
      expect(second.failures).toEqual([]);
      expect(errors).toEqual([]);
    });

    it('draws a widget that puts its own registerActionHandler delegate in place and keeps its render handler counted while it hangs', async () => {
      let ownReturned = false;
      plans = [
        { mount: 'now', unmount: 'now', swapsRegister: true, drawsFirst: true, renderHangs: true, onReplacedRegister: (same) => (ownReturned = same) },
        { mount: 'now', unmount: 'now' },
      ];
      const widget = widgetOf();
      const first = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      expect(first.failures).toEqual([]);
      expect(first.drawn()).toBe(true);
      expect(ownReturned).toBe(true);
      const oldId = idOf(first);
      expect(oldId).not.toBe('');
      first.leave();
      await vi.advanceTimersByTimeAsync(1);
      const second = start(widget, 'two');
      await vi.advanceTimersByTimeAsync(100);
      expect(second.drawn()).toBe(true);
      expect(idOf(second)).not.toBe(oldId);
      expect(second.failures).toEqual([]);
      expect(errors).toEqual([]);
    });

    it('never makes a new cell wait for a hung mount, a hung unmount or a hung registration', async () => {
      plans = [
        { mount: 'never', unmount: 'now' },
        { mount: 'now', unmount: 'never' },
        { mount: 'now', unmount: 'now' },
        { mount: 'now', unmount: 'now' },
        { mount: 'now', unmount: 'now' },
      ];
      aStepNeverEnds = true;
      const hungMount = widgetOf();
      const hungUnmount = widgetOf();
      const hungRegistration = widgetOf();
      const firstMount = start(hungMount, 'one');
      const firstUnmount = start(hungUnmount, 'two');
      await vi.advanceTimersByTimeAsync(1);
      const oldMountId = mountIds[0]!;
      const oldUnmountId = idOf(firstUnmount);
      expect(oldUnmountId).not.toBe('');
      firstUnmount.leave();
      // Hold the registration of the third widget's old cell.
      const realRegister = root.registry!.registerExtension.bind(root.registry);
      let open!: () => void;
      const gate = new Promise<void>((resolve) => (open = resolve));
      vi.spyOn(root.registry!, 'registerExtension').mockImplementationOnce(async (extension) => {
        await gate;
        return realRegister(extension as never);
      });
      start(hungRegistration, 'three');
      await vi.advanceTimersByTimeAsync(1);
      const replacementMount = start(hungMount, 'four');
      const replacementUnmount = start(hungUnmount, 'five');
      const replacementRegistration = start(hungRegistration, 'six');
      await vi.advanceTimersByTimeAsync(100);
      expect(replacementMount.drawn()).toBe(true);
      expect(replacementUnmount.drawn()).toBe(true);
      expect(replacementRegistration.drawn()).toBe(true);
      expect(idOf(replacementMount)).not.toBe(oldMountId);
      expect(idOf(replacementUnmount)).not.toBe(oldUnmountId);
      expect([replacementMount, replacementUnmount, replacementRegistration].flatMap((cell) => cell.failures)).toEqual([]);
      expect(errors).toEqual([]);
      expect(firstMount.states.at(-1)).not.toBe('cannot-be-shown');
      open();
      await vi.advanceTimersByTimeAsync(100);
    });

    it('reuses one id and one MF load key over clean visits, two at once, and clean visits again', async () => {
      plans = [{ mount: 'now', unmount: 'now' }];
      started = 0;
      const mfLoad = vi.spyOn(MfeHandlerMF.prototype, 'load');
      const loaded = new Map<string, MfeEntryLifecycle>();
      mfLoad.mockImplementation(async (_entry, key) => {
        const k = String(key);
        if (!loaded.has(k)) loaded.set(k, entry());
        return loaded.get(k)!;
      });
      const mfRoot = new DashboardRoot({
        host: { loadFile: async () => DEMO_FILE, request: () => new Promise(() => undefined) },
        origin: globalThis.location.origin,
        bundleOrigins: [globalThis.location.origin],
      });
      const saved = root;
      root = mfRoot;
      try {
        mfRoot.attach(page);
        expect((await mfRoot.load(DEMO_DASHBOARD_ID)).ok).toBe(true);
        const widget = widgetOf();
        const visit = async () => {
          const cell = start(widget, DEMO_DASHBOARD_ID, mfRoot);
          await vi.advanceTimersByTimeAsync(10);
          expect(cell.drawn()).toBe(true);
          cell.leave();
          await vi.advanceTimersByTimeAsync(10);
        };
        for (let time = 0; time < 100; time += 1) await visit();
        const keys = () => mfLoad.mock.calls.map(([, key]) => String(key));
        expect(new Set(keys()).size).toBe(1);
        expect(keys()).toHaveLength(1);
        const two = [start(widget, DEMO_DASHBOARD_ID, mfRoot), start(widget, DEMO_DASHBOARD_ID, mfRoot)];
        await vi.advanceTimersByTimeAsync(10);
        expect(two.map((cell) => cell.drawn())).toEqual([true, true]);
        expect(idOf(two[0]!)).not.toBe(idOf(two[1]!));
        expect(new Set(keys()).size).toBe(2);
        expect(keys()).toHaveLength(2);
        for (const cell of two) cell.leave();
        await vi.advanceTimersByTimeAsync(10);
        for (let time = 0; time < 100; time += 1) await visit();
        expect(new Set(keys()).size).toBe(2);
        expect(keys()).toHaveLength(2);
        expect(mfRoot.registry!.getExtensionsForDomain(WIDGETS_DOMAIN_ID)).toHaveLength(2);
      } finally {
        root = saved;
        const disposing = mfRoot.dispose();
        await vi.advanceTimersByTimeAsync(100);
        await disposing;
      }
    });

    it('draws two dashboards of one root showing one widget at once, each with its own container and data', async () => {
      plans = [
        { mount: 'now', unmount: 'now', echo: true },
        { mount: 'now', unmount: 'now', echo: true },
      ];
      const widget = widgetOf({ params: {}, transform: "{'value': 1}" });
      const other = { ...widget, data: { params: {}, transform: "{'value': 2}" } } as unknown as WidgetInstance;
      const one = start(widget, 'one');
      const two = start(other, 'two');
      await vi.advanceTimersByTimeAsync(1);
      expect(one.drawn()).toBe(true);
      expect(two.drawn()).toBe(true);
      expect(one.container).not.toBe(two.container);
      expect(one.container!.shadowRoot?.querySelector('output')?.textContent).toBe('drawn:1');
      expect(two.container!.shadowRoot?.querySelector('output')?.textContent).toBe('drawn:2');
      expect(idOf(one)).not.toBe(idOf(two));
      expect(errors).toEqual([]);
    });

    it('fails only the dashboard whose cell is refused, in either order', async () => {
      for (const refused of ['one', 'two'] as const) {
        plans = [
          { mount: 'now', unmount: 'now', refusesRender: refused === 'one' },
          { mount: 'now', unmount: 'now', refusesRender: refused === 'two' },
        ];
        started = 0;
        const widget = widgetOf();
        const one = start(widget, 'one');
        const two = start(widget, 'two');
        await vi.advanceTimersByTimeAsync(1_000);
        const failed = refused === 'one' ? one : two;
        const kept = refused === 'one' ? two : one;
        expect(kept.drawn()).toBe(true);
        expect(kept.failures).toEqual([]);
        expect(failed.states.at(-1)).toBe('cannot-be-shown');
        expect(failed.failures).toHaveLength(1);
        expect(failed.failures[0]!.kind).toBe('render_widget');
        expect(failed.failures[0]!.message).toContain(`dashboard ${refused},`);
        expect(errors).toHaveLength(1);
        one.leave();
        two.leave();
        await vi.advanceTimersByTimeAsync(100);
        errors.length = 0;
      }
    });

    it('fails a widget that sends unmount_ext for its own extension once, at the start of the unmount', async () => {
      plans = [{ mount: 'now', unmount: 100 }];
      const widget = widgetOf();
      const cell = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      expect(cell.drawn()).toBe(true);
      const bridge = bridges[0]!;
      bridge.executeActionsChain({
        action: { type: root.registry!.typeSystem.resolveUnmountExtActionId(), target: WIDGETS_DOMAIN_ID, payload: { subject: bridge.extensionId, history: 'none' } },
      });
      expect(cell.states.at(-1)).toBe('cannot-be-shown');
      expect(cell.failures).toHaveLength(1);
      expect(cell.failures[0]!.kind).toBe('render_widget');
      expect(cell.failures[0]!.message).toContain(UNEXPECTED);
      expect(cell.failures[0]!.retryable).toBe(false);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain(UNEXPECTED);
      expect(unmounted).toBe(0);
      await vi.advanceTimersByTimeAsync(100);
      expect(unmounted).toBe(1);
      await vi.advanceTimersByTimeAsync(100);
      expect(cell.failures).toHaveLength(1);
      expect(errors).toHaveLength(1);
    });

    it('fails a self-unmounted cell while its data request is pending and drops the late answer', async () => {
      plans = [{ mount: 'now', unmount: 'now' }];
      let answer!: (value: unknown) => void;
      const pending = new Promise((resolve) => (answer = resolve));
      vi.spyOn(root.host, 'request').mockReturnValue(pending);
      const widget = widgetOf({ request: { method: 'GET', path: '/api/one' }, transform: "{'value': 1}" });
      const cell = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      expect(cell.states.at(-1)).toBe('loading');
      expect(bridges.length).toBe(1);
      const bridge = bridges[0]!;
      bridge.executeActionsChain({
        action: { type: root.registry!.typeSystem.resolveUnmountExtActionId(), target: WIDGETS_DOMAIN_ID, payload: { subject: bridge.extensionId, history: 'none' } },
      });
      expect(cell.states.at(-1)).toBe('cannot-be-shown');
      expect(cell.failures).toHaveLength(1);
      expect(cell.failures[0]!.kind).toBe('render_widget');
      expect(errors).toHaveLength(1);
      answer({ value: 1 });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(cell.states.at(-1)).toBe('cannot-be-shown');
      expect(cell.failures).toHaveLength(1);
      expect(cell.container).toBeUndefined();
      expect(errors).toHaveLength(1);
    });

    it('fails a self-unmounted cell once when its own unmount rejects', async () => {
      plans = [{ mount: 'now', unmount: 0, unmountFails: true }];
      const widget = widgetOf();
      const cell = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      expect(cell.drawn()).toBe(true);
      const bridge = bridges[0]!;
      bridge.executeActionsChain({
        action: { type: root.registry!.typeSystem.resolveUnmountExtActionId(), target: WIDGETS_DOMAIN_ID, payload: { subject: bridge.extensionId, history: 'none' } },
      });
      expect(cell.failures).toHaveLength(1);
      expect(cell.failures[0]!.kind).toBe('render_widget');
      expect(errors).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(cell.failures).toHaveLength(1);
      expect(errors).toHaveLength(1);
    });

    it('fails a widget that sends unmount_ext while mounting when the mount ends, as a render_widget failure', async () => {
      plans = [{ mount: 100, unmount: 0 }];
      const widget = widgetOf();
      const cell = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(50);
      expect(cell.failures).toEqual([]);
      expect(bridges).toHaveLength(1);
      const bridge = bridges[0]!;
      bridge.executeActionsChain({
        action: { type: root.registry!.typeSystem.resolveUnmountExtActionId(), target: WIDGETS_DOMAIN_ID, payload: { subject: bridge.extensionId, history: 'none' } },
      });
      await vi.advanceTimersByTimeAsync(49);
      expect(cell.failures).toEqual([]);
      await vi.advanceTimersByTimeAsync(2);
      expect(cell.states.at(-1)).toBe('cannot-be-shown');
      expect(cell.failures).toHaveLength(1);
      expect(cell.failures[0]!.kind).toBe('render_widget');
      expect(errors).toHaveLength(1);
    });

    it('refuses the mount_ext next after a widget unmounts itself, and draws the cells after it', async () => {
      plans = [{ mount: 'now', unmount: 'now' }];
      const widget = widgetOf();
      const cell = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      expect(cell.drawn()).toBe(true);
      const bridge = bridges[0]!;
      const mountId = root.registry!.typeSystem.resolveMountExtActionId();
      const unmountId = root.registry!.typeSystem.resolveUnmountExtActionId();
      bridge.executeActionsChain({
        action: { type: unmountId, target: WIDGETS_DOMAIN_ID, payload: { subject: bridge.extensionId, history: 'none' } },
        next: { action: { type: mountId, target: WIDGETS_DOMAIN_ID, payload: { subject: bridge.extensionId, history: 'none' } } },
      });
      await vi.advanceTimersByTimeAsync(1);
      expect(cell.failures).toHaveLength(1);
      expect(cell.failures[0]!.kind).toBe('render_widget');
      expect(unmounted).toBe(1);
      expect(started).toBe(1);
      const right = start(widget, 'two');
      await vi.advanceTimersByTimeAsync(100);
      expect(right.drawn()).toBe(true);
      const later = start(widget, 'three');
      await vi.advanceTimersByTimeAsync(100);
      expect(later.drawn()).toBe(true);
      for (const one of [cell, right, later]) one.leave();
      const released = Promise.all([root.release('one'), root.release('two'), root.release('three')]);
      await vi.advanceTimersByTimeAsync(100);
      await released;
      expect(document.querySelectorAll('[data-widget-extension]')).toHaveLength(0);
      expect(errors).toHaveLength(1);
    });

    it('refuses a mount_ext a widget sends after its cell left', async () => {
      plans = [{ mount: 'now', unmount: 'now' }];
      const widget = widgetOf();
      const cell = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      expect(cell.drawn()).toBe(true);
      const bridge = bridges[0]!;
      const mountId = root.registry!.typeSystem.resolveMountExtActionId();
      cell.leave();
      bridge.executeActionsChain({ action: { type: mountId, target: WIDGETS_DOMAIN_ID, payload: { subject: bridge.extensionId, history: 'none' } } });
      await vi.advanceTimersByTimeAsync(1);
      expect(cell.failures).toEqual([]);
      expect(unmounted).toBe(1);
      expect(started).toBe(1);
      expect(errors).toEqual([]);
      const right = start(widget, 'two');
      await vi.advanceTimersByTimeAsync(100);
      expect(right.drawn()).toBe(true);
      const later = start(widget, 'three');
      await vi.advanceTimersByTimeAsync(100);
      expect(later.drawn()).toBe(true);
      for (const one of [cell, right, later]) one.leave();
      const released = Promise.all([root.release('one'), root.release('two'), root.release('three')]);
      await vi.advanceTimersByTimeAsync(100);
      await released;
      expect(document.querySelectorAll('[data-widget-extension]')).toHaveLength(0);
      expect(errors).toEqual([]);
    });

    it('gives no failure for the root own unmounts by leave, release, prune and dispose', async () => {
      plans = [{ mount: 'now', unmount: 'now' }];
      const one = start(widgetOf(), 'one');
      await vi.advanceTimersByTimeAsync(1);
      const released = root.release('one');
      await released;
      one.leave();
      await vi.advanceTimersByTimeAsync(100);

      const two = start(widgetOf(), 'two');
      await vi.advanceTimersByTimeAsync(1);
      const pruned = root.prune('two', { id: 'two', title: '', layout: { cells: [] } } as never);
      await pruned;
      two.leave();
      await vi.advanceTimersByTimeAsync(100);

      const three = start(widgetOf(), 'three');
      await vi.advanceTimersByTimeAsync(1);
      const disposing = root.dispose();
      await vi.advanceTimersByTimeAsync(1_000);
      await disposing;

      expect([one, two, three].flatMap((cell) => cell.failures)).toEqual([]);
      expect([one, two, three].flatMap((cell) => cell.states)).not.toContain('cannot-be-shown');
      expect(errors).toEqual([]);
    });

    it('leaves a left cell unended when the root unmount arrives after its late mount and when it leaves drawn', async () => {
      plans = [
        { mount: 100, unmount: 'now' },
        { mount: 'now', unmount: 'now' },
      ];
      const late = start(widgetOf(), 'one');
      await vi.advanceTimersByTimeAsync(50);
      late.leave();
      const drawn = start(widgetOf(), 'two');
      await vi.advanceTimersByTimeAsync(50);
      expect(drawn.drawn()).toBe(true);
      drawn.leave();
      await vi.advanceTimersByTimeAsync(100);
      for (const cell of [late, drawn]) {
        expect(cell.failures).toEqual([]);
        expect(cell.ended()).toBe(false);
      }
      expect(errors).toEqual([]);
    });

    it('removes chain_failed and the chain field from declarations, schemas and sent actions, with exact fallbacks', async () => {
      const schemas = [WIDGETS_DOMAIN, ...BUNDLE_SCHEMAS];
      expect(JSON.stringify(schemas)).not.toContain('chain_failed');
      for (const schema of schemas) expect(JSON.stringify(schema)).not.toContain('"chain"');
      const mountId = root.registry!.typeSystem.resolveMountExtActionId();
      const unmountId = root.registry!.typeSystem.resolveUnmountExtActionId();
      expect((WIDGETS_DOMAIN as { actions: string[] }).actions).toEqual([mountId, unmountId, PICK_MARK_ACTION_ID]);
      const chains: ActionsChain[] = [];
      const real = root.registry!.executeActionsChain.bind(root.registry);
      vi.spyOn(root.registry!, 'executeActionsChain').mockImplementation((chain) => {
        chains.push(chain);
        real(chain);
      });
      const widget = widgetOf();
      const cell = start(widget, 'one');
      await vi.advanceTimersByTimeAsync(1);
      const id = idOf(cell);
      cell.leave();
      await vi.advanceTimersByTimeAsync(100);
      const mount = chains.find((chain) => chain.action.type === mountId)!;
      const render = chains.find((chain) => chain.action.type === RENDER_WIDGET_ACTION_ID)!;
      const rootUnmount = chains.find((chain) => chain.action.type === unmountId && chain.fallback === undefined)!;
      const unmount = { action: { type: unmountId, target: WIDGETS_DOMAIN_ID, payload: { subject: id, history: 'none' } } };
      expect(mount.fallback).toEqual(unmount);
      expect(render.fallback).toEqual(unmount);
      expect(mount.action.payload).toEqual({ subject: id, history: 'none' });
      expect(render.action.target).toBe(id);
      expect(rootUnmount.action.payload).toEqual({ subject: id, history: 'none' });
      const check = (value: unknown) => {
        if (Array.isArray(value)) return value.forEach(check);
        if (value === null || typeof value !== 'object') return;
        for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
          expect(key).not.toBe('chain');
          if (key === 'type' && typeof inner === 'string') expect(inner).not.toContain('chain_failed');
          if (key === 'history') expect(inner).toBe('none');
          check(inner);
        }
      };
      check(chains);
    });

    it('shares data and render stamp ids between two live cells of one widget while each shows its own data', async () => {
      const seen: { id: string; renderId: string; dataId: string }[] = [];
      const capture = (payload: Record<string, unknown>, extensionId: string) =>
        seen.push({
          id: extensionId,
          renderId: String((payload.render as { id?: string } | undefined)?.id ?? ''),
          dataId: String((payload.data as { id?: string } | undefined)?.id ?? ''),
        });
      plans = [
        { mount: 'now', unmount: 'now', echo: true, onRender: capture },
        { mount: 'now', unmount: 'now', echo: true, onRender: capture },
      ];
      const widget = widgetOf({ params: {}, transform: "{'value': 1}" });
      const other = { ...widget, data: { params: {}, transform: "{'value': 2}" } } as unknown as WidgetInstance;
      const one = start(widget, 'one');
      const two = start(other, 'two');
      await vi.advanceTimersByTimeAsync(1);
      expect(one.container!.shadowRoot?.querySelector('output')?.textContent).toBe('drawn:1');
      expect(two.container!.shadowRoot?.querySelector('output')?.textContent).toBe('drawn:2');
      expect(seen).toHaveLength(2);
      expect(seen[0]!.id).not.toBe(seen[1]!.id);
      expect(seen[0]!.renderId).toBe(seen[1]!.renderId);
      expect(seen[0]!.dataId).toBe(seen[1]!.dataId);
      expect(seen[0]!.renderId).not.toBe('');
      expect(seen[0]!.dataId).not.toBe('');
    });

    for (const ends of [45_000, 70_000])
      for (const action of ['leave', 'release', 'dispose'] as const)
        it(`unmounts once when a mount ends at ${ends} ms after a ${action}`, async () => {
          plans = [{ mount: ends, unmount: 'now' }];
          const cell = start(widgetOf(), 'one');
          await vi.advanceTimersByTimeAsync(1_000);
          let done = false;
          let pending: Promise<void> | undefined;
          if (action === 'leave') cell.leave();
          if (action === 'release') {
            cell.leave();
            pending = root.release('one').then(() => {
              done = true;
            });
          }
          if (action === 'dispose')
            pending = root.dispose().then(() => {
              done = true;
            });
          await vi.advanceTimersByTimeAsync(ends);
          expect(unmounted).toBe(1);
          await vi.advanceTimersByTimeAsync(100);
          expect(unmounted).toBe(1);
          expect(cell.failures).toEqual([]);
          if (pending) {
            await pending;
            expect(done).toBe(true);
          }
        });

    const runGeneratedOrders = async (from: number, to: number, extraIndex: number) => {
      const random = (seed: number) => {
        let state = seed | 0;
        return () => {
          state = (state + 0x6d2b79f5) | 0;
          let t = state;
          t = Math.imul(t ^ (t >>> 15), t | 1);
          t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      };
      const pick = <T,>(next: () => number, list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
      const savedRoot = root;
      const widgets = [
        widgetOf(),
        widgetOf(),
        widgetOf({ request: { method: 'GET', path: '/api/generated' }, transform: "{'value': int(response.value)}" }),
      ];
      const requestWidget = 2;
      const dashboards = ['one', 'two'];
      interface GenCell {
        readonly widgetIndex: number;
        readonly widgetId: string;
        readonly dashboardId: string;
        readonly plan: Plan;
        cell: Cell;
        extensionId?: string;
        reservedExtensionId?: string;
        registrationStarted: boolean;
        registrationPending: boolean;
        planQueued: boolean;
        planTaken: boolean;
        slotSeen: boolean;
        startedAt: number;
        mountStartedAt?: number;
        mountEndedAt?: number;
        mountRejectedAt?: number;
        mounted: boolean;
        mountRejected: boolean;
        mountSkipped: boolean;
        unmounted: boolean;
        renderStarted: boolean;
        rendersActive: number;
        renderStartedAt?: number;
        renderEndedAt?: number;
        left: boolean;
        leftFailures: number;
        selfUnmounted: boolean;
        rerunPending: boolean;
        rerunDuringMount: boolean;
        rerunBefore: number;
        staleRerun?: string;
        done: boolean;
        ready: boolean;
        readyAt: number;
        gatePending: boolean;
        gateOpen: boolean;
        settleGate?: (outcome: 'resolve' | 'reject') => void;
      }
      let seqRoot = savedRoot;
      let rootAlive = true;
      let seqChains: ActionsChain[] = [];
      const watched = new Set<DashboardRoot>();
      let sequenceCells: GenCell[] = [];
      const planByExtension = new Map<string, { record: GenCell; plan: Plan }>();
      let registrationDelay = 0;
      let unregisterDelay = 0;
      let requestValue = 0;
      const observedSlots = new Map<string, { work: number; renders: number }>();
      const bumpObserved = (id: string, field: 'work' | 'renders', delta: 1 | -1) => {
        const apply = () => {
          const slot = observedSlots.get(id) ?? { work: 0, renders: 0 };
          slot[field] += delta;
          observedSlots.set(id, slot);
          if (slot[field] < 0) throw new Error(`the test observed a negative ${field} count for ${id}: ${slot[field]}`);
        };
        if (delta < 0) setTimeout(apply, 0);
        else apply();
      };
      const coveredMicro = new Map<MicroOp, Set<number>>();
      const coveredRegistration = new Set<MicroOp>();
      let coveredPruneNamed = 0;
      let coveredRefreshes = 0;
      let overlappingRenders = 0;
      let totalUnmountFailures = 0;
      let coveredRerunDuringMount = 0;
      let coveredHungGate = 0;
      const slotAt = (watchedRoot: DashboardRoot, id: string) =>
        (watchedRoot as unknown as { slots: Map<string, { owner?: { dashboardId: string; widgetId: string; role: string }; dashboards: Set<string> }> }).slots.get(id);
      const watchRoot = (watchedRoot: DashboardRoot) => {
        if (watched.has(watchedRoot)) return;
        watched.add(watchedRoot);
        vi.spyOn(watchedRoot.host, 'request').mockImplementation(async () => ({ value: ++requestValue }));
        const registry = watchedRoot.registry!;
        const mountId = registry.typeSystem.resolveMountExtActionId();
        const realChain = registry.executeActionsChain.bind(registry);
        vi.spyOn(registry, 'executeActionsChain').mockImplementation((chain) => {
          seqChains.push(chain);
          if (chain.action.type === mountId) {
            const subject = String(chain.action.payload?.subject ?? '');
            const owner = slotAt(watchedRoot, subject)?.owner;
            const sameOwner = (one: GenCell) => owner !== undefined && one.widgetId === owner.widgetId && one.dashboardId === owner.dashboardId;
            const record =
              sequenceCells.find((one) => !one.planQueued && !one.left && one.registrationStarted && one.reservedExtensionId === subject) ??
              sequenceCells.find((one) => !one.planQueued && !one.left && sameOwner(one) && !one.registrationPending) ??
              sequenceCells.find((one) => !one.planQueued && !one.left && sameOwner(one));
            if (record) {
              record.planQueued = true;
              planByExtension.set(subject, { record, plan: record.plan });
            }
          }
          realChain(chain);
        });
        const realGetExtension = registry.getExtension.bind(registry);
        vi.spyOn(registry, 'getExtension').mockImplementation((id) => {
          const key = String(id);
          const owner = slotAt(watchedRoot, key)?.owner;
          if (owner) {
            const record = sequenceCells.find((one) => !one.slotSeen && !one.left && one.widgetId === owner.widgetId && one.dashboardId === owner.dashboardId);
            if (record) {
              record.slotSeen = true;
              record.reservedExtensionId = key;
            }
          }
          return realGetExtension(id as never);
        });
        const realRegister = registry.registerExtension.bind(registry);
        vi.spyOn(registry, 'registerExtension').mockImplementation((extension) => {
          const id = String((extension as { id: string }).id);
          const record = sequenceCells.find((one) => one.reservedExtensionId === id && !one.registrationStarted && !one.left);
          if (record) {
            record.registrationStarted = true;
            record.registrationPending = true;
          }
          bumpObserved(id, 'work', 1);
          const call = registrationDelay > 0 ? later(registrationDelay).then(() => realRegister(extension as never)) : realRegister(extension as never);
          return call.finally(() => {
            bumpObserved(id, 'work', -1);
            if (record) record.registrationPending = false;
          });
        });
        const realUnregister = registry.unregisterExtension.bind(registry);
        vi.spyOn(registry, 'unregisterExtension').mockImplementation((id) => {
          const key = String(id);
          bumpObserved(key, 'work', 1);
          const call = unregisterDelay > 0 ? later(unregisterDelay).then(() => realUnregister(id as never)) : realUnregister(id as never);
          return call.finally(() => bumpObserved(key, 'work', -1));
        });
      };
      planForMount = (extensionId) => {
        const queued = planByExtension.get(extensionId);
        if (!queued) throw new Error(`no plan for extension ${extensionId}`);
        planByExtension.delete(extensionId);
        queued.record.planTaken = true;
        return queued.plan;
      };
      let passed = false;
      try {
        watchRoot(savedRoot);
        const sequenceIndexes = [...Array.from({ length: to - from + 1 }, (_, offset) => from + offset), extraIndex];
        for (const index of sequenceIndexes) {
          const seed = (0x51f15eed + index * 0x9e3779b1) | 0;
          const next = random(seed);
          const steps: string[] = [];
          const scheduledBranch =
            index >= 300 ? undefined
            : index % 10 === 0 ? 'prelude-gate'
            : index % 10 === 2 ? 'prelude-rerun-mount'
            : index % 10 === 4 ? 'prelude-rerun'
            : index % 10 === 6 ? 'prelude-hung-gate'
            : index % 10 === 8 ? 'prelude-unmount-fail'
            : undefined;
          let branchDone: string | undefined;
          registrationDelay = index < 64 || index % 2 === 0 ? 100 : 0;
          unregisterDelay = index % 3 === 0 ? 20 : 0;
          if (index >= 300 && rootAlive) {
            const disposingRoot = seqRoot.dispose();
            await vi.advanceTimersByTimeAsync(250_000);
            await disposingRoot;
            rootAlive = false;
          }
          if (!rootAlive) {
            seqRoot = new DashboardRoot({
              host: { loadFile: async () => DEMO_FILE, request: () => new Promise(() => undefined) },
              entries: { [METRIC_ENTRY]: entry },
              origin: 'http://localhost',
            });
            seqRoot.attach(page);
            rootAlive = true;
            watchRoot(seqRoot);
            if (!(await seqRoot.load(DEMO_DASHBOARD_ID)).ok) throw new Error('the demo file did not load');
          }
          seqChains = [];
          sequenceCells = [];
          planByExtension.clear();
          bridgeById = new Map();
          mountPlan = new Map();
          started = 0;
          unmounted = 0;
          mountedOk = 0;
          unmountFailures = 0;
          errors.length = 0;
          requestValue = 0;
          observedSlots.clear();
          const cells: GenCell[] = [];
          sequenceCells = cells;
          const idsByWidget = widgets.map(() => new Set<string>());
          const unfinished = widgets.map(() => 0);
          const maxUnfinished = widgets.map(() => 0);
          const heldPromises: Promise<void>[] = [];
          let disposed = false;
          let disposing: Promise<void> | undefined;
          let caught: unknown;
          const makePlan = (record: GenCell, forced?: 'gate' | 'normal' | 'failUnmount' | 'rerunMount'): Plan => {
            const mountRejects = forced ? false : next() < 0.08;
            const unmountFails = forced === 'failUnmount' ? true : forced ? false : next() < 0.08;
            const mount = forced === 'rerunMount' ? 200 : forced ? 0 : mountRejects ? 0 : pick(next, [0, 0, 0, 100, 100, 45_000, 70_000]);
            const unmount = forced === 'failUnmount' ? 'now' : forced ? 0 : pick(next, [0, 0, 0, 100, 500, 45_000]);
            const renderKind = forced === 'gate' ? 'gate' : forced ? 'normal' : pick(next, ['normal', 'normal', 'normal', 'refuse', 'gate', 'gate']);
            let release!: () => void;
            const gate = new Promise<void>((resolve) => (release = resolve));
            let mountOpen = false;
            const endMount = () => {
              if (!mountOpen) return;
              mountOpen = false;
              if (record.extensionId !== undefined) bumpObserved(record.extensionId, 'work', -1);
            };
            const onRenderStart = (payload: Record<string, unknown>) => {
              const data = (payload as { data?: { value?: unknown } }).data;
              const value = Number(data?.value);
              if (record.rerunPending) {
                if (!(value > record.rerunBefore)) record.staleRerun = `drew value ${String(data?.value)} after a rerun that awaited a value above ${record.rerunBefore}`;
                record.rerunPending = false;
                record.rerunDuringMount = false;
              }
              record.renderStarted = true;
              if (record.rendersActive === 0) record.renderStartedAt = Date.now();
              if (record.rendersActive > 0) overlappingRenders += 1;
              record.rendersActive += 1;
              if (renderKind === 'gate' && record.gateOpen) record.gatePending = true;
              bumpObserved(record.extensionId ?? '', 'renders', 1);
            };
            const plan: Plan = {
              mount,
              unmount,
              mountRejects,
              unmountFails,
              refusesRender: renderKind === 'refuse',
              ...(renderKind === 'gate' ? { renderAfter: gate, renderRejects: false } : {}),
              onRenderStart,
              onExtensionId: (id) => {
                record.extensionId = id;
                record.mountStartedAt = Date.now();
                idsByWidget[record.widgetIndex]!.add(id);
                mountOpen = true;
                bumpObserved(id, 'work', 1);
              },
              onMounted: () => {
                record.mounted = true;
                record.mountEndedAt = Date.now();
                endMount();
              },
              onMountRejected: () => {
                record.mountRejected = true;
                record.mountRejectedAt = Date.now();
                endMount();
              },
              onUnmountStart: (id) => {
                bumpObserved(id || record.extensionId || '', 'work', 1);
              },
              onUnmounted: (id) => {
                record.unmounted = true;
                bumpObserved(id || record.extensionId || '', 'work', -1);
              },
              onRenderSettle: () => {
                record.rendersActive -= 1;
                if (record.rendersActive === 0) record.renderEndedAt = Date.now();
                bumpObserved(record.extensionId ?? '', 'renders', -1);
              },
            };
            if (renderKind === 'gate') {
              record.gateOpen = true;
              record.settleGate = (outcome) => {
                if (!record.gateOpen) return;
                record.gateOpen = false;
                record.gatePending = false;
                plan.renderRejects = outcome === 'reject';
                release();
              };
            }
            return plan;
          };
          const startCell = (widgetIndex: number, dashboardId: string, forced?: 'gate' | 'normal' | 'failUnmount' | 'rerunMount') => {
            const record = {
              widgetIndex,
              widgetId: widgets[widgetIndex]!.id,
              dashboardId,
              registrationStarted: false,
              registrationPending: false,
              planQueued: false,
              planTaken: false,
              slotSeen: false,
              startedAt: Date.now(),
              mounted: false,
              mountRejected: false,
              mountSkipped: false,
              unmounted: false,
              renderStarted: false,
              rendersActive: 0,
              left: false,
              leftFailures: 0,
              selfUnmounted: false,
              rerunPending: false,
              rerunDuringMount: false,
              rerunBefore: 0,
              done: false,
              ready: false,
              readyAt: 0,
              gatePending: false,
              gateOpen: false,
            } as Omit<GenCell, 'plan' | 'cell'> & { plan?: Plan; cell?: Cell };
            const plan = makePlan(record as GenCell, forced);
            record.plan = plan;
            const cell = start(widgets[widgetIndex]!, dashboardId, seqRoot);
            record.cell = cell;
            cells.push(record as GenCell);
            unfinished[widgetIndex]! += 1;
            maxUnfinished[widgetIndex] = Math.max(maxUnfinished[widgetIndex]!, unfinished[widgetIndex]!);
            return record as GenCell;
          };
          const leaveCell = (record: GenCell) => {
            record.cell.leave();
            record.left = true;
            record.leftFailures = record.cell.failures.length;
            record.rerunPending = false;
            if (!record.planQueued) record.mountSkipped = true;
          };
          const startPendingCell = async (widgetIndex: number, dashboardId: string, forced?: 'normal') => {
            const target = startCell(widgetIndex, dashboardId, forced);
            for (let step = 0; step < 50 && !target.registrationPending; step += 1) await Promise.resolve();
            if (!target.registrationPending) throw new Error('the registration operation found no pending registration');
            return target;
          };
          const rerunCell = (target: GenCell) => {
            target.rerunPending = true;
            target.rerunDuringMount = !target.mounted && !target.mountRejected && target.mountStartedAt !== undefined;
            target.rerunBefore = requestValue;
            if (target.rerunDuringMount) coveredRerunDuringMount += 1;
            target.cell.rerun({});
          };
          const pruneWith = (dashboardId: string, named: readonly WidgetInstance[]) => {
            const slots = (seqRoot as unknown as { slots: Map<string, { widgetId: string; dashboards: Set<string> }> }).slots;
            const namedIds = new Set(named.map((widget) => widget.id));
            const before = [...slots].filter(([, slot]) => slot.dashboards.has(dashboardId)).map(([id, slot]) => ({ id, named: namedIds.has(slot.widgetId) }));
            const layout = { id: dashboardId, title: '', layout: { cells: named.map((widget) => ({ widget })) } } as never;
            const done = seqRoot.prune(dashboardId, layout).catch(() => undefined);
            for (const item of before) {
              const has = slots.get(item.id)?.dashboards.has(dashboardId) ?? false;
              if (item.named && !has) throw new Error(`prune dropped the dashboard of a named slot: ${item.id}`);
              if (!item.named && has) throw new Error(`prune kept the dashboard of an unnamed slot: ${item.id}`);
            }
            heldPromises.push(done);
          };
          const slotObservedIdle = (record: GenCell) => {
            if (record.registrationPending) return false;
            const id = record.extensionId ?? record.reservedExtensionId;
            if (id === undefined) return true;
            const seen = observedSlots.get(id);
            return !seen || (seen.work === 0 && seen.renders === 0);
          };
          const cellFinished = (record: GenCell, disposingNow: boolean) => {
            const mountSettled = record.mountRejected || record.mountSkipped || (record.mounted && record.unmounted);
            const renderSettled = !record.renderStarted || record.rendersActive === 0;
            const inactive = record.left || record.selfUnmounted || record.cell.failures.length > 0 || disposingNow;
            return mountSettled && renderSettled && inactive && slotObservedIdle(record);
          };
          const refreshFinished = (disposingNow = false) => {
            for (const record of cells) {
              if (record.done || !cellFinished(record, disposingNow)) continue;
              if (!record.ready) {
                record.ready = true;
                record.readyAt = Date.now();
                continue;
              }
              if (Date.now() <= record.readyAt) continue;
              record.done = true;
              unfinished[record.widgetIndex]! -= 1;
            }
          };
          const ownWorkRunning = (record: GenCell) => {
            const now = Date.now();
            if (record.mountSkipped) return false;
            if (record.registrationPending) return true;
            if (record.gatePending || record.rendersActive > 0) {
              const since = record.renderStartedAt ?? record.startedAt;
              return now - since < 30_000;
            }
            if (!record.mounted && !record.mountRejected) {
              if (record.mountStartedAt === undefined) return now - record.startedAt <= registrationDelay + 20;
              const mountMs = typeof record.plan.mount === 'number' ? record.plan.mount : Infinity;
              return now - record.mountStartedAt <= mountMs;
            }
            if (record.mountRejected) return now <= (record.mountRejectedAt ?? record.startedAt);
            if (!record.renderStarted) return now <= (record.mountEndedAt ?? record.startedAt);
            if (record.rendersActive === 0 && record.renderEndedAt !== undefined) return now <= record.renderEndedAt;
            return false;
          };
          const check = (disposingNow = false) => {
            const rootSlots = (seqRoot as unknown as { slots?: Map<string, { work: number; renders: number }> }).slots;
            for (const [id, slot] of rootSlots ?? []) {
              if (slot.work < 0 || slot.renders < 0) throw new Error(`a slot has a negative count after a step: ${id} work ${slot.work}, renders ${slot.renders}`);
            }
            for (const [id, seen] of observedSlots) {
              if (seen.work < 0 || seen.renders < 0) throw new Error(`the test observed a negative count after a step: ${id} work ${seen.work}, renders ${seen.renders}`);
            }
            for (let w = 0; w < unfinished.length; w += 1) {
              if (unfinished[w]! < 0) throw new Error(`the unfinished cell count of widget ${w} went negative: ${unfinished[w]}`);
            }
            const owners = new Map<string, GenCell>();
            for (const record of cells) {
              if (record.staleRerun) throw new Error(`a rerun during the mount drew older data: ${record.widgetId} ${record.dashboardId} ${record.staleRerun}`);
              if (record.left && record.cell.failures.length > record.leftFailures) {
                throw new Error(`a cell that left got a failure: ${record.widgetId} ${record.dashboardId}`);
              }
              if (record.left && record.leftFailures === 0 && record.cell.ended()) {
                throw new Error(`a cell that left was ended by its root unmount: ${record.widgetId} ${record.dashboardId}`);
              }
              if (record.cell.failures.length > 1) throw new Error(`more than one failure on a cell: ${record.widgetId} ${record.dashboardId}`);
              for (const failure of record.cell.failures) {
                if (!['mount', 'render_widget'].includes(failure.kind)) throw new Error(`unexpected failure kind ${failure.kind}`);
                if (!failure.message.includes(`dashboard ${record.dashboardId}, widget ${record.widgetId} (`)) throw new Error(`a failure names another cell: ${failure.message}`);
              }
              if (record.cell.failures.length > 0) {
                const failure = record.cell.failures[0]!;
                let allowed = false;
                if (failure.kind === 'mount') {
                  if (record.plan.mountRejects) allowed = true;
                  else if (typeof record.plan.mount === 'number' && record.plan.mount > 30_000 && record.mountStartedAt !== undefined && Date.now() - record.mountStartedAt >= 30_000) allowed = true;
                } else {
                  if (record.selfUnmounted) allowed = true;
                  if (record.plan.refusesRender && record.renderStarted) allowed = true;
                  if (record.plan.renderRejects && record.renderStarted) allowed = true;
                  if (record.plan.renderAfter && record.renderStarted && record.renderStartedAt !== undefined && Date.now() - record.renderStartedAt >= 30_000) allowed = true;
                }
                if (!allowed) throw new Error(`a live cell got a failure its own work did not cause: ${record.widgetId} ${record.dashboardId} ${failure.kind} ${failure.message}`);
              }
              const activeCell = !record.left && !record.mountSkipped && !disposingNow;
              const liveCell = activeCell && record.cell.failures.length === 0;
              if (liveCell && record.gatePending && record.renderStartedAt !== undefined && Date.now() - record.renderStartedAt >= 30_000) {
                throw new Error(`a live cell whose render handler hangs past 30 s has no render_widget failure: ${record.widgetId} ${record.dashboardId}`);
              }
              if (liveCell && record.rerunPending && record.rerunDuringMount && record.mounted && record.rendersActive === 0 && !record.cell.drawn() && !ownWorkRunning(record)) {
                throw new Error(`a rerun during the mount did not end in a drawn cell with the newest data: ${record.widgetId} ${record.dashboardId} ${record.cell.states.at(-1)}`);
              }
              if (liveCell && record.extensionId) {
                const other = owners.get(record.extensionId);
                if (other) throw new Error(`two live owners for one id: ${record.extensionId}`);
                owners.set(record.extensionId, record);
              }
              if (liveCell && !record.cell.drawn() && !ownWorkRunning(record)) {
                throw new Error(`a live cell is neither drawn nor failed, with nothing of its own running: ${record.widgetId} ${record.dashboardId} ${record.cell.states.at(-1)}`);
              }
            }
          };
          const flushMicro = async (count: number) => {
            for (let step = 0; step < count; step += 1) await Promise.resolve();
          };
          try {
            if (index < 64) {
              const { op: microOp, depth } = preludeOf(index);
              const dashboardId = dashboards[index % 2]!;
              steps.push(`micro:${microOp}@${depth}`);
              const target = startCell(index % 2, dashboardId);
              await flushMicro(depth);
              if (target.registrationPending) coveredRegistration.add(microOp);
              if (microOp === 'leave') {
                leaveCell(target);
                if (!target.left) throw new Error(`the prelude leave at depth ${depth} did not leave the cell`);
              } else if (microOp === 'replace') {
                const before = cells.length;
                leaveCell(target);
                startCell(target.widgetIndex, target.dashboardId);
                if (!target.left || cells.length !== before + 1) throw new Error(`the prelude replace at depth ${depth} did not replace the cell`);
              } else if (microOp === 'release') {
                const before = heldPromises.length;
                heldPromises.push(seqRoot.release(dashboardId).catch(() => undefined));
                if (heldPromises.length !== before + 1) throw new Error(`the prelude release at depth ${depth} did not release the dashboard`);
              } else if (microOp === 'dispose') {
                disposed = true;
                rootAlive = false;
                for (const record of cells) { if (!record.planQueued) record.mountSkipped = true; record.rerunPending = false; }
                disposing = seqRoot.dispose();
                if (!disposed || rootAlive) throw new Error(`the prelude dispose at depth ${depth} did not dispose the root`);
              } else {
                throw new Error(`the microtask prelude operation ${String(microOp)} at depth ${depth} did not run`);
              }
              const seen = coveredMicro.get(microOp) ?? new Set<number>();
              seen.add(depth);
              coveredMicro.set(microOp, seen);
              if (disposed) {
                await vi.advanceTimersByTimeAsync(pick(next, [0, 1, 100, 1000]));
                refreshFinished(true);
                check(true);
              } else {
                const dt = pick(next, [0, 100, 1000]);
                if (dt > 0) await vi.advanceTimersByTimeAsync(dt);
                await flushMicro(50);
                refreshFinished();
                check();
              }
            }
            if (index < 64) {
              const { op, depth } = preludeOf(index);
              if (!coveredMicro.get(op)?.has(depth)) throw new Error(`the microtask prelude did not run ${op} at depth ${depth}`);
            }
            if (index < 300 && !disposed && index % 10 === 0) {
              steps.push('prelude-gate');
              const target = startCell(0, 'one', 'gate');
              for (let attempt = 0; attempt < 40 && !target.renderStarted; attempt += 1) await vi.advanceTimersByTimeAsync(10);
              if (!target.renderStarted) throw new Error('the prelude render did not start');
              steps.push('leave');
              leaveCell(target);
              if (!target.left) throw new Error('the prelude gate cell did not leave');
              await vi.advanceTimersByTimeAsync(1000);
              if (target.gatePending) {
                steps.push('reject');
                target.settleGate!('reject');
                await flushMicro(pick(next, [0, 1, 2, 5, 10]));
                steps.push('replace-after');
                startCell(0, 'one', 'normal');
                await vi.advanceTimersByTimeAsync(1);
                await flushMicro(50);
                refreshFinished();
                check();
              }
              branchDone = 'prelude-gate';
            }
            if (index < 300 && !disposed && index % 10 === 2) {
              steps.push('prelude-rerun-mount');
              const target = startCell(requestWidget, 'one', 'rerunMount');
              for (let attempt = 0; attempt < 40 && target.mountStartedAt === undefined && !target.mountRejected; attempt += 1) {
                await flushMicro(5);
                if (target.mountStartedAt === undefined && !target.mountRejected) await vi.advanceTimersByTimeAsync(10);
              }
              await flushMicro(10);
              if (target.mountStartedAt === undefined) throw new Error('the mount did not start');
              if (target.mounted || target.mountRejected) throw new Error('the mount ended before the rerun');
              steps.push('rerun');
              const rerunsBefore = coveredRerunDuringMount;
              rerunCell(target);
              if (coveredRerunDuringMount === rerunsBefore) throw new Error('the prelude rerun during the mount did not run while the mount was running');
              await vi.advanceTimersByTimeAsync(500);
              await flushMicro(50);
              refreshFinished();
              if (!target.cell.drawn() && target.cell.failures.length === 0) {
                throw new Error(`a rerun during the mount did not end in a drawn cell with the newest data: ${target.cell.states.join(',')}`);
              }
              check();
              leaveCell(target);
              await vi.advanceTimersByTimeAsync(100);
              await flushMicro(20);
              refreshFinished();
              check();
              branchDone = 'prelude-rerun-mount';
            }
            if (index < 300 && !disposed && index % 10 === 4) {
              steps.push('prelude-rerun');
              const target = startCell(requestWidget, 'one', 'gate');
              for (let attempt = 0; attempt < 60 && !(target.renderStarted && target.gatePending && target.rendersActive > 0); attempt += 1) await vi.advanceTimersByTimeAsync(10);
              if (!(target.renderStarted && target.gatePending && target.rendersActive > 0)) throw new Error('the prelude render did not start');
              steps.push('rerun');
              const overlapsBefore = overlappingRenders;
              rerunCell(target);
              for (let attempt = 0; attempt < 20 && target.rendersActive < 2; attempt += 1) await vi.advanceTimersByTimeAsync(1);
              if (target.rendersActive < 2) throw new Error('a rerun did not start a second render_widget while the first ran');
              if (overlappingRenders === overlapsBefore) throw new Error('the prelude rerun did not overlap a render_widget');
              steps.push('settle');
              target.settleGate!('resolve');
              await vi.advanceTimersByTimeAsync(100);
              await flushMicro(50);
              leaveCell(target);
              await vi.advanceTimersByTimeAsync(100);
              await flushMicro(50);
              refreshFinished();
              check();
              branchDone = 'prelude-rerun';
            }
            if (index < 300 && !disposed && index % 10 === 6) {
              steps.push('prelude-hung-gate');
              const target = startCell(0, 'one', 'gate');
              for (let attempt = 0; attempt < 60 && !(target.renderStarted && target.gatePending && target.rendersActive > 0); attempt += 1) await vi.advanceTimersByTimeAsync(10);
              if (!(target.renderStarted && target.gatePending && target.rendersActive > 0)) throw new Error('the prelude gate render did not start');
              steps.push('+31000');
              await vi.advanceTimersByTimeAsync(31_000);
              await flushMicro(20);
              refreshFinished();
              check();
              if (target.cell.failures.length !== 1 || target.cell.failures[0]!.kind !== 'render_widget') {
                throw new Error('a gated live cell kept past 30 s has no render_widget failure');
              }
              coveredHungGate += 1;
              branchDone = 'prelude-hung-gate';
              steps.push('settle');
              target.settleGate!('resolve');
              await vi.advanceTimersByTimeAsync(100);
              await flushMicro(20);
              leaveCell(target);
              await vi.advanceTimersByTimeAsync(100);
              await flushMicro(20);
              refreshFinished();
              check();
            }
            if (index < 300 && !disposed && index % 10 === 8) {
              steps.push('prelude-unmount-fail');
              const target = startCell(0, 'one', 'failUnmount');
              for (let attempt = 0; attempt < 40 && !target.cell.drawn(); attempt += 1) await vi.advanceTimersByTimeAsync(10);
              if (!target.cell.drawn()) throw new Error('the prelude cell did not draw');
              const oldId = idOf(target.cell);
              const beforeFailure = unmountFailures;
              steps.push('leave');
              leaveCell(target);
              for (let step = 0; step < 100 && unmountFailures === beforeFailure; step += 1) await Promise.resolve();
              await flushMicro(20);
              if (unmountFailures === beforeFailure) throw new Error('the failing unmount did not settle');
              steps.push('same-task-replace');
              const replacement = startCell(0, 'one');
              await flushMicro(10);
              if (!replacement.reservedExtensionId) throw new Error('the replacement did not take a slot');
              if (replacement.reservedExtensionId === oldId) throw new Error('a replacement started in the same task after a failed unmount reused the busy id');
              leaveCell(replacement);
              await vi.advanceTimersByTimeAsync(200);
              await flushMicro(20);
              refreshFinished();
              check();
              branchDone = 'prelude-unmount-fail';
            }
            if (scheduledBranch !== undefined && branchDone !== scheduledBranch) {
              throw new Error(`the scheduled ${scheduledBranch} operation of index ${index} did not run`);
            }
            if (index >= 300) {
              // The prelude alone puts every operation inside a registration, so the parts that run it do not lean on this sequence.
              if (from < 64) for (const op of PRELUDE_OPS) if (!coveredRegistration.has(op)) throw new Error(`no ${op} of the prelude fell inside a registration`);
              const settleLiving = async () => {
                await vi.advanceTimersByTimeAsync(1000);
                await flushMicro(20);
                refreshFinished();
                check();
              };
              steps.push('registration-leave');
              const leaving = await startPendingCell(0, 'one');
              leaveCell(leaving);
              if (!leaving.left || !leaving.registrationPending) throw new Error('the registration leave did not leave a pending registration');
              coveredRegistration.add('leave');
              await settleLiving();
              steps.push('registration-replace');
              const replacing = await startPendingCell(1, 'two');
              const beforeReplace = cells.length;
              leaveCell(replacing);
              startCell(replacing.widgetIndex, replacing.dashboardId);
              if (!replacing.left || !replacing.registrationPending || cells.length !== beforeReplace + 1) throw new Error('the registration replace did not replace a pending registration');
              coveredRegistration.add('replace');
              await settleLiving();
              steps.push('registration-release');
              // This cell keeps running, so the next one of its widget registers another number.
              const releasing = await startPendingCell(2, 'two', 'normal');
              if (!releasing.registrationPending) throw new Error('the registration release found no pending registration');
              heldPromises.push(seqRoot.release('two').catch(() => undefined));
              coveredRegistration.add('release');
              await settleLiving();
              steps.push('registration-dispose');
              const disposingCell = await startPendingCell(2, 'one');
              if (!disposingCell.registrationPending) throw new Error('the registration dispose found no pending registration');
              disposed = true;
              rootAlive = false;
              for (const record of cells) { if (!record.planQueued) record.mountSkipped = true; record.rerunPending = false; }
              disposing = seqRoot.dispose();
              coveredRegistration.add('dispose');
            } else if (!disposed) {
              const stepsPerSequence = 10 + Math.floor(next() * 8);
              for (let step = 0; step < stepsPerSequence; step += 1) {
                const live = cells.filter((one) => !one.left);
                const op = next() < 0.01 ? 'dispose' : pick(next, ['start', 'start', 'start', 'leave', 'replace', 'replace', 'late', 'self', 'release', 'prune', 'rerun', 'rerun', 'refresh'] as const);
                steps.push(op);
                if (op === 'leave' || op === 'replace' || op === 'release' || op === 'dispose') {
                  if (cells.some((one) => one.registrationPending)) coveredRegistration.add(op);
                }
                if (op === 'start') {
                  startCell(Math.floor(next() * widgets.length), pick(next, dashboards));
                } else if (op === 'leave') {
                  const target = live.length ? live[Math.floor(next() * live.length)]! : undefined;
                  if (target) leaveCell(target);
                  else startCell(Math.floor(next() * widgets.length), pick(next, dashboards));
                } else if (op === 'replace') {
                  const target = live.length ? live[Math.floor(next() * live.length)]! : undefined;
                  if (target) {
                    leaveCell(target);
                    startCell(target.widgetIndex, target.dashboardId);
                  } else startCell(Math.floor(next() * widgets.length), pick(next, dashboards));
                } else if (op === 'late') {
                  const waiting = cells.filter((one) => one.gatePending && one.renderStarted);
                  const leftWaiting = waiting.filter((one) => one.left);
                  const candidates = leftWaiting.length ? leftWaiting : waiting;
                  const target = candidates.length ? candidates[Math.floor(next() * candidates.length)]! : undefined;
                  if (target) {
                    const outcome = next() < 0.5 ? 'resolve' : 'reject';
                    steps.push(outcome);
                    target.settleGate!(outcome);
                    if (outcome === 'reject' && target.left && next() < 0.8) {
                      await flushMicro(pick(next, [0, 1, 2, 5, 10]));
                      startCell(target.widgetIndex, target.dashboardId);
                      steps.push('start-after');
                    }
                  }
                } else if (op === 'self') {
                  const able = live.filter((one) => one.extensionId && one.renderStarted && one.cell.failures.length === 0 && !one.selfUnmounted && bridgeById.has(one.extensionId));
                  const target = able.length ? able[Math.floor(next() * able.length)]! : undefined;
                  if (target) {
                    target.selfUnmounted = true;
                    bridgeById.get(target.extensionId!)!.executeActionsChain({
                      action: { type: seqRoot.registry!.typeSystem.resolveUnmountExtActionId(), target: WIDGETS_DOMAIN_ID, payload: { subject: target.extensionId, history: 'none' } },
                    });
                    if (target.cell.failures.length !== 1 || target.cell.failures[0]!.kind !== 'render_widget') {
                      throw new Error(`a self-unmount did not fail at its start: ${target.widgetId} ${target.dashboardId}`);
                    }
                  }
                } else if (op === 'release') {
                  const dashboardId = pick(next, dashboards);
                  heldPromises.push(seqRoot.release(dashboardId).catch(() => undefined));
                } else if (op === 'prune') {
                  const dashboardId = pick(next, dashboards);
                  const mask = 1 + Math.floor(next() * ((1 << widgets.length) - 1));
                  const named = widgets.filter((_, at) => (mask & (1 << at)) !== 0);
                  if (named.length < widgets.length) coveredPruneNamed += 1;
                  pruneWith(dashboardId, named);
                } else if (op === 'rerun') {
                  const canRerun = live.filter((one) => one.widgetIndex === requestWidget && one.cell.failures.length === 0 && one.extensionId !== undefined);
                  const gated = canRerun.filter((one) => one.gatePending && one.rendersActive > 0);
                  const target = gated.length ? gated[Math.floor(next() * gated.length)]! : canRerun.length ? canRerun[Math.floor(next() * canRerun.length)]! : undefined;
                  if (target) rerunCell(target);
                } else if (op === 'refresh') {
                  const dashboardId = pick(next, dashboards);
                  const mask = 1 + Math.floor(next() * ((1 << widgets.length) - 1));
                  const kept = widgets.filter((_, at) => (mask & (1 << at)) !== 0);
                  steps.push(`refresh:${dashboardId}:${mask}`);
                  for (const record of cells.filter((one) => !one.left && one.dashboardId === dashboardId)) leaveCell(record);
                  for (const widget of kept) startCell(widgets.indexOf(widget), dashboardId);
                  pruneWith(dashboardId, kept);
                  coveredRefreshes += 1;
                } else if (op === 'dispose') {
                  disposed = true;
                  rootAlive = false;
                  for (const record of cells) { if (!record.planQueued) record.mountSkipped = true; record.rerunPending = false; }
                  disposing = seqRoot.dispose();
                  await vi.advanceTimersByTimeAsync(pick(next, [0, 1, 100, 1000]));
                  refreshFinished(true);
                  check(true);
                  break;
                }
                const micro = pick(next, [0, 0, 1, 1, 2, 3, 5, 8, 13, 21, 50, 50]);
                steps.push(`m${micro}`);
                await flushMicro(micro);
                const dt = pick(next, [0, 1, 5, 20, 100, 500, 1000, 5000, 15_000, 31_000, 45_000]);
                steps.push(`+${dt}`);
                if (dt > 0) await vi.advanceTimersByTimeAsync(dt);
                await flushMicro(20);
                refreshFinished();
                check();
                if (caught) break;
              }
            }
          } catch (error) {
            caught = error;
          }
          try {
            for (const record of cells) if (record.gateOpen) record.settleGate!('resolve');
            if (disposed) {
              await vi.advanceTimersByTimeAsync(250_000);
              if (disposing) await disposing;
              await Promise.allSettled(heldPromises);
              await vi.advanceTimersByTimeAsync(100);
              await flushMicro(20);
              for (let pass = 0; pass < 4; pass += 1) refreshFinished(true);
            } else {
              for (const record of cells) {
                if (record.left) continue;
                leaveCell(record);
              }
              await vi.advanceTimersByTimeAsync(250_000);
              await Promise.allSettled(heldPromises);
              await vi.advanceTimersByTimeAsync(100);
              await flushMicro(20);
              for (let pass = 0; pass < 4; pass += 1) refreshFinished(false);
            }
            if (!caught) {
              check(disposed);
              const mountId = seqRoot.registry!.typeSystem.resolveMountExtActionId();
              const unmountId = seqRoot.registry!.typeSystem.resolveUnmountExtActionId();
              for (const chain of seqChains) {
                if (chain.action.type !== mountId && chain.action.type !== RENDER_WIDGET_ACTION_ID) continue;
                const subject = chain.action.type === mountId ? chain.action.payload?.subject : chain.action.target;
                const expected = JSON.stringify({ action: { type: unmountId, target: WIDGETS_DOMAIN_ID, payload: { subject, history: 'none' } } });
                if (JSON.stringify(chain.fallback) !== expected) throw new Error(`a sent chain lacks its exact unmount fallback: ${chain.action.type}`);
              }
              for (const record of cells) {
                if (record.mountSkipped) {
                  if (record.mounted || record.mountRejected) throw new Error('a cell that skipped its mount mounted');
                  if (record.cell.failures.length > 0) throw new Error('a cell that skipped its mount got a failure');
                  continue;
                }
                if (record.plan.mountRejects) {
                  if (!record.mountRejected) throw new Error('a rejected mount did not settle');
                  continue;
                }
                if (!record.mounted) {
                  if (disposed || record.left) {
                    if (record.extensionId !== undefined) throw new Error('a mount that started never settled');
                    continue;
                  }
                  throw new Error('a mount that did not reject never mounted');
                }
                if (!record.unmounted) throw new Error(`a widget that mounted was not unmounted: ${record.widgetId} ${record.dashboardId}`);
                if (record.rendersActive > 0) throw new Error('a render handler did not settle');
              }
              if (unmounted + unmountFailures !== mountedOk) throw new Error(`mounts and unmounts differ: ${mountedOk} mounted, ${unmounted} unmounted, ${unmountFailures} rejected`);
              if (document.querySelectorAll('[data-widget-extension]').length !== 0) throw new Error('a container was left behind');
              const slots = (seqRoot as unknown as { slots: Map<string, { dashboards: Set<string>; owner?: unknown; work: number; renders: number }> }).slots;
              const extensions = new Set((seqRoot.registry?.getExtensionsForDomain(WIDGETS_DOMAIN_ID) ?? []).map((one) => one.id));
              if (disposed) {
                if (slots.size !== 0 || extensions.size !== 0) throw new Error(`dispose left ${slots.size} slots and ${extensions.size} extensions`);
              } else {
                for (const [id, slot] of slots) {
                  if (slot.work < 0 || slot.renders < 0) throw new Error(`a slot has a negative count at the end: ${id} work ${slot.work}, renders ${slot.renders}`);
                  const retained = slot.dashboards.size > 0;
                  if (retained && !extensions.has(id)) throw new Error(`a slot retained by a dashboard lost its extension: ${id}`);
                  if (retained && (slot.work !== 0 || slot.renders !== 0)) throw new Error(`a retained slot is not idle: ${id} work ${slot.work}, renders ${slot.renders}`);
                  if (!retained && (extensions.has(id) || slot.owner || slot.work !== 0 || slot.renders !== 0)) throw new Error(`a slot with no dashboard was left behind: ${id}`);
                }
                for (const id of extensions) if (!slots.has(id)) throw new Error(`an extension is registered with no slot: ${id}`);
              }
              for (const [id, seen] of observedSlots) {
                if (seen.work !== 0 || seen.renders !== 0) throw new Error(`the test observed work still open: ${id} work ${seen.work}, renders ${seen.renders}`);
              }
              for (let w = 0; w < widgets.length; w += 1)
                if (idsByWidget[w]!.size > maxUnfinished[w]!) throw new Error(`widget ${w} used ${idsByWidget[w]!.size} ids for at most ${maxUnfinished[w]!} cells at once`);
            }
          } catch (error) {
            caught ??= error;
          }
          totalUnmountFailures += unmountFailures;
          if (caught) {
            const detail = caught instanceof Error ? caught.message : String(caught);
            throw new Error(`seed ${seed} failed: ${detail}; steps: ${steps.join(' | ')}`);
          }
        }
        for (let index = from; index <= to && index < 64; index += 1) {
          const { op, depth } = preludeOf(index);
          if (!coveredMicro.get(op)?.has(depth)) throw new Error(`the microtask prelude missed ${op} at depth ${depth} for index ${index}`);
        }
        for (const op of PRELUDE_OPS) {
          if (!coveredRegistration.has(op)) throw new Error(`no ${op} fell inside a registration`);
        }
        if (!coveredPruneNamed) throw new Error('no prune named some widgets and left others out');
        if (!coveredRefreshes) throw new Error('no refresh ran');
        if (!overlappingRenders) throw new Error('no rerun overlapped a render_widget');
        if (!coveredRerunDuringMount) throw new Error('no rerun ran while a mount was running');
        if (!coveredHungGate) throw new Error('no live gated cell stayed past 30 s');
        if (!totalUnmountFailures) throw new Error('no unmount rejected');
        passed = true;
      } finally {
        if (rootAlive) {
          const disposing = seqRoot.dispose();
          await vi.advanceTimersByTimeAsync(250_000);
          // After a failure the disposal may never end; waiting for it would hide the seed and the steps.
          if (passed) await disposing;
          rootAlive = false;
        }
        root = savedRoot;
      }
    };
    for (const [part, [from, to]] of GENERATED_PARTS.entries())
      it(`holds every invariant over generated orders of cells, dashboards and time, indexes ${from}-${to}`, async () => {
        await runGeneratedOrders(from, to, extraIndexForPart(part));
      }, 30_000);
    it('gives the prelude every operation at 16 depths and covers every index 0 to 299 once', () => {
      const indexes: number[] = [];
      for (const [from, to] of GENERATED_PARTS) for (let index = from; index <= to; index += 1) indexes.push(index);
      expect(indexes).toEqual(Array.from({ length: 300 }, (_, index) => index));
      const extraIndexes = GENERATED_PARTS.map((_, part) => extraIndexForPart(part));
      expect(extraIndexes).toHaveLength(10);
      expect(new Set(extraIndexes).size).toBe(10);
      expect(extraIndexes.every((index) => index < 0 || index > 299)).toBe(true);
      for (const op of PRELUDE_OPS) {
        const depths = new Set<number>();
        for (let index = 0; index < 64; index += 1) {
          const scheduled = preludeOf(index);
          if (scheduled.op === op) depths.add(scheduled.depth);
        }
        expect(depths.size).toBe(16);
      }
    });
  });


});
