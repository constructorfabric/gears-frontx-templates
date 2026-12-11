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

It checks the highest revision. Its output lists the findings, then, when the revision below the highest one is a record whose Status is missing, unknown or mixed that the highest one replaces, a line naming it as damaged history (no finding), then `state: <name>`, the row below that applies, then the summary line as its last line (`clean: 0 findings`, or the number of findings). With no page folder yet the check prints `state: no-record` as well, when the folder is named as the page id and the record folder exists, or is the default `proposals/` at the project root, not made yet (a first run). A mistyped page id in the record folder also prints `state: no-record`, since the check cannot tell it from a new page; a missing path inside a page folder or a revision folder is an input error. A folder that holds neither a revision folder nor `declined.md`, only other entries besides hidden ones, is no page folder: the check names it in a finding and prints no state. A page (`proposal.html`) lying in a page folder itself, beside its revision folders or `declined.md`, is no revision: the check names it in a finding and still prints the row of the folder. An entry of a page folder shaped like a revision but with no revision name (`r0`, or a leading zero such as `r03`) is never read as a revision: beside a revision folder or `declined.md` the check names it in a finding beside the row of the folder, and a folder holding no more than such entries is no page folder, as above. Such a finding (a misnamed revision) concerns that entry only: the row the `state:` line names still applies, and the entry is reported to the person to remove or rename by hand. The link rule, the same in every check: a symbolic link at any level of the target's absolute path, the target itself and the temporary file included, is refused (a page folder is then `damaged`, a link that leads nowhere too); the only exception is the working folder and its parent folders. After a refusal the agent never runs the documented `mv -f`: that is the agent's duty, since the check does not stop a later command itself. The path is walked as given, before any `..` is applied, so a path that goes up (`..`) out of a link is refused at the link. A path that goes up (`..`) out of a missing level or out of a file is refused the same way, never read as a missing path: a finding that names the level, exit 1, and `state: damaged` when the path names a page folder, no state line when it names a revision folder or a file in one. A page outside the working folder reached through a system link (macOS `/tmp`, `/var`) is refused with a finding that names the link and asks for the real path: give that path (`/private/tmp/...`) or run the check from a folder that holds the page. The limits of a publication are listed under "Publishing" below. Three invariants hold the record together:

1. Every change to a record file (CHOICE.md, `declined.md`) is one atomic publication: the complete file is written to a temporary file in the same folder, named for the file with a dot before and `.tmp` after it (`.CHOICE.md.tmp`, `.declined.md.tmp`), checked, and then renamed over the file (`mv -f`); never a template copied and filled in place, never an edit of the file itself. A temporary file is never part of the record: the check ignores it, and on entry the agent removes any it finds in the page folder or a revision folder. The record of a revision is published whole when the revision is made (Status awaiting selection); a choice publishes Status selected with every Selection and Build hand-off field; a refusal publishes Status declined with the refusal; feedback publishes Status replaced with the feedback; a selected or declined revision becomes replaced by its Status alone, and only after the revision that replaces it is published. This holds wherever the process stops; a power loss can still lose a write, which the record does not cover.
2. On every entry the record folder is read and its highest revision checked before anything is returned, asked or recorded. A finding in CHOICE.md is fixed in CHOICE.md; a page that was shown is never changed, so a finding in it is reported, never repaired. A recorded choice or refusal is never rewritten to match a page: when the two disagree, the disagreement is reported.
3. A revision exists when its CHOICE.md can be read and names its folder under Revision. A revision folder is unfinished only when it has no CHOICE.md, or its CHOICE.md is `templates/CHOICE.md` unchanged, byte for byte; only the highest revision folder is removed this way, and only when the next lower revision folder that exists is written, or there is none: a lower revision is never removed, so an unfinished highest revision above a next lower revision folder that exists and is not written is damaged (row 4). A gap in the revision numbers changes nothing: the next lower revision folder that exists is the second highest by number, whatever its number. Any other CHOICE.md is kept: a readable record that is not the template byte for byte keeps its normal state, and only a wrong Revision (missing, empty, naming another revision or no revision name) or the template's placeholder Revision in a file that differs from the template makes it damaged and reported; a record that cannot be read (not a regular file, over the check's cap, a read error) is damaged and reported the same way, never removed; every other error of a readable record is a finding of CHOICE.md (row 8), never damage. An unwritten revision right before a written highest one breaks the lineage (row 7). The rows below are taken in order and the first that matches applies; together they cover every state of the record folder, and the check names the row (state: <name>).

The check of a record file before it is renamed:

```bash
node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>/.CHOICE.md.tmp"   # the folder, with this file as its CHOICE.md
node "$S/scripts/check-proposal.mjs" "$R/<page-id>/.declined.md.tmp"            # a refusal before any revision
```

The first may name findings of the shown page, which stays as it is; no finding may name CHOICE.md. The second must be clean. Either check refuses the file, and it is not published, when it is itself a symbolic link or not a regular file, when the name it would be renamed over is a symbolic link or not a regular file, or when its path passes through a symbolic link at any level outside the working folder and its parents (the link rule above): that is damage, reported and asked about. It is refused too when the state of the page folder does not allow the publication ("Publishing" below): the refusal names the file published (`CHOICE.md: [record] <page-id>/<revision>: ...`, or `declined.md`), the state and what to do instead. Only when neither refuses it, `mv -f` the file over its name and check the page folder again.

| # | State | Matches | Request at hand | Action |
|---|---|---|---|---|
| 1 | `no-record` | no page folder (also when the default record folder, `proposals/`, is not made yet), or a page folder with nothing in it but hidden files (no revision folder, no `declined.md`) | an explicit refusal | Make the page folder first, then "Record a refusal" below, before any revision. |
| | | | anything else | Start: `references/propose.md`, `r1`. |
| 2 | `declined` | no revision folder, and a `declined.md` that is a whole refusal (its heading, date and quoted words) | the person asks to see the page drawn | Start `r1`: `references/propose.md`. |
| | | | anything else | Hand back no chosen design with the recorded refusal, the same on every entry; ask nothing. |
| 3 | `uncommitted` | the highest revision folder has no CHOICE.md, or one that is `templates/CHOICE.md` unchanged, byte for byte, the next lower revision folder that exists is written, or there is none, and no `declined.md` beside it is a symbolic link or not a regular file (row 4) | any | Remove that whole folder and check again: the row of what remains decides the redo. |
| 4 | `damaged` | the page folder is a symbolic link, is reached through one (the link rule above), or cannot be read; the highest revision entry is no real folder, or its CHOICE.md is not a regular file, is over the check's cap, cannot be read, or has a Revision that is missing, empty, names another revision or no revision name, or keeps the template's placeholder Revision in a file that differs from the template; the revision before the highest (for an unfinished highest one, the next lower revision folder that exists) is damaged the same way (its entry no real folder, its folder denied, its CHOICE.md not a regular file, over the cap, unreadable, or with such a Revision); the highest revision is unfinished (as row 3 reads it) and the next lower revision folder that exists is not written (that folder is named in the finding); a `declined.md` that is a symbolic link or not a regular file, beside a revision too (beside a damaged highest record, or an unfinished highest revision above a damaged or unwritten one, it is its own finding, after the record's); a `declined.md`, with no revision folder, that is not a whole refusal; a selected or declined revision (not mixed with its decision fields, which row 8 keeps as damaged history) whose successor is written and awaiting selection, with a finding in its own CHOICE.md, its `proposal.html` gone, or a file of its check that cannot be read (a symbolic link, not a regular file, over a cap, a read error); the check of the highest revision, its page there, cannot read a file or stops on an error | any | Damaged: report the check's findings with the folder's absolute path and ask the person what to do; change nothing. |
| 5 | `page-missing` | the highest revision is written, its `proposal.html` is gone | any | Damaged: report it with the folder's absolute path and ask the person what to do; never draw it again. |
| 6 | `replace-pending` | the highest revision is written and awaiting selection, replaces the revision before it, which is still selected or declined, and neither record has a finding in its CHOICE.md | any | Finish the change: the revision before it gets Status `replaced`, its Status alone, published as invariant 1 says; check again. |
| 7 | `lineage-broken` | the highest revision does not follow from the one before it (Replaces names another revision, or that one is missing, unwritten (no CHOICE.md, or `templates/CHOICE.md` unchanged; a damaged one is row 4), or neither replaced, nor the selected or declined revision of row 6, nor a record whose Status is missing, unknown or mixed that the highest one names under Replaces), or it is a selected or declined revision a later request replaced with no revision after it | any | Damaged: report the check's line with the folder's absolute path and ask; change nothing. |
| 8 | `record-findings` | the check finds a finding in CHOICE.md, with or without findings in the page or the look file | any | Publish CHOICE.md again, from the page (what was shown) and the record's own quotes; a value only the person can give (Person's words, Chosen) is asked again; a recorded choice or refusal that disagrees with the page is reported and asked about, never rewritten to match it; check again. A record whose Status is missing, unknown or mixed takes no publication but the same bytes ("Publishing"): ask the person, and publish the answer as a new revision `r<N+1>` with Replaces `rN` (`references/revise.md`, steps 2 and 3, nothing written into `rN`), its record awaiting selection; a choice or a refusal is then recorded in `r<N+1>` as row 12 says. `rN` stays as it is, damaged history, and the highest revision decides the state from then on. With no answer yet, nothing is published: the task ends with the question. |
| 9 | `revision-declined` | the highest revision's record is a whole refusal, Status declined | a request to see a design again | `references/revise.md`, the new revision published first; the declined revision is never reopened. |
| | | | anything else | Hand back no chosen design, the revision folder and the recorded refusal, and name any findings of its page; ask nothing. |
| 10 | `page-findings` | the check finds findings in `proposal.html` or the look file only (misnamed revisions aside) | Status selected: none, or the same pending request | Return the revision folder and name the findings; ask nothing. |
| | | | Status selected: a request that changes the chosen page | As row 11. |
| | | | Status replaced: any | As row 13, and name the findings. |
| | | | a reply that carries a choice | "Record the answer" below; the page stays as it is; check again. |
| | | | an explicit refusal | "Record a refusal" below; check again. |
| | | | keep this page | Ask the one short question that settles the choice, as row 12 does. |
| | | | a request to see changes before choosing | `references/revise.md`, the feedback recorded first. |
| | | | a reply that is not a choice, or none | Report the findings with the page's absolute path and ask: keep this page and choose, or draw the next revision (`references/revise.md`). Never edit the page. |
| 11 | `selected` | clean but for misnamed revisions, Status selected | none, or the same pending request | Return the revision folder whose CHOICE.md holds the choice; draw nothing, ask nothing. |
| | | | a request that changes the chosen page | Say that it changes a chosen page and ask; on yes, `references/revise.md`, the new revision published first. |
| 12 | `awaiting` | clean but for misnamed revisions, Status awaiting selection | a reply that carries a choice | "Record the answer" below; check again. |
| | | | an explicit refusal | "Record a refusal" below; check again. |
| | | | a request to see changes before choosing | `references/revise.md`, the feedback recorded first. |
| | | | a reply that is not a choice, or none | Answer it, give the page's absolute path, ask one short question that settles the choice, and wait. |
| 13 | `replaced` | clean but for misnamed revisions, Status replaced after feedback | any | `references/revise.md` from step 2, the feedback taken from this revision's Person's words. |

Never ask the person to choose again only because the record is old.

### Every task ends with

The check of the page folder prints its findings, then `state: <name>`, then the summary line as its last line. A task ends with what its row hands back:

- a chosen design (`selected`): the revision folder path (`$R/<page-id>/<revision>`) and the last line, `clean: 0 findings` (with misnamed revisions, their findings and the count);
- a chosen design whose page has findings (`page-findings`, Status selected): the revision folder path, the findings and the last line;
- a question waiting for the person (`awaiting`, `page-findings` before a choice, or `record-findings` on a record whose Status is missing, unknown or mixed): the page's absolute path and the question asked;
- a refusal (`declined`, `revision-declined`): no chosen design, the page or revision folder path, the person's words and the last line;
- damage (`damaged`, `page-missing`, `lineage-broken`): no chosen design, the folder's absolute path, the findings and the last line.

## Publishing

Publication is governed by the state and the position of the physical destination folder. The check does not promise that any link anywhere breaks the page.

The check of a temporary file (`.CHOICE.md.tmp`, `.declined.md.tmp`) first guards the path as given (the link rule, "Entering again"). Then it takes the destination by its physical path, the real path of the folder that holds the file: the revision, the page folder, whether the revision is the highest one (H) or a lower one (L), the content check and every message come from that folder, so a relative path and a `$PWD` spelling give one answer. A link found on the way may be named as the link; the revision written is named by its physical name. Then, in order:

1. The state of the page folder now, the row of "Entering again": `damaged`, `page-missing` and `lineage-broken` refuse every publication, the same bytes too, with that row's action.
2. A retry of the same bytes (the temporary file byte for byte the file already there) is allowed. It never makes a record with findings clean and never allows a build: the content check still runs and still reports.
3. The cell of the table below (the state now, H or L, what is published). A refused cell refuses.
4. An allowed cell weighs the state again as if the temporary file already lay in place of the file it replaces (nothing is written). The result must be one the cell allows (`page-findings` counts as the row of its Status); `damaged` and `lineage-broken` never are. `replace-pending` is allowed where the cell says so (`references/revise.md`, step 3).
5. Then the content check of the file runs, as "Entering again" shows.

A refusal is a finding on the file published, exit 1. After it the agent never runs `mv -f`; the check does not stop a later command itself. Report the refusal and act by the row of the page folder.

The decision fields, the one list of them: Status (once selected, declined or replaced), Person's words, Chosen, Answers, Requested changes, Selected on, Route, Navigation place, Regions, Blocks, Data fields, States to build, Kit gaps; every field the person's answer fills. Recommended and the `- Option <letter>:` lines are not decision fields: they are copied from the page, not given by the person, so a publication that repairs them (`record-findings`) may change them. Every publication into a revision that already has a record file follows one rule:

- It may fill an empty decision field (`none yet`, or no value). It never changes a filled one.
- "Ask again" for an empty field is the same thing: filling an empty field.
- A record whose Status is unknown, missing or mixed (awaiting selection with Chosen or Person's words filled; replaced with the leftovers of a choice or a refusal; selected or declined with `none yet` in a decision field) takes no publication but a retry of the same bytes (point 2 above), which leaves it as it is: ask the person; the answer goes into a new revision `r<N+1>` with `Replaces: rN`, the one way out, made as `references/revise.md`, steps 2 and 3, say. The lineage accepts such an `rN` as the revision before; `rN` is never published over again, and the check names it as damaged history beside the state of `r<N+1>`, never as a finding. There is no automatic way out.
- In `replace-pending`, the revision the highest one replaces changes by its Status line alone, compared by bytes: `- Status: replaced`, every other byte as it was.

The fields of the shown revision, the second list: Page id, Revision, Replaces, Created, Proposal, Request, Purpose, Users, Main task, Assumptions, Non-goals, Design, the `- Option <letter>:` lines, Recommended, Open questions and Ready answers with the lines under them, Decisions, Reuses, Optional parts, UI library version, Versions, Survey; every field filled when the revision is published that is not a decision field. None of them is filled at choice time: the fields a choice fills are the decision fields above. A publication into a revision that already has a record file never changes a field of the shown revision, except one the check names a finding in: such a field may be changed to repair it (a Recommended that does not match the page, say); a field without a finding may not, and the publication is refused.

What is published (the columns): `awaiting`, CHOICE.md with Status awaiting selection; `selected`, CHOICE.md with Status selected; `declined-rec`, CHOICE.md with Status declined; `replaced-fb`, CHOICE.md with Status replaced after feedback, into H; `replaced-st`, the CHOICE.md of L, its Status alone changed to replaced; `mark-declined`, `declined.md` in the page folder, created only when no such file is there; when one is there, only the same bytes.

In the table, "refused" is exit 1 with a finding that names the physical destination, the state and what to do instead; "allowed -> X" is allowed when the state as if published is one of X; "create -> X" is the same, only when the file is not there, else the same bytes only.

| # | State now | awaiting | selected | declined-rec | replaced-fb | replaced-st | mark-declined |
|---|---|---|---|---|---|---|---|
| 1 | `no-record` | refused | refused | refused | refused | refused | create -> declined |
| 2 | `declined` | refused | refused | refused | refused | refused | create (the same bytes only) |
| 3 | `uncommitted` | H: allowed -> awaiting, replace-pending | refused | refused | refused | refused | refused |
| 4, 5, 7 | `damaged`, `page-missing`, `lineage-broken` | refused, the same bytes too | | | | | |
| 6 | `replace-pending` | the same bytes only | refused (finish the replacement first) | refused | refused | the revision named under Replaces, its Status alone: allowed -> awaiting | refused |
| 8 | `record-findings` | H, the decision-field rule: allowed -> awaiting, record-findings | H, the decision-field rule: allowed -> selected, page-findings, record-findings | H, the decision-field rule: allowed -> revision-declined, page-findings, record-findings | H, the decision-field rule: allowed -> replaced, page-findings, record-findings | refused | refused |
| 9 | `revision-declined` | refused | refused | the same bytes only | refused | refused | refused |
| 10 | `page-findings` | the row of its Status (12, 11 or 13): the page's own findings never block an otherwise valid answer | | | | | |
| 11 | `selected` | refused | the same bytes only | refused | refused | refused | refused |
| 12 | `awaiting` | the same bytes only | H: allowed -> selected, page-findings | H: allowed -> revision-declined, page-findings | H: allowed -> replaced, page-findings | refused | refused |
| 13 | `replaced` | refused (make the next revision first) | refused | refused | refused | refused | refused |

Every CHOICE.md into L is refused, except `replaced-st` in `replace-pending`; a CHOICE.md outside a revision folder is refused too (a record goes into its revision folder, made first: rows 1 and 2 reach a record only through `uncommitted`). A record with an unknown, missing or mixed Status is refused in every column, except a retry of the same bytes; its answer is the next revision, published through `uncommitted` (row 3) with Replaces naming it.

Limits. Only the final replacement (the rename) is atomic. Validation and replacement are separate operations. A change to the destination, the temporary file or the path after the check is not caught. Concurrent publication into the same page folder is not supported. A power loss can still lose a write, which the record does not cover.

Why links are refused: a link on the way to the destination can redirect the write into another record. A link as the name itself is no safer: rename(2) over a link to a file replaces the link itself, so the name would stop being the file it was, and `mv -f` onto a link to a folder moves the file into that folder, so the name is not published at all. Both are refused, the path and the name.

## Record a refusal

An explicit refusal ("none of these, just build it", "forget it") is recorded; a question, a silence or an unclear reply is no refusal.

- Before any revision (row 1): make the page folder first, when it is not there yet (`mkdir -p "$R/<page-id>"`), then publish `declined.md` in it as invariant 1 says: `# Declined`, `- Date: <YYYY-MM-DD>`, `- Person's words: "<word for word>"`. A `declined.md` without one of them is no refusal: the check names the folder damaged.
- After a page was shown (rows 10 and 12): publish the revision's own CHOICE.md with Status `declined`, Person's words the refusal word for word, Selected on the date of the answer, and every other field under "Selection" and "Build hand-off" `none yet`: no design was chosen and nothing was handed off.

Both hand back the same result: no chosen design, the folder, and the person's words. "None of these, just build it" goes back to the project's build flow with the person's leave to build without a shown option; "forget it" goes back as a cancellation, and the build request stops. Status `declined` alone never authorizes building: the quoted words decide, and when they are unclear, ask only whether the work goes on, never for a design again. A later request to see a design starts the next revision (`references/revise.md`); the declined revision is never reopened or overwritten. Once a revision is written, it decides over `declined.md`, which stays as history. Only a request that changes a chosen page is a new proposal round.

## Revisions

A revision is what the person was shown, and it does not change after it is shown, except the fields under "Selection" and "Build hand-off" in CHOICE.md (and Status), filled once when the person answers. A new revision when the request changes, when the person asks to see changed drawings before choosing, or when an assumption the drawings rest on turns out wrong: `references/revise.md` is the procedure. The old revision's Status becomes `replaced` with the feedback quoted, or, when it was already selected or declined, with its choice and build hand-off, or its refusal, kept as they were and only after the new revision is written (`references/revise.md`); the new one names it under Replaces; both folders stay. Request in the new revision quotes the request that revision answers: the original one after feedback on a page not yet chosen (the feedback is in the replaced revision's Person's words), the new request when a selected or declined page is replaced. Small changes the person asks for together with a choice ("A, but due date first") need no new revision: they go into "Requested changes".

## Fill CHOICE.md before showing

Publish CHOICE.md into the revision folder as "Entering again", invariant 1, says: `templates/CHOICE.md` with every field filled from steps 1 and 2 of `references/propose.md`, written whole to `.CHOICE.md.tmp`, never a copy of the template filled field by field (the folder becomes a revision when the file is renamed): Status `awaiting selection`, Replaces (`none` in r1, else the previous revision), the request quoted, purpose, users, main task, assumptions, non-goals; Design `one` or `options`, one `- Option <letter>:` line per option with its name, best for and trade-off (none with one design); Recommended, the recommended option's letter first (`a, for ...`), `none` with one design; Open questions, one line under the field per open question of the page in its order, its id, the question as the page asks it and, in brackets, the part it touches word for word as the page's note on it gives it, without the note's label (`Touches:` in English, the page's own word in another language), and no bracket when the page gives the question no such note (`  - q-2: Should Done tasks show under All, or only on request? (the status filter)`), `none` without open questions; Ready answers, one line under the field per open question, its id and its ready answers word for word and in order as the answer block shows them, separated by commas, the suggested one marked `(suggested)` (`  - q-2: only on request (suggested), under All, with the rest`), `none` without open questions; Decisions, each choice the page draws with its source (the request, the look file, the person's feedback, our proposal) and its state, as the page's chips show it (`one list with search instead of tabs (the request): accepted; Download all removed (our proposal): open q-1`); Reuses, the full list the page's "Built from what the app already has" line sums up: each reused solution in plain words with its entry in the project's recorded patterns (`DESIGN-PATTERNS.md`, when the project has one), or its kit components or composition and the screen that uses it when no entry exists, then "New:" and each proposed solution with its kit components or composition or "a kit gap"; record choices with plausible alternatives and any conflicts, with the alternative each was weighed against, and keep unimplemented choices here rather than adding them to the project's recorded patterns; Optional parts, for each of flow, storyboard, guarantees and position cue "added" or "not added" and why, separated by semicolons (`flow: added, the invitation branches on an existing member and a used link; storyboard: not added, no screen changes through an interaction the states leave out; ...`), matching the page; UI library version (the version of the UI library the host app uses, or `none`); Versions, the skill's own version and any templates the project applies: each applied template with the version of the files this proposal actually used; Survey, a one-line summary of what step 1 of `references/propose.md` read: the app's name, its navigation, the screens with their routes, the services, the theme and the design files present. A field with nothing to say gets `none`. Every field under "Selection" and "Build hand-off" stays `none yet`.

Versions, each applied template with the version of the files this proposal actually used, then `design-choice-page skill` followed by the `version` under `metadata:` in the front matter of this skill's `SKILL.md` as it is when the page is made (never a number copied from an example): `example-guardrails 2.4.1 (applied), design-choice-page skill 0.1.0`. With no version to name for an applied template, write `applied version unknown`.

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
     - Blocks: each drawn block of the chosen option with its job and intended kit components or composition, chosen against the project's recorded patterns. When the project has one, link a matching entry in `DESIGN-PATTERNS.md` instead of restating it, only after checking its fit. Record a conflict and its resolution when that entry cannot be used. Use `references/drawing-kit.md` to map the chosen solution to drawing blocks; when a block is used as a sketch for another component or composition, name the intended solution.
     - Data fields: each field and its source, one of three: "exists today: <service>" (a service the app has); "sample data in the project: <module>, no request" (where the project's own design files say the data comes from a sample-data module in the project, with no request); or "needs a new data request, to be agreed".
     - States to build: every state from the page's States section; a state the data cannot produce ("could not load" with no request) is not listed.
     - Kit gaps: each pattern the installed kit itself lacks, or `none`; a missing drawing block is not a kit gap (`references/drawing-kit.md`).

   `none` is an answer only where nothing is a real outcome: Kit gaps, Data fields of a page that shows no data, Navigation place of a screen with no menu entry. Route, Regions, Blocks and States to build are never `none` once selected (checked).
2. A reply that is not a choice (a question, "both", a request for something else): answer it and ask one short question that settles the choice; CHOICE.md does not change. A request to see something else is a new revision; an explicit refusal is recorded as "Record a refusal" says.
3. Check `.CHOICE.md.tmp` before the rename and the folder after it ("Entering again"); a selected record is clean only with the person's words, a known option, a date and every hand-off field filled.
4. When the check is clean and Status reads `selected`, the record is ready: tell the person so, and that building the chosen page starts from this record, in the project's own build flow. The skill itself builds nothing.

The proposal page is not changed after the answer: it records what was shown.
