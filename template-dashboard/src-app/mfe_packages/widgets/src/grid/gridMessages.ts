import { useMemo } from 'react';
import type { DataGridMessagesOverride } from '@gears-frontx/ui-kit';

import type { WidgetTexts } from '../states';

/**
 * The words the kit's DataGrid draws or speaks, built from the widget's texts,
 * for the grid widget and the data view alike. The object keeps its identity
 * while `texts` keeps its own: a new identity makes the kit merge its messages
 * again and re-render every string it holds.
 *
 * The previous and next buttons of the pager are not in it. Their visible
 * words, "Previous" and "Next", come from the kit's pagination component and
 * cannot be replaced, and their spoken names must hold the visible ones, so
 * both stay the kit's English. The kit's spinner says "Loading" while a grid
 * or a data view loads, and the `messages` have no key for it, so that word
 * stays the kit's English too.
 */
export function useGridMessages(texts: WidgetTexts): DataGridMessagesOverride {
  return useMemo(
    () => ({
      order: { changeSorting: texts.grid.changeSorting },
      loadError: { headerDefault: texts.grid.loadError, bodyDefault: texts.grid.loadErrorBody },
      tableTree: { expand: texts.grid.expandRow, collapse: texts.grid.collapseRow },
      pagination: {
        ariaLabel: texts.pager.name,
        ariaLabelFor: texts.pager.nameFor,
        limitSelectorAriaLabel: texts.pager.pageSize,
        goToPage: texts.pager.goTo,
        pageInfo: texts.pager.position,
        pageInfoCompact: texts.pager.positionShort,
      },
    }),
    [texts],
  );
}
