import { GtsPlugin } from '@gears-frontx/gts-plugin';
import type { ActionsChain, MfeRegistry, TypeSystemPlugin } from '@gears-frontx/mfes';

import {
  LANGUAGE_PROPERTY_ID,
  OVERLAY_CONTAINER_PROPERTY_ID,
  RENDER_WIDGET_ACTION_ID,
  THEME_PROPERTY_ID,
  WIDGET_TEXTS_PROPERTY_ID,
  WIDGET_TEXT_KINDS,
  WIDGETS_DOMAIN_ID,
  languageTagOf,
  type CellFailureKind,
  type Dashboard,
  type DashboardFailureKind,
  type FailureReport,
  type MarkPick,
  type OverlayContainerValue,
  type WidgetInstance,
  type WidgetTextsByLanguage,
  type WidgetTextsValue,
} from '../contract';
import { CellFailure, SharedRequests, formOf, runBinding, type Binding, type BindingResult, type VariableValues } from './binding';
import { RequestFailure, withTimeout, type DashboardHost } from './host';
import { extensionIdOf, renderStampIdOf, stampIdOf, type Role } from './ids';
import { baseTypeChanged, CANNOT_SHOW, effectiveTraits, escapeControls, firstLineOf, firstLinesOf, GTS_ENTITY_ID_FIELDS, registerBundle, registerDashboard, registerServedFile, renderTypeOf, typeOfWidget, type FileOutcome, type Serving, type TypeSources } from './register';
import { createWidgetsRegistry, WidgetEntryHandler, type WidgetEntries } from './registry';

/*
 * The dashboard root of the single-page hosting form: one registry with the
 * `widgets` domain, the served file and the dashboards it loaded, and the
 * flow of every cell (runtime FEATURE "Open a dashboard"). A product creates
 * one root and renders `<Dashboard root={...} />` wherever a dashboard shows,
 * several at once if it needs to (DESIGN §2.2, one root per registry); the
 * theme and the language it publishes are the same for all of them.
 */

/**
 * The result of `load`. A failed load carries `failure` with the kind of the step that failed and its console line
 * after `[dashboard] `; a load on or during a dispose carries none, as that is the host's own teardown.
 */
export type LoadOutcome = { ok: true; dashboard: Dashboard; failed: ReadonlyMap<string, string> } | { ok: false; failure?: { kind: DashboardFailureKind; message: string } };

/** The result of `refresh`: `problem` names why the root kept the definitions it read before. */
export type RefreshOutcome = { ok: true } | { ok: false; problem: string };

/**
 * The value the root publishes for the host's overlay container. The element sits in a private field: the type store
 * walks and copies the own fields of every value it registers, and an element a page framework rendered leads through
 * them into that framework's whole tree. The domain hands this same object to each widget.
 */
class OverlayContainer implements OverlayContainerValue {
  readonly #element: HTMLElement;
  constructor(element: HTMLElement) {
    this.#element = element;
  }
  get element(): HTMLElement {
    return this.#element;
  }
}

/**
 * The value the root publishes for the product's widget texts. The table sits in a private field, for the same
 * reason the overlay container's element does: the type store walks and copies the own fields of every value it
 * is given, and the table carries the product's functions, which a walk would reach and a copy would break.
 * The domain hands this same object to each widget, which reads its `table`.
 *
 * Every widget bundle of the root gets this one holder, and the checked table under it is made of plain objects:
 * a bundle that wrote into it, a language key of it or the `table` getter itself would change the words of every
 * other widget of the root. So the holder, the checked table at every depth and the prototype of this class are
 * frozen, and the root freezes only its own copy, never the object the product gave.
 */
class WidgetTextsHolder implements WidgetTextsValue {
  readonly #table: WidgetTextsByLanguage;
  constructor(table: WidgetTextsByLanguage) {
    this.#table = table;
  }
  get table(): WidgetTextsByLanguage {
    return this.#table;
  }
}

Object.freeze(WidgetTextsHolder.prototype);

/** The reason every request of a disposed root fails with. */
const DISPOSED = 'the dashboard root is disposed';

/** How the ids start under which the root writes the dashboards it loads and the cells it draws into its store. */
const SHOWN = ['gts.frontx.dashboard.', 'gts.frontx.mfes.ext.extension.v1~'];

/**
 * A fresh type store that holds what an answer can meet in the root's store: the bundle, every other type, and every
 * instance but the `SHOWN` ones that no file ever brought (`sources`). The root wrote those itself, one for each
 * dashboard, widget, render, data and extension it ever showed, so a copy of them would make a refresh slower with
 * every one. An answer cannot refer to them: on a new root, which showed nothing yet, it would fail. An instance may
 * refer to one that the root's store lists after it, so the refused ones are tried again as long as one more
 * registers; one that never does is left out. Two instances that refer to each other can stand in the root's store,
 * because one of them was registered earlier with other content: neither registers first, both would be left out,
 * and a healthy part of the answer that names one of them would fail in the dry run alone. So each waiting one then
 * registers once without its references to the other waiting ones (its own id stays), and the tried-again loop runs
 * once more over the full contents. A ring in which no instance can stand without its reference (a required property)
 * is still left out. One outside a ring that names such an instance can stay without that reference: the store asks
 * only whether a named instance is there, never what it holds.
 */
function dryStoreOf(root: TypeSystemPlugin, sources: TypeSources): { store: GtsPlugin; bundleIds: ReadonlySet<string> } {
  const store = new GtsPlugin({ isolated: true });
  const bundleIds = registerBundle(store);
  const ids = root.query('gts.*').filter((id) => !bundleIds.has(id));
  // A type id ends in `~`, an instance id does not; `getSchema` answers the content of both.
  for (const id of ids) if (id.endsWith('~')) store.registerSchema(root.getSchema(id) as Record<string, unknown>);
  let waiting = ids.filter((id) => !id.endsWith('~') && (sources.has(id) || !SHOWN.some((start) => id.startsWith(start))));
  const retry = () => {
    for (let before = Infinity; waiting.length > 0 && waiting.length < before; ) {
      before = waiting.length;
      waiting = waiting.filter((id) => {
        try {
          store.register(root.getSchema(id));
          return false;
        } catch {
          return true;
        }
      });
    }
  };
  retry();
  if (waiting.length > 0) {
    // A copy of the instance whose properties and list items that name another waiting instance are taken away, at
    // any depth; its own id stays.
    const waitingIds = new Set(waiting);
    const loose = (value: unknown, id: string): unknown => {
      const kept = (one: unknown) => typeof one !== 'string' || one === id || !waitingIds.has(one);
      if (Array.isArray(value)) return value.filter(kept).map((one) => loose(one, id));
      if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, one]) => kept(one)).map(([key, one]) => [key, loose(one, id)]));
      return value;
    };
    for (const id of waiting) {
      try {
        store.register(loose(root.getSchema(id), id));
      } catch {
        // It waits for the loop below, which registers it once the ones it names are there.
      }
    }
    retry();
  }
  return { store, bundleIds };
}

/**
 * Checks one publication of widget texts against `WIDGET_TEXT_KINDS` and returns the table the widgets get: one
 * console line per wrong key, and that key is left out, so it falls through to the next table, key by key. The
 * wrong things: a language key that is no tag, a second key for one tag, a language or a group that is no table
 * of words, an unknown word key, a value that is no string where a string is wanted or no function where a
 * function is wanted, a language, a group or a word that cannot be read, and an empty string. No limit on the
 * length of a text. The product's value is never printed, only its keys and the kinds the kinds table names.
 */
function checkedWidgetTexts(table: WidgetTextsByLanguage): WidgetTextsByLanguage {
  const wrong = (detail: string) => console.error(`[dashboard] ${escapeControls(`the widget text ${detail}`)}`);
  const wordOf = (key: string, path: string, given: unknown, kind: 'string' | 'function'): unknown => {
    if (typeof given !== kind) wrong(`${key}${path} is not a ${kind}`);
    else if (kind === 'string' && (given as string).trim() === '') wrong(`${key}${path} is empty`);
    else return given;
    return undefined;
  };
  const groupOf = (key: string, path: string, given: unknown, kinds: Record<string, unknown>): Record<string, unknown> | undefined => {
    if (typeof given !== 'object' || given === null || Array.isArray(given)) {
      wrong(`${key}${path} is not a table of words`);
      return undefined;
    }
    const words = given as Record<string, unknown>;
    for (const name of Object.keys(words)) if (!Object.hasOwn(kinds, name)) wrong(`${key}${path}.${name} is not a word of a widget`);
    const kept: Record<string, unknown> = {};
    for (const [name, kind] of Object.entries(kinds)) {
      const at = `${path}.${name}`;
      let word: unknown;
      try {
        if (!Object.hasOwn(words, name)) continue;
        word = typeof kind === 'object' && kind !== null ? groupOf(key, at, words[name], kind as Record<string, unknown>) : wordOf(key, at, words[name], kind as 'string' | 'function');
      } catch {
        wrong(`${key}${at} cannot be read`);
        continue;
      }
      if (word !== undefined) kept[name] = word;
    }
    // Frozen at every depth: every bundle of the root reads this one table, and a write into it from one bundle
    // would change the words of every other widget.
    return Object.freeze(kept);
  };
  const clean: Record<string, Record<string, unknown>> = {};
  const seen = new Map<string, string>();
  // A read of the product's table can throw (a getter, a proxy). Each language, group and word is read in a `try` of
  // its own, here and in `groupOf`, so what throws takes its key alone down.
  for (const key of Object.keys(table)) {
    const tag = languageTagOf(key);
    if (tag === undefined) {
      wrong(`${key} is not a language tag`);
      continue;
    }
    const first = seen.get(tag);
    if (first !== undefined) {
      wrong(`${key} is a second key for the language of ${first}`);
      continue;
    }
    seen.set(tag, key);
    try {
      const kept = groupOf(key, '', (table as Record<string, unknown>)[key], WIDGET_TEXT_KINDS);
      if (kept) clean[key] = kept;
    } catch {
      wrong(`${key} cannot be read`);
    }
  }
  // The table of languages is frozen with its groups: the leaves, the product's own words and functions, are not.
  return Object.freeze(clean);
}

/**
 * Runs `run` with a signal that aborts when `signal` or `stop` aborts. Either abort rejects at once, `stop` with
 * `reason` and `signal` with its own reason, whether or not the host heeds the signal, so nothing of the root waits on
 * that answer after it. Both listeners go once `run` settles or either signal aborts. `run` is called in the next
 * microtask, and not at all when either signal aborted before then.
 */
function untilStopped<T>(stop: AbortSignal, reason: string, signal: AbortSignal, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (stop.aborted) return Promise.reject(new RequestFailure(reason));
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const settled = () => {
      stop.removeEventListener('abort', stopped);
      signal.removeEventListener('abort', aborted);
    };
    const end = (failure: RequestFailure) => {
      settled();
      controller.abort(failure);
      reject(failure);
    };
    const stopped = () => end(new RequestFailure(reason));
    const aborted = () => end(signal.reason instanceof RequestFailure ? signal.reason : new RequestFailure('the request was aborted'));
    stop.addEventListener('abort', stopped, { once: true });
    signal.addEventListener('abort', aborted, { once: true });
    // A request aborted before it starts fails at once.
    if (signal.aborted) aborted();
    // A host that throws instead of returning a promise rejects like one that rejects. An abort that came before the
    // host is called keeps the host from being called.
    void Promise.resolve()
      .then(() => {
        if (controller.signal.aborted) throw controller.signal.reason;
        return run(controller.signal);
      })
      .then(resolve, reject)
      .finally(settled);
  });
}

/**
 * What a cell shows; the root reports each change to the cell's frame. `placing`: the data is ready and the cell lays out the widget's container, still under its loader, before `render_widget` goes out.
 * `retry` is true on a cannot-be-shown state that came from a failed data request (`RequestFailed`): the frame offers a retry.
 * `failure` comes with each cannot-be-shown state, for the host's `onFailure`, except on a root disposed before the cell ran.
 */
export type CellUpdate =
  | { state: 'loading' | 'placing' | 'shown' | 'cannot-be-shown'; retry?: boolean; failure?: Extract<FailureReport, { scope: 'cell' }> }
  | { container: HTMLElement; placed: () => void };

/**
 * A running cell: `leave` unmounts its extension; `rerun` runs its binding again with new variable values; `ended` is
 * true once the cell failed before its extension was ready or its render_widget or an unexpected unmount ended it.
 * `requestFailed` is true while the cell's last run ended in a failed data request; `source` is the shared request
 * its binding reads, if any; `waitsOn` is true when the newest run awaited this held answer of it, whether or not it
 * has reported the result yet. A retry is a `rerun` with the current values.
 */
export interface CellRun {
  leave: () => void;
  rerun: (values: VariableValues) => void;
  ended: () => boolean;
  requestFailed: () => boolean;
  waitsOn: (answer: Promise<unknown>) => boolean;
  source?: string;
}

/** How long the root waits for a cell to take its widget's container before it sends `render_widget` anyway. */
const PLACE_TIMEOUT_MS = 2_000;

export interface DashboardRootOptions {
  /** Answers the root's dashboard and data requests (`fetchHost` for a same-origin API). */
  host: DashboardHost;
  /** The page origin binding paths resolve against; the current page's by default. */
  origin?: string;
  /**
   * The origins widget bundles may load from: the page origin by default. A
   * bundle on another origin (a CDN) loads only when its origin is listed here
   * and that server allows the page origin by CORS (DESIGN §3.5).
   */
  bundleOrigins?: readonly string[];
  /**
   * Tests only: widget entries loaded from the product's own bundle instead
   * of their widget bundles, by entry id (`WIDGET_ENTRIES` from
   * `@gears-frontx/frontx-dashboard-widgets/testing`).
   */
  entries?: WidgetEntries;
  /**
   * The product's words for the widgets, by language tag, published once at the start. A publication (this option
   * or `publishWidgetTexts`) replaces the whole table: `{}` takes the replacements away, and every widget resolves
   * its words from the new table key by key. Without the option nothing is published, and every widget speaks the
   * built-in English.
   */
  widgetTexts?: WidgetTextsByLanguage;
}

const MOUNT_TIMEOUT_MS = 30_000;

const UNEXPECTED_UNMOUNT = 'the widget was unmounted by an unmount_ext the root did not send: the render_widget chain ended in fallback or timed out, or the widget unmounted itself';
const MOUNT_REFUSED = 'the registry refused the mount';

/** The running cell of a slot: what a pick needs, its mount wait, whether its mount ended, and its terminal failure. */
interface SlotOwner {
  readonly dashboardId: string;
  readonly widgetId: string;
  readonly role: Role;
  /** Ends with the mount, or rejects with the reason it failed. */
  readonly wait: Promise<void>;
  mountEnded: boolean;
  /** An unmount of the extension ended the cell, so the root sends none of its own. */
  byUnmount: boolean;
  timer?: ReturnType<typeof setTimeout>;
  settle(error?: unknown): void;
  cancel(): void;
  lost(problem: string): void;
}

/** The one record of an extension id in the root. */
interface Slot {
  readonly id: string;
  readonly widgetId: string;
  readonly role: Role;
  readonly entry: string;
  owner?: SlotOwner;
  /** The dashboards that keep the registration for a return. */
  readonly dashboards: Set<string>;
  /** What still runs at the registry: a registration, an unregister, a physical mount or unmount, a chain just sent. */
  work: number;
  /** The `render_widget` handler calls that have not settled. */
  renders: number;
  readonly waiters: Set<() => void>;
}

/** The logical name of a slot and of a dashboard definition cell: widget id, role and entry id. */
const logicalKey = (widgetId: string, role: Role, entry: string) => `${widgetId.toLowerCase()}|${role}|${entry.toLowerCase()}`;

/** The entity-id fields without `id`, in the store's order: the two lists below share them with `register.ts`. */
const GTS_ID_FIELDS = GTS_ENTITY_ID_FIELDS.filter((field) => field !== 'id');

/**
 * Fields the type store (gts-ts 0.11) reads as an entity's id or schema before `id`; transform output must not
 * carry them. No catalog data type has a top-level field of these names, so valid data never does.
 */
const GTS_IDENTITY_FIELDS = [...GTS_ID_FIELDS, '$schema', 'gtsTid', 'gtsType', 'gtsT', 'gts_t', 'gts_tid', 'gts_type', 'type', 'schema'];

/**
 * Top-level render fields the type store (gts-ts 0.11) reads as the instance's identity or as a schema marker, and `id`,
 * which the root stamps: a render carrying one would register under another id or not as an instance at all. The type
 * names (`type`, `schema`, `gtsType` and their kin) are not here: the store validates a render that carries one against
 * the stamp's render type, which judges it like any other field.
 */
export const RENDER_RESERVED_FIELDS = ['id', ...GTS_ID_FIELDS, '$schema'];

/** An allowed bundle origin as the check compares it: a base address such as `https://cdn.example.com/widgets/` counts as its origin. */
const originOf = (address: string): string[] => {
  try {
    const url = new URL(address);
    // Bundles load over http(s) only; any other value (data:, file:, a bare host name) allows nothing.
    return url.protocol === 'https:' || url.protocol === 'http:' ? [url.origin] : [];
  } catch {
    return [];
  }
};

export class DashboardRoot {
  readonly types: TypeSystemPlugin;
  /** Absent when the registry rejected the `widgets` domain: a failed start, with no exit. */
  readonly registry?: MfeRegistry;
  readonly host: DashboardHost;
  readonly origin: string;
  private readonly bundleIds: Set<string>;
  private readonly containers = new Map<string, HTMLElement>();
  /** One record per extension id: its owner, retained dashboards, work in flight and active render handlers. */
  private readonly slots = new Map<string, Slot>();
  private file?: Promise<FileOutcome>;
  /** The controller of the first read of the served file in flight, aborted by a refresh that stored a newer file. */
  private reading?: AbortController;
  private readonly loads = new Map<string, Promise<LoadOutcome>>();
  /**
   * The pick dispatcher of each shown `Dashboard` view, by the id of the dashboard the view shows. One dashboard
   * id may be shown by several views at once, so each view keeps its own dispatcher and a pick of the dashboard
   * reaches every view showing it; a view whose prop is absent keeps a dispatcher that drops.
   */
  private readonly pickHandlers = new Map<string, Set<(pick: MarkPick) => void>>();
  /** The last theme id and language the `widgets` domain accepted, each on its own. */
  private readonly published: { theme?: string; language?: string; overlays?: HTMLElement | null } = {};
  /** The element each holder (a `Dashboard` view, or the root for a host's own call) holds for the widgets' overlays, the latest publication last. */
  private readonly overlayHolders = new Map<object, HTMLElement>();
  /** The first source of each type the served file brought, and the ids of its instances, kept over every read of the file. */
  private readonly sources: TypeSources = new Map();
  /** What the last good read of the served file serves: the manifests and entries with their canonical content, and the dashboards. */
  private serving: Serving = { dashboards: new Map(), instances: new Map() };
  /** Aborted by `dispose`: every request of the root in flight fails with it. */
  private readonly disposal = new AbortController();
  private disposing?: Promise<void>;
  /** The listeners `subscribe` added; each is called after a refresh read new definitions. */
  private readonly listeners = new Set<() => void>();
  private refreshed = 0;
  /** The newest `refresh` call, its token and the controller of its file request. */
  private refreshing?: { token: number; done: Promise<RefreshOutcome>; controller: AbortController };
  private refreshes = 0;
  /** The last outcome given for each dashboard id, with a key of its content: a load of the same content gives it again. */
  private readonly given = new Map<string, { key: string; outcome: LoadOutcome }>();
  /** The ends of the waits of a cell to take its container: `dispose` ends them all. */
  private readonly waits = new Set<() => void>();

  constructor({ host, entries = {}, origin = globalThis.location?.origin ?? '', bundleOrigins = [origin], widgetTexts }: DashboardRootOptions) {
    // Every request of the root goes through this host, so `dispose` ends them all.
    const disposal = this.disposal.signal;
    this.host = {
      loadFile: (signal) => untilStopped(disposal, DISPOSED, signal, (both) => host.loadFile(both)),
      request: (request, signal) => untilStopped(disposal, DISPOSED, signal, (both) => host.request(request, both)),
    };
    this.origin = origin;
    this.types = new GtsPlugin({ isolated: true });
    this.bundleIds = registerBundle(this.types);
    try {
      const handler = new WidgetEntryHandler(entries, new Set(bundleOrigins.flatMap(originOf)), {
        started: (id) => this.renderStarted(id),
        settled: (id) => this.renderSettled(id),
      });
      this.registry = createWidgetsRegistry(this.types, handler, this.containers, {
        mounting: (id) => this.mounting(id),
        unmounting: (id) => this.unmounting(id),
        mounted: (id, error) => this.mounted(id, error),
        picked: (id, payload) => this.pickOf(id, payload),
      });
    } catch (error) {
      console.error(`[dashboard] the registry rejected the widgets domain: ${firstLineOf(error, CANNOT_SHOW)}`);
    }
    // With the option the table goes out at once; on a failed start (no registry) the publish does nothing.
    if (widgetTexts !== undefined) this.publishWidgetTexts(widgetTexts);
  }

  /** Attaches the element under which the domain places the widget containers before a cell takes them. */
  attach(element: HTMLElement | null): void {
    if (element && !this.disposed) this.registry?.getMounter(WIDGETS_DOMAIN_ID).attach(element);
  }

  private get disposed(): boolean {
    return this.disposal.signal.aborted;
  }

  /** How many times `refresh` read new definitions: a view loads its dashboard again when it changes. */
  get version(): number {
    return this.refreshed;
  }

  /**
   * Calls `listener` after each `refresh` that read new definitions, once `version` has changed; returns the call that
   * removes it. A disposed root keeps no listener.
   */
  subscribe(listener: () => void): () => void {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /**
   * Reads the served file again; each shown `Dashboard` then loads its dashboard from the new definitions and redraws
   * it, and one whose definition is unchanged keeps its cells as they are. A cell loads its own copy of the widget code
   * when its extension id has not run in this root yet: a new widget, a widget whose type changed, and a cell that
   * starts while the one it replaces still leaves, which takes the next number. A later refresh reuses a copy when the number it ran with is free again; a cell that takes a number no cell has run with loads the code once more. A
   * dashboard missing from the new file shows its cannot-be-shown state, as on a first load.
   *
   * A refresh fails when the file request fails, the base file is rejected by the type store, a base type is defined
   * otherwise than the type store holds it, or the dry run of the answer refuses it. The dry run refuses when a part
   * is left out for one of its types, one that equals a bundle base or one the store holds with other content,
   * whatever else is wrong with the part, and either a type of that clash which a served file held before the run is
   * not brought as held by the answer, or a manifest, entry or dashboard the part names, which the root serves now,
   * would be missing or different. On a failure the root keeps the definitions it read before, every shown dashboard
   * stays as drawn, one console line names the problem, and the outcome carries it. A part left out for any other
   * reason does not fail the refresh, as on a first load.
   *
   * The last call wins: a call made while another runs aborts the other's file request, and every earlier call
   * resolves with the outcome of the latest one. A refresh that reads a new file aborts a first read of the served
   * file still in flight, so a load waiting on it takes the refreshed file at once; a failed refresh leaves that first
   * read as it is. After `dispose` it resolves `{ ok: false }` and reads nothing; a call still in flight when `dispose`
   * runs resolves `{ ok: false }` with the disposed reason and writes no console line.
   */
  refresh(): Promise<RefreshOutcome> {
    if (this.disposed) return Promise.resolve(this.refreshFailed(DISPOSED));
    this.refreshing?.controller.abort();
    const controller = new AbortController();
    const token = (this.refreshes += 1);
    const done = this.refreshOnce(token, controller.signal);
    this.refreshing = { token, done, controller };
    return done;
  }

  private refreshFailed(problem: string): RefreshOutcome {
    console.error(`[dashboard] ${escapeControls(`the dashboard definitions cannot be refreshed: ${problem}`)}`);
    return { ok: false, problem };
  }

  private async refreshOnce(token: number, signal: AbortSignal): Promise<RefreshOutcome> {
    // A newer call took over: this one resolves with that call's outcome, and reports nothing of its own.
    const latest = () => (this.refreshing && this.refreshing.token !== token ? this.refreshing.done : undefined);
    let answer: unknown;
    try {
      answer = await withTimeout((timeout) => untilStopped(signal, 'a later refresh took over', timeout, (both) => this.host.loadFile(both)));
    } catch (error) {
      // A refresh in flight when the root was disposed ends with that reason and reports nothing after the dispose.
      if (this.disposed) return { ok: false, problem: DISPOSED };
      return latest() ?? this.refreshFailed(`the served file could not be loaded: ${firstLinesOf(error, 2, CANNOT_SHOW)}`);
    }
    if (this.disposed) return { ok: false, problem: DISPOSED };
    const newer = latest();
    if (newer) return newer;
    let file: FileOutcome;
    try {
      const [base] = Array.isArray(answer) ? answer : [answer];
      // The base file registers first on a type store of its own, as on a first load: a base file the store rejects
      // halfway leaves nothing of itself in the root's store.
      const trial = new GtsPlugin({ isolated: true });
      const trialBundle = registerBundle(trial);
      const changed = baseTypeChanged(this.types, trial, base);
      if (changed) return this.refreshFailed(`the served file: ${changed}`);
      const tried = registerServedFile(trial, base, trialBundle);
      if (!tried.ok) return this.refreshFailed(tried.problem);
      // The dry run: the whole answer on a fresh type store of its own that holds what the answer can meet in the
      // root's store (`dryStoreOf`), so a part that would be left out for one of its types, and would take a
      // definition or a view the root serves with it, refuses the refresh. The base file registers here a second
      // time, on the dry run's own store and not on the one the base was tried on: a type that only the base file
      // of this answer brings is recorded as brought with the served file as its source, and a part left out for
      // it refuses nothing, as for a type an earlier part of the answer brought. The run writes into the copy of
      // the map of sources it gets, and judges by the keys the copy has here: the types held before the refresh.
      const { store: dryStore, bundleIds: dryBundle } = dryStoreOf(this.types, this.sources);
      const dry = registerServedFile(dryStore, answer, dryBundle, new Map(this.sources), this.serving);
      if (!dry.ok) return this.refreshFailed(dry.problem);
      file = registerServedFile(this.types, answer, this.bundleIds, this.sources);
    } catch (error) {
      return this.refreshFailed(`the served file cannot be registered: ${firstLinesOf(error, 2, CANNOT_SHOW)}`);
    }
    if (!file.ok) return this.refreshFailed(file.problem);
    this.file = Promise.resolve(file);
    this.serving = file;
    this.loads.clear();
    this.refreshed += 1;
    this.reading?.abort();
    if (this.disposed) return { ok: false, problem: DISPOSED };
    // A listener that throws is written as one line; the others are still told, and the outcome stays.
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        console.error(`[dashboard] ${escapeControls(`a refresh listener failed: ${firstLineOf(error, 'listener threw a value that cannot be shown')}`)}`);
      }
    }
    // A listener may start a newer call: this one then resolves with that call's outcome.
    return latest() ?? { ok: true };
  }

  /**
   * Releases everything the root holds: each slot waits on its own for its physical mount or unmount, then it is
   * unregistered and its container leaves the page; render handlers are not waited for. It disposes of the registry,
   * aborts every request in flight, clears its timers and drops its listeners, loads and definitions. The widget code
   * the page loaded stays in the page's module cache, which only a page reload clears.
   *
   * A load or refresh in flight then resolves `{ ok: false }` with no console line, and a cell that was running shows
   * nothing more and leaves no widget behind.
   * After it, `load` and `refresh` resolve `{ ok: false }` with one console line, a cell run shows cannot-be-shown,
   * `publish`, `publishWidgetTexts`, `publishOverlayContainer`, `withdrawOverlayContainer` and `attach` do nothing, and `subscribe` adds nothing. A second call returns
   * the first call's promise. A new root made after it works on its own.
   */
  dispose(): Promise<void> {
    this.disposing ??= this.disposeOnce();
    return this.disposing;
  }

  private async disposeOnce(): Promise<void> {
    this.disposal.abort();
    this.refreshing?.controller.abort();
    this.listeners.clear();
    this.overlayHolders.clear();
    this.published.overlays = undefined;
    for (const end of [...this.waits]) end();
    const slots = [...this.slots.values()];
    for (const slot of slots) {
      const owner = slot.owner;
      if (!owner) continue;
      slot.owner = undefined;
      owner.byUnmount = true;
      owner.settle(new Error(DISPOSED));
    }
    this.loads.clear();
    this.given.clear();
    this.file = undefined;
    await Promise.all(slots.map((slot) => this.disposeSlot(slot)));
    await this.registry?.dispose().catch(() => undefined);
    for (const container of this.containers.values()) container.remove();
    this.containers.clear();
    this.slots.clear();
    this.pickHandlers.clear();
    this.sources.clear();
    this.serving = { dashboards: new Map(), instances: new Map() };
  }

  /** Publishes the host theme id and language on the `widgets` domain; a change restyles every widget and re-runs nothing. */
  publish(theme: string, language: string): void {
    this.publishOne('theme', THEME_PROPERTY_ID, theme);
    this.publishOne('language', LANGUAGE_PROPERTY_ID, language);
  }

  /**
   * Records `value` as the element `holder` holds for the widgets' overlays (a view's `overlayContainer`), in place of
   * the one it held, or releases its record for null, and publishes the element of the holder that published last on
   * the `widgets` domain, or null when none holds one. Each `<Dashboard>` is a holder of its own; a host's own call
   * without `holder` stands for the root itself, one holder too. Each widget then moves its overlays there; with null
   * they stay inside its own shadow root. The element goes out in a holder object the type store does not walk
   * (`OverlayContainerValue` in the contract). An element already published is not written again, though the call
   * still counts as the holder's latest. Any value without an element (undefined from untyped code) is null.
   */
  publishOverlayContainer(value: HTMLElement | null, holder: object = this): void {
    if (!this.registry || this.disposed) return;
    // Deleted first: a Map keeps the place of a key that is set again, and the order here is that of the publications.
    this.overlayHolders.delete(holder);
    if (value) this.overlayHolders.set(holder, value);
    const element = [...this.overlayHolders.values()].at(-1) ?? null;
    if ((this.published.overlays ?? null) === element) return;
    try {
      this.registry.updateSharedProperty(OVERLAY_CONTAINER_PROPERTY_ID, element ? new OverlayContainer(element) : null);
      this.published.overlays = element;
    } catch (error) {
      console.error(`[dashboard] ${escapeControls(`the overlay container cannot be published: ${firstLineOf(error, CANNOT_SHOW)}`)}`);
    }
  }

  /**
   * Releases the record of `holder` (the root itself without one) while it still holds `element`; the element of the
   * remaining holder that published last is published, or null when none is left. Any other call changes nothing.
   */
  withdrawOverlayContainer(element: HTMLElement | null, holder: object = this): void {
    if (element && this.overlayHolders.get(holder) === element) this.publishOverlayContainer(null, holder);
  }

  /**
   * Publishes the theme or the language. The host can pass anything; a value the property type rejects keeps the last
   * one of that property, never stops the other one and never breaks the render.
   */
  private publishOne(name: 'theme' | 'language', propertyId: string, value: string): void {
    if (!this.registry || this.disposed || this.published[name] === value) return;
    try {
      this.registry.updateSharedProperty(propertyId, value);
      this.published[name] = value;
    } catch (error) {
      console.error(`[dashboard] ${escapeControls(`the ${name} cannot be published: ${firstLineOf(error, CANNOT_SHOW)}`)}`);
    }
  }

  /**
   * Publishes the product's whole table of widget texts, in place of the one before: every widget resolves its
   * words from the new table, so the same payload is drawn again with new words, with no request and no new
   * `render_widget`. `{}` takes the replacements away. One console line per wrong key of the table
   * (`checkedWidgetTexts`), and that key falls through. On a root without a registry (a failed start) or a
   * disposed root it does nothing.
   */
  publishWidgetTexts(table: WidgetTextsByLanguage): void {
    if (!this.registry || this.disposed) return;
    try {
      this.registry.updateSharedProperty(WIDGET_TEXTS_PROPERTY_ID, Object.freeze(new WidgetTextsHolder(checkedWidgetTexts(table))));
    } catch {
      // Nothing of the exception: the line names no value of the product's table.
      console.error('[dashboard] the widget texts cannot be published');
    }
  }

  /** Loads a dashboard id: the served file once, then the dashboard's registrations. A failed load is retried on the next call. */
  load(dashboardId: string): Promise<LoadOutcome> {
    let load = this.loads.get(dashboardId);
    if (!load) {
      load = this.loadOnce(dashboardId);
      this.loads.set(dashboardId, load);
      const drop = () => {
        if (this.loads.get(dashboardId) === load) this.loads.delete(dashboardId);
      };
      // A rejected load is dropped too, so the bookkeeping never leaves an unhandled rejection behind.
      void load.then((outcome) => {
        if (!outcome.ok) drop();
      }, drop);
    }
    return load;
  }

  private async loadOnce(dashboardId: string): Promise<LoadOutcome> {
    const disposedAtStart = this.disposed;
    // Without a kind (a load on a disposed root) the outcome carries no failure: the dispose is the host's own.
    const fail = (problem: string, kind?: DashboardFailureKind): LoadOutcome => {
      // A load that was in flight when the root was disposed reports nothing after the dispose.
      if (this.disposed && !disposedAtStart) return { ok: false };
      // A part may bring the dashboard and the ids the problem quotes, so the line is escaped as the part line is.
      const message = escapeControls(`dashboard ${dashboardId} cannot be shown: ${problem}`);
      console.error(`[dashboard] ${message}`);
      return kind ? { ok: false, failure: { kind, message } } : { ok: false };
    };
    if (disposedAtStart) return fail(DISPOSED);
    if (!this.registry) return fail('the widgets domain was rejected at start', 'start');
    const pending = (this.file ??= this.readFile());
    let file: FileOutcome;
    try {
      file = await pending;
    } catch (error) {
      // An answer the registration cannot even read: the file is dropped like a failed one, so the next load retries.
      file = { ok: false, problem: `the served file cannot be registered: ${firstLinesOf(error, 2, CANNOT_SHOW)}` };
    }
    if (!file.ok) {
      // Only the file this load awaited is dropped: a refresh that read a file since keeps it.
      if (this.file === pending) this.file = undefined;
      return fail(file.problem, 'file');
    }
    const dashboard = file.dashboards.get(dashboardId);
    if (!dashboard) return fail(`no dashboard ${dashboardId} in the served file`, 'dashboard');
    let outcome: ReturnType<typeof registerDashboard>;
    try {
      outcome = registerDashboard(this.types, dashboard, file.rejected);
    } catch (error) {
      // A dashboard the registration cannot even read fails like a rejected one, so the next load retries.
      return fail(`the dashboard cannot be registered: ${firstLinesOf(error, 2, CANNOT_SHOW)}`, 'dashboard');
    }
    if (!outcome.ok) return fail(outcome.problem, 'dashboard');
    if (this.disposed) return fail(DISPOSED);
    // Each failed widget is reported once, by its cell, when the cell runs. The cells run the copies read on load.
    const loaded: LoadOutcome = { ok: true, dashboard: outcome.dashboard, failed: outcome.failed };
    // A load after a refresh that left this dashboard as it was gives the outcome given before, so its cells stay.
    let key: string;
    try {
      key = JSON.stringify([outcome.dashboard, [...outcome.failed]]);
    } catch {
      // A dashboard from an in-code host that JSON cannot write is given as new each time.
      return loaded;
    }
    const before = this.given.get(dashboardId);
    if (before?.key === key) return before.outcome;
    this.given.set(dashboardId, { key, outcome: loaded });
    return loaded;
  }

  /**
   * The served file's first read. A refresh that reads a file while this one is in flight takes over: it aborts this
   * read at once, so this answer or failure registers nothing and the load takes the file the refresh read, and the
   * store and the loads keep the newer definitions. A failed refresh leaves this read as it is.
   */
  private readFile(): Promise<FileOutcome> {
    const controller = new AbortController();
    this.reading = controller;
    const clear = () => {
      if (this.reading === controller) this.reading = undefined;
    };
    const pending: Promise<FileOutcome> = withTimeout((timeout) => untilStopped(controller.signal, 'a refresh took over', timeout, (both) => this.host.loadFile(both))).then(
      (answer) => {
        clear();
        if (this.file !== pending) return this.newerFile();
        const file = registerServedFile(this.types, answer, this.bundleIds, this.sources);
        if (file.ok) this.serving = file;
        return file;
      },
      (error) => {
        clear();
        return this.file === pending ? ({ ok: false, problem: `the served file could not be loaded: ${firstLinesOf(error, 2, CANNOT_SHOW)}` } as const) : this.newerFile();
      },
    );
    return pending;
  }

  /** The file a refresh read when this first read was taken over and aborted, or the disposed reason once `dispose` dropped it. */
  private newerFile(): Promise<FileOutcome> | FileOutcome {
    return this.file ?? { ok: false, problem: DISPOSED };
  }

  /** Drops a load that has not settled, so the next mount of that id starts a new one (the owner state Loading to Started). */
  forget(dashboardId: string, load: Promise<LoadOutcome>): void {
    if (this.loads.get(dashboardId) === load) this.loads.delete(dashboardId);
  }

  /** Reports one end of work, counted down in the next task. */
  private endOf(slot: Slot): () => void {
    return () => this.endWorkLater(slot);
  }

  /** The physical mount of an extension has begun; the returned function reports its end. Throws when no running cell owns the slot. */
  private mounting(id: string): () => void {
    const slot = this.slots.get(id);
    if (!slot?.owner) throw new Error(`the extension ${id} has no running cell to mount`);
    slot.work += 1;
    return this.endOf(slot);
  }

  /** The physical mount settled: it ends the wait of the slot's owner, or rejects it with the reason. */
  private mounted(id: string, error?: unknown): void {
    const owner = this.slots.get(id)?.owner;
    if (!owner) return;
    if (!error) owner.mountEnded = true;
    owner.settle(error ?? undefined);
  }

  /** The physical unmount has begun: an owner that mounted loses the cell, an owner still mounting is refused. */
  private unmounting(id: string): () => void {
    const slot = this.slots.get(id);
    if (!slot) return () => undefined;
    slot.work += 1;
    const owner = slot.owner;
    if (!this.disposed && owner) {
      owner.byUnmount = true;
      if (owner.mountEnded) owner.lost(UNEXPECTED_UNMOUNT);
      else owner.settle(new Error(MOUNT_REFUSED));
    }
    return this.endOf(slot);
  }

  /** The widget's `render_widget` handler was called. */
  private renderStarted(id: string): void {
    const slot = this.slots.get(id);
    if (slot) slot.renders += 1;
  }

  /** A call of the handler settled; its fallback may still start in this task, so it is counted down in the next one. */
  private renderSettled(id: string): void {
    if (this.disposed) return;
    const slot = this.slots.get(id);
    if (!slot) return;
    setTimeout(() => {
      if (this.slots.get(id) !== slot) return;
      slot.renders -= 1;
      this.checkSlot(slot);
    }, 0);
  }

  /** Counts the end of one piece of work in the next task, then looks at the slot. */
  private endWorkLater(slot: Slot): void {
    setTimeout(() => {
      if (this.slots.get(slot.id) !== slot) return;
      slot.work -= 1;
      this.checkSlot(slot);
    }, 0);
  }

  private wake(slot: Slot): void {
    for (const waiter of [...slot.waiters]) waiter();
    slot.waiters.clear();
  }

  /** Resolves on the next change of the slot, or at once once the slot has left the map. */
  private waitForChange(slot: Slot): Promise<void> {
    return new Promise((resolve) => {
      if (this.slots.get(slot.id) !== slot) resolve(); else slot.waiters.add(resolve);
    });
  }

  /** Looks at an idle slot: unregisters it when still registered, and drops it when nothing is left. */
  private checkSlot(slot: Slot): void {
    if (this.slots.get(slot.id) !== slot) return;
    this.wake(slot);
    if (this.disposed || slot.owner || slot.work > 0 || slot.renders > 0 || slot.dashboards.size > 0) return;
    const registry = this.registry;
    if (!registry || !registry.getExtension(slot.id)) return this.dropSlot(slot);
    void this.unregisterSlot(slot, registry);
  }

  /** Unregisters the slot's extension, counting it as work until the call settles in the next task. */
  private unregisterSlot(slot: Slot, registry: MfeRegistry): Promise<void> {
    slot.work += 1;
    const finish = this.endOf(slot);
    return registry.unregisterExtension(slot.id).then(finish, finish);
  }

  private dropSlot(slot: Slot): void {
    if (this.slots.get(slot.id) !== slot) return;
    this.slots.delete(slot.id);
    this.wake(slot);
  }

  /** Sends one chain the root builds for a slot and counts it as work until the next task. */
  private sendChain(slot: Slot, chain: ActionsChain): void {
    slot.work += 1;
    this.endWorkLater(slot);
    this.registry?.executeActionsChain(chain);
  }

  /** The domain's `unmount_ext` action for an extension id, with no fallback. */
  private unmountAction(slot: Slot, registry: MfeRegistry): ActionsChain['action'] {
    return { type: registry.typeSystem.resolveUnmountExtActionId(), target: WIDGETS_DOMAIN_ID, payload: { subject: slot.id, history: 'none' } };
  }

  /** Clears the owner first, then unmounts a registered extension unless an unmount already ended the cell. */
  private releaseOwner(slot: Slot, owner: SlotOwner): void {
    if (slot.owner !== owner) return;
    slot.owner = undefined;
    owner.cancel();
    const registry = this.registry;
    if (!owner.byUnmount && !this.disposed && registry?.getExtension(slot.id)) this.sendChain(slot, { action: this.unmountAction(slot, registry) });
    this.checkSlot(slot);
  }

  /** Sends `mount_ext` with the unmount fallback and starts the root's 30 s mount deadline. */
  private requestMount(slot: Slot, owner: SlotOwner): void {
    const registry = this.registry;
    if (!registry) throw new Error('the widgets domain was rejected at start');
    owner.timer = setTimeout(() => owner.settle(new Error(`mount_ext did not finish within ${MOUNT_TIMEOUT_MS} ms`)), MOUNT_TIMEOUT_MS);
    const action = { type: registry.typeSystem.resolveMountExtActionId(), target: WIDGETS_DOMAIN_ID, payload: { subject: slot.id, history: 'none' } };
    this.sendChain(slot, { action, fallback: { action: this.unmountAction(slot, registry) } });
  }

  /** Waits for the physical work of one slot, ignoring render handlers, and unregisters it on its own. */
  private async disposeSlot(slot: Slot): Promise<void> {
    while (this.slots.get(slot.id) === slot) {
      while (slot.work > 0) await this.waitForChange(slot);
      const registry = this.registry;
      if (!registry || !registry.getExtension(slot.id)) break;
      await this.unregisterSlot(slot, registry);
    }
    this.dropSlot(slot);
  }

  private slotSettled(slot: Slot): boolean {
    return this.slots.get(slot.id) !== slot || slot.owner !== undefined || slot.dashboards.size > 0;
  }

  private async settleReleased(slots: readonly Slot[]): Promise<void> {
    await Promise.all(slots.map(async (slot) => {
      while (!this.slotSettled(slot)) await this.waitForChange(slot);
    }));
  }

  /**
   * Takes a dashboard off the slots it kept and lets the slot rule unregister or drop what no one holds. The promise
   * stays pending while something of a cell that left still runs, a render handler that never settles included.
   */
  release(dashboardId: string): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const touched = [...this.slots.values()].filter((slot) => slot.dashboards.delete(dashboardId));
    for (const slot of touched) this.checkSlot(slot);
    return this.settleReleased(touched);
  }

  /**
   * Takes a dashboard off the slots whose logical name the new definition does not name. The promise stays pending
   * while something of a cell that left still runs, a render handler that never settles included.
   */
  prune(dashboardId: string, dashboard: Dashboard): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const named = new Set<string>();
    for (const cell of dashboard.layout.cells) {
      for (const [widget, role] of [[cell.widget, 'cell'], [cell.larger_view, 'larger_view']] as const) {
        try {
          if (widget) named.add(logicalKey(widget.id, role, String(effectiveTraits(this.types, typeOfWidget(widget.id)).entry)));
        } catch {
          // A widget whose traits do not resolve runs no extension.
        }
      }
    }
    const touched: Slot[] = [];
    for (const slot of this.slots.values()) {
      if (!slot.dashboards.has(dashboardId) || named.has(logicalKey(slot.widgetId, slot.role, slot.entry))) continue;
      slot.dashboards.delete(dashboardId);
      touched.push(slot);
    }
    for (const slot of touched) this.checkSlot(slot);
    return this.settleReleased(touched);
  }

  /**
   * Sets the host's `onMarkPick` for one dashboard id, which the root calls when a widget extension sends the
   * `pick_mark` action (`drill_down: "host"`) of a cell of that dashboard; `undefined` sets nothing. One root
   * serves several shown `Dashboard` views, so the dispatchers are kept per dashboard id: a pick reaches every
   * view showing the dashboard the claimed cell runs in. Several views may show one dashboard id at once, so
   * each view keeps its own dispatcher and the root returns a disposer that removes that dispatcher alone: a
   * view that leaves, or moves to another dashboard, stops only its own deliveries, and the views that stay
   * keep theirs however the views mounted and left in between. The root itself calls a dispatcher with no
   * guard, so the caller guards (the view wraps the host's function in `callHost`).
   */
  setPickHandler(dashboardId: string, handler: ((pick: MarkPick) => void) | undefined): () => void {
    if (!handler) return () => undefined;
    const handlers = this.pickHandlers.get(dashboardId) ?? new Set<(pick: MarkPick) => void>();
    this.pickHandlers.set(dashboardId, handlers);
    handlers.add(handler);
    return () => {
      const kept = this.pickHandlers.get(dashboardId);
      if (kept?.delete(handler) && !kept.size) this.pickHandlers.delete(dashboardId);
    };
  }

  /**
   * Delivers one `pick_mark` the widgets domain accepted, or nothing: the payload's `extension` is claimed by the
   * widget, so the root reads the owner of that slot, and an unknown id or one without an owner is refused with
   * one console line and never reaches the host. The pick goes to the dispatchers of the dashboard the owner runs
   * in, so the views showing that dashboard hear of it alone; a dashboard no view shows a dispatcher for (or one
   * whose prop is absent) drops it. The claimed `role` is not read: the owner carries the identity.
   */
  private pickOf(extensionId: string, payload: Record<string, unknown>): void {
    const owner = this.slots.get(extensionId)?.owner;
    if (!owner) {
      console.error(
        `[dashboard] ${escapeControls(`a widget sent pick_mark for extension ${extensionId || '(none)'}, which no running cell of this root mounted, so the pick is dropped`)}`,
      );
      return;
    }
    const handlers = this.pickHandlers.get(owner.dashboardId);
    if (!handlers?.size) return;
    const row = payload.row;
    if (typeof row !== 'number' || !Number.isInteger(row) || row < 0) return;
    const series = payload.series;
    for (const handler of handlers)
      handler({
        dashboardId: owner.dashboardId,
        widgetId: owner.widgetId,
        role: owner.role,
        row,
        ...(typeof series === 'number' && Number.isInteger(series) && series >= 0 ? { series } : {}),
        values: payload.values,
      });
  }

  /**
   * The binding of a widget, or nothing: only a widget that registered and whose type's effective traits carry
   * `data_type` (a data widget) has one. A widget that failed its own registration may carry any `data`, and a widget
   * type outside `data_widget` has no data to deliver, so neither sends a request.
   */
  bindingOf(widget: WidgetInstance, failure: string | undefined): Binding | undefined {
    if (failure || widget.data === null || typeof widget.data !== 'object') return undefined;
    try {
      return effectiveTraits(this.types, typeOfWidget(widget.id)).data_type === undefined ? undefined : (widget.data as Binding);
    } catch {
      // A type that does not resolve fails the cell at its traits.
      return undefined;
    }
  }

  /**
   * Runs one cell or larger view: traits, extension slot, registration, mount, binding, stamp, `render_widget`.
   * Every failure stays in this cell. Returns its `leave`, which lets go of its extension, and its `rerun`, which
   * runs the binding again with new variable values and sends a new `render_widget` with the data, the extension
   * staying mounted. Each binding run holds a token: only the newest run of a cell that is still there delivers,
   * so an answer for an older value is dropped.
   */
  runCell({
    dashboardId,
    widget,
    role,
    failure,
    shared,
    values = {},
    update,
  }: {
    dashboardId: string;
    widget: WidgetInstance;
    role: Role;
    /** Set when the widget instance failed its own registration. */
    failure?: string;
    shared: SharedRequests;
    /** The current variable values. */
    values?: VariableValues;
    update: (change: CellUpdate) => void;
  }): CellRun {
    let live = true;
    let token = 0;
    /** Set once mounted: a re-run delivers its own data; ended stops re-runs; requestFailed marks a failed data request. */
    let deliver: ((data: Promise<BindingResult>, run: number) => Promise<void>) | undefined;
    let ended = false, requestFailed = false;
    let awaited: Promise<unknown> | undefined;
    let current = values;
    let slot: Slot | undefined, owner: SlotOwner | undefined;
    const registry = this.registry;
    const typeId = typeOfWidget(widget.id);
    // A cell that runs on a disposed root fails with that reason; one that was running when the root was disposed
    // reports nothing more.
    const disposedAtStart = this.disposed;
    // After every await of the run: a cell that left, or a root disposed since, goes no further.
    const gone = () => !live || this.disposed;
    const binding = this.bindingOf(widget, failure);
    const source = binding && formOf(binding) === 'shared' ? (binding as { source: string }).source : undefined;
    // Without a kind (a cell on a disposed root) the state carries no failure for the host: the dispose is its own.
    const fail = (problem: string, kind?: CellFailureKind) => {
      if (!deliver) ended = true;
      if (!live || (this.disposed && !disposedAtStart)) return;
      const message = escapeControls(`dashboard ${dashboardId}, widget ${widget.id} (${typeId}), ${role}: ${problem}`);
      console.error(`[dashboard] ${message}`);
      requestFailed = kind === 'request' && !ended;
      let failure: Extract<FailureReport, { scope: 'cell' }> | undefined;
      if (kind) {
        failure = { scope: 'cell', kind, dashboardId, widgetId: widget.id, widgetType: typeId, role, retryable: requestFailed, message };
        if (source !== undefined) failure.source = source;
      }
      update({ state: 'cannot-be-shown', ...(requestFailed ? { retry: true } : {}), ...(failure ? { failure } : {}) });
    };
    const giveUp = () => { if (slot && owner) this.releaseOwner(slot, owner); };
    const lose = (problem: string) => {
      ended = true;
      token += 1;
      if (owner) owner.byUnmount = true;
      if (slot && owner) this.releaseOwner(slot, owner);
      fail(problem, 'render_widget');
    };
    update({ state: !failure && binding && formOf(binding) !== 'static' ? 'loading' : 'shown' });

    const run = async () => {
      if (disposedAtStart) return fail(DISPOSED);
      if (!registry) return fail('the widgets domain was rejected at start', 'mount');
      if (failure) return fail(`the widget fails its own registration: ${failure}`, 'definition');
      let entry: string, dataType: string | undefined, renderType: string;
      try {
        const traits = effectiveTraits(this.types, typeId);
        entry = String(traits.entry);
        dataType = traits.data_type === undefined ? undefined : String(traits.data_type);
        if (dataType !== undefined && !this.types.getSchema(dataType)) throw new Error(`data_type ${dataType} is not registered`);
        renderType = renderTypeOf(this.types, typeId);
        if (!this.types.getSchema(renderType)) throw new Error(`render type ${renderType} is not registered`);
      } catch (error) {
        return fail(`traits: ${firstLinesOf(error, 2, CANNOT_SHOW)}`, 'definition');
      }
      // The render is stamped and registered as its own instance, so it is validated against its exact render type,
      // as the data is against its data type; a failure fails this cell before anything mounts.
      // Reading and copying the render runs inside the try: a render from an in-code host may throw from a getter.
      let render: Record<string, unknown> | undefined;
      try {
        const named = RENDER_RESERVED_FIELDS.find((field) => Object.hasOwn(widget.render, field));
        if (named) return fail(`the render carries the GTS field ${named}`, 'definition');
        render = { ...widget.render, id: renderStampIdOf(renderType, widget.id, role) };
        this.types.register(render);
      } catch (error) {
        const problem = firstLinesOf(error, 2, CANNOT_SHOW);
        return fail(render ? `the render fails ${renderType}: ${problem}` : `the render cannot be read: ${problem}`, 'definition');
      }
      // The leave and release of a same-commit run come first: StrictMode's first run ends here and takes no slot.
      await Promise.resolve();
      if (gone()) return;
      // Take the lowest free slot for this widget, role and entry in one synchronous step.
      let n = 0, chosen: Slot | undefined, id = '';
      for (;;) {
        id = extensionIdOf(widget.id, role, entry, n);
        const found = this.slots.get(id);
        if (!found) {
          chosen = { id, widgetId: widget.id, role, entry, dashboards: new Set(), work: 0, renders: 0, waiters: new Set() };
          this.slots.set(id, chosen);
          break;
        }
        if (!found.owner && found.work === 0 && found.renders === 0) { chosen = found; break; }
        n += 1;
      }
      slot = chosen;
      let resolveWait!: () => void, rejectWait!: (error: Error) => void;
      const wait = new Promise<void>((resolve, reject) => { resolveWait = resolve; rejectWait = reject; });
      void wait.catch(() => undefined);
      let done = false;
      const clearTimer = () => { if (made.timer !== undefined) { clearTimeout(made.timer); made.timer = undefined; } };
      const made: SlotOwner = {
        dashboardId, widgetId: widget.id, role, mountEnded: false, byUnmount: false, wait,
        settle: (error?: unknown) => {
          if (done) return;
          done = true;
          clearTimer();
          if (error) rejectWait(error instanceof Error ? error : new Error(firstLinesOf(error, 2, CANNOT_SHOW)));
          else resolveWait();
        },
        cancel: () => { clearTimer(); if (!done) { done = true; resolveWait(); } },
        lost: lose,
      };
      owner = made;
      slot.owner = made;
      this.wake(slot);
      if (!registry.getExtension(id)) {
        slot.work += 1;
        const endWork = this.endOf(slot);
        try {
          await registry.registerExtension({ id, domain: WIDGETS_DOMAIN_ID, entry });
        } catch (error) {
          fail(`the generated extension is rejected: ${firstLinesOf(error, 2, CANNOT_SHOW)}`, 'mount');
          giveUp();
          return;
        } finally {
          endWork();
        }
      }
      if (gone()) return;
      slot.dashboards.add(dashboardId);
      this.wake(slot);
      this.requestMount(slot, made);
      latest = start(current);
      try {
        await made.wait;
      } catch (error) {
        fail(`mount_ext failed: ${firstLinesOf(error, 2, CANNOT_SHOW)}`, 'mount');
        giveUp();
        return;
      }
      if (gone() || ended) return;
      deliver = (data, runNumber) => this.deliverCell({ slot: slot!, id, widget, role, binding, dataType, render, registry, data, isCurrent: () => live && runNumber === token && !this.disposed, fail, update });
      // A re-run during the mount replaced `latest`: the newest run delivers.
      await deliver(latest!.data, latest!.run);
    };
    let latest: { data: Promise<BindingResult>; run: number } | undefined;
    const start = (current: VariableValues) => {
      const run = ++token;
      requestFailed = false;
      awaited = undefined;
      const onShared = (answer: Promise<unknown>) => { if (run === token) awaited = answer; };
      const data = binding
        ? runBinding({ binding, host: this.host, shared, origin: this.origin, values: current, isLive: () => live && run === token, onShared })
        : Promise.resolve({ dropped: false as const, data: undefined });
      data.catch(() => undefined);
      return { data, run };
    };
    void run();

    return {
      leave: () => {
        live = false;
        if (slot && owner) this.releaseOwner(slot, owner);
      },
      rerun: (next) => {
        current = next;
        // A cell with no request, or one that failed before its extension was ready, has nothing to re-run; a cell
        // whose binding has not started yet starts it with `current`.
        if (!live || ended || !binding || formOf(binding) === 'static' || latest === undefined) return;
        latest = start(next);
        update({ state: 'loading' });
        if (deliver) void deliver(latest.data, latest.run);
      },
      ended: () => ended,
      requestFailed: () => requestFailed,
      waitsOn: (answer) => awaited === answer,
      source,
    };
  }

  /** Stamps a binding run's data and sends `render_widget`, unless a newer run or the cell's leave made the run stale. */
  private async deliverCell({
    slot, id, widget, role, binding, dataType, render, registry, data, isCurrent, fail, update,
  }: {
    slot: Slot; id: string; widget: WidgetInstance; role: Role; binding: Binding | undefined;
    dataType: string | undefined; render: Record<string, unknown>; registry: MfeRegistry; data: Promise<BindingResult>;
    isCurrent: () => boolean; fail: (problem: string, kind?: CellFailureKind) => void; update: (change: CellUpdate) => void;
  }): Promise<void> {
    // The title it checked, trimmed, so the widget's accessible name has no stray spaces; a blank title sends none.
    const title = typeof widget.title === 'string' ? widget.title.trim() : '';
    // The role goes with every payload: a widget whose render carries drill_down "host" names it back in a pick_mark.
    let payload: Record<string, unknown> = { render, role, ...(title ? { title } : {}) };
    try {
      const result = await data;
      if (result.dropped || !isCurrent()) return;
      if (binding && dataType) {
        if (result.data === null || typeof result.data !== 'object' || Array.isArray(result.data)) throw new CellFailure(`the transform result is not an object`, 'data');
        // The stamp is the data's only identity: a result that names its own GTS id or schema would register under it unchecked.
        const named = GTS_IDENTITY_FIELDS.find((field) => Object.hasOwn(result.data as object, field));
        if (named) throw new CellFailure(`the transform result carries the GTS field ${named}`, 'data');
        const stamped = { ...(result.data as object), id: stampIdOf(dataType, widget.id, role) };
        try {
          this.types.register(stamped);
        } catch (error) {
          throw new CellFailure(`the data fails ${dataType}: ${firstLinesOf(error, 2, CANNOT_SHOW)}`, 'data');
        }
        // The instance's own empty text, checked with the instance: a larger view sends its own, never the cell's.
        const emptyText = typeof widget.empty_text === 'string' ? { empty_text: widget.empty_text } : {};
        payload = { ...payload, ...(widget.value_format ? { value_format: widget.value_format } : {}), ...emptyText, data: stamped };
      }
    } catch (error) {
      if (!isCurrent()) return;
      // A failure the root does not know the step of is its own defect.
      return fail(error instanceof Error ? error.message : firstLinesOf(error, 2, CANNOT_SHOW), error instanceof CellFailure ? error.kind : 'unknown');
    }
    if (!isCurrent()) return;
    // The widget draws at the size of its cell: the root sends `render_widget` once the cell holds the container.
    update({ state: 'placing' });
    const container = this.containers.get(id);
    if (container) {
      await new Promise<void>((resolve) => {
        const end = () => { clearTimeout(timer); this.waits.delete(end); resolve(); };
        const timer = setTimeout(end, PLACE_TIMEOUT_MS);
        this.waits.add(end);
        update({ container, placed: end });
      });
    }
    if (!isCurrent()) return;
    this.sendChain(slot, {
      action: { type: RENDER_WIDGET_ACTION_ID, target: id, payload },
      fallback: { action: this.unmountAction(slot, registry) },
    });
    // The widget resolves render_widget as soon as it holds the payload; a fallback turns the cell back to its placeholder.
    // A fallback may have run inside the call, so the cell checks it is current first.
    if (!isCurrent()) return;
    update({ state: 'shown' });
  }
}
