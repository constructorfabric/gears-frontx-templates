import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '@gears-frontx/ui-kit/theme.css';
import type { RenderWidgetPayload } from '@gears-frontx/frontx-dashboard-root/contract';
import { CartesianChart, RadarChart, type CartesianData, type CartesianRender, type RadarData, type RadarRender } from '@gears-frontx/frontx-dashboard-widgets';

/*
 * Browser harness of the charts: draws the cases window.showCharts asks for
 * with the real widgets and theme, in fixed boxes, for the label spec. Not
 * part of the template.
 */

type ChartCase =
  | { id: string; kind: 'cartesian'; width: number; height: number; payload: RenderWidgetPayload<CartesianRender, CartesianData> }
  | { id: string; kind: 'radar'; width: number; height: number; payload: RenderWidgetPayload<RadarRender, RadarData> };

declare global {
  interface Window {
    showCharts: (cases: ChartCase[]) => void;
    chartsReady: boolean;
  }
}

// The page keeps the last requested cases and notifies the mounted React root.
let shown: ChartCase[] = [];
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => shown;
const showCharts = (cases: ChartCase[]) => {
  shown = cases;
  for (const listener of listeners) listener();
};

function App() {
  const cases = useSyncExternalStore(subscribe, snapshot);
  return (
    <main style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 }}>
      {cases.map((item) => (
        <div key={item.id} data-case={item.id} style={{ width: item.width, height: item.height, display: 'flex', flexDirection: 'column', flex: 'none' }}>
          {item.kind === 'radar' ? <RadarChart payload={item.payload} /> : <CartesianChart payload={item.payload} />}
        </div>
      ))}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
window.showCharts = showCharts;
window.chartsReady = true;
