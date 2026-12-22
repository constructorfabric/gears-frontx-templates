# FrontX Standard Template

A complete, runnable **FrontX application** — a host shell wired to the FrontX
microfrontend runtime, a set of demo microfrontends, solution packages
(theming, i18n, state, auth, a development Studio), and the build/test tooling
to develop and ship it.

You are (typically) reading this inside a project that was scaffolded from this
template with the FrontX CLI:

```bash
npm install -g @gears-frontx/cli
frontx install github:constructorfabric/gears-frontx-templates//template-shell@main
frontx seed @gears-frontx/frontx-template-shell ./my-app
```

Coding agents: the project's root `AGENTS.md` is written by `frontx init` and
leads to this template's guidance in `.frontx/ai/@gears-frontx/frontx-template-shell/`.
Run `frontx init` in the project root if it has not been run there.

From here on, this repository is **your application**. This template gives you a
working starting point; what you build on top is yours.

## What you get

- **A host application** (`src-app/app`) — the shell that boots the FrontX
  runtime, renders the layout (menu, header, footer, screen container), and
  mounts microfrontends on demand.
- **The MFE runtime, pre-wired** — screens are contributed by microfrontends and
  appear in the menu automatically; no central screen registry to maintain.
- **Demo microfrontends** (`src-app/mfe_packages`, added separately via
  [`frontx-template-mfe`](https://github.com/constructorfabric/gears-frontx-templates/tree/main/template-mfe)) - `demo-mfe` (Hello World,
  Profile, Current Theme, UIKit Elements, Widgets Host), a minimal `_blank-mfe`
  to copy from, and two widget fixtures. A shell-only seed has zero MFEs; the
  host, build, and package-list pipeline all work with none present. These ship to be
  read and copied and stay out of your running app; `src-app/mfe_packages/README.md`
  says how, and how to run them anyway.
- **Solution packages** (`packages/`) — `react`, `framework`, `state`, `i18n`,
  `studio`, `auth`: the application-layer libraries the FrontX ecosystem
  deliberately does not bundle.
- **Theming, i18n, and a dev Studio** — CSS-variable theme tokens, translation
  scaffolding, and an in-app FrontX Studio panel for toggling mock APIs, themes,
  and language during development.

## Who it's for

Applications built from this template target teams delivering modern SaaS
control panels:

- **Cloud SaaS providers** needing multitenant architectures with tenant isolation and customization
- **Service vendors** building white-label solutions with per-customer branding and feature sets
- **Corporate software vendors** building control panels for complex business applications
- **System integrators** creating pluggable control panels with third-party integrations
- **Platform/IT teams** building internal tools and admin portals with role-based access control

## What you can build with it

This template is designed for the hard problems of modern control-panel UIs and
gives you a foundation for:

- **Multitenancy** — isolated data, configuration, and branding per customer/organization
- **Role-based access control** — permissions that show/hide/disable UI by user role
- **White-label support** — per-tenant branding and themes via the theme registry
- **Plugin ecosystems** — runtime-composable microfrontends without core code changes
- **Global enablement** — multi-language, RTL/LTR, locale-aware formatting
- **Flexible builds** — web today, with room to grow to desktop / on-prem / cloud
- **High customization** — configurable views, dashboards, and workflows

Its aim is to make powerful in-product UI development approachable — as capable
as hand-rolled control-panel engineering, but structured so AI agents and humans
can build and evolve screens together.

## Capabilities

- **Human-configurable UI core** — layout, styles, and build targets
- **Layout-safe screen generation** — AI/human code separation
- **Component & style consistency** — design-system enforcement
- **Modular screen architecture** — composable building blocks
- **Pluggable UI microfrontends** — a secure plugin ecosystem
- **Shared/private store & global/local state** — performance and offline-first
- **Unified API layer** — typed contracts and observability
- **Security, multitenancy & RBAC** — enterprise SSO and compliance foundations
- **Internationalization & localization** — global-deployment ready
- **Testing & quality gates** — an automated QA pipeline

## Building UI with AI

This template is optimized for AI + human co-creation of UI, in three stages:

1. **Drafts (AI-driven)** — an AI agent generates initial screen layouts from
   prompts, requirements, and any existing API specs. Multiple variants can be
   generated and compared; drafts stay isolated from production code.
2. **Mockups (AI-assisted, human-refined)** — designers and PMs refine drafts
   with visual and interaction detail, with the agent assisting on component
   selection and style consistency.
3. **Production (human-polished)** — engineers integrate mockups with business
   logic and APIs, then review, test, and ship. Production screens inherit the
   template's theming, i18n, and access-control capabilities.

The result: up to 10x faster UI development with maintainable, enterprise-grade
code.

## Requirements

- Node.js 24+
- npm 11+

## Getting started

```bash
# 1. Install dependencies
npm install

# 2. Build the solution packages
npm run build:packages

# 3. Start everything — host + any MFE dev servers present
npm run dev:all

# 4. Open the app
#    Host:  http://localhost:5173
```

A shell-only seed has no MFEs yet, so `dev:all` just runs the host (it runs
`packages:publish` after the MFE builds; restart `dev` or `dev:all` to pick up a
rebuilt MFE), and
`generated-packages.json` lists no packages — both expected, not
errors. Add MFE packages with `frontx add @gears-frontx/frontx-template-mfe .`
(after `frontx install github:constructorfabric/gears-frontx-templates//template-mfe@main`;
see [`template-mfe`](https://github.com/constructorfabric/gears-frontx-templates/tree/main/template-mfe)), then run `npm install` again -
`add` changes what the workspace glob matches, so the lock must be
regenerated — before the preview ports of its packages come up alongside the host (the example
packages, started only with `FRONTX_INCLUDE_TEMPLATE_EXAMPLES=1`, use `:3001` demo, `:3099` blank,
`:3201`/`:3202` widget fixtures, `:3301` lazy-import fixture). To add a screen to a
project that has the MFE template, run `npm run new:screen -- <slug> "<Title>"`
from the project root. Each preview
server runs on exactly the port its package's `preview` script declares, and the dev manifest
`publicPath` points the host there: when two packages declare the same port or a declared
port is taken, `dev:all` stops before building any screen package and names the
port and the packages.

The FrontX ecosystem packages (`@gears-frontx/mfes`, `@gears-frontx/gts-plugin`,
`@gears-frontx/api`) resolve from the npm registry at exact pinned versions.

See **[QUICK_START.md](QUICK_START.md)** for the hands-on development workflow —
creating screens and microfrontends, layout, state, styling, and commands. A
project starts with no sign-in;
`.frontx/ai/@gears-frontx/frontx-template-shell/guidelines/sign-in.md` says how
to turn it on when the project needs one.

## Project structure

```text
my-app/
├── src-app/                 # Host application
│   ├── app/                 # Shell: App, providers, wiring
│   │   ├── components/ui/   # App-owned UI primitives (shadcn)
│   │   ├── layout/          # CoreLayout: menu, header, footer, screen slot
│   │   ├── mfe/             # MFE bootstrap (reads generated-packages.json)
│   │   ├── themes/          # Themes over the ui-kit palette
│   │   ├── font.css         # Registers the kit's Inter face
│   │   └── globals.css      # Base reset and global styles
│   └── mfe_packages/        # Microfrontends (empty until `frontx add @gears-frontx/frontx-template-mfe`)
├── src/                     # Shared solution lib (api, gts, index.ts, layout-domain.ts)
├── packages/                # Solution packages: react, framework, state, i18n, studio, auth
├── public/                  # Static assets + generated-packages.json (dev), generated-menu-icons.json
├── scripts/                 # dev-all, build-mfes, packages:publish, menu icons
├── vite.config.ts           # Host Vite config (`vitePluginShell`)
└── .frontx/                 # Template provenance (managed by the frontx CLI)
```

## Scripts

| Script | What it does |
|--------|--------------|
| `npm run dev:all` | Build MFEs, then run the host + every MFE preview server together |
| `npm run dev` | Host only (rebuilds packages + MFEs, then Vite dev server) |
| `npm run new:screen -- <slug> "<Title>"` | Create a complete screen package under `src-app/mfe_packages/<slug>-mfe` from the `_blank-mfe` scaffold: package name, route, menu label, preview port, GTS ids, `npm install` unless `--no-install` |
| `npm run build` | Production build: the shell and every screen in `dist/`, deployable as one folder (see [Deploying the build](#deploying-the-build)) |
| `npm run build:packages` | Build the solution workspace packages |
| `npm run build:mfes` | Build all microfrontend packages |
| `npm run packages:publish -- --dist <shell dist>` | Replace the MFE packages of an already-built shell `dist/` with the ones present and built in this checkout, with no shell rebuild (see [Deploying the build](#deploying-the-build)); without `--dist` it writes the dev package list; `build`, `dev` and `dev:all` run it |
| `npm run generate:menu-icons` | Write the bundled menu icons (`public/generated-menu-icons.json`); `build`, `dev` and `dev:all` run it before `vite build` / `vite` |
| `npm run publish:release` | Lay a new release over the published folder without deleting the earlier ones (see [Publishing a release](#publishing-a-release)) |
| `npm run publish:prune` | Delete, by age, the files only superseded releases carry (see [Publishing a release](#publishing-a-release)) |
| `npm run preview` | Preview a production build |
| `npm run type-check` | Type-check the host app, packages, and MFEs |
| `npm run lint` | ESLint across the project |
| `npm run arch:deps` | Dependency-boundary rules check |
| `npm run test:unit` | Unit tests (package + host app + workspace MFEs) |

Set `FRONTX_TEST_TIMEOUT_MS` (a positive integer of milliseconds) to raise the
per-test and hook timeout for every test lane; unset or empty keeps 30000 ms.

## Deploying the build

`npm run build` writes one self-contained folder, `dist/`:

```text
dist/
├── index.html                    # the shell, with its import map and boot preloads
├── assets/                       # the shell's modules and styles, hashed names
├── shared/                       # the shell's shared units: <package>@<version>/<name>.<content hash>.js
├── generated-packages.json       # one record per MFE package, each with a manifestUrl and no manifest
└── mfe/<package>/                # one folder per screen package
    ├── remoteEntry.js
    ├── mf-manifest.json
    ├── mfe-manifest.<hash>.json  # the package's bare manifest, named by the hash of its bytes, publicPath mfe/<package>/
    ├── assets/                   # hashed names
    ├── labels/                   # optional per-language menu labels
    └── shared/                   # the screen's shared units, content hash in the name
```

A screen package's preview page, type bundles and build statistics stay out of
`dist/`. The shell is built with base `./`, reads `generated-packages.json` from
its own folder, and resolves each record's `manifestUrl` and each menu-label
dictionary `url` against that file; the MFE loader resolves each screen's
`mfe/<package>/` against the shell's page, which is served from that same
folder; nothing in the shell or the manifest names a domain or a path. Copy
`dist/` to any static host, at the root of a domain or under a sub-path
(`https://example.com/apps/console/`); no build-time URL is needed. The dev
package list and dev manifests in `public/` keep the preview-server addresses.
A screen package that writes addresses into its own files (a CSS `url()` to an image or font, an
imported asset URL) builds them against its own Vite `base`, so such a package
sets `base: './'` in its `vite.config.ts`; the `template-mfe` packages write
none.

**What the package list carries.** `generated-packages.json` is the shell's boot
file: one record per MFE package, with `domains`, `entries`, `extensions`,
`schemas`, `labelDictionaries` (`[{ language, url }]`) and `manifestUrl`, and no
manifest. `manifestUrl` is explicit in each record: in dev and in production
`mfe/<package>/mfe-manifest.<hash>.json`, relative to the boot file, the hash
being the content hash of the manifest's bytes; the shell has no address in code
and derives no path by convention. A manifest is never replaced in place: a tab
fetches the manifest of the package list it booted with. The file served there is the
bare manifest (`id`, `metaData` with `publicPath` and `sharedBase`, `exposes`,
`units`, `lists`; no wrapper keys), written with the corrected
`metaData.publicPath`: in `dist/` it is `mfe/<package>/`; in the dev `public/` it
is the MFE's preview-server address. Its base is taken in this order:
`--base-url` when given, a concrete `publicPath` the build wrote, the origin of
`manifest.remoteEntry` when its `mfe.json` authors one, otherwise `localhost`
at the port the package's `preview` script declares (its `dev` script when it
has no `preview`), and `/` when neither declares a port; `--preview-port
<package>=<port>` then replaces the port in the address of the package it names,
and fails when that address is not an absolute URL. A menu-label dictionary is never resolved
from an MFE's location, manifest or `publicPath`: each dictionary is listed as
`{ language, url }` with an explicit address written next to the package list
(production `mfe/<package>/<file>` relative to the boot file, dev the absolute
preview-server address), the shell resolves `url` against the boot file URL and
loads only the current language's dictionary, and a screen shows
`presentation.label` until it arrives or where the MFE ships none for that
language.

**On-demand manifests.** The shell registers domains, entries, extensions,
schemas and label dictionaries at boot for every package alike; it registers no
manifest at boot and prefetches none. A manifest is downloaded only when the entry's
package has no registered manifest, on a mount or on `load_ext`; nothing about an MFE is
downloaded or prepared before that. `provideManifest(entryId)` finds the record
whose `entries` include the entry (an unknown entry rejects with no request),
starts the fetch of `manifestUrl` inside the call with priority `high` and cache
`no-cache`, shares one in-flight fetch per package among concurrent entries,
aborts and drops a fetch that has not settled within 25 s so a retry sends a new
request, and keeps no copy after handing the manifest over. There is no manifest id check.

**Adding an MFE to a built shell.** Run the standalone command against the
already-built shell `dist/`; no shell rebuild is required:

```bash
npm run packages:publish -- --dist <shell dist>
```

It replaces `mfe/` and the package list with the MFE packages present and built
in this checkout, so every package the `dist/` should serve must be present and
built there: a package absent from the checkout is removed from the `dist/`. It
copies each package under `mfe/<package>/`, writes each
package's corrected bare manifest to `mfe/<package>/mfe-manifest.<hash>.json`
(every manifest before the package list that names it) and writes
`generated-packages.json` into that `dist/`. The shell build calls the same
command. Without `--dist` it is the dev mode: it writes
`public/generated-packages.json` and `public/mfe/<package>/mfe-manifest.<hash>.json`
(`publicPath` = the preview address; a run removes the manifests an earlier run left in `public/mfe/`), and `dev` and `dev:all` run it after the MFE
builds; restart them to pick up a rebuilt MFE. Menu icons come from the separate
`generate:menu-icons` script, not from `packages:publish`.

**Links and reloads.** Open the shell at its folder address with the trailing
slash (`/apps/console/`). Without the slash the page resolves its relative
addresses one folder up, so a host that does not redirect `/apps/console` to
`/apps/console/` needs that redirect. The shell names its screens in the query
string (`/apps/console/?screen=profile`), so every address it
writes is the shell's folder itself, and a reload or a shared link loads the
folder's `index.html` directly with no rewrite. If the host answers unknown
paths with `index.html` (a single-page fallback), use it only for paths below
the shell's folder and answer them with a redirect to the folder that keeps the
query string, not with the file itself: the shell's relative addresses resolve
against the requested path. Never answer a missing file under `assets/`,
`shared/` or `mfe/` with `index.html`: a missing module has to stay a 404, or the browser
reports a wrong content type in place of the missing file. Under `shared/` the
rule is a contract: the shell's cache fill trusts the content hash a unit
declares and computes none, so an unknown path there must return 404, never
`index.html`.

**Cache headers.** Only the hashed build output may be cached for long:

| Files | `Cache-Control` |
|-------|-----------------|
| `assets/*` and `mfe/*/assets/*`, and the files under `shared/` and `mfe/*/shared/` whose name ends in a content hash (`<name>.<64 hex characters>.js`) | `public, max-age=31536000, immutable` |
| everything else: `index.html`, `generated-packages.json`, `mfe/*/mfe-manifest.<hash>.json`, `mfe/*/remoteEntry.js`, `mfe/*/mf-manifest.json`, a file under `shared/` or `mfe/*/shared/` without a hash in its name, files copied from a `public/` folder | `no-cache` (revalidate on every request) |

A file without a hash in its name changes content under the same name on every
release, so a long cache on it would keep serving the previous release. Keep
files of your own out of a `public/assets/` folder, which would land under a
path cached as hashed.

**Content-Security-Policy.** A host that loads screens from other origins must
allow their stylesheet origins in `style-src` (or `style-src-elem`), not only
in `connect-src`. A blocked stylesheet keeps the screen
hidden: the shell's style gate reads it as failed as soon as the browser
reports it and shows the error card ("This screen could not be shown") in the
screen's place. The card does not name the cause. The shell writes one console
warning naming the stylesheet addresses that did not load, and the browser
console names the cause, with the blocked address and the directive.
The one-folder build above loads
every screen's stylesheets from the shell's own origin, which `'self'` covers.

### Publishing a release

**Keep the earlier releases.** Never replace the published folder and never
mirror it with deletion. After a release, a tab opened before it, or a stored
page or screen list, asks for files that are gone, and the visitor sees
"This screen could not be loaded" or an empty page. Publish lays each new
release over the published folder instead of replacing it. That includes each
package's manifest: it is named by the hash of its bytes, so the manifest of an
earlier release stays next to the new one and a tab that booted on the earlier
release's package list still fetches the manifest that list names; prune removes
it with the rest of that release's files.

**The two commands.** Run the first publish with `--dry-run` to see what it
would write without writing anything:

```bash
# 1. Preview the publish (writes nothing)
npm run publish:release -- --from dist --to <published folder> --dry-run

# 2. Publish the new release over the folder
npm run publish:release -- --from dist --to <published folder>

# 3. Later, on your own schedule, prune the superseded releases
npm run publish:prune -- --to <published folder>
```

`publish:release` copies the new release over the published folder and deletes
nothing: the earlier releases' files stay reachable, and the files are written
in an order that keeps a reader from seeing a pointer before its target - the
hashed files first, then the other fixed-name files, then every
`mf-manifest.json` (each names its own `remoteEntry.js`), then every
`mfe-manifest.<hash>.json`, then the package list, and the page (`index.html`) last. `publish:prune` is a separate
step: it deletes, by age, the files that
belong only to releases superseded at least 14 days ago by default
(`--keep-days` changes the window), and only when a file's bytes are still the
ones the dropped release recorded at its path, so a file put by hand at a
recorded path stays (and is reported as unknown); it never touches the
current release.
One publish or prune runs over one folder at a time: before the state is
read, the step takes a lock file next to the record
(`<published folder>.releases.json.lock`, one line: the process id and the
time it was taken), and after the run, successful or failed, the lock is
removed. A step that finds the lock already there refuses to run: either
another publish or prune is running over the folder, or an earlier run died
and left the file behind - once no step is running, remove it by hand and
run again. The script never removes the lock by itself. A `--dry-run` takes
no lock and writes nothing.

**The first run over a folder filled by hand.** Pass `--adopt-existing` to
`publish:release`: **it records every file already there, files put there by
hand included, and a later prune deletes those the newer releases do not
carry.** Without the flag the files already there are unknown: a file at a
path the release carries is replaced when its bytes differ and is then
recorded; a file at any other path is not written, not deleted and not
recorded. One refusal applies whenever a file is already there: when an
incoming content-hashed name exists in the published folder with different
bytes, the whole publish is refused, because a hashed name must never change
content.

**The record file.** The publish step records what it published in
`<published folder>.releases.json`, next to the folder. A static server does
not serve it, and it must be kept: the prune step deletes only the files the
record knows about.

**Cache headers.** The table above stays the same for a published folder:
content-hashed files (`assets/`, `shared/`, and the same folders under
`mfe/<name>/`) may be cached for a year as `immutable`; `index.html` and
`generated-packages.json` must be revalidated on every request
(`Cache-Control: no-cache`); a missing file must answer 404, never the page,
and a 404 must not be cached. The headers do not replace keeping the earlier
files: revalidating a file the prune or a full upload has removed still fails.

**The limit.** A tab or a stored page older than the keep window still fails
after a prune removes its files. A hosting service that replaces the whole
site on each deploy needs the earlier files carried into each new upload: run
the publish step into a kept folder and upload that folder.

**File ownership.** The script writes files as the user that runs it. If the
published folder has a fixed owner and group, restore them afterwards:
`chown -R <owner>:<group> <published folder>`.

**Post-deploy check.** After the upload, check that the page (`index.html`)
and the list (`generated-packages.json`) answer 200 with
`Cache-Control: no-cache`, and that one hashed file of the previous release
still answers 200.

**Protocol.** HTTP/2 is required for production: serve `dist/` over it. The
shell boots from many small shared units requested in one parallel batch;
HTTP/1.1 queues requests per connection, so boot is slower.

**When a screen does not load.** A screen whose files fail to load shows an
error state with a Retry in its place, and navigation and the other screens
keep working. Retry repeats the navigation that failed with its own history
intent: a failed menu click still adds its history entry, a screen the address
opened is mounted without writing one. A manifest that fails to load (network
error, non-2xx response or invalid JSON) shows the same state; its message names
the package and the address, the shell retries nothing by itself, and the next
mount or `load_ext` fetches the manifest again.

A screen that reads the shell's own files by an absolute address (the
`demo-mfe` widgets host fetches `/generated-packages.json`) works only at
the root of a domain until screens can learn the shell's address.

### When a screen fails after a release

A tab opened before a release keeps the package list it fetched at boot, and
the text of each manifest it was handed. When
the published folder is replaced (the earlier files are gone), the next screen
that tab opens asks for files the new release renamed, and shows "This screen
could not be loaded" with Retry; Retry cannot help, because it repeats the
same request against the list still in memory. Once that failure is settled
(`releaseRecovery.ts`), the shell fetches, with `no-cache`, the package list and
that screen's package manifest once more: when either differs from the kept
text, it is a new release and the tab reloads itself once, straight onto the
screen the visitor asked for (`?screen=<token>`); the latch the reload writes
(`sessionStorage`, one record per site base, never cleared) keeps every later
detection in the same tab on the card, so a tab reloads by itself at most
once. When the manifest was never obtained, only the package list is compared.
When both are unchanged, or the request fails or times out (5 s), today's card
stays as it is.

The self-reload is one field of the shell's release-recovery configuration
(`releaseRecoveryConfig`, next to `bootstrap.ts`), with two values:
`reload` (the default, described above) and `prompt`, which never reloads by
itself and offers the card with "A new version is available" and a Reload
control at once:

```ts
// main.tsx, before the first render
import { releaseRecoveryConfig } from '@/app/mfe/releaseRecovery';

releaseRecoveryConfig.mode = 'prompt';
```

The card is the container's `NewVersion` prop, like the error state's
`LoadFailed`: an app built on the UI Kit passes `ScreenNewVersion` next to
`ScreenLoadFailed` (`App.tsx` does), and a project without the kit gets the
plain card with the same words.

An app that holds unsaved input can keep the tab from navigating away: before
it reloads, the shell dispatches a cancelable `frontx:release-reload` event on
`window`, with the address it would reload to in `detail.url`. Preventing the
event gets the card with the Reload control instead:

```js
window.addEventListener('frontx:release-reload', (event) => {
  if (hasUnsavedInput()) event.preventDefault();
});
```

The limits: the recovery runs after a failure, it does not keep an old tab
working - keeping the earlier release's files does (see
[Publishing a release](#publishing-a-release)). A blank page from a stored
page is not covered by it (a page that never boots cannot run it), and
neither is the nested widgets host: the `demo-mfe` lifecycle-widgets-host keeps
its own `provideManifest` with the same rules and has no release recovery.

### When the shell itself does not boot

The recovery above needs the running app. When a file of the shell's own boot
never arrives (a stored page naming an entry chunk the release renamed, or a
dropped connection failing one of the boot's shared files), the visitor would
see a blank page. `index.html` carries a fallback for that: a hidden
`data-boot-fallback` element with a short text, one line of advice and a
Reload link, plus a `<noscript>` line for a browser without scripts. A small
inline script in the same file (no file of its own that could fail; every
client build registers it with the CSP, whether or not the build shares
anything: under a nonce policy it carries the same nonce the build stamps on
the tags it injects, the inline import map's among them, under a
hash policy it needs a token of its own, which the build prints as "boot
fallback script CSP source") reveals the fallback when
a module script or a boot preload of the page's own origin reports an error,
when the app's render fails (`main.tsx` hands it the error message), or when
nothing has mounted within 30 s; that last reveal is soft ("Loading is taking
longer than expected.") and a later mount dismisses it. The boot-list fill
never reveals anything on its own: a failed unit before the app has mounted
does not mean the app cannot start, an MFE load refetches what the cache
lacks. `ShellCacheFill` only hands the failed unit's address and status over
(`window.__bootFallback.note`); the fallback keeps them and shows them as the
detail line if it is revealed for another reason. The app dismisses the
fallback once it has mounted (`main.tsx`, through `app/bootFallback.ts`) and
removes the reserved `_reload` parameter the Reload link adds to the address,
so a reload from the fallback bypasses a stored page without changing what
the router reads (`_reload` is outside the address grammar's route keys, and
every other parameter and the fragment are kept).

## Tuning the boot for slow connections

The build shares the packages your shell imports between the shell and its
screens (`vitePluginShell` in `vite.config.ts`). The shell fetches the shared
files its boot evaluates straight away; what only a lazily loaded chunk imports
is not fetched ahead of the boot. Three levers let a company shorten the boot
further, most useful for users on a high-latency HTTP/1.1 connection, where
every extra request costs a round trip.

**`include`: a lighter shell.** `include` names the packages to share; the
packages they depend on at runtime are shared with them, and the build report
lists the whole set. Leave it unset to share every package the build graph
imports (the default), or name the few packages you want shared so the shell
loads fewer shared files. `include` and `exclude` are mutually exclusive:
setting both fails the build, so replace the `exclude` list this template
ships in `vite.config.ts` when you switch to `include`.

```ts
vitePluginShell({ include: ['react', 'react-dom'] });
```

The cache fill starts when the fill chunk has loaded, which is after the shell
entry has run (document order) and after the MFE handler has published the realm
cache; it does not wait for window load. It fetches at low priority with cache
`'force-cache'`, so the boot's HTTP-cache copies serve it when `dist/` is served
with cacheable headers. Fill and MFE loads join each other's in-flight entries,
whichever publishes first, so a unit is downloaded once, and an MFE waits only
for the units it needs, never the whole fill.

**`include: []`: a fully native shell.** An empty list shares nothing with the
shell. The shell then boots from its own `dist/` files only, like any Vite
application, with no import map and no cache fill, and the screens
still share their dependencies among themselves.

```ts
vitePluginShell({ include: [] });
```

**`load_ext` in an extension's init actions: early loading.** An extension
declares lifecycle hooks, and the `init` stage runs when the shell registers the
extension. An `init` actions chain that runs `load_ext` with an extension as the
subject (itself, or another extension) loads that extension and its shared
files before anyone opens it, so the first open finds them in the cache. It
follows the same path as a mount (`LoadExtHandler`, then
`DefaultMountManager.loadExtension`, then the handler load): the first one to
need a package's manifest downloads it, and a mount after `load_ext` requests
nothing more. An
`init` chain that runs `mount_ext` on itself mounts the extension at startup.

```json
{
  "stage": "gts.frontx.mfes.lifecycle.stage.v1~frontx.mfes.lifecycle.init.v1",
  "actions_chain": {
    "action": {
      "type": "gts.frontx.mfes.comm.action.v1~frontx.mfes.ext.load_ext.v1~",
      "target": "<domain id>",
      "payload": { "subject": "<extension id>" }
    }
  }
}
```

**High-latency HTTP/1.1.** A browser opens a handful of connections per origin
on HTTP/1.1, so a long list of shared files queues behind them. Production
serves the build over HTTP/2; on an HTTP/1.1 connection, combine the levers: shrink the
shared set with `include` so the shell has fewer files to fetch, and load the
startup extensions early with `load_ext` so their files are fetched while the
shell renders instead of when the user opens them.

## Tech stack

- **React** + **TypeScript** + **Vite** with **Module Federation** for MFEs
- **CSS Modules** on CSS-variable theme tokens, with `@gears-frontx/ui-kit`
  components first and a few app-owned primitives (shadcn/ui based).
  `@gears-frontx/ui-kit/theme.css` is the one palette: the themes in
  `src-app/app/themes/` declare the shell's own tokens and override a kit
  token only on purpose (the Dracula themes override all of its colours).
  `src-app/app/font.css` registers Inter, the face the kit names first in
  `--font-sans` and `--font-heading`; a project that wants another face
  overrides those two tokens, registers its face, and drops that import.
- Built on the FrontX ecosystem: `@gears-frontx/mfes` (runtime),
  `@gears-frontx/gts-plugin` (type system), `@gears-frontx/api` (API layer)

## Upgrading

This project records its template provenance under `.frontx/`. When a newer
template version is released, upgrade with the FrontX CLI — changes are shown as
a reviewable change set before anything is written:

```bash
frontx upgrade . <targetVersion>
```

> **Multi-template repositories.** `frontx upgrade` is not yet supported once a
> second template has been added (e.g. after `frontx add @gears-frontx/frontx-template-mfe`) -
> it currently reads a single provenance record. Upgrading a shell+mfe project
> is not supported in this release.
