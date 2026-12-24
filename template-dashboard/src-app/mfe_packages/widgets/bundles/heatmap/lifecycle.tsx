import { Heatmap } from '../../src/heatmap/Heatmap';
import { createWidgetLifecycle, type WidgetRenderer } from '../../src/lifecycle';

/** The `heatmap` widget bundle: one Module Federation remote that exposes this entry's lifecycle. */
export const render: WidgetRenderer = (payload, { locale, texts, container, pickMark }) => <Heatmap payload={payload as never} locale={locale} texts={texts} container={container} pickMark={pickMark} />;

export default createWidgetLifecycle(render);
