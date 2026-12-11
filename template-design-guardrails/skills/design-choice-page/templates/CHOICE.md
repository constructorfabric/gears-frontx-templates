# Proposal record: <page title>

The hand-off between the proposal and the project's own build (references/record.md). Published whole before the page is shown: written to `.CHOICE.md.tmp` beside the page, checked, then renamed to CHOICE.md; every field filled, and a field with nothing to say gets `none`. Until the person answers, every field under "Selection" and "Build hand-off" reads `none yet`; a choice fills them all in one publication, and a refusal (Status `declined`) fills Person's words and Selected on, the date of the answer, and leaves the rest `none yet`. Check it with `node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>/.CHOICE.md.tmp"` before the rename and `node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>"` after it; `S` is the skill's folder and `R` the record folder, set by the `S=` and `R=` lines in references/propose.md, and `<page-id>` and `<revision>` name the record's page and revision.

## Revision

- Page id: <page-id, the folder name>
- Revision: <r1, r2, ...>
- Replaces: <none in r1; the previous revision, r1, r2, ...>
- Status: awaiting selection
- Created: <YYYY-MM-DD>
- Proposal: proposal.html

## Request

- Request: "<the request in the person's own words>"
- Purpose: <what the page is for>
- Users: <who uses it>
- Main task: <the one thing they do there>
- Assumptions: <each assumption; separate with "; ">
- Non-goals: <what the page does not do>

## Proposal

- Design: <one | options>
- Option a: <name>. Best for: <...>. Trade-off: <...>.
- Option b: <name>. Best for: <...>. Trade-off: <...>.
- Recommended: <option letter and the concrete reason | none (one design)>
- Open questions:
  - q-<n>: <the question as the page asks it, then in brackets the page's note on the part it touches word for word, without its label ("Touches:" in English), and no brackets when the page has no such note; one line per open question, in the page's order>
- Ready answers:
  - q-<n>: <its ready answers word for word and in order as the answer block shows them, the suggested one marked "(suggested)"; separate them with ", "; one line per question>
- Decisions: <each choice the page draws, with its source and state: "<choice> (<the request | the look file | your feedback | our proposal>): <accepted | proposed | open q-n>"; separate with "; ">
- Reuses: <each reused solution with its entry in DESIGN-PATTERNS.md when the project has one, or its kit components or composition and the screen that uses it when no entry exists, checked against the installed component docs. Then "New:" and each proposed solution with its kit components or composition, or a recorded kit gap. Include or link the choice record for choices with plausible alternatives, and any conflicts.>
- Optional parts: <for each of flow, storyboard, guarantees and position cue: "added" or "not added", then why, from its rule in references/page-parts.md; separated by semicolons>

Delete the Option lines with one design. With no open questions, write `- Open questions: none` and `- Ready answers: none` and delete the lines under them.

## Versions and survey

- UI library version: <the version of the UI library the host app uses, or none>
- Versions: <the skill's own version and any templates the project applies: each applied template and its version, then "design-choice-page skill" and the version in this skill's front matter>
- Survey: <app name, navigation, screens with routes, services, theme id, design files present; what step 1 of references/propose.md read>

## Selection

- Person's words: none yet
- Chosen: none yet
- Answers: none yet
- Requested changes: none yet
- Selected on: none yet

## Build hand-off

- Route: none yet
- Navigation place: none yet
- Regions: none yet
- Blocks: none yet
- Data fields: none yet
- States to build: none yet
- Kit gaps: none yet
