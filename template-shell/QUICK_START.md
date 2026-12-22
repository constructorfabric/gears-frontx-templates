# Quick Start - FrontX Standard Template

> **TARGET AUDIENCE:** Project Developers building an app scaffolded from this template
> **PURPOSE:** How to run the project and develop in it

This is the hands-on guide for working *inside* a project seeded from the FrontX
standard template. For an overview of what the template contains, see
[README.md](README.md).

## Run it

```bash
npm install
npm run build:packages   # the solution workspace packages, built one after another
npm run dev:all          # host + all MFE dev servers
```

Open **http://localhost:5173**. The host shell boots, fetches the package list
(`generated-packages.json`), and the left menu fills in with screens contributed by whatever MFE packages
are present under `src-app/mfe_packages/`. Until you add one
(`npm run new:screen -- <slug> "<Title>"`) the menu stays
empty and `generated-packages.json` lists no packages - both expected.

The packages [`frontx-template-mfe`](https://github.com/constructorfabric/gears-frontx-templates/tree/main/template-mfe) contributes -
`demo-mfe` `:3001`, `_blank-mfe` `:3099`, widget fixtures `:3201` / `:3202`,
`lazy-import-fixture` `:3301` - do
not change that: they are that template's own examples and stay out of your app,
per `src-app/mfe_packages/README.md`.

> First paint may briefly show an empty menu - the MFE system registers screens
> asynchronously after the package list loads, then the menu populates. An MFE's
> manifest is fetched later, when the entry's package has no registered manifest, on a mount or on `load_ext`.

Coding agents: the project's root `AGENTS.md` is written by `frontx init` and
leads to this template's guidance in `.frontx/ai/@gears-frontx/frontx-template-shell/`.
Run `frontx init` in the project root if it has not been run there (the `frontx`
command comes from `npm install -g @gears-frontx/cli`).

## Project structure

```text
src-app/
├── app/                     # Host application
│   ├── App.tsx / main.tsx   # Boot: providers, registries, MFE bootstrap
│   ├── components/ui/        # App-owned UI primitives (shadcn)
│   ├── layout/               # CoreLayout: Menu, header, footer, screen container
│   ├── mfe/                  # bootstrap.ts: registers MFEs from generated-packages.json
│   ├── themes/               # Themes over the ui-kit palette
│   ├── font.css              # Registers the kit's Inter face
│   └── globals.css           # Base reset and global styles
└── mfe_packages/             # Microfrontends (from `frontx-template-mfe`; empty in a shell-only seed)
    ├── demo-mfe/             # Hello World, Profile, Theme, UIKit, Widgets Host
    ├── _blank-mfe/           # Minimal MFE - the scaffold `new:screen` copies from
    └── widgets-fixture-a|b/  # Widgets that mount into demo-mfe's widgets domain
packages/                     # Solution packages: react, framework, state, i18n, studio, auth
src/                          # Shared solution lib (api, gts, index.ts, layout-domain.ts)
```

The `@` import alias resolves to `src-app/` (e.g. `@/app/components/ui/...`).

## How the app composes

The host shell is intentionally empty. Screens come from **microfrontends**:

1. Each MFE declares screen **extensions** in its `mfe.json` (with a
   top-level `route` and a
   `presentation` block: label, icon, order).
2. `packages:publish` (run by `dev`, `dev:all` and `build`) writes
   `generated-packages.json`, one record per MFE package with a `manifestUrl`
   and no manifest; `src-app/app/mfe/bootstrap.ts` fetches it from the shell's
   own folder and registers domains, entries, extensions, schemas and label
   dictionaries at runtime. The MFE's manifest is fetched from `manifestUrl`
   only when the entry's package has no registered manifest, on a mount or on `load_ext`. To add an MFE to an
   already-built shell, run `npm run packages:publish -- --dist <shell dist>`;
   no shell rebuild is needed. The command replaces the `dist/`'s `mfe/` and
   package list with the packages present and built in this checkout, so every
   package the `dist/` should serve must be present and built there.
3. `src-app/app/layout/Menu.tsx` reads the registered screen extensions and
   renders the menu - mounting the corresponding MFE remote on click.

You extend the app by adding screens/MFEs, not by editing a central registry.

## Create a screen

Add a screen to one of your own MFEs (e.g. `src-app/mfe_packages/my-mfe`, from
[Add a microfrontend](#add-a-microfrontend) below). Adding it to a package the
template ships instead - `demo-mfe`, `_blank-mfe`, either widgets fixture - works
but the screen will not reach the menu: those declare `"templateExample": true`
and are left out of discovery until that line is deleted, which is why the
scaffold step deletes it.

1. **Write the screen component**
   ```tsx
   // src/screens/my-screen/MyScreen.tsx
   import React from 'react';
   import type { ChildMfeBridge } from '@gears-frontx/react/mfe';
   import styles from './MyScreen.module.css';

   export const MyScreen: React.FC<{ bridge: ChildMfeBridge }> = () => (
     <div className={styles.screen}>
       <h1 className={styles.title}>My Screen</h1>
       <p className={styles.description}>Content goes here</p>
     </div>
   );
   ```

   ```css
   /* src/screens/my-screen/MyScreen.module.css */
   .screen {
     padding: var(--space-6);
   }

   .title {
     color: var(--primary);
     font-size: var(--text-display-size);
     font-weight: var(--text-display-weight);
     line-height: var(--text-display-line-height);
   }

   .description {
     color: var(--muted-foreground);
   }
   ```

2. **Wrap it in a Module Federation lifecycle**
   ```tsx
   // src/lifecycle-my-screen.tsx
   import React from 'react';
   import type { ChildMfeBridge, MfeMountContext } from '@gears-frontx/react/mfe';
   import { ThemeAwareReactLifecycle } from '@gears-frontx/react/mfe';
   import { PortalContainerProvider } from '@gears-frontx/ui-kit';
   import { mfeApp } from './init';
   import { MyScreen } from './screens/my-screen/MyScreen';

   class MyScreenLifecycle extends ThemeAwareReactLifecycle {
     // The container of the current mount, cleared again at unmount. The base
     // class renders the screen during super.mount(), so renderContent reads
     // it from this field.
     private portalContainer: HTMLElement | ShadowRoot | undefined;

     constructor() { super(mfeApp); }

     override mount(
       container: Element | ShadowRoot,
       bridge: ChildMfeBridge,
       mountContext?: MfeMountContext,
     ): void {
       // Recorded before super.mount(): the first commit must find it here.
       this.portalContainer =
         container instanceof HTMLElement || container instanceof ShadowRoot ? container : undefined;
       super.mount(container, bridge, mountContext);
     }

     override async unmount(container: Element | ShadowRoot): Promise<void> {
       this.portalContainer = undefined;
       return super.unmount(container);
     }

     // Kit popups resolve their target through the provider; without it they
     // land on the kit's document-body default, outside the shadow root.
     protected override renderContent(bridge: ChildMfeBridge): React.ReactNode {
       const screen = <MyScreen bridge={bridge} />;
       if (this.portalContainer === undefined) {
         return screen;
       }
       return (
         <PortalContainerProvider value={this.portalContainer}>{screen}</PortalContainerProvider>
       );
     }
   }
   export default new MyScreenLifecycle();
   ```

3. **Declare it in `mfe.json`** - an entry plus a screen extension whose
   `route` locates it and whose `presentation` block drives the menu item:
   ```jsonc
   {
     "id": "gts…screen.v1~frontx.my_mfe.screens.my_screen.v1",
     "domain": "gts.frontx.mfes.ext.domain.v1~frontx.screensets.layout.screen.v1",
     "entry": "gts…entry_mf.v1~frontx.my_mfe.mfe.my_screen.v1",
     "route": "/my-screen",
     "presentation": { "label": "My Screen", "icon": "lucide:star", "order": 30 }
   }
   ```

4. **Expose the module** - add `./lifecycle-my-screen` to the MFE's
   `vite.config.ts` exposes (`'./lifecycle-my-screen': './src/lifecycle-my-screen.tsx'`),
   and bind the new entry to it in the top-level `exposes` map of `mfe.json`,
   under the same key:
   ```jsonc
   "exposes": {
     "./lifecycle": ["gts…entry_mf.v1~frontx.my_mfe.mfe.home.v1"],
     "./lifecycle-my-screen": ["gts…entry_mf.v1~frontx.my_mfe.mfe.my_screen.v1"]
   }
   ```
   The build refuses an entry that no key of this map lists, and a key that
   `vite.config.ts` does not expose. Then re-run `npm run dev:all`. The screen
   appears in the menu automatically.

## Add a microfrontend

MFEs are the unit of composition. `_blank-mfe` (the copy-from scaffold) ships
with [`frontx-template-mfe`](https://github.com/constructorfabric/gears-frontx-templates/tree/main/template-mfe), not the shell - run
`frontx add @gears-frontx/frontx-template-mfe .` (after
`frontx install github:constructorfabric/gears-frontx-templates//template-mfe@main`;
the `frontx` command comes from `npm install -g @gears-frontx/cli`)
first if `src-app/mfe_packages/_blank-mfe`
isn't there yet, then `npm install` (the workspace glob picks up the new
packages, so the lock must be regenerated). Then add a screen:

```bash
npm run new:screen -- <slug> "<Title>"
```

The command copies the `_blank-mfe` scaffold to `src-app/mfe_packages/<slug>-mfe`, names the package `@gears-frontx/<slug>-mfe`, strips the scaffold's `"templateExample": true` line (which is what would otherwise keep the copy out of the menu, see `src-app/mfe_packages/README.md` for why), sets the route `/<slug>`, the menu label, a free preview port and the GTS instance ids, and runs `npm install`.

Declare your own additional entries and screen extensions in the copy's `mfe.json` and expose your lifecycle modules in its `vite.config.ts`, keeping `@gears-frontx/routing` pinned in its `package.json` - it is shared by default like every `dependencies` entry (add `@gears-frontx/routing-tanstack` under `dependencies` only when the MFE uses `<ExtensionRouter>` or `navigation()`). `dev:all` discovers MFEs automatically by scanning `src-app/mfe_packages/` - there is no registry file to edit. See the shell's `mfe-package-contract` AI guideline for the exact shape a new package must have.

## Layout & navigation

The template ships a complete `CoreLayout` (menu, header, footer, sidebar, and
the screen container). You compose *into* it:

- **Menu** is populated from screen extensions (`presentation.label`/`icon`/`order`). Optional `labelDictionaries` supply translated menu labels: the package list lists each dictionary as `{ language, url }` with an explicit address written by the list writer (production `mfe/<package>/<file>` relative to the boot file, dev the absolute preview-server address); the shell resolves `url` against the boot file URL, loads only the current language's dictionary, and never resolves one from an MFE's location, manifest or `publicPath`. `presentation.label` is the fallback.
- **Screen container** mounts one screen at a time (exclusive mount strategy).
- **Sidebar / popup / overlay** are optional domains an MFE can target the same way.

`src-app/app/layout/Menu.tsx` is the canonical reference - it subscribes to the
MFE registry and dispatches mount actions on click.

## State

```tsx
import { useAppSelector, eventBus } from '@gears-frontx/react';

const MenuToggle = () => {
  const collapsed = useAppSelector((s) => s['layout/menu'].collapsed);
  return (
    <button onClick={() => eventBus.emit('layout/menu/collapsed', { collapsed: !collapsed })}>
      Menu collapsed: {String(collapsed)}
    </button>
  );
};
```

The `layout/*` state and events come from the shell's own layout plugin in
`src-app/app/layout/state/` (`layout()`, added in `main.tsx`): the header,
footer, menu, sidebar, popup and overlay slices, and the layout actions it adds
to `app.actions`. Change them there.

The app is **event-driven**: prefer emitting events over dispatching directly.
Hooks such as `useTheme`, `useTranslation`, and `useApiQuery` subscribe to
store changes without polling. The shell's own screen domain implementation
knows which screen it mounted: its container hooks record it in
`src-app/app/mfe/screenState.ts` (creating a screen's container sets it;
destroying the container that holds that screen clears it), which the menu reads.

## Styling

Kit components first; anything else is styled with CSS Modules on
CSS-variable theme tokens. Colour, radius and type tokens
come from `@gears-frontx/ui-kit/theme.css`; the shell's themes
(`src-app/app/themes/`) add the shell's own tokens (left menu, spacing,
shadows, transitions) and override a kit token only on purpose, as the
Dracula themes do. The kit's Inter face is registered in
`src-app/app/font.css`.

```tsx
import styles from './Intro.module.css';

<div className={styles.intro}>
  <h1 className={styles.title}>Title</h1>
  <p className={styles.description}>Description</p>
</div>
```

```css
/* Intro.module.css */
.intro {
  background-color: var(--background);
  color: var(--foreground);
}

.title {
  color: var(--primary);
  font-size: var(--text-display-size);
  font-weight: var(--text-display-weight);
  line-height: var(--text-display-line-height);
}

.description {
  color: var(--muted-foreground);
}
```

Common tokens: `background`, `foreground`, `primary`, `secondary`, `accent`,
`muted`, `border`. Themes switch live via the **FrontX Studio** panel (bottom-
right in dev), which also toggles mock APIs and language.

## UI components

App-owned primitives live in `src-app/app/components/ui`:

```tsx
// src-app/app/components/ui/badge.tsx
import React from 'react';
import { cn } from '@/app/lib/utils';
import styles from './badge.module.css';

export const Badge: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <span className={cn(styles.badge, className)}>
    {children}
  </span>
);
```

```css
/* src-app/app/components/ui/badge.module.css */
.badge {
  padding: 0.125rem var(--space-2);
  border-radius: var(--radius-xs);
  background-color: var(--secondary);
  color: var(--secondary-foreground);
  font-size: var(--text-label-size);
  font-weight: var(--text-label-weight);
  line-height: var(--text-label-line-height);
}
```

Import via the `@` alias: `import { Badge } from '@/app/components/ui/badge';`

## Common commands

```bash
# Development
npm run new:screen -- <slug> "<Title>"  # create a screen package from the _blank-mfe scaffold
npm run dev:all           # build MFEs + start host and all MFE preview servers
npm run dev               # host only (rebuilds packages + MFEs, then vite)
npm run build             # production build: one deployable dist/ (README, "Deploying the build")
npm run build:packages    # build solution workspace packages
npm run build:mfes        # build all MFE packages
npm run packages:publish -- --dist dist   # replace the MFEs of a built shell dist with the packages built here (all of them must be present), no shell rebuild
npm run generate:menu-icons       # write public/generated-menu-icons.json (build, dev, dev:all run it)
npm run preview           # preview a production build

# Validation
npm run lint              # ESLint
npm run type-check        # type-check host app, packages, and MFEs
npm run arch:deps         # dependency-boundary rules
npm run test:unit         # unit tests (package + app + workspace MFEs)
```

On a cold transform cache the per-test timeout may need headroom: set
`FRONTX_TEST_TIMEOUT_MS` (a positive integer of milliseconds) to raise the
per-test and hook timeout for every test lane; unset or empty keeps 30000 ms.

## Development best practices

1. **Keep MFEs isolated** - no cross-MFE imports; communicate via the bridge and
   shared properties.
2. **Extend by adding screens/MFEs** - let the menu populate from extensions;
   don't hand-wire navigation.
3. **Type everything** - no `any`, explicit return types, proper generics.
4. **Prefer events** - emit events for state changes; use selectors for reads.
5. **Use theme tokens** - avoid hard-coded colors; style with CSS Modules on kit tokens.

## Getting help

- `src-app/mfe_packages/demo-mfe/` - a worked reference for screens, the bridge,
  theming, and the widgets host.
- `src-app/app/mfe/bootstrap.ts` and `layout/Menu.tsx` - how MFEs register and
  the menu is built.
- Refer to `@gears-frontx/react` types for the hook and provider APIs.
