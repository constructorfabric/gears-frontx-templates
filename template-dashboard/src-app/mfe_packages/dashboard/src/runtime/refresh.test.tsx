import { act, cleanup, render, waitFor } from '@testing-library/react';
import { ActionHandler, type ChildMfeBridge, type MfeEntryLifecycle } from '@gears-frontx/mfes';
import { BUNDLE_TYPES, IN_BUNDLE_PARTS } from '@gears-frontx/frontx-dashboard-widgets/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEMO_SERVED_FILE as DEMO_WITHOUT_BUNDLES } from '../mock/mockHost';
import { BUNDLE_SCHEMAS, SHARED_PROPERTY_SCHEMAS } from '../gts';
import { Dashboard } from './Dashboard';
import { DashboardRoot, type LoadOutcome, type RefreshOutcome } from './DashboardRoot';

/*
 * Which refreshes the root refuses and which it takes, through the public API
 * alone: the root is built, the first answer is loaded, and every later answer
 * is read by `refresh`. A refused refresh keeps the definitions it read before
 * and leaves the screen as it is; the rows say which kinds of refresh must
 * behave each way. Four rows are also drawn, to show the screen of a refused
 * refresh. The letters a1 to m18 only name the rows.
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
/** The widget base of the bundle: a served part may not repeat it, word for word or changed. */
const WIDGET_BASE = BUNDLE_SCHEMAS[0]! as Json;
/** The refusal of a row that rests on a bundle base alone: the part's own reason, with no held definition refused. */
const BUNDLE_PROBLEM = new RegExp(`its type ${String(WIDGET_BASE.$id).replace(/^gts:\/\//, '')} equals a bundle base$`);
/** A copy of the theme property type the root registers at start, with the description changed. */
const changedTheme = (): Json => ({ ...(SHARED_PROPERTY_SCHEMAS[0]! as Json), description: 'changed theme' });
/** The id of the theme property type, as an entry's property lists carry it. */
const THEME_ID = String((SHARED_PROPERTY_SCHEMAS[0]! as Json).$id).replace(/^gts:\/\//, '');
/** A type schema document that an instance list carries: the store registers it as a type, under its `$id`. */
const schemaType = (name: string, version: number): Json => ({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: `gts://${typeIdOf(name)}`,
  title: 'Brought by an instance',
  description: `version ${version}`,
  type: 'object',
});

/** A product widget type drawn by its entry; `version` only changes the description, so two versions differ in content. */
const type = (name: string, version = 1, entry = name): Json => ({
  ...metricType,
  $id: `gts://${typeIdOf(name)}`,
  description: `version ${version}`,
  'x-gts-traits': { ...(metricType['x-gts-traits'] as Json), entry: entryIdOf(entry) },
});
const entry = (name: string): Json => ({ ...metricEntry, id: entryIdOf(name) });
/** A manifest under `name` that lists the entry of `serves`. */
const manifest = (name: string, serves = name): Json => ({
  ...metricManifest,
  id: manifestIdOf(name),
  exposes: Object.fromEntries(Object.entries(metricManifest.exposes as Record<string, Json>).map(([key, record]) => [key, { ...record, entries: [entryIdOf(serves)] }])),
});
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
type Part = { types: Json[]; instances: Json[] };
const part = (types: Json[], ...instances: Json[]): Part => ({ types, instances });
/** The served answer: the catalog base with the dashboards, the metric bundle's part, then `parts`. */
const file = (names: string[], parts: unknown[], { base = part([]) }: { base?: Part } = {}): unknown[] => [
  { types: [...DEMO_WITHOUT_BUNDLES.types, ...base.types], instances: [...base.instances, dashboard(MAIN, ['metric', ...names])] },
  METRIC_PART,
  ...parts,
];
/** A dashboard instance that claims MAIN with other content, so its part fails the content check and brings nothing. */
const claimsMain = (): Json => ({ ...dashboard(MAIN, ['metric'], 90), title: 'claimed' });
/** A record the registry refuses after the types of its part registered. */
const brokenEntry = (): Json => ({ id: entryIdOf('broken'), actions: 7 });

const A = (version = 1) => type('alpha', version);
const B = (version = 1) => type('beta', version);
/** A part under one manifest id that brings `types` and serves the entry of the same name. */
const named = (name: string, ...types: Json[]) => part(types, manifest(name), entry(name));
/** The second dashboard, with one metric cell that no case changes. */
const own = () => dashboard(OWN, ['metric'], 5);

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
const ENTRIES = Object.fromEntries([String(metricEntry.id), ...['alpha', 'beta', 'other'].map(entryIdOf)].map((id) => [id, valueEntry]));

interface Case {
  name: string;
  files: () => unknown[];
  /** Drawn as `<Dashboard>`: the four cases that show the screen of a refused refresh. */
  draw?: { own?: boolean };
  verdict: 'refused' | 'ok';
}

const CASES: Case[] = [
  // a) two parts with the same manifest ids
  { name: 'a1 same ids: the earlier part is left out by the content check and brings the held type; the later one changes it', verdict: 'refused', draw: {},
    files: () => { const bad = part([A()], manifest('alpha'), claimsMain()); return [file(['alpha'], [bad, named('alpha', A())]), file(['alpha'], [bad, named('alpha', A(2))])]; } },
  { name: 'a2 same ids: the earlier part is refused by the registry after its types registered, the later one changes the type', verdict: 'refused',
    files: () => { const bad = part([A()], manifest('alpha'), brokenEntry()); return [file(['alpha'], [bad, named('alpha', A())]), file(['alpha'], [bad, named('alpha', A(2))])]; } },
  { name: 'a3 same ids: the earlier part brings no type, the later one changes the type', verdict: 'refused',
    files: () => { const bad = part([], manifest('alpha'), claimsMain()); return [file(['alpha'], [bad, named('alpha', A())]), file(['alpha'], [bad, named('alpha', A(2))])]; } },
  { name: 'a4 same ids: the earlier part is valid again and brings the held type; the later one changes the type', verdict: 'ok',
    files: () => [file(['alpha'], [part([A()], manifest('alpha'), entry('alpha'), claimsMain()), named('alpha', A())]), file(['alpha'], [named('alpha', A()), named('alpha', A(2))])] },
  { name: 'a5 same ids: the later part also serves a dashboard and changes the type', verdict: 'refused',
    files: () => [file(['alpha'], [part([A()], manifest('alpha'), entry('alpha'), claimsMain()), part([A()], manifest('alpha'), entry('alpha'), own())]), file(['alpha'], [named('alpha', A()), part([A(2)], manifest('alpha'), entry('alpha'), own())])] },
  { name: 'a6 same ids: both parts change the type', verdict: 'refused',
    files: () => { const bad = (v: number) => part([A(v)], manifest('alpha'), claimsMain()); return [file(['alpha'], [bad(1), named('alpha', A())]), file(['alpha'], [bad(2), named('alpha', A(2))])]; } },
  { name: 'a7 same ids: only the left-out earlier part changes the type, the part on the screen keeps it', verdict: 'ok',
    files: () => { const bad = (v: number) => part([A(v)], manifest('alpha'), claimsMain()); return [file(['alpha'], [bad(1), named('alpha', A())]), file(['alpha'], [bad(2), named('alpha', A())])]; } },
  // b) a part with no manifest id
  { name: 'b1 no id: the part serves a dashboard, the part before it is removed, it changes the type', verdict: 'refused', draw: { own: true },
    files: () => [file([], [part([B()]), part([A()], own())]), file([], [part([A(2)], own())])] },
  { name: 'b2 no id: the part brings the entry, the part before it is removed, it changes the type', verdict: 'refused',
    files: () => [file(['alpha'], [part([B()]), part([A()], entry('alpha'))]), file(['alpha'], [part([A(2)], entry('alpha'))])] },
  { name: 'b3 no id: the part before it is removed, nothing changes', verdict: 'ok',
    files: () => [file([], [part([B()]), part([A()], own())]), file([], [part([A()], own())])] },
  { name: 'b4 no id: the part stays in its place and changes the type', verdict: 'refused',
    files: () => [file([], [part([B()]), part([A()], own())]), file([], [part([B()]), part([A(2)], own())])] },
  // c) other orders
  { name: 'c1 no ids, the parts swap places, one changes the type', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [part([A()], entry('alpha')), part([B()], entry('beta'))]), file(['alpha', 'beta'], [part([B()], entry('beta')), part([A(2)], entry('alpha'))])] },
  { name: 'c2 no ids, the parts swap places, both change their types', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [part([A()], entry('alpha')), part([B()], entry('beta'))]), file(['alpha', 'beta'], [part([B(2)], entry('beta')), part([A(2)], entry('alpha'))])] },
  { name: 'c3 no ids, the parts swap places, nothing changes', verdict: 'ok',
    files: () => [file(['alpha', 'beta'], [part([A()], entry('alpha')), part([B()], entry('beta'))]), file(['alpha', 'beta'], [part([B()], entry('beta')), part([A()], entry('alpha'))])] },
  { name: 'c4 with ids, the parts swap places, one changes the type', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [named('alpha', A()), named('beta', B())]), file(['alpha', 'beta'], [named('beta', B()), named('alpha', A(2))])] },
  { name: 'c5 a new part without an id is inserted before and changes the type of the part after it', verdict: 'refused',
    files: () => [file(['alpha'], [part([A()], entry('alpha'))]), file(['alpha'], [part([B()], entry('beta')), part([A(2)], entry('alpha'))])] },
  { name: 'c6 a new part without an id is inserted before, nothing changes', verdict: 'ok',
    files: () => [file(['alpha'], [part([A()], entry('alpha'))]), file(['alpha'], [part([B()], entry('beta')), part([A()], entry('alpha'))])] },
  { name: 'c7 a part without an id follows one with an id; the one with the id is removed, the other changes its type', verdict: 'refused',
    files: () => [file(['beta'], [named('alpha', A()), part([B()], entry('beta'))]), file(['beta'], [part([B(2)], entry('beta'))])] },
  { name: 'c8 a part without an id follows one with an id and takes its place, the other changes its type', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [named('alpha', A()), part([B()], entry('beta'))]), file(['alpha', 'beta'], [part([B(2)], entry('beta')), named('alpha', A())])] },
  { name: 'c9 the part gets a manifest id and changes the type', verdict: 'refused',
    files: () => [file(['alpha'], [part([A()], entry('alpha'))]), file(['alpha'], [named('alpha', A(2))])] },
  { name: 'c10 the part changes its manifest id and the type', verdict: 'refused',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [part([A(2)], manifest('other', 'alpha'), entry('alpha'))])] },
  { name: 'c11 the type moves from the base file to a part and changes', verdict: 'refused',
    files: () => [file(['alpha'], [], { base: part([A()], entry('alpha')) }), file(['alpha'], [named('alpha', A(2))])] },
  { name: 'c12 the type moves from a part to the base file and changes', verdict: 'refused',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [], { base: part([A(2)], entry('alpha')) })] },
  { name: 'c13 the type moves to another part and changes, its entry stays', verdict: 'refused', draw: {},
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [part([], manifest('alpha'), entry('alpha')), part([A(2)])])] },
  { name: 'c14 a new part before brings the type as held; the part with the dashboard changes it', verdict: 'refused',
    files: () => [file([], [part([A()], manifest('alpha'), entry('alpha'), own())]), file([], [part([A()]), part([A(2)], manifest('alpha'), entry('alpha'), own())])] },
  { name: 'c15 a new part after brings the type as held; the part with the dashboard has no id, changes the type and moves', verdict: 'refused',
    files: () => [file([], [part([B()]), part([A()], own())]), file([], [part([A(2)], own()), part([A()])])] },
  // costs and the reverse
  { name: 'd1 two parts define the type differently from the start and swap places', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A()), part([A(2)])]), file(['alpha'], [part([A(2)]), named('alpha', A())])] },
  { name: 'd2 of two parts that define the type differently, the first could not be read on the first load and comes now', verdict: 'ok',
    files: () => { const late = part([type('alpha', 2, 'other')], manifest('other'), entry('other')); return [file(['alpha'], [named('alpha', A())]), file(['alpha'], [late, named('alpha', A())])]; } },
  { name: 'd3 of two parts that define the type differently from the start, the one that won is removed', verdict: 'refused',
    files: () => { const late = part([type('alpha', 2, 'other')], manifest('other'), entry('other')); return [file(['alpha'], [named('alpha', A()), late]), file(['alpha'], [late])]; } },
  { name: 'd4 types only: one of two parts that bring the type alike changes it, the other still brings it', verdict: 'ok',
    files: () => [file(['alpha'], [part([A()]), named('alpha', A())]), file(['alpha'], [part([A(2)]), named('alpha', A())])] },
  { name: 'd5 the part is removed and comes back with the type changed, without an id and in another place', verdict: 'refused',
    files: () => [file(['alpha'], [part([B()], entry('beta')), part([A()], entry('alpha'))]), file([], [part([B()], entry('beta'))]), file(['alpha'], [part([A(2)], entry('alpha'))])] },
  { name: 'd6 the part changes the type and repeats an entry with other content', verdict: 'refused',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [part([A(2)], manifest('alpha'), entry('alpha'), { ...entry('alpha'), domainActions: ['x'] })])] },
  { name: 'd7 the part becomes invalid for another reason, its types as held', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [part([A()], manifest('alpha'), entry('alpha'), claimsMain())])] },
  { name: 'd8 a brand new part with a new type joins', verdict: 'ok',
    files: () => [file([], []), file(['alpha'], [named('alpha', A())])] },
  { name: 'd9 a left-out part is repaired, its type as held', verdict: 'ok',
    files: () => [file(['alpha'], [part([A()], manifest('alpha'), entry('alpha'), claimsMain())]), file(['alpha'], [named('alpha', A())])] },
  { name: 'd10 a part is removed with its dashboard and cells', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A())]), file([], [])] },
  // several changed types
  { name: 'm1 a types-only part is the only bringer of two held types; the refresh changes both, so one held type is brought by nobody', verdict: 'refused', draw: {},
    files: () => [file(['alpha', 'beta'], [named('alpha', A()), part([A(), B()]), part([], entry('beta'))]), file(['alpha', 'beta'], [named('alpha', A()), part([A(2), B(2)]), part([], entry('beta'))])] },
  { name: 'm2 as the last case, the refresh swaps the order of the two types in the types-only part', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [named('alpha', A()), part([A(), B()]), part([], entry('beta'))]), file(['alpha', 'beta'], [named('alpha', A()), part([B(2), A(2)]), part([], entry('beta'))])] },
  { name: 'm3 the types-only part stands before the part with the entry in both answers; the refresh changes both types', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [part([A(), B()]), named('alpha', A()), part([], entry('beta'))]), file(['alpha', 'beta'], [part([A(2), B(2)]), named('alpha', A()), part([], entry('beta'))])] },
  { name: 'm4 as the last case, the refresh swaps the order of the two types in the types-only part', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [part([A(), B()]), named('alpha', A()), part([], entry('beta'))]), file(['alpha', 'beta'], [part([B(2), A(2)]), named('alpha', A()), part([], entry('beta'))])] },
  { name: 'm5 two parts bring the two held types and the types-only part serves nothing; the refresh changes both', verdict: 'ok',
    files: () => [file(['alpha', 'beta'], [named('alpha', A()), named('beta', B()), part([A(), B()])]), file(['alpha', 'beta'], [named('alpha', A()), named('beta', B()), part([A(2), B(2)])])] },
  { name: 'm6 as the last case, the types-only part stands first and brings the two types in the other order', verdict: 'ok',
    files: () => [file(['alpha', 'beta'], [part([A(), B()]), named('alpha', A()), named('beta', B())]), file(['alpha', 'beta'], [part([B(2), A(2)]), named('alpha', A()), named('beta', B())])] },
  { name: 'm7 the types-only part serves a dashboard; the refresh changes both types it holds, so the dashboard would go', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [named('alpha', A()), named('beta', B()), part([A(), B()], own())]), file(['alpha', 'beta'], [named('alpha', A()), named('beta', B()), part([A(2), B(2)], own())])] },
  { name: 'm8 as the last case, the types-only part stands first and brings the two types in the other order', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [part([A(), B()], own()), named('alpha', A()), named('beta', B())]), file(['alpha', 'beta'], [part([B(2), A(2)], own()), named('alpha', A()), named('beta', B())])] },
  { name: 'm9 a part that claims the held dashboard brings nothing; the refresh changes the type that nobody brought', verdict: 'refused',
    files: () => [file(['alpha'], [named('alpha', A()), part([A()])]), file(['alpha'], [part([], manifest('alpha'), entry('alpha')), part([A()], claimsMain()), part([A(2)])])] },
  { name: 'm10 as the last case, the claiming part instead fails after its type registered, so the held type stays brought', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A()), part([A()])]), file(['alpha'], [part([], manifest('alpha'), entry('alpha')), part([A()], brokenEntry()), part([A(2)])])] },
  { name: 'm11 the refresh adds a part with a new type and changes both; the new type was held by nobody before', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A()), part([A()])]), file(['alpha'], [named('alpha', A()), part([B()]), part([B(2), A(2)])])] },
  { name: 'm12 as the last case, the parts stand in another order and the types-only part brings the two types in the other order', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A()), part([A()])]), file(['alpha'], [part([A(2), B(2)]), part([B()]), named('alpha', A())])] },
  { name: 'm13 two held types change; one is still brought by its part, the other loses the part that brought it', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [named('alpha', A()), named('beta', B())]), file(['alpha', 'beta'], [named('alpha', A()), part([A(2)]), part([], entry('beta')), part([B(2)])])] },
  { name: 'm14 as the last case, the two new parts of the refresh stand in the other order', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [named('alpha', A()), named('beta', B())]), file(['alpha', 'beta'], [named('alpha', A()), part([B(2)]), part([], entry('beta')), part([A(2)])])] },
  { name: 'm15 one part brings the held definition of a type and another definition of it together', verdict: 'refused',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [named('alpha', A(), A(2))])] },
  { name: 'm16 the base file brings the held type; the types-only part that brings it alike changes it', verdict: 'ok',
    files: () => [file(['alpha'], [part([A()])], { base: part([A()], entry('alpha')) }), file(['alpha'], [part([A(2)])], { base: part([A()], entry('alpha')) })] },
  { name: 'm17 one part takes the type of another over and changes it while still bringing the second type', verdict: 'refused',
    files: () => [file(['alpha', 'beta'], [named('alpha', A()), named('beta', B())]), file(['alpha', 'beta'], [part([A(2), B()], manifest('alpha'), entry('alpha')), named('beta', B())])] },
  { name: 'm18 the refresh brings a new type in one part and another definition of it, with the manifest and the entry of alpha, in a second part; the new type was held by nobody before, so the left-out second part refuses nothing', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [part([A(), B()]), part([B(2)], manifest('alpha'), entry('alpha'))])] },
  // n) a type the store holds of its own: the bundle base beside a changed type, and the types the root or the type
  //    store registers. No answer has to bring them, so only a view the part names can refuse the refresh.
  { name: 'n1 a part repeats a bundle base word for word beside the entry of alpha; no part brings the entry any more, so it would go missing', verdict: 'refused', draw: {}, problem: BUNDLE_PROBLEM,
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [part([WIDGET_BASE], manifest('alpha'), entry('alpha'))])] },
  { name: 'n2 as the last case, another part still brings the entry of alpha', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [named('alpha', A()), part([WIDGET_BASE], manifest('alpha'), entry('alpha'))])] },
  { name: 'n3 a bundle base beside a changed type, the bundle base first; no part brings the type as held', verdict: 'refused', draw: {},
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [part([WIDGET_BASE, A(2)])])] },
  { name: 'n4 as the last case, the changed type stands first', verdict: 'refused',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [part([A(2), WIDGET_BASE])])] },
  { name: 'n5 a part left out from the first load on for the theme type of the root serves nothing and refuses nothing', verdict: 'ok',
    files: () => [file(['alpha', 'beta'], [named('alpha', A()), named('beta', changedTheme())]), file(['alpha', 'beta'], [named('alpha', A()), named('beta', changedTheme())])] },
  { name: 'n6 a part that changes the theme type of the root and names the entry of alpha; no part brings the entry any more', verdict: 'refused',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [named('alpha', A(), changedTheme())])] },
  { name: 'n7 as the last case, another part still brings the entry of alpha', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [named('alpha', A(), changedTheme()), named('alpha', A())])] },
  { name: 'n8 a part that changes the theme type of the root and names nothing the root serves', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [named('alpha', A()), part([changedTheme()])])] },
  // o) a type that came in through an instance with its own `$schema`: the store holds it and it is recorded like a
  //    type of the `types` list is, so the dry run judges a part that changes it.
  { name: 'o1 a type an instance brought by its $schema changes in the types list of the part with the shown widget\'s entry; nobody else brings the entry', verdict: 'refused',
    files: () => [file(['alpha'], [named('alpha', A()), part([], schemaType('gamma', 1))]), file(['alpha'], [part([schemaType('gamma', 2)], manifest('alpha'), entry('alpha'))])] },
  { name: 'o2 the same answer with the type unchanged', verdict: 'ok',
    files: () => [file(['alpha'], [named('alpha', A()), part([], schemaType('gamma', 1))]), file(['alpha'], [named('alpha', A()), part([schemaType('gamma', 1)], manifest('alpha'), entry('alpha'))])] },
  { name: 'o3 the instance stands in the base file; the part with the entry changes the type it brought', verdict: 'refused',
    files: () => [file(['alpha'], [named('alpha', A())], { base: part([], schemaType('gamma', 1)) }), file(['alpha'], [part([schemaType('gamma', 2)], manifest('alpha'), entry('alpha'))])] },
  // p) a refusal that rests on what the left-out part names alone: a served dashboard, a manifest, an entry.
  { name: 'p1 a good refresh adds a dashboard; the next refresh would take it away', verdict: 'refused',
    files: () => [
      file(['alpha'], [named('alpha', A())]),
      file(['alpha'], [named('alpha', A()), part([], own())]),
      file(['alpha'], [part([A(2)], manifest('alpha'), entry('alpha'), own()), named('alpha', A())]),
    ] },
  { name: 'p2 the types are kept by another part; the part that clashes carries only the manifest a shown widget uses', verdict: 'refused',
    files: () => [file(['alpha'], [named('alpha', A())]), file(['alpha'], [part([A(2)], manifest('alpha')), part([A()])])] },
  { name: 'p3 the types are kept by another part; the part that clashes carries only the entry a shown widget uses, and the answer changes it', verdict: 'refused',
    files: () => [
      file(['alpha'], [named('alpha', A())]),
      // The entry the answer would leave names one shared property more: other content under the id the root serves.
      file(['alpha'], [part([A(2)], entry('alpha')), part([A()], { ...entry('alpha'), optionalProperties: [THEME_ID] })]),
    ] },
];

/** The problem a refused refresh names: the part, the type held otherwise, and the only way a type changes. The
 * rows of a type the store holds of its own (the bundle base, the theme) or one an instance brought name that type,
 * not a test type. */
const PROBLEM = new RegExp(
  `its type (${typeIdOf('alpha')}|${typeIdOf('beta')}|${typeIdOf('gamma')}|${String(WIDGET_BASE.$id).replace(/^gts:\/\//, '')}|${String((SHARED_PROPERTY_SCHEMAS[0]! as Json).$id).replace(/^gts:\/\//, '')}) is already defined otherwise, and a type changes only in a new dashboard root$`,
);

interface Case {
  name: string;
  files: () => unknown[];
  /** Drawn as `<Dashboard>`: the four cases that show the screen of a refused refresh. */
  draw?: { own?: boolean };
  verdict: 'refused' | 'ok';
  /** The problem a refused row names, where it is not the one of a held definition. */
  problem?: RegExp;
}

interface Run {
  verdict: 'refused' | 'ok';
  outcome: RefreshOutcome | undefined;
  versionBefore: number;
  version: number;
  /** The console lines of the last refresh. */
  lines: string[];
  firstLoad: LoadOutcome;
  reload: LoadOutcome;
}

function checkCase(run: Run, problem: RegExp): void {
  if (run.verdict === 'refused') {
    expect(run.outcome).toEqual({ ok: false, problem: expect.stringMatching(problem) });
    expect(run.version).toBe(run.versionBefore);
    expect(run.lines).toEqual([expect.stringContaining('the dashboard definitions cannot be refreshed: ')]);
    expect(run.reload).toEqual(run.firstLoad);
  } else {
    expect(run.outcome).toEqual({ ok: true });
    expect(run.version).toBe(run.versionBefore + 1);
    expect(run.reload.ok).toBe(true);
  }
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the table of refreshes', () => {
  it.each(CASES)('$name', async (single) => {
    const queue = [...single.files()];
    const lines: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((line) => void lines.push(String(line)));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const root = new DashboardRoot({
      host: { loadFile: async () => queue.shift() as never, request: () => new Promise(() => undefined) },
      entries: ENTRIES,
      origin: 'http://localhost',
    });
    try {
      if (single.draw) {
        const onFailure = vi.fn();
        const main = render(<Dashboard root={root} dashboardId={MAIN} theme="light" language="en" onFailure={onFailure} />);
        const mine = single.draw.own ? render(<Dashboard root={root} dashboardId={OWN} theme="light" language="en" onFailure={onFailure} />) : undefined;
        const screenOf = (container: HTMLElement) =>
          [...container.querySelectorAll<HTMLElement>('[data-widget-extension]')].map((host) => host.shadowRoot?.querySelector('output')?.textContent ?? '?').join(' ') || 'empty';
        const text = () => `${screenOf(main.container)}|${mine ? screenOf(mine.container) : ''}`;
        // Every cell has drawn its value: no host without an output, no output without a value.
        await waitFor(() => expect(text()).toMatch(/^\d+( \d+)*\|(\d+( \d+)*)?$/));
        const before = text();
        const versionBefore = root.version;
        expect(await root.load(MAIN).then((load) => load.ok)).toBe(true);
        // The first load's lines do not count: the row judges the lines of the refresh alone.
        lines.length = 0;
        let outcome: RefreshOutcome | undefined;
        await act(async () => void (outcome = await root.refresh()));
        // A refused refresh redraws nothing; a left-out part shows itself within this wait.
        await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
        expect(outcome).toEqual({ ok: false, problem: expect.stringMatching(single.problem ?? PROBLEM) });
        expect(root.version).toBe(versionBefore);
        expect(text()).toBe(before);
        expect(onFailure).not.toHaveBeenCalled();
        expect(lines).toEqual([expect.stringContaining('the dashboard definitions cannot be refreshed: ')]);
      } else {
        const first = await root.load(MAIN);
        expect(first.ok).toBe(true);
        // The baseline of a row is taken right before its last refresh: an earlier refresh of the row may pass and
        // move the version, and a refused last refresh keeps the definitions the row held at that point, so the
        // version and the load outcome it must keep are the ones of that point, not of the first load.
        let firstLoad = first;
        let versionBefore = root.version;
        let outcome: RefreshOutcome | undefined;
        while (queue.length > 0) {
          if (queue.length === 1) {
            firstLoad = await root.load(MAIN);
            expect(firstLoad.ok).toBe(true);
            versionBefore = root.version;
          }
          lines.length = 0;
          outcome = await root.refresh();
        }
        checkCase({ verdict: single.verdict, outcome, versionBefore, version: root.version, lines, firstLoad, reload: await root.load(MAIN) }, single.problem ?? PROBLEM);
      }
    } finally {
      await root.dispose();
    }
  }, 10_000);
});

describe('the console and the refresh after a refusal', () => {
  /** A root over `answers`, with the console lines collected since the last `mark`. */
  async function rootOver(answers: unknown[]) {
    const queue = [...answers];
    const lines: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((line) => void lines.push(String(line)));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const root = new DashboardRoot({
      host: { loadFile: async () => queue.shift() as never, request: () => new Promise(() => undefined) },
      entries: ENTRIES,
      origin: 'http://localhost',
    });
    return { root, lines };
  }

  it('a refused refresh writes its one line and the dry run writes nothing', async () => {
    const { root, lines } = await rootOver([file(['alpha'], [named('alpha', A())]), file(['alpha'], [named('alpha', A(2))])]);
    try {
      expect((await root.load(MAIN)).ok).toBe(true);
      lines.length = 0;
      expect(await root.refresh()).toEqual({ ok: false, problem: expect.stringMatching(PROBLEM) });
      // The dry run left the part out in silence; the real run never ran, so no line of it is written.
      expect(lines).toEqual([expect.stringContaining('the dashboard definitions cannot be refreshed: ')]);
      expect(lines[0]).not.toContain('is left out');
    } finally {
      await root.dispose();
    }
  });

  it('the dry run writes nothing into the root: a type it brings beside a refused clash stays new', async () => {
    const { root, lines } = await rootOver([
      file(['alpha', 'beta'], [named('alpha', A())]),
      // The refused answer brings the new type beta with content 2 beside the clash of alpha.
      file(['alpha', 'beta'], [part([B(2)]), named('alpha', A(2))]),
      // The next answer brings beta with content 1: judged against the last good read it is still new.
      file(['alpha', 'beta'], [named('alpha', A()), named('beta', B(1))]),
    ]);
    try {
      expect((await root.load(MAIN)).ok).toBe(true);
      lines.length = 0;
      expect(await root.refresh()).toEqual({ ok: false, problem: expect.stringMatching(PROBLEM) });
      expect(lines).toHaveLength(1);
      lines.length = 0;
      expect(await root.refresh()).toEqual({ ok: true });
      // Nothing was left out and no cell failed: the beta cell of the dashboard mounts with the type as brought.
      expect(lines).toEqual([]);
      const reload = await root.load(MAIN);
      expect(reload.ok).toBe(true);
      if (reload.ok) expect([...reload.failed.keys()]).toEqual([]);
    } finally {
      await root.dispose();
    }
  });

  it('a good refresh that leaves parts out writes each of them once and the dry run writes nothing', async () => {
    const { root, lines } = await rootOver([
      file(['alpha', 'beta'], [named('alpha', A()), named('beta', B())]),
      file(['alpha', 'beta'], [part([A(2)]), part([B(2)]), named('alpha', A()), named('beta', B())]),
    ]);
    try {
      expect((await root.load(MAIN)).ok).toBe(true);
      lines.length = 0;
      expect(await root.refresh()).toEqual({ ok: true });
      // Both types-only parts are left out, each by its own line; the dry run that judged them wrote nothing.
      expect(lines).toHaveLength(2);
      expect(lines).toEqual([
        expect.stringMatching(new RegExp(`its type ${typeIdOf('alpha')} is already defined otherwise by `)),
        expect.stringMatching(new RegExp(`its type ${typeIdOf('beta')} is already defined otherwise by `)),
      ]);
    } finally {
      await root.dispose();
    }
  });

  it('a part that names a served dashboard many times judges the id once, not once per mention', async () => {
    // The reads of the `title` field of the served dashboards: both answers carry one, so one canonicalization of
    // each is one read, and a canonicalization per mention would be one read per mention per dashboard.
    let reads = 0;
    const counted = (): Json => {
      const dash = dashboard(MAIN, ['metric', 'alpha']);
      return Object.defineProperty(dash, 'title', { enumerable: true, get: () => { reads += 1; return 'Probe'; } }) as Json;
    };
    // 2000 mentions of the served dashboard id, each its own object, as an answer read from JSON text has them.
    const mentions = Array.from({ length: 2000 }, () => JSON.parse(JSON.stringify({ id: MAIN })) as Json);
    const answer = (dash: Json, parts: unknown[]) => [
      { types: [...DEMO_WITHOUT_BUNDLES.types], instances: [dash] },
      METRIC_PART,
      ...parts,
    ];
    const { root, lines } = await rootOver([
      answer(counted(), [named('alpha', A())]),
      answer(counted(), [part([A(2)], ...mentions), named('alpha', A())]),
    ]);
    try {
      expect((await root.load(MAIN)).ok).toBe(true);
      const before = reads;
      expect(await root.refresh()).toEqual({ ok: true });
      // The real run leaves the clashing part out with its one line, as any good refresh does.
      expect(lines).toEqual([expect.stringContaining('is left out: its type ')]);
      // One id judged once: the dry run canonicalizes the two served dashboards, one read of the field per dashboard.
      expect(reads - before).toBe(2);
    } finally {
      await root.dispose();
    }
  });

  it('a refresh after a refused refresh is judged against the last good read', async () => {    const { root, lines } = await rootOver([file(['alpha'], [named('alpha', A())]), file(['alpha'], [named('alpha', A(2))]), file(['alpha'], [named('alpha', A(1))])]);
    try {
      expect((await root.load(MAIN)).ok).toBe(true);
      const versionBefore = root.version;
      // The refused refresh registered nothing, so the root still holds the definition of the first answer.
      expect(await root.refresh()).toEqual({ ok: false, problem: expect.stringMatching(PROBLEM) });
      expect(root.version).toBe(versionBefore);
      lines.length = 0;
      // The answer as held is taken again: judged against the last good read it changes nothing.
      expect(await root.refresh()).toEqual({ ok: true });
      expect(lines).toEqual([]);
      expect(root.version).toBe(versionBefore + 1);
    } finally {
      await root.dispose();
    }
  });
});
