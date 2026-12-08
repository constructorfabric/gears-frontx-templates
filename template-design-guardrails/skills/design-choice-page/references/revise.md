# Change the proposal after feedback

The person asked to see changes before choosing ("the table, due date first, and show me that before I say ok"), a request changed a page already chosen, or an assumption the drawings rest on turned out wrong. The agent edits the same page by sections and shows it again as the next revision. Target: about 5 minutes. The steps below hold for any round: `r<n>` is the current revision and `r<n+1>` the new one. The worked example is `assets/proposals/team-tasks/r2/`, the feedback round on `r1/`.

A reply that chooses and asks only for small changes ("A, but due date first") needs no new revision: record it as `references/record.md` says, with the changes under "Requested changes".

## 1. Record the feedback on the old revision

In `r<n>/CHOICE.md`, Status becomes `replaced`, and the rest depends on what that revision was:

- awaiting selection: "Person's words" the reply quoted word for word; Chosen, Answers and Requested changes as far as the reply settles them; Selected on and every "Build hand-off" field stay `none yet`;
- selected (a request changes the chosen page): the Selection and "Build hand-off" fields stay as they are, the person's earlier choice and the hand-off filled from it, so the record keeps what was chosen; the new request is quoted in `r<n+1>` (step 2).

The old page is not changed: it records what was shown.

## 2. Copy and edit by sections

```bash
cp -R "$R/<page-id>/r<n>" "$R/<page-id>/r<n+1>"
```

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

Write `r<n+1>/CHOICE.md` in one write, never field by field: Revision `r<n+1>`, Replaces `r<n>`, Status `awaiting selection`, set together; until that write the copy still names `r<n>` and the half-made-copy rule of `references/record.md` applies. Its content: Design, options, Recommended, Open questions and Ready answers as the new page shows them; every "Selection" and "Build hand-off" field `none yet`. Keep `look.json` unless the app changed; then fill the look file again, with the project's own survey tool or by hand (`references/look.md`).

## 4. Check, open and ask

```bash
S=<path to this skill's folder>; R=<the project's record folder for proposals; its default is stated in references/record.md>
node "$S/scripts/check-proposal.mjs" "$R/<page-id>/r<n+1>"
```

The last line must read `clean: 0 findings`. Then open the new page and ask as `references/propose.md`, step 8, says. Both revisions stay in the record.
