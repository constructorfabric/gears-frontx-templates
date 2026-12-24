import { useEffect } from 'react';
import type { DataGridMessagesOverride } from '@gears-frontx/ui-kit';

/** The sentence the kit names each sortable header button with; the grids receive it as their `messages`. */
export const changeSorting = (column: string): string => `Change sorting of '${column}' column`;

/**
 * The grid messages that name the header buttons, handed to every `DataGrid`
 * this hook serves. One module constant, so its identity never changes between
 * draws: a new identity makes the kit merge its messages again and re-render
 * every string it holds.
 */
export const GRID_MESSAGES: DataGridMessagesOverride = { order: { changeSorting } };

/**
 * Marks the header whose button is named `sortedName` with `aria-sort`: the
 * sorted column's direction, `none` on the others; `occurrence` picks the
 * sorted one among headers that share their name. `root` comes from a callback
 * ref, so a grid that mounts after an empty or failed state is still seen. The
 * grid draws its headers after its first load and redraws them on its own, so a
 * MutationObserver re-applies the state whenever they change, including a
 * renamed header whose button keeps its node. The caller names the header with
 * the same `changeSorting` it gives the grid as its `messages`, so the kit's
 * sentence and the name matched here cannot drift apart.
 */
export function useAriaSort(root: HTMLElement | null, sortedName: string | undefined, direction: 'asc' | 'desc' | undefined, occurrence = 0) {
  useEffect(() => {
    if (!root) return;
    const apply = () => {
      // Headers follow column order, so among headers with the same name the sorted one is the occurrence-th.
      let seen = 0;
      root.querySelectorAll('th').forEach((header) => {
        const name = header.querySelector('button[aria-label]')?.getAttribute('aria-label');
        if (!name) return;
        const match = sortedName !== undefined && name === sortedName && seen++ === occurrence;
        const value = match && direction !== undefined ? (direction === 'asc' ? 'ascending' : 'descending') : 'none';
        if (header.getAttribute('aria-sort') !== value) header.setAttribute('aria-sort', value);
      });
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label'] });
    return () => observer.disconnect();
  }, [root, sortedName, direction, occurrence]);
}
