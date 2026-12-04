# Build from the record

A later session, often with no memory of the request, reads the record and hands the build back to the flow that invoked this step. Everything it needs is in the record.

## 1. Find the record

```bash
ls .frontx/proposals/
ls ".frontx/proposals/<page-id>/" | sort -t r -k 2 -n | tail -n 1
```

Read CHOICE.md of the highest revision of the page. Revisions compare by the number after `r` (`r10` after `r9`), never as text, where `r10` sorts before `r2`; the second line prints the highest one on macOS and Linux alike. Its Status decides:

- `selected`: go on with that revision.
- `replaced`: do not build. This is the highest revision, so the next one was not made yet: continue with `references/revise.md` from its step 2, or ask the person.
- `awaiting selection` with the person's answer in hand (it often comes with the request to build, as a text copied from the page's answer block or in their own words): record it first as `references/record.md`, "Record the answer", says, run the check below on the folder, and hand the build back to the flow that invoked this step only when it is clean and Status reads `selected`. A reply that is not a choice is answered there, not built.
- `awaiting selection` with no answer from the person: stop. Nothing is chosen; give the person the absolute path of that revision's `proposal.html`, open it if the session can, and ask for the answer. A recommendation is not a choice.
- no record: this skill has not run for the page; hand the build back to the flow that invoked this step to run through `../frontx-design/SKILL.md`, or propose first.

Check the record before building on it; a finding is a broken record, reported and asked about, not built around:

```bash
S=.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal
node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/<revision>"
```

## Hand-off

Hand the build back to the flow that invoked this step: the recorded, checked choice is its input, and this document builds nothing. The flow that invoked the step, for example the MFE template's `add-mfe-package` skill, continues its own steps; when none is in progress, as in a later session, the build runs through `../frontx-design/SKILL.md`, task "Build or revise a screen", whose `../frontx-design/references/generate.md` ("Building from a proposal record") says how the record is used. Every path of the step ends here - a recorded choice, a skip by the step's own rule, a decline - and the remaining stages of the route run after control returns.
