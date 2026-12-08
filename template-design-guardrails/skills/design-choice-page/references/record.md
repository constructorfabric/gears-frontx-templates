# The record

What the person was shown and what they chose, kept in the project so a later session with no memory, and the project's own build, start from the right page.

## Where it lives

```
<record folder>/<page-id>/<revision>/
  proposal.html   the page the person saw
  look.json       the look the page was drawn from (the look file, references/look.md)
  CHOICE.md       the record (templates/CHOICE.md)
```

Revisions are `r1`, `r2`, and so on, compared by number (`r10` comes after `r9`); the page id is lower-case letters, digits and single hyphens (checked). The record folder is the project's record folder for proposals: its default is `proposals/` at the project root, unless the project already keeps proposal records elsewhere (then that folder). The record is project documentation: it may be committed, it sits outside the app's source tree and no build includes it. The worked example is `assets/proposals/team-tasks/`: `r1/` replaced after feedback, `r2/` awaiting selection, and `CHOICE.selected.md`, the r2 record once selected.

## Entering again

Before reading the record, the check in SKILL.md, "When to use", has run: a project with its own pre-build design step is left to that step.

The skill keeps no memory of earlier turns: on every entry for a page it reads that page's record first, in the record folder.

- The highest revision is a half-made copy, its CHOICE.md's Revision or Replaces not matching its folder (`r2/CHOICE.md` still saying Revision r1, Status replaced: a run that stopped right after the copy): remove that unfinished folder and redo `references/revise.md` from step 2, before reading its Status.
- A revision exists: read the highest revision's CHOICE.md. `selected`: the work is done; for the same pending request, return the same result as before, the revision folder whose CHOICE.md holds the choice, drawing nothing and asking nothing. A request that changes the chosen page is not the same pending request: say so and ask (as `references/propose.md` says). `awaiting selection`: record a reply that carries a choice as "Record the answer" says, otherwise ask for the answer and wait. `replaced`: continue with `references/revise.md`.
- A revision folder without its `proposal.html` or without its `CHOICE.md` (a run that stopped midway): resume from the earliest unfinished step of `references/propose.md` into the same folder.
- No revision, but a `declined.md` mark in the page folder: done with no choice, the same on every entry, unless the person now asks to see the page drawn (start `r1`).
- No record: start (`references/propose.md`).

A decline (the person does not want the choice page) writes `declined.md` in the page folder: `# Declined`, `- Date: <YYYY-MM-DD>`, `- Person's words: "<word for word>"`. Only a request that changes a chosen page is a new proposal round.

## Revisions

A revision is what the person was shown, and it does not change after it is shown, except the fields under "Selection" and "Build hand-off" in CHOICE.md (and Status), filled once when the person answers. A new revision when the request changes, when the person asks to see changed drawings before choosing, or when an assumption the drawings rest on turns out wrong: `references/revise.md` is the procedure. The old revision's Status becomes `replaced` with the feedback quoted, or, when it was already selected, with its choice and build hand-off kept as they were (`references/revise.md`, step 1); the new one names it under Replaces; both folders stay. Small changes the person asks for together with a choice ("A, but due date first") need no new revision: they go into "Requested changes".

## Fill CHOICE.md before showing

Copy `templates/CHOICE.md` into the revision folder and fill every field from steps 1 and 2 of `references/propose.md`: Status `awaiting selection`, Replaces (`none` in r1, else the previous revision), the request quoted, purpose, users, main task, assumptions, non-goals; Design `one` or `options`, one `- Option <letter>:` line per option with its name, best for and trade-off (none with one design); Recommended, the recommended option's letter first (`a, for ...`), `none` with one design; Open questions, one line under the field per open question of the page in its order, its id, the question as the page asks it and, in brackets, the part it touches word for word as the page's note on it gives it, without the note's label (`Touches:` in English, the page's own word in another language), and no bracket when the page gives the question no such note (`  - q-2: Should Done tasks show under All, or only on request? (the status filter)`), `none` without open questions; Ready answers, one line under the field per open question, its id and its ready answers word for word and in order as the answer block shows them, separated by commas, the suggested one marked `(suggested)` (`  - q-2: only on request (suggested), under All, with the rest`), `none` without open questions; Decisions, each choice the page draws with its source (the request, the look file, the person's feedback, our proposal) and its state, as the page's chips show it (`one list with search instead of tabs (the request): accepted; Download all removed (our proposal): open q-1`); Reuses, the full list the page's "Built from what the app already has" line sums up: each reused solution in plain words with its entry in `DESIGN-PATTERNS.md`, or its kit components or composition and the screen that uses it when no entry exists, then "New:" and each proposed solution with its kit components or composition or "a kit gap"; record choices with plausible alternatives and any conflicts, with the alternative each was weighed against, and keep unimplemented choices here rather than adding them to `DESIGN-PATTERNS.md`; Optional parts, for each of flow, storyboard, guarantees and position cue "added" or "not added" and why, separated by semicolons (`flow: added, the invitation branches on an existing member and a used link; storyboard: not added, no screen changes through an interaction the states leave out; ...`), matching the page; UI library version (the version of the UI library the host app uses, or `none`); Versions, the skill's own version and any templates the project applies: each applied template with the version of the files this proposal actually used; Survey, a one-line summary of `look.json`. A field with nothing to say gets `none`. Every field under "Selection" and "Build hand-off" stays `none yet`.

Versions, each applied template with the version of the files this proposal actually used, then `design-choice-page skill` followed by the `version` under `metadata:` in the front matter of this skill's `SKILL.md` as it is when the page is made (never a number copied from an example): `template-design-guardrails 0.1.0-alpha.9 (applied), design-choice-page skill 0.1.0`. With no version to name for an applied template, write `applied version unknown`.

Check the folder, with `S` set as in `references/propose.md`; the last line must read `clean: 0 findings`.

```bash
node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>"
```

The check also compares CHOICE.md with the page: the option letters, each option line starting with the option's name as its heading gives it, the recommended letter, the ids and the text of the open questions with each one's note on the part it touches, the ids of Ready answers and the whole answer list of each, its suggested answer marked, against the answer block, and every `q-N` that Decisions cite against the questions of this page or, when it lies beside it, of the revision it replaces; an `open q-N` names a question of this page.

## Record the answer

Only the person's own reply selects. A recommendation, an answer the page picked in advance, a silence, or an agent's reading of the person's mood selects nothing.

1. Quote the reply word for word under "Person's words", in double quotes. A text copied from the page's answer block is the person's reply like any other: quote it word for word on one line, its line breaks written as ` / `. The answers the page had picked in advance select nothing on their own: only a text the person sends, or their own words, does.
2. A clear choice ("B", "ok", "the table, but due date first"): set Status `selected`; Chosen to the option letter (either case), or `design` with one design; Answers to the answer to each open question, saying when it was the suggested one the person sent, or `not answered` for one left open; Requested changes to each change asked for, or `none`; Selected on to the date. A reply that leaves the choice to the agent ("whichever you think") selects the recommended option; quote it as it is.
3. A reply that is not a choice (a question, "both", a request for something else): answer it and ask one short question that settles the choice. A request to see something else is a new revision.
4. Fill the build hand-off for the project's own build from the chosen drawing and the answers:
   - Route: the address and the package, new or existing.
   - Navigation place: label and order among the existing screens.
   - Regions: the page's regions at each width (1440, 768, 390): what sits where, and what changes on a phone.
   - Blocks: each drawn block of the chosen option with its job and intended kit components or composition, chosen against the project's recorded patterns. Link a matching entry in `DESIGN-PATTERNS.md` instead of restating it only after checking its fit. Record a conflict and its resolution when that entry cannot be used. Use `references/drawing-kit.md` to map the chosen solution to drawing blocks; when a block is used as a sketch for another component or composition, name the intended solution.
   - Data fields: each field and its source, one of three: "exists today: <service>" (a service the app has); "sample data in the project: <module>, no request" (where the project's own design files say the data comes from a sample-data module in the project, with no request); or "needs a new data request, to be agreed".
   - States to build: every state from the page's States section; a state the data cannot produce ("could not load" with no request) is not listed.
   - Kit gaps: each pattern the installed kit itself lacks, or `none`; a missing drawing block is not a kit gap (`references/drawing-kit.md`).

   `none` is an answer only where nothing is a real outcome: Kit gaps, Data fields of a page that shows no data, Navigation place of a screen with no menu entry. Route, Regions, Blocks and States to build are never `none` once selected (checked).
5. Check the folder again; a selected record is clean only with the person's words, a known option, a date and every hand-off field filled.
6. When the check is clean and Status reads `selected`, the record is ready: tell the person so, and that building the chosen page starts from this record, in the project's own build flow. The skill itself builds nothing.

The proposal page is not changed after the answer: it records what was shown.
