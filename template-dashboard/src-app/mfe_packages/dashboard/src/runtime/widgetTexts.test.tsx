/*
 * The widget texts through the real root and registry (widget contract FEATURE, "The product's words"): the
 * shared property `WIDGET_TEXTS_PROPERTY_ID` carries a holder of the product's table from `DashboardRoot` to
 * every widget, the way the overlay container travels. The console lines of a publication come from the root
 * alone, one per wrong key, whatever number of widgets resolves the table.
 */
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import type { ChildMfeBridge, MfeEntryLifecycle } from '@gears-frontx/mfes';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWidgetLifecycle, DEFAULT_WIDGET_TEXTS } from '@gears-frontx/frontx-dashboard-widgets';
import { IN_BUNDLE_PARTS, WIDGET_ENTRIES } from '@gears-frontx/frontx-dashboard-widgets/testing';

import { WIDGET_TEXTS_PROPERTY_ID, type ServedFile } from '../contract';
import { createMockHost, DEMO_DASHBOARD_ID, DEMO_SERVED_FILE as DEMO } from '../mock/mockHost';
import { Dashboard } from './Dashboard';
import { DashboardRoot, type DashboardRootOptions } from './DashboardRoot';
import { composeServedFile } from './served';

const FILE = composeServedFile(DEMO, IN_BUNDLE_PARTS);
const ENTRY = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.dashboard.mfe.';
const NAMED = ['cartesian_chart', 'pie_chart', 'radar_chart', 'treemap_chart', 'waterfall_chart', 'funnel_chart', 'heatmap', 'grid', 'activity_feed', 'radial_progress'];
const UNNAMED = ['metric_card', 'summary_card', 'ranked_list_card', 'progress_list_card', 'markdown_card'];
type Cell = { size: string; widget: { id: string; title?: string; render?: unknown; data?: unknown }; larger_view?: unknown };
const demo = FILE.instances.find((instance) => instance.id === DEMO_DASHBOARD_ID) as unknown as { layout: { cells: Cell[] } };
const cellOf = (type: string) => demo.layout.cells.find((cell) => cell.widget.id.includes(`.${type}.`))!;
const withCells = (cells: unknown[]): ServedFile => ({ ...FILE, instances: [...FILE.instances.filter((instance) => instance.id !== DEMO_DASHBOARD_ID), { ...demo, layout: { cells } } as never] });
const renumbered = (id: string, at: number) => id.replace(/[0-9a-f]{4}$/, (0xc000 + at).toString(16));
const shadows = () => [...document.querySelectorAll<HTMLElement>('[data-widget-extension]')].map((host) => host.shadowRoot!);
const wordsOf = (shadow: ShadowRoot) =>
  [...shadow.children]
    .filter((node) => !node.matches('style, link'))
    .map((node) => `${node.textContent} ${[...node.querySelectorAll('*')].flatMap((inner) => ['aria-label', 'placeholder', 'title'].map((name) => inner.getAttribute(name) ?? '')).join(' ')}`)
    .join(' ');
const allWords = () => shadows().map(wordsOf).join(' | ');
const drawn = (at: number) => Boolean(shadows()[at]?.querySelector('[data-theme]')?.firstElementChild?.childElementCount);

const GERMAN = {
  empty: 'Keine Daten vorhanden',
  cannotBeShown: 'Dieses Widget kann nicht angezeigt werden',
  showData: 'Daten anzeigen',
  chart: 'Diagramm',
  grid: { search: 'Tabelle durchsuchen' },
};
const GERMAN_FRAME = { loading: 'Wird geladen', cannotBeShown: 'Diese Kachel kann nicht angezeigt werden', openLarger: (title: string) => `${title} vergrößern`, close: 'Schließen' };

const rootOf = (file: ServedFile, options: Partial<DashboardRootOptions> = {}) =>
  new DashboardRoot({ host: createMockHost({ delayMs: 0, file }), entries: WIDGET_ENTRIES, origin: 'http://localhost', ...options });
const view = (root: DashboardRoot, dashboardId: string, language: string, texts?: unknown) => (
  <Dashboard root={root} dashboardId={dashboardId} theme="light" language={language} variables={{ period: '30d' }} texts={texts as never} />
);
const emptyPie = () => ({ size: 'small', widget: { ...cellOf('pie_chart').widget, title: 'Runs', data: { params: {}, transform: "{'slices': []}" } } });
/** A pie with rows, so its text alternative carries the caption `texts.dataOf` builds from the title. */
const pieWithSlices = () => ({ size: 'small', widget: { ...cellOf('pie_chart').widget, title: 'Runs', data: { params: {}, transform: "{'slices': [{'label': 'Passed', 'value': 3}, {'label': 'Failed', 'value': 1}]}" } } });
/** The same pie without a title, so the pie names its figure with `texts.chart`. */
const untitledPie = () => {
  const { title: _gone, ...widget } = cellOf('pie_chart').widget;
  return { size: 'small', widget: { ...widget, data: { params: {}, transform: "{'slices': [{'label': 'Passed', 'value': 3}, {'label': 'Failed', 'value': 1}]}" } } };
};
const gridCell = () => ({ size: 'large', widget: { ...cellOf('grid').widget, title: 'Rows' } });

/** The catalog pie entry, wrapped so it records what the shared property holds when it mounts and after that. */
const readingEntryOf = (got: unknown[]) => (): MfeEntryLifecycle => {
  const real = WIDGET_ENTRIES[`${ENTRY}pie_chart.v1`]();
  return {
    mount: (into, bridge: ChildMfeBridge, context) => {
      got.push((bridge.getProperty(WIDGET_TEXTS_PROPERTY_ID) as { value?: unknown } | undefined)?.value);
      bridge.subscribeToProperty(WIDGET_TEXTS_PROPERTY_ID, (property) => got.push(property.value));
      return real.mount(into, bridge, context);
    },
    unmount: (into) => real.unmount(into),
  };
};

afterEach(() => vi.restoreAllMocks());

describe('words follow the language through the root', () => {
  it('a non-English language', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(view(rootOf(withCells([emptyPie(), gridCell()]), { widgetTexts: { de: GERMAN } }), DEMO_DASHBOARD_ID, 'de', { frame: GERMAN_FRAME }));
    await waitFor(() => expect(allWords()).toMatch(/No data to show|Keine Daten/), { timeout: 5000 });
    expect(allWords()).toContain(GERMAN.empty);
  }, 15_000);

  it('a language change after mount, and back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const root = rootOf(withCells([emptyPie()]), { widgetTexts: { de: GERMAN } });
    const { rerender } = render(view(root, DEMO_DASHBOARD_ID, 'en'));
    await waitFor(() => expect(allWords()).toContain('No data to show'), { timeout: 5000 });
    rerender(view(root, DEMO_DASHBOARD_ID, 'de-CH'));
    await waitFor(() => expect(shadows()[0].querySelector('[lang]')?.getAttribute('lang')).toBe('de-CH'), { timeout: 2000 });
    expect(allWords()).toContain(GERMAN.empty);
    rerender(view(root, DEMO_DASHBOARD_ID, 'en'));
    await waitFor(() => expect(allWords()).toContain('No data to show'), { timeout: 2000 });
  }, 15_000);

  it('an unknown language falls back to English, a known one of the same table does not', async () => {
    const root = rootOf(withCells([emptyPie()]), { widgetTexts: { de: GERMAN } });
    const { rerender } = render(view(root, DEMO_DASHBOARD_ID, 'tlh'));
    await waitFor(() => expect(allWords()).toContain('No data to show'), { timeout: 5000 });
    rerender(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(allWords()).toContain(GERMAN.empty), { timeout: 2000 });
  }, 15_000);

  it('the words of the drawing boundary', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const throwing = () =>
      createWidgetLifecycle(() => {
        throw new Error('cannot draw');
      });
    const root = rootOf(withCells([emptyPie()]), { widgetTexts: { de: GERMAN }, entries: { ...WIDGET_ENTRIES, [`${ENTRY}pie_chart.v1`]: throwing } });
    render(view(root, DEMO_DASHBOARD_ID, 'de', { frame: GERMAN_FRAME }));
    await waitFor(() => expect(allWords()).toMatch(/cannot be shown|kann nicht/), { timeout: 5000 });
    expect(allWords()).toContain(GERMAN.cannotBeShown);
  }, 15_000);

  it('the renderer gets the words', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const seen: Record<string, unknown>[] = [];
    const spying = () =>
      createWidgetLifecycle((_payload, context) => {
        seen.push(context as never);
        return null;
      });
    render(
      view(
        rootOf(withCells([emptyPie()]), { widgetTexts: { de: GERMAN }, entries: { ...WIDGET_ENTRIES, [`${ENTRY}pie_chart.v1`]: spying } }),
        DEMO_DASHBOARD_ID,
        'de',
      ),
    );
    await waitFor(() => expect(seen.length).toBeGreaterThan(0), { timeout: 5000 });
    expect(seen.at(-1)).toMatchObject({ locale: 'de', texts: { empty: GERMAN.empty, chart: GERMAN.chart, grid: { search: GERMAN.grid.search } } });
  }, 15_000);
});

describe('the publication', () => {
  it('after the mount it reaches a widget mounted before it, by reference', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const got: unknown[] = [];
    const root = rootOf(withCells([untitledPie()]), { entries: { ...WIDGET_ENTRIES, [`${ENTRY}pie_chart.v1`]: readingEntryOf(got) } });
    const { unmount } = render(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(allWords()).toContain(DEFAULT_WIDGET_TEXTS.chart), { timeout: 5000 });
    expect(got).toEqual([undefined]);
    root.publishWidgetTexts({ de: { chart: GERMAN.chart } });
    await waitFor(() => expect(got).toHaveLength(2), { timeout: 5000 });
    const holder = got[1] as { table?: Record<string, unknown> };
    expect(holder.table).toMatchObject({ de: { chart: GERMAN.chart } });
    await waitFor(() => expect(allWords()).toContain(GERMAN.chart), { timeout: 5000 });
    unmount();
  }, 20_000);

  it('{} after a table takes the replacements away', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const root = rootOf(withCells([emptyPie()]), { widgetTexts: { de: GERMAN } });
    render(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(allWords()).toContain(GERMAN.empty), { timeout: 5000 });
    root.publishWidgetTexts({});
    await waitFor(() => expect(allWords()).toContain('No data to show'), { timeout: 5000 });
    expect(allWords()).not.toContain(GERMAN.empty);
  }, 15_000);

  it('two dashboards on one root share one table', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const SECOND = DEMO_DASHBOARD_ID.replace(/[0-9a-f]{12}$/, '0a0b0c0d0e0f');
    const secondPie = { ...emptyPie(), widget: { ...emptyPie().widget, id: renumbered(emptyPie().widget.id, 9) } };
    const file: ServedFile = {
      ...FILE,
      instances: [
        ...FILE.instances.filter((instance) => instance.id !== DEMO_DASHBOARD_ID),
        { ...demo, layout: { cells: [emptyPie()] } as never },
        { ...demo, id: SECOND, title: 'Second', layout: { cells: [secondPie] } as never },
      ],
    };
    const root = rootOf(file, { widgetTexts: { de: GERMAN } });
    render(
      <>
        {view(root, DEMO_DASHBOARD_ID, 'de')}
        {view(root, SECOND, 'de')}
      </>,
    );
    await waitFor(() => expect(shadows().length).toBe(2), { timeout: 5000 });
    await waitFor(() => expect(shadows().every((shadow) => wordsOf(shadow).includes(GERMAN.empty))).toBe(true), { timeout: 5000 });
  }, 20_000);

  it('a root without the option publishes nothing, and an entry that does not know the property mounts as before', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const got: unknown[] = [];
    const plain = (): MfeEntryLifecycle => {
      const real = WIDGET_ENTRIES[`${ENTRY}grid.v1`]();
      return { mount: (into, bridge, context) => real.mount(into, bridge, context), unmount: (into) => real.unmount(into) };
    };
    const root = rootOf(withCells([emptyPie(), gridCell()]), {
      entries: { ...WIDGET_ENTRIES, [`${ENTRY}pie_chart.v1`]: readingEntryOf(got), [`${ENTRY}grid.v1`]: plain },
    });
    render(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(drawn(1)).toBe(true), { timeout: 5000 });
    await waitFor(() => expect(allWords()).toContain('No data to show'), { timeout: 5000 });
    // The pie entry read the property at its mount and after that: without a publication it stays away.
    expect(got).toEqual([undefined]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(got).toEqual([undefined]);
    // The grid entry that never reads the property drew, in the built-in English.
    expect(allWords()).not.toContain(GERMAN.grid.search);
  }, 20_000);

  it('a disposed root does nothing on a publication', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const root = rootOf(FILE);
    await root.dispose();
    errors.mockClear();
    // One wrong key: the check that writes the line of it must not run on a disposed root either.
    // The key of the wrong kind reaches the publication only from untyped code; the cast stands for it.
    root.publishWidgetTexts({ de: { ...GERMAN, noSuchWord: 'x' } } as never);
    expect(errors.mock.calls).toEqual([]);
  });
});

describe('the console lines of a publication', () => {
  it('one line per wrong key, the value never printed', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const root = rootOf(FILE);
    const publish = (table: unknown) => {
      errors.mockClear();
      root.publishWidgetTexts(table as never);
      return errors.mock.calls.map(([line]) => String(line));
    };
    expect(publish({ pt_BR: GERMAN })).toEqual(['[dashboard] the widget text pt_BR is not a language tag']);
    expect(publish({ 'pt-br': GERMAN, 'pt-BR': GERMAN })).toEqual(['[dashboard] the widget text pt-BR is a second key for the language of pt-br']);
    expect(publish({ de: { noSuchWord: 'x' } })).toEqual(['[dashboard] the widget text de.noSuchWord is not a word of a widget']);
    expect(publish({ de: { empty: 5 } })).toEqual(['[dashboard] the widget text de.empty is not a string']);
    expect(publish({ de: { dataOf: 'no' } })).toEqual(['[dashboard] the widget text de.dataOf is not a function']);
    expect(publish({ de: { empty: '   ' } })).toEqual(['[dashboard] the widget text de.empty is empty']);
    expect(publish({ de: { feed: { tone: { danger: 7 } } } })).toEqual(['[dashboard] the widget text de.feed.tone.danger is not a string']);
    expect(publish({ de: { feed: 'no' } })).toEqual(['[dashboard] the widget text de.feed is not a table of words']);
    expect(publish({ de: 'no' })).toEqual(['[dashboard] the widget text de is not a table of words']);
    expect(publish({ de: { empty: 5, chart: 6 }, fr: { nope: 1 } })).toEqual([
      '[dashboard] the widget text de.empty is not a string',
      '[dashboard] the widget text de.chart is not a string',
      '[dashboard] the widget text fr.nope is not a word of a widget',
    ]);
    // No limit on the length of a text, and the value itself is never in a line.
    expect(publish({ de: { empty: 'Keine Daten. '.repeat(100) } })).toEqual([]);
    root.dispose();
  });

  it('one line per wrong key at the publication, not one per widget, and the key falls through', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const root = rootOf(withCells([emptyPie(), gridCell()]), {
      // A value of the wrong kind reaches the publication only from untyped code; the cast stands for it.
      widgetTexts: { de: { empty: 5 as unknown as string, cannotBeShown: GERMAN.cannotBeShown } },
    });
    render(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(allWords()).toContain('No data to show'), { timeout: 5000 });
    expect(errors.mock.calls.map(([line]) => String(line))).toEqual(['[dashboard] the widget text de.empty is not a string']);
  }, 20_000);

  it('markup in a text shows as text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const root = rootOf(withCells([emptyPie()]), { widgetTexts: { de: { empty: '<b>Keine Daten</b>' } } });
    render(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(allWords()).toContain('<b>Keine Daten</b>'), { timeout: 5000 });
    expect(shadows()[0].querySelector('b')).toBeNull();
  }, 15_000);

  it('a function that throws keeps the widget drawn, on the built-in English for that call', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const root = rootOf(withCells([pieWithSlices()]), { widgetTexts: { de: { dataOf: () => { throw new Error('no words'); } } } });
    render(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(drawn(0)).toBe(true), { timeout: 5000 });
    // The pie's data view names itself with `texts.dataOf`: the product's function throws, the built-in English answers.
    const showData = [...shadows()[0].querySelectorAll('button')].find((button) => button.textContent === DEFAULT_WIDGET_TEXTS.showData);
    expect(showData).toBeTruthy();
    fireEvent.click(showData!);
    await waitFor(() => expect(allWords()).toContain('Data of Runs'), { timeout: 5000 });
    expect(allWords()).not.toContain('cannot be shown');
  }, 15_000);
});

describe('a word that cannot be read', () => {
  it('names each key once, leaves it out, and still publishes the good words beside it', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // A getter of the product's table can throw at each depth: the language, a group, a word. A revoked proxy is read
    // without a throw and throws at the first look into it.
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const table = {
      de: {
        empty: GERMAN.empty,
        chart: GERMAN.chart,
        get feed(): never {
          throw new Error('the words of the feed are secret');
        },
        grid: { get search(): never { throw new Error('the word of the grid is secret'); } },
      },
      get fr(): never {
        throw new Error('the words of the language are secret');
      },
      it: revoked.proxy,
    } as never;
    const root = rootOf(withCells([untitledPie()]), { widgetTexts: table });
    render(view(root, DEMO_DASHBOARD_ID, 'de'));
    // The good words reach the widget, the throwing keys are left out: the untitled pie names itself with the chart word.
    await waitFor(() => expect(allWords()).toContain(GERMAN.chart), { timeout: 5000 });
    expect(allWords()).not.toContain('secret');
    expect(errors.mock.calls.map(([line]) => String(line))).toEqual([
      '[dashboard] the widget text de.feed cannot be read',
      '[dashboard] the widget text de.grid.search cannot be read',
      '[dashboard] the widget text fr cannot be read',
      '[dashboard] the widget text it cannot be read',
    ]);
    root.dispose();
  }, 15_000);

  it('a table whose keys cannot be listed: one fixed line, and the words before it stay', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const root = rootOf(withCells([emptyPie()]), { widgetTexts: { de: GERMAN } });
    render(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(allWords()).toContain(GERMAN.empty), { timeout: 5000 });
    errors.mockClear();
    const unreadable = new Proxy({}, { ownKeys() { throw new Error('the keys are secret'); } });
    root.publishWidgetTexts(unreadable as never);
    expect(errors.mock.calls.map(([line]) => String(line))).toEqual(['[dashboard] the widget texts cannot be published']);
    expect(allWords()).toContain(GERMAN.empty);
    root.dispose();
  }, 15_000);
});

describe('the holder the domain hands out', () => {
  /** The catalog grid entry, wrapped so its mount tries four writes into the published holder. */
  const writingEntryOf = (seen: { holder?: unknown; writes: string[] }) => (): MfeEntryLifecycle => {
    const real = WIDGET_ENTRIES[`${ENTRY}grid.v1`]();
    return {
      mount: (into, bridge: ChildMfeBridge, context) => {
        const holder = (bridge.getProperty(WIDGET_TEXTS_PROPERTY_ID) as { value?: unknown } | undefined)?.value;
        seen.holder = holder;
        if (typeof holder === 'object' && holder !== null) {
          const box = holder as { table?: unknown };
          const table = typeof box.table === 'object' && box.table !== null ? (box.table as Record<string, unknown>) : undefined;
          const german = table && typeof table.de === 'object' && table.de !== null ? (table.de as Record<string, unknown>) : undefined;
          try {
            if (german) german.empty = 'gehackt';
          } catch {
            seen.writes.push('word');
          }
          try {
            if (table) table.fr = { empty: 'x' };
          } catch {
            seen.writes.push('language');
          }
          try {
            (holder as { table?: unknown }).table = {};
          } catch {
            seen.writes.push('own table');
          }
          try {
            Object.defineProperty(Object.getPrototypeOf(holder), 'table', { value: { de: { empty: 'gehackt' } } });
          } catch {
            seen.writes.push('getter');
          }
        }
        return real.mount(into, bridge, context);
      },
      unmount: (into) => real.unmount(into),
    };
  };

  it('a bundle that writes into the holder changes nothing for the other widget', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const seen: { holder?: unknown; writes: string[] } = { writes: [] };
    const root = rootOf(withCells([emptyPie(), gridCell()]), {
      widgetTexts: { de: GERMAN },
      entries: { ...WIDGET_ENTRIES, [`${ENTRY}grid.v1`]: writingEntryOf(seen) },
    });
    const { rerender } = render(view(root, DEMO_DASHBOARD_ID, 'en'));
    await waitFor(() => expect(allWords()).toContain('No data to show'), { timeout: 5000 });
    await waitFor(() => expect(drawn(1)).toBe(true), { timeout: 5000 });
    // The four writes all met the freeze: a word, a language, an own table on the holder, the getter of its class.
    expect(seen.writes).toEqual(['word', 'language', 'own table', 'getter']);
    rerender(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(allWords()).toContain(GERMAN.empty), { timeout: 5000 });
    // The pie, which wrote nothing, speaks the product's words in the new language too.
    expect(allWords()).toContain(GERMAN.empty);
    expect(allWords()).not.toContain('gehackt');
    // The checked table is frozen at every depth, the holder and the prototype of its class with it.
    const holder = seen.holder as { table: Record<string, unknown> };
    expect(Object.isFrozen(holder)).toBe(true);
    expect(Object.isFrozen(holder.table)).toBe(true);
    expect(Object.isFrozen(holder.table.de)).toBe(true);
    expect(Object.isFrozen((holder.table.de as Record<string, unknown>).grid)).toBe(true);
    root.dispose();
  }, 20_000);

  it('the freeze touches the copy alone: the product\'s table, its groups and its functions stay open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const dataOf = () => 'Data of Runs';
    const table = { de: { chart: GERMAN.chart, dataOf } };
    const got: unknown[] = [];
    const root = rootOf(withCells([untitledPie()]), {
      widgetTexts: table,
      entries: { ...WIDGET_ENTRIES, [`${ENTRY}pie_chart.v1`]: readingEntryOf(got) },
    });
    render(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(drawn(0)).toBe(true), { timeout: 5000 });
    await waitFor(() => expect(allWords()).toContain(GERMAN.chart), { timeout: 5000 });
    expect(Object.isFrozen(table)).toBe(false);
    expect(Object.isFrozen(table.de)).toBe(false);
    expect(Object.isFrozen(dataOf)).toBe(false);
    // The published copy keeps the product's own function object, unfrozen with the rest of the copy's leaves.
    const holder = got[0] as { table: Record<string, Record<string, unknown>> };
    expect(holder.table.de.dataOf).toBe(dataOf);
    expect(Object.isFrozen(holder.table.de.dataOf)).toBe(false);
    // The product changes its own table and publishes it again.
    table.de.chart = 'Tortendiagramm';
    root.publishWidgetTexts(table);
    await waitFor(() => expect(allWords()).toContain('Tortendiagramm'), { timeout: 5000 });
    root.dispose();
  }, 20_000);

  it('the root works on a copy: a change of the product\'s own object after the publication does not show', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const table = { de: GERMAN, fr: { empty: 'Pas de données', chart: 'Graphique' } };
    const root = rootOf(withCells([emptyPie()]), { widgetTexts: table });
    const { rerender } = render(view(root, DEMO_DASHBOARD_ID, 'de'));
    await waitFor(() => expect(allWords()).toContain(GERMAN.empty), { timeout: 5000 });
    table.fr.empty = 'changé';
    rerender(view(root, DEMO_DASHBOARD_ID, 'fr'));
    // The word published with the table is shown, not the one the product wrote into its own object after.
    await waitFor(() => expect(allWords()).toContain('Pas de données'), { timeout: 5000 });
    expect(allWords()).not.toContain('changé');
    root.dispose();
  }, 15_000);
});

describe('the accessible name of every widget through the root', () => {
  it.each([...NAMED, ...UNNAMED])('%s in a cell and in its larger view', async (type) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { widget } = cellOf(type);
    const cells = [{ size: 'large', widget: { ...widget, title: `Cell ${type}` }, larger_view: { ...widget, id: renumbered(widget.id, 1), title: `Larger ${type}` } }];
    const { container } = render(view(rootOf(withCells(cells)), DEMO_DASHBOARD_ID, 'en'));
    const named = (at: number, title: string) =>
      [...(shadows()[at]?.querySelectorAll('*') ?? [])].filter((node) => node.getAttribute('aria-label') === title).map((node) => node.getAttribute('role') ?? node.localName);
    const isNamed = NAMED.includes(type);
    await waitFor(() => expect(drawn(0)).toBe(true), { timeout: 5000 });
    if (isNamed) await waitFor(() => expect(named(0, `Cell ${type}`)).not.toEqual([]), { timeout: 5000 });
    fireEvent.click(within(container).getByRole('button', { name: /larger/ }));
    await waitFor(() => expect(drawn(1)).toBe(true), { timeout: 5000 });
    if (isNamed) await waitFor(() => expect(named(1, `Larger ${type}`)).not.toEqual([]), { timeout: 5000 });
    if (!isNamed) expect([named(0, `Cell ${type}`), named(1, `Larger ${type}`)]).toEqual([[], []]);
  }, 15_000);
});
