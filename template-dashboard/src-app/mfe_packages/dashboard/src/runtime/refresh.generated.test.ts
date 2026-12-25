import { ActionHandler, type ChildMfeBridge, type MfeEntryLifecycle } from '@gears-frontx/mfes';
import { BUNDLE_TYPES, IN_BUNDLE_PARTS } from '@gears-frontx/frontx-dashboard-widgets/testing';
import { describe, expect, it, vi } from 'vitest';

import { BUNDLE_SCHEMAS, SHARED_PROPERTY_SCHEMAS } from '../gts';
import { DashboardRoot } from './DashboardRoot';
import { effectiveTraits, typeOfWidget } from './register';

/*
 * Pairs of served answers made by chance, and what a refresh between them
 * keeps. A description of an answer is plain data; `answerOf` makes the served
 * file of one, `firstOf` makes a mostly healthy one, and `changed` applies a
 * few moves to one. The checks over a pair stand in the tests below. A second
 * refresh of one root, a joined file and a change of the metric bundle itself
 * are not made here: `refresh.test.tsx` has the cases for those.
 */

type Json = Record<string, unknown>;

const ENTRY = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.';
const MANIFEST = 'gts.frontx.mfes.mfe.mf_manifest.v1~frontx.';
const DATA_WIDGET = 'gts.frontx.dashboard.widget.widget.v1~frontx.dashboard.widget.data_widget.v1~';
const METRIC = `${DATA_WIDGET}frontx.dashboard.widget.metric_card.v1~`;
const DASHBOARD = 'gts.frontx.dashboard.dashboard.dashboard.v1~3e4f5a6b-7c8d-4e9f-8a0b-';
const metricType = BUNDLE_TYPES.metric_card!.find((schema) => String(schema.$id) === `gts://${METRIC}`)! as Json;
const metricInstances = IN_BUNDLE_PARTS.instances.filter((instance) => String(instance.id).endsWith('.metric_card.v1')) as Json[];
const metricManifest = metricInstances.find((instance) => String(instance.id).startsWith(MANIFEST))!;
const metricEntry = metricInstances.find((instance) => String(instance.id).startsWith(ENTRY))!;
/** The part of the metric bundle: it registers the render and data types every test widget type builds on. */
const METRIC_PART = { types: BUNDLE_TYPES.metric_card, instances: metricInstances };

const typeIdOf = (name: string) => `${DATA_WIDGET}frontx.test.widget.${name}.v1~`;
const entryIdOf = (name: string) => `${ENTRY}test.mfe.${name}.v1`;
const manifestIdOf = (name: string) => `${MANIFEST}test.widgets.${name}.v1`;
const MAIN = `${DASHBOARD}1c2d3e4f5a61`;
const OWN = `${DASHBOARD}1c2d3e4f5a62`;
/** The widget base of the bundle: a served part may not repeat it. */
const WIDGET_BASE = BUNDLE_SCHEMAS[0]! as Json;
/** The id of the theme property type, as an entry's property lists carry it. */
const THEME_ID = String((SHARED_PROPERTY_SCHEMAS[0]! as Json).$id).replace(/^gts:\/\//, '');
const SCHEMA = 'https://json-schema.org/draft/2020-12/schema';

/** A product widget type drawn by its entry; `version` only changes the description, so two versions differ in content. */
const type = (name: string, version = 1): Json => ({
  ...metricType,
  $id: `gts://${typeIdOf(name)}`,
  description: `version ${version}`,
  'x-gts-traits': { ...(metricType['x-gts-traits'] as Json), entry: entryIdOf(name) },
});
/** A copy of the theme property type the root registers at start, with the description changed. */
const themeDoc = (version: 1 | 2): Json => ({ ...(SHARED_PROPERTY_SCHEMAS[0]! as Json), description: version === 1 ? 'changed theme' : 'changed theme two' });
const entry = (name: string): Json => ({ ...metricEntry, id: entryIdOf(name) });
/** A manifest under `name` that lists the entry of the same name. */
const manifest = (name: string): Json => ({
  ...metricManifest,
  id: manifestIdOf(name),
  exposes: Object.fromEntries(Object.entries(metricManifest.exposes as Record<string, Json>).map(([key, record]) => [key, { ...record, entries: [entryIdOf(name)] }])),
});
/** The second content of a manifest: the same lists under another public path. */
const withContent2 = (doc: Json): Json => ({ ...doc, metaData: { ...(doc.metaData as Json), publicPath: '/generated/v2/' } });
const cell = (name: string, value: number, uuid: string) => ({
  size: 'small',
  widget: { id: `${name === 'metric' ? METRIC : typeIdOf(name)}1a2b3c4d-0000-4000-8000-${uuid}`, title: `${name} ${value}`, render: {}, data: { params: {}, transform: `{'value': ${value}}` } },
});
/** A dashboard with one static cell per named type; the cell of a type keeps its widget id over every answer. */
const dashboard = (id: string, names: string[], first = 1): Json => ({
  id,
  title: 'Probe',
  layout: { cells: names.map((name, index) => cell(name, first + index, `${id.slice(-6)}${String(index).padStart(6, '0')}`)) },
});
/** A cell whose widget carries an own `$schema` and the type's `$id`: the store writes it as a definition under the
 * `$id`, so the widget is not registered under its `id` and the dashboard fails its type. */
const holeCell = (hole: { name: string; version: 1 | 2 }, dashId: string, index: number): Json => ({
  size: 'small',
  widget: {
    $schema: SCHEMA,
    $id: `gts://${typeIdOf(hole.name)}`,
    description: `version ${hole.version}`,
    id: `${typeIdOf(hole.name)}1a2b3c4d-0000-4000-8000-${dashId.slice(-6)}${String(index).padStart(6, '0')}`,
    title: 'hole',
    render: {},
    data: { params: {}, transform: "{'value': 7}" },
  },
});

/** An entry that writes the value it receives into its shadow root. */
const valueEntry = (): MfeEntryLifecycle => {
  let output: HTMLElement | undefined;
  return {
    mount(container: Element | ShadowRoot, bridge: ChildMfeBridge) {
      output = document.createElement('output');
      container.appendChild(output);
      bridge.registerActionHandler(
        'gts.frontx.mfes.comm.action.v1~frontx.dashboard.mfe.render_widget.v1~',
        ActionHandler.fromFunction(async (_kind, payload) => void (output!.textContent = String((payload as { data?: { value?: unknown } }).data?.value))),
      );
    },
    unmount: () => output?.remove(),
  } as MfeEntryLifecycle;
};
const ENTRIES = Object.fromEntries([String(metricEntry.id), ...['alpha', 'beta', 'gamma', 'spare'].map(entryIdOf)].map((id) => [id, valueEntry]));

// The descriptions.

type Where = 'types' | 'instances';
type Naming = 'id' | 'gtsId' | 'both';
type TypeName = 'alpha' | 'beta' | 'gamma' | 'theme';
type Item =
  | { kind: 'type'; name: TypeName; version: 1 | 2; where: Where }
  | { kind: 'entry'; name: string; content: 1 | 2; naming: Naming }
  | { kind: 'manifest'; name: string; content: 1 | 2; naming: Naming }
  | { kind: 'dashboard'; which: 'MAIN' | 'OWN'; cells: string[]; hole?: { name: string; version: 1 | 2 } }
  | { kind: 'bad'; what: 'text' | 'entry' }
  | { kind: 'bundle' };
type Description = { base: Item[]; parts: Item[][] };

type Random = () => number;
/** Mulberry32. */
const random = (seed: number): Random => {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const pick = <T,>(next: Random, list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
const chance = (next: Random, p: number) => next() < p;

const NAMES = ['alpha', 'beta', 'gamma'] as const;
/** Another name of the pool, always the same one for a name, so the made answers stay stable. */
const otherThan = (name: string) => (NAMES as readonly string[]).find((other) => other !== name) ?? 'alpha';

/** The document of a type item: the same document in either list, so a move between the lists changes nothing. */
const typeDoc = (item: { name: TypeName; version: 1 | 2 }): Json => (item.name === 'theme' ? themeDoc(item.version) : type(item.name, item.version));
/** The second content of an entry: it names one shared property more. */
const entryBody = (content: 1 | 2): Json => (content === 1 ? { optionalProperties: [] } : { optionalProperties: [THEME_ID] });
const entryDoc = (item: { name: string; content: 1 | 2; naming: Naming }): Json => {
  const body = entryBody(item.content);
  if (item.naming === 'id') return { ...entry(item.name), ...body };
  // Named by `gtsId` the store reads first; in `both` the `id` field carries another entry's name.
  if (item.naming === 'gtsId') return { gtsId: entryIdOf(item.name), requiredProperties: [], actions: [], domainActions: [], ...body };
  return { ...entry(item.name), id: entryIdOf(otherThan(item.name)), gtsId: entryIdOf(item.name), ...body };
};
const manifestDoc = (item: { name: string; content: 1 | 2; naming: Naming }): Json => {
  const mine = manifest(item.name);
  // A manifest is named by `gtsId` only together with an `id` field, which the manifest type requires; the store
  // reads the `gtsId` first and writes it under it.
  const named = item.naming === 'id' ? mine : { ...mine, id: manifestIdOf(otherThan(item.name)), gtsId: manifestIdOf(item.name) };
  return item.content === 1 ? named : withContent2(named);
};
const dashboardDoc = (item: { which: 'MAIN' | 'OWN'; cells: string[]; hole?: { name: string; version: 1 | 2 } }): Json => {
  const id = item.which === 'MAIN' ? MAIN : OWN;
  const dash = dashboard(id, item.cells);
  if (item.hole) (dash.layout as Json).cells = [...(dash.layout as Json).cells as Json[], holeCell(item.hole, id, item.cells.length)];
  return dash;
};

/** Writes one item into the two lists of a base file or a part, as the type store reads them. */
const place = (item: Item, types: Json[], instances: Json[]) => {
  switch (item.kind) {
    case 'type':
      (item.where === 'types' ? types : instances).push(typeDoc(item));
      return;
    case 'entry':
      instances.push(entryDoc(item));
      return;
    case 'manifest':
      instances.push(manifestDoc(item));
      return;
    case 'dashboard':
      instances.push(dashboardDoc(item));
      return;
    case 'bad':
      if (item.what === 'text') instances.push('not an object' as unknown as Json);
      else instances.push({ id: entryIdOf('broken'), actions: 7 });
      return;
    case 'bundle':
      types.push(WIDGET_BASE);
      return;
  }
};

/** The served answer of a description: the base file, then the metric bundle's part, then one part per description part. */
const answerOf = (description: Description): unknown[] => {
  const baseTypes: Json[] = [];
  const baseInstances: Json[] = [];
  for (const item of description.base) place(item, baseTypes, baseInstances);
  const parts = description.parts.map((items) => {
    const types: Json[] = [];
    const instances: Json[] = [];
    for (const item of items) place(item, types, instances);
    return { types, instances };
  });
  return [{ types: baseTypes, instances: baseInstances }, METRIC_PART, ...parts];
};

const oddItem = (next: Random): Item => {
  switch (pick(next, ['bad text', 'bad entry', 'bundle', 'theme'] as const)) {
    case 'bad text':
      return { kind: 'bad', what: 'text' };
    case 'bad entry':
      return { kind: 'bad', what: 'entry' };
    case 'bundle':
      return { kind: 'bundle' };
    case 'theme':
      return { kind: 'type', name: 'theme', version: pick(next, [1, 2] as const), where: 'types' };
  }
};

/**
 * How an entry or a manifest is named: most of them by `id`, the others by the field the store reads before it. The
 * registry rejects a manifest named by `gtsId`, and an entry that carries both, after the types of the part registered.
 */
const namingOf = (next: Random): Naming => (chance(next, 0.85) ? 'id' : pick(next, ['gtsId', 'both'] as const));
const holeOf = (next: Random) => ({ name: pick(next, NAMES) as string, version: pick(next, [1, 2] as const) });

/** A mostly healthy description: MAIN in the base, one or two healthy parts, OWN in the base or in a part. */
const firstOf = (next: Random): Description => {
  const base: Item[] = [];
  const parts: Item[][] = [];
  const first = pick(next, NAMES);
  const second = pick(next, NAMES);
  base.push({ kind: 'dashboard', which: 'MAIN', cells: chance(next, 0.9) ? ['metric', first] : ['metric'] });
  // The part of the first name holds its type as it is served, with its entry and manifest beside it.
  parts.push([
    { kind: 'type', name: first, version: 1, where: chance(next, 0.3) ? 'instances' : 'types' },
    { kind: 'entry', name: first, content: 1, naming: namingOf(next) },
    { kind: 'manifest', name: first, content: 1, naming: namingOf(next) },
  ]);
  if (chance(next, 0.7)) {
    parts.push([
      { kind: 'type', name: second, version: 1, where: chance(next, 0.3) ? 'instances' : 'types' },
      { kind: 'entry', name: second, content: 1, naming: namingOf(next) },
      { kind: 'manifest', name: second, content: 1, naming: namingOf(next) },
    ]);
  }
  const own: Item = { kind: 'dashboard', which: 'OWN', cells: chance(next, 0.6) ? ['metric', second] : ['metric'] };
  if (chance(next, 0.5)) base.push(own);
  else pick(next, parts).push(own);
  // At most one odd item, into a part: the base file stays healthy, so MAIN keeps at least its metric cell.
  if (chance(next, 0.15)) pick(next, parts).push(oddItem(next));
  // One dashboard in ten carries a widget that is written as a definition; it fails its type, the other one shows.
  if (chance(next, 0.1)) (pick(next, [base[0]!, own]) as { hole?: ReturnType<typeof holeOf> }).hole = holeOf(next);
  return { base, parts };
};

const listsOf = (description: Description): Item[][] => [description.base, ...description.parts];
const cloneDescription = (description: Description): Description => JSON.parse(JSON.stringify(description)) as Description;

/** Applies one move of the answer: a version, the place of an item, the order, a name, or an addition. */
const applyOne = (next: Random, description: Description): void => {
  const lists = listsOf(description);
  const move = pick(
    next,
    ['version', 'version', 'version', 'content', 'naming', 'hole', 'drop', 'repeat', 'fork', 'move', 'swap parts', 'swap items', 'list', 'odd', 'part', 'merge', 'new type'] as const,
  );
  const filled = lists.filter((list) => list.length > 0);
  const one = <T,>(list: T[]): T => list[Math.floor(next() * list.length)]!;
  switch (move) {
    case 'version': {
      const holders: Item[] = [];
      for (const list of lists)
        for (const item of list) {
          if (item.kind === 'type') holders.push(item);
          if (item.kind === 'dashboard' && item.hole) holders.push(item);
        }
      if (holders.length === 0) return;
      const item = one(holders);
      if (item.kind === 'type') item.version = item.version === 1 ? 2 : 1;
      else if (item.kind === 'dashboard' && item.hole) item.hole.version = item.hole.version === 1 ? 2 : 1;
      return;
    }
    case 'content':
    case 'naming': {
      const records = lists.flat().filter((item) => item.kind === 'entry' || item.kind === 'manifest');
      if (records.length === 0) return;
      const item = one(records);
      if (move === 'content') item.content = item.content === 1 ? 2 : 1;
      else item.naming = pick(next, (['id', 'gtsId', 'both'] as const).filter((naming) => naming !== item.naming));
      return;
    }
    case 'hole': {
      const boards = lists.flat().filter((item) => item.kind === 'dashboard');
      if (boards.length === 0) return;
      const item = one(boards);
      if (item.hole) delete item.hole;
      else item.hole = holeOf(next);
      return;
    }
    case 'drop': {
      if (filled.length === 0) return;
      const list = one(filled);
      list.splice(Math.floor(next() * list.length), 1);
      return;
    }
    case 'repeat': {
      if (filled.length === 0) return;
      const item = one(one(filled));
      const others = description.parts.filter((list) => !list.includes(item));
      if (others.length === 0) return;
      one(others).push(JSON.parse(JSON.stringify(item)) as Item);
      return;
    }
    case 'fork': {
      // A part comes twice, once with its types changed; the entries of the two may differ in name and content.
      const from = pick(next, description.parts);
      const copy = JSON.parse(JSON.stringify(from)) as Item[];
      for (const item of copy) if (item.kind === 'type') item.version = item.version === 1 ? 2 : 1;
      for (const item of copy) if (item.kind === 'entry') item.naming = namingOf(next);
      for (const item of from) if (item.kind === 'entry') item.content = pick(next, [1, 2] as const);
      description.parts.splice(chance(next, 0.5) ? 0 : description.parts.length, 0, copy.filter(() => chance(next, 0.8)));
      return;
    }
    case 'move': {
      if (filled.length === 0) return;
      const from = one(filled);
      const at = Math.floor(next() * from.length);
      const [item] = from.splice(at, 1);
      const others = lists.filter((list) => list !== from);
      one(others).push(item!);
      return;
    }
    case 'swap parts': {
      if (description.parts.length < 2) return;
      const a = Math.floor(next() * description.parts.length);
      let b = Math.floor(next() * description.parts.length);
      if (b === a) b = (a + 1) % description.parts.length;
      [description.parts[a], description.parts[b]] = [description.parts[b]!, description.parts[a]!];
      return;
    }
    case 'swap items': {
      if (filled.length === 0) return;
      const list = one(filled);
      if (list.length < 2) return;
      const a = Math.floor(next() * list.length);
      const b = (a + 1 + Math.floor(next() * (list.length - 1))) % list.length;
      [list[a], list[b]] = [list[b]!, list[a]!];
      return;
    }
    case 'list': {
      const typed = lists.flat().filter((item) => item.kind === 'type');
      if (typed.length === 0) return;
      const item = one(typed);
      if (item.kind !== 'type') return;
      item.where = item.where === 'types' ? 'instances' : 'types';
      return;
    }
    case 'odd': {
      one(lists).push(oddItem(next));
      return;
    }
    case 'part': {
      description.parts.push(chance(next, 0.5) ? [] : [JSON.parse(JSON.stringify(one(one(filled)))) as Item]);
      return;
    }
    case 'merge': {
      // Two parts come as one, half of the time with every type of it changed.
      if (description.parts.length < 2) return;
      const [from] = description.parts.splice(Math.floor(next() * description.parts.length), 1);
      const into = one(description.parts);
      into.push(...from!);
      if (chance(next, 0.5)) for (const item of into) if (item.kind === 'type') item.version = item.version === 1 ? 2 : 1;
      return;
    }
    case 'new type': {
      // A type the first answer may not hold, half of the time with two contents in two places.
      const name = NAMES.find((other) => !lists.flat().some((item) => item.kind === 'type' && item.name === other)) ?? pick(next, NAMES);
      const version = pick(next, [1, 2] as const);
      one(lists).push({ kind: 'type', name, version, where: 'types' });
      if (chance(next, 0.5)) one(lists).push({ kind: 'type', name, version: version === 1 ? 2 : 1, where: 'types' });
      return;
    }
  }
};

/** The second answer of a pair: one to three moves over the first, or an independent description. */
const changed = (next: Random, description: Description): Description => {
  if (chance(next, 0.1)) return firstOf(next);
  const moved = cloneDescription(description);
  const count = 1 + Math.floor(next() * 3);
  for (let n = 0; n < count; n += 1) applyOne(next, moved);
  return moved;
};

/**
 * The seed of each pair. Without the environment a short fixed list, whose pairs find each of three faults the refresh
 * once had (a dry run that knew only the types of served files, an instance known by its `id` alone, a type among the
 * instances taken for an instance) and a refusal that lost one of its conditions. A change of the generator changes
 * every pair, and the list has to be chosen again. `REFRESH_PAIRS=3000 REFRESH_SEED=1` runs that many pairs from that seed on, about
 * four a second. A failure names the seeds of its pairs.
 */
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.REFRESH_PAIRS
  ? Array.from({ length: Number(env.REFRESH_PAIRS) }, (_, n) => Number(env.REFRESH_SEED ?? 1) + n)
  : [3, 22, 30, 39, 42, 51, 52, 65, 121, 142, 151, 166];

/** A root over answers made fresh for it: the host consumes the array, so every root needs its own. */
const rootOver = (makers: (() => unknown[])[]): DashboardRoot => {
  const queue = [...makers];
  return new DashboardRoot({
    host: { loadFile: async () => queue.shift()!() as never, request: () => new Promise(() => undefined) },
    entries: ENTRIES,
    origin: 'http://localhost',
  });
};

// The wrapper over the registration, for the checks that look behind the rule.

type RegisterCall = { args: unknown[]; outcome: unknown };
/** Every `registerServedFile` call since it was last cleared, in order. */
const registerCalls: RegisterCall[] = [];
/** On, the wrapper drops the fifth argument, and the rule of the dry run is off. */
let ruleOff = false;
vi.mock('./register', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./register')>();
  return {
    ...actual,
    registerServedFile: (...args: unknown[]) => {
      const given = ruleOff && args.length >= 5 ? args.slice(0, 4) : args;
      const outcome = (actual.registerServedFile as (...given: unknown[]) => unknown)(...given);
      registerCalls.push({ args, outcome });
      return outcome;
    },
  };
});

// What a root shows.

/** JSON text with object keys sorted, so two contents compare by what they carry. */
const canonicalOf = (value: unknown): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item,
  );

/** What a cell stands on in the store: its type, the manifest that serves its entry, and the entry; or `failed`. */
type Content = { type: string; manifest: string; entry: string } | 'failed';
type Cell = { widget: string; content: Content };
type DashState = { ok: boolean; cells: Cell[] };
type RootState = { MAIN: DashState; OWN: DashState };

const fine = (state: RootState, id: 'MAIN' | 'OWN', widget: string): boolean => {
  const dash = state[id];
  return dash.ok && dash.cells.some((cell) => cell.widget === widget && cell.content !== 'failed');
};
const contentOf = (state: RootState, id: 'MAIN' | 'OWN', widget: string): Content | undefined =>
  state[id].cells.find((cell) => cell.widget === widget)?.content;
const cellMap = (state: RootState, id: 'MAIN' | 'OWN'): Map<string, Cell> => new Map(state[id].cells.map((cell) => [cell.widget, cell]));

/** The manifest instances of the store, by the entry id each lists. */
const manifestsByEntry = (root: DashboardRoot): Map<string, string> => {
  const byEntry = new Map<string, string>();
  for (const id of root.types.query('gts.*')) {
    const content = root.types.getSchema(id) as { exposes?: Record<string, { entries?: string[] }> } | undefined;
    if (!content || typeof content !== 'object' || !content.exposes) continue;
    for (const record of Object.values(content.exposes)) for (const listed of record?.entries ?? []) if (!byEntry.has(listed)) byEntry.set(listed, canonicalOf(content));
  }
  return byEntry;
};

/**
 * For MAIN and OWN, the load outcome, and each cell as its widget id with its content in the store, or `failed`. A
 * load writes the widgets of a dashboard into the store, so every root of a pair loads both.
 */
const stateOf = async (root: DashboardRoot): Promise<RootState> => {
  const one = async (id: string): Promise<DashState> => {
    const load = await root.load(id);
    if (!load.ok) return { ok: false, cells: [] };
    // The manifests are read per load: the load itself changes the store (the instance a cell registered can carry
    // `exposes` of its own, and what the store holds can differ between the two loads of one state).
    const manifests = manifestsByEntry(root);
    const cells: Cell[] = load.dashboard.layout.cells.map((cell, index) => {
      const widget = String((cell as { widget?: { id?: unknown } }).widget?.id ?? '');
      if (load.failed.has(`${index}:cell`) || load.failed.has(`${index}:larger_view`)) return { widget, content: 'failed' };
      const typeId = typeOfWidget(widget);
      let content: Content = 'failed';
      try {
        const traits = effectiveTraits(root.types, typeId);
        const entryId = typeof traits.entry === 'string' ? traits.entry : undefined;
        // A cell whose entry no manifest lists has no bundle to load, so it does not count as fine.
        const manifest = entryId === undefined ? undefined : manifests.get(entryId);
        if (entryId !== undefined && manifest !== undefined) content = { type: canonicalOf(root.types.getSchema(typeId)), manifest, entry: canonicalOf(root.types.getSchema(entryId) ?? null) };
      } catch {
        content = 'failed';
      }
      return { widget, content };
    });
    return { ok: true, cells };
  };
  return { MAIN: await one(MAIN), OWN: await one(OWN) };
};

/** What a root serves now: each dashboard, manifest and entry by its id, as text. */
const servingOf = (root: DashboardRoot): Map<string, string> => {
  const { dashboards, instances } = (root as unknown as { serving: { dashboards: Map<string, unknown>; instances: Map<string, string> } }).serving;
  return new Map([...[...dashboards].map(([id, content]) => [id, canonicalOf(content)] as const), ...[...instances].map(([id, text]) => [id, canonicalOf(JSON.parse(text))] as const)]);
};

/** The ids of the dashboards, manifests and entries named by the parts that define `typeId` otherwise than `held`. */
const namedBesideClash = (answer: unknown[], typeId: string, held: string): string[] =>
  (answer as { types: Json[]; instances: Json[] }[]).slice(1).flatMap(({ types, instances }) => {
    const objects = [...types, ...instances].filter((item) => typeof item === 'object');
    const clashes = objects.some((item) => item.$schema !== undefined && item.$id === `gts://${typeId}` && canonicalOf(item) !== held);
    return clashes ? objects.filter((item) => item.$schema === undefined).map(idIn) : [];
  });

/** The id an item stands under: the type id of a definition, else the id the store reads first. */
const idIn = (item: Json): string => (item.$schema === undefined ? String(item.gtsId ?? item.id) : String(item.$id).replace('gts://', ''));

/** The entries a manifest lists; none for any other item. */
const entriesOf = (item: Json): string[] => Object.values((item.exposes ?? {}) as Record<string, { entries?: string[] }>).flatMap((record) => record.entries ?? []);

/** The definitions of an answer, from both lists of every part, as their type id with the content. */
const definitionsOf = (answer: unknown[]): (readonly [id: string, text: string])[] =>
  (answer as { types: Json[]; instances: Json[] }[])
    .flatMap(({ types, instances }) => [...types, ...instances])
    .filter((item) => item.$schema !== undefined)
    .map((item) => [idIn(item), canonicalOf(item)] as const);

/** The types a root holds as `answer` brought them, without the ones it holds before any answer. */
const servedTypes = (root: DashboardRoot, answer: unknown[], own: ReadonlySet<string>): Map<string, string> =>
  new Map(definitionsOf(answer).filter(([id, text]) => !own.has(id) && canonicalOf(root.types.getSchema(id)) === text));

/**
 * Whether one part brings all of `texts` to `root`, in either list. A malformed part brings nothing, nor one that
 * carries two contents under one id, repeats a bundle base or has a type, dashboard, manifest or entry that the root
 * holds otherwise. One whose records the registry rejects still brings its types, which registered before. Whether a
 * record another part brings otherwise leaves a part out depends on which of the two comes first, so `typesOnly`
 * counts such a part too.
 */
const answerBrings = (answer: unknown[], texts: string[], root: DashboardRoot, typesOnly = false): boolean => {
  const served = servingOf(root);
  const agrees = (item: Json) => {
    if (typeof item !== 'object') return false;
    if (typesOnly && item.$schema === undefined) return true;
    const text = canonicalOf(item);
    return (item.$schema === undefined ? (served.get(idIn(item)) ?? text) : canonicalOf(root.types.getSchema(idIn(item)))) === text;
  };
  return (answer as { types: Json[]; instances: Json[] }[]).some(({ types, instances }) => {
    const items = [...types, ...instances];
    const own = new Set(items.map(canonicalOf));
    const ids = new Set(items.map(idIn));
    return texts.every((text) => own.has(text)) && ids.size === own.size && !types.includes(WIDGET_BASE) && items.every(agrees);
  });
};

/**
 * Whether the answer contradicts itself in a part that carries one of `view`, the ids a cell stands on, or a manifest
 * of its entry. The base file registers first on every root, so it is no such part. One id comes with two contents, and
 * which of them registers depends on what the root holds already, so a refreshed root may leave out another part than
 * a new one:
 * - a manifest, an entry or a dashboard, one of its contents in a part that only a new root leaves out: the part lists
 *   an entry nobody brought yet, or it brings a type as `root` held it after another part brought the type otherwise. A
 *   refreshed root holds that entry or type, takes the part, and leaves out the later one;
 * - a type that only this answer brings: a new root takes the first content, and `root` holds another one, since it
 *   left out the first part for a type it held before. A clash over such a type refuses nothing.
 */
const contradictsItself = (answer: unknown[], view: string[], heldTypes: ReadonlyMap<string, string>, root: DashboardRoot): boolean => {
  const parts = (answer as { types: Json[]; instances: Json[] }[]).map(({ types, instances }) => [...types, ...instances].filter((item) => typeof item === 'object'));
  const contents = (id: string) => parts.flat().filter((item) => idIn(item) === id).map(canonicalOf);
  const lateType = (id: string) => !heldTypes.has(id) && contents(id).indexOf(canonicalOf(root.types.getSchema(id))) > 0;
  const leftOutAnew = (id: string) =>
    parts.some((items, index) => {
      const soFar = parts.slice(0, index + 1).flat();
      const firstBrought = (other: string) => soFar.find((item) => idIn(item) === other);
      const asHeld = (item: Json) => item.$schema !== undefined && heldTypes.get(idIn(item)) === canonicalOf(item);
      const carrier = items.find((item) => idIn(item) === id);
      return carrier !== undefined && (entriesOf(carrier).some((listed) => !firstBrought(listed)) || items.some((item) => asHeld(item) && canonicalOf(firstBrought(idIn(item))) !== canonicalOf(item)));
    });
  return parts
    .slice(1)
    .filter((items) => items.some((item) => [idIn(item), ...entriesOf(item)].some((id) => view.includes(id))))
    .some((items) => items.some((item) => new Set(contents(idIn(item))).size > 1 && (item.$schema === undefined ? leftOutAnew(idIn(item)) : lateType(idIn(item)))));
};

/** The name an odd item is counted under, or nothing for a healthy one. */
const oddNameOf = (item: Item): string | undefined => {
  if (item.kind === 'bad') return `bad ${item.what}`;
  if (item.kind === 'bundle') return 'bundle';
  if (item.kind === 'dashboard' && item.hole) return 'hole';
  return item.kind === 'type' && item.name === 'theme' ? 'theme' : undefined;
};

describe('the generated refresh pairs', () => {
  it('the pairs hold', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failures: { pair: number; check: number; text: string; first: Description; second: Description }[] = [];
    let accepted = 0;
    let healthy = 0;
    let refusedCount = 0;
    const oddHeld = new Map<string, number>();
    const bare = rootOver([]);
    const ownTypes = new Set(bare.types.query('gts.*').filter((id) => id.endsWith('~')));
    await bare.dispose();
    /** Runs one check of a pair and keeps its failure instead of stopping the run. */
    const check = async (pair: number, n: number, first: Description, second: Description, body: () => void | Promise<void>) => {
      try {
        await body();
      } catch (error) {
        failures.push({ pair, check: n, text: String((error as Error).message).split('\n')[0]!.slice(0, 2500), first, second });
      }
    };
    for (const pair of SEEDS) {
      const next = random(pair);
      const first = firstOf(next);
      const second = changed(next, first);
      const firstAnswer = (): unknown[] => answerOf(first);
      const secondAnswer = (): unknown[] => answerOf(second);
      const root = rootOver([firstAnswer, secondAnswer]);
      const before = await stateOf(root);
      if ([...before.MAIN.cells, ...before.OWN.cells].some((cell) => cell.content !== 'failed' && !cell.widget.startsWith(METRIC))) healthy += 1;
      const servingBefore = servingOf(root);
      const servedBefore = servedTypes(root, firstAnswer(), ownTypes);
      const typesBefore = new Map(root.types.query('gts.*').filter((id) => id.endsWith('~')).map((id) => [id, canonicalOf(root.types.getSchema(id))]));
      const versionBefore = root.version;
      registerCalls.length = 0;
      const outcome = await root.refresh();
      const dry = registerCalls.filter((call) => call.args.length >= 5).at(-1);
      const afterDry = dry ? registerCalls[registerCalls.indexOf(dry) + 1] : undefined;
      registerCalls.length = 0;
      const after = await stateOf(root);
      const fresh = rootOver([secondAnswer]);
      const alone = await stateOf(fresh);
      const refused = !outcome.ok;
      if (refused) refusedCount += 1;
      else accepted += 1;
      for (const item of [...listsOf(first), ...listsOf(second)].flat()) {
        const key = oddNameOf(item);
        if (key) oddHeld.set(key, (oddHeld.get(key) ?? 0) + 1);
      }
      /** The ids a cell stands on, each brought by a part: its dashboard, its type and its entry. */
      const viewOf = (id: 'MAIN' | 'OWN', widget: string) => [id === 'MAIN' ? MAIN : OWN, typeOfWidget(widget), String(effectiveTraits(fresh.types, typeOfWidget(widget)).entry)];
      await check(pair, 1, first, second, () => {
        if (refused) return;
        for (const id of ['MAIN', 'OWN'] as const)
          for (const widget of cellMap(before, id).keys()) {
            if (!fine(before, id, widget) || !fine(alone, id, widget)) continue;
            if (!fine(after, id, widget) && !contradictsItself(secondAnswer(), viewOf(id, widget), typesBefore, root)) throw new Error(`${id} ${widget} fine before and alone is not fine after`);
          }
      });
      await check(pair, 2, first, second, () => {
        if (refused) return;
        for (const id of ['MAIN', 'OWN'] as const)
          for (const widget of cellMap(before, id).keys()) {
            if (!fine(before, id, widget) || !fine(alone, id, widget)) continue;
            const mine = contentOf(after, id, widget);
            const theirs = contentOf(alone, id, widget);
            if (!mine || !theirs || mine === 'failed' || theirs === 'failed') continue;
            // The answer brings two definitions of the type, and one of them is the held one: a type changes only in a
            // new root, so this root keeps the part with its own definition, and a new one takes the first part.
            const keeps = (...records: string[]) => mine.type !== theirs.type && answerBrings(secondAnswer(), [mine.type, ...records], root, records.length === 0);
            const contradicted = () => contradictsItself(secondAnswer(), viewOf(id, widget), typesBefore, root);
            if (mine.type !== theirs.type && !keeps()) throw new Error('another type than a new root reads');
            if (mine.manifest !== theirs.manifest && !keeps(mine.manifest) && !contradicted()) throw new Error('another manifest than a new root reads');
            if (mine.entry !== theirs.entry && !keeps(mine.entry) && !contradicted()) throw new Error('another entry than a new root reads');
          }
      });
      await check(pair, 3, first, second, () => {
        if (!refused) return;
        expect({ MAIN: after.MAIN, OWN: after.OWN }).toEqual({ MAIN: before.MAIN, OWN: before.OWN });
        expect(root.version).toBe(versionBefore);
      });
      await check(pair, 4, first, second, async () => {
        if (!refused || !/already defined otherwise|equals a bundle base/.test(outcome.ok ? '' : outcome.problem)) return;
        const probe = rootOver([firstAnswer, secondAnswer]);
        try {
          await stateOf(probe);
          ruleOff = true;
          let taken: boolean;
          try {
            taken = (await probe.refresh()).ok;
          } finally {
            ruleOff = false;
          }
          // The base file itself is refused, rule or no rule: nothing of the answer could be shown.
          if (!taken) return;
          const typeId = /its type (\S+) /.exec(outcome.ok ? '' : outcome.problem)![1]!;
          if (!typesBefore.has(typeId)) throw new Error('a refusal over a type that only this answer brings');
          // The type came with a served file, and no part brings it as it is held.
          const heldType = servedBefore.get(typeId);
          const served = servingOf(probe);
          if (heldType !== undefined && !answerBrings(secondAnswer(), [heldType], probe)) return;
          // A dashboard, manifest or entry named by a part that is left out, and served before, is gone or another.
          const named = namedBesideClash(secondAnswer(), typeId, typeId === String(WIDGET_BASE.$id).replace('gts://', '') ? '' : canonicalOf(root.types.getSchema(typeId)));
          if (!named.some((id) => servingBefore.has(id) && served.get(id) !== servingBefore.get(id))) throw new Error('a needless refusal');
        } finally {
          await probe.dispose();
        }
      });
      await check(pair, 5, first, second, () => {
        if (refused) return;
        const shown = (call: RegisterCall | undefined) => {
          expect(call).toBeDefined();
          const file = call!.outcome as { dashboards: Map<string, unknown>; instances: Map<string, unknown>; rejected: { instances: Map<string, unknown>; types: Map<string, unknown> } };
          return canonicalOf({ dashboards: [...file.dashboards], instances: [...file.instances], rejected: { instances: [...file.rejected.instances], types: [...file.rejected.types] } });
        };
        expect(shown(dry)).toBe(shown(afterDry));
      });
      // The other side of check 4: a refusal that had to come and did not.
      await check(pair, 7, first, second, () => {
        if (refused) return;
        const now = servingOf(root);
        for (const served of (secondAnswer() as { types: Json[]; instances: Json[] }[]).slice(1)) {
          const clashes = definitionsOf([served]).filter(([id, text]) => text === canonicalOf(WIDGET_BASE) || (typesBefore.has(id) && typesBefore.get(id) !== text)).map(([id]) => id);
          if (clashes.length === 0) continue;
          for (const id of clashes) if (servedBefore.has(id) && !answerBrings(secondAnswer(), [servedBefore.get(id)!], root, true)) throw new Error('a missing refusal: no part brings the held type');
          for (const item of [...served.types, ...served.instances]) {
            const id = idIn(item);
            if (item.$schema === undefined && servingBefore.has(id) && now.get(id) !== servingBefore.get(id)) throw new Error('a missing refusal: a view is taken away');
          }
        }
      });
      // A refusal over the base file has its reason: a new root refuses the file too, or it changes a type that came
      // with a file or that a widget with an own `$schema` left in the store.
      await check(pair, 8, first, second, () => {
        if (!refused || outcome.problem.startsWith('the widget part')) return;
        const changedType = /^the served file: its type (\S+) is already defined otherwise, and/.exec(outcome.problem)?.[1];
        const reason = changedType
          ? !ownTypes.has(changedType) && typesBefore.has(changedType) && definitionsOf(secondAnswer().slice(0, 1)).some(([id, text]) => id === changedType && text !== typesBefore.get(changedType))
          : servingOf(fresh).size === 0;
        if (!reason) throw new Error(`a refusal without a reason: ${outcome.problem.slice(0, 80)}`);
      });
      if (pair % 4 === 0) {
        const moved = cloneDescription(second);
        for (const item of listsOf(moved).flat()) if (item.kind === 'type') item.where = item.where === 'types' ? 'instances' : 'types';
        const movedRoot = rootOver([firstAnswer, () => answerOf(moved)]);
        await stateOf(movedRoot);
        const movedOutcome = await movedRoot.refresh();
        await check(pair, 6, first, second, () => {
          expect(movedOutcome.ok).toBe(outcome.ok);
        });
        await movedRoot.dispose();
      }
      await fresh.dispose();
      await root.dispose();
    }
    if (env.REFRESH_PAIRS) console.log(`pairs ${SEEDS.length}: first answers that show a product widget ${healthy}; accepted ${accepted} refused ${refusedCount}; odd items held: ${[...oddHeld].sort().map(([kind, count]) => `${kind} ${count}`).join(', ')}`);
    // The classes of the run: one line per group, with the first pair of it.
    const groups = new Map<string, { seeds: number[]; sample?: (typeof failures)[number] }>();
    for (const failure of failures) {
      const key = `${failure.check}|${failure.text}`;
      const group = groups.get(key) ?? { seeds: [] };
      group.seeds.push(failure.pair);
      group.sample ??= failure;
      groups.set(key, group);
    }
    for (const [key, group] of groups)
      console.log(`check ${key}: ${group.seeds.length} pairs, seeds ${group.seeds.slice(0, 40).join(' ')}\n${JSON.stringify(group.sample!.first)}\n${JSON.stringify(group.sample!.second)}`);
    // Most first answers show a product widget, and both outcomes occur, or the pairs would prove nothing. A run of a few
    // chosen seeds may hold one outcome only.
    expect(healthy).toBeGreaterThan(SEEDS.length / 2);
    if (!env.REFRESH_PAIRS) expect([accepted > 0, refusedCount > 0]).toEqual([true, true]);
    expect(failures).toEqual([]);
  }, 600_000);
});
