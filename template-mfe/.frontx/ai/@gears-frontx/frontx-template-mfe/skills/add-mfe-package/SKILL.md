---
name: frontx-template-mfe-add-mfe-package
description: "Add a screen (an MFE package) to a template-shell project: create the package with `npm run new:screen`, then build its content - kit components, isolation, per-MFE i18n, GTS identifiers, and the checks that prove the result."
---

# Add an MFE Package (template-mfe)

**Seeing it first:** when the design guardrails template is installed (check for `.frontx/ai/*/*/skills/frontx-design-proposal/`), its `frontx-design-proposal` skill decides first, by its `references/offer.md`, whether a new page is drawn before it is built. A refusal or a wish to build at once ends that step: control returns here, with no second ask. When there is a record, that skill's `references/build.md` ("Find the record") reads it first and is the authority: a record that is `awaiting selection` or `replaced` is never built from. When the step hands the build back, go on with this skill's steps: with a `selected` record, build the screen from it as the design skill's `references/generate.md`, "Building from a proposal record", says (`.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design/references/generate.md`); after a decline, build the screen as the person asked, with no record.

This skill is specific to **template-mfe**. It relies on template-mfe's concrete
scaffold (`src-app/mfe_packages/_blank-mfe/`) and package-list pipeline
(`packages:publish`, `generated-packages.json`) — none of
which is base-kit (F15) content, which stays solution-agnostic.

**Precondition:** requires an applied `template-shell` (root `package.json`,
`src-app/app/`, and the build/test/package-list pipeline) already in the project —
`template-mfe` only adds MFE packages into that shell; it does not scaffold a
repository standalone.

## When to use

The Project Developer wants to add a new microfrontend screen to a project that
already has `template-shell` applied (a new screenset entry, a new isolated UI unit
to mount into an extension domain). When the task adds two or more MFE packages,
follow `workflows/add-mfe-packages-parallel.md` in this bundle: it phases this
skill's steps so the per-package work runs concurrently — this skill remains the
authority on each step.

**A request for sign-in, login or authentication is not a screen.** It is
routed to the sign-in extension of the host shell's modal domain (the
template's popup domain), which the shell already mounts from its own actions
chain: add no screen, no menu item and no domain for it, and work from the
`sign-in` guideline in the template-shell bundle and from `demo-mfe`'s sign-in
modal (`src/screens/signin/`). A project has no sign-in until it turns it on
(the "Turning sign-in on" section of that guideline): add it only when the
requested result needs people to sign in, and never for a screen that works
the same for everyone. This skill covers the screens people open from the
menu.

## What template-mfe provides

- A working, disposable MFE scaffold at `src-app/mfe_packages/_blank-mfe/`: Shadow DOM
  isolation, bridge communication (`ChildMfeBridge`), theme/language shared-property
  subscriptions, per-MFE i18n, a minimal working screen, and a Module Federation
  `vite.config.ts` already wired. The `new:screen` command copies this scaffold
  for every new screen; its `scaffold.json` lists the values a copy replaces.
- An `mfe.json` holding the manifest `id`, its `entries[]` (plain GTS entities:
  an id plus required shared properties and actions, naming no module), its
  `extensions[]` (domain + presentation metadata for the screen it contributes)
  and a top-level `exposes` build config that binds each entry to the exposed
  module serving it.
- `npm run packages:publish`, which reads every MFE package's built manifest and
  writes `generated-packages.json` (one record per package, with a `manifestUrl`
  and no manifest) plus each package's bare manifest at
  `mfe/<package>/mfe-manifest.<hash>.json` — `generated-packages.json` is the file every
  FrontX app instance (host or nested) reads at runtime to discover MFEs, and an
  MFE's manifest is fetched only when the entry's package has no registered manifest, on a mount or on `load_ext`.
- `npm run dev:all` (`scripts/dev-all.ts`), which auto-discovers any package under
  `src-app/mfe_packages/*/package.json` by reading the port out of its `dev`/`preview`
  script — no manual wiring required once the package exists.
- Packages template-mfe ships as its own worked examples, and the scaffold itself,
  all declare `"templateExample": true` in their `mfe.json`. The package-list writer (`packages:publish`),
  `dev:all`, and `type-check:mfe` all leave those out, so a project runs and
  type-checks the packages its developer added and nothing else;
  `FRONTX_INCLUDE_TEMPLATE_EXAMPLES=1` puts them back for anyone wanting to see
  the shipped examples run and compile.

## Steps

1. **Create the package**: run the command from the project root. Only a project that needs its own GTS vendor and package names does something first: it creates `src-app/mfe_packages/project.json` as `{ "vendor": "...", "package": "..." }` before the first screen, because the ids of every screen are built from that pair.

   ```bash
   npm run new:screen -- <slug> "<Title>"
   ```

   Choose the slug (lowercase, hyphens) and the title from the person's task. The command prints the package folder and the file to edit. Then implement the task in that package and restart `npm run dev:all`.

   Without `project.json` the command takes the pair from the `manifest.id` of the project's own packages, or generates one when there are none, and writes the file. Own packages are the folders with an `mfe.json` that is no template example; `shared` and folders whose name starts with a dot are not among them.

   The command refuses, while there is no `project.json`, when the own packages give no pair, disagree about it, or give one that is not two tokens of the form `[a-z][a-z0-9_]*`, and on a file system without hard links, such as exFAT. The message names the cause; the way on is the same each time: create `project.json` by hand, then run the command again. A refusal over a taken slug, route, id or package name asks for another slug.

   A successful run has already done all of this, so nothing below repeats it:

   - copied the `_blank-mfe` scaffold to `src-app/mfe_packages/<slug>-mfe` and named the package `@gears-frontx/<slug>-mfe`; the copy is staged and verified before it is renamed into place, so no half-copied workspace ever exists under the scaffold's name;
   - removed `"templateExample": true` from the copy's `mfe.json`, the flag that would otherwise keep the screen out of the menu;
   - set the route `/<slug>`, and the menu label and the screen title from the title;
   - chosen a free preview port from `3010` in steps of 10 (never the host dev port, never one another package declares) and written it into the copy's `dev` and `preview` scripts;
   - derived the manifest, entry and screen-extension GTS instance ids from the project's vendor and package pair, which the first screen writes to `src-app/mfe_packages/project.json` and every later screen reuses (the `gts-id-conventions` guideline in this bundle spells the shapes);
   - run `npm install` at the project root, which links the package as a workspace and records it in `package-lock.json` (`--no-install` skips this; run the install once yourself, after the last run of the command).

   **The contract of the command.** In the new package the new ids stand in the fields that define them: `manifest.id`, the `id` of an entry, the `id` of an extension. The extension with the new id is in the screen domain and has the route `/<slug>` or `<slug>`, the two spellings the router accepts. The vendor and package pair the command writes to `project.json` comes from the `manifest.id` of the project's own packages, never from a type id; in a project without own packages the command generates it.

   No new id equals an instance id that an `mfe.json` under `src-app/mfe_packages` holds in one of the fields the command reads:

   - `manifest.id`, the entry ids in `exposes`, and the `id` of every domain, entry and extension;
   - the `domain` and `entry` of an extension;
   - the lists of actions, properties and lifecycle stages of a domain, and the lists of actions and properties of an entry;
   - in the lifecycle hooks of domains and extensions, the `stage` of a hook and the `target` and `payload.subject` of every action in its chain, `next` and `fallback` included;
   - every `x-gts-instance-ref` in `schemas`.

   An id that ends with `~` is a type and takes no name away. Folders that are no packages by the project's rule (a name that starts with a dot) are not read, while `shared` is. An `mfe.json` that cannot be read or parsed is passed over in this search; the build of that package reports it. No other field is searched for ids, a field that a package adds with its own schema included, and neither are ids in the code of the host or of a package. If your own code resolves an id from such a field, that id can lead to the new screen once it exists.

   Whether a scaffold you changed yourself is otherwise complete is for the build and the start of the app to tell, not for this command. A scaffold without `exposes`, for example, is created and then stops the build. A scaffold with two screens on the same route is created and reported as a success; the router then takes the first of them, and the host disables the second and writes the reason to the browser console.

   For several screens in one task, `workflows/add-mfe-packages-parallel.md` in this bundle sequences the runs. When the project has no `src-app/mfe_packages/_blank-mfe/` directory, the microfrontend template is not applied yet; `AGENTS.md` at the project root lists the three `frontx` commands that apply it.

2. **Check the federation identity**: the Module Federation name derives from
   the package name the command set (`@gears-frontx/<slug>-mfe`). `vitePluginMfeGts` owns federation, so the
   copied `vite.config.ts` carries no `name`/`filename`/`shared`/`manifest`, only
   the `exposes` map passed to `vitePluginMfeGts({ exposes })`. Keep
   `@gears-frontx/routing` declared in `package.json` at its exact pin. Every bare
   package the code imports is shared, whichever `package.json` section declares
   it; in `mfe.json`, `share.exclude` is the only way to keep a package in the
   MFE's own chunks (the plugin's `include` option also narrows the set). Add `@gears-frontx/routing-tanstack` under `dependencies`
   only when the MFE uses `<ExtensionRouter>` or `navigation()`.

   The manifest metadata around the ids the command wrote: `presentation.label`
   is the English menu label; a menu label in another language goes in a label
   dictionary under `public/labels/` (the `navigation-contribution` guideline),
   whose `labels[].extension` is the screen extension's own `id`
   (`gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~...`),
   not the domain ID.
   `presentation.icon` is an Iconify name (`lucide:home`); its data is bundled
   at build time from the installed `@iconify-json/<prefix>` packages, so a new
   prefix needs that package added as a devDependency of the shell. A prefix
   package that is not installed, or a set that does not carry the name, fails
   the shell's icon step (`generate:menu-icons`, and so `dev`, `dev:all` and `build`)
   with an error naming the icon and the package to install - the generator
   validates every declared icon and removes the half-written bundle. An icon
   missing only from a stale bundled file (the shell's
   `generated-menu-icons.json` older than the package) renders no icon and one
   dev console warning; nothing is fetched from the network for icons.
   Bind every entry to an exposed module in the top-level `exposes` build config
   of `mfe.json`: each key is an exposed module name (`./lifecycle`, the same
   name as in the `exposes` map of `vite.config.ts`) and its value is the list
   of entry IDs that module serves. The IDs in that list are the entry IDs of
   `entries[]`, renamed together. An entry bound by no expose, an entry bound
   by two, or an `exposes` key naming an entry `mfe.json` does not declare
   fails the build; the build writes `exposes[K] = { entries, module, css }`
   into the manifest from this config.
3. **Implement the lifecycle**: `src/lifecycle.tsx` extends `ThemeAwareReactLifecycle`
   from `@gears-frontx/react/mfe`; the MFE's own `init.ts` builds its app instance with
   `createFrontX().use(effects()).use(queryCacheShared()).use(mock()).build()` so it
   joins the host's shared `QueryClient` without owning a second one. The scaffold
   ships no API service: when the screen needs one, model it on `demo-mfe`'s
   `src/api/AccountsApiService.ts` with its mock map, and give it a service-level test
   beside the map test (`demo-mfe` drives its service test through the shared
   `describeAccountsApiServiceContract` helper from `@frontx-test-utils`).
   Mock mode is on
   by default when the app runs on localhost, so a screen with a mock for each
   call works with no backend.

   A file the person picks stays in the browser unless the task names a backend: read it with the File API, and show a video or audio file with a native `<video>` or `<audio>` element and `URL.createObjectURL` (revoke the address on unmount). Mock only JSON endpoints in the mock map: a mock cannot hold a file body.
4. **Build the screen's UI from `@gears-frontx/ui-kit`**: the shell installs the
   kit, and its installed `llms.txt` is the component inventory. The kit is the
   only component source: no other component library, and no shadcn components
   or APIs — the kit follows shadcn conventions, so shadcn patterns may guide
   which kit component maps to a UI pattern, nothing more. Confirm the created
   package declares `@gears-frontx/ui-kit` in its dependencies (add it if it
   lacks it). Before writing any
   markup, produce an explicit plan: map every visible UI pattern on the
   screen to a concrete kit component or approved composition from the
   inventory, and record the screen's grid columns, alignment anchors, and
   responsive breakpoints. A pattern the kit has a component for is built from
   that component. A pattern the kit has none for (a video or audio player, a
   canvas, a map, a chart of an unusual kind) is the project's own feature, not
   a reason to stop: name it in the plan as a kit gap, and build it inside the screen from
   native elements styled only with the kit's semantic tokens. Then compose from
   kit components and semantic tokens; hand-rolling a
   look-alike of an existing kit component is a defect, not a style choice. If a
   design-contract bundle is installed in the project (any AI bundle that ships a
   `frontx-design` skill; check for `.frontx/ai/*/*/skills/frontx-design/`),
   that skill's `references/generate.md` and its design contract govern how the
   screen is generated: follow them. If none is installed, say so in the plan: the screen is being generated
   without a design contract.
   Replace the scaffold's `HomeScreen` content: the scaffold's screen is a minimal
   working screen (one heading, one empty-state paragraph) and the replacement is
   the real screen. Keep the lifecycle wiring the scaffold
   demonstrates; add the replacement keys to `en.json`
   (`src/screens/home/i18n/en.json`). A new screen has `en.json` only: another
   language is added only when the person asks for it, as
   `src/screens/<screen>/i18n/<code>.json` with the same keys as `en.json`, and
   a language without a file shows English, left to right.
   One runtime fact to build against: under `dev:all` the MFEs are served
   from a production build (`vite build && vite preview`), so
   `import.meta.env.DEV` is `false` inside MFE code even in development —
   never gate dev-only hooks or debug affordances on it in an MFE package;
   only the host app runs on a true dev server.

   Not all of the scaffold's tests are example content: `HomeScreen.test.tsx`
   and `lifecycle.test.tsx` cover plumbing that outlives the screen, so
   replace only the cases that assert what is being replaced.
   Replaced with the screen:
   - `HomeScreen.test.tsx`: "renders the translated title and the empty state
     text".
   - `lifecycle.test.tsx`: "renders the real home screen with the provided
     bridge".
   Kept, and they must keep passing (re-point a kept case's queries at the new
   screen rather than deleting the case when its old assertion target is gone):
   - `HomeScreen.test.tsx`: "announces a busy region instead of content before
     translations are ready", "%s keeps the cold loading frame as tall as the
     screen slot", "scopes the screen to the kit dark tokens for every dark
     host theme and to light otherwise", "re-reads current properties when the
     host swaps the bridge instance", "reacts to bridge property updates and
     unsubscribes on unmount", "takes the host direction language from the
     translations hook". The theme-scope case asserts that the screen root's
     `data-theme` is `dark` for each dark host theme the host registers
     (`dark`, `dracula`, `dracula-large`) and `light` for the light themes and
     for an identifier the host never registers (the lifecycle stamps the same
     kit scope on the shadow host), and asserts the `screen-root` testid
     before asserting `data-theme`. The three cases that read the host
     direction (`host.dir`) are "re-reads current properties when the host
     swaps the bridge instance" (for the current values of each bridge, with
     the old bridge's subscription torn down and the new bridge's
     registered), "reacts to bridge property updates and unsubscribes on
     unmount" (on a theme property update and when the translations hook
     reports another language, the unsubscription on unmount) and "takes the
     host direction language from the translations hook" (for a region-tagged
     language on either side), so re-point their queries at the new screen
     rather than deleting the cases. The `it.each` case asserts the loading
     root keeps a `min-height` of `100%` of the screen slot; when the new
     screen keeps the hook's loading branch, add it to that table.
   - `lifecycle.test.tsx`: every other case - app binding, token re-anchoring,
     base mount, and the eight host-scope cases (light, dark, theme change after
     unmount, duplicate mount, second container, missing theme, non-string
     theme, plain element container).
5. **Build the shell's packages before the first package check** - run
   `npm run build:packages` once at the project root (the applied shell)
   before the initial `type-check`, `test:unit` or `build` of the new MFE. The
   package checks resolve `@gears-frontx/react` through its built output
   (`dist/`), which a fresh seed does not carry until this build runs;
   without it they stop on `TS2307: Cannot find module '@gears-frontx/react'`
   before they read any of the screen's code. The command builds the shell's
   own packages; the MFE package keeps its own workspace build script.
6. **Publish the package list** - `npm run dev:all` builds the package and
   publishes the list itself, so with `dev:all` this step needs nothing. To
   publish without starting the servers, run `npm run build:mfes` and then
   `npm run packages:publish`, so the host's
   `public/generated-packages.json` picks up the new package (dev mode, `publicPath`
   = the MFE's preview address, `localhost` at the port the package's `preview`
   script declares); this step is mandatory before the new MFE is
   discoverable at runtime. Menu icons are written by the separate
   `generate:menu-icons` script from the installed `@iconify-json` sets, which
   `build`, `dev` and `dev:all` run. To add the MFE to an already-built shell,
   run `npm run packages:publish -- --dist <shell dist>`; no shell rebuild is
   required. A package rebuilt by hand (`npm run build` in that package) while
   `dev:all` runs is picked up by restarting `dev:all` (or `dev`), which runs
   `packages:publish` after the MFE builds.
7. **Verify** - while iterating on the MFE, scope checks to its workspace:
   `npm run type-check --workspace=<package-name>` and
   `npm run test:unit --workspace=<package-name>` (a full `type-check` or
   `test:unit` sweep re-checks the shell and every other MFE on each fix —
   repeated minutes that add no evidence about this package). When the MFE is
   complete, run the full gate exactly once: `npm run type-check`,
   `npm run test:unit`, `npm run arch:deps` (dependency-cruiser boundaries,
   shell-owned script), then `npm run dev:all` and confirm the new screen
   mounts with zero console errors. Automated checks passing is not the end
   of verification: complete a final visual review of the screen at its
   target widths and themes before calling the MFE complete — when a
   design-contract bundle is installed, its `frontx-design` skill's
   `references/verify.md` flow is that
   review; without one, look at the rendered screen yourself and check
   layout alignment, overflow, and each visual state.

## Boundaries

- Do not add Redux/host-store imports inside the MFE; MFEs stay isolated and consume
  only bridge-provided shared properties and mock/local state.
- Do not hand-edit `public/generated-packages.json`; it is a generated artifact —
  always regenerate via `npm run packages:publish`.
- This skill does not cover ecosystem-level MFE runtime concepts (registration,
  cardinality, mount strategies) — those are base-kit (`@gears-frontx/mfes`) fluency,
  already provided by the framework's base AI capabilities.
