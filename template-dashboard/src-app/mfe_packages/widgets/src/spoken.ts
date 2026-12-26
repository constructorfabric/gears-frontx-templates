import { ACTIVITY_FEED_SAMPLE, PROGRESS_LIST_CARD_SAMPLE, RANKED_LIST_CARD_SAMPLE } from './samples';

/*
 * Shared by the widget tests: the words a drawn widget shows or speaks, read the way a viewer or a screen reader
 * reads them, and one empty payload per data widget bundle. Nothing here ships: no module of the package imports
 * it, and the package root exports none of it.
 */

/** Everything a viewer reads or a screen reader speaks of a drawn widget: the text and the naming attributes. */
export const spokenOf = (container: HTMLElement): string => {
  const named: string[] = [];
  container.querySelectorAll('*').forEach((element) => {
    for (const attribute of ['aria-label', 'aria-valuetext', 'title', 'placeholder']) {
      const value = element.getAttribute(attribute);
      if (value) named.push(value);
    }
  });
  // The text nodes one by one, joined with a space: textContent runs neighbouring cells together, and a word that
  // ends where the next one begins never matches as a whole word.
  const words: string[] = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue?.trim();
    if (text) words.push(text);
  }
  return `${words.join(' ')} ${named.join(' ')}`;
};

/** One payload per data widget bundle whose data meets the widget's empty condition. */
export const EMPTY: Record<string, { render: object; data: object }> = {
  metric_card: { render: {}, data: { value: null } },
  summary_card: { render: {}, data: { rows: [] } },
  ranked_list_card: { render: RANKED_LIST_CARD_SAMPLE.render, data: { rows: [] } },
  progress_list_card: { render: PROGRESS_LIST_CARD_SAMPLE.render, data: { rows: [] } },
  radial_progress: { render: {}, data: { current: null, target: 10 } },
  grid: { render: { columns: [{ key: 'name', title: 'Name' }] }, data: { rows: [] } },
  cartesian_chart: { render: {}, data: { series: [] } },
  pie_chart: { render: {}, data: { slices: [] } },
  radar_chart: { render: {}, data: { points: ['Mon', 'Tue', 'Wed'].map((axis) => ({ axis, series: null, value: null })) } },
  treemap_chart: { render: {}, data: { items: [{ label: 'a', value: 0, group: null }] } },
  waterfall_chart: { render: {}, data: { steps: [{ label: 'a', value: null }, { label: 'b', value: null }] } },
  activity_feed: { render: ACTIVITY_FEED_SAMPLE.render, data: { items: [] } },
  funnel_chart: { render: {}, data: { stages: [{ label: 'a', value: null }] } },
  heatmap: { render: {}, data: { rows: [] } },
};
