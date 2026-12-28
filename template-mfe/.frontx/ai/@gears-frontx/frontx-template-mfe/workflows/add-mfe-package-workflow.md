# Workflow: Add an MFE Package (template-mfe)

Ordered execution procedure for the `add-mfe-package` skill in this same bundle. Use
this workflow when actually performing the addition (not just reasoning about it);
each step names the concrete command or file template-mfe ships.

## Preconditions

- An applied `template-shell` is already in the project (root `package.json`,
  `src-app/app/`, build/test/package-list pipeline) — `template-mfe` adds MFE packages
  into that shell and does not scaffold a repository on its own.
- The screenset/screen the new MFE will contribute to is already decided.

## Steps

1. **Create the package**: run from the project root:

   ```bash
   npm run new:screen -- <slug> "<Title>"
   ```

   Choose the slug (lowercase, hyphens) and the title from the person's task. The command prints the package folder and the file to edit. Then implement the task in that package and restart `npm run dev:all`.

   It has already done, so nothing below repeats it:

   - created `src-app/mfe_packages/<slug>-mfe` as a verified copy of the `_blank-mfe` scaffold, named `@gears-frontx/<slug>-mfe`, with `"templateExample": true` removed from its `mfe.json`;
   - set the route `/<slug>`, and the menu label and the screen title from the title;
   - chosen a free preview port from `3010` in steps of 10 and written it into the copy's `dev` and `preview` scripts;
   - derived the manifest, entry and screen-extension GTS instance ids from the project's vendor and package pair (`src-app/mfe_packages/project.json`, written by the first screen);
   - run `npm install` at the project root, which links the package as a workspace and records it in `package-lock.json`.

   **For several screens in one task:** run the command once per screen with `--no-install`, one after another, never in parallel (they share `package-lock.json` and the port sequence), then one `npm install` at the project root after the last run. The command stages each copy and renames it into place only after verifying it, so a refusal changes nothing, except that on a project without `src-app/mfe_packages/project.json` that file may already be written, and the next run reuses it, and that empty tool folders may stay under `node_modules` (`.cache/frontx-new-screen` and `.vite-temp`); a refusal names its reason, and one over a taken slug, route, id or package name asks for another slug.

2. **Implement the screen**
   - Replace `src/screens/home/HomeScreen.tsx` with the real screen.
   - Build the UI from `@gears-frontx/ui-kit` components and semantic tokens —
     the kit is the only component source: no other component library, and no
     shadcn components or APIs (the kit follows shadcn conventions, so shadcn
     patterns may guide which kit component maps to a UI pattern, nothing more).
     Confirm the package declares `@gears-frontx/ui-kit` in its dependencies (add
     it if it lacks it) and read the
     installed kit's `llms.txt` for the component inventory before writing markup.
     Plan before markup: map every visible UI pattern to a concrete kit
     component or approved composition from that inventory, and record the
     screen's grid columns, alignment anchors, and responsive breakpoints; a
     pattern the kit has none for (a video or audio player, a canvas, a map, a
     chart of an unusual kind) is built inside the screen from native elements
     styled with the kit's semantic tokens, and named in the plan as a kit gap.
     Hand-rolling a look-alike of an existing kit component is a defect.
   - If a design-contract bundle is installed (any AI bundle that ships a
     `frontx-design` skill; check for
     `.frontx/ai/*/*/skills/frontx-design/`), that skill's
     `references/generate.md` and its design contract govern the screen's
     generation: follow them. If none is
     installed, state in the plan that the screen is generated without a
     design contract.
   - Update `src/screens/home/i18n/en.json` (or rename the directory) with real
     copy. A new screen has `en.json` only: another language is added only when
     the person asks for it, as `src/screens/<screen>/i18n/<code>.json` with the
     same keys as `en.json`, and a language without a file shows English, left
     to right.
   - Keep `src/lifecycle.tsx` extending `ThemeAwareReactLifecycle`; keep `init.ts`'s
     plugin chain (`effects()`, `queryCacheShared()`, `mock()`) unless the new MFE has
     a documented reason to diverge.
   - When the screen needs an API service, model it on `demo-mfe`'s
     `src/api/AccountsApiService.ts` with its mock map, and give it a service-level
     test beside the map test (`demo-mfe` drives its service test through the shared
     `describeAccountsApiServiceContract` helper from `@frontx-test-utils`).
   - The kit component, icon and manifest-binding rules the skill carries
     (its federation-identity and screen steps) govern this step too.

3. **Build the shell's packages before the first package check**
   Run this once at the project root (the applied shell), before the first
   `type-check`, `test:unit` or `build` of the new MFE:
   ```bash
   npm run build:packages
   ```
   The MFE's `type-check`, `test:unit` and `build` resolve
   `@gears-frontx/react` through its built output (`dist/`), which a fresh
   seed does not carry until these packages are built. Without this step they stop on
   `TS2307: Cannot find module '@gears-frontx/react'` before they read any of the
   screen's code. The command builds the shell's own packages only; the MFE
   package keeps its own `build` script. `npm run build:mfes` and
   `npm run dev:all` build the shell's packages themselves, so this explicit
   step only matters for the package checks run before them.

4. **Publish the package list**
   ```bash
   npm run build:mfes
   npm run packages:publish
   ```
   Without `--dist` this is the dev mode: it writes `public/generated-packages.json`
   (one record per MFE package, with a `manifestUrl` and no manifest) and each
   package's bare manifest to `public/mfe/<package>/mfe-manifest.<hash>.json`, with
   `publicPath` the MFE's preview address, `localhost` at the port the package's
   `preview` script declares; `dev` and `dev:all` run it after the MFE
   builds, so restart them to pick up a rebuilt MFE. To add the MFE to an
   already-built shell, run `npm run packages:publish -- --dist <shell dist>`
   instead; no shell rebuild is required. The shell fetches the MFE's manifest
   only when the entry's package has no registered manifest, on a mount or on `load_ext`.
   While iterating after this first full pass, rebuild only the changed MFE
   (`npm run build --workspace=<package-name>`) before publishing again;
   `build:mfes` rebuilds every MFE and belongs in the final gate.

5. **Validate**
   While iterating, scope to the MFE's workspace:
   ```bash
   npm run type-check --workspace=<package-name>
   npm run test:unit --workspace=<package-name>
   ```
   Once the MFE is complete, run the full gate exactly once:
   ```bash
   npm run type-check
   npm run test:unit
   npm run arch:deps
   ```

6. **Run and confirm**
   ```bash
   npm run dev:all
   ```
   - Open the app, confirm the new screen mounts, and confirm zero console errors.
   - When the installed design-contract bundle ships a `frontx-design`
     skill (check for `.frontx/ai/*/*/skills/frontx-design/`), run its
     `references/verify.md` flow on the new screen, by its menu label
     (`--menu "<label>"`) or its composed address
     (`--routes "/?screen=<slug>"`, the route without its leading slash: for
     the slug `files` with the route `/files` the address is `/?screen=files`,
     never `/?screen=/files`), never by the bare route value, which
     leaves the content area empty and is reported as an environment failure
     (exit 2), and review the screenshots it
     produces: the same closing pass `add-mfe-packages-parallel.md` requires. When no such bundle is installed, complete a manual visual
     review instead — look at the rendered screen at its target widths and
     themes and check layout alignment, overflow, and each visual state —
     and state in the hand-off that the screen was reviewed by eye because
     no design contract exists.

## Rollback

If the addition is abandoned before being committed: delete
`src-app/mfe_packages/<slug>-mfe/`, re-run `npm run packages:publish` to
drop it from `public/generated-packages.json`, and run `npm install` again so
`package-lock.json` drops the entry the creation's install recorded.
