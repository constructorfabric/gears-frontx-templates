# Handoff: <task>

Date: <YYYY-MM-DD> | Surface: <application screen, marketing page or documentation page>

Review verdict: <blocked, revise, unverified or pass, per `references/review.md`; or "no review yet">

## Built

- <file or screen>: <what changed, one line each>
- Source record: <proposal record folder and revision the build consumed, or "none">

## Page access

- Address: <page URL or local file path>; <running, stopped after verification, or not verified>
- Start again: <verified start command> in <working directory>, then <how to open the page>; when the app could not be started, the documented command marked "not verified" with the reason; or "not needed"

## Patterns

- Pattern choices: <link to the choice record; in a direct build, the chosen solution, its reason and each rejected alternative with its reason; or "none">
- Patterns in use: <links to `DESIGN-PATTERNS.md` entries reused, introduced or changed, including existing patterns first recorded by this build; or "none">
- Pattern conflicts: <job, governing requirement, resolution, affected usages and any remaining differences; or "none">

## Checked

Each gate line names the gate id, the outcome and the evidence; a SHOULD deviation names the rule and the reason.

- <GATE-ID> pass: <what was observed, where, at which width and theme>
- <GATE-ID> open: <finding and proposed correction>
- <GATE-ID> waived: <the reason quoted from the screen's `design-waivers.json` entry (the one record of every waiver, checked or review-only); only for gates whose waiver is with-reason>
- SHOULD deviation: <rule, file and section>: <reason>; only if no `with-reason` gate covers the deviation; repeated in the commit message.

## Not checked

Everything that was not seen rendered, with the reason.

- <GATE-ID or state or width>: <why it was not checked and how to check it>

## Known gaps

- Kit gaps (SYS-005): <pattern the kit lacks, how it was composed instead>
- Product decisions pending: <decision, recommended default, who decides>
- Conflicts with a never gate: <decision that collided with the gate, raised with whom>
- Differences from a proposal drawing: <each difference and its reason; or "none">
