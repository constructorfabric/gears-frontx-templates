/**
 * The cells of the publish table (references/record.md, "Publishing") that only this bundle has: the rows `skipped`,
 * `offered` and `surveyed` and the columns of offered.md and skipped.md, the marks of its offer flow (references/offer.md)
 * and the survey kept across the framing questions (references/propose.md, step 2). Data only,
 * read by publish.test.mjs beside publish-cases.mjs, in the same shapes.
 */

const OFFERED = '# Offered\n\n- Date: 2026-12-08\n- Offer: "Want to see the Tasks page drawn before it is built?"\n- Request: "Add a Tasks page."\n';
const SKIPPED = '# Skipped\n\n- Date: 2026-12-08\n- Request: "Rename the Docs button."\n- Reason: "the change is small"\n';

export const MARK_COLUMNS = {
  'mark-offered': { file: 'offered.md', into: 'page', text: OFFERED.replace('2026-12-08', '2026-12-09') },
  'mark-skipped': { file: 'skipped.md', into: 'page', text: SKIPPED.replace('2026-12-08', '2026-12-09') },
};

export const MARK_LAYOUTS = {
  skipped: { steps: [['rm', 'r1'], ['rm', 'r2'], ['text', 'skipped.md', SKIPPED]] },
  'skipped-offered': { state: 'skipped', steps: [['rm', 'r1'], ['rm', 'r2'], ['text', 'skipped.md', SKIPPED], ['text', 'offered.md', OFFERED]] },
  offered: { steps: [['rm', 'r1'], ['rm', 'r2'], ['text', 'offered.md', OFFERED]] },
  // r2 holding survey.json alone over the written r1.
  surveyed: { steps: [['rm', 'r2/CHOICE.md'], ['rm', 'r2/proposal.html']], H: 'r2', L: 'r1' },
};

const DRAW_FIRST = 'is not published there: its page is not drawn yet: draw proposal.html into that revision first; the folder then reads uncommitted, and its record, Status awaiting selection, is published from there';
const NO_REVISION = { awaiting: 'no-revision', selected: 'no-revision', 'declined-rec': 'no-revision', 'replaced-fb': 'no-revision', 'replaced-st': 'no-revision' };
const REFUSED = { 'mark-offered': 'refused', 'mark-skipped': 'refused' };
const DAMAGED_GROUP = { 'mark-offered': 'damaged-group', 'mark-skipped': 'damaged-group' };

/** The rows of this bundle's marks in full, and the two mark columns in every shared row. */
export const MARK_TABLE = {
  'no-record': { 'mark-offered': 'allowed:offered', 'mark-skipped': 'allowed:skipped' },
  declined: REFUSED,
  // A refusal of an offer beside the skip: only with the offer there (skipped-offered below).
  skipped: { ...NO_REVISION, 'mark-declined': 'refused', 'mark-offered': 'allowed:skipped', 'mark-skipped': 'allowed:skipped' },
  'skipped-offered': { 'mark-declined': 'allowed:declined', 'mark-offered': 'create-exists' },
  offered: { ...NO_REVISION, 'mark-declined': 'allowed:declined', 'mark-offered': 'create-exists', 'mark-skipped': 'refused' },
  uncommitted: REFUSED,
  // No page is drawn in r2 yet: every publication is refused, naming the way on (the page drawn first, the record
  // published from uncommitted); the revision below takes none either, by its position.
  surveyed: { ...Object.fromEntries(['awaiting', 'selected', 'declined-rec', 'replaced-fb', 'mark-declined', 'mark-offered', 'mark-skipped'].map((c) => [c, { want: 'refused', says: DRAW_FIRST }])), 'replaced-st': 'L' },
  damaged: DAMAGED_GROUP,
  'page-missing': DAMAGED_GROUP,
  'replace-pending': REFUSED,
  'lineage-broken': DAMAGED_GROUP,
  'record-findings': REFUSED,
  'revision-declined': REFUSED,
  'page-findings-awaiting': REFUSED,
  // After a choice no offer mark is written, only the latest skip (references/offer.md, "After a choice").
  'page-findings-selected': { 'mark-offered': 'refused', 'mark-skipped': 'allowed:page-findings' },
  'page-findings-replaced': REFUSED,
  selected: { 'mark-offered': 'refused', 'mark-skipped': 'allowed:selected' },
  awaiting: REFUSED,
  replaced: REFUSED,
};

/**
 * The cells the table leaves out on purpose, by row: publish.test.mjs checks every other cell of every row is given.
 * skipped-offered is the state skipped with an offer beside it: it holds only the two cells the offer changes (a decline
 * is allowed, a second offer exists already); every other column is the skipped row's.
 */
export const ABSENT_CELLS = {
  'skipped-offered': ['awaiting', 'selected', 'declined-rec', 'replaced-fb', 'replaced-st', 'mark-skipped'],
};
