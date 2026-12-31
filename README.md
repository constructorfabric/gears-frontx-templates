# gears-frontx-templates

The FrontX templates, split out of the `gears-frontx` monorepo into their own repository. This repo holds nothing but templates, the CI guards that keep them consistent with the FrontX ecosystem, and the tooling those guards need. It is not a workspace over the templates - each template is a standalone npm project with its own `package.json` and lockfile - and it has no `packages/*` of its own.

## What's here

```
template-shell/                 self-contained template: a full FrontX host app, its own toolchain
template-mfe/                   add-only overlay: MFE example packages composed onto a shell
template-design-guardrails/     manifest-only overlay: a design-review AI bundle, no runtime screen
template-dashboard/             dashboard template, no manifest yet: architecture documents and two MFE packages
architecture/                   the catalogue's own architecture documents (Constructor Studio)
scripts/                        CI guards + the in-monorepo dev loop for developing templates
```

Each template directory carries a `frontx-template.json` manifest - that is what makes it a template (ADR-0018: manifest presence, never a `template-*` name guess). `scripts/template-discovery.mjs` is the one place that rule lives; every guard here (`validate-templates.mjs`, `template-pin-drift-check.mjs`, `version-bump-on-change-check.mjs`, ...) discovers templates through it, so a renamed or relocated template, or a new template with a manifest, needs no change to any of them. `template-dashboard` has no manifest yet, so `frontx add` cannot apply it: its packages and runtime are in, a product clones this repository and connects the two packages as workspaces (`template-dashboard/docs/embedding.md`), and when it gets a manifest is not decided yet. Until then `scripts/template-discovery.mjs` lists it in `PRE_MANIFEST_TEMPLATE_DIRS`, which only the policy guards read, so `validate:templates` and `template-validate` do not see it; the PR that adds its manifest removes the entry.

## Consuming a template

The FrontX CLI addresses a template here by subtree, not by cloning the whole repo (ADR-0017, subtree addressing):

```
npm install -g @gears-frontx/cli
frontx install github:constructorfabric/gears-frontx-templates//template-shell@main
frontx install github:constructorfabric/gears-frontx-templates//template-mfe@main
frontx seed @gears-frontx/frontx-template-shell ./my-app
frontx add @gears-frontx/frontx-template-mfe ./my-app
cd my-app && npm install
```

Then run `frontx init` in the project root if it has not been run there. The root `AGENTS.md` it writes points to the installed FrontX rules and lists the guidance folder of each applied template, `.frontx/ai/<template-identity>/`.

The part after `@` is a tag, branch, or commit. Pin it in anything meant to be reproducible - a floating branch ref (`@main`) will move under you.

## Optional template passport: `frontx.gdl`

A template may carry **one optional `frontx.gdl` at its root**, beside `frontx-template.json`. It describes the template as a whole for tools that assemble a product from FrontX templates (Gearbox, Constructor Studio). Individual example MFEs and workspace packages inside a template do not carry separate passports.

`frontx-template.json` remains the template's required manifest and the basis for template discovery and validation. A missing `frontx.gdl` is valid; it does not mean the template is incomplete or prevent it from being used. Templates that do not need to describe a Gears integration can omit the file entirely. For example, `template-design-guardrails` contains AI design guidelines and needs no GDL passport. `template-mfe` also omits it: its current MFEs are examples, not a stable inventory of the template's runtime screens or backend dependencies.

`template-shell/frontx.gdl` describes the shell's build, serving and authentication configuration using the existing GDL 1.5 `shell(...)` vocabulary:

```python
# template-shell/frontx.gdl (abridged)
gdl_version = "1.5"
shell(
    name = "@gears-frontx/frontx-template-shell",
    version = "0.1.0-alpha.7",
    node = ">=24.14.0",
    package_manager = "npm",
    build = "npm run build",
    output = "dist",
    base = "/",
    api_prefix = "/cf/",
    runtime_env = None,
    env = {},
    build_env = [],
    signs_in = False,
    sign_in_redirect = None,
)
```

The stock shell does not sign users in or read runtime environment addresses. A template that adds those capabilities updates its single root passport. Example MFE routes, fixtures and backend calls are not a template-level contract and are not listed in individual GDL files.

### Keeping it in step

If a passport is present, keep facts it repeats from `package.json` (identity, versions, dependency pins and build settings) in step with that manifest. Fields may be omitted when the reader can infer them from the manifests; the existing `shell(...)` vocabulary requires an explicit `signs_in`. Optionality of the file is separate from validation of its contents.

The passport is metadata in the source template directory. It is outside `ownershipBoundaries`, so `frontx seed` and `frontx add` do not copy it into the generated project. This lets several templates each have their own passport without competing to own the project's root `frontx.gdl`. A generated product's own GDL configuration is maintained separately.

The GDL 1.5 syntax reference is Gearbox's `docs/gdl.md`; the shell template's passport uses its existing `shell(...)` syntax.

## Relationship to the FrontX ecosystem

The templates pin the FrontX ecosystem packages they consume (`@gears-frontx/api`, `@gears-frontx/mfes`, `@gears-frontx/gts-plugin`, ...) to exact registry versions, published from [`gears-frontx`](https://github.com/constructorfabric/gears-frontx). This repo never builds those packages from source - it only verifies that a pinned version is real (see "Validating locally" below). `template-mfe`'s six overrides into `../template-shell` are the one exception: `template-shell` lives in this same repo, one level up, so its packages resolve locally without a publish round-trip - see the leading comment in `template-mfe/package.json`.

## Validating locally

The repository requires npm 11 or newer (`engines.npm` and `packageManager` in the root `package.json`).

```bash
npm ci
npm test                              # scripts/**/*.test.mjs (no network), including the design skill map check
npm run validate:templates            # frontx validate (manifest + content self-containment) per template
npm run policy:template-pin-drift     # every exact ecosystem pin is a real published version (registry mode)
npm run policy:token-format
npm run policy:template-mfes-import-boundary  # ADR-0003 consumer half - no template may import a concrete @gears-frontx/mfes name
npm run policy:seeded-gitignore      # no .gitignore a template ships may ignore a path any template declares
npm run policy:root-rules-files      # no template declares or ships a root AGENTS.md or CLAUDE.md
```

The design-guardrails bundle has no generated index: its one skill's `SKILL.md` map is the index, and `template-design-guardrails/tests/design-skill.test.mjs` (part of `npm test`) checks that the map names every file of the skill, that every gate id the skill cites exists, and that the `SKILL.md` description stays within 300 characters.

`policy:template-pin-drift` runs in one of two modes, for TEMPLATE pin sites:

- **registry mode** (default - no `FRONTX_ECOSYSTEM_DIR`): looks up every pinned ecosystem package directly on the npm registry and fails if the pinned version does not exist there. This is what CI runs on every push and PR.
- **sibling-checkout mode** (`FRONTX_ECOSYSTEM_DIR` set to a `gears-frontx` checkout): compares every pin against that checkout's actual `packages/*` versions instead - the same comparison this repo's tooling made back when the templates and the ecosystem shared one tree. The [Template Drift workflow](.github/workflows/template-drift.yml) and the dev loop below both use this mode.

This repo's own root `package.json` is a separate case, checked the same way regardless of mode: its `@gears-frontx/cli` devDependency installs the *published* CLI (so `validate:templates` can run it), not a template dependency, so it is always verified directly against the npm registry - never against a sibling checkout, which may well have an unpublished, in-development version of the CLI that this repo's `npm ci` could never install.

Inside each template, its own scripts are self-contained:

```bash
cd template-shell
npm ci
npm run build
npm run type-check
npm run lint
npm run test:unit
```

`template-dashboard` has a dev harness that installs its two packages under `src-app/mfe_packages/` as workspaces (see [its README](template-dashboard/README.md)):

```bash
cd template-dashboard
npm ci
npm run type-check
npm test
```

## Dev loop against a sibling gears-frontx checkout

Working on both a template and the ecosystem packages it pins at once needs a sibling checkout - templates resolve their pins from the registry by default, so a local ecosystem edit is otherwise invisible here until it is published:

```bash
git clone https://github.com/constructorfabric/gears-frontx.git ../gears-frontx
cd ../gears-frontx && npm ci && npm run build:packages && cd -

export FRONTX_ECOSYSTEM_DIR=../gears-frontx   # or rely on the default: the sibling is found automatically
npm run dev:template:link                      # copies ../gears-frontx/packages/*/dist over the registry pins installed in template-shell, template-mfe and template-dashboard
cd template-shell && npm run dev
```

`dev:template:link` ([`scripts/link-template-ecosystem.mjs`](scripts/link-template-ecosystem.mjs)) only replaces the directories inside `template-shell/node_modules`, `template-mfe/node_modules` and `template-dashboard/node_modules` that each template pins to the registry, with a copy of the local package (a symlink would resolve `react` from the ecosystem checkout and give the template a second React) - it reads the template's own manifests to find out which those are, so a newly pinned package is linked without editing the script. It never writes `package.json` or `package-lock.json`. Re-run it after rebuilding `packages/*`, since a copy is a snapshot. Run `npm ci` inside the template to go back to the pinned registry versions - there is no `--unlink`.

**Forgetting to relink is silent**: the template builds, type-checks, and tests green against the published pins on its own, so a missing relink produces no error - it just means the ecosystem edits you're testing aren't the code being run. If a template-side result contradicts a change you just made in the sibling checkout, suspect the link first.

`FRONTX_ECOSYSTEM_DIR` defaults to the `../gears-frontx` sibling shown above if unset, for `dev:template:link`. `policy:template-pin-drift` makes the opposite choice on purpose: it only switches to sibling mode when `FRONTX_ECOSYSTEM_DIR` is explicitly set, so a plain `npm run policy:template-pin-drift` on a machine that happens to have an unrelated `../gears-frontx` checkout still runs the registry check CI runs, rather than silently trusting whatever is sitting next to this repo.

## CI

- **`main.yml`** - the guards above (`validate:templates`, `policy:template-pin-drift` in registry mode, `policy:token-format`, `policy:template-mfes-import-boundary`, `policy:seeded-gitignore`, `policy:version-bump-on-change` on pull requests) plus four jobs: `template-validate` (each self-contained template installed and checked standalone; overlays composed onto `template-shell` and checked as a seeded project would see them), `dashboard-template` (Dashboard Template Tests: `npm ci`, `type-check` and `test` in `template-dashboard`'s dev harness), `studio-validate-kits` (Studio Validate Kits: the installed Constructor Studio kits) and `studio-validate` (Studio Validate Artifacts: `python3 .cf-studio/.core/skills/studio/scripts/studio.py validate` over the catalogue's `architecture/`, each registered template's `<template>/architecture` and any code paths a template registers for itself, after a bootstrap that also validates the installed sdlc kit).
- **`mfe-build-gates.yml`** - builds the composed shell and MFE templates and compares the load gates and the download-size gate of the tree under test with its merge base with `main`, both built and measured in the same job (`cpt-frontx-workspace-templates-constraint-merge-base-gates`, `architecture/workspace-templates/DESIGN.md`).
- **`template-drift.yml`** - checks out `gears-frontx`'s `main` branch into a sibling path, builds its packages, then runs `npm ci` in template-shell, template-mfe and template-dashboard, `dev:template:link`, and the shell's build and type-check. Last, it runs `policy:template-pin-drift` in sibling mode against that checkout as a non-blocking signal (`continue-on-error`), since the checkout is expected to run ahead of the pins until the next publish and pin bump; registry mode is what `main.yml` runs instead, with no sibling checkout available there. Push/PR to this repo can't see a `gears-frontx` change, so this also runs on a daily schedule and via `workflow_dispatch`.
- **`publish-packages.yml`** - publishes the eight `template-shell/packages/*` workspace subpackages and `template-mfe/packages/vite-plugin-mfe-gts`, version-gated, in dependency order. `template-shell` itself is `"private": true` and is never published. Must run after the ecosystem packages a version bump here pins are themselves published on `gears-frontx` - a template publish that races ahead installs nothing until that lands.

## License

See [LICENSE](LICENSE) and [NOTICE](NOTICE).
