import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { DataGridMessagesOverride } from '@gears-frontx/ui-kit';

import { ActivityFeed } from './cards/ActivityFeed';
import { MetricCard } from './cards/MetricCard';
import { ProgressListCard } from './cards/ProgressListCard';
import { RadialProgress } from './cards/RadialProgress';
import { RankedListCard } from './cards/RankedListCard';
import { CartesianChart } from './chart/CartesianChart';
import { DataView } from './chart/DataView';
import { FunnelChart } from './chart/FunnelChart';
import { PieChart } from './chart/PieChart';
import { RadarChart } from './chart/RadarChart';
import { TreemapChart } from './chart/TreemapChart';
import { WaterfallChart } from './chart/WaterfallChart';
import { GridWidget } from './grid/GridWidget';
import { useGridMessages } from './grid/gridMessages';
import { Heatmap } from './heatmap/Heatmap';
import { MarkdownCard } from './markdown/MarkdownCard';
import { HEATMAP_SAMPLE } from './samples';
import { spokenOf } from './spoken';
import { DEFAULT_WIDGET_TEXTS, type WidgetTexts } from './states';

/**
 * A whole texts object in one other language, made up for this test and used
 * nowhere else: every widget drawn with it must show and speak no English word
 * of its own. The words the kit's pager cannot replace ("Previous", "Next",
 * and their spoken names) stay English on purpose.
 */
const german: WidgetTexts = {
  empty: 'Keine Daten vorhanden',
  cannotBeShown: 'Dieses Widget kann nicht gezeigt werden',
  showData: 'Daten zeigen',
  showChart: 'Diagramm zeigen',
  dataOf: (title) => `Daten von ${title}`,
  rowMeaning: { success: 'Erfolg', warning: 'Warnung', error: 'Fehler', info: 'Hinweis' },
  chart: 'Diagramm',
  table: 'Tabelle',
  columns: { series: 'Reihe', x: 'Stunde', y: 'Tag', label: 'Name', value: 'Wert', size: 'Groesse' },
  trend: { up: 'steigend', down: 'fallend', flat: 'gleich' },
  ranked: { value: 'Wert', secondary: 'Zweitwert' },
  progress: { reached: (current, target) => `${current} von ${target}`, goal: 'Ziel', goalOutside: 'ausserhalb der Leiste' },
  radial: { name: 'Fortschritt', reached: (current, target) => `${current} von ${target}`, goal: 'Ziel', overTarget: 'ueber dem Ziel', goalOutside: 'ausserhalb des Rings' },
  metric: { reference: 'Vergleich', difference: (reference) => `Abstand zu ${reference}`, points: (points) => `${points} Pp.`, pointsSpoken: (points) => `${points} Prozentpunkte` },
  pie: { total: 'Summe' },
  funnel: { conversion: 'Umwandlung', ofPrevious: (share) => `${share} der vorigen Stufe` },
  radar: { axis: 'Achse' },
  treemap: {
    group: 'Gruppe',
    share: 'Anteil',
    other: 'Rest',
    ofTotal: (share) => `${share} von der Gesamtmenge`,
    // The raw count picks the plural form; the count as written stands beside it.
    belowZero: (count, shown) => (count === 1 ? `Einer unter null fehlt (${count}, ${shown})` : `${count} Stueck unter null fehlen (${shown})`),
  },
  waterfall: { change: 'Aenderung', running: 'Laufende Summe', increase: 'Mehr', decrease: 'Weniger', total: 'Summe' },
  feed: { name: 'Aktivitaet', showMore: 'Mehr zeigen', tone: { neutral: 'Ohne', success: 'Erfolg', warning: 'Warnung', danger: 'Fehler', info: 'Hinweis' } },
  link: { newTab: 'oeffnet in einem neuen Tab' },
  grid: {
    search: 'Tabelle durchsuchen',
    searchPartial: 'Nur geladene Zeilen durchsuchen',
    noMatch: 'Keine Zeile passt',
    partial: ({ shown, total, shownCount, totalCount }) => `Geladene ${shownCount} roh von ${totalCount} (${shown} von ${total})`,
    sparkline: ({ first, last, min, max }) => `Erster ${first}, letzter ${last}, tiefster ${min}, hoechster ${max}`,
    changeSorting: (column) => `Sortierung von '${column}' aendern`,
    expandRow: 'Zeile aufklappen',
    collapseRow: 'Zeile zuklappen',
    loadError: 'Etwas ging schief',
    loadErrorBody: 'Beim Laden trat ein Fehler auf',
  },
  pager: {
    name: 'Seitennavigation',
    nameFor: (grid) => `${grid}: Seiten`,
    pageSize: 'Zeilen pro Seite',
    goTo: (page) => `Zu Seite ${page}`,
    position: (page, pages, rows) => `Seite ${page} von ${pages} (${rows} ${rows === 1 ? 'Zeile' : 'Zeilen'})`,
    positionShort: (page, pages) => `Seite ${page} von ${pages}`,
  },
};

/** The English words of the built-in table, as whole words, that no German widget may show or speak: every string of
 * the built-in table, and for its functions the fixed words around the parts they fill, each with the key it serves. */
const fixedWords = (part: unknown): string[] => {
  if (typeof part === 'string') return [part];
  if (typeof part !== 'object' || part === null || Array.isArray(part)) return [];
  return Object.values(part).flatMap(fixedWords);
};

/** Words of the built-in table that the drawn payloads carry on their own, so a match would say nothing of the texts. */
const DRAWN = new Set(['x']); // columns.x: the kit's progress bar draws a visually hidden x of its own beside the reached share.

const FUNCTION_WORDS = [
  'Data of', // dataOf
  'of', // progress.reached, radial.reached, grid.partial
  'Difference from', // metric.difference
  'pp', // metric.points
  'percentage points', // metric.pointsSpoken
  'of the previous stage', // funnel.ofPrevious
  'of the total', // treemap.ofTotal
  'item below 0', 'items below 0', 'is not shown', 'are not shown', // treemap.belowZero
  'Loaded', 'rows', // grid.partial
  'First', 'last', 'lowest', 'highest', // grid.sparkline
  'Change sorting of', 'column', // grid.changeSorting
  'pagination', // pager.nameFor
  'Go to page', // pager.goTo
  'Page', 'item', 'items', // pager.position, pager.positionShort
];

const ENGLISH: RegExp[] = [...new Set([...fixedWords(DEFAULT_WIDGET_TEXTS), ...FUNCTION_WORDS])].filter((words) => !DRAWN.has(words)).map((words) => new RegExp(`\\b${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`));

const expectNoEnglish = (container: HTMLElement) => {
  const spoken = spokenOf(container);
  for (const word of ENGLISH) expect(spoken, `English word ${word} in: ${spoken.slice(0, 400)}`).not.toMatch(word);
};

describe('a whole German texts object', () => {
  it('leaves the metric_card no English word', () => {
    const { container } = render(
      <MetricCard
        payload={{ render: {}, data: { value: 110, previous_value: 100, reference_value: 100 }, value_format: { value_type: 'number' } }}
        locale="de"
        texts={german}
      />,
    );
    expect(screen.getByRole('img', { name: 'steigend' })).toBeTruthy();
    expect(container.textContent).toContain('Abstand zu Vergleich: +10');
    expectNoEnglish(container);
  });

  it('leaves the ranked_list_card no English word', () => {
    const { container } = render(
      <RankedListCard payload={{ render: {}, data: { rows: [{ label: 'eins', value: 5, secondary: 3 }] } }} locale="de" texts={german} />,
    );
    expect(container.textContent).toContain('Zweitwert');
    expectNoEnglish(container);
  });

  it('leaves the progress_list_card no English word', () => {
    const { container } = render(
      <ProgressListCard payload={{ render: {}, data: { rows: [{ label: 'Bau', current: 118, target: 120, goal: 130 }] } }} locale="de" texts={german} />,
    );
    expect(container.textContent).toContain('118 von 120');
    expect(screen.getByRole('progressbar', { name: 'Bau' }).getAttribute('aria-valuetext')).toContain('Ziel: 130, ausserhalb der Leiste');
    expectNoEnglish(container);
  });

  it('leaves the radial_progress no English word', () => {
    const { container } = render(
      <RadialProgress payload={{ render: {}, data: { current: 30, target: 10, goal: 20 }, value_format: { value_type: 'number' } }} locale="de" texts={german} />,
    );
    const ring = screen.getByRole('progressbar', { name: 'Fortschritt' });
    // The German locale writes a space before the percent sign; it is not always the same kind of space.
    expect(ring.getAttribute('aria-valuetext')).toMatch(/^300\s?%, 30 von 10, ueber dem Ziel, Ziel: 20, ausserhalb des Rings$/);
    expectNoEnglish(container);
  });

  it('leaves the activity_feed no English word', () => {
    const items = Array.from({ length: 12 }, (_, index) => ({ time: '2026-11-04T09:24:00Z', title: `Vorgang ${index + 1}`, text: 'Notiz', tone: 'info' as const }));
    const { container } = render(<ActivityFeed payload={{ render: {}, data: { items } }} locale="de" texts={german} />);
    expect(screen.getByRole('list', { name: 'Aktivitaet' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mehr zeigen' })).toBeTruthy();
    expectNoEnglish(container);
  });

  it('leaves the markdown_card no English word', () => {
    const { container } = render(<MarkdownCard payload={{ render: { body: 'Lieferzahlen **dieser Woche**', tone: 'success' } }} locale="de" texts={german} />);
    expect(container.textContent).toContain('Lieferzahlen');
    // The toned card speaks the tone's name from the table, here the German one.
    expect(container.textContent).toContain('Erfolg');
    expectNoEnglish(container);
  });

  it('leaves the cartesian_chart no English word', () => {
    const { container } = render(
      <CartesianChart payload={{ render: {}, data: { series: [{ name: 'Commits', points: [{ x: 'Mo', y: 3 }] }] } }} locale="de" texts={german} />,
    );
    expect(screen.getByRole('figure', { name: 'Diagramm' })).toBeTruthy();
    expectNoEnglish(container);
  });

  it('leaves the pie_chart no English word', () => {
    const { container } = render(
      <PieChart payload={{ render: {}, data: { slices: [{ label: 'Bestanden', value: 3 }, { label: 'Offen', value: 1 }] } }} locale="de" texts={german} />,
    );
    expect(screen.getByRole('figure', { name: 'Diagramm' })).toBeTruthy();
    expectNoEnglish(container);
  });

  it('leaves the radar_chart no English word', () => {
    const { container } = render(
      <RadarChart
        payload={{ render: {}, data: { points: [{ axis: 'Mo', series: null, value: 1 }, { axis: 'Di', series: null, value: 2 }, { axis: 'Mi', series: null, value: 3 }] } }}
        locale="de"
        texts={german}
      />,
    );
    expect(screen.getByRole('figure', { name: 'Diagramm' })).toBeTruthy();
    expectNoEnglish(container);
  });

  it('leaves the treemap_chart no English word', () => {
    const { container } = render(
      <TreemapChart
        payload={{ render: { show_share: true }, data: { items: [{ label: 'a', value: 3, group: 'Web' }, { label: 'b', value: 1, group: null }] } }}
        locale="de"
        texts={german}
      />,
    );
    expect(screen.getByRole('figure', { name: 'Diagramm' })).toBeTruthy();
    expect(container.textContent).toContain('Rest');
    expect(container.querySelector('[role="img"], button')?.getAttribute('aria-label')).toContain('von der Gesamtmenge');
    expectNoEnglish(container);
  });

  it('leaves the waterfall_chart no English word', () => {
    const { container } = render(
      <WaterfallChart
        payload={{ render: {}, data: { steps: [{ label: 'Start', value: 10, kind: 'total' }, { label: 'Auf', value: 4 }, { label: 'Ende', value: 14, kind: 'total' }] } }}
        locale="de"
        texts={german}
      />,
    );
    expect(screen.getByRole('figure', { name: 'Diagramm' })).toBeTruthy();
    expect(container.textContent).toContain('Laufende Summe');
    expectNoEnglish(container);
  });

  it('leaves the funnel_chart no English word', () => {
    const { container } = render(
      <FunnelChart payload={{ render: {}, data: { stages: [{ label: 'Offen', value: 200 }, { label: 'Review', value: 150 }] } }} locale="de" texts={german} />,
    );
    expect(screen.getByRole('figure', { name: 'Diagramm' })).toBeTruthy();
    expect(container.querySelector('[data-stage="1"]')?.getAttribute('title')).toMatch(/^Review: 150, 75\s?% der vorigen Stufe$/);
    expectNoEnglish(container);
  });

  it('leaves the heatmap no English word', () => {
    const { container } = render(<Heatmap payload={HEATMAP_SAMPLE} locale="de" texts={german} />);
    expect(screen.getByRole('figure', { name: 'Diagramm' })).toBeTruthy();
    expectNoEnglish(container);
  });

  it('gives the grid no English word of its own, the kit words included', async () => {
    const user = userEvent.setup();
    const rows = Array.from({ length: 5 }, (_, index) => [`Zeile ${index + 1}`, index + 1, index % 2 === 0 ? 'success' : 'warning']);
    const { container } = render(
      <GridWidget
        payload={{
          render: { columns: [{ key: 'name', title: 'Name' }, { key: 'count', title: 'Zahl', align: 'end' }, { key: 'state', title: 'Status' }], page_sizes: [2, 5], search: true, row_color: 'state' },
          data: { rows, total_rows: 1200 },
        }}
        label="Laeufe"
        locale="de"
        texts={german}
      />,
    );
    expect(await screen.findByText('Zeile 1')).toBeTruthy();
    // The coloured rows speak their colour's name from the table, here the German ones.
    expect(container.textContent).toContain('Erfolg');
    expect(container.textContent).toContain('Warnung');
    // The region keeps the German table name when the cell gives none, the search box the German loaded-rows name beside the note.
    expect(screen.getByRole('region', { name: 'Laeufe' })).toBeTruthy();
    const box = screen.getByRole('searchbox', { name: 'Nur geladene Zeilen durchsuchen' });
    // The note takes the raw numbers and the ones written for the language.
    expect(screen.getByText('Geladene 5 roh von 1200 (5 von 1.200)')).toBeTruthy();
    // The pager: its nav carries the German name, its picker and page buttons too, and its line the German count.
    expect(screen.getByRole('navigation', { name: 'Laeufe: Seiten' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Zeilen pro Seite' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zu Seite 2' })).toBeTruthy();
    expect(screen.getByText('Seite 1 von 3 (5 Zeilen)')).toBeTruthy();
    // The previous and next buttons stay the kit's English, spoken as they are written.
    const previous = container.querySelector('[aria-label="Previous page"]')!;
    const next = container.querySelector('[aria-label="Next page"]')!;
    expect(previous).toBeTruthy();
    expect(next).toBeTruthy();
    expect(previous.textContent).toBe('Previous');
    expect(next.textContent).toBe('Next');
    // The header button is named by the German sentence, and the sorted header carries the right aria-sort.
    const sortButton = screen.getAllByRole('button', { name: "Sortierung von 'Name' aendern" })[0];
    expect(sortButton.getAttribute('aria-label')).toBe("Sortierung von 'Name' aendern");
    await user.click(sortButton);
    const header = sortButton.closest('th');
    await vi.waitFor(() => expect(header!.getAttribute('aria-sort')).toBe('descending'));
    // A search that keeps no row says so in German.
    await user.type(box, 'nirgends');
    expect(await screen.findByText('Keine Zeile passt')).toBeTruthy();
    expectNoEnglish(container);
  });

  it('gives the data view the German kit words too', async () => {
    const user = userEvent.setup();
    render(<DataView table={{ columns: ['Tag', 'Bestellungen'], rows: [['Mo', 2], ['Di', 1]] }} label="Daten von Bestellungen" format={(value) => (value === null ? '' : String(value))} locale="de" texts={german} />);
    const region = await screen.findByRole('region', { name: 'Daten von Bestellungen' });
    await within(region).findByText('Mo');
    // The row toggle speaks German; every data row carries one.
    expect(within(region).getAllByRole('button', { name: 'Zeile aufklappen' }).length).toBeGreaterThanOrEqual(1);
    // An opened row is closed by the button the German words name too.
    await user.click(within(region).getAllByRole('button', { name: 'Zeile aufklappen' })[0]);
    expect(within(region).getByRole('button', { name: 'Zeile zuklappen' })).toBeTruthy();
    // The header button is named by the German sentence, and the sorted header carries the right aria-sort.
    const sortButton = within(region).getByRole('button', { name: "Sortierung von 'Bestellungen' aendern" });
    await user.click(sortButton);
    await vi.waitFor(() => expect(sortButton.closest('th')!.getAttribute('aria-sort')).toBe('descending'));
  });

  it('hands the raw count to belowZero and the written count beside it', () => {
    // 1,234 items below 0: written for the language the count is 1.234, raw it is 1234. The note stands under the
    // treemap and in the text alternative, so it is drawn twice.
    const items = [{ label: 'gut', value: 3, group: null }, ...Array.from({ length: 1234 }, (_, index) => ({ label: `x${index}`, value: -1, group: null }))];
    const { container } = render(<TreemapChart payload={{ render: {}, data: { items } }} locale="de" texts={german} />);
    const notes = screen.getAllByText('1234 Stueck unter null fehlen (1.234)');
    expect(notes.length).toBeGreaterThanOrEqual(1);
    expect(container.textContent).not.toContain('1.234 Stueck');
  });
});

/** Records every messages object the helper built, so its identity is read across redraws. */
function MessagesProbe({ texts, onMessages }: { texts: WidgetTexts; onMessages: (messages: DataGridMessagesOverride) => void }) {
  const messages = useGridMessages(texts);
  useEffect(() => onMessages(messages), [messages, onMessages]);
  return null;
}

describe('the kit messages built from the texts', () => {
  it('keeps their identity over a redraw with the same texts, and rebuilds them for a new one', () => {
    const onMessages = vi.fn();
    const { rerender } = render(<MessagesProbe texts={german} onMessages={onMessages} />);
    expect(onMessages).toHaveBeenCalledTimes(1);
    rerender(<MessagesProbe texts={german} onMessages={onMessages} />);
    expect(onMessages).toHaveBeenCalledTimes(1);
    const other: WidgetTexts = { ...german, grid: { ...german.grid, changeSorting: (column) => `Neu '${column}'` } };
    rerender(<MessagesProbe texts={other} onMessages={onMessages} />);
    expect(onMessages).toHaveBeenCalledTimes(2);
    const [first, second] = onMessages.mock.calls.map((call) => call[0] as DataGridMessagesOverride);
    expect(second).not.toBe(first);
    expect(second.order!.changeSorting!('Name')).toBe("Neu 'Name'");
  });

  it('leaves out the previous and next buttons of the pager', () => {
    const onMessages = vi.fn();
    render(<MessagesProbe texts={DEFAULT_WIDGET_TEXTS} onMessages={onMessages} />);
    const messages = onMessages.mock.calls[0][0] as DataGridMessagesOverride;
    expect(messages.pagination!.previousPage).toBeUndefined();
    expect(messages.pagination!.nextPage).toBeUndefined();
    expect(messages.pagination!.pageInfo!(1, 67, 200)).toBe('Page 1 of 67 (200 items)');
    expect(messages.pagination!.pageInfo!(1, 1, 1)).toBe('Page 1 of 1 (1 item)');
  });
});
