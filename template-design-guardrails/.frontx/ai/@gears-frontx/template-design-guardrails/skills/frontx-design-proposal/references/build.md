# Build from the record

A later session, often with no memory of the request, reads the record and hands the build back to the flow that invoked this step. Everything it needs is in the record.

## 1. Find the record

```bash
ls .frontx/proposals/
ls ".frontx/proposals/<page-id>/" | sort -t r -k 2 -n | tail -n 1
```

When the page has a revision, read CHOICE.md of the highest one. Revisions compare by the number after `r` (`r10` after `r9`), never as text, where `r10` sorts before `r2`; the second line prints the highest one on macOS and Linux alike. Its Status decides:

- `selected`: go on with that revision; for the same pending build the step is done: on a later entry it draws nothing and asks nothing, and hands the build back at once (see "Hand-off"). A request that changes the chosen page is a change to a chosen design (`references/propose.md`).
- `replaced`: do not build. This is the highest revision, so the next one was not made yet: continue with `references/revise.md` from its step 2, or ask the person.
- `awaiting selection` with the person's answer in hand (it often comes with the request to build, as a text copied from the page's answer block or in their own words): record it first as `references/record.md`, "Record the answer", says, run the check below on the folder, and hand the build back to the flow that invoked this step only when it is clean and Status reads `selected`. A reply that is not a choice is answered there, not built.
- `awaiting selection` with no answer from the person: stop. Nothing is chosen; give the person the absolute path of that revision's `proposal.html`, open it if the session can, and ask for the answer. A recommendation is not a choice.
- no revision, `declined.md` in the page folder: the person declined the step; hand the build back at once with no choice and no new offer, unless the current request asks to see the page drawn, which starts `r1` (`references/propose.md`).
- no revision, only `offered.md`: the offer is outstanding; the current reply decides it as `references/offer.md` says (accept draws, refusal or build at once writes `declined.md` and hands back, silence or an unrelated request keeps the build paused and builds nothing).
- no record at all: this skill has not run for the page; hand the build back to the flow that invoked this step to run through `../frontx-design/SKILL.md`, or propose first.

Check the record before building on it; a finding is a broken record, reported and asked about, not built around:

```bash
S=.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal
node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/<revision>"
```

## Hand-off

Hand the build back to the flow that invoked this step with the step's result, the same on every entry: for a selected record, the path of that revision folder, whose CHOICE.md is the build's input; after a decline or a skip, no choice (the person's request as given). This document builds nothing. The flow that invoked the step, for example the MFE template's `add-mfe-package` skill, continues its own steps; when none is in progress, as in a later session, the build runs through `../frontx-design/SKILL.md`, task "Build or revise a screen", whose `../frontx-design/references/generate.md` ("Building from a proposal record") says how the record is used. Every path of the step ends here - a recorded choice, a skip by the step's own rule, a decline - and the remaining stages of the route run after control returns.
