import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import './probe.css';

/**
 * The modal the shell-modal Tab case drives: a field focused at mount (the
 * focus the shell preserves across a re-close) and a second control that Tab
 * must never reach while the modal's gate is closed.
 */
function PopupProbeScreen() {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div className="probe" data-probe-root="">
      <input ref={inputRef} data-probe-focus="" aria-label="Probe modal field" />
      <button type="button" data-probe-hidden-action="">
        Hidden action
      </button>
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

export default makeLifecycle(() => <PopupProbeScreen />);
