/*
 * Render handler settlement against the installed FrontX mediator: the root
 * counts every `render_widget` handler call and looks at its slot again in the
 * next task, so a slot is not reused while a fallback of its old chain can
 * still arrive at the old extension id.
 */
import { ActionHandler, type ChildMfeBridge, type MfeEntryLifecycle } from '@gears-frontx/mfes';
import { BUNDLE_TYPES, IN_BUNDLE_PARTS } from '@gears-frontx/frontx-dashboard-widgets/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RENDER_WIDGET_ACTION_ID, type WidgetInstance } from '../contract';
import { DEMO_SERVED_FILE as DEMO_WITHOUT_BUNDLES, DEMO_DASHBOARD_ID } from '../mock/mockHost';
import { composeServedFile } from './served';
import { SharedRequests, type VariableValues } from './binding';
import { DashboardRoot } from './DashboardRoot';

const DEMO_FILE = composeServedFile(DEMO_WITHOUT_BUNDLES, IN_BUNDLE_PARTS);
const METRIC_ENTRY = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.dashboard.mfe.metric_card.v1';
const METRIC = String(BUNDLE_TYPES.metric_card!.at(-1)!.$id).replace('gts://', '');
const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Outcome = 'resolve' | 'reject';
type RenderControl = { kind: 'resolve' } | { kind: 'reject' } | { kind: 'syncThrow' } | { kind: 'gate'; outcome: Promise<Outcome> };
type Plan = { mount: number; unmount: number; renders: RenderControl[] };

describe('render handler settlement', () => {
  let root: DashboardRoot;
  let uuid = 0;
  let started = 0;
  let plans: Plan[] = [{ mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] }];
  let mounts: string[] = [];
  let page: HTMLDivElement;
  const errors: string[] = [];

  const entry = (): MfeEntryLifecycle => {
    let output: HTMLElement | undefined;
    let plan = plans[0]!;
    let calls = 0;
    return {
      async mount(container: Element | ShadowRoot, bridge: ChildMfeBridge, context?: { extensionId?: string }) {
        plan = plans[Math.min(started, plans.length - 1)]!;
        started += 1;
        if (context?.extensionId) mounts.push(context.extensionId);
        await later(plan.mount);
        output = container.appendChild(document.createElement('output'));
        const handler = {
          handleAction: (_type: string, _payload: Record<string, unknown> | undefined): Promise<void> => {
            calls += 1;
            const control = plan.renders[Math.min(calls - 1, plan.renders.length - 1)] ?? { kind: 'resolve' };
            if (control.kind === 'syncThrow') throw new Error('thrown');
            if (control.kind === 'reject') return Promise.reject(new Error('refused'));
            if (control.kind === 'resolve') {
              output!.textContent = 'drawn';
              return Promise.resolve();
            }
            return control.outcome.then((outcome) => {
              if (outcome === 'reject') throw new Error('refused');
              output!.textContent = 'drawn';
            });
          },
        } as ActionHandler;
        bridge.registerActionHandler(RENDER_WIDGET_ACTION_ID, handler);
      },
      async unmount() {
        await later(plan.unmount);
        output?.remove();
      },
    } as MfeEntryLifecycle;
  };
  const widgetOf = (data: Record<string, unknown> = { params: {}, transform: "{'value': 1}" }) =>
    ({ id: `${METRIC}1a2b3c4d-0000-4000-8000-${String((uuid += 1)).padStart(12, '0')}`, title: 'w', render: {}, data }) as unknown as WidgetInstance;

  interface Cell {
    states: string[];
    failures: { kind: string; message: string }[];
    container?: HTMLElement;
    drawn: () => boolean;
    leave: () => void;
    rerun: (values: VariableValues) => void;
  }
  const start = (widget: WidgetInstance, dashboardId = DEMO_DASHBOARD_ID): Cell => {
    const cell: Cell = { states: [], failures: [], drawn: () => false, leave: () => undefined, rerun: () => undefined };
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
    cell.rerun = run.rerun;
    cell.drawn = () => cell.states.at(-1) === 'shown' && cell.container?.isConnected === true && cell.container.shadowRoot?.querySelector('output')?.textContent === 'drawn';
    return cell;
  };
  const idOf = (cell: Cell) => cell.container?.dataset.widgetExtension ?? '';
  const gate = () => {
    let resolve!: (outcome: Outcome) => void;
    const promise = new Promise<Outcome>((done) => (resolve = done));
    return { promise, resolve };
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    errors.length = 0;
    mounts = [];
    vi.spyOn(console, 'error').mockImplementation((line) => void errors.push(String(line)));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    started = 0;
    plans = [{ mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] }];
    root = new DashboardRoot({ host: { loadFile: async () => DEMO_FILE, request: () => new Promise(() => undefined) }, entries: { [METRIC_ENTRY]: entry }, origin: 'http://localhost' });
    page = document.body.appendChild(document.createElement('div'));
    root.attach(page);
    expect((await root.load(DEMO_DASHBOARD_ID)).ok).toBe(true);
  });
  afterEach(async () => {
    page.remove();
    let settled = false;
    void root.dispose().then(
      () => (settled = true),
      () => (settled = true),
    );
    await vi.advanceTimersByTimeAsync(120_000);
    vi.useRealTimers();
    vi.restoreAllMocks();
    expect(settled).toBe(true);
  });

  it('keeps the slot busy after a handler resolves until the next task, and the old fallback never reaches the new cell', async () => {
    const first = gate();
    plans = [
      { mount: 0, unmount: 0, renders: [{ kind: 'gate', outcome: first.promise }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
    ];
    const widget = widgetOf();
    const old = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    const oldId = idOf(old);
    old.leave();
    const next = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1);
    expect(next.drawn()).toBe(true);
    expect(idOf(next)).not.toBe(oldId);
    first.resolve('resolve');
    // Started right after the handler settled, still in the same task: the old slot is not looked at until the next task.
    await Promise.resolve();
    const third = start(widget, 'three');
    await vi.advanceTimersByTimeAsync(1);
    expect(idOf(third)).not.toBe(oldId);
    expect(next.drawn()).toBe(true);
    expect(next.failures).toEqual([]);
    expect(errors).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    const fourth = start(widget, 'four');
    await vi.advanceTimersByTimeAsync(1);
    expect(fourth.drawn()).toBe(true);
    expect(idOf(fourth)).toBe(oldId);
    expect(errors).toEqual([]);
  });

  it('keeps the new cell drawn and its own id when the old render handler rejects', async () => {
    const first = gate();
    plans = [
      { mount: 0, unmount: 0, renders: [{ kind: 'gate', outcome: first.promise }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
    ];
    const widget = widgetOf();
    const old = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    const oldId = idOf(old);
    old.leave();
    const next = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1);
    expect(next.drawn()).toBe(true);
    expect(idOf(next)).not.toBe(oldId);
    first.resolve('reject');
    await Promise.resolve();
    const third = start(widget, 'three');
    await vi.advanceTimersByTimeAsync(1);
    expect(idOf(third)).not.toBe(oldId);
    expect(next.drawn()).toBe(true);
    expect(next.failures).toEqual([]);
    expect(logOf(old)).toEqual([]);
    expect(errors).toEqual([]);
  });

  function logOf(cell: Cell) {
    return cell.failures;
  }

  it('keeps the new cell drawn when the old render handler throws synchronously', async () => {
    plans = [
      { mount: 0, unmount: 0, renders: [{ kind: 'syncThrow' }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
    ];
    const widget = widgetOf();
    const old = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    const oldId = idOf(old);
    expect(old.failures.map((one) => one.kind)).toEqual(['render_widget']);
    const next = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1);
    expect(next.drawn()).toBe(true);
    expect(idOf(next)).not.toBe(oldId);
    expect(next.failures).toEqual([]);
    expect(errors).toHaveLength(1);
    const third = start(widget, 'three');
    await vi.advanceTimersByTimeAsync(1);
    expect(third.drawn()).toBe(true);
    expect(idOf(third)).toBe(oldId);
    expect(errors).toHaveLength(1);
  });

  it('keeps the new cell drawn when the old render handler hangs past 30 s and then resolves', async () => {
    const first = gate();
    plans = [
      { mount: 0, unmount: 0, renders: [{ kind: 'gate', outcome: first.promise }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
    ];
    const widget = widgetOf();
    const old = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    const oldId = idOf(old);
    old.leave();
    const next = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1);
    expect(next.drawn()).toBe(true);
    expect(idOf(next)).not.toBe(oldId);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(next.drawn()).toBe(true);
    expect(next.failures).toEqual([]);
    first.resolve('resolve');
    await vi.advanceTimersByTimeAsync(1);
    expect(next.drawn()).toBe(true);
    expect(next.failures).toEqual([]);
    expect(errors).toEqual([]);
    const third = start(widget, 'three');
    await vi.advanceTimersByTimeAsync(1);
    expect(third.drawn()).toBe(true);
    expect(idOf(third)).toBe(oldId);
    expect(next.drawn()).toBe(true);
    expect(errors).toEqual([]);
  });

  it('keeps the new cell drawn when the old render handler hangs past 30 s and then rejects', async () => {
    const first = gate();
    plans = [
      { mount: 0, unmount: 0, renders: [{ kind: 'gate', outcome: first.promise }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
    ];
    const widget = widgetOf();
    const old = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    const oldId = idOf(old);
    old.leave();
    const next = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1);
    expect(next.drawn()).toBe(true);
    expect(idOf(next)).not.toBe(oldId);
    await vi.advanceTimersByTimeAsync(31_000);
    first.resolve('reject');
    await vi.advanceTimersByTimeAsync(1);
    expect(next.drawn()).toBe(true);
    expect(next.failures).toEqual([]);
    expect(errors).toEqual([]);
    const third = start(widget, 'three');
    await vi.advanceTimersByTimeAsync(1);
    expect(third.drawn()).toBe(true);
    expect(idOf(third)).toBe(oldId);
    expect(next.drawn()).toBe(true);
    expect(errors).toEqual([]);
  });

  it('keeps the slot busy until both overlapping render handler calls settle', async () => {
    const one = gate();
    const two = gate();
    plans = [
      { mount: 0, unmount: 0, renders: [{ kind: 'gate', outcome: one.promise }, { kind: 'gate', outcome: two.promise }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
      { mount: 0, unmount: 0, renders: [{ kind: 'resolve' }] },
    ];
    vi.spyOn(root.host, 'request').mockResolvedValue({ value: 1 });
    const widget = widgetOf({ request: { method: 'GET', path: '/api/one' }, transform: "{'value': 1}" });
    const old = start(widget, 'one');
    await vi.advanceTimersByTimeAsync(1);
    const oldId = idOf(old);
    old.rerun({});
    await vi.advanceTimersByTimeAsync(1);
    old.leave();
    const next = start(widget, 'two');
    await vi.advanceTimersByTimeAsync(1);
    expect(next.drawn()).toBe(true);
    expect(idOf(next)).not.toBe(oldId);
    one.resolve('reject');
    await vi.advanceTimersByTimeAsync(1);
    const third = start(widget, 'three');
    await vi.advanceTimersByTimeAsync(1);
    expect(third.drawn()).toBe(true);
    expect(idOf(third)).not.toBe(oldId);
    expect(next.drawn()).toBe(true);
    expect(next.failures).toEqual([]);
    expect(errors).toEqual([]);
    two.resolve('reject');
    await vi.advanceTimersByTimeAsync(1);
    expect(next.drawn()).toBe(true);
    expect(next.failures).toEqual([]);
    expect(errors).toEqual([]);
  });
});
