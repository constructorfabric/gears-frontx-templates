# Guideline: The `src-app/mfe_packages/*` Contract

template-shell discovers, builds, and lists MFE packages under
`src-app/mfe_packages/*` **by convention, not by name** — none of the shell's
scripts or configs reference a specific MFE package name (only glob/scan). This
is the concrete, code-verified shape every directory under that path must have
to be picked up. It is the same shape `template-mfe` ships (`demo-mfe`,
`_blank-mfe`, `widgets-fixture-a`, `widgets-fixture-b`); any other source of MFE
packages (hand-authored, generated, a different template) must match it too.

This guideline is a snapshot of what the shell-owned scanners actually check —
not a separate spec. If the scanners change, this file must be updated to match
(`scripts/lib/mfe-tools.ts`, `scripts/publish-packages.ts` and the `scripts/publish-packages/` modules folder).

## Directory-level rules

- Must live directly under `src-app/mfe_packages/<name>/`.

Three scanners read this directory: the package-list writer
(`packages:publish`), dev/build discovery (`getMFEPackages`, behind
`dev:all` and `build:mfes`), and `type-check:mfe`. Every rule below holds in all
three, on one shared predicate per rule rather than a copy each.

- A package never imports shell code. Like an independent repository, it
  declares the shell contract ids it uses itself (shared-property ids, domain
  ids, the GTS schemas it registers) in its own source, and carries its own
  copy of any helper it needs, such as a mock plugin.
- `<name>` must not start with `.` and must not be `shared` — all three exclude
  these (`shared` is reserved for cross-MFE helper code the isolation boundary
  still applies to; it is never itself an MFE).
- A package whose `mfe.json` declares `"templateExample": true` is excluded by
  all three as well. It is content a template ships to be read and copied - a
  worked example, or the scaffold new packages are copied from - and a project
  that registered it would offer screens nobody asked for. Setting
  `FRONTX_INCLUDE_TEMPLATE_EXAMPLES` to exactly `1` puts those packages back
  into all three at once, for a run that means to watch the shipped examples
  work. A package copied from a flagged scaffold **must drop the flag**, or the
  copy is invisible to the shell for the same reason the scaffold is; the
  `add-mfe-package` procedure strips it as part of the copy so this cannot be
  forgotten. The root `workspaces` glob is not one of the three - it installs a
  flagged package unconditionally, so `npm install` keeps working on a scaffold.
  The compile guarantee for a flagged example rests on `type-check:mfe` with
  `FRONTX_INCLUDE_TEMPLATE_EXAMPLES=1`, which the `template-validate` composition
  job in CI sets for exactly that reason: every package it composes is a flagged
  example, so without the opt-in it would compile nothing.

## Required files

1. **`package.json`** with a `preview` or `dev` script that carries a literal
   `--port <N>` flag (e.g. `"preview": "vite preview --port 3010"`).
   `scripts/lib/mfe-tools.ts`'s `getMFEPackages()` (used by `dev-all.ts` and
   `build-mfes.ts`) tries `preview` first, falls back to `dev`, and extracts the
   port with `/--port[=\s]+(\d+)/`, so both spellings match: `--port 3010` and
   `--port=3010`. A script that carries neither is silently skipped with a
   warning.
   The port is strict and the package's own: the dev manifest's `publicPath` addresses the
   package at it, so `dev:all` stops before building any screen package when two
   packages declare the same port or the port is taken on a loopback address,
   naming the port and the packages, and starts the preview with `--strictPort`
   so it never moves to another port (`scripts/lib/preview-ports.ts`). `dev:all`
   starts every package with `npm run preview -- --strictPort`, so a package
   needs a `preview` script to be started; a `dev` script only supplies the port.
2. **`mfe.json`** at the package root. This is the actual discovery predicate
   `packages:publish` checks for — a
   directory without it is invisible to the package list even if it has a
   valid `package.json`. Declares `manifest` (this package's own MF manifest
   ID), `entries[]` (plain GTS entities: an id plus required shared properties
   and actions, naming no manifest, module or asset), `extensions[]` (domain +
   presentation metadata per screen or widget the package contributes) and the
   required top-level `exposes` build config, which binds each entry to the
   exposed module that serves it: each key is an exposed module name (the same
   name as in the `exposes` map of `vite.config.ts`) and its value lists the
   ids of the `entries[]` that module serves (an entry bound by no expose, or
   by two, fails the build), plus the optional `templateExample` flag
   described above. Optional `labelDictionaries[]` entries name a supported language code (`gts.frontx.i18n.lang.code.v1~`, each at most once) and a JSON file relative to the MFE's served root (each item is `{ language, file }`, author input). Put those files in `public/labels/`. Each is an instance of `gts.frontx.i18n.dict.screen_labels.v1~`: `type` set to that id, `language` equal to the manifest entry's, and `labels` as `{ extension, label }` items naming only this package's own screen extensions, each once, with a non-empty label (the `template-mfe` `navigation-contribution` guideline shows one). `packages:publish` fails on a missing or non-conforming file and writes each dictionary into the package's record in `generated-packages.json` as `{ language, url }`, `url` the explicit address where the file is served (production `mfe/<package>/<file>` relative to the boot file, dev the absolute preview-server address). The shell resolves `url` against the boot file URL and loads only the current language's dictionary; a dictionary is never resolved from an MFE's location, manifest or `publicPath`. A dictionary that cannot be loaded at runtime is ignored and the menu shows `presentation.label`. See the `gts-id-conventions` guideline in the `template-mfe`
   AI bundle for the ID taxonomy these fields use.
3. **`vite.config.ts`** that runs the framework plugin plus
   `vitePluginMfeGts(...)` (imported from
   `@gears-frontx/vite-plugin-mfe-gts`, a normal dependency of the package).
   `vitePluginMfeGts` owns Module Federation itself — it configures
   `@module-federation/vite` internally (federation name derived from the
   package's `package.json` `name`, fixed `remoteEntry.js`, `shared` always
   `{}`, `manifest` always `true`) and enforces the build settings
   (`target: 'esnext'`, `modulePreload: false`, `minify: true`,
   `cssCodeSplit: true`); adding `federation()` by hand is a build error and
   a conflicting build setting is warned about and ignored. The MFE declares
   only its `exposes` map — passed to `vitePluginMfeGts({ exposes })`.
   Building without
   `vitePluginMfeGts()` fails the package build with an explicit error
   naming the missing plugin. The shared set is derived from the build
   graph — every bare package the code imports, whichever `package.json`
   section declares it, plus the runtime dependencies of `dependencies` and
   non-optional `peerDependencies`, with a `share.exclude` opt-out — and the
   plugin externalizes it by root package name; there is no `sharedDeps` constant
   and no `rollupOptions.external` to keep in sync. Every shared package
   the MFE imports is declared in its own `package.json` at an exact
   version, so it resolves from the package's own root without relying on
   hoisting, and `policy:template-pin-drift` checks its version.

## Build-output contract (produced by `vite build`, consumed by the shell)

- `dist/mf-manifest.json` — the raw Module Federation manifest, written by
  `@module-federation/vite` itself.
- `dist/mfe-manifest.json` — the **enriched** manifest `vitePluginMfeGts()`
  writes in its `closeBundle` hook: `mfe.json` merged with
  `dist/mf-manifest.json`'s `metaData`/`exposes`, closed to the contract the
  runtime reads: the manifest carries only `id`, `metaData` (`publicPath`,
  `sharedBase` when the shared output lives under one directory), `exposes`
  (per exposed module K: `entries` the ids it serves, `module` its entry chunk
  and `css` its stylesheets), `units` (every shared unit once)
  and `lists` (the fetch list of each exposed module, naming units by content
  hash). Entries are pure GTS entities: they name no manifest, module or
  asset.
  `packages:publish` reads **this** file, not
  `mf-manifest.json` directly, and throws if it is missing or was not built by
  a `vitePluginMfeGts()`-configured pipeline.
- `npm run packages:publish -- --dist <shell dist>` (also called by `npm run build`)
  works on an already-built shell `dist/`, with no shell rebuild. It replaces the
  shell `dist/`'s `mfe/` and package list with the packages present and built in
  this checkout (every package the `dist/` should serve must be present and
  built; one absent from the checkout is removed from the `dist/`), copying each
  package's `dist/` under the shell's `dist/mfe/<name>/`, leaving
  out `index.html`, `mf-stats.json`, every top-level `@mf-types` entry and
  `mfe-manifest.json`; writes the package's corrected bare manifest (the
  `mfe-manifest.json` content with `metaData.publicPath` = `mfe/<name>/`) to
  `dist/mfe/<name>/mfe-manifest.<hash>.json`, named by the content hash of its
  bytes; and writes `dist/generated-packages.json`, after every manifest.
  Everything else a package build writes (`remoteEntry.js`, `mf-manifest.json`,
  `assets/`, `shared/`, its `public/` files) is deployed.
  `packages:publish` refuses a manifest id that two packages declare, naming both,
  before writing anything.
- `generated-packages.json` holds one record per MFE package: `domains`,
  `entries`, `extensions`, `schemas`, `labelDictionaries` (`[{ language, url }]`)
  and `manifestUrl`, and no manifest. `manifestUrl` is explicit: in dev and prod
  `mfe/<name>/mfe-manifest.<hash>.json`, relative to the boot file; the shell has no
  address in code and derives no path by convention. A manifest is never replaced
  in place, so a tab fetches the manifest of the package list it booted with. The
  file served there is the
  bare manifest object (`id`, `metaData{publicPath, sharedBase}`, `exposes`,
  `units`, `lists`; no wrapper keys).

## Shared dependencies

The shared set is derived, not listed: `vitePluginMfeGts()` shares every
bare package the MFE's code imports, whichever `package.json` section
declares it, plus the runtime dependencies of its `dependencies` and
non-optional `peerDependencies` (`share.exclude` opts out, rejected when a
shared package depends on the excluded one). Rollup leaves their imports
bare through the plugin's `external` predicate. In `closeBundle`
`@gears-frontx/unit-producer` splits each shared package into
content-addressed **units** under `dist/shared/` by entry-point chunking: one
chunk per entry point (its `exports` subpaths and the modules a public barrel
re-exports), with the internals two entry points share in shared internal
chunks. The split is computed from the package's own complete entry set, so
every consumer gets the same bytes. Each exposed module gets a **fetch list**
naming the units (and own chunks) it needs; the enriched manifest holds each
unit once in `units` and every list once in `lists`, keyed by exposed module
and, for a lazy target's list, by the target's chunk location; a shared
package the code imports dynamically by bare specifier is keyed by that bare
specifier, the key the runtime looks a bare `__frontx_lazy` argument up under.
Within one producer version, unit bytes depend only on `package@version` —
byte-identical builds dedupe across MFEs and the host by content hash. The
specification is `cpt-template-shell-feature-unit-producer-output`; template-mfe's
build plugin owns the assembly of the lists.

Consumer-side, the plugin rewrites the MFE's named imports from a shared
package's barrel to the defining modules (only for packages declaring
side-effect freedom; explicit side-effect imports are never rewritten), so the
fetch list names just the units that define the used bindings. A rewrite
no produced unit answers falls back to the barrel in the emitted chunks;
the build report lists every kept barrel with its reason.

In `mfe.json`, `share.exclude` is the way a package leaves the shared set — and
only when no shared package depends on it (the plugin's `exclude` and `include`
options do the same from `vite.config.ts`). There is no per-import opt-out and no externals list
to edit.

## CSS delivery into shadow roots

MFE screens render inside open shadow roots, and shadow roots do not see the
host document's stylesheets by default. Three delivery paths exist; pick by
what the package owns:

1. **No package-owned CSS.**
   `ThemeAwareReactLifecycle.adoptHostStylesIntoShadowRoot()` clones every host
   `<style>`/`<link>` into the shadow root. A package that only composes UI-kit
   components writes no stylesheet itself; its kit component CSS still
   reaches the shadow root through its manifest (path 2).
   The copy is taken once, at mount, from the host `<head>` as it is then. A
   stylesheet the host adds or changes later — a lazily loaded chunk's CSS, a
   rule a CSS-in-JS library inserts after mount, a Vite dev-mode update —
   reaches a mounted MFE only on its next remount. Everything this path relies
   on is in the head before any MFE mounts: the shell's entry
   (`src-app/app/main.tsx`) imports `globals.css`, which holds the base
   reset. What the copy carries is the host's own stylesheets: globals, the
   theme tokens, and the kit CSS of the components the host itself uses (the
   kit is a shared package, so `vitePluginShell()` imports each used
   component's stylesheets where the host imports the component, and the
   host's own CSS carries them); a screen's kit CSS arrives through its
   manifest (path 2), not through this copy. Theme changes are not affected: the shell's theme variables reach the
   shadow root through CSS inheritance, not through the copy.
2. **Package-owned CSS imported plainly (the default).** A plain
   `import './styles.css'` or a CSS Module (`import styles from
   './x.module.css'`) is extracted by Vite into a CSS file per chunk
   (`build.cssCodeSplit: true`, which every package in `template-mfe` sets),
   and the host injects into the shadow root exactly the CSS files
   `dist/mfe-manifest.json` lists for the expose (`exposes[K].css`).
   `@module-federation/vite` lists only the CSS of the expose's own chunk; when
   several exposes import one styled module, Rollup puts its CSS into a chunk
   they share, and federation lists that file for none of them.
   `vitePluginMfeGts()` completes the lists: every expose gets the CSS files of the
   chunks it reaches in one ordered list, `css`: the files of static imports
   first, then those of chunks reached only through a dynamic import. The host
   appends the files in list order, so the list puts a chunk's CSS after the
   CSS of what it imports, and the static part ends with the expose's own CSS. A CSS-only module several
   chunks share (a plain `.css` file imported from more than one place) gets a
   file Vite folds into every importer; it is listed wherever an importer is
   reached, ahead of that importer's own file. A stylesheet imported directly
   through a dynamic import (`import('./theme.css')`) gets a CSS-only chunk
   Vite removes; its file is listed in `css` for every expose that
   reaches the import, and Vite turns the import itself into an empty
   module (the lazy-import transform leaves it to Vite). A stylesheet
   imported that way that compiles to no CSS gets an empty chunk Vite
   keeps; its import goes through `__frontx_lazy` like any other lazy chunk.
   Every CSS file of the chunks an expose reaches is listed, a file built
   only from `node_modules` stylesheets (UI-kit component styles) included:
   the screen is styled at its own kit version, so its kit rules must arrive
   with it rather than rely on the host's. A shared package (the UI kit is
   one: every bare package the code imports is shared) is not bundled into the MFE's chunks — its modules
   are shared units, where a stylesheet import loads nothing — so
   `vitePluginMfeGts()` imports the stylesheets a shared module's static
   import graph loads right where the MFE's code imports that module, in the
   order evaluating the graph loads them (after the barrel rewrite, so only
   the used components' stylesheets): Vite then extracts them into the MFE's
   own CSS chunks like any `node_modules` stylesheet the package imports
   itself. A side-effect-only import of a module its package declares
   side-effect free contributes no stylesheet, and a shared package's CSS
   Modules are not delivered this way (their class map lives in the
   package's JavaScript). Rules the host also adopts are
   duplicated; that is harmless at the same kit version. At a different one
   the kit's class names differ, so the host's copy does not match the
   screen's components; where a selector is the same in both, the screen's
   file comes after the adopted copy and wins ties. Kit CSS a screen reaches
   only through a dynamic import is listed after the screen's own
   stylesheet in `css`, so on equal specificity a kit rule from such a file
   wins over a screen rule. Files federation
   already lists for an expose stay in its list, so a stylesheet the expose
   module imports itself, from `node_modules` or not, is delivered.
   The build fails when an expose would get no CSS at all while the chunks it
   reaches hold stylesheets, kit CSS from `node_modules` included, however it
   reaches them: through static imports, through dynamic imports, or through
   a CSS-only chunk Vite removes, whose import is gone from the bundle by the
   time the check runs and which the plugin recovers from what it saw while
   rendering. A stylesheet whose compiled CSS is the empty string, such as
   an empty file, is not CSS to deliver and never fails it, save for the
   case below where the recorder is not placed: nothing of it reaches a CSS
   file, with per-chunk CSS on and off. "Compiles to" is judged on the CSS
   the plugin's recorder sees after every transform that can still change
   the CSS, immediately before Vite stores it, wherever `vitePluginMfeGts()`
   sits in the plugin list of a single-environment `vite build`. When the
   plugin warns that it could not place the recorder before `vite:css-post`,
   empty-stylesheet exclusions are off for that build: an empty stylesheet
   counts like any other and can fail it. The plugin enforces per-chunk CSS
   (`cssCodeSplit: false` is warned about and ignored), so the single style
   file no chunk names never occurs. That check covers every stylesheet
   language Vite compiles to CSS (`.css`, `.less`, `.sass`, `.scss`,
   `.styl`, `.stylus`, `.pcss`, `.postcss`, `.sss`), not only `.css`.
   Imports Vite does not extract (`?inline`, `?raw`, `?url`) are not CSS to
   deliver and never fail it.
3. **`?inline` + `initializeStyles()`, for a plain stylesheet one lifecycle
   owns.** Import the stylesheet as a string (`import styles from
   './styles.css?inline'`) and append it in an `initializeStyles(container)`
   override (the `ThemeAwareReactLifecycle` hook) via a `<style>` element.
   Delivery then travels with the lifecycle chunk itself. It does not suit a CSS
   Module: the string carries no class map, so components reading
   `styles.frame` get `undefined`.

Kit popups (Select, Popover, DropdownMenu, Combobox, Dialog, Tooltip,
Toaster) are placed inside the screen's shadow root by the template's
kit-aware lifecycles (the blank MFE's lifecycle and demo-mfe's
`KitThemedLifecycle`), which wrap the screen in the kit's
`PortalContainerProvider` with the mount container. A lifecycle that extends
`ThemeAwareReactLifecycle` directly must wrap its screen in
`PortalContainerProvider` with the mount container itself, the way
`KitThemedLifecycle` does: the base class adds no provider, so record the
mount container in `mount` before `super.mount`, clear it in `unmount`, and
wrap the screen in the provider in `renderContent`.
Pass `container` to an overlay only to place it somewhere else.

Kit popups in a screen (Popover, DropdownMenu, Tooltip, and Select with `alignItemWithTrigger={false}`) portal into the screen's shadow root and stay inside the screen's scroll area. Near its top or bottom edge they open on the other side of the trigger, and a menu's height shrinks to the room that is left, but they never cover the shell header; in a modal they stay inside the viewport the same way. A Popover sets no maximum height of its own, so content taller than the visible area is cut at the bottom: keep popover content short or give it its own scroll area. A trigger inside a transformed or filtered container passes `positionMethod="fixed"`, as the kit documents, so its popup is placed against the viewport.

### The style gate around the slot: what the shell hides and what it does not

The shell wraps every mount slot in a style gate (`MfeStyleGate`) that stays
closed until every stylesheet the mounted fragment uses is applied. While it
is closed, the gate paints its content out and takes the pointer away, but it
does not make the content `inert`. In plain words, while a fragment's
stylesheets are still travelling:

- Its content is hidden but still focusable. In the screen slot a visitor can
  reach the hidden controls with Tab, a focused control takes input, and
  assistive technology sees the content. In the modal slot the shell routes
  Tab over the visible controls only, so Tab does not reach the hidden ones.
- A click on the hidden content does nothing: the shell marks every fragment
  host it discovers and sets `pointer-events: none` on those hosts and on the
  plain light-DOM content of the slot, and its own sheet inside each shadow
  root does the same for what the fragment renders there. A descendant that
  declares `pointer-events: auto` of its own still takes a click.
- Focus set during mount (an `autoFocus` control, a `focus()` call in an
  effect) survives the reveal, and focus survives a gate that closes again
  when a late stylesheet arrives. Focus does not survive a style failure (the
  failed slot gives up its room, `display: none`) or an unmount. A late load
  after the bound opens the gate and the card goes; focus is not given back
  (focus that was in the slot or on the card is on the body).
- A native modal the fragment opens while the gate is closed (`showModal()`,
  a popover) is painted out by the gate's own sheet, but its modality is not
  cancelled: the rest of the page, the shell's own controls included, stays
  inert while that modal is open, even though the modal itself is invisible.
  A fragment should not open a native modal before its stylesheets are
  applied.
- The gate's rules can be beaten. A fragment that sets its own `!important`
  `opacity`, `pointer-events` or `transition` on the host element, or on a
  dialog or popover it opens, overrides the gate's rules where its
  declaration comes after the gate's: the gate's sheet is an ordinary
  stylesheet appended to the shadow root when the shell discovers the host,
  and a fragment sheet added later with its own `!important` declaration on
  the same element and property wins.
- What the gate's sheet does not reach: the sheet sits in the fragment
  host's shadow root, so it cannot match anything inside a shadow root
  nested in the fragment, and a native modal or popover opened from inside
  such a nested root stays visible. A fullscreen element is not hidden
  either: the sheet hides `dialog:modal`, a popover and their backdrops, and
  a fullscreen element is none of those.
- When a fragment has opened a native modal dialog or a popover and then one
  of its stylesheets fails, the shell, in the failed state, closes every open
  modal dialog and hides every open popover in the guarded hosts' shadow
  roots, so the error card and its Retry button stay usable without a
  reload. The fragment stays mounted behind the card, so for as long as the
  slot is failed the shell also ends every modal dialog and popover the
  fragment opens later in its shadow root, a dialog before the browser paints
  it and a popover on its `toggle` event. A fragment that opens its dialog
  again from the dialog's `close` event has it closed again each time, and
  the page stays usable; one that does it from its own mutation observer on
  the `open` attribute never yields to the page and blocks it, so a fragment
  must not do that. A dialog opened with `show()` and a `<details>` are left
  alone, and so is everything the fragment opens while its stylesheets are
  pending or applied. A fragment's own open state can then disagree with the
  DOM (its dialog was closed by the shell), and a later stylesheet load that
  opens the screen shows it without that dialog; one opened after that load
  stays open. Three places are out of the shell's reach: a shadow root nested
  in the fragment, the document body (a portal) and the host's own light DOM.
  A native modal dialog or a popover opened there, before or after the
  failure, stays open, and such a dialog keeps the error card inert. A
  popover whose `toggle` event the fragment itself stops on its shadow root
  before the shell hears it stays open too; it is not modal, so it does not
  block the page. A fragment should not open a native modal before its
  stylesheets are applied.

A host that loads fragments from other origins must allow their stylesheet
origins in its Content-Security-Policy `style-src` (or `style-src-elem`). A
stylesheet the policy blocks never arrives: the gate reads it as failed as
soon as the browser reports it, keeps the fragment hidden and shows the error
card in its place ("This screen could not be shown", "Its styles could not be
loaded."). The shell writes one console warning naming the addresses that did
not load; the browser console names the cause, with the blocked address and
the directive.

The gate counts a stylesheet link as applied only on that link's own `load`
event, observed by the shell; a sheet attached to the link proves nothing,
since a browser can attach one to a link it then blocks. A link appended to
the shadow root gets its `load` even from the cache. A link that had already
loaded before the shell saw it, or whose events never come, keeps the
fragment hidden and turns into the error card after 10 seconds. After that
bound the error card is shown; a stylesheet that still loads later opens the
screen. A stylesheet that failed keeps the error card.

A fragment that changes `href` or `rel` of a stylesheet link it already
inserted is outside the gate's guarantee; it inserts a new link instead.
Nothing in a link's events names the request they belong to, so after such a
change an event of the earlier request can be taken for the new one: a `load`
of the earlier request that arrives while the link holds the new request's
sheet opens the screen until the new request fails, and an `error` of the
earlier request that arrives after the new sheet loaded turns a working
screen into the error card. That error card stays: a later `load` does not
open the screen again, only the next address change and that request's own
`load` do.

**Package-owned CSS must never carry a base reset of its own.**
A second reset inside the shadow root - one the package compiled itself - lands
after the UI-kit component CSS and its element resets (`button { background:
transparent }` and friends) visibly break kit controls. A package-owned
stylesheet destined for `initializeStyles()` must scope its rules to the
package's own classes; `injectBaseResets()` already provides the box-model
resets a shadow root needs. This rule is about path 2 and 3 stylesheets. The
shell's own base reset does reach the shadow root, on purpose, through path 1
(`adoptHostStylesIntoShadowRoot()` clones every host stylesheet), and
`injectBaseResets()` overrides only its border colour (currentColor) and root
font (system-ui) there, and zeroes margin and padding on every element.

## What the shell does with a conforming package

- `npm run dev:all` (`scripts/dev-all.ts`) builds every conforming package,
  runs `packages:publish` in its dev mode, starts each preview server on the
  port read from step 1, and runs the host. A package rebuilt by hand while
  `dev:all` runs is picked up by restarting `dev:all` (or `dev`), which rebuilds
  and runs `packages:publish` again.
- `npm run build:mfes` (`scripts/build-mfes.ts`) builds every conforming
  package with zero MFEs present, printing "skipping" and exiting 0 — the
  shell-only seed (no `template-mfe` applied) must stay green.
- `npm run packages:publish` without `--dist` is the dev mode (run by `dev` and
  `dev:all` after the MFE builds): it writes `public/generated-packages.json` and
  each package's bare manifest to `public/mfe/<name>/mfe-manifest.<hash>.json` with
  `metaData.publicPath` = that MFE's preview-server address (code still loads
  from the preview server). With `--dist` the same command writes the production
  layout described above. `generated-packages.json` is the file every FrontX app
  instance (host or nested) reads at runtime to discover MFEs; the MFE loader
  resolves `mfe/<name>/` against the shell's page (the document), so the file
  has to be served from the folder of the shell's `index.html`.
- The shell's bootstrap registers the domains, entries, extensions, schemas and
  label dictionaries of every package alike at start; it registers no manifest
  and prefetches none, and nothing about an MFE is downloaded or prepared before
  its first use. The MFE handler asks the shell's `provideManifest(entryId)` only
  when the entry's package has no registered manifest, on a mount
  or on `load_ext`; both follow one path (`LoadExtHandler`, then
  `DefaultMountManager.loadExtension`, then the handler load), so a mount after
  `load_ext` requests nothing more. `provideManifest` finds the record whose
  `entries` include `entryId` (an unknown entry rejects with no request), starts
  the fetch of `manifestUrl` synchronously inside the call with priority `high`
  and cache `no-cache`, shares one in-flight fetch per package among concurrent
  entries, and keeps no copy after handing it over. A network error, a non-2xx
  response or invalid JSON rejects with a message naming the package and the
  address and drops the in-flight fetch, so the next mount or `load_ext` fetches
  again; the shell has no retry, and a request that has not settled within 25 s
  (under the runtime's 30 s per-load timeout) is aborted and dropped, so the
  retry sends a new request and does not join a stalled one. The shell performs no manifest id check; bootstrap bookkeeping such as
  disabled owners keys on `manifestUrl` or record position. The demo-mfe
  lifecycle-widgets-host keeps its own `provideManifest` with the same rules and
  no release recovery.
- Release recovery keeps the boot file text and the text of each handed-over
  manifest keyed by `manifestUrl`; after a terminal screen load failure it
  refetches (`no-cache`) the boot file and that screen's package manifest, and
  either differing means a new release; if the manifest was never obtained only
  the boot file is compared.
- Menu icons come from the separate script `generate:menu-icons`, which writes
  `public/generated-menu-icons.json`; `build`, `dev` and `dev:all` run it before
  `vite build` / `vite`. `packages:publish` does not write them.
- `npm run type-check:mfe` (`scripts/run-mfe-type-checks.ts`) type-checks every
  conforming, non-example package independently; it degrades to a no-op when
  none exist. A flagged package is skipped unless
  `FRONTX_INCLUDE_TEMPLATE_EXAMPLES` is set to `1`, same as the package-list
  writer and dev/build discovery.

## Page chrome a mounted screen can rely on

- **One `h1` per page.** A screen renders its own page heading as one `h1`,
  and keeping it to one is the screen's job. The shell's header holds a
  visually hidden `<h1>FrontX</h1>` (`src-app/app/layout/Header.tsx`) only while
  no other level-one heading is in the document or an open shadow root
  (`useOtherHeadingOne.ts`): an `h1` without `role` or `aria-level`, an `h1`-`h6`
  without `role` and with `aria-level="1"`, or a `[role="heading"]` with
  `aria-level="1"`. A heading under `hidden` or `aria-hidden="true"` does not
  count, nor, where the browser has `Element.checkVisibility`, one hidden by CSS
  (`display`, `visibility`, `content-visibility`, a closed `<details>`). A screen with
  such a heading therefore does not sit beside a second one from the shell, and
  a screen without one still leaves the page with the shell's. The check runs in
  the frame after a DOM change, a resize, or a `class`/`style`/`data-state` change on a
  heading or its ancestors; a heading shown or hidden by any other route (a
  sibling selector, a stylesheet change) is followed at the next of those. Headings in closed
  shadow roots are not seen.
- **The screen keeps the width on narrow viewports.** Below 768 px the menu
  starts collapsed to its 56 px icon rail, an expanded menu lies over the screen
  behind a backdrop instead of pushing it aside, and the header and screen are inert (out of
  keyboard reach) until the menu collapses again: on choosing a menu item, on a
  screen change, on an Escape no other layer has handled (`preventDefault`), or on the backdrop
  (`src-app/app/layout/useNarrowViewportMenu.ts`). A screen lays itself out for
  the width left beside that rail.

## Non-requirements

- No MFE package name is ever referenced by shell code, config, or scripts —
  every shell-side consumer of this directory (`dev-all.ts`, `build-mfes.ts`,
  the `packages:publish` command, `run-mfe-type-checks.ts`, the `workspaces` glob,
  the `eslint.config.js`/`tsconfig.app.json`/`vitest.config.ts` overrides) reads
  it by glob/scan. Comments in `src-app/app/mfe/bootstrap.ts` may mention example
  MFE names for illustration only — that is documentation, not a dependency.
- The shell does not care how many packages exist under `src-app/mfe_packages/`,
  including zero.
