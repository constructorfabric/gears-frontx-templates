# The record

What the person was shown and what they chose, kept in the project so a later session with no memory builds the right page.

## Where it lives

```
.frontx/proposals/<page-id>/<revision>/
  proposal.html   the page the person saw
  survey.json     the survey it was drawn from
  CHOICE.md       the record (templates/CHOICE.md)
```

Revisions are `r1`, `r2`, and so on, compared by number (`r10` comes after `r9`); the page id is lower-case letters, digits and single hyphens (checked). The record is project documentation: it may be committed, it sits outside `src-app/` and no build includes it. The worked example is `assets/proposals/team-tasks/`: `r1/` replaced after feedback, `r2/` awaiting selection, and `CHOICE.selected.md`, the r2 record once selected.

## Entering again

On every entry, `references/offer.md`, `references/build.md`, "Find the record", and `references/propose.md`, step 0, read the page's record first and act by this table; it is the one list of the entry states, and the other files link here instead of restating it. Read the page folder `.frontx/proposals/<page-id>/`: its marks and, when one exists, the CHOICE.md of the highest revision (`references/build.md`, "Find the record", finds it). One row applies; when two seem to, the more specific state decides: a damaged record first, then a revision's state over the marks, then the marks.

| The record on entry | The request | The step |
|---|---|---|
| Marks only (`offered.md`, `declined.md` or `skipped.md`, no revision folder) | whatever the person now asks | `references/offer.md`'s bullets decide: an offer mark means the offer is outstanding and the current reply decides it; a decline mark hands back with no new offer; a skip mark governs only the request it records. |
| A decline or a skip mark | an explicit request to see the page drawn | Always starts a proposal: `references/propose.md` from step 1, as `r1`. |
| `selected` | the same pending build, on any later entry, also right after the hand-off | The step is done: hand that revision folder back at once (`references/build.md`, "Hand-off"), asking nothing. |
| `selected` | the build was started on the choice and stopped before it finished | The same pending build continues: return the choice at once and let the build resume where it stopped; no new proposal, no redraw. |
| `selected` | a small change to the page already built (a fix, one more field, a text change) | `references/offer.md`'s "No offer" rules apply and the choice is not reopened: the change goes to the build from the request as given. |
| `selected` | a substantial new design request | Judged by `references/offer.md` again, like any new request; when a proposal follows, it makes a new revision (`references/revise.md`), and the chosen revision keeps its record. |
| The highest revision is `awaiting selection` | the person's answer, or a request to build with no answer | With an answer that carries a choice (it often comes with the request to build, as a text copied from the page's answer block or in the person's own words): record it first ("Record the answer" below), run `check-proposal.mjs` on the folder, and hand the build back only when it is clean and Status reads `selected`; a reply that is not a choice is answered there, not built. With no answer: stop, nothing is chosen; give the person the absolute path of that revision's `proposal.html`, open it if the session can, and ask for the answer and wait. A recommendation is not a choice. |
| The highest revision is `replaced` (the next revision was not made yet) | anything | Do not build: continue with `references/revise.md` from its step 2, or ask the person. |
| The highest revision is unfinished (no `proposal.html`; or `proposal.html` without `CHOICE.md`; or a missing or unreadable `survey.json`) | continue it | An interrupted run, not a broken record: resume `references/propose.md` into the same folder at its earliest incomplete step (no or invalid `survey.json`: step 1; no `proposal.html`: step 3; `proposal.html` without `CHOICE.md`: run `check-proposal.mjs` on the folder: a page with findings of its own resumes at the step those findings point to (drawings: step 3, notes and pins: step 4, sections and text: step 5), and a page whose only finding is `CHOICE.md: [record] missing` resumes at step 7), keeping every finished part: never copy the skeleton over an existing `proposal.html`, and re-run the survey only when `survey.json` is missing or invalid. |
| The highest revision is an unfinished feedback round over a replaced one (`r2` incomplete, `r1` `replaced`) | continue it | Resume `references/revise.md` in the same `r2` at the earliest step whose output it lacks (a CHOICE.md in `r2` whose Revision is `r1` is the copy an interrupted step 2 left: delete it, and `r2` counts as without CHOICE.md; no `proposal.html`: step 2; `proposal.html` without `CHOICE.md`: run `check-proposal.mjs` on the folder: a page with findings of its own resumes at step 2, and a page whose only finding is `CHOICE.md: [record] missing` resumes at step 3), from the feedback the replaced revision's CHOICE.md records; never re-copy `r1` over the work `r2` already holds. |
| A record whose CHOICE.md says its page was shown (`awaiting selection`) or `selected`, while its `proposal.html` is gone or unreadable | anything | A damaged record: report it and ask the person; never redraw what the record says was shown. |
| Revisions `r2` and `r10` both exist | find the latest | Revisions compare by number, never as text: `r10` is the highest, as `r2` is after `r1`. |

A `selected` record is the chosen design for the pending build its Request quotes; it does not retire. "Handed to build" is not "built": the record carries no date that claims the build finished, and the flow that builds the page records completion in its own terms. Entering again never asks the person to choose again only because the record is old.

## Revisions

A revision is what the person was shown, and it does not change after it is shown, except the fields under "Selection" and "Build hand-off" in CHOICE.md (and Status), filled once when the person answers. A new revision when the request changes, when the person asks to see changed drawings before choosing, or when an assumption the drawings rest on turns out wrong: `references/revise.md` is the procedure. The old revision's Status becomes `replaced` with the feedback quoted; the new one names it under Replaces; both folders stay. Small changes the person asks for together with a choice ("A, but due date first") need no new revision: they go into "Requested changes".

## Fill CHOICE.md before showing

Copy `templates/CHOICE.md` into the revision folder and fill every field from steps 1 and 2 of `references/propose.md`: Status `awaiting selection`, Replaces (`none` in r1, else the previous revision), the request quoted, purpose, users, main task, assumptions, non-goals; Design `one` or `options`, one `- Option <letter>:` line per option with its name, best for and trade-off (none with one design); Recommended; Open questions; Ready answers, for each open question its ready answers as the answer block shows them, the suggested one marked `(suggested)` (`1. only on request (suggested), under All, with the rest; 2. ...`), `none` without open questions; Decisions, each choice the page draws with its source (the request, the survey, the person's feedback, our proposal) and its state, as the page's chips show it (`one list with search instead of tabs (the request): accepted; Download all removed (our proposal): open q-1`); Reuses, the full list the page's "Built from what the app already has" line sums up: each reused solution in plain words with its entry in `DESIGN-PATTERNS.md`, or its kit components or composition and the screen that uses it when no entry exists, then "New:" and each proposed solution with its kit components or composition or "a kit gap"; record choices with plausible alternatives and any conflicts as "Pattern choice" in `../frontx-design/references/components.md` describes, and keep unimplemented choices here rather than adding them to `DESIGN-PATTERNS.md`; Optional parts, for each of flow, storyboard, guarantees and position cue "added" or "not added" and why, separated by semicolons (`flow: added, the invitation branches on an existing member and a used link; storyboard: not added, no screen changes through an interaction the states leave out; ...`), matching the page; Kit version (from `node_modules/@gears-frontx/ui-kit/package.json`); Template versions, each applied template with the version of the files this proposal actually used; Survey, a one-line summary of `survey.json`. A field with nothing to say gets `none`. Every field under "Selection" and "Build hand-off" stays `none yet`.

Template versions: each template's `scaffoldedFromVersion` in `.frontx/provenance.json`. The AI bundle under `.frontx/ai/` carries no version of its own and may have been updated after the template was applied, so for this guardrails template add `frontx-design-proposal skill` followed by the `version:` in the front matter of this skill's `SKILL.md` as it is when the page is made (never a number copied from an example): `template-design-guardrails 0.1.0-alpha.9 (applied), frontx-design-proposal skill <version>`. With no `provenance.json`, write the skill version and `applied version unknown`.

Check the folder, with `S` set as in `references/propose.md`; the last line must read `clean: 0 findings`.

```bash
node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/<revision>"
```

The check also compares the options of CHOICE.md with the page's options.

## Record the answer

Only the person's own reply selects. A recommendation, an answer the page picked in advance, a silence, or an agent's reading of the person's mood selects nothing.

1. Quote the reply word for word under "Person's words", in double quotes. A text copied from the page's answer block is the person's reply like any other: quote it word for word on one line, its line breaks written as ` / `. The answers the page had picked in advance select nothing on their own: only a text the person sends, or their own words, does.
2. A clear choice ("B", "ok", "the table, but due date first"): set Status `selected`; Chosen to the option letter (either case), or `design` with one design; Answers to the answer to each open question, saying when it was the suggested one the person sent, or `not answered` for one left open; Requested changes to each change asked for, or `none`; Selected on to the date. A reply that leaves the choice to the agent ("whichever you think") selects the recommended option; quote it as it is.
3. A reply that is not a choice (a question, "both", a request for something else): answer it and ask one short question that settles the choice. A request to see something else is a new revision.
4. Fill the build hand-off from the chosen drawing and the answers:
   - Route: the address and the package, new or existing.
   - Menu place: label and order among the existing screens.
   - Regions: the page's regions at each width (1440, 768, 390): what sits where, and what changes on a phone.
   - Blocks: each drawn block of the chosen option with its job and intended kit components or composition, chosen under "Pattern choice" in `../frontx-design/references/components.md`. Link a matching entry in `DESIGN-PATTERNS.md` instead of restating it only after checking its fit. Record a conflict and its resolution when that entry cannot be used. Use `references/drawing-kit.md` to map the chosen solution to drawing blocks; when a block is used as a sketch for another component or composition, name the intended solution.
   - Data fields: each field and its source, one of three: "exists today: <service>" (a service the app has); "sample data in the project: <module>, no request" (where the project's own design files say the data comes from a sample-data module in the project, with no request); or "needs a new data request, to be agreed".
   - States to build: every state from the page's States section; a state the data cannot produce ("could not load" with no request) is not listed.
   - Kit gaps: each pattern the installed kit itself lacks, or `none`; a missing drawing block is not a kit gap (`references/drawing-kit.md`).
5. Check the folder again; a selected record is clean only with the person's words, a known option, a date and every hand-off field filled.
6. When the check is clean and Status reads `selected`, go on at once, in the same turn, with "Hand-off" in `references/build.md`: control returns to the flow that invoked the step, which builds the chosen page now. A clean selected record never ends the turn on its own.

The proposal page is not changed after the answer: it records what was shown.

## Marks

An offer, a decline and a skip leave no drawing, so each is recorded as a small mark in the page folder `.frontx/proposals/<page-id>/` (the page id chosen as for a proposal):

- `offered.md`, written when the offer is made, into each page folder the offer line covers, with the same text in each: `# Offered`, `- Date: <YYYY-MM-DD>`, `- Offer: "<the offer line as shown>"`, `- Request: "<the pending build request, word for word, line breaks as ` / `>"`.
- `declined.md`, written when the person refuses or asks to build at once, into each page folder the declined offer line covered, with the same text in each: `# Declined`, `- Date: <YYYY-MM-DD>`, `- Person's words: "<the reply, word for word, line breaks as ` / `>"`.
- `skipped.md`, written when the step ends under `references/offer.md`'s "No offer" bullets (the person already gave the design, or the change is small): `# Skipped`, `- Date: <YYYY-MM-DD>`, `- Request: "<the pending request, word for word, line breaks as ` / `>"`, `- Reason: "<which "No offer" case applied>"`. It suppresses a new offer for that same pending request only: a later distinct request is judged by `references/offer.md` again, and an explicit request to see the page drawn always starts a proposal ("Entering again" above).

Marks are never removed, except that `skipped.md` holds the latest skipped decision: a new skip writes it again with the new request, date and reason, while `offered.md` and `declined.md` are never rewritten. A revision folder, once made, decides over the marks. A mark written after a finished build, a decline or a skip of some later small change, applies only to its own request: it does not reopen, retire or override the chosen revision the build came from.
