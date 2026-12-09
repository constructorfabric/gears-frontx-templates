# The record

What the person was shown and what they chose, kept in the project so a later session with no memory builds the right page.

## Where it lives

```
.frontx/proposals/<page-id>/<revision>/
  proposal.html   the page the person saw
  survey.json     the survey it was drawn from
  CHOICE.md       the record (templates/CHOICE.md)
```

Revisions are `r1`, `r2`, and so on, compared by number (`r10` comes after `r9`), read exactly from the digits whatever their length (`r10000000000000000` is the highest beside `r9999999999999999`, never one number with it); the page id is lower-case letters, digits and single hyphens, and never shaped like a revision (`r1`, `r12`), which would read as a revision folder (checked). The page folder `.frontx/proposals/<page-id>/` also holds the marks of an offer, a decline and a skip ("Marks" below). The record is project documentation: it may be committed, it sits outside `src-app/` and no build includes it. The worked example is `assets/proposals/team-tasks/`: `r1/` replaced after feedback, `r2/` awaiting selection, and `CHOICE.selected.md`, the r2 record once selected.

## Entering again

The step keeps no memory of earlier turns: on every entry, `references/offer.md`, `references/build.md`, "Find the record", and `references/propose.md`, step 0, check the page's folder first and act by the table below; it is the one list of the entry states, and the other files link here instead of restating it. With `S` set as in `references/propose.md`:

```bash
node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>"
```

It checks the marks, or the highest revision. Its output lists the findings, then `state: <name>`, the row below that applies, then the summary line as its last line (`clean: 0 findings`, or the number of findings). With no page folder yet the check prints `state: no-record` as well, when the path is `.frontx/proposals/<page-id>`, also in a project with no `.frontx/proposals/` folder yet. A mistyped page id there that is still a valid page id also prints `state: no-record`, since the check cannot tell it from a new page; a missing name there that is no valid page id (a capital, an underscore, a name shaped like a revision, `r1`) is an input error, exit 2 with no state line, and so is any other missing path (one outside `.frontx/proposals/`, or inside a page folder or a revision folder). A symbolic link from `.frontx` down to the target is refused (a page folder is then `damaged`, a link that leads nowhere too); a link above the project is not. A folder that holds neither a revision folder nor a mark, only other entries besides hidden ones, is no page folder: the check names it in a finding and prints no state. A page (`proposal.html`) lying in a page folder itself, beside its revision folders or marks, is no revision: the check names it in a finding and still prints the row of the folder. Three invariants hold the record together:

1. Every change to a record file (CHOICE.md, and the marks `offered.md`, `declined.md`, `skipped.md`) is one atomic publication: the complete file is written to a temporary file in the same folder, named for the file with a dot before and `.tmp` after it (`.CHOICE.md.tmp`, `.offered.md.tmp`, `.declined.md.tmp`, `.skipped.md.tmp`), checked, and then renamed over the file (`mv -f`); never a template copied and filled in place, never an edit of the file itself. A temporary file is never part of the record: the check ignores it, and on entry the agent removes any it finds in the page folder or a revision folder. The record of a revision is published whole when the revision is made (Status awaiting selection); a choice publishes Status selected with every Selection and Build hand-off field; a refusal publishes Status declined with the refusal; feedback publishes Status replaced with the feedback; a selected or declined revision becomes replaced by its Status alone, and only after the revision that replaces it is published. A mark is published whole when the offer is made, the person declines it, or the step skips. This holds wherever the process stops; a power loss can still lose a write, which the record does not cover.
2. On every entry the page folder is read and its marks or its highest revision checked before anything is returned, asked, recorded or built. A finding in CHOICE.md is fixed in CHOICE.md; a page that was shown is never changed, so a finding in it is reported, never repaired. A recorded choice or refusal is never rewritten to match a page: when the two disagree, the disagreement is reported.
3. A revision exists when its CHOICE.md can be read and names its folder under Revision. A revision folder is unfinished only when it has no CHOICE.md, or its CHOICE.md is byte for byte `templates/CHOICE.md`, a bare copy with nothing filled. The highest revision folder, when unfinished, is removed (row 5), and only while the next lower revision folder that exists is written or absent ("lower" means the next existing revision folder, across any gap in the numbers): only the highest is removed this way, and an unfinished highest revision above the next lower revision folder that exists, not written either, is damaged (row 6), since the page of that folder may have been shown; a written highest revision above an unwritten one breaks the lineage (row 9). A readable CHOICE.md that is not a byte copy of the template is a written record and keeps its normal state (its own findings are row 10, and it is never removed); only a wrong or placeholder Revision makes it damaged and kept: a Revision that is missing, empty, keeps the template's placeholder, names another revision or is no revision name. Any other record error, a CHOICE.md that cannot be read or looked up (not a regular file, over the check's cap, a read error, a folder without search permission) or a revision entry that is no real folder, is a record error named by row 10, also kept and never removed. The current `references/revise.md` never copies CHOICE.md, but an earlier version of this step copied the whole revision and then deleted its CHOICE.md: a round stopped between the two left an `r<n+1>/CHOICE.md` byte for byte equal to `r<n>/CHOICE.md`, naming `r<n>`. It is damaged like any record naming another revision, a question for the person (row 6), never removed on its own. The marks decide only while the page folder has no revision folder (rows 1 to 4); once a revision folder exists, a revision decides over the marks, which stay as history, but a mark that is a symbolic link or not a regular file is still damage (row 6): publishing that mark again would write where the link leads. A mark written after that, the decline or the skip of some later request on a chosen page, applies only to its own request: it is read by the request column of the revision's row (row 13), never as a state of its own, and it does not reopen, retire or override the chosen revision. The rows below are taken in order and the first that matches applies; together they cover every state of the page folder, and the check names the row (state: <name>).

The check of a record file before it is renamed:

```bash
node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/<revision>/.CHOICE.md.tmp"   # the folder, with this file as its CHOICE.md
node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/.declined.md.tmp"            # a mark: .offered.md.tmp, .declined.md.tmp or .skipped.md.tmp
```

The first may name findings of the shown page, which stays as it is; no finding may name CHOICE.md. The second must be clean. Then `mv -f` the file over its name and check the page folder again.

Rows 2, 3 and 4 (`declined` with its "no new offer", `skipped`, `offered`) and the build hand-off of rows 12, 13 and 14 are this bundle's own: the offer, its marks and the build flow that invoked the step.

| # | State | Matches | Request at hand | Action |
|---|---|---|---|---|
| 1 | `no-record` | no page folder, or a page folder with nothing in it but hidden files (no revision folder, no mark) | the person asked to see the page, or options for it, before it is built | Take the step at once ("Asked for", `references/offer.md`): `references/propose.md`, `r1`. |
| | | | a page an applied template writes while it is applied | No step and no offer ("Shipped content", `references/offer.md`): hand the build back. |
| | | | the person already gave the design, or the change is small | Publish `skipped.md` ("Marks" below) and hand the build back with no choice ("No offer", `references/offer.md`). |
| | | | anything else | Offer the step once ("Offered once", `references/offer.md`): publish `offered.md` into each page folder the offer line covers and end the turn; build nothing. |
| 2 | `declined` | no revision folder; a `declined.md` that is a whole refusal (its heading, date and quoted words), and every other mark there whole | the person asks to see the page drawn | Start `r1`: `references/propose.md`. |
| | | | anything else | Hand the build back with no choice and no new offer, the same on every entry; ask nothing. |
| 3 | `skipped` | no revision folder, no `declined.md`; a whole `skipped.md`, with or without a whole `offered.md` beside it | the pending request `skipped.md` records | Hand the build back with no choice and no new offer; ask nothing. |
| | | | the person asks to see the page drawn | Start `r1`: `references/propose.md`. |
| | | | anything else | A distinct request, judged by `references/offer.md` again: as row 4 when an `offered.md` lies beside it, else as row 1. |
| 4 | `offered` | no revision folder, no `declined.md`, no `skipped.md`; a whole `offered.md` | a reply that accepts, or asks to see the page drawn | Take the step: `references/propose.md`, `r1`; the offer mark's Request is the request to draw. |
| | | | a refusal, or a wish to build at once (a reply that continues the pending build request declines the offer by omission) | Publish `declined.md` into each page folder the offer line covered, then hand the build back with no choice. |
| | | | silence, or an unrelated request | The offer stays outstanding and the build stays paused: build nothing, offer nothing again. |
| 5 | `uncommitted` | the highest revision folder has no CHOICE.md, or one byte for byte equal to `templates/CHOICE.md`, and the next lower revision folder that exists is written or absent | any | Remove that whole folder and check again: the row of what remains decides the redo, the marks' row when no revision is left. Only that one folder goes; the check after it never names the revision below for removal. |
| 6 | `damaged` | the page folder is a symbolic link, is reached through one, or cannot be read; the highest revision's CHOICE.md has a Revision that is missing, empty, the template's placeholder in a file that is no bare copy of `templates/CHOICE.md`, names another revision or is no revision name; the highest revision is unfinished (row 5) while the next lower revision folder that exists is not written; the revision before the highest is damaged in this way; with no revision folder, a mark that is not whole; with a revision folder, a mark that is a symbolic link or not a regular file; a selected or declined revision whose successor is written, awaiting selection and names it under Replaces, with a finding in its own CHOICE.md, its `proposal.html` gone, or its page or `survey.json` unreadable (a symbolic link, not a regular file, over a cap, a read error); the check of the highest revision, its page there, cannot read a file or stops on an error | any | Damaged: report the check's findings with the folder's absolute path and ask the person what to do; change nothing, build nothing. An `r<n+1>/CHOICE.md` byte for byte equal to `r<n>/CHOICE.md` (`cmp` prints nothing) is the copy an earlier version of this step left between its copy and its delete: tell the person it is that copy, and that removing it loses nothing because the same text lives in `r<n>`. |
| 7 | `page-missing` | the highest revision is written, its `proposal.html` is gone | any | Damaged: report it with the folder's absolute path and ask the person what to do; never draw it again, build nothing. |
| 8 | `replace-pending` | the highest revision is written and awaiting selection, replaces the revision before it, which is still selected or declined, and neither record has a finding in its CHOICE.md | any | Finish the change: the revision before it gets Status `replaced`, its Status alone, published as invariant 1 says; check again. |
| 9 | `lineage-broken` | the highest revision does not follow from the one before it (Replaces names another revision, or that one is missing, unwritten, or neither replaced nor the selected or declined revision of row 8), or it is a selected or declined revision a later request replaced with no revision after it | any | Damaged: report the check's line with the folder's absolute path and ask; change nothing, build nothing. |
| 10 | `record-findings` | the check finds a finding in CHOICE.md, with or without findings in the page or `survey.json`; the highest revision's CHOICE.md cannot be read or looked up (not a regular file, over the check's cap, a read error, a folder without search permission), or the highest revision entry is no real folder; the revision before the highest holds such a record error, the same kept and reported | any | Never build on it. Publish CHOICE.md again, from the page (what was shown) and the record's own quotes; a value only the person can give (Person's words, Chosen) is asked again; a recorded choice or refusal that disagrees with the page is reported and asked about, never rewritten to match it; check again. |
| 11 | `revision-declined` | the highest revision's record is a whole refusal, Status declined | a request to see a design again | `references/revise.md`, the new revision published first; the declined revision is never reopened. |
| | | | anything else | Hand back no chosen design, with the revision folder and the recorded refusal, and name any findings of its page; ask nothing. |
| 12 | `page-findings` | the check finds findings in `proposal.html` or `survey.json` only | Status selected: none, or the same pending build | Hand that revision folder back to the build (`references/build.md`, "Hand-off") and name the findings; ask nothing. |
| | | | Status selected: anything else | As row 13. |
| | | | Status replaced: any | As row 15, and name the findings. |
| | | | a reply that carries a choice | "Record the answer" below; the page stays as it is; check again. |
| | | | an explicit refusal | "Record a refusal" below; check again. |
| | | | keep this page | Ask the one short question that settles the choice, as row 14 does. |
| | | | a request to see changes before choosing | `references/revise.md`, the feedback recorded first. |
| | | | a reply that is not a choice, or none | Report the findings with the page's absolute path and ask: keep this page and choose, or draw the next revision (`references/revise.md`). Never edit the page; build nothing. |
| 13 | `selected` | clean, Status selected | the same pending build, on any later entry, also right after the hand-off | The step is done: hand that revision folder back at once (`references/build.md`, "Hand-off"), asking nothing. |
| | | | the build was started on the choice and stopped before it finished | The same pending build continues: return the choice at once and let the build resume where it stopped; no new proposal, no redraw. |
| | | | a small change to the page already built (a fix, one more field, a text change) | `references/offer.md`'s "No offer" rules apply and the choice is not reopened: publish `skipped.md` for that request and hand the change to the build from the request as given. |
| | | | a substantial new design request | Judged by `references/offer.md` again, like any new request; when a proposal follows, it makes a new revision (`references/revise.md`, the new revision published first), and the chosen revision keeps its record. |
| 14 | `awaiting` | clean, Status awaiting selection | a reply that carries a choice (it often comes with the request to build, as a text copied from the page's answer block or in the person's own words) | "Record the answer" below; check again; hand the build back only when the check is clean and Status reads `selected`. |
| | | | an explicit refusal | "Record a refusal" below; check again. |
| | | | a request to see changes before choosing | `references/revise.md`, the feedback recorded first. |
| | | | a reply that is not a choice, a request to build with no answer, or none | Nothing is chosen: answer the reply, give the absolute path of that revision's `proposal.html`, open it if the session can, ask one short question that settles the choice, and wait. A recommendation is not a choice. |
| 15 | `replaced` | clean, Status replaced after feedback | any | Do not build: `references/revise.md` from step 2, the feedback taken from this revision's Person's words, or ask the person. |

A `selected` record is the chosen design for the pending build its Request quotes; it does not retire. "Handed to build" is not "built": the record carries no date that claims the build finished, and the flow that builds the page records completion in its own terms. Entering again never asks the person to choose again only because the record is old.

### Every task ends with

The check of the page folder prints its findings, then `state: <name>`, then the summary line as its last line. A task ends with what its row hands back:

- a chosen design (`selected`): the revision folder path (`.frontx/proposals/<page-id>/<revision>`) and the last line, `clean: 0 findings`, handed to the build;
- a chosen design whose page has findings (`page-findings`, Status selected): the revision folder path, the findings and the last line;
- a question waiting for the person (`awaiting`, or `page-findings` before a choice; `record-findings` when it stops to ask again for a value only the person gives, Person's words or Chosen; `replaced` with no feedback to take from its Person's words, which builds nothing and asks for the feedback), or an offer made (`offered`): the page's absolute path and the question asked, or the offer line;
- no chosen design (`declined`, `skipped`, `revision-declined`, a skip of row 1 or 13): the page or revision folder path, the person's words or the skip's request and reason, and the last line;
- damage (`damaged`, `page-missing`, `lineage-broken`): no chosen design, the folder's absolute path, the findings and the last line.

## Record a refusal

An explicit refusal ("none of these, just build it", "forget it") is recorded; a question, a silence or an unclear reply is no refusal.

- Before any revision, the refusal of an offer (row 4): publish `declined.md` ("Marks" below).
- After a page was shown (rows 12 and 14): publish the revision's own CHOICE.md with Status `declined`, Person's words the refusal word for word, Selected on the date of the answer, and every other field under "Selection" and "Build hand-off" `none yet`: no design was chosen and nothing was handed off. A `declined.md` is never the record of a refusal after a revision exists: the revision decides over it.

Both hand back the same result to the flow that invoked the step: no chosen design, the folder, and the person's words. "None of these, just build it" goes back to that flow with the person's leave to build without a shown option; "forget it" goes back as a cancellation, and the build request stops. Status `declined` alone never authorizes building: the quoted words decide, and when they are unclear, ask only whether the work goes on, never for a design again. A later request to see a design starts the next revision (`references/revise.md`); the declined revision is never reopened or overwritten.

## Revisions

A revision is what the person was shown, and it does not change after it is shown, except the fields under "Selection" and "Build hand-off" in CHOICE.md (and Status), filled once when the person answers. A new revision when the request changes, when the person asks to see changed drawings before choosing, or when an assumption the drawings rest on turns out wrong: `references/revise.md` is the procedure. The old revision's Status becomes `replaced` with the feedback quoted, or, when it was already selected or declined, with its choice and build hand-off, or its refusal, kept as they were and only after the new revision is written (`references/revise.md`); the new one names it under Replaces; both folders stay. Request in the new revision quotes the request that revision answers: the original one after feedback on a page not yet chosen (the feedback is in the replaced revision's Person's words), the new request when a selected or declined page is replaced. Small changes the person asks for together with a choice ("A, but due date first") need no new revision: they go into "Requested changes".

## Fill CHOICE.md before showing

Publish CHOICE.md into the revision folder as "Entering again", invariant 1, says: `templates/CHOICE.md` with every field filled from steps 1 and 2 of `references/propose.md`, written whole to `.CHOICE.md.tmp`, never a copy of the template filled field by field (the folder becomes a revision when the file is renamed): Status `awaiting selection`, Replaces (`none` in r1, else the previous revision), the request quoted, purpose, users, main task, assumptions, non-goals; Design `one` or `options`, one `- Option <letter>:` line per option with its name, best for and trade-off (none with one design); Recommended; Open questions; Ready answers, for each open question its ready answers as the answer block shows them, the suggested one marked `(suggested)` (`1. only on request (suggested), under All, with the rest; 2. ...`), `none` without open questions; Decisions, each choice the page draws with its source (the request, the survey, the person's feedback, our proposal) and its state, as the page's chips show it (`one list with search instead of tabs (the request): accepted; Download all removed (our proposal): open q-1`); Reuses, the full list the page's "Built from what the app already has" line sums up: each reused solution in plain words with its entry in `DESIGN-PATTERNS.md`, or its kit components or composition and the screen that uses it when no entry exists, then "New:" and each proposed solution with its kit components or composition or "a kit gap"; record choices with plausible alternatives and any conflicts as "Pattern choice" in `../frontx-design/references/components.md` describes, and keep unimplemented choices here rather than adding them to `DESIGN-PATTERNS.md`; Optional parts, for each of flow, storyboard, guarantees and position cue "added" or "not added" and why, separated by semicolons (`flow: added, the invitation branches on an existing member and a used link; storyboard: not added, no screen changes through an interaction the states leave out; ...`), matching the page; Kit version (from `node_modules/@gears-frontx/ui-kit/package.json`); Template versions, each applied template with the version of the files this proposal actually used; Survey, a one-line summary of `survey.json`. A field with nothing to say gets `none`. Every field under "Selection" and "Build hand-off" stays `none yet`.

Template versions: each template's `scaffoldedFromVersion` in `.frontx/provenance.json`. The AI bundle under `.frontx/ai/` carries no version of its own and may have been updated after the template was applied, so for this guardrails template add `frontx-design-proposal skill` followed by the `version:` in the front matter of this skill's `SKILL.md` as it is when the page is made (never a number copied from an example): `template-design-guardrails 0.1.0-alpha.9 (applied), frontx-design-proposal skill <version>`. With no `provenance.json`, write the skill version and `applied version unknown`.

Before it, check the folder: its only finding is `CHOICE.md: [record] missing`, so the page and `survey.json` are clean before the revision exists. This holds for `r1` and for a new revision alike: `references/revise.md` copies every file of `r<n>` into `r<n+1>` but CHOICE.md. Then check `.CHOICE.md.tmp` as "Entering again" shows (no finding names CHOICE.md), rename it to CHOICE.md, and check the folder again, with `S` set as in `references/propose.md`; the last line must read `clean: 0 findings`.

```bash
node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/<revision>"
```

The check also compares the options of CHOICE.md with the page's options.

## Record the answer

Only the person's own reply selects. A recommendation, an answer the page picked in advance, a silence, or an agent's reading of the person's mood selects nothing.

1. A clear choice ("B", "ok", "the table, but due date first") is recorded in one publication of the whole CHOICE.md ("Entering again", invariant 1), never field by field: Status `selected` with every field under "Selection" and "Build hand-off" at once.
   - Person's words: the reply word for word, in double quotes. A text copied from the page's answer block is the person's reply like any other: quote it word for word on one line, its line breaks written as ` / `. The answers the page had picked in advance select nothing on their own: only a text the person sends, or their own words, does.
   - Chosen: the option letter (either case), or `design` with one design. A reply that leaves the choice to the agent ("whichever you think") selects the recommended option, or `design` with one design; quote it as it is.
   - Answers: the answer to each open question, saying when it was the suggested one the person sent, or `not answered` for one left open.
   - Requested changes: each change asked for, or `none`.
   - Selected on: the date of the answer.
   - The build hand-off, from the chosen drawing and the answers:
     - Route: the address and the package, new or existing.
     - Menu place: label and order among the existing screens.
     - Regions: the page's regions at each width (1440, 768, 390): what sits where, and what changes on a phone.
     - Blocks: each drawn block of the chosen option with its job and intended kit components or composition, chosen under "Pattern choice" in `../frontx-design/references/components.md`. Link a matching entry in `DESIGN-PATTERNS.md` instead of restating it only after checking its fit. Record a conflict and its resolution when that entry cannot be used. Use `references/drawing-kit.md` to map the chosen solution to drawing blocks; when a block is used as a sketch for another component or composition, name the intended solution.
     - Data fields: each field and its source, one of three: "exists today: <service>" (a service the app has); "sample data in the project: <module>, no request" (where the project's own design files say the data comes from a sample-data module in the project, with no request); or "needs a new data request, to be agreed".
     - States to build: every state from the page's States section; a state the data cannot produce ("could not load" with no request) is not listed.
     - Kit gaps: each pattern the installed kit itself lacks, or `none`; a missing drawing block is not a kit gap (`references/drawing-kit.md`).

   `none` is an answer only where nothing is a real outcome: Kit gaps, Data fields of a page that shows no data, Menu place of a screen with no menu entry. Route, Regions, Blocks and States to build are never `none` once selected (checked).
2. A reply that is not a choice (a question, "both", a request for something else): answer it and ask one short question that settles the choice; CHOICE.md does not change. A request to see something else is a new revision; an explicit refusal is recorded as "Record a refusal" says.
3. Check `.CHOICE.md.tmp` before the rename and the folder after it ("Entering again"); a selected record is clean only with the person's words, a known option, a date and every hand-off field filled.
4. When the check is clean and Status reads `selected`, go on at once, in the same turn, with "Hand-off" in `references/build.md`: control returns to the flow that invoked the step, which builds the chosen page now. A clean selected record never ends the turn on its own.

The proposal page is not changed after the answer: it records what was shown.

## Marks

An offer, a decline and a skip leave no drawing, so each is recorded as a small mark in the page folder `.frontx/proposals/<page-id>/` (the page id chosen as for a proposal), published whole as "Entering again", invariant 1, says: written to `.<name>.tmp` in the page folder, checked (it must be clean), then renamed over its name. A mark with a line missing, a date that is no date or an unquoted value is no mark: the check names the page folder damaged.

- `offered.md`, written when the offer is made, into each page folder the offer line covers, with the same text in each: `# Offered`, `- Date: <YYYY-MM-DD>`, `- Offer: "<the offer line as shown>"`, `- Request: "<the pending build request, word for word, line breaks as ` / `>"`.
- `declined.md`, written when the person refuses or asks to build at once, into each page folder the declined offer line covered, with the same text in each: `# Declined`, `- Date: <YYYY-MM-DD>`, `- Person's words: "<the reply, word for word, line breaks as ` / `>"`.
- `skipped.md`, written when the step ends under `references/offer.md`'s "No offer" bullets (the person already gave the design, or the change is small): `# Skipped`, `- Date: <YYYY-MM-DD>`, `- Request: "<the pending request, word for word, line breaks as ` / `>"`, `- Reason: "<which "No offer" case applied>"`. It suppresses a new offer for that same pending request only: a later distinct request is judged by `references/offer.md` again, and an explicit request to see the page drawn always starts a proposal ("Entering again" above).

Marks are never removed, except that `skipped.md` holds the latest skipped decision: a new skip publishes it again with the new request, date and reason, while `offered.md` and `declined.md` are never rewritten. A revision folder, once made, decides over the marks ("Entering again", invariant 3). A mark written after a finished build, a decline or a skip of some later small change, applies only to its own request: it does not reopen, retire or override the chosen revision the build came from.
