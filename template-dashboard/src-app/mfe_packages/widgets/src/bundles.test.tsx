import { render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { WidgetRenderer } from './lifecycle';
import { EMPTY, spokenOf } from './spoken';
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
  chart: 'DIAGRAMM-MARK',
  feed: { ...DEFAULT_WIDGET_TEXTS.feed, tone: { ...DEFAULT_WIDGET_TEXTS.feed.tone, success: 'TON-MARK' } },
};

const context = { locale: 'de', texts: MARKED, container: null };

/** The payload of each bundle: the empty payload of the shared module, the funnel drawn, and the toned markdown card. */
const PAYLOADS: Record<string, Record<string, unknown>> = {
  ...EMPTY,
  funnel_chart: { render: {}, data: { stages: [{ label: 'a', value: 1 }] } },
  markdown_card: { render: { body: 'Text', tone: 'success' } },
};

/** The mark of the bundles whose drawn word differs from the empty state's, and the built-in word that must stay away in its place. */
const MARKS: Record<string, { mark: string; english: string }> = {
  funnel_chart: { mark: 'DIAGRAMM-MARK', english: 'Chart' },
  markdown_card: { mark: 'TON-MARK', english: 'Success' },
};
const DEFAULT_MARK = { mark: 'LEER-MARK', english: 'No data to show' };

describe('every bundle hands the texts on', () => {
  it('covers every bundle of the package', () => {
    expect(Object.keys(renderers).map((path) => path.split('/').at(-2)).sort()).toEqual(Object.keys(PAYLOADS).sort());
  });

  it.each(Object.keys(PAYLOADS).sort())('%s shows the marked word of the table its context carries', async (bundle) => {
    const draw = renderers[`../bundles/${bundle}/lifecycle.tsx`];
    expect(draw, `a renderer for ${bundle}`).toBeTruthy();
    const { container } = render(<>{draw(PAYLOADS[bundle] as never, context)}</>);
    const { mark, english } = MARKS[bundle] ?? DEFAULT_MARK;
    await waitFor(() => expect(spokenOf(container)).toContain(mark), { timeout: 2000 });
    expect(spokenOf(container)).not.toContain(english);
  });
});
