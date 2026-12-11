/**
 * The publish table of references/record.md, "Publishing", as data: one case per cell the two skills share, no test
 * code. The test that reads it lays out a copy of the worked example (assets/proposals/team-tasks: r1 replaced after
 * feedback, r2 awaiting selection, CHOICE.selected.md the r2 record once selected) in the state a row names, writes the
 * column's temporary file, runs the check on it and, when it is allowed, publishes it with mv -f and reads the state of
 * the page folder again.
 *
 * A record recipe: `from` the record it starts from (`awaiting` r2/CHOICE.md, `selected` CHOICE.selected.md, `r1`
 * r1/CHOICE.md), `set` lines to replace (`- <label>: <value>`), `drop` lines to remove, `title` the heading line in place
 * of the record's own. `{look}` stands for the look file of the skill (survey.json, look.json). A record written into a revision other than r2 also gets that Revision
 * and the Replaces of the revision before it, unless `set` names them.
 *
 * A want:
 * - `allowed:<state>`: the check names no refusal; once published the page folder is in <state>;
 * - `refused`: a refusal that names the destination and the state now (`the record is <state>; `);
 * - `same-only`: refused as above, and the same bytes as the file there are allowed;
 * - `create-exists`: refused, the file being there already and never rewritten, and the same bytes allowed;
 * - `L`: refused, the destination being below the highest revision;
 * - `no-revision`: a record file with no revision folder to go into (in the page folder itself);
 * - `damaged-group`: refused, nothing being published over the record, the same bytes neither;
 * - `refused-status`: refused before the table, the Status of the record there or of the file naming no publication.
 */

export const USERS = 'the team lead only';
// The heading line of a record, which no field holds: a publication changes it so that its bytes differ from the record
// there without touching a field (a shown field changes only to repair a finding, a filled decision field never).
export const TITLE = '# Proposal record: Team tasks, published again';
const RECORDS = {
  declined: { from: 'awaiting', set: { Status: 'declined', "Person's words": '"Forget it."', 'Selected on': '2026-12-08' } },
  replacedFb: { from: 'awaiting', set: { Status: 'replaced', "Person's words": '"Show me the cards too."' } },
};
// A publication changes the heading line, so it differs from the record there unless the cell says so.
const changed = ({ from, set = {} }) => ({ from, set, title: TITLE });
export const DECLINED_MARK = '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n';
const DECLINED_OTHER = '# Declined\n\n- Date: 2026-12-09\n- Person\'s words: "No drawing, thanks."\n';

/** What each column publishes, and where: H the highest revision, L the one below it, page the page folder. */
export const COLUMNS = {
  awaiting: { file: 'CHOICE.md', into: 'H', record: changed({ from: 'awaiting' }) },
  selected: { file: 'CHOICE.md', into: 'H', record: changed({ from: 'selected' }) },
  'declined-rec': { file: 'CHOICE.md', into: 'H', record: changed(RECORDS.declined) },
  'replaced-fb': { file: 'CHOICE.md', into: 'H', record: changed(RECORDS.replacedFb) },
  // Into L, a record replaced but not by its Status alone: only replace-pending takes the Status-only one (below).
  'replaced-st': { file: 'CHOICE.md', into: 'L', record: changed({ from: 'r1' }) },
  'mark-declined': { file: 'declined.md', into: 'page', text: DECLINED_OTHER },
};

/** The layouts: each a list of steps from the worked example; `H` and `L` name its highest revision and the one below. */
export const LAYOUTS = {
  'no-record': { steps: [['rm', 'r1'], ['rm', 'r2']] },
  declined: { steps: [['rm', 'r1'], ['rm', 'r2'], ['text', 'declined.md', DECLINED_MARK]] },
  uncommitted: { steps: [['rm', 'r2/CHOICE.md']], H: 'r2', L: 'r1' },
  damaged: { steps: [['write', 'r2/CHOICE.md', { from: 'awaiting', set: { Revision: 'r9' } }]], H: 'r2', L: 'r1' },
  'page-missing': { steps: [['rm', 'r2/proposal.html']], H: 'r2', L: 'r1' },
  'replace-pending': { steps: [['write', 'r2/CHOICE.md', { from: 'selected' }], ['copy', 'r2', 'r3'], ['write', 'r3/CHOICE.md', { from: 'awaiting' }]], H: 'r3', L: 'r2' },
  'lineage-broken': { steps: [['write', 'r2/CHOICE.md', { from: 'selected', set: { Status: 'replaced' } }]], H: 'r2', L: 'r1' },
  'record-findings': { steps: [['write', 'r2/CHOICE.md', { from: 'awaiting', drop: ['Purpose'] }]], H: 'r2', L: 'r1' },
  'revision-declined': { steps: [['write', 'r2/CHOICE.md', RECORDS.declined]], H: 'r2', L: 'r1' },
  'page-findings-awaiting': { state: 'page-findings', steps: [['rm', 'r2/{look}']], H: 'r2', L: 'r1' },
  'page-findings-selected': { state: 'page-findings', steps: [['rm', 'r2/{look}'], ['write', 'r2/CHOICE.md', { from: 'selected' }]], H: 'r2', L: 'r1' },
  'page-findings-replaced': { state: 'page-findings', steps: [['rm', 'r2/{look}'], ['write', 'r2/CHOICE.md', RECORDS.replacedFb]], H: 'r2', L: 'r1' },
  selected: { steps: [['write', 'r2/CHOICE.md', { from: 'selected' }]], H: 'r2', L: 'r1' },
  awaiting: { steps: [], H: 'r2', L: 'r1' },
  replaced: { steps: [['write', 'r2/CHOICE.md', RECORDS.replacedFb]], H: 'r2', L: 'r1' },
};

const NO_REVISION = { awaiting: 'no-revision', selected: 'no-revision', 'declined-rec': 'no-revision', 'replaced-fb': 'no-revision', 'replaced-st': 'no-revision' };
const DAMAGED_GROUP = Object.fromEntries(Object.keys(COLUMNS).map((c) => [c, 'damaged-group']));

/**
 * The cells: layout, then column, then want. A want keyed by skill differs between them (149 has no refusal before r1);
 * `{ want, record }` publishes its own record. Beside a chosen revision neither skill takes declined.md.
 */
export const TABLE = {
  'no-record': { ...NO_REVISION, 'mark-declined': { 149: 'refused', 155: 'allowed:declined' } },
  declined: { ...NO_REVISION, 'mark-declined': 'create-exists' },
  uncommitted: { awaiting: 'allowed:awaiting', selected: 'refused', 'declined-rec': 'refused', 'replaced-fb': 'refused', 'replaced-st': 'L', 'mark-declined': 'refused' },
  damaged: DAMAGED_GROUP,
  'page-missing': DAMAGED_GROUP,
  // The cell of the replaced revision: its record by its Status alone (the column's other records are in CASES).
  'replace-pending': { awaiting: 'same-only', selected: 'refused', 'declined-rec': 'refused', 'replaced-fb': 'refused', 'replaced-st': { want: 'allowed:awaiting', record: { from: 'selected', set: { Status: 'replaced' } } }, 'mark-declined': 'refused' },
  'lineage-broken': DAMAGED_GROUP,
  'record-findings': { awaiting: 'allowed:awaiting', selected: 'allowed:selected', 'declined-rec': 'allowed:revision-declined', 'replaced-fb': 'allowed:replaced', 'replaced-st': 'L', 'mark-declined': 'refused' },
  'revision-declined': { awaiting: 'refused', selected: 'refused', 'declined-rec': 'same-only', 'replaced-fb': 'refused', 'replaced-st': 'L', 'mark-declined': 'refused' },
  'page-findings-awaiting': { awaiting: 'same-only', selected: 'allowed:page-findings', 'declined-rec': 'allowed:revision-declined', 'replaced-fb': 'allowed:page-findings', 'replaced-st': 'L', 'mark-declined': 'refused' },
  'page-findings-selected': { awaiting: 'refused', selected: 'same-only', 'declined-rec': 'refused', 'replaced-fb': 'refused', 'replaced-st': 'L', 'mark-declined': 'refused' },
  'page-findings-replaced': { awaiting: 'refused', selected: 'refused', 'declined-rec': 'refused', 'replaced-fb': 'refused', 'replaced-st': 'L', 'mark-declined': 'refused' },
  selected: { awaiting: 'refused', selected: 'same-only', 'declined-rec': 'refused', 'replaced-fb': 'refused', 'replaced-st': 'L', 'mark-declined': 'refused' },
  awaiting: { awaiting: 'same-only', selected: 'allowed:selected', 'declined-rec': 'allowed:revision-declined', 'replaced-fb': 'allowed:replaced', 'replaced-st': 'L', 'mark-declined': 'refused' },
  replaced: { awaiting: 'refused', selected: 'refused', 'declined-rec': 'refused', 'replaced-fb': 'refused', 'replaced-st': 'L', 'mark-declined': 'refused' },
};

/**
 * The cases beside the table: the replace-pending Status-only replacement, the repair rule in record-findings (an
 * empty decision field filled, a filled one changed, Recommended repaired as a field copied from the page, a Status
 * unknown, missing or mixed), and the fields of the shown revision (one changed without a finding, one with a finding
 * repaired, the choice-time fields filled with every shown field as it is). Each: a layout (a name above, or its own steps with the state they make), the file
 * published and the want, with `says` a part of the refusal.
 */
export const CASES = [
  { name: 'replace-pending: the Status and one more byte', layout: 'replace-pending', file: 'CHOICE.md', into: 'L', record: { from: 'selected', set: { Status: 'replaced', 'Requested changes': 'nonE' } }, want: 'refused', says: 'becomes replaced by its Status alone' },
  { name: 'replace-pending: a Status-only replacement of a revision the highest one does not replace', layout: 'replace-pending', file: 'CHOICE.md', into: 'r1', record: changed({ from: 'r1' }), want: 'refused', says: 'r1 is not the revision r3 replaces' },
  { name: 'record-findings: an empty decision field filled (asked again)', steps: [['write', 'r2/CHOICE.md', { from: 'selected', set: { 'Requested changes': '' } }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: { from: 'selected' }, want: 'allowed:selected' },
  { name: 'record-findings: a filled decision field changed', steps: [['write', 'r2/CHOICE.md', { from: 'selected', drop: ['Purpose'] }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: { from: 'selected', set: { 'Requested changes': 'the due date first' } }, want: 'refused', says: 'Requested changes is "none" there and would change: a filled decision field never changes' },
  { name: 'record-findings: a filled decision field kept, a finding of another field repaired', steps: [['write', 'r2/CHOICE.md', { from: 'selected', drop: ['Purpose'] }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: { from: 'selected' }, want: 'allowed:selected' },
  { name: 'record-findings: a wrong Recommended repaired, no decision field changed', steps: [['write', 'r2/CHOICE.md', { from: 'selected', set: { Recommended: 'a, the table' } }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: { from: 'selected' }, want: 'allowed:selected' },
  { name: 'record-findings: a wrong Recommended repaired, Chosen changed with it', steps: [['write', 'r2/CHOICE.md', { from: 'selected', set: { Recommended: 'a, the table' } }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: { from: 'selected', set: { Chosen: 'a' } }, want: 'refused', says: 'Chosen is "design" there and would change: a filled decision field never changes' },
  { name: 'awaiting: a shown field changed without a finding', layout: 'awaiting', file: 'CHOICE.md', into: 'H', record: { from: 'selected', set: { Users: USERS } }, want: 'refused', says: 'Users is "team members and the team lead" there and would change with no finding in it: a field of the shown revision changes only to repair a finding the check names in it' },
  { name: 'record-findings: a shown field with a finding repaired (Replaces)', steps: [['write', 'r2/CHOICE.md', { from: 'awaiting', set: { Replaces: 'none' } }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: { from: 'selected' }, want: 'allowed:selected' },
  { name: 'record-findings: a shown field with a finding repaired, another changed without one', steps: [['write', 'r2/CHOICE.md', { from: 'awaiting', set: { Replaces: 'none' } }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: { from: 'selected', set: { Users: USERS } }, want: 'refused', says: 'Users is "team members and the team lead" there and would change with no finding in it' },
  { name: 'awaiting: the choice-time fields filled, every shown field as it is', layout: 'awaiting', file: 'CHOICE.md', into: 'H', record: { from: 'selected' }, want: 'allowed:selected' },
  { name: 'record-findings: a Status that is unknown', steps: [['write', 'r2/CHOICE.md', { from: 'awaiting', set: { Status: 'pending' } }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: { from: 'awaiting' }, want: 'refused-status', says: "its record's Status is unknown; nothing is published over it: ask the person" },
  { name: 'record-findings: a Status that is missing', steps: [['write', 'r2/CHOICE.md', { from: 'awaiting', drop: ['Status'] }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: { from: 'awaiting' }, want: 'refused-status', says: "its record's Status is missing; nothing is published over it: ask the person" },
  { name: 'record-findings: awaiting selection with Chosen filled (mixed)', steps: [['write', 'r2/CHOICE.md', { from: 'awaiting', set: { Chosen: 'design' } }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: { from: 'awaiting' }, want: 'refused-status', says: "its record's Status is mixed with its decision fields; nothing is published over it: ask the person" },
  { name: 'record-findings: replaced with the leftovers of a choice (mixed)', steps: [['write', 'r2/CHOICE.md', { from: 'selected', set: { Status: 'replaced', Route: 'none yet' } }]], state: 'record-findings', H: 'r2', file: 'CHOICE.md', into: 'H', record: RECORDS.replacedFb, want: 'refused-status', says: "its record's Status is mixed with its decision fields" },
  { name: 'uncommitted: written r1, absent r2, an unfinished r3 naming r2 under Replaces', steps: [['copy', 'r2', 'r3'], ['rm', 'r2']], state: 'uncommitted', H: 'r3', file: 'CHOICE.md', into: 'H', record: { from: 'awaiting', set: { Replaces: 'r2' } }, want: 'refused', says: 'published, it would leave the record lineage-broken' },
  { name: 'uncommitted: a record of the unfinished highest revision that replaces the selected one before it', steps: [['write', 'r2/CHOICE.md', { from: 'selected' }], ['copy', 'r2', 'r3']], state: 'uncommitted', H: 'r3', file: 'CHOICE.md', into: 'H', record: { from: 'awaiting' }, want: 'allowed:replace-pending' },
  { name: 'a temporary record whose Status names no publication', layout: 'awaiting', file: 'CHOICE.md', into: 'H', record: { from: 'awaiting', set: { Status: 'pending' } }, want: 'refused-status', says: 'its Status "pending" names no publication (awaiting selection, selected, declined or replaced)' },
  // A Status named like an inherited property is a Status the table does not hold, refused like any other unknown one.
  ...['constructor', 'toString', '__proto__', 'hasOwnProperty'].map((status) => ({ name: `a temporary record whose Status is ${status}`, layout: 'awaiting', file: 'CHOICE.md', into: 'H', record: { from: 'awaiting', set: { Status: status } }, want: 'refused-status', says: `its Status "${status}" names no publication (awaiting selection, selected, declined or replaced)` })),
];
