import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { CellFrame, DEFAULT_FRAME_TEXTS, type CellAction, type CellState, type LargerView } from './CellFrame';

/**
 * A ResizeObserver stub that keeps every live observer in a set, records what each one watches, and fires its callback
 * as an element is observed; `resize()` fires them all again, as a resize of the cell would, and `resize(target)`
 * fires only the observers that watch that element, as a resize of that element alone would. jsdom lays nothing out,
 * so the observers only carry the changes the tests spy on the measures of.
 */
const liveObservers = () => {
  const live = new Set<RecordingObserver>();
  class RecordingObserver {
    readonly callback: ResizeObserverCallback;
    // The elements this observer watches: a resize of one of them is a change this observer reports.
    readonly targets = new Set<Element>();
    // One fire of its own per observer, so a resize reaches every observed element at once.
    readonly fire = () => this.callback([], this as unknown as ResizeObserver);
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe(target: Element) {
      this.targets.add(target);
      live.add(this);
      this.fire();
    }
    unobserve(target: Element) {
      this.targets.delete(target);
    }
    disconnect() {
      live.delete(this);
    }
  }
  vi.stubGlobal('ResizeObserver', RecordingObserver);
  return {
    live,
    resize: (target?: Element) =>
      act(() =>
        [...live].forEach((observer) => {
          if (target && !observer.targets.has(target)) return;
          observer.fire();
        }),
      ),
  };
};

/**
 * The rules of a css module beside this test whose selector list names the given selector, read as text: jsdom applies
 * no stylesheet, so a layout rule the behaviour rests on is pinned by reading the file it is written in. A file URL
 * from a variable: Vite rewrites `new URL(path, import.meta.url)` written in place into a URL of its server.
 */
const rulesOf = async (file: string, selector: string) => {
  const here = import.meta.url;
  const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as { readFileSync(path: URL, encoding: 'utf8'): string };
  const css = fs.readFileSync(new URL(`./${file}`, here), 'utf8');
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}')
    .map((block) => {
      const at = block.indexOf('{');
      return at < 0 ? null : { selector: block.slice(0, at).trim(), body: block.slice(at + 1) };
    })
    .filter((rule): rule is { selector: string; body: string } => rule !== null && rule.selector !== '')
    .filter((rule) => rule.selector.split(',').map((part) => part.trim()).includes(selector));
};

describe('CellFrame', () => {
  it('announces the loader as a status and marks the cell busy', () => {
    const { container } = render(<CellFrame title="Orders" state="loading" />);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('shows the cannot-be-shown text with its own wording', () => {
    render(<CellFrame title="Orders" state="cannot-be-shown" />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the widget with the title and no larger-view button when the cell has no larger view', () => {
    render(
      <CellFrame title="Orders" state="shown">
        <p>chart</p>
      </CellFrame>,
    );
    expect(screen.getByText('Orders')).toBeTruthy();
    expect(screen.getByText('chart')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens the larger view as a dialog named by its title and returns focus to its button on close', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'shown', content: <p>large chart</p>, onOpenChange }}>
        <p>chart</p>
      </CellFrame>,
    );
    const button = screen.getByRole('button', { name: 'Open Orders larger' });
    await user.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.textContent).toContain('large chart');
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(document.activeElement).toBe(button);
  });

  it('closes the larger view with its close button', async () => {
    const user = userEvent.setup();
    render(<CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'shown', content: <p>large chart</p> }} />);
    const button = screen.getByRole('button', { name: 'Open Orders larger' });
    await user.click(button);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('shows a short description under the title as one plain line, with no button and no title attribute', () => {
    const line = 'Merged into the default branch, last 7 days';
    render(<CellFrame title="Orders" description={line} state="shown" />);
    const description = screen.getByText(line);
    expect(description.hasAttribute('title')).toBe(false);
    expect(description.previousElementSibling?.textContent).toBe('Orders');
    expect(description.className).toContain('descriptionLine');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(line).closest('button')).toBeNull();
    expect(screen.queryByText(line, { selector: 'span' })).toBeNull();
  });

  it('makes a line description its two lines cut a collapsed button that click, Enter and Space toggle, with the whole text in the DOM', async () => {
    const user = userEvent.setup();
    const line = 'Merge commits are left out, and a repository counts from its first sync';
    // jsdom lays nothing out: a cut text is one whose content is taller than its box, as the badge measures its width.
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      render(<CellFrame title="Orders" description={line} state="shown" />);
      const toggle = screen.getByRole('button', { name: line, expanded: false });
      expect(toggle.className).toContain('descriptionLine');
      expect(toggle.hasAttribute('title')).toBe(false);
      await user.tab();
      expect(document.activeElement).toBe(toggle);
      await user.keyboard('{Enter}');
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(screen.getByText(line)).toBe(toggle);
      await user.keyboard(' ');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      await user.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      await user.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('measures a changed description afresh: a short one leaves no button and a long one starts collapsed', () => {
    // jsdom lays nothing out: a cut text is one whose content is taller than its box, and the spy judges by the text.
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return (this.textContent ?? '').length > 20 ? 60 : 40;
    });
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      const { rerender } = render(<CellFrame title="Orders" description={long} state="shown" />);
      fireEvent.click(screen.getByRole('button', { name: long, expanded: false }));
      expect(screen.getByRole('button', { name: long, expanded: true })).toBeTruthy();
      // A short text the line fits takes its plain look back, with no button left from the expanded one.
      rerender(<CellFrame title="Orders" description="Merged, last 7 days" state="shown" />);
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByText('Merged, last 7 days')).toBeTruthy();
      // A long text again starts collapsed, not already expanded.
      rerender(<CellFrame title="Orders" description={long} state="shown" />);
      expect(screen.getByRole('button', { name: long, expanded: false })).toBeTruthy();
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('toggles once per key press, not on the keydowns an auto-repeat fires', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={long} state="shown" />);
      const toggle = screen.getByRole('button', { name: long, expanded: false });
      fireEvent.keyDown(toggle, { key: 'Enter', repeat: true });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      fireEvent.keyDown(toggle, { key: 'Enter' });
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('does not toggle on the click a drag that selected part of the text ends in, and toggles on a plain click', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={long} state="shown" />);
      const toggle = screen.getByRole('button', { name: long, expanded: false });
      // A drag that started on the line leaves part of its text selected, and the click that ends the drag lands on it.
      const node = toggle.firstChild!;
      const selection = document.getSelection()!;
      fireEvent.mouseDown(toggle);
      selection.setBaseAndExtent(node, 2, node, 20);
      expect(selection.isCollapsed).toBe(false);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      // A click with no selection of the line's text still toggles.
      selection.removeAllRanges();
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('toggles on a click with no press while part of the text is selected, as a screen reader activates the line', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={long} state="shown" />);
      const toggle = screen.getByRole('button', { name: long, expanded: false });
      const node = toggle.firstChild!;
      // A drag selected part of the text earlier; a screen reader then fires a click with no mousedown.
      document.getSelection()!.setBaseAndExtent(node, 2, node, 20);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    } finally {
      document.getSelection()?.removeAllRanges();
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('toggles on a click inside text selected before the press, and not on the click that ends a fresh drag', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={long} state="shown" />);
      const toggle = screen.getByRole('button', { name: long, expanded: false });
      const node = toggle.firstChild!;
      const selection = document.getSelection()!;
      // A drag selected part of the text earlier; the viewer then presses and releases inside it without moving, and
      // the browser fires the click before it clears that selection.
      selection.setBaseAndExtent(node, 2, node, 20);
      fireEvent.mouseDown(toggle);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      // A fresh drag: nothing on the line at the press, the dragged text at the click.
      selection.removeAllRanges();
      fireEvent.mouseDown(toggle);
      selection.setBaseAndExtent(node, 4, node, 12);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      // A plain press and release with nothing selected.
      selection.removeAllRanges();
      fireEvent.mouseDown(toggle);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('does not toggle on the click that ends a drag replacing an earlier selection in the same text node', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={long} state="shown" />);
      const toggle = screen.getByRole('button', { name: long, expanded: false });
      const node = toggle.firstChild!;
      const selection = document.getSelection()!;
      // Part of the text was selected at the press; the drag selects other text of the same node before the click.
      selection.setBaseAndExtent(node, 2, node, 20);
      fireEvent.mouseDown(toggle);
      selection.setBaseAndExtent(node, 30, node, 45);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    } finally {
      document.getSelection()?.removeAllRanges();
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('keeps the press through a release on the line until its click, and forgets it on a release outside', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={long} state="shown" />);
      const toggle = screen.getByRole('button', { name: long, expanded: false });
      const node = toggle.firstChild!;
      const selection = document.getSelection()!;
      // A drag in the browser's order: the press, the release on the line's own text, the click.
      fireEvent.mouseDown(toggle);
      selection.setBaseAndExtent(node, 2, node, 20);
      fireEvent.mouseUp(node);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      // Another drag, released outside the line: the next click has no press and toggles.
      fireEvent.mouseDown(toggle);
      selection.setBaseAndExtent(node, 4, node, 12);
      fireEvent.mouseUp(document.body);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      document.getSelection()?.removeAllRanges();
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('toggles on a click with no press after a right press and release on the line that selected a word', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={long} state="shown" />);
      const toggle = screen.getByRole('button', { name: long, expanded: false });
      const node = toggle.firstChild!;
      // A right click brings no click, and some systems select the word under it.
      fireEvent.mouseDown(toggle, { button: 2 });
      document.getSelection()!.setBaseAndExtent(node, 0, node, 5);
      fireEvent.contextMenu(toggle, { button: 2 });
      fireEvent.mouseUp(toggle, { button: 2 });
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      // A right press also replaces an earlier press whose release was lost.
      fireEvent.mouseDown(toggle);
      fireEvent.mouseDown(toggle, { button: 2 });
      document.getSelection()!.setBaseAndExtent(node, 6, node, 13);
      fireEvent.mouseUp(toggle, { button: 2 });
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    } finally {
      document.getSelection()?.removeAllRanges();
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('hears the release on the line and the one outside it in a page that stops mouseup from bubbling', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      const page = document.body.appendChild(document.createElement('div'));
      const beside = page.appendChild(document.createElement('p'));
      const container = page.appendChild(document.createElement('div'));
      onTestFinished(() => page.remove());
      render(<CellFrame title="Orders" description={long} state="shown" />, { container });
      const toggle = within(container).getByRole('button', { name: long, expanded: false });
      // One stops the release on the line below React's own listener, the other a release anywhere in the page.
      for (const part of [toggle.parentElement!, page]) part.addEventListener('mouseup', (event) => event.stopPropagation());
      const node = toggle.firstChild!;
      const selection = document.getSelection()!;
      fireEvent.mouseDown(toggle);
      selection.setBaseAndExtent(node, 2, node, 20);
      fireEvent.mouseUp(toggle);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      fireEvent.mouseDown(toggle);
      selection.setBaseAndExtent(node, 4, node, 12);
      fireEvent.mouseUp(beside);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      document.getSelection()?.removeAllRanges();
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it.each(['open', 'closed'] as const)('tells a release on the line from one beside it inside a shadow root (%s)', (mode) => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      const host = document.body.appendChild(document.createElement('div'));
      onTestFinished(() => host.remove());
      const shadow = host.attachShadow({ mode });
      const container = shadow.appendChild(document.createElement('div'));
      render(<CellFrame title="Orders" description={long} state="shown" />, { container });
      const toggle = within(container).getByRole('button', { name: long, expanded: false });
      const node = toggle.firstChild!;
      // jsdom has no ShadowRoot.getSelection: this one stands in for Chromium's, with the text up to `end` selected.
      let end = 0;
      Object.defineProperty(shadow, 'getSelection', {
        configurable: true,
        value: () => ({ isCollapsed: end === 0, anchorNode: node, anchorOffset: 0, focusNode: node, focusOffset: end }),
      });
      // The document sees both releases retargeted to the host, and in a closed root their path leaves the line out.
      fireEvent.mouseDown(toggle);
      end = 20;
      fireEvent.mouseUp(toggle);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      fireEvent.mouseDown(toggle);
      end = 12;
      fireEvent.mouseUp(within(container).getByText('Orders'));
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      document.getSelection()?.removeAllRanges();
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('listens for the release once however many presses are lost, and not after an unmount between press and release', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      const added = vi.spyOn(document, 'addEventListener');
      const removed = vi.spyOn(document, 'removeEventListener');
      onTestFinished(() => {
        added.mockRestore();
        removed.mockRestore();
      });
      const releases = (spy: typeof added | typeof removed) => spy.mock.calls.filter(([type]) => type === 'mouseup');
      const { unmount } = render(<CellFrame title="Orders" description={long} state="shown" />);
      const toggle = screen.getByRole('button', { name: long, expanded: false });
      fireEvent.mouseDown(toggle);
      fireEvent.mouseDown(toggle);
      fireEvent.mouseDown(toggle);
      expect(releases(added)).toHaveLength(1);
      unmount();
      expect(releases(removed)).toEqual(releases(added));
    } finally {
      document.getSelection()?.removeAllRanges();
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('reads the selection of a drag inside a shadow root from that root, not from the retargeted document', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    const host = document.body.appendChild(document.createElement('div'));
    onTestFinished(() => host.remove());
    try {
      const shadow = host.attachShadow({ mode: 'open' });
      const container = shadow.appendChild(document.createElement('div'));
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={long} state="shown" />, { container });
      const toggle = within(container).getByRole('button', { name: long, expanded: false });
      const node = toggle.firstChild!;
      // jsdom keeps no selection inside a shadow root and has no ShadowRoot.getSelection: the two answers stand in for
      // Chromium's, where the root's own selection holds the dragged text and the document's is retargeted to the host.
      const selected = { isCollapsed: false, anchorNode: node, focusNode: node };
      let dragged = false;
      Object.defineProperty(shadow, 'getSelection', { configurable: true, value: () => (dragged ? selected : { isCollapsed: true, anchorNode: null, focusNode: null }) });
      const retargeted = vi
        .spyOn(document, 'getSelection')
        .mockImplementation(() => (dragged ? { isCollapsed: false, anchorNode: host, focusNode: host } : { isCollapsed: true, anchorNode: null, focusNode: null }) as unknown as Selection);
      onTestFinished(() => retargeted.mockRestore());
      fireEvent.mouseDown(toggle);
      dragged = true;
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      // A plain click inside the shadow root still toggles.
      dragged = false;
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  // WebKit has no ShadowRoot.getSelection, and after a drag inside a shadow root the document's selection is collapsed
  // by the time the click fires; its composed ranges, asked with that root, still hold the dragged text.
  // takes says which call form getComposedRanges accepts: Safari 17 takes the shadow roots only as arguments.
  const webkitShadow = (
    pick: (line: Node, title: Node) => { start: Node; end: Node } | null,
    takes: 'options' | 'arguments' | 'neither' = 'options',
  ) => {
    const host = document.body.appendChild(document.createElement('div'));
    onTestFinished(() => host.remove());
    const shadow = host.attachShadow({ mode: 'open' });
    expect('getSelection' in shadow).toBe(false);
    const container = shadow.appendChild(document.createElement('div'));
    const long = 'Merge commits are left out, and a repository counts from its first sync';
    render(<CellFrame title="Orders" description={long} state="shown" />, { container });
    const toggle = within(container).getByRole('button', { name: long, expanded: false });
    const title = within(container).getByText('Orders').firstChild!;
    const state = { range: pick(toggle.firstChild!, title) };
    const asked: unknown[] = [];
    const collapsed = {
      isCollapsed: true,
      anchorNode: document.body,
      focusNode: document.body,
      getComposedRanges: (...args: unknown[]) => {
        asked.push(args[0]);
        const form = args[0] instanceof ShadowRoot ? 'arguments' : 'options';
        if (takes !== form) throw new TypeError('getComposedRanges: argument is not a ShadowRoot');
        const range = state.range;
        return range ? [{ collapsed: false, startContainer: range.start, startOffset: 2, endContainer: range.end, endOffset: 4 }] : [];
      },
    };
    const selection = vi.spyOn(document, 'getSelection').mockImplementation(() => collapsed as unknown as Selection);
    onTestFinished(() => selection.mockRestore());
    return { toggle, shadow, state, asked };
  };

  it('reads a drag inside a shadow root with no getSelection from the composed ranges of the document selection', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const { toggle, shadow, state, asked } = webkitShadow((line) => ({ start: line, end: line }));
      const line = state.range;
      state.range = null;
      fireEvent.mouseDown(toggle);
      state.range = line;
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(asked).toEqual([{ shadowRoots: [shadow] }, { shadowRoots: [shadow] }]);
      // A plain click inside the shadow root, with nothing selected, still toggles.
      state.range = null;
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('toggles on a click inside text selected before the press in a shadow root with no getSelection, and not after a fresh drag', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const { toggle, state } = webkitShadow((line) => ({ start: line, end: line }));
      const line = state.range;
      // The composed range already held the text at the press, and still holds it at the click.
      fireEvent.mouseDown(toggle);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      // A fresh drag: no composed range at the press, the dragged text at the click.
      state.range = null;
      fireEvent.mouseDown(toggle);
      state.range = line;
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      // A plain press and release with nothing selected.
      state.range = null;
      fireEvent.mouseDown(toggle);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('toggles on a click inside a shadow root when the composed range lies outside the line', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const { toggle, state } = webkitShadow((line, title) => ({ start: title, end: line }));
      const crossing = state.range;
      state.range = null;
      fireEvent.mouseDown(toggle);
      state.range = crossing;
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('reads a drag from the shadow roots passed as arguments where getComposedRanges throws on an options object', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const { toggle, shadow, state, asked } = webkitShadow((line) => ({ start: line, end: line }), 'arguments');
      const line = state.range;
      state.range = null;
      fireEvent.mouseDown(toggle);
      state.range = line;
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(asked).toEqual([{ shadowRoots: [shadow] }, shadow, { shadowRoots: [shadow] }, shadow]);
      state.range = null;
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('toggles on a click inside a shadow root where getComposedRanges throws on both call forms', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const { toggle } = webkitShadow(() => null, 'neither');
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it.each(['altKey', 'ctrlKey', 'metaKey'] as const)('leaves Enter and Space with %s held on a cut description to the browser', (modifier) => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={long} state="shown" />);
      const toggle = screen.getByRole('button', { name: long, expanded: false });
      for (const key of ['Enter', ' ']) {
        // fireEvent answers whether the browser default survived.
        expect(fireEvent.keyDown(toggle, { key, [modifier]: true })).toBe(true);
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
      }
      // Shift is not a shortcut of the browser here: the key toggles as it does alone.
      expect(fireEvent.keyDown(toggle, { key: 'Enter', shiftKey: true })).toBe(false);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('cancels every accepted Space keydown, so a held Space that repeats cannot scroll the page', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={long} state="shown" />);
      const toggle = screen.getByRole('button', { name: long, expanded: false });
      // fireEvent answers whether the browser default survived: a repeat the keydown leaves alone scrolls the page.
      expect(fireEvent.keyDown(toggle, { key: ' ', repeat: true })).toBe(false);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(fireEvent.keyDown(toggle, { key: ' ' })).toBe(false);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('keeps the button of a focused collapsed line the cell widens to fit, and drops it after the line blurs', async () => {
    const user = userEvent.setup();
    // As for the badge: the observers the frame keeps live, and a resize of the cell fires them.
    const observers = liveObservers();
    // jsdom lays nothing out: a cut text is one whose content is taller than its box, and the spy judges the cut by
    // a flag the test turns as the cell would widen.
    let cut = true;
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => (cut ? 60 : 40));
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      const line = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={line} state="shown" />);
      const toggle = screen.getByRole('button', { name: line, expanded: false });
      await user.tab();
      expect(document.activeElement).toBe(toggle);
      // The cell widens while the collapsed line holds the focus: the button and the focus stay.
      cut = false;
      observers.resize();
      expect(document.activeElement).toBe(toggle);
      expect(toggle.getAttribute('role')).toBe('button');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      // The focus leaves: a collapsed line that now fits loses its button again.
      act(() => toggle.blur());
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByText(line)).toBeTruthy();
    } finally {
      scroll.mockRestore();
      client.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('keeps the button of a focused line in a shadow root the cell widens to fit, and its focus with it', () => {
    // The observers the frame keeps live, and a resize of the cell fires them.
    const observers = liveObservers();
    let cut = true;
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => (cut ? 60 : 40));
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    const host = document.createElement('div');
    const mount = document.createElement('div');
    host.attachShadow({ mode: 'open' }).append(mount);
    document.body.append(host);
    try {
      const line = 'Merge commits are left out, and a repository counts from its first sync';
      render(<CellFrame title="Orders" description={line} state="shown" />, { container: mount });
      const toggle = within(mount).getByRole('button', { name: line, expanded: false });
      act(() => toggle.focus());
      expect((host.shadowRoot as ShadowRoot).activeElement).toBe(toggle);
      // The cell widens while the collapsed line holds the focus: the button and the focus stay.
      cut = false;
      observers.resize();
      expect((host.shadowRoot as ShadowRoot).activeElement).toBe(toggle);
      expect(toggle.getAttribute('role')).toBe('button');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    } finally {
      scroll.mockRestore();
      client.mockRestore();
      vi.unstubAllGlobals();
      host.remove();
    }
  });

  it('wraps a description line at any character, so one long token breaks into the two-line clamp', async () => {
    // jsdom applies no stylesheet, so the test reads frame.module.css as text: a description of one long unbreakable
    // token would otherwise overflow the line sideways and be clipped with no ellipsis, and the height measure would
    // never mark it cut. A file URL from a variable: Vite rewrites `new URL(path, import.meta.url)` written in place
    // into a URL of its server.
    const [line] = await rulesOf('frame.module.css', '.descriptionLine');
    expect(line, 'a rule for the description line').toBeTruthy();
    // The clamp is what makes a long token read as cut at two lines: a rule that only wraps would overflow with no
    // ellipsis and the height measure would never mark it cut.
    expect(line!.body).toContain('overflow: hidden');
    expect(line!.body).toContain('-webkit-line-clamp: 2');
    expect(line!.body).toContain('overflow-wrap: anywhere');
  });

  it('caps an expanded line and scrolls it inside itself, so a short cell keeps the whole text reachable', async () => {
    // jsdom lays nothing out and applies no stylesheet, so the cap itself is pinned here as text: the expanded line
    // sits in the card header, the header does not scroll and the card clips its overflow, so an uncapped expanded
    // description would leave its trailing text neither visible nor scrollable in a short cell. The line stays a
    // focusable button while expanded, so the scroll inside it stays on the keyboard.
    const [line] = await rulesOf('frame.module.css', '.descriptionLine[aria-expanded=\'true\']');
    expect(line, 'a rule for the expanded description line').toBeTruthy();
    expect(line!.body).toContain('max-block-size');
    expect(line!.body).toContain('overflow-y: auto');
  });

  it('caps an expanded line at the room the card leaves under it, and measures again when the card or its header resizes', () => {
    // The stub records what each observer watches, so the resize below reaches only the observers that watch the
    // card: the line's own box comes from its text and its inline cap alone, so a card that grows shorter around it
    // moves no box of the line, and an observer of the line alone would never measure again.
    const observers = liveObservers();
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    const rectOf = (element: HTMLElement) => vi.spyOn(element, 'getBoundingClientRect');
    let cardRect: ReturnType<typeof rectOf> | undefined;
    let lineRect: ReturnType<typeof rectOf> | undefined;
    try {
      const long = 'Merge commits are left out, and a repository counts from its first sync';
      const { container } = render(<CellFrame title="Orders" description={long} state="shown" />);
      const card = container.querySelector<HTMLElement>('[data-cell-frame="card"]')!;
      const header = container.querySelector<HTMLElement>('[data-cell-frame="header"]')!;
      const line = screen.getByText(long);
      // A card that ends at y 176 with the line starting at y 93: the room under the line is 83 px, about three
      // lines of the description's typography, under the six-line cap the stylesheet keeps as the default.
      cardRect = rectOf(card).mockReturnValue({ bottom: 176, top: 0 } as DOMRect);
      lineRect = rectOf(line).mockReturnValue({ top: 93 } as DOMRect);
      fireEvent.click(screen.getByRole('button', { name: long, expanded: false }));
      const toggle = screen.getByRole('button', { name: long, expanded: true });
      // The inline cap keeps the two collapsed lines as the floor and the stylesheet's six lines as the ceiling, and
      // puts the measured room between them.
      expect(toggle.getAttribute('style')).toBe(
        'max-block-size: max(calc(2 * var(--text-body-line-height)), min(calc(6 * var(--text-body-line-height)), 83px));',
      );
      // The card and the header the line sits in are watched with it: a shorter card, from a grid row or a host
      // container the card follows, and a header that rewraps move no box of the line, and the measure still runs.
      expect([...observers.live].some((observer) => observer.targets.has(card))).toBe(true);
      expect([...observers.live].some((observer) => observer.targets.has(header))).toBe(true);
      // A resize of the card measures again: a shorter card caps the line lower.
      cardRect.mockReturnValue({ bottom: 143, top: 0 } as DOMRect);
      observers.resize(card);
      expect(toggle.getAttribute('style')).toContain('50px');
      // A room below the two collapsed lines stops at that floor.
      cardRect.mockReturnValue({ bottom: 50, top: 0 } as DOMRect);
      observers.resize(card);
      expect(toggle.getAttribute('style')).toBe(
        'max-block-size: max(calc(2 * var(--text-body-line-height)), min(calc(6 * var(--text-body-line-height)), 0px));',
      );
      // A room past the six lines stops at that cap.
      cardRect.mockReturnValue({ bottom: 400, top: 0 } as DOMRect);
      observers.resize(card);
      expect(toggle.getAttribute('style')).toBe(
        'max-block-size: max(calc(2 * var(--text-body-line-height)), min(calc(6 * var(--text-body-line-height)), 307px));',
      );
    } finally {
      cardRect?.mockRestore();
      lineRect?.mockRestore();
      scroll.mockRestore();
      client.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('keeps the header of a titled cell without a description exactly as the title alone', () => {
    // The header markup of a titled cell is the title element alone, with or without an empty description.
    const headerOf = (description?: string) => {
      const { unmount } = render(<CellFrame title="Orders" description={description} state="shown" />);
      const header = screen.getByText('Orders').parentElement!;
      const markup = { children: header.children.length, html: header.innerHTML };
      unmount();
      return markup;
    };
    const alone = headerOf();
    expect(alone.children).toBe(1);
    expect(headerOf('')).toEqual(alone);
    expect(headerOf('A line').children).toBe(2);
  });

  it('shows the description of a cell without a title, with no empty title element', () => {
    render(<CellFrame description="Only a line" state="shown" />);
    const description = screen.getByText('Only a line');
    // The header holds the description alone: no title element, empty or not, sits before it.
    expect(description.parentElement!.children).toHaveLength(1);
    expect(description.className).toContain('descriptionLine');
    expect(screen.queryByText('Only a line', { selector: 'span' })).toBeNull();
  });

  it.each([
    ['without cardSize', {}, true],
    ['with cardSize sm', { cardSize: 'sm' as const }, true],
    ['with cardSize default', { cardSize: 'default' as const }, false],
  ])('draws a card of the kit size the frame asks %s', (_name, props, small) => {
    const { container } = render(<CellFrame title="Orders" state="shown" {...props} />);
    // The kit Card marks its small size with its own size class.
    expect(/sizeSm/.test(container.querySelector('[data-cell-frame="card"]')!.className)).toBe(small);
  });

  it.each([
    ['without cardSize', {}, false],
    ['with cardSize default', { cardSize: 'default' as const }, true],
  ])('starts a frameless cell where the cards of its size start their content %s', (_name, props, wide) => {
    const { container } = render(<CellFrame frame={false} state="shown" {...props} />);
    const frameless = container.querySelector('[data-cell-frame="none"]')!;
    expect(frameless.className).toContain('frameless');
    expect(frameless.className.includes('framelessDefault')).toBe(wide);
  });

  describe('with descriptionDisplay badge', () => {
    // jsdom lays nothing out: a cut text is a label whose content is wider than its box, and a node out of the page
    // measures 0, as in a browser. The widths hold for the whole test and are restored after it, also when it fails.
    const cutWidths = (cut: boolean) => {
      vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return this.isConnected ? (cut ? 300 : 80) : 0;
      });
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return this.isConnected ? 80 : 0;
      });
    };
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    it('shows the description as a badge beside the cell actions, on the title row, and no line under the title', () => {
      const line = 'Merged into the default branch, last 7 days';
      render(<CellFrame title="Orders" description={line} descriptionDisplay="badge" state="shown" largerView={{ title: 'Orders by day', state: 'shown' }} />);
      const badge = screen.getByText(line).parentElement!;
      expect(badge.className).toContain('description');
      // The badge and the larger-view button stand in one group after the title, so the description takes no line of its own.
      const larger = screen.getByRole('button', { name: 'Open Orders larger' });
      // The button keeps its own group after the badge: one tree position, also when the host's actions empty.
      expect(badge.nextElementSibling).toBe(larger.parentElement);
      expect(larger.parentElement!.parentElement).toBe(badge.parentElement);
      expect(badge.parentElement!.previousElementSibling?.textContent).toBe('Orders');
      expect(badge.parentElement!.parentElement!.children).toHaveLength(2);
    });

    it('shows the description badge of a cell without a larger view in the same place', () => {
      render(<CellFrame title="Orders" description="All time" descriptionDisplay="badge" state="shown" />);
      const badge = screen.getByText('All time').parentElement!;
      expect(badge.parentElement!.children).toHaveLength(1);
      expect(badge.parentElement!.previousElementSibling?.textContent).toBe('Orders');
    });

    it('shows the badge of a cell without a title, with no empty title element', () => {
      render(<CellFrame description="Only a line" descriptionDisplay="badge" state="shown" />);
      const badge = screen.getByText('Only a line').parentElement!;
      // The header holds the badge's group alone: no title element, empty or not, sits before it.
      expect(badge.parentElement!.parentElement!.children).toHaveLength(1);
    });

    it.each([
      ['a titled cell keeps half the header for its title', 'Orders', 'badgeHeader'],
      ['a cell without a title gives the badge the empty title column', undefined, 'badgeHeaderUntitled'],
    ])('lays the badge header out by whether the cell has a title: %s', (_name, title, kept) => {
      // jsdom lays nothing out; the header's columns come from the class it gets.
      render(<CellFrame title={title} description="Only a line" descriptionDisplay="badge" state="shown" largerView={{ title: 'Orders by day', state: 'shown' }} />);
      const header = screen.getByText('Only a line').closest('[class~="actions"]')!.parentElement!;
      const other = kept === 'badgeHeader' ? 'badgeHeaderUntitled' : 'badgeHeader';
      expect(header.classList.contains(kept)).toBe(true);
      expect(header.classList.contains(other)).toBe(false);
    });

    it('keeps a text that fits a plain badge, with no button and no tab stop', () => {
      cutWidths(false);
      render(<CellFrame title="Orders" description="All time" descriptionDisplay="badge" state="shown" />);
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByText('All time').closest('button')).toBeNull();
    });

    it('makes a cut badge a button that opens the whole text, named by the cell title, by Enter and by a click, and returns focus to it on Escape', async () => {
      const user = userEvent.setup();
      const line = 'Merged into the default branch over the last seven days, all repositories';
      cutWidths(true);
      render(<CellFrame title="Orders" description={line} descriptionDisplay="badge" state="shown" />);
      const button = screen.getByRole('button', { name: line });
      await user.tab();
      expect(document.activeElement).toBe(button);
      await user.keyboard('{Enter}');
      expect((await screen.findByRole('dialog', { name: 'Orders' })).textContent).toBe(line);
      await user.keyboard('{Escape}');
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await vi.waitFor(() => expect(document.activeElement).toBe(button));
      await user.click(button);
      expect((await screen.findByRole('dialog', { name: 'Orders' })).textContent).toBe(line);
    });

    it('names the popover of a cut badge in a cell without a title by the frame text, the default or the host one', async () => {
      const user = userEvent.setup();
      const line = 'Merged into the default branch over the last seven days, all repositories';
      cutWidths(true);
      const { unmount } = render(<CellFrame description={line} descriptionDisplay="badge" state="shown" />);
      await user.click(screen.getByRole('button', { name: line }));
      expect((await screen.findByRole('dialog', { name: 'Description' })).textContent).toBe(line);
      unmount();
      render(<CellFrame description={line} descriptionDisplay="badge" state="shown" texts={{ ...DEFAULT_FRAME_TEXTS, description: 'Beschreibung' }} />);
      await user.click(screen.getByRole('button', { name: line }));
      expect((await screen.findByRole('dialog', { name: 'Beschreibung' })).textContent).toBe(line);
    });

    it('follows the badge as its width changes: a cut badge is a button, turns plain when it fits, and a button again when cut', () => {
      // The observers the frame keeps live, and a resize fires them. A text that left the page measures 0
      // wide, as in a browser, so an observer left on the old text sees no cut.
      const observers = liveObservers();
      const line = 'Merged into the default branch over the last seven days, all repositories';
      cutWidths(true);
      render(<CellFrame title="Orders" description={line} descriptionDisplay="badge" state="shown" />);
      expect(screen.getByRole('button', { name: line })).toBeTruthy();
      expect(observers.live.size).toBe(1);
      cutWidths(false);
      observers.resize();
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByText(line).closest('button')).toBeNull();
      // The observer of the text that left the page is gone: exactly one watches the text in the page.
      expect(observers.live.size).toBe(1);
      cutWidths(true);
      observers.resize();
      expect(screen.getByRole('button', { name: line })).toBeTruthy();
      expect(observers.live.size).toBe(1);
    });

    it('opens the popover of a cut badge only by a press, not when the pointer rests on the badge', async () => {
      // Fake timers, advanced far past any hover delay a popover could have. They also follow real time, as user-event
      // waits on a timer between its steps.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const line = 'Merged into the default branch over the last seven days, all repositories';
      cutWidths(true);
      render(<CellFrame title="Orders" description={line} descriptionDisplay="badge" state="shown" />);
      await user.hover(screen.getByRole('button', { name: line }));
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('shows the larger-view widget\'s own description under the overlay title', async () => {
    const user = userEvent.setup();
    render(<CellFrame title="Orders" description="Cell line" state="shown" largerView={{ title: 'Orders by day', description: 'Overlay line', state: 'shown' }} />);
    await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
    const dialog = await screen.findByRole('dialog', { name: 'Orders by day', description: 'Overlay line' });
    expect(within(dialog).queryByText('Cell line')).toBeNull();
  });

  describe('the retry button', () => {
    it('shows under the cannot-be-shown text only with onRetry, is reached by Tab and runs on Enter and a click', async () => {
      const user = userEvent.setup();
      const onRetry = vi.fn();
      const { rerender } = render(<CellFrame title="Orders" state="cannot-be-shown" />);
      expect(screen.queryByRole('button')).toBeNull();
      rerender(<CellFrame title="Orders" state="cannot-be-shown" onRetry={onRetry} />);
      const button = screen.getByRole('button', { name: 'Try again to load Orders' });
      expect(button.textContent).toBe('Try again');
      expect(button.previousElementSibling?.textContent).toBe('This widget cannot be shown');
      await user.tab();
      expect(document.activeElement).toBe(button);
      await user.keyboard('{Enter}');
      await user.click(button);
      expect(onRetry).toHaveBeenCalledTimes(2);
    });

    it('shows no button in the loading or shown state even with onRetry', () => {
      const { rerender } = render(<CellFrame state="loading" onRetry={() => undefined} />);
      expect(screen.queryByRole('button')).toBeNull();
      rerender(<CellFrame state="shown" onRetry={() => undefined} />);
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('takes its text and name from the host texts, and the default when host texts written before it have none', () => {
      const { retry: _retry, ...older } = DEFAULT_FRAME_TEXTS;
      const { rerender } = render(<CellFrame state="cannot-be-shown" onRetry={() => undefined} texts={{ ...DEFAULT_FRAME_TEXTS, retry: 'Erneut versuchen' }} />);
      expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy();
      rerender(<CellFrame state="cannot-be-shown" onRetry={() => undefined} texts={older} />);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    });

    it('names the button by the cell title, and plainly in a cell without one', () => {
      const { rerender } = render(<CellFrame title="Orders" state="cannot-be-shown" onRetry={() => undefined} />);
      expect(screen.getByRole('button', { name: 'Try again to load Orders' })).toBeTruthy();
      rerender(<CellFrame state="cannot-be-shown" onRetry={() => undefined} />);
      expect(screen.getByRole('button', { name: 'Try again' }).getAttribute('aria-label')).toBeNull();
    });

    it('falls back to the default for blank host texts, and names by the host text alone when the host gives no retryNamed', () => {
      const { retryNamed: _named, ...withoutNamed } = DEFAULT_FRAME_TEXTS;
      const { rerender } = render(<CellFrame title="Orders" state="cannot-be-shown" onRetry={() => undefined} texts={{ ...withoutNamed, retry: '  ' }} />);
      expect(screen.getByRole('button', { name: 'Try again to load Orders' }).textContent).toBe('Try again');
      rerender(<CellFrame title="Orders" state="cannot-be-shown" onRetry={() => undefined} texts={{ ...withoutNamed, retry: 'Erneut versuchen' }} />);
      expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy();
      rerender(<CellFrame title="Orders" state="cannot-be-shown" onRetry={() => undefined} texts={{ ...DEFAULT_FRAME_TEXTS, retry: 'Erneut versuchen', retryNamed: (title) => `Erneut versuchen: ${title}` }} />);
      expect(screen.getByRole('button', { name: 'Erneut versuchen: Orders' }).textContent).toBe('Erneut versuchen');
      rerender(<CellFrame title="Orders" state="cannot-be-shown" onRetry={() => undefined} texts={{ ...DEFAULT_FRAME_TEXTS, retryNamed: () => ' ' }} />);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    });

    it.each([
      ['framed', true],
      ['frameless', false],
    ])('keeps focus in the %s cell across a retry: on the cell while it loads, then on the new button when it fails again', async (_name, frame) => {
      const user = userEvent.setup();
      const Harness = () => {
        const [state, setState] = useState<CellState>('cannot-be-shown');
        return (
          <>
            <CellFrame frame={frame} title={frame ? 'Orders' : undefined} state={state} onRetry={() => setState('loading')} />
            <button type="button" onClick={() => setState('cannot-be-shown')}>
              fail
            </button>
          </>
        );
      };
      const { container } = render(<Harness />);
      const cell = container.querySelector<HTMLElement>('[data-cell-frame]')!;
      await user.tab();
      await user.keyboard('{Enter}');
      expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
      expect(document.activeElement).toBe(cell);
      if (frame) expect(cell.getAttribute('aria-label')).toBe('Orders');
      // The failure arrives while focus is still on the cell: it moves to the new button.
      fireEvent.click(screen.getByRole('button', { name: 'fail' }));
      expect(document.activeElement).toBe(screen.getByRole('button', { name: frame ? 'Try again to load Orders' : 'Try again' }));
    });

    it('keeps focus on the cell when the retry shows the widget, and leaves focus the viewer moved elsewhere', async () => {
      const user = userEvent.setup();
      let set: (state: CellState) => void = () => undefined;
      const Harness = () => {
        const [state, setState] = useState<CellState>('cannot-be-shown');
        set = setState;
        return (
          <>
            <CellFrame title="Orders" state={state} onRetry={() => setState('loading')}>
              <p>chart</p>
            </CellFrame>
            <button type="button">elsewhere</button>
          </>
        );
      };
      const { container } = render(<Harness />);
      const cell = container.querySelector<HTMLElement>('[data-cell-frame]')!;
      await user.click(screen.getByRole('button', { name: 'Try again to load Orders' }));
      expect(document.activeElement).toBe(cell);
      act(() => set('shown'));
      expect(screen.getByText('chart')).toBeTruthy();
      expect(document.activeElement).toBe(cell);
      // A second round where the viewer moves on before the failure: focus stays where they put it.
      act(() => set('cannot-be-shown'));
      await user.click(screen.getByRole('button', { name: 'Try again to load Orders' }));
      screen.getByRole('button', { name: 'elsewhere' }).focus();
      act(() => set('cannot-be-shown'));
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'elsewhere' }));
    });

    it('leaves focus on a host-page control when the dashboard sits in a shadow root', async () => {
      const host = document.createElement('div');
      const outside = document.createElement('button');
      outside.textContent = 'host control';
      document.body.append(host, outside);
      const mount = document.createElement('div');
      host.attachShadow({ mode: 'open' }).append(mount);
      let set: (state: CellState) => void = () => undefined;
      const Harness = () => {
        const [state, setState] = useState<CellState>('cannot-be-shown');
        set = setState;
        return <CellFrame title="Orders" state={state} onRetry={() => setState('loading')} />;
      };
      const { unmount } = render(<Harness />, { container: mount });
      try {
        const cell = mount.querySelector<HTMLElement>('[data-cell-frame]')!;
        fireEvent.click(within(mount).getByRole('button', { name: 'Try again to load Orders' }));
        outside.focus();
        expect(document.activeElement).toBe(outside);
        act(() => set('cannot-be-shown'));
        expect(document.activeElement).toBe(outside);
        expect(cell.isConnected).toBe(true);
      } finally {
        unmount();
        host.remove();
        outside.remove();
      }
    });

    it('forgets a retry that changed nothing, so a later change of the cell leaves focus alone', async () => {
      let set: (state: CellState) => void = () => undefined;
      const Harness = () => {
        const [state, setState] = useState<CellState>('cannot-be-shown');
        set = setState;
        return <CellFrame title="Orders" state={state} onRetry={() => undefined} />;
      };
      render(<Harness />);
      const button = screen.getByRole('button', { name: 'Try again to load Orders' });
      button.focus();
      fireEvent.click(button);
      button.blur();
      expect(document.activeElement).toBe(document.body);
      // The move the viewer made is settled in a microtask, as in a browser, before any later change of the cell.
      await new Promise((resolve) => setTimeout(resolve, 0));
      // A change the retry did not cause: a re-run after a variable change, then its widget.
      act(() => set('loading'));
      act(() => set('shown'));
      expect(document.activeElement).toBe(document.body);
    });

    it('shows in a frameless cell too', () => {
      render(<CellFrame frame={false} state="cannot-be-shown" onRetry={() => undefined} />);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    });
  });

  describe('frame false', () => {
    it('draws the widget with no card, no header and no larger-view button', () => {
      const { container } = render(
        <CellFrame frame={false} title="Orders" description="Line" state="shown" largerView={{ title: 'Orders by day', state: 'shown' }}>
          <h2>Section</h2>
        </CellFrame>,
      );
      const outer = container.firstElementChild!;
      expect(outer.getAttribute('data-cell-frame')).toBe('none');
      expect(container.querySelector('[data-cell-frame="card"]')).toBeNull();
      expect(screen.queryByText('Orders')).toBeNull();
      expect(screen.queryByText('Line')).toBeNull();
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByRole('heading', { level: 2, name: 'Section' })).toBeTruthy();
    });

    it('keeps the loader, announced as a status, with the cell busy', () => {
      const { container } = render(<CellFrame frame={false} state="loading" />);
      expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
      expect(container.firstElementChild!.getAttribute('aria-busy')).toBe('true');
      expect(container.querySelector('[data-cell-frame="card"]')).toBeNull();
    });

    it('keeps the cannot-be-shown text', () => {
      const { container } = render(<CellFrame frame={false} state="cannot-be-shown" />);
      expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
      expect(container.querySelector('[data-cell-frame="card"]')).toBeNull();
    });

    it('draws the card as before when frame is true', () => {
      const { container } = render(<CellFrame frame title="Orders" state="shown" />);
      expect(container.querySelector('[data-cell-frame="card"]')).not.toBeNull();
      expect(screen.getByText('Orders')).toBeTruthy();
    });
  });

  it('shows the cannot-be-shown state in the overlay only', async () => {
    const user = userEvent.setup();
    render(
      <CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'cannot-be-shown' }}>
        <p>chart</p>
      </CellFrame>,
    );
    await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('This widget cannot be shown');
    expect(screen.getByText('chart')).toBeTruthy();
  });

  // The host's own actions: plain data the frame draws as kit buttons, so the header keeps one look and one focus order.
  describe('the host actions', () => {
    const namesOf = (buttons: HTMLElement[]) => buttons.map((button) => button.getAttribute('aria-label') ?? button.textContent);
    const icon = <svg data-testid="rows-icon" />;

    it('draws two actions as buttons named by their labels, before the larger-view button and in Tab order, each run once by Enter, Space and a click', async () => {
      const user = userEvent.setup();
      const details = vi.fn();
      const rows = vi.fn();
      const actions: CellAction[] = [
        { id: 'details', label: 'Details', onSelect: details },
        { id: 'rows', label: 'Rows', onSelect: rows },
      ];
      render(
        <CellFrame title="Orders" state="shown" actions={actions} largerView={{ title: 'Orders by day', state: 'shown' }}>
          <p>chart</p>
        </CellFrame>,
      );
      const cell = screen.getByRole('group', { name: 'Orders' });
      expect(namesOf(within(cell).getAllByRole('button'))).toEqual(['Details', 'Rows', 'Open Orders larger']);
      await user.tab();
      expect(document.activeElement).toBe(within(cell).getByRole('button', { name: 'Details' }));
      await user.keyboard('{Enter}');
      expect(details).toHaveBeenCalledTimes(1);
      await user.keyboard(' ');
      expect(details).toHaveBeenCalledTimes(2);
      await user.tab();
      expect(document.activeElement).toBe(within(cell).getByRole('button', { name: 'Rows' }));
      await user.click(within(cell).getByRole('button', { name: 'Rows' }));
      expect([details.mock.calls.length, rows.mock.calls.length]).toEqual([2, 1]);
      await user.tab();
      expect(document.activeElement).toBe(within(cell).getByRole('button', { name: 'Open Orders larger' }));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('draws an icon action with no text, named by its label, with the label in a tooltip on hover and on keyboard focus, opened in the container', async () => {
      const user = userEvent.setup();
      const overlays = document.body.appendChild(document.createElement('div'));
      onTestFinishedRemove(overlays);
      render(
        <CellFrame title="Orders" state="shown" container={overlays} actions={[{ id: 'rows', label: 'Show the rows', icon, onSelect: () => undefined }]}>
          <p>chart</p>
        </CellFrame>,
      );
      const button = screen.getByRole('button', { name: 'Show the rows' });
      expect(button.textContent).toBe('');
      expect(within(button).getByTestId('rows-icon')).toBeTruthy();
      await user.hover(button);
      const hovered = await screen.findByText('Show the rows', undefined, { timeout: 2000 });
      expect(overlays.contains(hovered)).toBe(true);
      await user.unhover(button);
      await waitFor(() => expect(screen.queryByText('Show the rows')).toBeNull(), { timeout: 2000 });
      await user.tab();
      expect(document.activeElement).toBe(button);
      const focused = await screen.findByText('Show the rows', undefined, { timeout: 2000 });
      expect(overlays.contains(focused)).toBe(true);
    });

    it('gives the larger-view button the same tooltip, with its accessible name, in the larger view\'s container', async () => {
      const user = userEvent.setup();
      const overlays = document.body.appendChild(document.createElement('div'));
      onTestFinishedRemove(overlays);
      render(<CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'shown', container: overlays }} />);
      const button = screen.getByRole('button', { name: 'Open Orders larger' });
      expect(button.textContent).toBe('');
      await user.hover(button);
      const tip = await screen.findByText('Open Orders larger', undefined, { timeout: 2000 });
      expect(overlays.contains(tip)).toBe(true);
      // The trigger still opens the larger view.
      await user.click(button);
      expect(await screen.findByRole('dialog', { name: 'Orders by day' })).toBeTruthy();
    });

    it('draws the larger view\'s own actions in the overlay header under its title, and keeps the overlay open after one runs', async () => {
      const user = userEvent.setup();
      const rows = vi.fn();
      render(<CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'shown', content: <p>large chart</p>, actions: [{ id: 'rows', label: 'Rows', onSelect: rows }] }} />);
      expect(namesOf(screen.getAllByRole('button'))).toEqual(['Open Orders larger']);
      await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
      const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
      const action = within(dialog).getByRole('button', { name: 'Rows' });
      // In the header, after the title, before the body.
      expect(within(dialog).getByText('Orders by day').compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(action.compareDocumentPosition(within(dialog).getByText('large chart')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      await user.click(action);
      expect(rows).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('dialog', { name: 'Orders by day' })).toBeTruthy();
    });

    it('puts the actions between the description badge and the larger-view button', () => {
      render(
        <CellFrame title="Orders" description="Last 30 days" descriptionDisplay="badge" state="shown" actions={[{ id: 'rows', label: 'Rows', onSelect: () => undefined }]} largerView={{ title: 'Orders by day', state: 'shown' }} />,
      );
      const [badge, rows, larger] = [screen.getByText('Last 30 days'), screen.getByRole('button', { name: 'Rows' }), screen.getByRole('button', { name: 'Open Orders larger' })];
      const follows = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
      expect([follows(badge, rows), follows(rows, larger)]).toEqual([true, true]);
      // One group of actions on the title's row holds all three.
      const group = rows.parentElement!.parentElement!;
      expect([group.contains(badge), group.contains(larger)]).toEqual([true, true]);
    });

    it.each([
      ['no actions', undefined],
      ['an empty list', []],
    ])('draws no control of the host for %s, and the header as without the prop', async (_case, actions) => {
      const { container } = render(<CellFrame title="Orders" state="shown" actions={actions} largerView={{ title: 'Orders by day', state: 'shown' }} />);
      const plain = render(<CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'shown' }} />);
      // The kit's generated ids differ between two renders; the markup is otherwise the same.
      const markup = (element: HTMLElement) => element.innerHTML.replace(/base-ui-[\w-]+/g, 'id');
      expect(markup(container)).toBe(markup(plain.container));
    });

    it('keeps the open larger view open when the host actions empty and fill again', async () => {
      const user = userEvent.setup();
      const rows = vi.fn();
      const actions: CellAction[] = [{ id: 'rows', label: 'Rows', onSelect: rows }];
      const largerView: LargerView = { title: 'Orders by day', state: 'shown', content: <p>large chart</p> };
      const { rerender } = render(<CellFrame title="Orders" state="shown" actions={actions} largerView={largerView} />);
      await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
      const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
      // The dialog must keep its tree position across an emptied list, or React would unmount it and it would close.
      rerender(<CellFrame title="Orders" state="shown" actions={[]} largerView={largerView} />);
      expect(screen.getByRole('dialog', { name: 'Orders by day' })).toBe(dialog);
      expect(within(dialog).getByText('large chart')).toBeTruthy();
      rerender(<CellFrame title="Orders" state="shown" actions={actions} largerView={largerView} />);
      expect(screen.getByRole('dialog', { name: 'Orders by day' })).toBe(dialog);
      expect(rows).not.toHaveBeenCalled();
    });

    it('opens the tooltip of an icon action in the open larger view inside the larger view\'s container', async () => {
      const user = userEvent.setup();
      const overlays = document.body.appendChild(document.createElement('div'));
      onTestFinishedRemove(overlays);
      render(<CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'shown', container: overlays, actions: [{ id: 'rows', label: 'Show the rows', icon, onSelect: () => undefined }] }} />);
      await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
      const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
      expect(overlays.contains(dialog)).toBe(true);
      await user.hover(within(dialog).getByRole('button', { name: 'Show the rows' }));
      const tip = await screen.findByText('Show the rows', undefined, { timeout: 2000 });
      expect(overlays.contains(tip)).toBe(true);
    });

    it('opens the header\'s tooltips in the larger view\'s container without container, the larger-view button\'s in container without the larger view\'s, and the open larger view\'s where its dialog mounts', async () => {
      const user = userEvent.setup();
      const larger = document.body.appendChild(document.createElement('div'));
      onTestFinishedRemove(larger);
      const actions: CellAction[] = [{ id: 'rows', label: 'Show the rows', icon, onSelect: () => undefined }];
      const first = render(<CellFrame title="Orders" state="shown" actions={actions} largerView={{ title: 'Orders by day', state: 'shown', container: larger }} />);
      await user.hover(screen.getByRole('button', { name: 'Show the rows' }));
      expect(larger.contains(await screen.findByText('Show the rows', undefined, { timeout: 2000 }))).toBe(true);
      first.unmount();
      const cell = document.body.appendChild(document.createElement('div'));
      onTestFinishedRemove(cell);
      render(<CellFrame title="Orders" state="shown" container={cell} largerView={{ title: 'Orders by day', state: 'shown', actions }} />);
      const open = screen.getByRole('button', { name: 'Open Orders larger' });
      await user.hover(open);
      expect(cell.contains(await screen.findByText('Open Orders larger', undefined, { timeout: 2000 }))).toBe(true);
      await user.click(open);
      const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
      await user.hover(within(dialog).getByRole('button', { name: 'Show the rows' }));
      const tip = await screen.findByText('Show the rows', undefined, { timeout: 2000 });
      // Without its own container the dialog mounts in the document body, and the tooltips inside it open there too,
      // not in the cell's container behind the modal.
      expect([cell.contains(dialog), cell.contains(tip), document.body.contains(tip)]).toEqual([false, false, true]);
    });

    it('shows the whole label of a text action in a tooltip on hover and on keyboard focus, and names the button by its label once', async () => {
      const user = userEvent.setup();
      const overlays = document.body.appendChild(document.createElement('div'));
      onTestFinishedRemove(overlays);
      const label = 'Show every row of the table behind this widget';
      render(<CellFrame title="Orders" state="shown" container={overlays} actions={[{ id: 'rows', label, onSelect: () => undefined }]} />);
      const button = screen.getByRole('button', { name: label });
      expect(button.textContent).toBe(label);
      expect(button.hasAttribute('aria-label')).toBe(false);
      await user.hover(button);
      await waitFor(() => expect(overlays.textContent).toBe(label), { timeout: 2000 });
      // The tooltip is not tied to the button as its description, so a screen reader hears the name once.
      expect(button.hasAttribute('aria-describedby')).toBe(false);
      await user.unhover(button);
      await waitFor(() => expect(overlays.textContent).toBe(''), { timeout: 2000 });
      await user.tab();
      expect(document.activeElement).toBe(button);
      await waitFor(() => expect(overlays.textContent).toBe(label), { timeout: 2000 });
    });

    it('draws the actions of a cell with no title, description or larger view, and none in a frameless cell', () => {
      const actions = [{ id: 'rows', label: 'Rows', onSelect: () => undefined }];
      const { rerender } = render(<CellFrame state="shown" actions={actions} />);
      expect(namesOf(screen.getAllByRole('button'))).toEqual(['Rows']);
      rerender(<CellFrame frame={false} state="shown" actions={actions} />);
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('runs an action the frame draws with its item as this, as the frame does for the root', () => {
      // A host that renders CellFrame directly writes actions of its own; one with method syntax reads its item.
      const calls: string[] = [];
      const actions: CellAction[] = [
        {
          id: 'rows',
          label: 'Rows',
          onSelect() {
            calls.push(this.id);
          },
        },
      ];
      render(<CellFrame title="Orders" state="shown" actions={actions} />);
      fireEvent.click(screen.getByRole('button', { name: 'Rows' }));
      expect(calls).toEqual(['rows']);
    });

    it('keeps focus in the cell when the focused host action leaves the list, on the card', () => {
      // A frameless cell draws no host action, so only the card can lose one while it is focused.
      const actions = [{ id: 'rows', label: 'Rows', onSelect: () => undefined }];
      const framed = render(<CellFrame title="Orders" state="shown" actions={actions} />);
      const card = framed.container.querySelector<HTMLElement>('[data-cell-frame="card"]')!;
      act(() => screen.getByRole('button', { name: 'Rows' }).focus());
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rows' }));
      framed.rerender(<CellFrame title="Orders" state="shown" actions={[]} />);
      expect(document.activeElement).toBe(card);
    });

    it('keeps focus on the card when the browser reports the removed action as focused with nowhere to go', () => {
      // Chromium fires `focusout` with no related target on a focused element it removes; jsdom does not fire it, so
      // the event goes out the way the browser would, with the list emptying in the same task.
      const actions = [{ id: 'rows', label: 'Rows', onSelect: () => undefined }];
      const framed = render(<CellFrame title="Orders" state="shown" actions={actions} />);
      const card = framed.container.querySelector<HTMLElement>('[data-cell-frame="card"]')!;
      const rows = screen.getByRole('button', { name: 'Rows' });
      act(() => {
        rows.focus();
        rows.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
        framed.rerender(<CellFrame title="Orders" state="shown" actions={[]} />);
      });
      expect(document.activeElement).toBe(card);
    });

    it('keeps the memory of a control that took focus in the same turn another lost it, so its removal still restores', async () => {
      // The forget of the first control waits a microtask; a move to a second control inside the frame in the same
      // turn must not be cleared by it when the microtask runs.
      const actions = [
        { id: 'first', label: 'First', onSelect: () => undefined },
        { id: 'second', label: 'Second', onSelect: () => undefined },
      ];
      const framed = render(<CellFrame title="Orders" state="shown" actions={actions} />);
      const card = framed.container.querySelector<HTMLElement>('[data-cell-frame="card"]')!;
      act(() => {
        const first = screen.getByRole('button', { name: 'First' });
        first.focus();
        first.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
        screen.getByRole('button', { name: 'Second' }).focus();
      });
      await Promise.resolve();
      framed.rerender(<CellFrame title="Orders" state="shown" actions={[]} />);
      expect(document.activeElement).toBe(card);
    });

    it('keeps focus in the cell in a shadow root when a focused action leaves after another render of the host, on the card', () => {
      // While the action holds focus, a render of the host runs the restore effect too, and the document's
      // activeElement is then the shadow host. The memory must stay the action's, so the removal still restores.
      const host = document.createElement('div');
      const mount = document.createElement('div');
      host.attachShadow({ mode: 'open' }).append(mount);
      document.body.append(host);
      const actions = [{ id: 'pin', label: 'Pin', onSelect: () => undefined }];
      const { rerender, unmount } = render(<CellFrame title="Orders" state="shown" actions={actions} />, { container: mount });
      try {
        const card = mount.querySelector<HTMLElement>('[data-cell-frame="card"]')!;
        act(() => within(mount).getByRole('button', { name: 'Pin' }).focus());
        rerender(<CellFrame title="Orders" state="shown" actions={actions} />);
        rerender(<CellFrame title="Orders" state="shown" actions={[]} />);
        expect((host.shadowRoot as ShadowRoot).activeElement).toBe(card);
      } finally {
        unmount();
        host.remove();
      }
    });

    it('leaves the page focus alone in a shadow root when the viewer moved it to the page before the action leaves', async () => {
      // The viewer clicks the action, then plain page text: the memory of the action must be cleared, or the async
      // result that drops the action pulls focus from the body back to the card.
      const user = userEvent.setup();
      const host = document.createElement('div');
      const mount = document.createElement('div');
      host.attachShadow({ mode: 'open' }).append(mount);
      document.body.append(host);
      // The async result the action starts drops it only when the test resolves this, so the move to the page can
      // happen first.
      let dropPin: () => void = () => undefined;
      const result = new Promise<void>((resolve) => {
        dropPin = resolve;
      });
      const Harness = () => {
        const [actions, setActions] = useState<CellAction[] | undefined>([{ id: 'pin', label: 'Pin', onSelect: () => void result.then(() => setActions([])) }]);
        return <CellFrame title="Orders" state="shown" actions={actions} />;
      };
      const { unmount } = render(<Harness />, { container: mount });
      try {
        await user.click(within(mount).getByRole('button', { name: 'Pin' }));
        // jsdom moves the document focus on no click, so the move a click on plain text makes goes out as the blur
        // of the button, the way the browser fires it.
        act(() => within(mount).getByRole('button', { name: 'Pin' }).blur());
        expect(document.activeElement).toBe(document.body);
        act(() => dropPin());
        await waitFor(() => expect(within(mount).queryByRole('button', { name: 'Pin' })).toBeNull());
        expect(document.activeElement).toBe(document.body);
        expect((host.shadowRoot as ShadowRoot).activeElement).toBeNull();
      } finally {
        unmount();
        host.remove();
      }
    });

    it('leaves focus alone when an action moves it to a control outside the card and the host removes that control', async () => {
      // An action the host writes as `setState(); input.focus()` queues the render before the forget's microtask,
      // and the render must not remember the input: removing it while it holds focus would pull focus to the card.
      let removeInput: () => void = () => undefined;
      const user = userEvent.setup();
      const Harness = () => {
        const [moved, setMoved] = useState(false);
        const [gone, setGone] = useState(false);
        removeInput = () => setGone(true);
        return (
          <>
            <CellFrame
              title="Orders"
              state="shown"
              actions={[
                {
                  id: 'pin',
                  label: 'Pin',
                  onSelect: () => {
                    setMoved(true);
                    screen.getByRole('textbox', { name: 'host input' }).focus();
                  },
                },
              ]}
            />
            {moved ? <p>moved</p> : null}
            {gone ? null : <input aria-label="host input" />}
          </>
        );
      };
      render(<Harness />);
      const card = screen.getByRole('group', { name: 'Orders' });
      await user.click(screen.getByRole('button', { name: 'Pin' }));
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'host input' }));
      // The forget waits a microtask; the render of the host runs before it.
      await Promise.resolve();
      act(() => removeInput());
      expect(screen.queryByRole('textbox', { name: 'host input' })).toBeNull();
      expect(document.activeElement).toBe(document.body);
      expect(document.activeElement).not.toBe(card);
    });

    it('leaves focus on a host-page control when the dashboard sits in a shadow root and the action that moved it there empties in one render', async () => {
      // An action the host writes as `setActions([]); input.focus()` removes itself and moves the focus in one render.
      // In a shadow root the tree's own activeElement is null while the input, outside the shadow tree, holds focus,
      // so the restore must ask the document whether focus fell out at all before it takes the focus back.
      const host = document.createElement('div');
      const outside = document.createElement('input');
      outside.setAttribute('aria-label', 'host input');
      document.body.append(host, outside);
      const mount = document.createElement('div');
      host.attachShadow({ mode: 'open' }).append(mount);
      const Harness = () => {
        const [actions, setActions] = useState<CellAction[] | undefined>([
          {
            id: 'pin',
            label: 'Pin',
            onSelect: () => {
              setActions([]);
              outside.focus();
            },
          },
        ]);
        return <CellFrame title="Orders" state="shown" actions={actions} />;
      };
      const { unmount } = render(<Harness />, { container: mount });
      try {
        await userEvent.setup().click(within(mount).getByRole('button', { name: 'Pin' }));
        expect(document.activeElement).toBe(outside);
        expect((host.shadowRoot as ShadowRoot).activeElement).toBeNull();
      } finally {
        unmount();
        host.remove();
        outside.remove();
      }
    });

    it('keeps focus inside the open larger view when the browser reports the removed action as focused with nowhere to go, while the frame holds no open state', async () => {
      // The dialog opens on its own internal state: no host `onOpenChange`, no re-render of the frame when it does.
      const user = userEvent.setup();
      const actions = [{ id: 'rows', label: 'Rows', onSelect: () => undefined }];
      const largerView: LargerView = { title: 'Orders by day', state: 'shown', content: <p>large chart</p> };
      const { rerender } = render(<CellFrame title="Orders" state="shown" largerView={{ ...largerView, actions }} />);
      await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
      const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
      const action = within(dialog).getByRole('button', { name: 'Rows' });
      act(() => {
        action.focus();
        action.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
        rerender(<CellFrame title="Orders" state="shown" largerView={largerView} />);
      });
      expect(within(dialog).queryByRole('button', { name: 'Rows' })).toBeNull();
      expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }));
    });

    it('keeps focus inside the open larger view when a focused larger-view action leaves the list, on the larger view\'s own header control', async () => {
      const user = userEvent.setup();
      const actions = [{ id: 'rows', label: 'Rows', onSelect: () => undefined }];
      const largerView: LargerView = { title: 'Orders by day', state: 'shown', content: <p>large chart</p> };
      const { rerender } = render(<CellFrame title="Orders" state="shown" largerView={largerView} />);
      await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
      const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
      rerender(<CellFrame title="Orders" state="shown" actions={actions} largerView={{ ...largerView, actions }} />);
      const action = within(dialog).getByRole('button', { name: 'Rows' });
      act(() => action.focus());
      rerender(<CellFrame title="Orders" state="shown" largerView={largerView} />);
      expect(within(dialog).queryByRole('button', { name: 'Rows' })).toBeNull();
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }));
    });

    it('lands focus on the larger view\'s own close button, not on a host action labelled like the close text, when a focused action leaves the list', async () => {
      // The host's actions sit in the dialog header before the kit's close control, so an icon host action labelled by
      // the close text carries the first aria-label of that text; the restore must land on the kit's own one.
      const user = userEvent.setup();
      const exportAction: CellAction = { id: 'export', label: 'Export', onSelect: () => undefined };
      const closeAction: CellAction = { id: 'dismiss', label: 'Close', icon: 'x', onSelect: () => undefined };
      const largerView: LargerView = { title: 'Orders by day', state: 'shown', content: <p>large chart</p> };
      const { rerender } = render(<CellFrame title="Orders" state="shown" largerView={largerView} />);
      await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
      const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
      rerender(<CellFrame title="Orders" state="shown" actions={[exportAction, closeAction]} largerView={{ ...largerView, actions: [exportAction, closeAction] }} />);
      const leaving = within(dialog).getByRole('button', { name: 'Export' });
      act(() => leaving.focus());
      rerender(<CellFrame title="Orders" state="shown" actions={[closeAction]} largerView={{ ...largerView, actions: [closeAction] }} />);
      expect(within(dialog).queryByRole('button', { name: 'Export' })).toBeNull();
      // The kit's close control is the one the dialog holds itself, not one inside the header's action slot.
      const own = within(dialog).getAllByRole('button', { name: 'Close' }).find((button) => button.parentElement === dialog);
      expect(document.activeElement).toBe(own);
    });
  });
});

/** Removes an element the test put on the page once the test ends, also when it fails. */
const onTestFinishedRemove = (element: HTMLElement) => onTestFinished(() => element.remove());
