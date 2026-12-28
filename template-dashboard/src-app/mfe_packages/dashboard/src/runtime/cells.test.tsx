/*
 * The races of one extension id between cells: a cell that takes the id of one
 * that left during its registration, a release or a dispose that runs during a
 * cell's wait, the deadline of the wait, a second cell of an id whose unmount
 * began while the first mounted or whose unmount fails, and a second cell of an
 * id whose widget stays mounted. Fake time throughout; the served file is the
 * demo one, the widget under test the catalog metric card.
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
const MOUNT_FAILURE = 'mount_ext failed: earlier work on this extension did not finish within 30000 ms';
const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How one mount and its unmount run: a number of ms, `now` for one that takes no timer, or `never` for one that never settles. */
type Ends = number | 'now' | 'never';
/** A plan may reject its unmount once its time passed (`unmountFails`), as a widget whose unmount fails does, or refuse its `render_widget`. */
type Plan = { mount: Ends; unmount: Ends; unmountFails?: boolean; refusesRender?: boolean };
const runOf = (ends: Ends) => (ends === 'never' ? new Promise<void>(() => undefined) : ends === 'now' ? undefined : later(ends));

describe('a cell waits until the registry finished what the root began for its extension', () => {
  let root: DashboardRoot;
  let uuid = 0;
  let started = 0;
  let plans: Plan[] = [{ mount: 0, unmount: 0 }];
  /** Set by a test whose widget's unmount never ends: the dispose of the root never settles then. */
  let anUnmountNeverEnds = false;
  /** The element under the page that `beforeEach` attaches the root to; `afterEach` takes it away. */
  let page: HTMLDivElement;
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
        bridge.registerActionHandler(RENDER_WIDGET_ACTION_ID, ActionHandler.fromFunction(async () => {
          if (plan.refusesRender) throw new Error('refused');
          output!.textContent = 'drawn';
        }));
      },
      async unmount() {
        await runOf(plan.unmount);
        if (plan.unmountFails) throw new Error('the widget failed');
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
    anUnmountNeverEnds = false;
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
    if (!anUnmountNeverEnds) expect(settled).toBe(true);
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
    // The unmount of the hung widget never ends, so the dispose in afterEach never settles.
    anUnmountNeverEnds = true;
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
    expect(waiting.failures).toEqual([]);
    expect(errors.length).toBe(before);
    // Counted while the gate is still shut: the dispose ended the wait of the cell for its busy id,
    // so its deadline timer is gone before the busy work could end the wait by itself.
    expect(vi.getTimerCount()).toBe(0);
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

  it('takes every other widget off the page on dispose while the unmount of one never ends', async () => {
    plans = [{ mount: 10, unmount: 'never' }, { mount: 10, unmount: 5 }];
    anUnmountNeverEnds = true;
    const cells = [start(widgetOf(), 'one'), start(widgetOf(), 'one'), start(widgetOf(), 'two')];
    await vi.advanceTimersByTimeAsync(200);
    expect(cells.map((cell) => cell.drawn())).toEqual([true, true, true]);
    void root.dispose();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(cells.map((cell) => cell.container!.isConnected)).toEqual([true, false, false]);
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

  it('draws both a cell that starts during a failing unmount and one that starts after the unmount failed', async () => {
    // The widget's binding is static, so a cell is `shown` from its start and its wait shows as no
    // container of its own; the unmount of the first cell runs 50 ms and rejects then.
    plans = [{ mount: 100, unmount: 50, unmountFails: true }];
    const widget = widgetOf();
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(100);
    expect(first.drawn()).toBe(true);
    first.leave();
    for (let step = 0; step < 50; step += 1) await Promise.resolve();
    // The unmount is in flight; a mount of the id that starts while it runs waits for it at the
    // registry, and its own `mount_ext` fails with the unmount, so the cell stays without a
    // container until a mount of the id settles again.
    const during = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1);
    expect(during.container).toBeUndefined();
    await vi.advanceTimersByTimeAsync(100);
    const after = start(widget, 'three');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(after.drawn()).toBe(true);
    expect(after.failures).toEqual([]);
    expect(during.drawn()).toBe(true);
    expect(during.failures).toEqual([]);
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

  it('ends the wait of a cell that started while the failing unmount of its id ran at its own 30 s deadline', async () => {
    // A mount that arrives while an unmount of the same id runs waits for that unmount, and the
    // failing unmount fails it before the domain's own handler runs, so no `mounted` event and no
    // failure reach the cell: 30 s after it asked for its mount it shows cannot-be-shown with one
    // failure of the mount. A cell that comes after an ordinary leave, whose widget mounted and
    // drew before the leave, ends the same way.
    plans = [{ mount: 100, unmount: 50, unmountFails: true }];
    const leftDuring = widgetOf();
    const first = start(leftDuring, 'one');
    setTimeout(first.leave, 0);
    let during: Cell | undefined;
    setTimeout(() => void (during = start(leftDuring, 'two')), 120);
    for (let step = 0; step < 50; step += 1) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(30_500);
    expect(during!.drawn()).toBe(false);
    expect(during!.states.at(-1)).toBe('cannot-be-shown');
    expect(during!.failures).toHaveLength(1);
    expect(during!.failures[0]!.kind).toBe('mount');
    expect(during!.failures[0]!.message).toContain('mount_ext did not finish within 30000 ms');
    // The same end after an ordinary leave: this widget's first cell drew, left at 130 ms of its
    // own time, after its mount, and its unmount failed at 180 ms, under the cell that started at
    // 140 ms.
    const drew = widgetOf();
    const drewFirst = start(drew, 'one');
    await vi.advanceTimersByTimeAsync(110);
    expect(drewFirst.drawn()).toBe(true);
    setTimeout(drewFirst.leave, 20);
    let after: Cell | undefined;
    setTimeout(() => void (after = start(drew, 'two')), 30);
    for (let step = 0; step < 50; step += 1) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(30_500);
    expect(after!.drawn()).toBe(false);
    expect(after!.states.at(-1)).toBe('cannot-be-shown');
    expect(after!.failures).toHaveLength(1);
    expect(after!.failures[0]!.kind).toBe('mount');
    expect(after!.failures[0]!.message).toContain('mount_ext did not finish within 30000 ms');
  });

  it('takes the mount of a second cell of an id whose widget stays mounted as ended at once, with no second mount', async () => {
    plans = [{ mount: 100, unmount: 0 }];
    const widget = widgetOf();
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(150);
    expect(first.drawn()).toBe(true);
    const second = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(10);
    expect(second.drawn()).toBe(true);
    expect(second.failures).toEqual([]);
    // The domain emits `mounted` only after a mount of its own ran, so one mount is one event.
    expect(started).toBe(1);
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

  it('shows no failure and writes no line for the leave a second cell of the id replaced during the mount', async () => {
    plans = [{ mount: 100, unmount: 0 }];
    const others = (['warn', 'info', 'log', 'debug'] as const).map((level) => vi.spyOn(console, level).mockClear().mockImplementation(() => undefined));
    const widget = widgetOf();
    const first = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(50);
    first.leave();
    await vi.advanceTimersByTimeAsync(10);
    const second = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(31_000);
    // One mount: the unmount of the first cell never ran.
    expect(started).toBe(1);
    expect(second.drawn()).toBe(true);
    for (const cell of [first, second]) {
      expect(cell.states).not.toContain('cannot-be-shown');
      expect(cell.failures).toEqual([]);
    }
    expect(errors).toEqual([]);
    for (const other of others) expect(other).not.toHaveBeenCalled();
  });

  it('fails the second cell when its render_widget falls back, whenever the first left before its own', async () => {
    plans = [{ mount: 'now', unmount: 'now', refusesRender: true }];
    // A first cell that was placed sent a `render_widget` of its own, whose fallback is another race.
    const seen = (await pairs()).filter(({ first }) => !first.container);
    expect(seen.length).toBeGreaterThan(0);
    const wrong = seen.filter(({ second }) => second.states.at(-1) !== 'cannot-be-shown' || second.failures.map(({ kind }) => kind).join() !== 'render_widget');
    expect(wrong.map(({ at, second }) => `${at}: ${second.states.join(',')} / ${second.failures.map(({ kind }) => kind).join()}`)).toEqual([]);
  });
});
