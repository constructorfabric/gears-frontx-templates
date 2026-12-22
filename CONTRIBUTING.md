# Contributing

## Layout

Every top-level directory carrying `frontx-template.json` is a template (ADR-0018: manifest presence, never a `template-*` name guess - `scripts/template-discovery.mjs` is the one place that rule lives). Today three templates carry a manifest:

- **`template-shell/`** - self-contained: a full FrontX host app with its own `package.json`, lockfile, and toolchain (build, lint, type-check, test:unit, arch:deps).
- **`template-mfe/`** - add-only overlay: example MFE packages meant to be composed onto a shell by `frontx add`. It has no runtime of its own to validate standalone; `template-mfe/package.json` is a monorepo-only dev harness (see its leading `//` comment) that `frontx add` never copies into a seeded project.
- **`template-design-guardrails/`** - manifest-only overlay: a design-review AI bundle and a verification package, no root `package.json` at all.

One more template is in the repo without a manifest yet:

- **`template-dashboard/`** - its packages and runtime are in, but it has no manifest, so `frontx add` cannot apply it: a product clones this repository and connects the two packages as workspaces (`template-dashboard/docs/embedding.md`). Its widget bundle build imports the FrontX manifest build plugin from `template-mfe`'s `vite-plugin-mfe-gts` package, so it builds only inside this repository. When it gets a manifest is not decided yet. Until then `template-validate` does not see it, but the policy guards do: `scripts/template-discovery.mjs` lists it in `PRE_MANIFEST_TEMPLATE_DIRS`, the one explicit list next to manifest discovery, and only the policy guards read it. The PR that adds its manifest removes the entry. Its `package.json` is a dev harness that installs the two packages under `src-app/mfe_packages/` as workspaces; run its checks locally with `cd template-dashboard && npm ci && npm run type-check && npm test && npm run build:widgets && npm run build:host` (CI job `Dashboard Template Tests`).

`scripts/` holds the guards that keep the templates consistent with each other and with the FrontX ecosystem, plus the dev-loop tooling for working on a template against a local ecosystem checkout.

## Versioning and publishing

This repo has one long-lived branch, `main` - unlike the ecosystem repo it split from, there is
no `develop` here. `.github/workflows/publish-packages.yml` triggers on pushes to `main` and to
`release/v*`, and picks the npm dist-tag from the branch and the version string:

| Version format | Channel | Branch |
|---|---|---|
| `0.y.z-alpha.N` | `alpha` | `main` |
| `0.y.z-rc.N` | `next` | `main` |
| `0.y.z` | `latest` | `main` |
| any version | `vN` | `release/vN` |

A PR that changes non-documentation source under a governed root's `src/`, or the dependency fields of its `package.json`, must bump that root's own `version` in the same PR and update every exact pin on it (`policy:template-pin-drift`). A governed root is every `template-shell/packages/*` workspace member, and any other non-`private` `@gears-frontx`-scoped template or template workspace member added later - discovered structurally by `scripts/version-bump-on-change-check.mjs`, never a hardcoded list. `template-shell` itself is `"private": true` (a full app template meant to be seeded, not installed as a dependency) and is excluded from governance by that same non-`private` filter: it is never published to npm. `template-mfe`'s fixture MFE packages are `private` too, for the same reason: they pin published versions rather than being one.

`policy:version-bump-on-change` (pull requests only) compares the version at the PR's merge base against its head, so a bump later reverted within the same PR does not count.

Publishing (`.github/workflows/publish-packages.yml`) publishes the eight `template-shell/packages/*` workspace members and `template-mfe/packages/vite-plugin-mfe-gts` - never `template-shell` itself, which stays private and unpublished - after a push to `main` or `release/v*`, version-gated and in dependency order (leaf packages `state`, `i18n`, `auth` before `unit-producer`, before `framework`, before `react`, before `studio`, before `vite-plugin-shell`, before `vite-plugin-mfe-gts`). **Publishing must run after the FrontX ecosystem packages a bumped pin here names are themselves published on `gears-frontx`** - a template publish is not gated on that in CI (the two repos can't see each other's workflow runs), so bump the template's pins only once the ecosystem version they name is actually on the registry.

The repository requires npm 11 or newer: the root `package.json` declares it in `engines.npm` and `packageManager`, and the template lockfiles record the local `unit-producer` workspace layout only npm 11 reads. The CI guards compare the load gates and the download-size gate of your tree with its merge base with `main`, both built and measured in the same job; a change that deliberately alters the loading model needs a one-time owner override on its PR (the `loading-model-change` label; `--report-only` for a local `node scripts/load-gate-cells.mjs` run), and the PR description reports the measured comparison (`cpt-frontx-workspace-templates-constraint-merge-base-gates`).

## Template development loop

The templates pin FrontX ecosystem packages (`@gears-frontx/api`, `@gears-frontx/mfes`, `@gears-frontx/gts-plugin`, ...) to exact registry versions, so that a seeded project installs outside any monorepo. A plain `npm install` inside a template therefore always resolves the **published** version - editing a sibling `gears-frontx` checkout has no effect on a template until you relink:

```bash
git clone https://github.com/constructorfabric/gears-frontx.git ../gears-frontx   # once
cd ../gears-frontx && npm ci && npm run build:packages                            # after every ecosystem edit

cd ../gears-frontx-templates
npm run dev:template:link     # copy ../gears-frontx/packages/*/dist into each template's node_modules
cd template-shell && npm run dev
```

`dev:template:link` ([`scripts/link-template-ecosystem.mjs`](scripts/link-template-ecosystem.mjs)) reads the template's own manifests to find out which registry-pinned packages to replace, in template-shell, template-mfe and template-dashboard, so a newly pinned package needs no change to the script. It never touches `package.json` or `package-lock.json` - only the installed directories under `node_modules`. Each package is copied rather than symlinked so it resolves `react` from the template's own tree, and a copy is a snapshot: re-run after rebuilding `packages/*`. What a copied package resolves through is its `dist/`, which is why the script refuses an unbuilt package.

`FRONTX_ECOSYSTEM_DIR` controls where the ecosystem checkout is found, for `dev:template:link`: set it explicitly, or rely on the default `../gears-frontx` sibling shown above.

> **Forgetting to relink is silent.** The template builds, type-checks, and tests green against the published pins on its own. Nothing warns you. Relink after every ecosystem change, and when a template-side result contradicts a change you just made in the sibling checkout, suspect the link first.

To go back to the pinned registry versions, run `npm ci` inside the template. There is no `--unlink`: the links replace published tarball *content*, which only npm can restore.

Two ways to lose the links without meaning to:

- **any `npm install` inside the template** (say, while adding a dependency) reifies the tree from the lockfile and silently puts the registry tarballs back. Relink afterwards.
- an ecosystem rebuild that removes `packages/*/dist` (`npm run clean:artifacts` in the `gears-frontx` checkout) leaves the copies with the build they were made from: a copy is a snapshot, so the template keeps running the old build until `dev:template:link` is run again after the rebuild, and the link script refuses to run at all if the build is missing.

### How Template Drift CI installs

[`template-drift.yml`](.github/workflows/template-drift.yml) checks out `gears-frontx`'s `main` branch into a sibling path, builds its packages, installs template-shell, template-mfe and template-dashboard with `npm ci` from their committed lockfiles, then runs `dev:template:link` to copy the checkout's builds over the installed ecosystem packages. The template's own tree keeps resolving the peers of those packages (for example `axios`), because the installed packages stay in the template's `node_modules`. This job exists to detect drift between the ecosystem checkout and the template.

## Validation

```bash
npm ci
npm test                              # scripts/**/*.test.mjs, including the design skill map check
npm run validate:templates
npm run policy:template-pin-drift     # registry mode locally; set FRONTX_ECOSYSTEM_DIR for sibling mode
npm run policy:token-format
npm run policy:template-mfes-import-boundary
npm run policy:root-rules-files       # no template declares or ships a root AGENTS.md or CLAUDE.md
```

The former `policy:guideline-index` check is gone with the generated index: `template-design-guardrails/tests/design-skill.test.mjs`, run by `npm test`, checks the design skill's `SKILL.md` map instead. A file added to the skill's `references/`, `rules/` or `templates/` needs a line in that map.

Each template is also independently validatable:

```bash
cd template-shell && npm ci && npm run build && npm run type-check && npm run lint && npm run test:unit
```

`template-mfe` cannot be validated in place - its packages' `file:` links resolve into `template-mfe/../template-shell`, and its own root `package.json` is a monorepo-only harness, never something a seeded project sees. `main.yml`'s `template-validate` job composes it onto `template-shell` (the way `frontx add` does) and validates the result; there is no equivalent single local command today.

### Architecture documents

`main.yml`'s `studio-validate` job runs Constructor Studio over the documents registered in `.cf-studio/config/artifacts.toml`: the catalogue's own under `architecture/` and each registered template's under `<template>/architecture`, plus any code paths a template's system registers for its own code. It installs the CLI at the pinned release, bootstraps the runtime and the sdlc kit (pinned to `v1.2.1` in `core.toml`) with `cfs update`, which also validates the installed kit, then runs `python3 .cf-studio/.core/skills/studio/scripts/studio.py validate`. The bootstrap step carries `GITHUB_TOKEN` because cfs resolves and downloads the pinned core and kit through the GitHub API. The same check locally:

```bash
pipx install "git+https://github.com/constructorfabric/studio.git@v1.8.0"
cfs update -y --no-interactive --with-kits yes --version v1.8.0
cfs validate
```

Pass `--version v1.8.0` to every `cfs update`: without it the CLI resolves its latest release, which may differ from the version CI reads from `.cf-studio/version.toml`. Export `GITHUB_TOKEN` locally if the anonymous GitHub API limit is hit. On a fresh clone the first `cfs update` regenerates agent files before the kit exists and temporarily rewrites `.gitignore` and `core.toml`; a second run restores them, so run it twice before committing.

The catalogue root system, prefix `cpt-templates-*`, describes this repository as a collection of templates. Each template, a top-level directory with a `frontx-template.json` manifest, registers its own system over `<template>/architecture`. Each template's `[[systems]]` block is added to `.cf-studio/config/artifacts.toml` by hand; a template without one is skipped silently. A template chooses its own slug, and with it its id prefix `cpt-<slug>-`: `template-<name>`, as the three existing blocks use, and `frontx-<name>`, as `template-dashboard` uses with `frontx-dashboard`, are both valid. The slug must be unique in the registry and must not reproduce a gears-frontx prefix: not `frontx`, not `frontx-<child>` for a gears-frontx child system such as `frontx-routing` or `frontx-ui-kit`, and `cpt-<slug>-` must not begin an existing gears-frontx id. A system may find its documents by autodetect, as the existing blocks do, or list them in `artifacts = [...]`; both are accepted. Neither form reports a missing document: autodetect with `required = false` finds nothing, and a listed path that does not exist is skipped without an error. Every registered kind is `required = false` while its directory holds no documents; the PR that adds a template's PRD and DESIGN sets those two kinds of its system to `required = true`. The catalogue registers no code. A template's system may register the template's own code paths (`[[systems.codebase]]` under its block), so its `@cpt-` markers trace to its own documents; gears-frontx ADR-0033 only rules that those markers bind nothing to gears-frontx artifacts. cfs does not report a registered code path that does not exist. This repository shares no ids with gears-frontx: gears-frontx ids are internal to it and may change, so a document here never carries a backticked gears-frontx id (`cpt-frontx-*` outside the prefixes registered here) and cites the decision as plain text, such as `FrontX ADR-0033`, or as a link to its file on `main`. cfs flags neither another system's prefix in a template's documents nor a backticked gears-frontx id, nor a missing listed document or code path; review checks all of them.

## Known follow-ups

Flagged in review and deliberately left alone for now, rather than folded into an unrelated fix:

- **`runCli` boilerplate.** Every guard script in `scripts/` repeats the same shape - resolve `rootDir`/`log`/`logError` defaults, call an inner `check()`, catch and report a thrown error, set `process.exitCode` only behind an `isEntryPoint` guard. Worth a shared helper eventually; skipped here because each script's exact fields (which options it accepts, what its catch-block prefix says) differ just enough that a generic wrapper would need its own configuration surface bigger than the duplication it removes, for a change that touches every script at once.
- **Memoizing repeated reads.** A few guards re-derive the same manifest or template-discovery walk more than once per run (e.g. `template-pin-drift-check.mjs` calling `readEcosystemPackages` for both scope-matching and truth-map building). None of it is expensive at this repo's size, and caching would add invalidation surface for a cost nobody has measured as real.

## DCO

Commits must be signed off (`git commit -s`) per the Developer Certificate of Origin.
