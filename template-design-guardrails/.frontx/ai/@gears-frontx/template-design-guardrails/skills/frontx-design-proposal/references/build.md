# Build from the record

A later session, often with no memory of the request, reads the record and hands the build back to the flow that invoked this step. Everything it needs is in the record.

## 1. Find the record

```bash
ls .frontx/proposals/
node -e 'const fs=require("fs"),p=".frontx/proposals/<page-id>";const rs=fs.existsSync(p)?fs.readdirSync(p,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&/^r[1-9][0-9]*$/.test(e.name)).map(e=>Number(e.name.slice(1))):[];if(rs.length)console.log("r"+Math.max(...rs))'
```

When the page has a revision, read CHOICE.md of the highest one. The second line lists only the page folder's revision directories, named `r` with a number that is not 0 and no leading zero (`^r[1-9][0-9]*$`), skips symlinks, files and every other name, and prints the highest one by number, so `r10` after `r9` and never the text order that sorts `r10` before `r2`. It prints nothing when the page has no revision folder: no revision yet, so the marks below decide. Its Status decides:

- `selected`: the chosen design for the pending build the record's Request quotes. For that same pending build the step is done on every later entry: it hands that revision folder back at once (see "Hand-off") and asks nothing. A small change to the page already built goes through `references/offer.md`'s "No offer" rules without reopening the choice; a substantial new design request is judged by `references/offer.md` again and, when a proposal follows, makes a new revision (`references/revise.md`). Every entry acts by the table in `references/record.md`, "Entering again".
- `replaced`: do not build. This is the highest revision, so the next one was not made yet: continue with `references/revise.md` from its step 2, or ask the person.
- `awaiting selection` with the person's answer in hand (it often comes with the request to build, as a text copied from the page's answer block or in their own words): record it first as `references/record.md`, "Record the answer", says, run the check below on the folder, and hand the build back to the flow that invoked this step only when it is clean and Status reads `selected`. A reply that is not a choice is answered there, not built.
- `awaiting selection` with no answer from the person: stop. Nothing is chosen; give the person the absolute path of that revision's `proposal.html`, open it if the session can, and ask for the answer. A recommendation is not a choice.
- a revision whose step did not finish (no `proposal.html`; or `proposal.html` without `CHOICE.md`; or a missing or unreadable `survey.json`): an interrupted run, not a broken record; resume it into the same folder as `references/record.md`, "Entering again", says. A record whose CHOICE.md says its page was shown or selected while `proposal.html` is gone is not this case: it is a damaged record, reported and asked about, never redrawn.
- no revision, `declined.md` in the page folder: the person declined the step; hand the build back at once with no choice and no new offer, unless the current request asks to see the page drawn, which starts `r1` (`references/propose.md`).
- no revision, only `skipped.md`: the step skipped this page for the request that mark records. For that same pending request, hand the build back at once with no choice and no new offer; a distinct request is judged by `references/offer.md` again; an explicit request to see the page drawn starts `r1` (`references/propose.md`).
- no revision, only `offered.md`: the offer is outstanding; the current reply decides it as `references/offer.md` says (accept draws, refusal or build at once writes `declined.md` and hands back, silence or an unrelated request keeps the build paused and builds nothing).
- no record at all: this skill has not run for the page, so the request is judged now, before anything is handed back, by `references/offer.md`'s "Asked for", "Offered once" and "No offer" bullets - not by restarting this record-first procedure, which has no record to read. "Asked for" takes the step at once (`references/propose.md`); an offer writes the offer line and `offered.md` and ends the turn; a "No offer" case writes `skipped.md` (`references/record.md`, "Marks") and hands the build back. Only when the offer is decided - the step taken, declined or skipped - is the build handed back to the flow that invoked this step, to run through `../frontx-design/SKILL.md`.

Check the record before building on it; a finding is a broken record, reported and asked about, not built around:

```bash
S=.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal
node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/<revision>"
```

## Hand-off

Hand the build back to the flow that invoked this step with the step's result, the same on every entry: for a selected record, the path of that revision folder, whose CHOICE.md is the build's input; after a decline or a skip, no choice (the person's request as given). This document builds nothing. The flow that invoked the step, for example the MFE template's `add-mfe-package` skill, continues its own steps; when none is in progress, as in a later session, the build runs through `../frontx-design/SKILL.md`, task "Build or revise a screen", whose `../frontx-design/references/generate.md` ("Building from a proposal record") says how the record is used. Every path of the step ends here - a recorded choice, a skip by the step's own rule, a decline - and the remaining stages of the route run after control returns.
