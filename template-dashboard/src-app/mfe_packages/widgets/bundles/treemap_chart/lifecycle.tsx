import { TreemapChart } from '../../src/chart/TreemapChart';
import { createWidgetLifecycle, type WidgetRenderer } from '../../src/lifecycle';

/** The `treemap_chart` widget bundle: one Module Federation remote that exposes this entry's lifecycle. */
export const render: WidgetRenderer = (payload, { locale, texts, container, pickMark }) => <TreemapChart payload={payload as never} locale={locale} texts={texts} container={container} pickMark={pickMark} />;

export default createWidgetLifecycle(render);
