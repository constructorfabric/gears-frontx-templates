# Adapt a page from another app

Inspect the source page and the shared code and data contracts that
determine its user-facing behavior, without modifying the source.
Identify its content, actions, navigation, selection and filtering
rules, calculations, formats and applicable states. Use this inventory
as the baseline, with the changes requested for the target app. Before
any design decision, read the target project's recorded patterns
(`references/design-md.md`, "Patterns in use").

Preserve required content and behavior while expressing the page in the
target app's shell, layout conventions and installed kit. Preserve supplied
final copy under references/typography.md. Map each source solution's job to
the target project's patterns through "Pattern choice" in
references/components.md, including the page frame, headers, card families,
lists, controls and state presentations. A source library's or component's
name or appearance is never the reason for a choice. Record every difference
in interaction from the source in the existing handoff. Do not import an
incompatible visual system or recreate it by overriding kit internals.

Record intentional changes and unresolved conflicts in the existing
handoff. Follow the normal gate and source-precedence rules; source
behavior does not waive accessibility requirements. Distinguish a
missing drawing block from a missing kit capability.

Use the repository's scaffolding and implementation workflow for
package creation, framework changes, data integration and test
adaptation. This reference does not prescribe their architecture or
require a separate migration record.

Continue with references/generate.md and references/state-completeness.md.
Check applicable states in the rendered target app and record the
results in the existing state inventory. Tests may provide additional
behavior evidence; a state not seen rendered remains visually
unverified. Mark a state not applicable only when the data and
interaction model cannot produce it.
