# The record

What the person was shown and what they chose, kept in the project so a later session with no memory, and the project's own build, start from the right page.

## Where it lives

```
<record folder>/<page-id>/<revision>/
  proposal.html   the page the person saw
  look.json       the look the page was drawn from (the look file, references/look.md)
  CHOICE.md       the record (templates/CHOICE.md)
```

Revisions are `r1`, `r2`, and so on, compared exactly by their digits, whatever their length (`r10` comes after `r9`, and `r10000000000000000` after `r9999999999999999`); the page id is lower-case letters, digits and single hyphens, and never shaped like a revision (`r1`, `r12`), which would read as a revision folder (checked). The record folder is the project's record folder for proposals: its default is `proposals/` at the project root, unless the project already keeps proposal records elsewhere (then that folder). The record is project documentation: it may be committed, it sits outside the app's source tree and no build includes it. The worked example is `assets/proposals/team-tasks/`: `r1/` replaced after feedback, `r2/` awaiting selection, and `CHOICE.selected.md`, the r2 record once selected.

## Entering again

Before reading the record, the check in SKILL.md, "When to use", has run: a project with its own pre-build design step is left to that step.

The skill keeps no memory of earlier turns: on every entry for a page it checks that page's folder in the record folder first, with `S` and `R` set as in `references/propose.md`:

```bash
node "$S/scripts/check-proposal.mjs" "$R/<page-id>"
```

It checks the highest revision. Its output lists the findings, then `state: <name>`, the row below that applies, then the summary line as its last line (`clean: 0 findings`, or the number of findings). With no page folder yet the check prints `state: no-record` as well, when the folder is named as the page id and the record folder exists. A mistyped page id in the record folder also prints `state: no-record`, since the check cannot tell it from a new page; a missing path inside a page folder or a revision folder is an input error. A folder that holds neither a revision folder nor `declined.md`, only other entries besides hidden ones, is no page folder: the check names it in a finding and prints no state. A page (`proposal.html`) lying in a page folder itself, beside its revision folders or `declined.md`, is no revision: the check names it in a finding and still prints the row of the folder. The link rule, the same in every check: a symbolic link at any level of the target's absolute path, the target itself and the temporary file included, is refused (a page folder is then `damaged`, a link that leads nowhere too), and the documented `mv -f` is never run; the only exception is the working folder and its parent folders. The path is walked as given, before any `..` is applied, so a path that goes up (`..`) out of a link is refused at the link. A path that goes up (`..`) out of a missing level or out of a file is refused the same way, never read as a missing path: a finding that names the level, exit 1, and `state: damaged` when the path names a page folder, no state line when it names a revision folder or a file in one. A page outside the working folder reached through a system link (macOS `/tmp`, `/var`) is refused with a finding that names the link and asks for the real path: give that path (`/private/tmp/...`) or run the check from a folder that holds the page. Limit: the check and the write after it are not atomic, so a link swapped in between them is not caught. Three invariants hold the record together:

1. Every change to a record file (CHOICE.md, `declined.md`) is one atomic publication: the complete file is written to a temporary file in the same folder, named for the file with a dot before and `.tmp` after it (`.CHOICE.md.tmp`, `.declined.md.tmp`), checked, and then renamed over the file (`mv -f`); never a template copied and filled in place, never an edit of the file itself. A temporary file is never part of the record: the check ignores it, and on entry the agent removes any it finds in the page folder or a revision folder. The record of a revision is published whole when the revision is made (Status awaiting selection); a choice publishes Status selected with every Selection and Build hand-off field; a refusal publishes Status declined with the refusal; feedback publishes Status replaced with the feedback; a selected or declined revision becomes replaced by its Status alone, and only after the revision that replaces it is published. This holds wherever the process stops; a power loss can still lose a write, which the record does not cover.
2. On every entry the record folder is read and its highest revision checked before anything is returned, asked or recorded. A finding in CHOICE.md is fixed in CHOICE.md; a page that was shown is never changed, so a finding in it is reported, never repaired. A recorded choice or refusal is never rewritten to match a page: when the two disagree, the disagreement is reported.
3. A revision exists when its CHOICE.md can be read and names its folder under Revision. A revision folder is unfinished only when it has no CHOICE.md, or its CHOICE.md is `templates/CHOICE.md` unchanged, byte for byte; only the highest revision folder is removed this way, and only when the next lower revision folder that exists is written, or there is none: a lower revision is never removed, so an unfinished highest revision above a next lower revision folder that exists and is not written is damaged (row 4). A gap in the revision numbers changes nothing: the next lower revision folder that exists is the second highest by number, whatever its number. Any other CHOICE.md is kept: a readable record that is not the template byte for byte keeps its normal state, and only a wrong Revision (missing, empty, naming another revision or no revision name) or the template's placeholder Revision in a file that differs from the template makes it damaged and reported; a record that cannot be read (not a regular file, over the check's cap, a read error) is damaged and reported the same way, never removed; every other error of a readable record is a finding of CHOICE.md (row 8), never damage. An unwritten revision right before a written highest one breaks the lineage (row 7). The rows below are taken in order and the first that matches applies; together they cover every state of the record folder, and the check names the row (state: <name>).

The check of a record file before it is renamed:

```bash
node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>/.CHOICE.md.tmp"   # the folder, with this file as its CHOICE.md
node "$S/scripts/check-proposal.mjs" "$R/<page-id>/.declined.md.tmp"            # a refusal before any revision
```

The first may name findings of the shown page, which stays as it is; no finding may name CHOICE.md. The second must be clean. Either check refuses the file, and it is not published, when it is itself a symbolic link or not a regular file, when the name it would be renamed over is a symbolic link or not a regular file, or when its path passes through a symbolic link at any level outside the working folder and its parents (the link rule above), since `mv -f` would write through it into another record: that is damage, reported and asked about. Then `mv -f` the file over its name and check the page folder again.

| # | State | Matches | Request at hand | Action |
|---|---|---|---|---|
| 1 | `no-record` | no page folder, or a page folder with nothing in it but hidden files (no revision folder, no `declined.md`) | an explicit refusal | Make the page folder first, then "Record a refusal" below, before any revision. |
| | | | anything else | Start: `references/propose.md`, `r1`. |
| 2 | `declined` | no revision folder, and a `declined.md` that is a whole refusal (its heading, date and quoted words) | the person asks to see the page drawn | Start `r1`: `references/propose.md`. |
| | | | anything else | Hand back no chosen design with the recorded refusal, the same on every entry; ask nothing. |
| 3 | `uncommitted` | the highest revision folder has no CHOICE.md, or one that is `templates/CHOICE.md` unchanged, byte for byte, and the next lower revision folder that exists is written, or there is none | any | Remove that whole folder and check again: the row of what remains decides the redo. |
| 4 | `damaged` | the page folder is a symbolic link, is reached through one (the link rule above), or cannot be read; the highest revision entry is no real folder, or its CHOICE.md is not a regular file, is over the check's cap, cannot be read, or has a Revision that is missing, empty, names another revision or no revision name, or keeps the template's placeholder Revision in a file that differs from the template; the revision before the highest (for an unfinished highest one, the next lower revision folder that exists) is damaged the same way (its entry no real folder, its folder denied, its CHOICE.md not a regular file, over the cap, unreadable, or with such a Revision); the highest revision is unfinished (as row 3 reads it) and the next lower revision folder that exists is not written (that folder is named in the finding); a `declined.md` that is a symbolic link or not a regular file, beside a revision too (beside a damaged highest record, or an unfinished highest revision above a damaged or unwritten one, it is its own finding, after the record's); a `declined.md`, with no revision folder, that is not a whole refusal; a selected or declined revision whose successor is written and awaiting selection, with a finding in its own CHOICE.md, its `proposal.html` gone, or a file of its check that cannot be read (a symbolic link, not a regular file, over a cap, a read error); the check of the highest revision, its page there, cannot read a file or stops on an error | any | Damaged: report the check's findings with the folder's absolute path and ask the person what to do; change nothing. |
| 5 | `page-missing` | the highest revision is written, its `proposal.html` is gone | any | Damaged: report it with the folder's absolute path and ask the person what to do; never draw it again. |
| 6 | `replace-pending` | the highest revision is written and awaiting selection, replaces the revision before it, which is still selected or declined, and neither record has a finding in its CHOICE.md | any | Finish the change: the revision before it gets Status `replaced`, its Status alone, published as invariant 1 says; check again. |
| 7 | `lineage-broken` | the highest revision does not follow from the one before it (Replaces names another revision, or that one is missing, unwritten (no CHOICE.md, or `templates/CHOICE.md` unchanged; a damaged one is row 4), or neither replaced nor the selected or declined revision of row 6), or it is a selected or declined revision a later request replaced with no revision after it | any | Damaged: report the check's line with the folder's absolute path and ask; change nothing. |
| 8 | `record-findings` | the check finds a finding in CHOICE.md, with or without findings in the page or the look file | any | Publish CHOICE.md again, from the page (what was shown) and the record's own quotes; a value only the person can give (Person's words, Chosen) is asked again; a recorded choice or refusal that disagrees with the page is reported and asked about, never rewritten to match it; check again. |
| 9 | `revision-declined` | the highest revision's record is a whole refusal, Status declined | a request to see a design again | `references/revise.md`, the new revision published first; the declined revision is never reopened. |
| | | | anything else | Hand back no chosen design, the revision folder and the recorded refusal, and name any findings of its page; ask nothing. |
| 10 | `page-findings` | the check finds findings in `proposal.html` or the look file only | Status selected: none, or the same pending request | Return the revision folder and name the findings; ask nothing. |
| | | | Status selected: a request that changes the chosen page | As row 11. |
| | | | Status replaced: any | As row 13, and name the findings. |
| | | | a reply that carries a choice | "Record the answer" below; the page stays as it is; check again. |
| | | | an explicit refusal | "Record a refusal" below; check again. |
| | | | keep this page | Ask the one short question that settles the choice, as row 12 does. |
| | | | a request to see changes before choosing | `references/revise.md`, the feedback recorded first. |
| | | | a reply that is not a choice, or none | Report the findings with the page's absolute path and ask: keep this page and choose, or draw the next revision (`references/revise.md`). Never edit the page. |
| 11 | `selected` | clean, Status selected | none, or the same pending request | Return the revision folder whose CHOICE.md holds the choice; draw nothing, ask nothing. |
| | | | a request that changes the chosen page | Say that it changes a chosen page and ask; on yes, `references/revise.md`, the new revision published first. |
| 12 | `awaiting` | clean, Status awaiting selection | a reply that carries a choice | "Record the answer" below; check again. |
| | | | an explicit refusal | "Record a refusal" below; check again. |
| | | | a request to see changes before choosing | `references/revise.md`, the feedback recorded first. |
| | | | a reply that is not a choice, or none | Answer it, give the page's absolute path, ask one short question that settles the choice, and wait. |
| 13 | `replaced` | clean, Status replaced after feedback | any | `references/revise.md` from step 2, the feedback taken from this revision's Person's words. |

Never ask the person to choose again only because the record is old.

### Every task ends with

The check of the page folder prints its findings, then `state: <name>`, then the summary line as its last line. A task ends with what its row hands back:

- a chosen design (`selected`): the revision folder path (`$R/<page-id>/<revision>`) and the last line, `clean: 0 findings`;
- a chosen design whose page has findings (`page-findings`, Status selected): the revision folder path, the findings and the last line;
- a question waiting for the person (`awaiting`, or `page-findings` before a choice): the page's absolute path and the question asked;
- a refusal (`declined`, `revision-declined`): no chosen design, the page or revision folder path, the person's words and the last line;
- damage (`damaged`, `page-missing`, `lineage-broken`): no chosen design, the folder's absolute path, the findings and the last line.

## Record a refusal

An explicit refusal ("none of these, just build it", "forget it") is recorded; a question, a silence or an unclear reply is no refusal.

- Before any revision (row 1): make the page folder first, when it is not there yet (`mkdir -p "$R/<page-id>"`), then publish `declined.md` in it as invariant 1 says: `# Declined`, `- Date: <YYYY-MM-DD>`, `- Person's words: "<word for word>"`. A `declined.md` without one of them is no refusal: the check names the folder damaged.
- After a page was shown (rows 10 and 12): publish the revision's own CHOICE.md with Status `declined`, Person's words the refusal word for word, Selected on the date of the answer, and every other field under "Selection" and "Build hand-off" `none yet`: no design was chosen and nothing was handed off.

Both hand back the same result: no chosen design, the folder, and the person's words. "None of these, just build it" goes back to the project's build flow with the person's leave to build without a shown option; "forget it" goes back as a cancellation, and the build request stops. Status `declined` alone never authorizes building: the quoted words decide, and when they are unclear, ask only whether the work goes on, never for a design again. A later request to see a design starts the next revision (`references/revise.md`); the declined revision is never reopened or overwritten. Once a revision is written, it decides over `declined.md`, which stays as history. Only a request that changes a chosen page is a new proposal round.

## Revisions

A revision is what the person was shown, and it does not change after it is shown, except the fields under "Selection" and "Build hand-off" in CHOICE.md (and Status), filled once when the person answers. A new revision when the request changes, when the person asks to see changed drawings before choosing, or when an assumption the drawings rest on turns out wrong: `references/revise.md` is the procedure. The old revision's Status becomes `replaced` with the feedback quoted, or, when it was already selected or declined, with its choice and build hand-off, or its refusal, kept as they were and only after the new revision is written (`references/revise.md`); the new one names it under Replaces; both folders stay. Request in the new revision quotes the request that revision answers: the original one after feedback on a page not yet chosen (the feedback is in the replaced revision's Person's words), the new request when a selected or declined page is replaced. Small changes the person asks for together with a choice ("A, but due date first") need no new revision: they go into "Requested changes".

## Fill CHOICE.md before showing

Publish CHOICE.md into the revision folder as "Entering again", invariant 1, says: `templates/CHOICE.md` with every field filled from steps 1 and 2 of `references/propose.md`, written whole to `.CHOICE.md.tmp`, never a copy of the template filled field by field (the folder becomes a revision when the file is renamed): Status `awaiting selection`, Replaces (`none` in r1, else the previous revision), the request quoted, purpose, users, main task, assumptions, non-goals; Design `one` or `options`, one `- Option <letter>:` line per option with its name, best for and trade-off (none with one design); Recommended, the recommended option's letter first (`a, for ...`), `none` with one design; Open questions, one line under the field per open question of the page in its order, its id, the question as the page asks it and, in brackets, the part it touches word for word as the page's note on it gives it, without the note's label (`Touches:` in English, the page's own word in another language), and no bracket when the page gives the question no such note (`  - q-2: Should Done tasks show under All, or only on request? (the status filter)`), `none` without open questions; Ready answers, one line under the field per open question, its id and its ready answers word for word and in order as the answer block shows them, separated by commas, the suggested one marked `(suggested)` (`  - q-2: only on request (suggested), under All, with the rest`), `none` without open questions; Decisions, each choice the page draws with its source (the request, the look file, the person's feedback, our proposal) and its state, as the page's chips show it (`one list with search instead of tabs (the request): accepted; Download all removed (our proposal): open q-1`); Reuses, the full list the page's "Built from what the app already has" line sums up: each reused solution in plain words with its entry in `DESIGN-PATTERNS.md`, or its kit components or composition and the screen that uses it when no entry exists, then "New:" and each proposed solution with its kit components or composition or "a kit gap"; record choices with plausible alternatives and any conflicts, with the alternative each was weighed against, and keep unimplemented choices here rather than adding them to `DESIGN-PATTERNS.md`; Optional parts, for each of flow, storyboard, guarantees and position cue "added" or "not added" and why, separated by semicolons (`flow: added, the invitation branches on an existing member and a used link; storyboard: not added, no screen changes through an interaction the states leave out; ...`), matching the page; UI library version (the version of the UI library the host app uses, or `none`); Versions, the skill's own version and any templates the project applies: each applied template with the version of the files this proposal actually used; Survey, a one-line summary of `look.json`. A field with nothing to say gets `none`. Every field under "Selection" and "Build hand-off" stays `none yet`.

Versions, each applied template with the version of the files this proposal actually used, then `design-choice-page skill` followed by the `version` under `metadata:` in the front matter of this skill's `SKILL.md` as it is when the page is made (never a number copied from an example): `template-design-guardrails 0.1.0-alpha.9 (applied), design-choice-page skill 0.1.0`. With no version to name for an applied template, write `applied version unknown`.

Before it, check the folder: its only finding is `CHOICE.md: [record] missing`, so the page and the look file are clean before the revision exists. This holds for `r1` and for a new revision alike: `references/revise.md` copies every file of `r<n>` into `r<n+1>` but CHOICE.md. Then check `.CHOICE.md.tmp` as "Entering again" shows (clean), rename it to CHOICE.md, and check the folder again, with `S` set as in `references/propose.md`; the last line must read `clean: 0 findings`.

```bash
node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>"
```

The check also compares CHOICE.md with the page: the option letters, each option line starting with the option's name as its heading gives it, the recommended letter, the ids and the text of the open questions with each one's note on the part it touches, the ids of Ready answers and the whole answer list of each, its suggested answer marked, against the answer block, and every `q-N` that Decisions cite against the questions of this page or, when it lies beside it, of the revision it replaces; an `open q-N` names a question of this page.

## Record the answer

Only the person's own reply selects. A recommendation, an answer the page picked in advance, a silence, or an agent's reading of the person's mood selects nothing.

1. A clear choice ("B", "ok", "the table, but due date first") is recorded in one publication of the whole CHOICE.md ("Entering again", invariant 1), never field by field: Status `selected` with every field under "Selection" and "Build hand-off" at once.
   - Person's words: the reply word for word, in double quotes. A text copied from the page's answer block is the person's reply like any other: quote it word for word on one line, its line breaks written as ` / `. The answers the page had picked in advance select nothing on their own: only a text the person sends, or their own words, does.
   - Chosen: the option letter (either case), or `design` with one design. A reply that leaves the choice to the agent ("whichever you think") selects the recommended option, or `design` with one design; quote it as it is.
   - Answers: the answer to each open question, saying when it was the suggested one the person sent, or `not answered` for one left open.
   - Requested changes: each change asked for, or `none`.
   - Selected on: the date of the answer.
   - The build hand-off, for the project's own build, from the chosen drawing and the answers:
     - Route: the address and the package, new or existing.
     - Navigation place: label and order among the existing screens.
     - Regions: the page's regions at each width (1440, 768, 390): what sits where, and what changes on a phone.
     - Blocks: each drawn block of the chosen option with its job and intended kit components or composition, chosen against the project's recorded patterns. Link a matching entry in `DESIGN-PATTERNS.md` instead of restating it only after checking its fit. Record a conflict and its resolution when that entry cannot be used. Use `references/drawing-kit.md` to map the chosen solution to drawing blocks; when a block is used as a sketch for another component or composition, name the intended solution.
     - Data fields: each field and its source, one of three: "exists today: <service>" (a service the app has); "sample data in the project: <module>, no request" (where the project's own design files say the data comes from a sample-data module in the project, with no request); or "needs a new data request, to be agreed".
     - States to build: every state from the page's States section; a state the data cannot produce ("could not load" with no request) is not listed.
     - Kit gaps: each pattern the installed kit itself lacks, or `none`; a missing drawing block is not a kit gap (`references/drawing-kit.md`).

   `none` is an answer only where nothing is a real outcome: Kit gaps, Data fields of a page that shows no data, Navigation place of a screen with no menu entry. Route, Regions, Blocks and States to build are never `none` once selected (checked).
2. A reply that is not a choice (a question, "both", a request for something else): answer it and ask one short question that settles the choice; CHOICE.md does not change. A request to see something else is a new revision; an explicit refusal is recorded as "Record a refusal" says.
3. Check `.CHOICE.md.tmp` before the rename and the folder after it ("Entering again"); a selected record is clean only with the person's words, a known option, a date and every hand-off field filled.
4. When the check is clean and Status reads `selected`, the record is ready: tell the person so, and that building the chosen page starts from this record, in the project's own build flow. The skill itself builds nothing.

The proposal page is not changed after the answer: it records what was shown.
