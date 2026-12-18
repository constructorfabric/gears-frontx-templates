import { useId, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@gears-frontx/ui-kit/theme.css';
import { Button, Heading, Text, ToggleGroup, ToggleGroupItem } from '@gears-frontx/ui-kit';
import { Dashboard, DashboardRoot, kitScopeOf, type MarkPick } from '@gears-frontx/frontx-dashboard-root';
import { createMockHost, DEMO_DASHBOARD_ID } from '@gears-frontx/frontx-dashboard-root/mock';

import './host.css';

/*
 * A plain React application with no FrontX shell that embeds a dashboard as a
 * component: it creates one dashboard root with a host that answers the
 * root's requests (here the mock API) and renders <Dashboard>. Dev-only, not
 * part of the template. The widgets are not in this app's bundle: the root
 * loads each one from its own widget bundle, named by the served widget list
 * the dev server serves at /widgets/widgets.json (build them first with
 * `npm run build:widgets`). Query: ?theme=dark|light, ?dashboard=<id>, ?delay=<ms>.
 * The host owns the dashboard's variables: it keeps the period and draws its
 * control outside the dashboard, and passes the value through `variables`.
 */

const params = new URLSearchParams(location.search);
const PERIODS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
];
const root = new DashboardRoot({ host: createMockHost({ delayMs: Number(params.get('delay') ?? 300), widgetList: '/widgets/widgets.json' }) });

/** The one pick the host keeps: the last mark pick a widget with drill_down "host" handed over. */
function markText(pick: MarkPick): string {
  const where = `${pick.widgetId} (${pick.role} of ${pick.dashboardId})`;
  const at = pick.series === undefined ? `row ${pick.row}` : `row ${pick.row}, series ${pick.series}`;
  return `${at} of ${where}, values: ${JSON.stringify(pick.values)}`;
}

function App() {
  const [theme, setTheme] = useState(params.get('theme') ?? 'light');
  const [dashboardId, setDashboardId] = useState(params.get('dashboard') ?? DEMO_DASHBOARD_ID);
  const [shown, setShown] = useState(true);
  const [period, setPeriod] = useState('30d');
  const [pick, setPick] = useState<MarkPick | null>(null);
  const periodLabel = useId();
  document.documentElement.dataset.theme = kitScopeOf(theme);
  return (
    <main className="host">
      <div className="host-bar">
        <Heading typography="heading-1" render={<h1 />}>Dashboard host</Heading>
        <Button variant="outline" size="sm" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? 'Light theme' : 'Dark theme'}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setShown(!shown)}>
          {shown ? 'Leave the dashboard' : 'Open the dashboard'}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setDashboardId(dashboardId === DEMO_DASHBOARD_ID ? 'gts.frontx.dashboard.dashboard.dashboard.v1~00000000-0000-4000-8000-000000000000' : DEMO_DASHBOARD_ID)}>
          {dashboardId === DEMO_DASHBOARD_ID ? 'Open an unknown dashboard' : 'Open the demo dashboard'}
        </Button>
      </div>
      <div className="host-bar">
        <Text typography="label" tone="muted" render={<span id={periodLabel} />}>
          Period
        </Text>
        <ToggleGroup
          aria-labelledby={periodLabel}
          size="sm"
          spacing={0}
          value={[period]}
          // Single selection: pressing the selected option again keeps it.
          onValueChange={(next: string[]) => next[0] !== undefined && setPeriod(next[0])}
        >
          {PERIODS.map((option) => (
            <ToggleGroupItem key={option.value} value={option.value}>
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="host-bar">
        <Text typography="label" tone="muted" render={<span />}>
          Last mark pick
        </Text>
        {/* One line of the last mark pick a widget handed over: row, series, cell and values, as onMarkPick brought them. */}
        <Text typography="meta" render={<span data-testid="mark-pick" />}>
          {pick === null ? 'none yet' : markText(pick)}
        </Text>
      </div>
      {shown ? (
        <Dashboard
          root={root}
          dashboardId={dashboardId}
          theme={theme}
          language="en"
          variables={{ period }}
          onMarkPick={(next) => setPick(next)}
        />
      ) : null}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
