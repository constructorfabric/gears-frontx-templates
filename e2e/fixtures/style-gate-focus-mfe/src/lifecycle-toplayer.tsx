import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import './probe.css';

/**
 * The screen the top-layer paint case drives: a native dialog opened with
 * `showModal()` and a popover opened at mount, both while the style gate is
 * still closed. Both are pinned over the shell's header band, so a screenshot
 * of that band answers whether they paint.
 */
function TopLayerScreen() {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    popoverRef.current?.showPopover();
  }, []);

  return (
    <div className="probe" data-probe-root="">
      <span data-probe-status>top layer probe</span>
      <div ref={popoverRef} className="top-popover" data-probe-popover="" popover="manual">
        popover
      </div>
      <dialog ref={dialogRef} className="top-dialog" data-probe-dialog="">
        dialog
      </dialog>
    </div>
  );
}

type MfeContainer = Element | ShadowRoot;

/**
 * The shadow root the mount renders into: the one the runtime hands over, or
 * one this lifecycle attaches itself when it is handed the host element.
 */
function shadowRootOf(container: MfeContainer): ShadowRoot {
  if (container instanceof ShadowRoot) return container;
  return container.shadowRoot ?? container.attachShadow({ mode: 'open' });
}

function makeLifecycle(screen: () => ReactNode) {
  const roots = new WeakMap<ShadowRoot, Root>();
  return {
    mount(container: MfeContainer): void {
      const root = shadowRootOf(container);
      const reactRoot = createRoot(root);
      roots.set(root, reactRoot);
      reactRoot.render(screen());
    },
    async unmount(container: MfeContainer): Promise<void> {
      const root = shadowRootOf(container);
      roots.get(root)?.unmount();
      roots.delete(root);
    },
  };
}

export default makeLifecycle(() => <TopLayerScreen />);
