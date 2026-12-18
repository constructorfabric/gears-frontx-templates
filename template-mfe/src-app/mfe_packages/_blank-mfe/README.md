# Blank MFE Template

This is a template for creating new FrontX Microfrontend packages. It provides a minimal, working screen package with:

- Shadow DOM isolation
- Bridge communication with the host
- Theme and language property subscriptions
- MFE-local i18n with 36 language files
- A kit-styled screen component (`@gears-frontx/ui-kit`, styled from its design tokens)
- TypeScript strict mode
- Module Federation setup

The screen it ships is deliberately minimal: one heading and one empty-state
paragraph inside the lifecycle's theme and translation wiring. A worked API
example (service, endpoint types, mocks and screens) lives in `demo-mfe`.
`scaffold.json` beside this file lists, in machine-readable form, the values
that change in a copy (the package name, the port, the GTS id instances, the
route, the menu label, the html title, the slice name, the app id and the
screen title).

## How to Use This Template

### 1. Copy the Template

Copy the entire `_blank-mfe` directory to a new name:

```bash
cp -r src-app/mfe_packages/_blank-mfe src-app/mfe_packages/your-mfe-name
```

Then remove `templateExample` from the copy's `mfe.json`; while the flag stays,
the copy is left out of the menu:

```bash
node -e 'const f=process.argv[1],fs=require("fs"),m=JSON.parse(fs.readFileSync(f,"utf8"));delete m.templateExample;fs.writeFileSync(f,JSON.stringify(m,null,2)+"\n")' src-app/mfe_packages/your-mfe-name/mfe.json
```

### 2. Update Package Metadata

Edit `package.json`:
- Change `"name"` from `"@gears-frontx/blank-mfe"` to `"@gears-frontx/your-mfe-name"`
- Change the port in the `"dev"` and `"preview"` scripts (e.g., from `3099` to your chosen port). The `preview` script serves the built remote for a shell to load; it is not a standalone view of the MFE

Edit `vite.config.ts`:
- No federation `name` to change: `vitePluginMfeGts` derives it from `package.json`'s `name` (`@gears-frontx/your-mfe-name` → `yourMfeName`, camelCase)
- Add your lifecycle modules to the `exposes` map passed to `vitePluginMfeGts({ exposes })` (each key is the exposed module's name; the `exposes` build config of `mfe.json` binds it to the entries it serves)
- Update the port in the dev server config if needed
- Keep `@gears-frontx/routing` declared in `package.json` at its exact pin. Every bare package the MFE's code imports is emitted as shared units, whichever `package.json` section declares it; list a package in `mfe.json`'s `share.exclude` to keep it in the MFE's own chunks instead. If the MFE renders `<ExtensionRouter>` or calls `navigation()` (both from `@gears-frontx/routing-tanstack`), declare `@gears-frontx/routing-tanstack` under `dependencies` too

### 3. Update GTS IDs in mfe.json

`mfe.json` ships with the template's own `frontx.blank` IDs. Replace them with your actual GTS IDs, following the patterns below: `[YOUR_ORG]` and `[YOUR_APP]` stand for the `frontx` and `blank` tokens, and `[YOUR_SCREEN_NAME]` for the `home` token.

**Manifest ID Pattern:**
```
gts.frontx.mfes.mfe.mf_manifest.v1~[YOUR_ORG].[YOUR_APP].mfe.manifest.v1
```

Example:
```
gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.manifest.v1
```

**Entry ID Pattern:**
```
gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~[YOUR_ORG].[YOUR_APP].mfe.[YOUR_SCREEN_NAME].v1
```

Example:
```
gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~my_org.my_app.mfe.customer_details.v1
```

**Extension ID Pattern:**
```
gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~[YOUR_ORG].[YOUR_APP].screens.[YOUR_SCREEN_NAME].v1
```

Example:
```
gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~my_org.my_app.screens.customer_details.v1
```

**Bind each entry to an exposed module** in the top-level `exposes` build config. Each key is an exposed module name (the name used in the `exposes` map of `vite.config.ts`) and its value lists the IDs of the entries that module serves:
```json
"exposes": {
  "./lifecycle": [
    "gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~[YOUR_ORG].[YOUR_APP].mfe.[YOUR_SCREEN_NAME].v1"
  ]
}
```
The entries in `entries[]` are plain GTS entities that name no module. An entry bound by no expose, or by two, fails the build, and so does an `exposes` key naming an entry that `entries[]` does not declare. The build writes `exposes[K] = { entries, module, css }` into the served manifest from this config. `mfe.json` carries no port: the `--port` in the `preview` script of `package.json` (and the same one in `dev`) is where the host loads the package from in development, so each package needs its own.

**Update the route and presentation metadata:**
```json
"route": "/your-route",
"presentation": {
  "label": "Your Screen Label",
  "icon": "lucide:your-icon",
  "order": 100
}
```

The screen opens at `/?screen=your-route`; the pathname (`/your-route`) selects no screen.

### 4. Customize the Screen Component

Edit `src/screens/home/HomeScreen.tsx`:
- Rename the component if needed
- Replace the heading and the empty-state paragraph with your business logic
- Compose the UI from `@gears-frontx/ui-kit` components, and put screen-local
  layout in `HomeScreen.module.css` using the kit's tokens (see
  [Styling](#styling))

### 5. Update Translations

Edit the i18n files in `src/screens/home/i18n/`:
- Update the `title` and `empty_state` keys for all 36 language files
- Add any additional translation keys your screen needs
- Ensure all keys used in `t()` calls exist in the translation files

### 6. Install Dependencies

```bash
npm install
```

No registration step is needed to make the package buildable or runnable: the
root `package.json` globs `src-app/mfe_packages/*` as workspaces, and the
shell's dev orchestrator discovers every package under that directory and
reads its port from the package's own `preview` script. A copied directory is
picked up by both as soon as it exists. Once the flag is dropped, the shell registers the package's
`mfe.json` declarations through its package list
(`npm run packages:publish`, which `dev:all` runs; its record in
`generated-packages.json` carries a `manifestUrl`, and the MFE's manifest is
fetched only when the entry's package has no registered manifest, on a mount or on `load_ext`); no shell code names
the package.

## Project Structure

```
_blank-mfe/
├── package.json              # Package metadata and dependencies
├── tsconfig.json             # TypeScript configuration
├── vite.config.ts            # Framework plugin + vitePluginMfeGts (federation and build settings are the plugin's; exposes are declared here)
├── vitest.config.ts          # Test config, on the shell's shared MFE base
├── mfe.json                  # MFE manifest, entries, and extensions
├── scaffold.json             # The values that change in a copy of this scaffold
├── README.md                 # This file
└── src/
    ├── lifecycle.tsx         # MFE lifecycle: shadow-root styling + screen render
    ├── init.ts               # MFE app composition (slices, effects)
    ├── shellContract.ts      # Shell contract ids this MFE uses, declared locally (an MFE never imports shell code)
    ├── api/                  # Own RestMockPlugin copy, for the service a real screen adds (a worked API example lives in demo-mfe)
    ├── actions/              # Action creators
    ├── events/               # Event definitions
    ├── effects/              # Effect handlers
    ├── slices/               # State slices
    ├── shared/
    │   ├── useScreenTranslations.ts    # i18n hook
    │   ├── useHostDirection.ts         # shadow host text direction
    │   └── anchorKitThemeOnShadowHost.ts  # ui-kit token re-anchoring
    └── screens/
        └── home/
            ├── HomeScreen.tsx        # Screen component
            ├── HomeScreen.module.css # Screen-local styles on kit tokens
            └── i18n/                 # 36 language files
                ├── en.json
                ├── es.json
                └── ... (34 more)
```

Every source file has its test beside it (`*.test.ts`, `*.test.tsx`).

## Key Concepts

### Shadow DOM Isolation

All MFE content renders inside a Shadow DOM root, ensuring complete CSS
isolation from the host application. Three separate things put CSS in there,
and it helps to know which is which:

1. **This package's own CSS** - the component styles from `@gears-frontx/ui-kit`
   and `HomeScreen.module.css` - is emitted by the build into this MFE's own
   stylesheet, listed in its `mf-manifest.json`, and injected as a `<link>`
   into the shadow root by the host's MFE handler *before* `mount()` runs.
   Nothing in the package has to arrange this.
2. **The host document's stylesheets** are cloned into the shadow root by
   `ThemeAwareReactLifecycle.mount()`, once, at mount.
3. **The kit's design tokens** are injected by this package's
   `initializeStyles()` override - see [Styling](#styling) for why they need
   a step of their own.

### Bridge Communication

The `ChildMfeBridge` provides APIs for:
- Property subscriptions (theme, language)
- Actions chain execution (mount/unmount and custom actions)
- Bidirectional communication with the host

### MFE-Local i18n

Each screen manages its own translations using `useScreenTranslations`:
- Translations are loaded dynamically based on the current language
- Language changes trigger automatic translation reload
- No host-side i18n dependencies

A loaded dictionary is cached per language, so a screen remounts with its text
already in place.

### Styling

Components come from `@gears-frontx/ui-kit`, pinned to an exact version. It is
a dependency, not a folder of copied files - do not vendor primitives into this
package.

```tsx
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from '@gears-frontx/ui-kit';
```

Each kit component carries its own CSS Module; importing the component pulls
its styles in with it, and the build ships only the components you imported.

**A kit component's spacing can depend on what its direct children are.**
`Card` is the case that bites: it spaces its slots with a
`gap: var(--card-spacing)` declared on the card root, so that gap only ever
falls between `Card`'s *direct* children. Wrap the slots and it applies to
nothing.

```tsx
// Correct - the slots stay direct children of Card, the form lives in a slot.
<Card>
  <CardHeader>
    <CardTitle>Sign in</CardTitle>
  </CardHeader>
  <CardContent>
    <form id="sign-in" onSubmit={handleSubmit}>…</form>
  </CardContent>
  <CardFooter>
    <Button type="submit" form="sign-in">Continue</Button>
  </CardFooter>
</Card>

// Wrong - Card has a single child now, and its gap applies to nothing.
<Card>
  <form onSubmit={handleSubmit}>
    <CardHeader>…</CardHeader>
    <CardContent>…</CardContent>
    <CardFooter>…</CardFooter>
  </form>
</Card>
```

The wrong shape does not look broken at a glance, which is why it keeps getting
shipped: the slots' horizontal padding comes from descendant rules
(`.card .cardContent`) and still lands, so only the vertical rhythm disappears
and the submit button ends up flush against the last field. The native `form`
attribute above is what keeps a submit button in `CardFooter` while its fields
live in `CardContent`; a form whose actions sit inside the form itself needs no
`CardFooter` at all, which is how `demo-mfe`'s `ProfileDetailsCard` composes
one. `Card` cannot render as a `<form>` element instead - the kit's card parts
are plain `div`s with no element-swapping `render` prop.

Screen-local layout goes in a `*.module.css` beside the screen and reads the
kit's semantic tokens - `var(--space-6)`, `var(--radius-md)`,
`var(--muted-foreground)`, `var(--text-heading-1-size)`. The full token list is
`node_modules/@gears-frontx/ui-kit/dist/theme.css`; per-component usage docs are
in `dist/docs/`.

Style nothing through global utility classes: the template ships no utility
framework, and a class name the screen's own module does not define matches
nothing. The kit's own global classes in `@gears-frontx/ui-kit/utilities.css`
(`sr-only`, `no-scrollbar`, `scroll-fade-*`, `shimmer*`) are the one exception,
and only once the package loads that file: nothing loads it by default, so
until then they match nothing too. To use them, add
`import '@gears-frontx/ui-kit/utilities.css';` to the expose module
(`src/lifecycle.tsx`); the file then reaches the shadow root with the package's
own compiled CSS (path 2 in the shell's `mfe-package-contract.md` guideline).
For text that only screen readers should hear, use the kit's `VisuallyHidden`
component instead of `sr-only`; its CSS comes with the component, like any
other kit component's.

The kit's tokens reach this shadow root through `initializeStyles()` in
`lifecycle.tsx`: the kit declares its tokens on `:root`, which matches nothing inside a
shadow tree, so the lifecycle rewrites those selectors to `:host` before
injecting the stylesheet. The screen root then carries `data-theme="light"` or
`"dark"`, mapped from the host's current theme, which selects the kit's own
light or dark token set.

The shell insets every screen by `var(--space-4)` on both sides of its slot.
The padding is declared by the shell on the screen's host element, outside the
shadow root, so the screen's own module does not declare it and cannot remove
it by accident. A screen that must draw a band from edge to edge of its slot
opts out by declaring the custom property the shell's rule reads on the host:

```css
:host {
  --frontx-screen-inline-padding: 0;
}
```

Any length works, so a screen may also set it wider than the shell's default
gutter. The host element is the one element this declaration can reach from
inside the shadow root, which is why the contract lives there.

The opt-out covers the shell's gutter only. The screen root's own padding is
separate: this scaffold's `.screen` adds `var(--space-8)` inline padding on
desktop (`min-width: 40rem`) and keeps it block-only below that width. With the
opt-out above, the real inline inset on this scaffold is still the scaffold's
own padding; remove or override that padding too for a band that reaches the
edges of the slot.

## Development

### Run Locally

```bash
npm run dev
```

The MFE will be served at `http://localhost:[YOUR_PORT]/assets/remoteEntry.js`.
It renders only inside a shell. An MFE is tested inside a shell - a simple dummy shell, for instance the template shell via `npm run dev:all`; it has no standalone preview. `dev:all` builds the package, starts
its `preview` server and runs the shell that mounts it.

### Build

```bash
npm run build
```

### Type Check and Test

```bash
npm run type-check
npm run test:unit
```

Both resolve through files the shell contributes to the same `src-app/`:
`vitest.config.ts` extends `../../vitest.mfe.base`, and `tsconfig.json` maps
`@frontx-test-utils/*` to `../../__test-utils__/*`. They run from an assembled
project - a shell plus this template - not from either template alone.

## Troubleshooting

### Module Federation Errors

If you see "Shared module not available" errors:
- Ensure every package the MFE's code imports is declared in `package.json` and `@gears-frontx/routing` is declared at its exact pin (every MFE declares it). Every bare package the code imports is emitted as shared units, whichever `package.json` section declares it; a package that must not be shared goes into `share.exclude` in `mfe.json`, never an externals list
- Verify the host app is configured to consume your remote

### Type Errors

If TypeScript cannot resolve `@gears-frontx/*` imports:
- Ensure `@gears-frontx/react` is in `dependencies`
- Run `npm install` to symlink workspace packages

### Style Issues

If a kit component renders unstyled - no fill, no radius, no height - its
tokens did not reach the shadow root. Check the injected `<style>` in the
shadow root: it must declare the kit's tokens on `:host`, not on `:root`.

If a colour is wrong or missing while spacing and layout are right, the rule
reads a token name the kit does not declare. Check the names in the module
against the kit's `theme.css` - see [Styling](#styling).

If a `Card`'s parts are crammed together vertically - a footer button flush
against the last field - while its left and right padding looks right, an
element wraps the card's slots and swallows the card's gap. Make the slots
direct children of `Card` again - see [Styling](#styling).

If a component's own styles are missing, the CSS is not reaching the shadow
root at all. The loader injects every stylesheet an entry declares, both the
synchronous ones and the ones behind a lazy import, so a lazily imported
component is not the cause. Check instead that `dist/mf-manifest.json` lists a
CSS file under the exposed module's `assets.css` - an entry with none there has
nothing to inject - and that the tokens those styles read are anchored on
`:host`, since a component whose own rules arrived but whose `var()` references
resolve to nothing renders just as unstyled.
