# design-choice-page

An agent skill that answers a request to see a new or changed web page as options before it is built: it draws the page as one self-contained local HTML choice page, in the app's own look and the person's language, records the person's choice and checks the page. The record it keeps is what the project's own build starts from.

## Install

With the open agent skills CLI, by link:

```bash
npx skills add https://github.com/constructorfabric/gears-frontx-templates/tree/main/template-design-guardrails/skills/design-choice-page
```

That address is the one to use once this folder is on the main branch; any branch or commit works in its place.

From a checkout of the repository, local install:

```bash
npx skills add <path to this folder>
```

## What it needs

Node 20 or later, for the check script only. No packages, no install step of its own.

## The check

```bash
node "$S/scripts/check-proposal.mjs" <revision folder>
```

`S` is the skill's folder, set by the `S=` line in `references/propose.md`.

Exit 0 clean, 1 findings, 2 input error. The last line of a clean check reads `clean: 0 findings`.

## Files

- `references/` - the procedures: deciding on entry from the record, the look file, proposing the page, its parts, the drawing kit, recording the answer, revising.
- `templates/` - the page skeleton with its drawing kit, and the CHOICE.md record to copy.
- `scripts/` - `check-proposal.mjs`, the check, `link-guard.mjs`, its symbolic link rule, and `page-values.mjs`, the look grammar, the frame-look plan and what an inlined logo mark may carry.
- `assets/` - four worked examples in five revisions showing the markup of every step.
