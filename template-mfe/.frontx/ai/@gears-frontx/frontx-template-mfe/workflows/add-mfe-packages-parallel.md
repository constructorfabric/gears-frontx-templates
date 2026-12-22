# Workflow: Add multiple MFE packages in parallel

Use with the `add-mfe-package` skill when a task needs two or more new MFE
packages. That skill stays the authority on every per-package step; this
workflow adds the phase structure that lets the per-package work run
concurrently. It exists because MFE packages are disjoint directories: once
scaffolding has touched the shared files, one agent per package can fill its
own directory without ever contending with the others, and total wall-clock
approaches the slowest single package instead of the sum.

The structural rule the whole workflow enforces: **every write to a shared
file happens in a serial phase; the parallel phase writes only inside each
agent's own package directory.** Shared files are the root `package.json` and
lockfile, `public/generated-packages.json`, and anything under
`src-app/app/` — nothing else on this list should ever need touching for a
new MFE.

## Phase 1 — Scaffold serially (orchestrator)

1. **Build the shell's packages before any package check** - run `npm run build:packages` once at the project root (the applied shell). The lead runs it here, and it must finish before any subagent starts its scoped checks: the per-package `type-check`, `test:unit` and `build` in Phase 2 resolve `@gears-frontx/react` through its built output (`dist/`), which a fresh seed does not carry, so a package check before this build stops on `TS2307: Cannot find module '@gears-frontx/react'`. The lead runs it once; subagents do not run it themselves. `npm run build:mfes` and `npm run dev:all` build the shell packages themselves, so this explicit step only matters for the package checks run before them - the Phase 2 scoped checks.
2. **Create every new MFE serially** - for each new MFE, run the command of the skill's step "Create the package": `npm run new:screen -- <slug> "<Title>"` with `--no-install`, one run after another, never in parallel. The runs share the port sequence and the project identity, so parallel runs could take the same port or race the writing of `src-app/mfe_packages/project.json`; the command stages each copy and renames it into place only after verifying it, so a refusal changes nothing, except that on a project without `src-app/mfe_packages/project.json` that file may already be written, and the next run reuses it, and that empty cache folders may stay under `node_modules/.cache`: a refusal that comes once staging has begun (the staged copy fails its verification, for example) removes its own copy but not the folder that held it, `node_modules/.cache/frontx-new-screen`; a refusal names its reason (a taken slug, route, id or package name, for example). The command picks every port itself, the way the skill's creation step says (from `3010` in steps of 10, never the host dev port and never a port another package declares), so no central port list is kept by hand.
3. **Declare each package's full dependency set, then link every workspace with one `npm install`** - the scaffold already carries `@gears-frontx/ui-kit` and the framework packages; add anything the screen's plan calls for, then run `npm install` once at the project root, after the last run of the command (the runs above used `--no-install`). The lead runs it, once, after every package has landed: the install links each new workspace under `node_modules/@gears-frontx/` and records it in `package-lock.json`, and without it `npm ci` exits 1 with `Missing: <new name>@<version> from lock file`. Never let two agents install at once: npm writes one `node_modules` tree and one lockfile for the whole project, and two concurrent installs can leave a half-linked tree with a lockfile that matches neither. The lockfile is a shared file: after this step, no agent installs anything.
4. **Confirm each package** from the command's own output before dispatching: each run prints the package folder, the route, the menu label, the preview port and the file to edit.

## Phase 2 — Fill in parallel (one agent per MFE)

Dispatch one implementation agent per package using your environment's
subagent mechanism (the Task/Agent tool in Claude Code and compatible
harnesses), issuing every dispatch in a single message so they actually run
concurrently. Dispatch in the FOREGROUND — blocking calls whose results
return into your turn. Never dispatch as background tasks and end your turn
to wait for notifications: in headless runs the session exits with your turn
and orphans every background agent mid-write. This phase is a dispatch, not a description: when a subagent
mechanism exists, performing the per-package fill inline in your own context
is not following this workflow. Only if your environment truly has no way to
run agents does Phase 2 fall back to filling the packages one at a time under
the same per-package contract and boundaries — and then your final report
must say the parallel phase ran serially and why, because a silent fallback
reads as parallel execution that never happened.

Each dispatch prompt must carry, explicitly:

- the single package directory the agent owns — the only place it may write;
- the skill's steps "Implement the lifecycle" and "Build the screen's UI" as its contract, plus the skill's Boundaries section;
- when a design-contract bundle is installed (any AI bundle shipping a
  `frontx-design` skill; check for
  `.frontx/ai/*/*/skills/frontx-design/`),
  the full contract handover that skill's `references/generate.md` requires:
  the concrete paths of its `SKILL.md`, `references/generate.md` and the
  references it loads, and the
  instruction to read them first — the contract does not transfer by
  implication, and per-agent dispatch is exactly the delegation case that
  rule exists for;
- the iteration-scoped check commands: `npm run type-check
  --workspace=<package-name>`, `npm run test:unit --workspace=<package-name>`,
  `npm run build --workspace=<package-name>`. Scoped checks are what make the
  parallelism safe — a full sweep run mid-fill would judge another agent's
  half-finished package and fail on defects that are not this agent's to fix.

Hard boundaries for every parallel agent, stated in the dispatch prompt:

- no writes outside its own package directory;
- no `npm run build:packages` - the lead builds the shell's packages once in
  Phase 1, and every check resolves them from that build;
- no `npm install`, no lockfile or root-manifest edits — a mid-fill
  dependency need is a blocking return to the orchestrator, which applies it
  serially and re-dispatches that one agent;
- no `packages:publish`, no full type-check/test/build sweeps, no dev
  server — rendered verification belongs to Phase 3.

Each agent returns its changed files, the states it implemented, and its
unresolved or unverified gaps (the report shape of `references/generate.md`
in the `frontx-design` skill when the guardrails bundle governs).

## Phase 3 — Integrate serially (orchestrator)

1. `npm run build:mfes`, then `npm run packages:publish` — once, after
   every agent has returned.
2. The full gate, once: `npm run type-check`, `npm run test:unit`,
   `npm run arch:deps`.
3. `npm run dev:all`; confirm every new screen mounts with zero console
   errors. When the guardrails bundle is installed, run its `frontx-design`
   skill's `references/verify.md` flow once across all new screens: one
   closing pass, not one per package. Reach each screen by its menu label
   (`--menu "A,B"`) or its composed address (`--routes "/?screen=orders"`),
   never by the bare route value (`/orders`), which leaves the content area
   empty and reads as clean.
4. Review the new screens against each other: parallel agents never saw each
   other's output, so cross-screen consistency (shared terminology, matching
   list/detail conventions, consistent density and action placement) is the
   one defect class this workflow structurally cannot catch earlier and must
   check here.

If any Phase 3 step fails inside one package, hand the failure back to that
package's agent (or a fresh one) with the same Phase 2 contract and re-run
only the affected integration steps — the other packages' results stand.
