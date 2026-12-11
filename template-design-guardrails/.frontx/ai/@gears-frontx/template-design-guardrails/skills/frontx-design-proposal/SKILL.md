---
name: frontx-design-proposal
version: 0.9.0
description: Use before a new page or screen is built, when the person wants to see or choose its look first, or offer it once when they have neither seen nor described that look - draw it on one local HTML page in the app's own look and the person's language, ask, record the answer, then hand the build back.
---

# FrontX design proposal

Explain a new page or feature before anything is built: one self-contained HTML page draws it, screen by screen and with options where a real choice exists, in the app's own colours and shapes, with numbered notes on what each part does, the map of its screens, the person's typical paths through them, the data each screen reads and the state of every decision. The person answers; the record of the answer is what a later build starts from. Paths are relative to `<project>/.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal/`; the sibling skill is `../frontx-design/`.

## Binding essentials

- When it runs: at once when the person asked to see the page or options first; otherwise offered once, in one short line in the person's language, for new screens whose look they have neither seen nor described, and taken only on a yes; the offer ends the turn; a yes takes the step, a refusal or a wish to build at once returns control to the build, and silence or an unrelated request leaves it paused; no offer for a small change or a look already given (`references/offer.md`).
- The record is the step's only memory: on every entry it checks the page's folder first (`scripts/check-proposal.mjs` on it prints `state: <name>`) and acts by that row of the ordered entry table in `references/record.md`, "Entering again" (`references/build.md`, "Find the record"); `selected` for the same pending build, a decline mark and a refusal recorded in a shown revision for the request they record (an older `declined.md` without Request: any request), and a skip mark for its own request hand back at once, while a different request after a refusal is judged afresh (rows 2 and 12), `awaiting selection` waits, an offer mark means the offer is outstanding, a revision holding only its survey continues at the framing questions, an unfinished revision is removed and done again, and a damaged one is reported. Every record file is published whole through a temporary file. A request to see the page drawn after a decline or a skip starts `r1`; a substantial new design request on a chosen page is judged like any new request, and only a page with no record is a first entry, where the offer is judged (`references/offer.md`) before the build is handed back (`references/build.md`, "Find the record"). After a choice no offer or decline mark is written: a later request makes the next revision or the latest `skipped.md` (`references/offer.md`, "After a choice").
- Everything the person sees is in their own language, the frame's own words too: the answer form's `data-phrase-*` and the start's `data-start` give them, English only by default (`references/page-parts.md`, "The page's language").
- Drawn, not built: no MFE package, no dev server, no build, no screenshot of a running app and no browser are needed to make the proposal. Real code is written only after the person has chosen, by `../frontx-design/SKILL.md`.
- One design by default; an explicit request for options gives two or three meaningfully different ones, never fewer than two.
- Mobile first: every option and screen is drawn on a phone, then on a desktop, both in full and with their own notes; a phone drawing is never hidden in a disclosure, and every option shows the same views (`references/page-parts.md`, "Phone and desktop").
- Every option and screen shows the same dense, believable sample data, inside the app window with its navigation.
- Fast and complete: a part of the page appears only when it has something true to say, so a one-screen request gives a short page. Budget, to be measured: about 7 to 10 minutes for one page, 10 to 15 for several screens; blocks are composed, thumbnails are copies, the scripts survey and check.
- Framing is short: restate the request, ask at most three questions that change the drawing, or none when the request answers them or nobody can; then list the assumptions on the page.
- Every drawn choice is accepted, proposed or open, marked where it acts; open ones are also open questions; CHOICE.md lists each with its source.
- Every section but the head, the glossary and the answer opens with one takeaway sentence under its heading; read in order, the takeaways tell the proposal.
- A change to an existing page is shown against today: where each part goes (the mapping), each task's steps then and now (Paths with the Today column, even on a single page; a new single page has no Paths), what an already shared link opens.
- A request that contradicts the project's design files (DESIGN.md, a design contract) is drawn as asked and raised as an open question naming the rule and the file; the agent never settles it silently (`references/propose.md`, step 2).
- The agent shows the page and asks. It does not choose for the person, and it does not summarise the page instead of opening it.
- Optional parts are considered every time and added whenever their rule matches: a flow of steps and decisions when a decision leads to different screens or outcomes, or three ordered steps run across screens (a one-press choice on one screen is a state change, not a flow), a storyboard when one screen changes through an interaction the states do not show (one per option only when the options differ in it), a guarantee (only, never, always, cannot) drawn as the pin of what makes it true, and a position cue past seven sections or three screens. CHOICE.md says for each whether it was added and why (`references/page-parts.md`, "Optional parts").
- The page ends in an answer block: the recommended option and a suggested answer to each open question are picked in advance, and Copy answer gives a full reply the person pastes into the chat. Only what the person sends selects.
- A recommendation is a suggestion. Only the person's own words select.
- A drawing is a sketch: when the build meets the real kit, the kit wins and the difference is reported.
- Nothing is uploaded or published: the page is a local file.

## Tasks

| Task | Load |
|---|---|
| Decide whether to take or offer the step | `references/offer.md` |
| Propose a page or feature | `references/propose.md`; parts in `references/page-parts.md`; blocks in `references/drawing-kit.md` |
| Record the answer | `references/record.md` |
| Change the proposal after feedback | `references/revise.md` |
| Read the record and hand off | `references/build.md` ("Find the record", Status, hand-off); from the recorded choice control returns to the flow that invoked the step, which builds through `../frontx-design/SKILL.md` |

## Map

- `references/offer.md` - when the step is taken, offered once, or skipped, and the person's language.
- `references/propose.md` - the fast path with commands and the budget: an existing proposal, survey, frame, draw, annotate, assemble, check (text, rendered, a fresh reader), open, ask.
- `references/page-parts.md` - the rules of each part: top bar, section takeaways, the problem, phone and desktop, map, thumbnails, zooms, data lines, tips, chips, disclosures, mapping, paths, addresses, glossary, answer block, the optional parts (flow, storyboard, guarantees, position cue) with when each applies, the page's language, words on the page, wide parts and the rendered check, "Changed since", and why the page is shaped this way.
- `references/revise.md` - the next revision after feedback, edited by sections.
- `references/drawing-kit.md` - every block, the kit component it stands for, the custom properties.
- `references/record.md` - the record folder, the entry table every entry reads and its three invariants ("Entering again"), refusals, revisions, CHOICE.md, recording the answer, the marks.
- `references/build.md` - find the record with the check of the page folder, act by its state, hand the build back to the flow that invoked this step.
- `templates/proposal.html` - the page skeleton: the top bar with the FrontX mark, the frame on the browser's system colours with no palette of its own, filled from `survey.json` by the page's frame-look block (`references/drawing-kit.md`, "The frame colours"), the drawing kit, the script (pins and leader lines, thumbnails, tips, named scroll boxes, a flow's connectors, the position cue, the rendered layout check), sections, the optional parts commented where they go.
- `templates/draw/draw.css` and `templates/draw/blocks.html` - the drawing kit: drawings are composed only from it, in the app's values that `scripts/survey-app.mjs` prints; a pattern with no drawing block is sketched from the nearest blocks with its intended kit component named, and it is a kit gap only when the installed kit lacks it.
- `templates/CHOICE.md` - the record.
- `scripts/survey-app.mjs` - screens, kit use, services, design files and the app's look; `--help` prints the flags.
- `scripts/check-proposal.mjs` - checks a page, a revision folder, a record file before it is published, or a page folder (then it prints `state: <name>`, the row of the entry table); exit 0 clean, 1 findings, 2 input error.
- `scripts/page-values.mjs` - the value rules both scripts share (the look grammar, the frame-look plan, the SVG allow-lists); it imports neither script, so the two never load each other in a cycle.
- `scripts/link-guard.mjs` - the symbolic link rule the check applies to every path it is given: a link at any level of the path is refused, except the working folder and its parent folders.
- `assets/proposals/team-tasks/` - worked example 1, a side menu app: a Tasks feature of two screens, the list in three options and the task details; `r1/` (replaced after feedback), `r2/` (the table chosen, due date first, awaiting selection) and `CHOICE.selected.md`, the r2 record once selected.
- `assets/proposals/account-settings/` - worked example 2, a top header app: one page in one design, the short page.
- `assets/proposals/docs-redesign/` - worked example 3, the same app: a change to the existing Docs page in one design, two screens, with the problem, the mapping, today's paths and today's links.
- `assets/proposals/invite-teammate/` - worked example 4, the side menu app again: inviting a teammate by email over three screens in one design, with every optional part: the flow with its two refusal branches, the storyboard of sending, two guarantees drawn as their pins, and the position cue. The examples show markup, not the answer to a request.

## Every task ends with

What the row of the page folder hands back, item by item as `references/record.md`, "Every task ends with", lists it: a chosen design, a question waiting for the person (also when a record finding needs the person's words or choice again, or a replaced revision has no feedback to draw the next one from), no chosen design, or damage to report.
