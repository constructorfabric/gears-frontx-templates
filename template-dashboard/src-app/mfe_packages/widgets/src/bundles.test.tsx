import { render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { WidgetRenderer } from './lifecycle';
import { DEFAULT_WIDGET_TEXTS, type WidgetTexts } from './states';

/*
 * The hand-on of the texts: every bundle renderer takes `texts` from its context and hands it to the widget it
 * draws, so a word the widget draws comes from the table the context carries and never from the built-in English
 * while another table stands there. Each bundle is drawn through its own renderer with a table whose word in the
 * place the bundle shows carries a mark, and the mark must appear.
 */

const renderers = import.meta.glob<WidgetRenderer>('../bundles/*/lifecycle.tsx', { eager: true, import: 'render' });

/** The built-in words with a mark in the empty state, a chart's own name and a tone's name. */
const MARKED: WidgetTexts = {
  ...DEFAULT_WIDGET_TEXTS,
  empty: 'LEER-MARK',
  cannotBeShown: 'KAPUTT-MARK',
  chart: 'DIAGRAMM-MARK',
  feed: { ...DEFAULT_WIDGET_TEXTS.feed, tone: { ...DEFAULT_WIDGET_TEXTS.feed.tone, success: 'TON-MARK' } },
};

const context = { locale: 'de', texts: MARKED, container: null };

/** The payload of each bundle: one whose empty state shows, and one that draws, for the two bundles that name themselves. */
const PAYLOADS: Record<string, Record<string, unknown>> = {
  activity_feed: { render: {}, data: { items: [] } },
  cartesian_chart: { render: {}, data: { series: [] } },
  funnel_chart: { render: {}, data: { stages: [{ label: 'a', value: 1 }] } },
  grid: { render: { columns: [{ key: 'name', title: 'Name' }] }, data: { rows: [] } },
  heatmap: { render: {}, data: { rows: [] } },
  markdown_card: { render: { body: 'Text', tone: 'success' } },
  metric_card: { render: {}, data: { value: null } },
  pie_chart: { render: {}, data: { slices: [] } },
  progress_list_card: { render: {}, data: { rows: [] } },
  radar_chart: { render: {}, data: { points: ['Mon', 'Tue', 'Wed'].map((axis) => ({ axis, series: null, value: null })) } },
  radial_progress: { render: {}, data: { current: null, target: null } },
  ranked_list_card: { render: {}, data: { rows: [] } },
  summary_card: { render: {}, data: { rows: [] } },
  treemap_chart: { render: {}, data: { items: [{ label: 'a', value: 0, group: null }] } },
  waterfall_chart: { render: {}, data: { steps: [{ label: 'a', value: null }, { label: 'b', value: null }] } },
};

/** The mark each bundle must show, and the built-in word that must stay away in its place. */
const MARKS: Record<string, { mark: string; english: string }> = {
  activity_feed: { mark: 'LEER-MARK', english: 'No data to show' },
  cartesian_chart: { mark: 'LEER-MARK', english: 'No data to show' },
  funnel_chart: { mark: 'DIAGRAMM-MARK', english: 'Chart' },
  grid: { mark: 'LEER-MARK', english: 'No data to show' },
  heatmap: { mark: 'LEER-MARK', english: 'No data to show' },
  markdown_card: { mark: 'TON-MARK', english: 'Success' },
  metric_card: { mark: 'LEER-MARK', english: 'No data to show' },
  pie_chart: { mark: 'LEER-MARK', english: 'No data to show' },
  progress_list_card: { mark: 'LEER-MARK', english: 'No data to show' },
  radar_chart: { mark: 'LEER-MARK', english: 'No data to show' },
  radial_progress: { mark: 'LEER-MARK', english: 'No data to show' },
  ranked_list_card: { mark: 'LEER-MARK', english: 'No data to show' },
  summary_card: { mark: 'LEER-MARK', english: 'No data to show' },
  treemap_chart: { mark: 'LEER-MARK', english: 'No data to show' },
  waterfall_chart: { mark: 'LEER-MARK', english: 'No data to show' },
};

/** Everything a viewer reads or a screen reader speaks of a drawn widget: the text and the naming attributes. */
const spokenOf = (container: HTMLElement): string => {
  const named: string[] = [];
  container.querySelectorAll('*').forEach((element) => {
    for (const attribute of ['aria-label', 'aria-valuetext', 'title', 'placeholder']) {
      const value = element.getAttribute(attribute);
      if (value) named.push(value);
    }
  });
  return `${container.textContent} ${named.join(' ')}`;
};

describe('every bundle hands the texts on', () => {
  it('covers every bundle of the package', () => {
    expect(Object.keys(renderers).map((path) => path.split('/').at(-2)).sort()).toEqual(Object.keys(PAYLOADS).sort());
  });

  it.each(Object.keys(PAYLOADS).sort())('%s shows the marked word of the table its context carries', async (bundle) => {
    const draw = renderers[`../bundles/${bundle}/lifecycle.tsx`];
    expect(draw, `a renderer for ${bundle}`).toBeTruthy();
    const { container } = render(<>{draw(PAYLOADS[bundle] as never, context)}</>);
    const { mark, english } = MARKS[bundle];
    await waitFor(() => expect(spokenOf(container)).toContain(mark), { timeout: 2000 });
    expect(spokenOf(container)).not.toContain(english);
  });
});
