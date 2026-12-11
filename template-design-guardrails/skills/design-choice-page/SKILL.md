---
name: design-choice-page
metadata:
  version: 0.1.0
description: "Use when the person asks to see a new or changed page as options before it is built, in any web project: draw it as one local HTML choice page in the app's look and the person's language, record their choice and check the page. Defer to a project skill that already does this."
---

# Design choice page

One self-contained local HTML page explains a new or changed page before anything is built: the page drawn screen by screen, with options where a real choice exists, in the app's own colours and shapes, with numbered notes on what each part does, the map of its screens, the person's typical paths through them and the data each screen reads. The person answers; the record of the answer is what the project's own build starts from. Paths are relative to this skill's directory. Commands run at the project root with `S=<this skill's folder>` (the folder holding this SKILL.md) and `R=<the project's record folder for proposals>` (its default is stated in `references/record.md`).

## When to use

- The person asks for options, or for a choice page, for a new or changed page.
- First look for a project's own pre-build design step, if it declares one: another skill in the project that draws a page before it is built, or, when the project has `extension.json` files (one framework's way to declare a stage), a `before-build` stage in one of them, found with `grep -rl --include=extension.json --exclude-dir=node_modules --exclude-dir=.git 'before-build' . 2>/dev/null` from the project root (it searches hidden folders too); open each file it lists and confirm the stage entry. If one exists and the person did not name this skill, stop and follow that step instead; this skill then draws, records and writes nothing.
- The person's own design, or a small change, needs no choice page.

## Hard rules

- Drawn, not built: the page is drawings; the skill builds nothing, installs nothing, serves nothing.
- One design by default; an explicit request for options gives two or three meaningfully different ones, never fewer than two.
- Every option on a phone first, then a desktop, with the same data.
- Only the person's own words choose; a recommendation never does.
- Everything the person sees is in their language.
- Nothing is uploaded: the page is a local file.
- The frame owns no colour: its variables default to the browser's system colours, the page's frame-look block fills them from the app's look; the drawings take the look values too (`references/look.md`).
- The record is the only memory (`references/record.md`, "Entering again").

## Tasks

| Task | Where |
|---|---|
| Decide on entry | `references/record.md`, "Entering again" |
| Get the look | `references/look.md` |
| Propose | `references/propose.md` (with `references/page-parts.md` and `references/drawing-kit.md`) |
| Record the answer | `references/record.md` |
| Revise | `references/revise.md` |
| Check | `scripts/check-proposal.mjs` |

## Map

- `references/propose.md` - the fast path with commands and the budget: an existing proposal, the look, frame, draw, annotate, assemble, check (text, rendered, a fresh reader), open, ask.
- `references/look.md` - the look file (`look.json`): the four keys the check reads, the two optional helpers the page is assembled from, and how to fill it by hand or with the project's own survey tool.
- `references/page-parts.md` - the rules of each part: top bar, section takeaways, the problem, phone and desktop, map, thumbnails, zooms, data lines, tips, chips, disclosures, mapping, paths, addresses, glossary, answer block, the optional parts (flow, storyboard, guarantees, position cue) with when each applies, the page's language, words on the page, wide parts and the rendered check, "Changed since", and why the page is shaped this way.
- `references/revise.md` - the next revision after feedback, edited by sections.
- `references/drawing-kit.md` - every block, the host UI kit component it stands for, the custom properties.
- `references/record.md` - the record folder and its default, revisions, CHOICE.md, "Entering again", recording the answer.
- `templates/proposal.html` - the page skeleton: the top bar with no product mark in it, the frame on system colours with no palette of its own, the frame-look block generated from the look file, the drawing kit, the script (pins and leader lines, thumbnails, tips, named scroll boxes, a flow's connectors, the position cue, the rendered layout check), sections, the optional parts commented where they go.
- `templates/draw/draw.css` and `templates/draw/blocks.html` - the drawing kit: drawings are composed only from it, in the app's values from the look file (`references/look.md`); a pattern with no drawing block is sketched from the nearest blocks with its intended kit component named, and it is a kit gap only when the installed kit lacks it.
- `templates/CHOICE.md` - the record.
- `scripts/check-proposal.mjs` - checks a page or a revision folder; exit 0 clean, 1 findings, 2 input error. `scripts/link-guard.mjs` holds its symbolic link rule: a link at any level of the path given is refused, except the working folder and its parent folders.
- `scripts/page-values.mjs` - the value rules the check reads a look value and an inlined mark with (the look grammar, the frame-look plan, the svg elements, attributes and attribute values an inlined mark may carry, the block stripper).
- `assets/proposals/team-tasks/` - worked example 1, a side menu app: a Tasks feature of two screens, the list in three options and the task details; `r1/` (replaced after feedback), `r2/` (the table chosen, due date first, awaiting selection) and `CHOICE.selected.md`, the r2 record once selected.
- `assets/proposals/account-settings/` and `assets/proposals/docs-redesign/` - worked examples 2 and 3, a top header app: one page in one design, the short page, and a change to the existing Docs page in one design, two screens, with the problem, the mapping, today's paths and today's links.
- `assets/proposals/invite-teammate/` - worked example 4, the side menu app again: inviting a teammate by email over three screens in one design, with every optional part: the flow with its two refusal branches, the storyboard of sending, two guarantees drawn as their pins, and the position cue. The examples show markup, not the answer to a request.

## Every task ends with

What the row of the page folder hands back, item by item as `references/record.md`, "Every task ends with", lists it: a chosen design, a question waiting for the person, a refusal, or damage to report.
