import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import './probe.css';

/**
 * The screen the mount-focus cases drive: an input that takes focus during
 * the mount commit (an effect focus or a React autoFocus), a button with an
 * activation counter, and a descendant that declares its own
 * `pointer-events: auto` with a counter of its own.
 */
function FocusProbeScreen({ mode }: { mode: 'effect' | 'autofocus' }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [count, setCount] = useState(0);
  const [autoCount, setAutoCount] = useState(0);

  useEffect(() => {
    if (mode === 'effect') inputRef.current?.focus();
  }, [mode]);

  return (
    <div className="probe" data-probe-root="">
      <input
        ref={inputRef}
        data-probe-focus=""
        aria-label="Probe focus target"
        autoFocus={mode === 'autofocus'}
      />
      <button type="button" data-probe-counter="" onClick={() => setCount((c) => c + 1)}>
        Probe action <span data-probe-count>{count}</span>
      </button>
      <span data-probe-auto="" style={{ pointerEvents: 'auto' }} onClick={() => setAutoCount((c) => c + 1)}>
        auto target <span data-probe-auto-count>{autoCount}</span>
      </span>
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

export default makeLifecycle(() => <FocusProbeScreen mode="autofocus" />);
