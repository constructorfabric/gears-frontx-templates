# template-dashboard: development harness

This folder holds the dashboard template's architecture documents (`architecture/`) and its two packages under `src-app/mfe_packages/`: `dashboard` (the contract, the bundle schemas, the dashboard root with its runtime and cell frame, the base served file and a mock host) and `widgets` (the catalog widgets, their MFE lifecycles, and one Module Federation widget bundle per type under `bundles/`, built by `build-bundles.mjs`). A product team embeds a dashboard as described in [docs/embedding.md](docs/embedding.md). The `package.json` here is a development harness, not part of the template: it installs both packages as workspaces and runs their type check and tests in one place.

```bash
npm ci
npm run type-check
npm test
```

The harness resolves two `@gears-frontx` packages from local sources through the `overrides` of its `package.json`, the same redirect template-mfe's harness makes, and the same two paths in its `devDependencies` (npm does not apply an override to a workspace's own direct dependency, so the root link is what satisfies the widgets pin): `@gears-frontx/vite-plugin-mfe-gts` from `../template-mfe/packages/vite-plugin-mfe-gts` (the plugin the widget bundle build runs through) and `@gears-frontx/unit-producer` from `../template-shell/packages/unit-producer` (the producer the plugin derives the shared set and mints shared units with). npm links a `file:` dependency to its directory and the harness reads both packages from their built `dist`, so both must be built before the dashboard is installed and its widgets are built, and the shell's packages must be built before the plugin that consumes their dist:

```bash
cd ../template-shell && npm ci && npm run build:packages
cd ../template-mfe && npm ci && npm run build --workspace=@gears-frontx/vite-plugin-mfe-gts
cd ../template-dashboard
```

`@gears-frontx/ui-kit`, `@gears-frontx/mfes` and `@gears-frontx/gts-plugin` stay on their published versions: their sources live in gears-frontx, not in this repository, so the harness resolves what a product's copy resolves.

## Node, registry and rough timings

- Node: the repository root asks for Node `>=24.14.0` and npm `>=10.0.0` in its `engines` field, with `engine-strict=true` in its `.npmrc`. The commands here were run with Node 25.1.0 and npm 11.6.2.
- Registry: the lockfile resolves all 367 packages from the public npm registry. A user-level npmrc that points a scope such as `@gears-frontx` at a registry that is not running makes installs wait on it. Install with a clean user config instead:

```bash
export NPM_CONFIG_USERCONFIG="$(mktemp)"
printf 'registry=https://registry.npmjs.org/\n' > "$NPM_CONFIG_USERCONFIG"
npm ci
```

- Timings: rough numbers. `npm ci` takes about 2 minutes (113 s). `npm run build:widgets` on the 15 bundles takes about 72 s one at a time and about 31 s at 4 at a time (the `--jobs` default), with a peak of about 3 GB of memory. All 15 at once takes about 17 s and about 10 GB. `npm run dev:host` reports Vite ready in under a second and answers the first page request about 5 s after the command starts.

## Dev preview

`preview/` is a dev-only page that mounts the dashboard area, the cell frame and the catalog widgets in a real browser, over invented, vendor-neutral demo data. It is not part of the template and no template manifest ships it. It checks layout, themes, legends, tooltips, the larger view and drill-down of the widget components by eye and with browser tools.

```bash
npm run dev:preview   # serves http://127.0.0.1:5199/
```

Query options:

- `?theme=light` or `?theme=dark` sets the kit theme; without it the page follows the system colour scheme.
- `?view=grid500` shows one grid of 500 rows on one page, mounted by the "Mount grid" button, for timing the first render, a sort and scrolling.

## Browser label spec

`browser/` is a dev-only page and Playwright spec that draws the real `CartesianChart` and `RadarChart` with the kit theme in Chromium, at ranges of chart sizes and with real letter widths, and checks the labels of the category axis and of the radar's axes: they must not overlap another measured label, pass the edge of `svg.recharts-surface` or cover a legend item, including labels turned by 45 degrees; value-axis labels are not measured. It also checks that a chart with a legend draws one visible item per series with a non-empty box, and that enough cases at smaller sizes keep every label instead of hiding them where they fit. It is not part of the template and no template manifest ships it. Playwright is installed only at the repository root, so the spec has no script in `template-dashboard/package.json`. From the repository root, after `npm ci` and `npx playwright install chromium`, run:

```bash
npx playwright test -c template-dashboard/browser/playwright.config.ts
```

The config builds `browser/` into `browser/dist` and serves it with `vite preview` on `http://127.0.0.1:5298/` while the tests run.

## Dev host

`host/` is a dev-only plain React application with no FrontX shell. It embeds the demo dashboard as a component, through the real runtime, on the mock host: the served file, the GTS registration, the widget MFEs in their shadow roots and every binding run as in a product. Its own bundle holds no widget: it loads each widget type at runtime from its bundle, which the dev server serves from `src-app/mfe_packages/widgets/dist/` under `/widgets/`. `host/widget-bundles/` holds a product widget type the host never saw, a bundle that throws while it loads and an entry whose bundle files are missing (see [docs/embedding.md](docs/embedding.md#try-it)). They are dev-only fixtures of the host app, not shipped widgets, and name their types under `frontx.test`, the namespace for test and fixture ids; a product names its own types with its own vendor segment in place of `frontx.test`.

```bash
npm run build:widgets                 # every bundle under src-app/mfe_packages/widgets/bundles, into its dist/
npm run build:widgets -- summary_card # one bundle only, after an edit that touches only that widget
npm run dev:host                      # serves http://127.0.0.1:5198/
npm run build:host && npm run preview:host   # the production build, on http://127.0.0.1:5197/
```

`build:widgets` is needed once per clone or worktree, since `dist/` is not committed, and again after a change to widget code: the dev server serves the built bundles, not the widget sources, so an edit shows only after its bundle is rebuilt. It reads the files from `dist/` on every request (`cache-control: no-store`), so a rebuilt bundle shows on the next page load without restarting `dev:host`. With the bundles built, `dev:host` draws the dashboard within a few seconds; the first page load after a fresh `npm ci` takes longer while Vite prebundles the host's dependencies. An edit to code that several widgets share (`src-app/mfe_packages/widgets/src/`) needs every affected bundle rebuilt, so the full `build:widgets` is the safe choice there. The bundles build in parallel child processes, by default 4 at a time (fewer on a machine with fewer cores, and never more than one per bundle); `WIDGET_BUILD_JOBS` or `--jobs N` sets another number (it may be above the core count), for example `npm run build:widgets -- --jobs 2`. A failed bundle stops new ones from starting, the build exits 1 naming the failed bundles; a run that names bundles rewrites `dist/widgets.json` when it succeeds, starting from the list it finds there, the one the build itself writes, and adding the bundles it built, and leaves it as it was when it fails; a list that is not a list of addresses, or one that names an address under another `WIDGET_BUNDLE_BASE`, stops the run before anything builds, an entry with no part of its own in `dist/` is dropped with a warning, and the fallback says it is listing every part directory; only when no list is there to start from, after a failed full build say, does it name every `dist/*/widget.gts.json`; the full build owns the catalog of its out dir: it removes `dist/widgets.json` before the first bundle builds and, when every bundle built, writes it from the bundles of this run only, so a part directory an earlier build left in `dist/` stays on disk but is no longer listed, and nothing loads it. When every bundle of a full build built, the build also names in one line the part directories of `dist/` holding a `widget.gts.json` that this build did not list, and prints nothing when there are none. A second bundles directory is built by name after the full one, so its parts stay on the catalog of the shared `dist/`: see [Add a widget type of the product](docs/embedding.md#add-a-widget-type-of-the-product).

Query options: `?theme=dark`, `?dashboard=<dashboard id>`, `?delay=<ms>` (the mock host's answer delay).

The page opens the "Engineering delivery" dashboard: 29 cells that use all 15 widget types (6 cartesian charts, 4 metric cards, 3 pie charts, 3 markdown cards, 2 heatmaps, 2 grids, and one each of `summary_card`, `ranked_list_card`, `progress_list_card`, `radial_progress`, `radar_chart`, `treemap_chart`, `waterfall_chart`, `funnel_chart` and `activity_feed`). One cell, "Incidents (failing API)", shows "This widget cannot be shown" with a "Try again" button on purpose: its data request fails on the mock host.
