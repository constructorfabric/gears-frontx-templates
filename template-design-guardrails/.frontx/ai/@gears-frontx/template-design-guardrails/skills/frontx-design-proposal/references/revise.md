# Change the proposal after feedback

The person asked to see changes before choosing ("the table, due date first, and show me that before I say ok"), or an assumption the drawings rest on turned out wrong. The agent edits the same page by sections and shows it again as the next revision. Target: about 5 minutes. The worked example is `assets/proposals/team-tasks/r2/`, the feedback round on `r1/`.

A reply that chooses and asks only for small changes ("A, but due date first") needs no new revision: record it as `references/record.md` says, with the changes under "Requested changes".

An interrupted round is resumed, not restarted (`references/record.md`, "Entering again"): when the newest revision holds part of the work of this procedure - no `proposal.html`, or `proposal.html` without `CHOICE.md`, or a missing or unreadable `survey.json` - continue in that same folder at the earliest step whose output it lacks (no `proposal.html`: step 2; `proposal.html` without `CHOICE.md`: run `check-proposal.mjs` on the folder: a page with findings of its own resumes at step 2, and a page whose only finding is `CHOICE.md: [record] missing` resumes at step 3), from the feedback the replaced revision's CHOICE.md records. A CHOICE.md in the new folder whose Revision names the replaced folder is that folder's copy, left by an interrupted step 2: delete it, and the new folder counts as one without CHOICE.md. Never re-copy the old revision over the work the new folder already holds, and never redraw the replaced page from scratch. A revision whose CHOICE.md says its page was shown while its `proposal.html` is gone is a damaged record: report it and ask the person, never redraw it silently.

## 1. Record the feedback on the old revision

In the old revision's CHOICE.md: Status `replaced`; "Person's words" the reply quoted word for word; Chosen, Answers and Requested changes as far as the reply settles them; every "Build hand-off" field stays `none yet`. The old page is not changed: it records what was shown.

## 2. Copy and edit by sections

```bash
cp -R ".frontx/proposals/<page-id>/r1" ".frontx/proposals/<page-id>/r2"
rm ".frontx/proposals/<page-id>/r2/CHOICE.md"
```

The copy leaves r1's CHOICE.md behind: `r2` writes its own at step 3, and until then the missing record is what marks the round as unfinished.

Edit `r2/proposal.html` by whole sections, never by restyling: add, move, replace or delete sections and drawings. Typical moves:

- a chosen option: its drawing becomes the screen's one drawing (`draw-a` becomes `draw-list`), the other options, the overview's option links and the recommendation go;
- a requested change: redraw that drawing only, and renumber its notes in reading order;
- what the feedback settled: its chip becomes `accepted`, on the change itself or as the scope chip of the section it covers; a settled open question leaves "Open questions", and the remaining ones are renumbered with their chips' links;
- paths and data lines follow the new drawings' pin numbers.
- a renamed thing: search the whole page for the old name, the glossary included, and change every use;
- a section added, moved or replaced: its heading and its takeaway are written again, and the takeaways read in order still tell the proposal.
- the optional parts are decided again (`references/page-parts.md`, "Optional parts"): a new branch or step goes into the flow, a new promise gets its pin, a section added or removed changes the position cue and may cross its threshold; CHOICE.md, Optional parts, follows.

Set the revision in the top bar's page facts and in the answer form's `data-subject` (checked: in a folder check both name the folder, so a copied page left at r1 is a finding), and add, at the top of the head before the takeaway, one line with links to the changed sections (`references/page-parts.md`, "Changed since"):

```html
<p class="changed">Changed since r1: <a href="#screen-list">the list is the table you chose, due date first</a>; <a href="#questions">the question about Done tasks is answered</a>.</p>
```

Quote the feedback in "What you asked for", under the request, with an `accepted` chip.

## 3. The record of the new revision

In `r2/CHOICE.md`: Revision `r2`, Replaces `r1`, Status `awaiting selection`; Design, options, Recommended, Open questions and Ready answers as the new page shows them; every "Selection" and "Build hand-off" field `none yet`. Keep `survey.json`; run the survey again only when it is missing or invalid, or the app changed.

## 4. Check, open and ask

```bash
S=.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal
node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/r2"
```

The last line must read `clean: 0 findings`. Then open the new page and ask as `references/propose.md`, step 8, says. Both revisions stay in the record.
