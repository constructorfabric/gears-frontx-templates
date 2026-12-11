# Proposal record: Team tasks

The hand-off between the proposal and the project's own build (references/record.md). Fill every field before the page is shown; a field with nothing to say gets `none`. Until the person answers, every field under "Selection" and "Build hand-off" reads `none yet`. Check it with `node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>/.CHOICE.md.tmp"` before the rename and `node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>"` after it; `S` is the skill's folder and `R` the record folder, set by the `S=` and `R=` lines in references/propose.md, and `<page-id>` and `<revision>` name the record's page and revision.

This file is the selected record of the `r2` folder beside it, kept apart so `r2/CHOICE.md` can show the record awaiting selection; it is checked as that folder's CHOICE.md.

## Revision

- Page id: team-tasks
- Revision: r2
- Replaces: r1
- Status: selected
- Created: 2026-11-20
- Proposal: proposal.html

## Request

- Request: "I need a page where the team sees all our tasks: who has what, what is late, and what is done."
- Purpose: one place where the team sees every task with its owner, status and due date, and opens a task's details
- Users: team members and the team lead
- Main task: find who has what and what is late
- Assumptions: everyone on the team sees every task; a task has a title, one assignee or none, a status, a due date or none, and a priority; the statuses are To do, In progress, In review and Done; up to about 100 open tasks
- Non-goals: comments, attachments and notifications; reports and charts; creating a task (New task opens the existing form)

## Proposal

- Design: one
- Recommended: none (one design: the table chosen on r1, due date first, Done behind a Show done switch, and the task details screen)
- Open questions:
  - q-1: Who may change a task's status: anyone, or only the assignee? (the Status select on Task details)
  - q-2: Is a tasks data service planned, or should one be agreed now? (Data it needs)
- Ready answers:
  - q-1: anyone on the team (suggested), only the assignee
  - q-2: mock data for now, agree the service later (suggested), agree the service now
- Decisions: the table layout (your feedback on r1): accepted; due date first (your feedback on r1): accepted; Done tasks behind a switch, off by default (your answer to q-2 on r1): accepted; who may change a status (our proposal): open q-1; a new tasks data request (the look file found none): open q-2
- Reuses: the page head with a title and one main button (Card, Button, as on Home); a table in a bordered card (Table in Card, as on Docs); status and overdue labels (Badge, as on Docs); the search field (Input, as on Docs). New: the counters, a row of Cards with one number and a label each (Card, as on Home) (drawn with the counters block); the status filter and the other filters (ToggleGroup, Select, in the kit, used by no screen yet) (drawn with the tabs block; the drawing kit has no toggle-group block); owner initials (Avatar, in the kit, used by no screen yet); the Show done switch (Switch, in the kit, used by no screen yet)
- Optional parts: flow: not added, two screens one row click apart and no decision, which the map shows; storyboard: not added, no screen changes through an interaction the states leave out; guarantees: not added, the page promises nothing with only, never, always or cannot; position cue: added, 12 sections after the head

## Versions and survey

- UI library version: none
- Versions: design-choice-page skill 0.1.0
- Survey: Team Hub, side menu; screens Home /home and Docs /docs; services AccountsApiService and DocsApiService, no tasks service; theme default, light; DESIGN.md present; full output in look.json

## Selection

- Person's words: "For the Team tasks proposal (page team-tasks, revision r2) I answer: build it as drawn. / My answers to the open questions: / 1. Anyone on the team may change a task's status, not only its assignee. / 2. No tasks data service is planned yet: the first version runs on mock data and the service is agreed later. / Changes: none"
- Chosen: design
- Answers: 1. anyone on the team may change a status (the suggested answer, sent by the person); 2. no tasks service yet: build on mock data, the service to be agreed later (the suggested answer, sent by the person)
- Requested changes: none
- Selected on: 2026-11-21

## Build hand-off

- Route: `/?screen=tasks`, a new screen of the app; the task details are its in-screen route `/?screen=tasks;route=<id>`, with a back path, not a second menu entry; search, filters and Show done kept in the address of the list
- Navigation place: third, after Home and Docs, label Tasks; the details screen has no menu entry
- Regions: list at 1440 and 768: page head, counters row, filter row (search, assignee and priority selects, Show done switch), status filter, table with Due first; list at 390: page head, the four counters in two rows, search, the status select instead of the toggle group with Show done beside it, list rows led by the due date instead of the table; details at 1440: back link, page head with Edit and Mark as done, description and activity on the left, the details card on the right; at 768 and 390 the details card moves above the description
- Blocks: page head = the title and one primary Button, as on Home; counters = a row of Cards with one number each, a click on one filters the list to it and a second click clears it; search = Input; filters = Select; Show done = Switch; status filter = ToggleGroup with a count Badge per choice, sketched with the tabs block; table block = kit Table inside a bordered Card, as on Docs; status and overdue = Badge; owner initials = Avatar; details fields = Field with Select and Input; activity = rows in a bordered Card
- Data fields: title, status, due date, priority, task id, description, activity, the creation date and the links from a task to its assignee and its creator: needs a new data request, to be agreed (mock data for now); assignee and creator names exist today in AccountsApiService; counts are counted in the page from the list
- States to build: loading (skeleton rows under the head and filters), empty (no tasks, New task), error (message and Try again), full, nothing matches (clear search and filters), task not found (link back to the list)
- Kit gaps: none
