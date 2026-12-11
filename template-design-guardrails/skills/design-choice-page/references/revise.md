# Change the proposal after feedback

The person asked to see changes before choosing ("the table, due date first, and show me that before I say ok"), a request changed a page already chosen, or an assumption the drawings rest on turned out wrong. The agent edits the same page by sections and shows it again as the next revision. Target: about 5 minutes. The steps below hold for any round: `r<n>` is the current revision and `r<n+1>` the new one. The worked example is `assets/proposals/team-tasks/r2/`, the feedback round on `r1/`.

A reply that chooses and asks only for small changes ("A, but due date first") needs no new revision: record it as `references/record.md` says, with the changes under "Requested changes".

Which state of the record leads here, and where a stopped round picks up, is the table of `references/record.md`, "Entering again".

## 1. Record the feedback on the old revision

What happens to `r<n>/CHOICE.md` depends on what that revision was:

- awaiting selection: the feedback is recorded first, in one publication of the whole file (`references/record.md`, "Entering again", invariant 1): Status `replaced`, "Person's words" the reply quoted word for word, Chosen, Answers and Requested changes as far as the reply settles them; Selected on and every "Build hand-off" field stay `none yet`;
- selected (a request changes the chosen page) or declined (the person who refused asks to see a design): nothing is written in `r<n>` yet. Its Selection and "Build hand-off" fields keep the person's earlier choice and the hand-off filled from it, or the refusal and its date, and its Status becomes `replaced` only after `r<n+1>` is published (step 3); the new request is quoted in `r<n+1>`. Until then the new request is written nowhere else: if the work stops before step 3, the next entry removes `r<n+1>` as unfinished (`references/record.md`, row 3) and the request goes with it. The person is then asked for the request again when it is not at hand, and nothing is built meanwhile.
- a Status missing, unknown or mixed (`references/record.md`, "Entering again", row 8): nothing is ever written in `r<n>`, which stays as it is, damaged history; the person's answer is `r<n+1>`, which names it under Replaces, its record awaiting selection with the fields of the shown page; a choice or a refusal is then recorded in `r<n+1>`.

The old page is not changed: it records what was shown.

## 2. Copy and edit by sections

```bash
mkdir "$R/<page-id>/r<n+1>" &&
(for f in "$R/<page-id>/r<n>"/*; do [ "${f##*/}" = CHOICE.md ] || cp -R "$f" "$R/<page-id>/r<n+1>/" || exit 1; done)
```

Every file of `r<n>` but its CHOICE.md is copied: the page, the look file and anything else beside them; a hidden temporary file is not. `mkdir` stops when `r<n+1>` exists already, and the loop stops at the first file that fails to copy and returns nonzero (the subshell keeps `exit` from closing the shell it runs in). CHOICE.md is never copied, so a copy stopped at any point leaves no record in `r<n+1>`, never half of one: the folder is unfinished (`references/record.md`, "Entering again", invariant 3) until step 3 publishes its own.

Edit `r<n+1>/proposal.html` by whole sections, never by restyling: add, move, replace or delete sections and drawings. Typical moves:

- a chosen option: its drawing becomes the screen's one drawing (`draw-a` becomes `draw-list`), the other options, the overview's option links and the recommendation go;
- a requested change: redraw that drawing only, and renumber its notes in reading order;
- what the feedback settled: its chip becomes `accepted`, on the change itself or as the scope chip of the section it covers; a settled open question leaves "Open questions", and the remaining ones are renumbered with their chips' links;
- paths and data lines follow the new drawings' pin numbers.
- a renamed thing: search the whole page for the old name, the glossary included, and change every use;
- a section added, moved or replaced: its heading and its takeaway are written again, and the takeaways read in order still tell the proposal.
- the optional parts are decided again (`references/page-parts.md`, "Optional parts"): a new branch or step goes into the flow, a new promise gets its pin, a section added or removed changes the position cue and may cross its threshold; CHOICE.md, Optional parts, follows.

Set the revision in the top bar's page facts and in the answer form's `data-subject` (checked: in a folder check both name the folder, so a copied page left at `r<n>` is a finding), and add, at the top of the head before the takeaway, one line with links to the changed sections (`references/page-parts.md`, "Changed since"):

```html
<p class="changed">Changed since r<n>: <a href="#screen-list">the list is the table you chose, due date first</a>; <a href="#questions">the question about Done tasks is answered</a>.</p>
```

with `r<n>` written as the revision it replaces (the worked example's `r2` says "Changed since r1").

Quote the feedback in "What you asked for", under the request, with an `accepted` chip.

## 3. The record of the new revision

Keep `look.json` unless the app changed; then fill the look file again, with the project's own survey tool or by hand (`references/look.md`), before the record is published: the page and the look file are clean before the revision exists (`references/record.md`, "Fill CHOICE.md before showing").

Before the publication, run the rest of `references/propose.md`, step 6, on the new page, as a new page runs it before its record (step 7): the text check does not see the page drawn, so render it at 1280 and at 390 px wide, evaluate `checkProposalLayout()` until it returns `ok: true`, and look at a screenshot of each section the revision adds or changes; and when the page has several screens, or the revision adds, moves or merges a section, give it to one fresh reader as step 6 says. Fix what they find before the publication. When the session has no browser, or the host cannot start a fresh reader, skip that part and say so when you hand the page over; the text check stays the gate.

Publish `r<n+1>/CHOICE.md` whole as `references/record.md`, "Entering again", invariant 1, says (written to `.CHOICE.md.tmp`, checked, renamed), never field by field: Revision `r<n+1>`, Replaces `r<n>`, Status `awaiting selection`, set together; until the rename the folder is no revision. Its content: Request quotes the request this revision answers, the original one after feedback on a page not yet chosen (the feedback is in `r<n>`'s Person's words), the new request when a selected or declined page is replaced; Design, options, Recommended, Open questions and Ready answers as the new page shows them; every "Selection" and "Build hand-off" field `none yet`.

When `r<n>` was selected or declined, `r<n>/CHOICE.md` now gets Status `replaced`, its Status alone, published the same way; its Selection and "Build hand-off" fields stay as they are.

## 4. Check, open and ask

```bash
S=<path to this skill's folder>; R=<the project's record folder for proposals; its default is stated in references/record.md>
node "$S/scripts/check-proposal.mjs" "$R/<page-id>/r<n+1>"
```

The last line must read `clean: 0 findings`; the rendered check and the fresh reader ran in step 3, before the publication. Then open the new page and ask as `references/propose.md`, step 8, says. Both revisions stay in the record.
