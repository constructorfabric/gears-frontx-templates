---
name: frontx-design
version: 0.3.0
description: Use for any visual task in a FrontX app - build, restyle, review or verify a screen or page, author or fix a theme, read or update DESIGN.md. Kit-first rules, the gate registry, references and templates for application, marketing and documentation surfaces.
---

# FrontX design

The skill for everything visual in a FrontX app; its sibling `frontx-design-proposal` draws a new page for the person to see before it is built, on their ask or after a one-line offer they accept, by the rule its SKILL.md names. This file is the map; the detail sits in the files it names. Paths are relative to `<project>/.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design/`; a copy found elsewhere has no siblings, so read the installed one.

## Binding essentials

- Kit first: components and tokens from `@gears-frontx/ui-kit` (read its installed `llms.txt`).
- For the required UI base and a kit supplied by the user, read "Kit in use" in `references/components.md`.
- Before choosing, drawing, building or reviewing a page solution, read "Kit in use" and "Pattern choice" in [the component reference](references/components.md) and the relevant installed kit docs, and "Patterns in use" in [the design record reference](references/design-md.md). Do not override kit internals to fit a page or drawing.
- The visual reference is the kit only: its installed components, `llms.txt` and component docs. Match them; import no look from anywhere else.
- Style outside kit components with CSS Modules on kit tokens. No Tailwind, no other utility-class framework, no home-made utility classes; the kit's own `utilities.css` classes are allowed.
- A pattern the kit lacks is a recorded kit gap, never a local look-alike.
- Values (colour, type, radius, spacing, elevation, motion) come only from kit tokens.
- A gate whose `waiver` is `never` binds whatever the sources say: an approved requirement that conflicts with one goes into the handoff and to the owner, it does not waive the gate. `sourcePrecedence` in `rules/design-contract.json` orders sources only for what those gates leave open; no other file orders them.
- Claim only what was observed: a width, theme or state not seen rendered is unverified.
- A missing file of this skill stops the task as `contract unavailable`; a missing app, kit doc or browser as `environment unavailable`.

Extra steps: a project that needs steps the kit's scales do not carry (a bigger type role, a wider spacing step, a taller control) or tokens of its own page surface declares them in its theme file under `src-app/app/themes/`, as one more step of a kit scale family (`--space-12`, `--text-display-xl-size`, `--control-height-xl`). A project's own tokens that are not a kit scale step (layout widths, gutters, its own type roles) live in the theme file too, under the `--app-` prefix (`--app-gutter`, `--app-hero-size`); any other unknown name the shell's theme checks reject. A literal step declared anywhere else is a SYS-002 finding where the check can tell the step's kind: a literal on a kinded property (a `font-size` or the `font` shorthand's size seat, a margin, padding or gap, a border-radius, a shadow, a transition or animation), a literal in a local custom property definition (`--x: ...`, a CSS Modules `@value`, a `style` custom property) whose own name names the kind (`--card-radius`, `--my-gap`) or whose references read in a kinded property across the scanned style sheets (a step declared in one style sheet and spent in another is reported the same; a step declared in a style sheet and spent in a script style, or the reverse, is not followed), and a literal a `var()` carries as its fallback (`var(--x, 64px)`). A definition whose name and use sites are silent declares no kind and is not reported; the check never reads `src-app/app/themes/` itself for literal steps (its native-element gate still reads sources there). Changing the page surface alone means a `--background` in the theme file (and a `--foreground` when the kit's no longer reads on it): the kit's palette stays for every other colour token, and the theme is not a palette of its own. Overriding any other kit colour token does make it one, and then every colour token of the appearance must be mapped, because a mixed palette risks unreadable pairs; the shell's theme checks enforce both halves. What a project theme changes on a screen: its extra steps and its non-colour tokens reach the screen, because nothing inside the shadow root re-declares them and the theme host attribute carries the theme's values onto the screen host. Its colours do not: colours inside a screen follow the kit's light or dark scope, so a project theme's page surface changes the shell and the screen host, not a screen's own kit surfaces.

## Tasks

| Task | Load, in order |
|---|---|
| Author or fix a theme | `references/theme.md`, `references/color.md`, then `references/verify.md` |
| Build or revise a screen | `references/generate.md`, `references/app-screens.md`, `references/state-completeness.md`, then the topic references below that match the screen |
| Adapt a page from another app | `references/move-page.md`, then the build and verify task files; use the repository's scaffolding workflow for package and integration changes |
| A new page or screen the person wants to see first, or whose look they have neither seen nor described: shown as a drawn proposal, at once or after one offer, by that skill's rule | the sibling skill `frontx-design-proposal` (`../frontx-design-proposal/SKILL.md`) |
| Place a screen in FrontX | `references/frontx-context.md` |
| Review a screen | `references/review.md`, run in a fresh context: a separate agent that sees screenshots and source, not the builder's reasoning; its report opens with a one-word verdict: `blocked`, `revise`, `unverified` or `pass` |
| Verify: static check of the source, browser check of the render, waivers | `references/verify.md` |
| Read or update DESIGN.md | `references/design-md.md` |
| Draw an illustration for a block's picture slot | `references/illustration.md`; it copies `templates/iso.ts`, `templates/iso-parts.tsx`, `templates/iso.module.css` and `templates/iso-scene.tsx` and checks with `scripts/check-iso-scene.mjs` |
| Close any task | `templates/handoff.md`, plus `templates/state-inventory.md` for a screen |

A request that spans rows runs them in this order: place, theme, build, verify, review, DESIGN.md, close. The theme, build, adapt, proposal and review rows read `DESIGN.md` at the project root first, and the project's recorded patterns as `references/design-md.md` says. Surface: application screens by default. On marketing and documentation pages every gate binds except APP-001 and APP-002, which only advise; documentation pages also load `references/typography.md`.

## Map

`references/`, task files:
- `references/generate.md` - plan, implement, self-review and fix loop for a screen; delegation; the build report.
- `references/review.md` - the fresh-context review: verdict, review order, rubric scoring, finding shape.
- `references/verify.md` - the static check, the runtime checker in a browser (runner, manual protocol, gate per checker rule), the waiver file, a build gate on request, report.
- `references/theme.md` - a shell theme on the kit token contract: value format, register, verify.
- `references/frontx-context.md` - where a screen lives: MFE package, menu entry, sub-routes, shell chrome, shadow-root styles.
- `references/app-screens.md` - APP-001 to APP-005 on a FrontX screen and how to check each.
- `references/state-completeness.md` - loading, empty, error and full per data region; the other states; how to force and check them.
- `references/design-md.md` - the DESIGN.md format, when to read it, the project's record of page patterns, its name check and contrast run, how to review a change to it.
- `references/move-page.md` - adapting a page from another app: what to take from the source and what to rebuild on the target shell and kit.

`references/`, topic files (foundations, layout and accessibility for every screen; the others when the screen has that content; all of them when unsure):
- `references/foundations.md` - token policy, hierarchy, density, radius, borders and elevation, definition of done.
- `references/layout.md` - spacing use, regions, alignment, wide/medium/narrow transformations, overflow.
- `references/accessibility.md` - WCAG 2.2 AA baseline, names, keyboard, contrast, reflow, forms.
- `references/typography.md` - type roles and floors, copy and labels, numbers, truncation, icons.
- `references/color.md` - colour jobs, status and selection, light and dark themes, chart palettes.
- `references/motion.md` - motion jobs, kit motion tokens, reduced motion, interaction feedback.
- `references/components.md` - kit requirements, pattern choice and reuse across pages; anatomy of buttons, fields, overlays, tabs, tables and cards.
- `references/patterns.md` - fallback compositions: sign-in, form, table, dashboard, inspector, log, timeline.
- `references/data.md` - metrics, KPI anatomy, charts, distributions, tables, dashboard grid, data honesty.

`rules/` (machine-readable; references cite gate ids, never restate rules):
- `rules/quality-gates.json` - the one rule registry: gate id, severity `level`, `waiver` (never, with-reason, finish), evidence, fix, finding shape.
- `rules/design-contract.json` - UI base, `sourcePrecedence`, required qualities, fallback policy, prohibitions.
- `rules/layout-contract.json` - spacing scale, fallback grid, regions, alignment and responsive order.
- `rules/component-state-matrix.json` - states per component family (a component owes those it can reach), what the kit guarantees, state combinations.
- `rules/review-rubric.json` - review categories, points, blocker gate ids, deductions, score bands.
- `rules/source-registry.json` - the public standards the rules draw on; research only, never a visual theme.
- `rules/static-check.json` - data of the static check: native elements and roles with a kit component, literal kinds with the DESIGN.md group of their tokens.
- `rules/render-check.json` - data of the render runner: the gate of each runtime checker rule id.

`templates/`, blanks to fill: `templates/state-inventory.md` (one row per data region with each state's outcome, widths and themes seen) and `templates/handoff.md` (built, checked with gate id and outcome, not checked, known gaps).

`scripts/`, run from the project root: `scripts/check-design-md.mjs` checks the `DESIGN.md` front matter token names and `version` against the installed kit; exit 0 clean, 1 findings, 2 input error.

Outside this directory:
- `DESIGN.md` at the project root - kit token names in its front matter (the kit version is its `version`) and the human summary.
- `src-app/verify_packages/design-verify/` - the runtime design-defect checker the shell loads in dev, its headless runner `npm run verify:ui` and the static check `npm run verify:static` (both `--workspace=@gears-frontx/design-verify`).
- `design-waivers.json` at the project root, when the project has one - the per-screen waivers both checks honour.

## Every task ends with

Each gate id that applies with its outcome (pass, open, waived with the quoted reason, or unverified), the filled `templates/handoff.md`, and for a screen the filled `templates/state-inventory.md`.
