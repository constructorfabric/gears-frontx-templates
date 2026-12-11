# Component anatomy and interaction

## Pattern choice

Use the same solution for the same job across the project's pages. Apply
this rule to every page solution, including page frames, headers, card
families, lists, controls and state presentations. Define the job by the
task, content and behavior it serves, not by the page or component name. Use
different solutions for different jobs when their requirements differ.

Before choosing, drawing or building a solution, read "Kit in use" below,
read `DESIGN-PATTERNS.md` at the project root if present, and inspect
existing solutions for the same job. Inspect them even when no pattern is
recorded. For a selection control, state what it selects, whether one or
several values may be selected, whether selection is optional or required,
and what changes after selection.

Reuse a matching pattern's components, variants and composition, including
content hierarchy, alignment, density, states and responsive behavior, when
it meets the task, applicable selection, accessibility and kit requirements.
Reuse its implementation where it fits. A neighbouring page is precedent for
the same job, not evidence of suitability for a different job.

If existing solutions disagree or a matching pattern fails a requirement,
record the conflict and the governing requirement. Resolve the conflict
under `sourcePrecedence` and `sourcePrecedenceScope` in
`rules/design-contract.json` before proceeding with that choice. Identify
affected usages and report any differences that remain; recording a
difference does not waive a gate.

When no suitable pattern exists, use the installed kit inventory to find
components or compositions that fit. Before writing or drawing them, read
each shortlisted candidate's documented purpose, required composition and
responsive guidance. For interactive parts, also read its keyboard and focus
behavior; for selection controls, read its selection model. Read further
when those sections do not settle the choice. Choose the documented fit and
use supported kit parts for composition. Follow "Patterns in use" in
`references/design-md.md` before adding an implemented pattern to the
project record.

For a choice with plausible alternatives, record the chosen solution and a
short reason, then the alternatives actually considered and one reason each
was rejected. Cite the installed doc path and section supporting each
component reason, and the requirement or project pattern supporting each
composition reason. Keep this once in the component map or proposal record
and link it from the final handoff. Do not invent alternatives for an
unambiguous choice.

Configure kit components through documented props, variants and supported
theme or styling hooks. Keep page layout outside the component. Do not
target internal descendants or private variables, or use specificity
overrides, to change its appearance or behavior. Using a token value does
not make an internal override supported. If the public API cannot express
the required result, record a kit gap and compose from supported parts
without imitating or patching the component.

## Kit in use

Read the UI base in `rules/design-contract.json`, the project's `DESIGN.md`,
the installed kit inventory and relevant component docs before choosing
components or tokens. Use the kit named by the contract and its supported
project theme. Use its documented components, variants and compositions
where they meet the task; keep the existing styling boundary and kit-gap
rules.

When the user supplies a kit, read its inventory, docs and relevant
implementations too. Check whether its components, tokens and styling
requirements fit the current contract and checks. Reuse supplied
compositions that fit through "Pattern choice".

If the supplied kit requires a different UI base or conflicts with a binding
rule, record the requested kit, the conflicting rule and what support is
missing in the proposal's open questions or the build handoff. Keep use of
that kit unresolved until the contract and tooling support it. Do not
silently substitute the default kit, mix the kits, or claim support from a
prose change. Apply `sourcePrecedence` only within `sourcePrecedenceScope`;
keep every non-waivable gate binding.

## Every interactive component

It has a semantic role and accessible name, a stable anatomy, the global
states, its family's states, keyboard behavior, token mapping, and density
and responsive behavior. The minimum per family, what the kit guarantees and
the combinations to check are in `rules/component-state-matrix.json`
(APP-004, INT-003). Do not restate or rebuild the kit's keyboard and focus
mechanics; check the result with a manual keyboard trace (INT-002,
`references/accessibility.md`, "Keyboard and focus"). For dialogs and other
overlays, check focus trapping, Escape and focus return. Report behavior you
did not observe as unverified.

## Buttons and links

- A button acts; a link navigates.
- At most one primary button per region.
- Destructive actions use danger semantics and a confirmation in proportion
  to the consequence.
- A loading button keeps its width, accessible name and status.
- A disabled control **SHOULD** say why when the reason is not obvious.

## Fields

- Labels stay visible after input; a placeholder is an example, not a label.
- Error, help and character count share one reserved message area.
- Search fields use search semantics and a clear control when clearing helps.

## Menus, popovers, dialogs and inspectors

- A dialog is for a bounded decision, not a stand-in for a page.
- An inspector keeps the list context and shows the selected entity; its
  selection **SHOULD** be in the URL when routing exists.
- Overflow menus hold tertiary actions, never the only path to a common task.

## Tabs and navigation

Tabs switch views within one scope; navigation changes location or level.
Use tabs for switching associated content panels. When a control changes
which records appear in one result set, choose a documented filtering or
selection control with the required selection model; a tab-like appearance
alone does not make Tabs appropriate. Take component names, variants and
composition from the installed kit docs.

The selected tab is distinct visually and programmatically. The same
destination is not in both tabs and local navigation without a recorded
reason.

## Tables and grids

- A semantic table for read-oriented data; an interactive grid only when
  cell-level keyboard navigation is really needed.
- Sorting sits in the column header with the kit's sort indicator and
  `aria-sort` on the sorted header (`references/typography.md`); column
  controls sit in the table header region, not as a page action (DAT-002).
- Pagination sits in the table footer and states range, total and current
  page; it is required when the shown range is smaller than the result set.
- Selection, hover, focus and status stay distinguishable.
- Row actions use one overflow pattern; frequent primary actions may be
  visible.

## Cards and widgets

- A card exists only when its boundary makes a meaningful group or target;
  never nested for decoration.
- Cards in a family share title, value, supporting content and action
  baselines.
- A widget declares title, metric basis, timeframe, state, visualization and
  drill-down as they apply (`references/data.md`).
- When a card variant uses an enclosing border, keep that border continuous
  around the card, including its corners. Preserve intentional shared edges
  and borderless variants defined by the kit; do not patch kit internals to
  add an outline.

## Feedback components

Inline validation stays with its field; banners carry page or section
consequences; toasts confirm transient, non-blocking outcomes; progress
indicators name the operation and show completion or failure.
