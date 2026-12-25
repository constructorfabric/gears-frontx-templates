import { useEffect } from 'react';

/**
 * Marks the header of the column `columnId` names with `aria-sort`: the sorted column's direction, `none` on the
 * other sortable headers. The kit puts its column id on every header cell as `data-column-id`, in the grouped grid
 * too, where the members of a group stand in a second header row and the page does not draw the headers in column
 * order; the id names the header whatever the rows are, so no header is counted by name or by place. A header
 * without a sort button cannot be sorted and keeps the kit's own state. `root` comes from a callback ref, so a grid
 * that mounts after an empty or failed state is still seen. The grid draws its headers after its first load and
 * redraws them on its own, so a MutationObserver re-applies the state whenever they change.
 */
export function useAriaSort(root: HTMLElement | null, columnId: string | undefined, direction: 'asc' | 'desc' | undefined) {
  useEffect(() => {
    if (!root) return;
    const apply = () => {
      root.querySelectorAll<HTMLElement>('th[data-column-id]').forEach((header) => {
        if (!header.querySelector('button[aria-label]')) return;
        const value = header.dataset.columnId === columnId && direction !== undefined ? (direction === 'asc' ? 'ascending' : 'descending') : 'none';
        if (header.getAttribute('aria-sort') !== value) header.setAttribute('aria-sort', value);
      });
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-sort'] });
    return () => observer.disconnect();
  }, [root, columnId, direction]);
}
