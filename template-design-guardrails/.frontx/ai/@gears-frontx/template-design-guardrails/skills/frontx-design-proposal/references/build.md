# Build from the record

A later session, often with no memory of the request, reads the record and hands the build back to the flow that invoked this step. Everything it needs is in the record.

## 1. Find the record

```bash
S=.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal
ls .frontx/proposals/
node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>"
```

The check reads the page folder: its marks while it holds no revision folder, else its highest revision, found by number among the folders named `r` with a number that is not 0 and no leading zero (`r10` after `r9`, never the text order that sorts `r10` before `r2`); a folder shaped like one but misnamed (`r0`, `r03`) is no revision and is named in a finding. It prints the findings, then `state: <name>`, then the summary line. Act by that row of the table in `references/record.md`, "Entering again": it is the one list of the entry states, and a finding is never built around. For the build the rows come to four outcomes:

- a chosen design: `selected`, or `page-findings` with Status selected, for the same pending build: hand that revision folder back at once (see "Hand-off") and ask nothing; the build that was started on it and stopped continues where it stopped.
- no chosen design: `declined` and `revision-declined` for the request they record (an older `declined.md` without Request: any request), `skipped` for the request it records (only `skipped.md`, or `skipped.md` beside `offered.md`), or a skip or shipped content on `no-record`: hand the build back with the person's request as given; a different request after a refusal is judged afresh, as rows 2 and 12 of `references/record.md`, "Entering again", say; after a refusal its quoted words decide whether the build goes on ("Record a refusal" in `references/record.md`).
- a small change to a page already built on a choice (`selected`, a fix, one more field, a text change): `skipped.md` is published for that request and the change is handed to the build from the request as given; the choice is not reopened. A request the latest `skipped.md` already records is handed back as the skip left it, with no new suggestion to draw.
- nothing to build yet: every other row. `awaiting` stops for the person's answer: with an answer in hand, record it first ("Record the answer"), and hand the build back only when the check is clean and Status reads `selected`; a reply that is not a choice is answered there, not built; with no answer, give the absolute path of that revision's `proposal.html`, open it if the session can, and ask. A recommendation is not a choice. `replaced`: do not build; continue with `references/revise.md` from its step 2, or ask the person. `offered`: the offer is outstanding and the current reply decides it. `surveyed`: the framing questions were asked; the reply that answers them continues the proposal, never a build. `uncommitted`, `damaged`, `page-missing`, `replace-pending`, `lineage-broken` and `record-findings`: the row's action first, never a build.

With no record at all (`no-record`) this skill has not run for the page, so the request is judged now, before anything is handed back, by `references/offer.md`'s "Asked for", "Offered once" and "No offer" bullets - not by restarting this record-first procedure, which has no record to read. "Asked for" takes the step at once (`references/propose.md`); an offer writes the offer line and `offered.md` and ends the turn; a "No offer" case writes `skipped.md` (`references/record.md`, "Marks") and hands the build back. Only when the offer is decided - the step taken, declined or skipped - is the build handed back to the flow that invoked this step, to run through `../frontx-design/SKILL.md`.

## Hand-off

Hand the build back to the flow that invoked this step with the step's result, the same on every entry: for a selected record, the path of that revision folder, whose CHOICE.md is the build's input; after a decline, a refusal of a shown page or a skip, no choice (the person's request as given, and a refusal's words). This document builds nothing. The flow that invoked the step, for example the MFE template's `add-mfe-package` skill, continues its own steps; when none is in progress, as in a later session, the build runs through `../frontx-design/SKILL.md`, task "Build or revise a screen", whose `../frontx-design/references/generate.md` ("Building from a proposal record") says how the record is used. Every path of the step ends here - a recorded choice, a skip by the step's own rule, a decline - and the remaining stages of the route run after control returns.
