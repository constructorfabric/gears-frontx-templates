# Proposal record: <page title>

The hand-off between the proposal and the project's own build (references/record.md). Fill every field before the page is shown; a field with nothing to say gets `none`. Until the person answers, every field under "Selection" and "Build hand-off" reads `none yet`. Check it with `scripts/check-proposal.mjs <revision-dir>`.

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
  - q-<n>: <the question as the page asks it, then in brackets the page's Touches note word for word, without "Touches:"; one line per open question, in the page's order>
- Ready answers:
  - q-<n>: <its ready answers word for word and in order as the answer block shows them, the suggested one marked "(suggested)"; separate them with ", "; one line per question>
- Decisions: <each choice the page draws, with its source and state: "<choice> (<the request | the look file | your feedback | our proposal>): <accepted | proposed | open q-n>"; separate with "; ">
- Reuses: <each reused solution with its entry in DESIGN-PATTERNS.md, or its kit components or composition and the screen that uses it when no entry exists, checked against the installed component docs. Then "New:" and each proposed solution with its kit components or composition, or a recorded kit gap. Include or link the choice record for choices with plausible alternatives, and any conflicts.>
- Optional parts: <for each of flow, storyboard, guarantees and position cue: "added" or "not added", then why, from its rule in references/page-parts.md; separated by semicolons>

Delete the Option lines with one design. With no open questions, write `- Open questions: none` and `- Ready answers: none` and delete the lines under them.

## Versions and survey

- Kit version: <the host app's UI kit version, or none>
- Template versions: <each applied template and its version, then "design-choice-page skill" and the version in this skill's front matter>
- Survey: <app name, navigation, screens with routes, services, theme id; from the look file>

## Selection

- Person's words: none yet
- Chosen: none yet
- Answers: none yet
- Requested changes: none yet
- Selected on: none yet

## Build hand-off

- Route: none yet
- Menu place: none yet
- Regions: none yet
- Blocks: none yet
- Data fields: none yet
- States to build: none yet
- Kit gaps: none yet
