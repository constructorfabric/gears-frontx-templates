/**
 * The record state model of the frontx-design-proposal skill (references/record.md, "Entering again") and the check of a
 * page folder in scripts/check-proposal.mjs:
 * - the entry state over every combination of the page folder's dimensions: the marks (offered.md, skipped.md,
 *   declined.md, each absent, whole or broken in one of four ways) before any revision, and the highest revision, its
 *   CHOICE.md, its page, the revision before it and its record state after one, against the test's own reference table;
 * - the table of references/record.md: its rows are the check's entry states, in order, and each request at hand has its
 *   own action;
 * - the publication of a record file or a mark through its temporary file, stopped at every boundary, and the recovery
 *   the rows give, which ends where it should;
 * - a record folder the check cannot read, the pair a stopped revise leaves, a refusal in a revision, the revise copy;
 * - the five bundle cases: a stopped copy of r<n> into r<n+1>, a record never checked after it was written, a selected
 *   revision with half a build hand-off, a revision replaced after it was selected, a refusal after r1 was shown;
 * - the bounds of the command's output and the target of a page folder check;
 * - the read status of each file (fileStatus), calendar dates, bounded finding lines and map thumbnails tied to their screen.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectLinear } from './linear-time.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
const check = await import(pathToFileURL(path.join(skill, 'scripts/check-proposal.mjs')).href);
const example = path.join(skill, 'assets/proposals/team-tasks');
const readText = (p) => readFileSync(p, 'utf8');
// The real path: a page folder reached through a link (macOS /var -> /private/var) is refused by the command.
const tmp = realpathSync(os.tmpdir());
const made = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
}, 60_000);
const fresh = (tag) => {
  const dir = path.join(tmp, `fx-record-${tag}-${Math.random().toString(36).slice(2)}`);
  made.push(dir);
  mkdirSync(dir, { recursive: true });
  return dir;
};

const NONE = 'none yet';
const SELECTION = ["Person's words", 'Chosen', 'Answers', 'Requested changes', 'Selected on', 'Route', 'Menu place', 'Regions', 'Blocks', 'Data fields', 'States to build', 'Kit gaps'];
const set = (text, label, value) => text.replace(new RegExp(`^- ${label}:.*$`, 'm'), `- ${label}: ${value}`);
const donor = readText(path.join(example, 'CHOICE.selected.md'));
/** A refusal recorded in a revision: the words and the answer date, every other selection and hand-off field "none yet". */
const refusal = (base, status) => set(set(set(base, 'Status', status), "Person's words", '"None of these, just build it."'), 'Selected on', '2026-12-08');
/** The record of the worked example's rN in a record state. */
const recordIn = (n, state) => {
  const base = SELECTION.reduce((t, l) => set(t, l, NONE), readText(path.join(example, `r${n}/CHOICE.md`)));
  const chosen = n === 1 ? 'a' : 'design';
  const full = set(SELECTION.reduce((t, l) => set(t, l, new RegExp(`^- ${l}: (.*)$`, 'm').exec(donor)[1]), base), 'Chosen', chosen);
  return {
    awaiting: set(base, 'Status', 'awaiting selection'),
    selected: set(full, 'Status', 'selected'),
    'replaced-from-feedback': set(set(set(base, 'Status', 'replaced'), "Person's words", '"Show me the cards too."'), 'Chosen', chosen),
    'replaced-from-selected': set(full, 'Status', 'replaced'),
    declined: refusal(base, 'declined'),
    'replaced-from-declined': refusal(base, 'replaced'),
    mixed: set(set(full, 'Status', 'selected'), 'Route', NONE),
    unknown: set(full, 'Status', 'pending'),
  }[state];
};
/** The marks of references/record.md, "Marks", whole. */
const MARK = {
  'offered.md': '# Offered\n\n- Date: 2026-12-08\n- Offer: "Want to see the Tasks page drawn before it is built?"\n- Request: "Add a Tasks page."\n',
  'declined.md': '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n',
  'skipped.md': '# Skipped\n\n- Date: 2026-12-08\n- Request: "Rename the Docs button."\n- Reason: "the change is small"\n',
};
const MARK_FILES = Object.keys(MARK);
/** A mark in one of its shapes: whole, or broken in one way. */
const markText = (name, shape) => ({
  whole: MARK[name],
  empty: '',
  'no-heading': MARK[name].split('\n').slice(2).join('\n'),
  'bad-date': MARK[name].replace('2026-12-08', 'today'),
  unquoted: MARK[name].replace(/: "([^"]*)"/, ': $1'),
}[shape]);
const run = (target) => {
  const lines = [];
  const code = check.main([target], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
  return { code, lines };
};
// The first 20 and the last 20 characters of a long name, as every echo of the check is bounded.
const ends = (s) => (s.length > 40 ? `${s.slice(0, 20)}...${s.slice(-20)}` : s);
/** The entry state of a page folder as the command prints it: its `state:` line, the line before the summary. */
const stateOf = (page) => {
  const { lines } = run(page);
  const line = lines.at(-2) ?? '';
  return line.startsWith('state: ') ? line.slice('state: '.length) : `no state line: ${lines.join(' | ')}`;
};
// Symbolic links need a privilege on Windows: those cases run elsewhere.
const canLink = process.platform !== 'win32';
const choice = (page, rev) => path.join(page, rev, 'CHOICE.md');
// A file with no read permission still reads for root, and Windows has no such mode: those cases run only where it holds.
const canDenyRead = process.platform !== 'win32' && process.getuid?.() !== 0;
// A revision name is greater than another when its digits are: the longer digit string, else the later text,
// the exact compare the checker holds (no Number, which rounds a suffix past 2**53 - 1).
const revHigher = (a, b) => { const x = a.slice(1), y = b.slice(1); return x.length !== y.length ? x.length > y.length : x > y; };

describe('the entry state of a page folder, over every state of its marks and its revisions', () => {
  // Laid out as a project, so a page id with no folder yet is read in .frontx/proposals.
  const root = path.join(fresh('entry'), '.frontx/proposals');
  // The dimensions: D1 page folder, D2 the marks (each of offered.md, skipped.md, declined.md absent, whole or broken),
  // D3 highest revision, D4 its CHOICE.md, D5 its page, D6 the revision before it and the Replaces of r2, D7 its record
  // state, D8 its check, D9 a gap below the highest revision. The marks decide only with no revision, so every combination of them is crossed with no
  // revision, and a sample of them with revisions. D6 is crossed with D8 only for an awaiting r2, the one record state
  // whose row (replace-pending) depends on the revision before it and on both checks.
  const SHAPES = ['absent', 'whole', 'empty', 'no-heading', 'bad-date', 'unquoted'];
  // template: a bare copy of templates/CHOICE.md; placeholder: a written record whose Revision keeps the template's.
  const D4 = ['absent', 'names-it', 'names-another', 'template', 'placeholder', 'not-a-file', 'over-cap'];
  const D6 = ['replaced', 'selected', 'declined', 'selected-invalid', 'declined-invalid', 'awaiting', 'unknown', 'mixed', 'unwritten', 'missing', 'not-a-file', 'over-cap', 'malformed', 'names-another'];
  const REPLACES = ['r1', 'r3', 'none', 'R1'];
  const D7 = ['awaiting', 'selected', 'declined', 'replaced-from-feedback', 'replaced-from-selected', 'replaced-from-declined', 'mixed', 'unknown'];
  const D8 = ['clean', 'record', 'page', 'both'];
  const allMarks = (shape) => Object.fromEntries(MARK_FILES.map((m) => [m, shape]));
  const NO_MARKS = allMarks('absent');
  const cases = [{ folder: false }];
  for (const offered of SHAPES) for (const skipped of SHAPES) for (const declined of SHAPES) cases.push({ folder: true, top: 0, marks: { 'offered.md': offered, 'skipped.md': skipped, 'declined.md': declined } });
  const revision = (c) => ({ folder: true, marks: NO_MARKS, d4: 'names-it', page: true, prev: null, rep: null, d8: 'clean', ...c });
  for (const d4 of D4) for (const page of [true, false]) for (const d7 of D7) for (const d8 of D8) {
    cases.push(revision({ top: 1, d4, page, d7, d8 }));
    cases.push(revision({ top: 2, d4, page, prev: 'replaced', rep: 'r1', d7, d8 }));
  }
  for (const prev of D6) for (const rep of REPLACES) for (const page of [true, false]) {
    if (prev === 'replaced' && rep === 'r1') continue;
    for (const d7 of D7) cases.push(revision({ top: 2, page, prev, rep, d7 }));
    for (const d8 of D8.slice(1)) cases.push(revision({ top: 2, page, prev, rep, d7: 'awaiting', d8 }));
  }
  // An unfinished r2 over every kind of r1: removed only above a written or absent r1, so a removal never cascades.
  for (const d4 of ['absent', 'template']) for (const prev of D6) if (prev !== 'replaced') cases.push(revision({ top: 2, d4, prev, rep: 'r1', d7: 'awaiting' }));
  // D9 a gap in the numbers: the same unfinished highest revision over every kind of the next lower folder that exists,
  // r1 below r3 (no r2), and r2 below r4 (no r3) with a replaced r1 under it.
  for (const [top, low] of [[3, 1], [4, 2]]) for (const d4 of ['absent', 'template']) for (const prev of D6) cases.push(revision({ top, low, d4, prev, rep: 'r1', d7: 'awaiting' }));
  // The marks once a revision exists: a sample, each with its twin without marks among the cases above.
  const SAMPLED = [
    [allMarks('whole'), { top: 1, d7: 'awaiting' }],
    [allMarks('whole'), { top: 1, d7: 'selected' }],
    [allMarks('empty'), { top: 1, d7: 'declined' }],
    [allMarks('no-heading'), { top: 1, d4: 'absent', d7: 'awaiting' }],
    [allMarks('unquoted'), { top: 1, d4: 'names-another', d7: 'awaiting' }],
    [allMarks('whole'), { top: 1, page: false, d7: 'selected' }],
    [{ 'offered.md': 'whole', 'skipped.md': 'unquoted', 'declined.md': 'empty' }, { top: 1, d7: 'selected', d8: 'record' }],
    [allMarks('whole'), { top: 2, prev: 'replaced', rep: 'r1', d7: 'awaiting' }],
    [allMarks('empty'), { top: 2, prev: 'selected', rep: 'r1', d7: 'awaiting' }],
    [allMarks('bad-date'), { top: 2, prev: 'replaced', rep: 'r1', d7: 'replaced-from-feedback', d8: 'page' }],
  ];
  for (const [marks, c] of SAMPLED) cases.push(revision({ ...c, marks }));
  const ANSWERED = ['selected', 'declined', 'selected-invalid', 'declined-invalid'];
  /** The test's own reference table: the rows of "Entering again" as ordered predicates over the dimensions. */
  const expected = (c) => {
    if (!c.folder) return 'no-record';
    if (!c.top) {
      const present = MARK_FILES.filter((m) => c.marks[m] !== 'absent');
      if (!present.length) return 'no-record';
      if (present.some((m) => c.marks[m] !== 'whole')) return 'damaged';
      if (present.includes('declined.md')) return 'declined';
      return present.includes('skipped.md') ? 'skipped' : 'offered';
    }
    // Rows 5 and 6: no CHOICE.md, or a bare copy of the template, over a revision that is written or absent; else row 7.
    // With survey.json alone (no CHOICE.md, no page) it is row 6, kept; otherwise row 5, removed.
    const WRITTEN = ['replaced', 'selected', 'declined', 'selected-invalid', 'declined-invalid', 'awaiting', 'unknown', 'mixed', 'missing'];
    if (['absent', 'template'].includes(c.d4)) return c.top >= 2 && !WRITTEN.includes(c.prev) ? 'damaged' : c.d4 === 'absent' && !c.page ? 'surveyed' : 'uncommitted';
    // Row 7: a CHOICE.md that cannot be read, or whose Revision names another revision or keeps the placeholder.
    if (c.d4 !== 'names-it') return 'damaged';
    // Row 7: the pair of row 9 (the successor names it under Replaces) with a finding in the revision before.
    const pair = c.top === 2 && c.rep === 'r1' && ANSWERED.includes(c.prev) && c.d7 === 'awaiting';
    if (pair && c.prev.endsWith('-invalid')) return 'damaged';
    // Row 7: the revision before the highest is damaged.
    if (c.top === 2 && ['not-a-file', 'over-cap', 'malformed', 'names-another'].includes(c.prev)) return 'damaged';
    if (!c.page) return 'page-missing';
    // Replaces "none" or no revision name in r2 is a finding of its own CHOICE.md (row 11), not a broken lineage.
    const recordFinding = ['record', 'both'].includes(c.d8) || ['mixed', 'unknown'].includes(c.d7) || (c.top === 2 && ['none', 'R1'].includes(c.rep));
    if (pair) return recordFinding ? 'record-findings' : 'replace-pending';
    // Row 10: a revision before that is neither replaced nor, named under Replaces, a record whose Status is missing,
    // unknown or mixed (row 11's way out, kept as damaged history).
    const history = ['unknown', 'mixed'].includes(c.prev) && c.rep === 'r1';
    if ((c.top === 2 && (c.rep === 'r3' || (c.prev !== 'replaced' && !history))) || ['replaced-from-selected', 'replaced-from-declined'].includes(c.d7)) return 'lineage-broken';
    if (recordFinding) return 'record-findings';
    if (c.d7 === 'declined') return 'revision-declined';
    if (c.d8 !== 'clean') return 'page-findings';
    return { awaiting: 'awaiting', selected: 'selected', 'replaced-from-feedback': 'replaced' }[c.d7];
  };
  // One page folder is changed from each combination to the next, only in the files that differ, and every file is
  // written once into a store and hard-linked from there.
  const DIR = '\u0000folder';
  const store = new Map();
  const stored = (text) => {
    if (!store.has(text)) {
      const kept = path.join(root, 'store', String(store.size));
      writeFileSync(kept, text);
      store.set(text, kept);
    }
    return store.get(text);
  };
  const memo = new Map();
  const once = (key, make) => (memo.has(key) ? memo.get(key) : memo.set(key, make()).get(key));
  // A page finding: the answer block names another revision than its folder.
  const pageOf = (n, bad) => once(`page ${n} ${bad}`, () => (bad ? readText(path.join(example, `r${n}/proposal.html`)).replace(`revision r${n})"`, 'revision r9)"') : readText(path.join(example, `r${n}/proposal.html`))));
  const surveyOf = (n) => once(`survey ${n}`, () => readText(path.join(example, `r${n}/survey.json`)));
  const OVER = `\n${'x'.repeat(256 * 1024)}\n`;
  const layout = (c) => {
    const want = new Map();
    for (const m of MARK_FILES) if (c.marks[m] !== 'absent') want.set(m, markText(m, c.marks[m]));
    if (!c.top) return want;
    // The next lower folder that exists: r<top-1>, or the one below a gap (D9).
    const low = c.low ?? c.top - 1;
    if (low === 2) want.set('r1', DIR).set('r1/proposal.html', pageOf(1, false)).set('r1/survey.json', surveyOf(1)).set('r1/CHOICE.md', once('r1 replaced', () => readText(path.join(example, 'r1/CHOICE.md'))));
    if (c.top >= 2 && c.prev !== 'missing') {
      const r = `r${low}`;
      want.set(r, DIR).set(`${r}/proposal.html`, pageOf(low, false)).set(`${r}/survey.json`, surveyOf(low));
      const replaced = low === 1 ? readText(path.join(example, 'r1/CHOICE.md')) : recordIn(low, 'replaced-from-feedback');
      // An invalid predecessor: its record has a field left empty, a finding of its own CHOICE.md.
      const r1 = () => ({
        replaced,
        'not-a-file': DIR,
        'over-cap': `${replaced}${OVER}`,
        malformed: set(replaced, 'Revision', `R${low}`),
        'names-another': set(replaced, 'Revision', low === 1 ? 'r2' : 'r1'),
      }[c.prev] ?? (c.prev.endsWith('-invalid') ? set(recordIn(low, c.prev.replace('-invalid', '')), 'Purpose', '') : recordIn(low, c.prev)));
      if (c.prev !== 'unwritten') want.set(`${r}/CHOICE.md`, once(`${r} ${c.prev}`, r1));
    }
    const top = `r${c.top}`;
    // The worked example has r1 and r2: a higher revision (D9) takes r2's files, which only an unfinished one holds.
    const src = Math.min(c.top, 2);
    want.set(top, DIR).set(`${top}/survey.json`, surveyOf(src));
    if (c.page) want.set(`${top}/proposal.html`, pageOf(src, ['page', 'both'].includes(c.d8)));
    const text = once(`text ${src} ${c.d7} ${c.d8} ${c.rep}`, () => {
      let t = recordIn(src, c.d7);
      if (['record', 'both'].includes(c.d8)) t = set(t, 'Purpose', '');
      return src === 2 ? set(t, 'Replaces', c.rep) : t;
    });
    const record = {
      'names-it': text,
      'names-another': once(`another ${text}`, () => set(text, 'Revision', c.top === 2 ? 'r1' : 'r2')),
      template: once('template', () => readText(path.join(skill, 'templates/CHOICE.md'))),
      placeholder: once(`placeholder ${text}`, () => set(text, 'Revision', PLACEHOLDER)),
      'not-a-file': DIR,
      'over-cap': once(`over ${text}`, () => `${text}${OVER}`),
    }[c.d4];
    if (record !== undefined) want.set(`${top}/CHOICE.md`, record);
    return want;
  };
  const page = path.join(root, 'team-tasks');
  const onDisk = new Map();
  const apply = (want) => {
    for (const rel of [...onDisk.keys()].sort((a, b) => b.length - a.length)) {
      if (want.get(rel) === onDisk.get(rel)) continue;
      rmSync(path.join(page, rel), { recursive: true, force: true });
      for (const k of [...onDisk.keys()]) if (k === rel || k.startsWith(`${rel}/`)) onDisk.delete(k);
    }
    for (const [rel, value] of [...want].sort((a, b) => a[0].length - b[0].length)) {
      if (onDisk.has(rel)) continue;
      if (value === DIR) mkdirSync(path.join(page, rel));
      else linkSync(stored(value), path.join(page, rel));
      onDisk.set(rel, value);
    }
  };
  const TEMPLATE_BYTES = readFileSync(path.join(skill, 'templates/CHOICE.md'));
  const PLACEHOLDER = /^- Revision: (.*)$/m.exec(TEMPLATE_BYTES.toString('utf8'))[1];
  // Read from the files on disk, not from the dimensions.
  const highest = () => readdirSync(page).filter((n) => /^r\d+$/.test(n)).sort((a, b) => (revHigher(a, b) ? -1 : revHigher(b, a) ? 1 : 0))[0];
  /** Whether the highest revision folder holds a CHOICE.md that is a regular file under its cap, reads, and is not byte for byte the template. */
  const readableRecord = () => {
    const top = highest();
    if (!top) return false;
    const file = path.join(page, top, 'CHOICE.md');
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size > check.CAPS['CHOICE.md']) return false;
    let bytes;
    try {
      bytes = readFileSync(file);
    } catch {
      return false;
    }
    return !bytes.equals(TEMPLATE_BYTES);
  };
  let results;
  beforeAll(() => {
    mkdirSync(path.join(root, 'store'), { recursive: true });
    const removing = removingRows();
    results = cases.map((c) => {
      if (!c.folder) return { c, state: stateOf(path.join(root, 'no-such-page')), readable: false };
      if (!existsSync(page)) mkdirSync(page);
      apply(layout(c));
      const { lines } = run(page);
      const line = lines.at(-2) ?? '';
      const state = line.startsWith('state: ') ? line.slice('state: '.length) : `no state line: ${lines.join(' | ')}`;
      const result = { c, state, readable: readableRecord() };
      if (removing.includes(state)) {
        // The folder the row removes is the one its findings name; the row is followed (the folder moved aside) and
        // the folder checked again, then put back.
        const top = highest();
        const named = lines.slice(0, -2).map((l) => l.slice(0, l.indexOf(': ')));
        const aside = path.join(root, 'aside');
        renameSync(path.join(page, top), aside);
        try {
          Object.assign(result, { top, named, after: stateOf(page) });
        } finally {
          renameSync(aside, path.join(page, top));
        }
      }
      return result;
    });
  }, 120_000);

  it('builds every record state it means to, and every mark shape it means to', () => {
    for (const n of [1, 2]) for (const state of D7) expect(check.recordState(recordIn(n, state)), `r${n} ${state}`).toBe(state);
    const dir = fresh('marks');
    for (const m of MARK_FILES) for (const shape of SHAPES.slice(1)) {
      writeFileSync(path.join(dir, m), markText(m, shape));
      expect(run(path.join(dir, m)).code, `${m} ${shape}`).toBe(shape === 'whole' ? 0 : 1);
    }
  });

  it('names exactly the row its reference table gives, for every combination, and reaches every row of the table', () => {
    expect(results.length).toBe(cases.length);
    const wrong = results.filter((r) => r.state !== expected(r.c)).map((r) => `${JSON.stringify(r.c)}: ${r.state}, expected ${expected(r.c)}`);
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(wrong.length).toBe(0);
    expect([...new Set(results.map((r) => r.state))].sort()).toEqual(tableRows().map((r) => r.name).sort());
  });

  it('gives a page folder with a revision the same row whatever its marks hold, unless a mark is no regular file', () => {
    const sampled = results.filter((r) => r.c.top && SAMPLED.some(([marks]) => r.c.marks === marks));
    expect(sampled).toHaveLength(SAMPLED.length);
    for (const { c, state } of sampled) {
      const twin = results.find((r) => r.c.top && r.c.marks === NO_MARKS && JSON.stringify({ ...r.c, marks: null }) === JSON.stringify({ ...c, marks: null }));
      expect(twin, JSON.stringify(c)).toBeDefined();
      expect(state, JSON.stringify(c)).toBe(twin.state);
    }
  });

  it('never leads a readable CHOICE.md, other than a bare copy of the template, to a row that removes a folder', () => {
    // That `uncommitted` is the only row whose action removes anything is proven on the table below.
    const kept = results.filter((r) => r.readable);
    for (const d4 of ['names-another', 'placeholder']) expect(kept.some((r) => r.c.d4 === d4), d4).toBe(true);
    const removing = removingRows();
    expect(kept.filter((r) => removing.includes(r.state)).map((r) => `${JSON.stringify(r.c)}: ${r.state}`)).toEqual([]);
  });

  it('names only the highest revision folder for removal, and the check after that removal removes nothing more', () => {
    const removed = results.filter((r) => r.after !== undefined);
    expect(removed.some((r) => r.top === 'r2')).toBe(true);
    // Across a gap too (D9): the highest goes over a written folder below the gap, never over an unwritten one.
    expect(removed.some((r) => r.c.low === 1 && r.top === 'r3')).toBe(true);
    expect(removed.some((r) => r.c.low === 2 && r.top === 'r4')).toBe(true);
    const removing = removingRows();
    const wrong = removed.filter((r) => r.named.length !== 1 || r.named[0] !== r.top || removing.includes(r.after));
    expect(wrong.map((r) => `${JSON.stringify(r.c)}: ${r.named.join(', ')} named, ${r.top} highest, then ${r.after}`)).toEqual([]);
  });
});

/** The rows of the table in references/record.md, "Entering again": number, name, and the [request, action] pairs. */
const tableRows = () => {
  const section = readText(path.join(skill, 'references/record.md')).split('\n## Entering again\n')[1].split('\n## ')[0];
  const rows = [];
  for (const line of section.split('\n').filter((l) => /^\| *\d* *\| /.test(l))) {
    const cells = line.split('|').slice(1, -1).map((x) => x.trim());
    if (cells[0]) rows.push({ number: cells[0], name: /^`([a-z-]+)`$/.exec(cells[1])?.[1], pairs: [] });
    rows.at(-1).pairs.push([cells[3], cells[4]]);
  }
  return rows;
};
/** What an action does: what it rules out ("never draw it again", "no redraw") and what it tells the person are no action. */
const doesOf = (action) => action.replace(/\bnever [^;.]*|\bno redraw\b|\btell the person [^;.]*/gi, '');
/** The names of the rows whose action removes anything. */
const removingRows = () => tableRows().filter((r) => r.pairs.some(([, a]) => /\bremove/i.test(doesOf(a)))).map((r) => r.name);

describe('the table of references/record.md, "Entering again"', () => {
  // That the names are the check's states, every one reached, is proven over the matrix of page folders above.
  it('numbers its rows from 1, in order, each named by one state of its own', () => {
    const rows = tableRows();
    expect(rows.map((r) => r.number)).toEqual(rows.map((_, i) => String(i + 1)));
    expect(rows.map((r) => r.name).every((n) => /^[a-z]+(?:-[a-z]+)*$/.test(n ?? ''))).toBe(true);
    expect(new Set(rows.map((r) => r.name)).size).toBe(rows.length);
  });

  it('names the bundle\'s own rows, and the build hand-off rows, by number and name', () => {
    const record = readText(path.join(skill, 'references/record.md'));
    const rows = tableRows();
    const named = /^Rows (\d+), (\d+) and (\d+) \(`([a-z-]+)` with its "no new offer", `([a-z-]+)`, `([a-z-]+)`\) and the build hand-off of rows (\d+), (\d+) and (\d+) are this bundle's own/m.exec(record);
    expect(named).not.toBeNull();
    const [, a, b, c, na, nb, nc, d, e, f] = named;
    expect([a, b, c].map((n) => rows[n - 1].name)).toEqual([na, nb, nc]);
    expect([na, nb, nc]).toEqual(['declined', 'skipped', 'offered']);
    expect([d, e, f].map((n) => rows[n - 1].name)).toEqual(['page-findings', 'selected', 'awaiting']);
  });

  // surveyed removes its folder only on an explicit refusal or wish to build now: no page was drawn in it.
  it('removes a folder only in the uncommitted and surveyed rows, and never changes a page in any row', () => {
    expect(removingRows()).toEqual(['uncommitted', 'surveyed']);
    for (const { name, pairs } of tableRows()) {
      for (const [, action] of pairs) expect(doesOf(action), name).not.toMatch(/\b(?:redraw|draw it again|edit (?:the|its|this) page|change (?:the|its|this) page)\b/i);
    }
  });

  it('publishes a mark only in the rows of an offer, a refusal of it and a skip (D9 with the marks)', () => {
    const publishes = (action) => [...action.matchAll(/\bpublish `((?:offered|declined|skipped)\.md)`/gi)].map((m) => m[1]);
    const where = tableRows().flatMap(({ name, pairs }) => pairs.flatMap(([request, action]) => publishes(action).map((mark) => `${name}: ${mark}: ${request}`)));
    expect(where).toEqual([
      'no-record: skipped.md: the person already gave the design, or the change is small',
      'no-record: offered.md: anything else',
      'offered: declined.md: a refusal, or a wish to build at once (a reply that continues the pending build request declines the offer by omission)',
      'selected: skipped.md: a small change to the page already built (a fix, one more field, a text change)',
      // After a choice a refused suggestion is the latest skip; no offer or decline mark is written there.
      'selected: skipped.md: a substantial new design request',
    ]);
  });

  it('keeps the entry prose of the other files on the check of the page folder and its publication', () => {
    const read = (rel) => readText(path.join(skill, rel)).replace(/\s+/g, ' ');
    const CHECK = 'node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>"';
    // propose.md, step 0: the check of the page folder and its state line decide first; the page id is never a revision name.
    const propose = read('references/propose.md');
    expect(propose).toContain(CHECK);
    expect(propose).toContain('Every entry checks the page\'s folder first and acts on the row its `state:` line names');
    expect(propose).toContain('never shaped like a revision (`r1`, `r12`)');
    // propose.md, step 7, and the template: CHOICE.md is published whole through its temporary file, never filled in place.
    expect(propose).toContain('its only finding must be `CHOICE.md: [record] missing`');
    expect(propose).toContain('written whole to `.CHOICE.md.tmp`, checked, renamed');
    expect(read('templates/CHOICE.md')).toContain('written to `.CHOICE.md.tmp` beside the page, checked, then renamed to CHOICE.md');
    // SKILL.md points at the check's state line and at the list of hand-backs instead of restating them.
    const skillText = read('SKILL.md');
    expect(skillText).toContain('`scripts/check-proposal.mjs` on it prints `state: <name>`');
    expect(skillText.split('## Every task ends with')[1]).toContain('`references/record.md`, "Every task ends with"');
    // The record and revise.md say the same of a replaced chosen page and of the copy.
    const record = read('references/record.md');
    expect(record).toContain('`references/revise.md` copies every file of `r<n>` into `r<n+1>` but CHOICE.md');
    expect(record).toContain('only the highest is removed this way');
    expect(read('references/revise.md')).toContain('CHOICE.md is never copied');
  });

  it('pairs each reply (D9) with its own action: refusal, choice, feedback first, new revision first, a mark, keep this page', () => {
    const REFUSE = '"Record a refusal" below';
    const ANSWER = '"Record the answer" below';
    const FEEDBACK_FIRST = '`references/revise.md`, the feedback recorded first.';
    const NEW_FIRST = '`references/revise.md`, the new revision published first';
    const ASK = 'ask one short question that settles the choice';
    const want = {
      'no-record': {
        'the person asked to see the page, or options for it, before it is built': 'Take the step at once ("Asked for", `references/offer.md`): `references/propose.md`, `r1`.',
        'a page an applied template writes while it is applied': 'No step and no offer',
        'an explicit refusal, or an explicit wish to build now, after the framing questions of an `r1` taken at once, whose folder row 6 removed': 'Hand the build back with no choice and no mark',
        'the person already gave the design, or the change is small': 'Publish `skipped.md`',
        'anything else': 'publish `offered.md` into each page folder the offer line covers and end the turn; build nothing.',
      },
      declined: {
        'the person asks to see the page drawn': 'Start `r1`: `references/propose.md`.',
        'a request other than the one the Request of `declined.md` quotes': 'judged afresh by `references/offer.md`, as row 1, with no mark published',
        'anything else': 'Hand the build back with no choice and no new offer',
      },
      skipped: {
        'the pending request `skipped.md` records': 'Hand the build back with no choice and no new offer',
        'the person asks to see the page drawn': 'Start `r1`: `references/propose.md`.',
        'anything else': 'as row 4 when an `offered.md` lies beside it, else as row 1',
      },
      offered: {
        'a reply that accepts, or asks to see the page drawn': 'Take the step: `references/propose.md`, `r1`',
        'a refusal, or a wish to build at once (a reply that continues the pending build request declines the offer by omission)': 'Publish `declined.md` into each page folder the offer line covered',
        'silence, or an unrelated request': 'build nothing, offer nothing again',
      },
      surveyed: {
        'a reply that answers the framing questions': 'Keep the folder and do not run the survey again',
        'an explicit refusal, or an explicit wish to build now': 'Remove the folder (its page was never drawn or shown, so nothing is lost) and check again',
        'anything else, or none': 'Draw nothing on a guess',
      },
      'revision-declined': {
        'a request to see a design again': NEW_FIRST,
        "a request other than the one the revision's Request quotes": 'judged afresh by `references/offer.md`, "After a choice", with no mark published',
        'anything else': 'Hand back no chosen design, with the revision folder and the recorded refusal',
      },
      'page-findings': {
        'Status selected: none, or the same pending build': 'Hand that revision folder back to the build (`references/build.md`, "Hand-off") and name the findings; ask nothing.',
        'Status selected: anything else': 'As row 14.',
        'Status replaced: any': 'As row 16, and name the findings.',
        'a reply that carries a choice': ANSWER,
        'an explicit refusal': `${REFUSE}; check again.`,
        'keep this page': 'Ask the one short question that settles the choice, as row 15 does.',
        'a request to see changes before choosing': FEEDBACK_FIRST,
        'a reply that is not a choice, or none': 'keep this page and choose, or draw the next revision',
      },
      selected: {
        'the same pending build, on any later entry, also right after the hand-off': 'hand that revision folder back at once',
        'the build was started on the choice and stopped before it finished': 'no new proposal, no redraw',
        'the request the latest `skipped.md` records': 'The skip stands: no new suggestion to draw it',
        'a small change to the page already built (a fix, one more field, a text change)': 'publish `skipped.md` for that request',
        'a substantial new design request': NEW_FIRST,
      },
      awaiting: {
        'a reply that carries a choice (it often comes with the request to build, as a text copied from the page\'s answer block or in the person\'s own words)': ANSWER,
        'an explicit refusal': `${REFUSE}; check again.`,
        'a request to see changes before choosing': FEEDBACK_FIRST,
        'a reply that is not a choice, a request to build with no answer, or none': ASK,
      },
    };
    const others = { [REFUSE]: 'a refusal', [ANSWER]: 'an answer', [FEEDBACK_FIRST]: 'feedback first', [NEW_FIRST]: 'new revision first' };
    for (const { name, pairs } of tableRows()) {
      if (!want[name]) {
        expect(pairs.map(([request]) => request), name).toEqual(['any']);
        continue;
      }
      expect(pairs.map(([request]) => request), name).toEqual(Object.keys(want[name]));
      for (const [request, action] of pairs) {
        const part = want[name][request];
        expect(action, `${name}: ${request}`).toContain(part);
        for (const [mark, kind] of Object.entries(others)) if (!part.includes(mark)) expect(action, `${name}: ${request} is not ${kind}`).not.toContain(mark);
      }
    }
  });
});

describe('the publication of a record and a mark, and a record folder the check cannot read', () => {
  /** A copy of the team-tasks page folder (r1 replaced after feedback, r2 awaiting selection), or of a part of it. */
  const copyOf = () => {
    // Laid out as a project: <root>/.frontx/proposals/team-tasks, so the commands of the references run from <root>.
    const page = path.join(fresh('pub'), '.frontx/proposals/team-tasks');
    cpSync(example, page, { recursive: true });
    rmSync(path.join(page, 'CHOICE.selected.md'));
    return page;
  };

  // In this skill a page folder lies in .frontx/proposals: a mark in a page folder named by a page
  // id elsewhere is refused, and every mark name is.
  // Each mark of this skill names a label on more than one line.
  it('names a label that stands on more than one line in offered.md and skipped.md', () => {
    const dir = fresh('twice');
    const cases = [
      ['offered.md', MARK['offered.md'].replace('- Request:', '- Offer: "Shall I draw it?"\n- Request:'), 'Offer'],
      ['skipped.md', `${MARK['skipped.md']}- Reason: "refused"\n`, 'Reason'],
      ['skipped.md', `${MARK['skipped.md']}- Person's words: "no"\n- Person's words: "yes"\n`, "Person's words"],
    ];
    for (const [name, text, label] of cases) {
      writeFileSync(path.join(dir, name), text);
      expect(run(path.join(dir, name)).lines, label).toContain(`${name}: [record] "- ${label}:" stands on more than one line; write it once`);
    }
  });

  it('refuses to publish a mark into a page folder outside .frontx/proposals', () => {
    const page = path.join(fresh('pub'), 'loose/team-tasks');
    mkdirSync(page, { recursive: true });
    for (const m of MARK_FILES) {
      writeFileSync(path.join(page, `.${m}.tmp`), MARK[m]);
      expect(run(path.join(page, `.${m}.tmp`)), m).toEqual({ code: 1, lines: [
        `${m}: [record] team-tasks: not in .frontx/proposals; a mark is published only into a page folder there (.frontx/proposals/<page-id>)`,
        '1 finding(s)',
      ] });
    }
  });

  it('ignores a temporary record file or mark on entry and in a folder check, and checks one when it is named', () => {
    const page = copyOf();
    const half = (text) => text.slice(0, Math.floor(text.length / 2));
    writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), half(recordIn(2, 'selected')));
    for (const m of MARK_FILES) writeFileSync(path.join(page, `.${m}.tmp`), half(MARK[m]));
    expect(stateOf(page)).toBe('awaiting');
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual([]);
    expect(run(page)).toEqual({ code: 0, lines: ['state: awaiting', 'clean: 0 findings'] });
    const partial = run(path.join(page, 'r2/.CHOICE.md.tmp'));
    expect(partial.code).toBe(1);
    expect(partial.lines.slice(0, -1).every((l) => l.startsWith('CHOICE.md: '))).toBe(true);
    writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), recordIn(2, 'selected'));
    expect(run(path.join(page, 'r2/.CHOICE.md.tmp'))).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    // A mark is weighed by the state of its page folder first: beside a revision awaiting selection none is published.
    for (const m of MARK_FILES) expect(run(path.join(page, `.${m}.tmp`)).lines[0], m).toMatch(new RegExp(`^${m.replace('.', '\\.')}: \\[record\\] team-tasks: the record is awaiting; `));
    // With no revision, the temporary marks are still no marks: the folder has no record.
    rmSync(path.join(page, 'r1'), { recursive: true });
    rmSync(path.join(page, 'r2'), { recursive: true });
    expect(stateOf(page)).toBe('no-record');
    // There a mark the publish table allows is checked when named: half of one is refused, the whole one is clean.
    for (const m of ['offered.md', 'skipped.md']) {
      const temp = path.join(page, `.${m}.tmp`);
      expect(run(temp).code, m).toBe(1);
      writeFileSync(temp, MARK[m]);
      expect(run(temp), m).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    }
  });

  it('names a mark that is not whole: its heading, its date, its quoted lines; the folder is damaged', () => {
    const page = copyOf();
    rmSync(path.join(page, 'r1'), { recursive: true });
    rmSync(path.join(page, 'r2'), { recursive: true });
    const mark = path.join(page, 'declined.md');
    const QUOTE = 'declined.md: [record] "- Person\'s words:" is missing or not quoted word for word, in double quotes';
    for (const [text, want] of [
      [MARK['declined.md'], []],
      ['', ['declined.md: [record] does not start with the heading "# Declined"', 'declined.md: [record] "- Date: <YYYY-MM-DD>" is missing or not a date', QUOTE]],
      [MARK['declined.md'].replace('2026-12-08', '8.12.2026'), ['declined.md: [record] "- Date: <YYYY-MM-DD>" is missing or not a date']],
      [MARK['declined.md'].replace('"Forget it."', '" "'), [QUOTE]],
    ]) {
      writeFileSync(mark, text);
      expect(run(mark).lines.slice(0, -1), JSON.stringify(text)).toEqual(want);
      expect(stateOf(page), JSON.stringify(text)).toBe(want.length ? 'damaged' : 'declined');
    }
    writeFileSync(mark, '# Declined\n');
    expect(run(page)).toEqual({ code: 1, lines: ['declined.md: [record] "- Date: <YYYY-MM-DD>" is missing or not a date', QUOTE, 'state: damaged', '2 finding(s)'] });
    // A whole declined.md beside a broken offered.md: still damaged, never read as the refusal.
    writeFileSync(mark, MARK['declined.md']);
    writeFileSync(path.join(page, 'offered.md'), '# Offered\n');
    expect(stateOf(page)).toBe('damaged');
    rmSync(path.join(page, 'offered.md'));
    rmSync(mark);
    mkdirSync(mark);
    expect(run(page).lines).toEqual(['declined.md: [record] not a regular file', 'state: damaged', '1 finding(s)']);
  });

  it('repairs any CHOICE.md finding first, before a survey.json finding beside it', () => {
    const page = copyOf();
    writeFileSync(path.join(page, 'r2/survey.json'), '{');
    expect(stateOf(page)).toBe('page-findings');
    writeFileSync(choice(page, 'r2'), set(readText(choice(page, 'r2')), 'Purpose', ''));
    expect(stateOf(page)).toBe('record-findings');
    writeFileSync(choice(page, 'r2'), recordIn(2, 'selected'));
    expect(stateOf(page)).toBe('page-findings');
  });

  it.skipIf(!canDenyRead)('names the folder damaged when a file of its highest revision has no read permission', () => {
    const page = copyOf();
    for (const rel of ['r2/CHOICE.md', 'r2/proposal.html', 'r2/survey.json']) {
      const file = path.join(page, rel);
      chmodSync(file, 0o000);
      try {
        expect(stateOf(page), rel).toBe('damaged');
        expect(run(page).lines.slice(-2), rel).toEqual(['state: damaged', '1 finding(s)']);
      } finally {
        chmodSync(file, 0o644);
      }
    }
    expect(stateOf(page)).toBe('awaiting');
  });

  it.skipIf(!canDenyRead)('names the folder damaged when a revision folder cannot be searched, and never reads it unfinished', () => {
    const page = copyOf();
    const r2 = path.join(page, 'r2');
    chmodSync(r2, 0o000);
    try {
      expect(stateOf(page)).toBe('damaged');
      expect(run(page)).toEqual({ code: 1, lines: ['r2/CHOICE.md: [record] cannot be looked up (EACCES); the record is kept and reported, never removed', 'state: damaged', '1 finding(s)'] });
    } finally {
      chmodSync(r2, 0o755);
    }
    expect(readText(choice(page, 'r2'))).toBe(readText(path.join(example, 'r2/CHOICE.md')));
    const r1 = path.join(page, 'r1');
    chmodSync(r1, 0o000);
    try {
      expect(stateOf(page)).toBe('damaged');
    } finally {
      chmodSync(r1, 0o755);
    }
    // A page folder that cannot be read.
    chmodSync(page, 0o000);
    try {
      expect(stateOf(page)).toBe('damaged');
    } finally {
      chmodSync(page, 0o755);
    }
  });

  it.skipIf(!canLink)('names the folder damaged when a file of its highest revision cannot be read, and never removes it', () => {
    const page = copyOf();
    const file = choice(page, 'r2');
    renameSync(path.join(page, 'r2/survey.json'), path.join(page, 'survey.away'));
    mkdirSync(path.join(page, 'r2/survey.json'));
    expect(stateOf(page)).toBe('damaged');
    rmSync(path.join(page, 'r2/survey.json'), { recursive: true });
    renameSync(path.join(page, 'survey.away'), path.join(page, 'r2/survey.json'));
    symlinkSync(path.join(example, 'r2/CHOICE.md'), path.join(page, 'r2/CHOICE.link'));
    rmSync(file);
    renameSync(path.join(page, 'r2/CHOICE.link'), file);
    expect(stateOf(page)).toBe('damaged');
    expect(existsSync(path.join(page, 'r2'))).toBe(true);
  });

  it('removes only a bare copy of the template: a Revision missing, empty, the placeholder in a written record, naming another revision or no revision name is damaged and kept', () => {
    const page = copyOf();
    const file = choice(page, 'r2');
    const written = readText(file);
    const placeholder = /^- Revision: (.*)$/m.exec(readText(path.join(skill, 'templates/CHOICE.md')))[1];
    for (const [revision, want] of [['r1', 'damaged'], ['r3', 'damaged'], [placeholder, 'damaged'], ['', 'damaged'], ['R2', 'damaged'], ['r2 (draft)', 'damaged'], [null, 'damaged']]) {
      writeFileSync(file, revision === null ? written.replace(/^- Revision:.*\n/m, '') : set(written, 'Revision', revision));
      expect(stateOf(page), String(revision)).toBe(want);
    }
    expect(run(page).lines).toEqual(['r2/CHOICE.md: [record] has no "- Revision:" line; the record is kept and reported, never removed', 'state: damaged', '1 finding(s)']);
    // A Revision naming another revision is no copy (revise.md never copies CHOICE.md): kept and reported, never removed.
    writeFileSync(file, set(written, 'Revision', 'r1'));
    expect(run(page).lines).toEqual(['r2/CHOICE.md: [record] names Revision "r1", another revision; the record is kept and reported, never removed', 'state: damaged', '1 finding(s)']);
    expect(readText(file)).toBe(set(written, 'Revision', 'r1'));
    // A written record that keeps the placeholder Revision: kept, never called missing.
    writeFileSync(file, set(written, 'Revision', placeholder));
    expect(run(page).lines).toEqual(['r2/CHOICE.md: [record] keeps the template\'s placeholder Revision but differs from templates/CHOICE.md; the record is kept and reported, never removed', 'state: damaged', '1 finding(s)']);
    expect(readText(file)).toBe(set(written, 'Revision', placeholder));
    // The copy an earlier revise step left (cp -R r1 r2, stopped before rm r2/CHOICE.md): r1's record, byte for byte.
    cpSync(choice(page, 'r1'), file);
    expect(run(page).lines).toEqual(['r2/CHOICE.md: [record] names Revision "r1", another revision; the record is kept and reported, never removed', 'state: damaged', '1 finding(s)']);
    expect(readFileSync(file).equals(readFileSync(choice(page, 'r1')))).toBe(true);
    // The revision before the highest, damaged the same way, is damaged too: never read as an unwritten revision.
    writeFileSync(file, written);
    writeFileSync(choice(page, 'r1'), set(readText(choice(page, 'r1')), 'Revision', 'R1'));
    expect(run(page).lines).toEqual(['r1/CHOICE.md: [record] names Revision "R1", no revision folder name; the record is kept and reported, never removed', 'state: damaged', '1 finding(s)']);
  });

  it('compares revision numbers exactly: r10000000000000000 is the highest beside r9999999999999999, and no folder is named for removal', () => {
    // The suffixes past 2**53 - 1 read as one Number (r9999999999999999 rounds up to r10000000000000000),
    // and the wrong folder then read as the highest: an unwritten one, named for removal.
    const page = copyOf();
    const top = path.join(page, 'r10000000000000000');
    mkdirSync(top, { recursive: true });
    for (const f of ['proposal.html', 'survey.json']) writeFileSync(path.join(top, f), readText(path.join(example, 'r2', f)));
    writeFileSync(choice(page, 'r10000000000000000'), set(set(readText(choice(page, 'r2')), 'Revision', 'r10000000000000000'), 'Replaces', 'r9999999999999999'));
    mkdirSync(path.join(page, 'r9999999999999999'), { recursive: true });
    cpSync(path.join(example, 'r2/proposal.html'), path.join(page, 'r9999999999999999/proposal.html'));
    cpSync(path.join(example, 'r2/survey.json'), path.join(page, 'r9999999999999999/survey.json'));
    const out = run(page);
    // The written r10000000000000000 is the highest: its record stands, and the unwritten r9999999999999999
    // beside it breaks the lineage (row 10), naming no folder for removal.
    expect(out.lines).not.toContain('state: uncommitted');
    expect(out.lines.some((l) => l.includes('removed before the record is read again'))).toBe(false);
    expect(out.lines).toContain('state: lineage-broken');
    expect(out.lines.some((l) => l.startsWith('r10000000000000000/CHOICE.md: [record] Replaces "r9999999999999999", and r9999999999999999 beside it is no written revision'))).toBe(true);
    // The record of the big revision checks alone, its Replaces naming the revision one below it exactly.
    expect(check.checkTarget(top).filter((f) => f.startsWith('CHOICE.md: [record] Replaces'))).toEqual([]);
  });

  it('keeps a readable record that is not a byte copy of the template in its normal state, and names a wrong or placeholder Revision or a record it cannot read damaged', () => {
    const page = copyOf();
    const file = choice(page, 'r2');
    // A written record with every field whole keeps its row: awaiting, not damaged.
    expect(stateOf(page)).toBe('awaiting');
    // A wrong Revision and the placeholder are the damage there is; the record is kept either way.
    writeFileSync(file, set(readText(file), 'Revision', 'r1'));
    expect(stateOf(page)).toBe('damaged');
    expect(existsSync(file)).toBe(true);
    writeFileSync(file, set(readText(file), 'Revision', /^- Revision: (.*)$/m.exec(readText(path.join(skill, 'templates/CHOICE.md')))[1]));
    expect(stateOf(page)).toBe('damaged');
    expect(existsSync(file)).toBe(true);
    // A record the check cannot read (over the cap) is damaged too, also kept: never published again.
    writeFileSync(file, `${readText(file)}\n${'x'.repeat(256 * 1024)}\n`);
    expect(stateOf(page)).toBe('damaged');
    expect(existsSync(file)).toBe(true);
  });

  it.skipIf(!canLink)('reads only an rN folder as a revision: r01 is ignored, a file or a link named r3 is damaged', () => {
    const page = copyOf();
    // r10 after r9, never the text order, is proven in proposal-scripts.test.mjs through the lookup of build.md.
    // r01 and r0 are no revision names: never read as revisions, so the row stays the one of r2, but each is named.
    const misnamed = (n) => `${n}: [record] shaped like a revision but no revision name (r1, r2, ..., no leading zero, never r0): it is not read as a revision, and nothing in it is checked`;
    mkdirSync(path.join(page, 'r01'));
    mkdirSync(path.join(page, 'r0'));
    expect(run(page)).toEqual({ code: 1, lines: [misnamed('r0'), misnamed('r01'), 'state: awaiting', '2 finding(s)'] });
    rmSync(path.join(page, 'r0'), { recursive: true });
    // A file r3 is damaged, never removed; so is a link r3 to a revision folder.
    writeFileSync(path.join(page, 'r3'), 'x');
    expect(run(page).lines).toEqual(['r3: [record] a file, not a revision folder', misnamed('r01'), 'state: damaged', '2 finding(s)']);
    rmSync(path.join(page, 'r3'));
    symlinkSync(path.join(page, 'r2'), path.join(page, 'r3'));
    expect(run(page).lines).toEqual(['r3: [record] a symbolic link, not a revision folder', misnamed('r01'), 'state: damaged', '2 finding(s)']);
  });

  it('removes no unfinished revision above another unwritten one: r1 written, r2 and r3 without CHOICE.md are damaged and kept', () => {
    const page = copyOf();
    rmSync(choice(page, 'r2'));
    cpSync(path.join(page, 'r2'), path.join(page, 'r3'), { recursive: true });
    expect(run(page).lines).toEqual(['r3: [record] no CHOICE.md, an unfinished revision, above r2, which is not written either; both are kept and reported, never removed', 'state: damaged', '1 finding(s)']);
    expect(recover(page)).toEqual({ state: 'damaged', steps: 0 });
    for (const rev of ['r1', 'r2', 'r3']) expect(existsSync(path.join(page, rev, 'proposal.html')), rev).toBe(true);
    // A bare copy of the template in r3 above it: the same.
    writeFileSync(choice(page, 'r3'), readText(path.join(skill, 'templates/CHOICE.md')));
    expect(stateOf(page)).toBe('damaged');
    // With r2 written, r3 alone is removed, and the check after it names r2's row.
    writeFileSync(choice(page, 'r2'), readText(path.join(example, 'r2/CHOICE.md')));
    expect(recover(page)).toEqual({ state: 'awaiting', steps: 1 });
    expect(existsSync(path.join(page, 'r3'))).toBe(false);
  });

  it('compares an unfinished highest revision with the next lower folder that exists, across a gap in the numbers', () => {
    // r1 unwritten, no r2, r3 unwritten: damaged, every folder kept.
    let page = copyOf();
    rmSync(path.join(page, 'r2'), { recursive: true });
    rmSync(choice(page, 'r1'));
    cpSync(path.join(page, 'r1'), path.join(page, 'r3'), { recursive: true });
    expect(run(page).lines).toEqual(['r3: [record] no CHOICE.md, an unfinished revision, above r1, which is not written either; both are kept and reported, never removed', 'state: damaged', '1 finding(s)']);
    expect(recover(page)).toEqual({ state: 'damaged', steps: 0 });
    for (const rev of ['r1', 'r3']) expect(existsSync(path.join(page, rev, 'proposal.html')), rev).toBe(true);
    // r1 written, r2 unwritten with its page, no r3, r4 unwritten: damaged, every folder kept.
    page = copyOf();
    rmSync(choice(page, 'r2'));
    cpSync(path.join(page, 'r2'), path.join(page, 'r4'), { recursive: true });
    expect(run(page).lines).toEqual(['r4: [record] no CHOICE.md, an unfinished revision, above r2, which is not written either; both are kept and reported, never removed', 'state: damaged', '1 finding(s)']);
    expect(recover(page)).toEqual({ state: 'damaged', steps: 0 });
    for (const rev of ['r1', 'r2', 'r4']) expect(existsSync(path.join(page, rev, 'proposal.html')), rev).toBe(true);
    // r1 written, no r2, r3 unwritten: r3 alone is named for removal.
    page = copyOf();
    rmSync(path.join(page, 'r2'), { recursive: true });
    cpSync(path.join(page, 'r1'), path.join(page, 'r3'), { recursive: true });
    rmSync(choice(page, 'r3'));
    expect(run(page).lines).toEqual(['r3: [record] no CHOICE.md: an unfinished revision, removed before the record is read again', 'state: uncommitted', '1 finding(s)']);
  });

  it('finishes a stopped revise only over two records that check, and calls every other lineage broken', () => {
    const page = copyOf();
    const r1 = choice(page, 'r1');
    const r2 = choice(page, 'r2');
    const awaiting = readText(r2);
    for (const [first, second, want] of [
      [recordIn(1, 'selected'), awaiting, 'replace-pending'],
      [recordIn(1, 'declined'), awaiting, 'replace-pending'],
      // A selected or declined r1 mixed with its decision fields is no pair: r2 naming it is the way out of row 11,
      // r1 kept as damaged history, r2 deciding.
      [set(recordIn(1, 'selected'), 'Route', NONE), awaiting, 'awaiting'],
      [set(recordIn(1, 'declined'), 'Chosen', 'a'), awaiting, 'awaiting'],
      [recordIn(1, 'selected'), recordIn(2, 'selected'), 'lineage-broken'],
      [recordIn(1, 'declined'), recordIn(2, 'selected'), 'lineage-broken'],
      [recordIn(1, 'selected'), recordIn(2, 'declined'), 'lineage-broken'],
      [readText(path.join(example, 'r1/CHOICE.md')), recordIn(2, 'declined'), 'revision-declined'],
      [readText(path.join(example, 'r1/CHOICE.md')), recordIn(2, 'replaced-from-declined'), 'lineage-broken'],
      // Row 7 takes the pair only when r2 names r1 under Replaces: r1 with a finding beside an r2 that names another
      // revision is no pair, so row 10 applies, the lineage broken.
      [set(recordIn(1, 'selected'), 'Purpose', ''), set(awaiting, 'Replaces', 'r3'), 'lineage-broken'],
    ]) {
      writeFileSync(r1, first);
      writeFileSync(r2, second);
      expect(stateOf(page), `${/Status: (.*)/.exec(first)[1]} then ${/Status: (.*)/.exec(second)[1]}`).toBe(want);
      expect(readText(r1)).toBe(first);
    }
    // The new record is repaired before the change it would finish.
    writeFileSync(r1, recordIn(1, 'selected'));
    writeFileSync(r2, awaiting.replace(/^- Request: .*\n/m, ''));
    expect(stateOf(page)).toBe('record-findings');
    // The page of the revision before is gone: the pair is damaged, never finished, and its record is still checked.
    writeFileSync(r2, awaiting);
    rmSync(path.join(page, 'r1/proposal.html'));
    expect(run(page)).toEqual({ code: 1, lines: ['r1/proposal.html: [record] missing', 'state: damaged', '1 finding(s)'] });
    writeFileSync(r1, recordIn(1, 'selected').replace(/^- Purpose: .*\n/m, ''));
    expect(run(page)).toEqual({ code: 1, lines: ['r1/proposal.html: [record] missing', 'r1/CHOICE.md: [choice] field "Purpose" is missing', 'state: damaged', '2 finding(s)'] });
  });

  /**
   * The transitions of the record and the marks, each stopped at every publication boundary: half a temporary file, a
   * whole temporary file, the file renamed. Recovery is what the rows do on their own: temporary files are removed on
   * entry, an uncommitted folder is removed, a pending pair is finished. It must end, and end where it should.
   */
  const BOUNDARIES = ['partial', 'temp', 'renamed'];
  const publish = (file, text, at) => {
    const temp = path.join(path.dirname(file), `.${path.basename(file)}.tmp`);
    writeFileSync(temp, at === 'partial' ? text.slice(0, Math.floor(text.length / 2)) : text);
    if (at === 'renamed') renameSync(temp, file);
  };
  const recover = (page) => {
    for (let steps = 0; steps < 6; steps += 1) {
      for (const dir of [page, ...readdirSync(page).filter((n) => /^r\d+$/.test(n)).map((n) => path.join(page, n))]) {
        if (lstatSync(dir).isDirectory()) for (const n of readdirSync(dir)) if (/^\..+\.tmp$/.test(n)) rmSync(path.join(dir, n));
      }
      const state = stateOf(page);
      const revisions = readdirSync(page).filter((n) => /^r\d+$/.test(n)).sort((a, b) => (revHigher(a, b) ? 1 : revHigher(b, a) ? -1 : 0));
      const top = revisions.at(-1);
      if (state === 'uncommitted') rmSync(path.join(page, top), { recursive: true });
      else if (state === 'replace-pending') {
        // The revision one below the top, exactly: the digits one decimal step down.
        const digits = top.slice(1);
        const beforeDigits = digits === '1' ? null : `${BigInt(digits) - 1n}`;
        const before = choice(page, `r${beforeDigits}`);
        publish(before, set(readText(before), 'Status', 'replaced'), 'renamed');
      } else return { state, steps };
    }
    return { state: 'no end', steps: 6 };
  };
  /** A page folder with r1 in a record state, the marks given, and r2 copied from r1 as revise.md, step 2, copies it. */
  const stage = ({ r1, r2 = 'none', marks = [] }) => {
    const page = copyOf();
    rmSync(path.join(page, 'r2'), { recursive: true });
    if (r1 === 'unwritten') rmSync(choice(page, 'r1'));
    else if (r1 === 'none') rmSync(path.join(page, 'r1'), { recursive: true });
    else writeFileSync(choice(page, 'r1'), recordIn(1, r1));
    for (const m of marks) writeFileSync(path.join(page, m), MARK[m]);
    if (r2 !== 'none') {
      cpSync(path.join(page, 'r1'), path.join(page, 'r2'), { recursive: true, filter: (src) => path.basename(src) !== 'CHOICE.md' });
      if (r2 === 'edited') for (const f of ['proposal.html', 'survey.json']) writeFileSync(path.join(page, 'r2', f), readText(path.join(example, 'r2', f)));
    }
    return page;
  };

  // Read when a test runs, not when the file is collected.
  const r2Record = () => readText(path.join(example, 'r2/CHOICE.md'));
  // One test per transition: a failure names its trace, and each stays far inside the time limit.
  it.each([
    // [name, staged folder, the file published (a revision or a mark), its text, the row at each boundary, the row recovery ends in]
    ['offer', { r1: 'none' }, 'offered.md', () => MARK['offered.md'], ['no-record', 'no-record', 'offered'], ['no-record', 'no-record', 'offered']],
    ['skip', { r1: 'none' }, 'skipped.md', () => MARK['skipped.md'], ['no-record', 'no-record', 'skipped'], ['no-record', 'no-record', 'skipped']],
    ['decline before any offer', { r1: 'none' }, 'declined.md', () => MARK['declined.md'], ['no-record', 'no-record', 'declined'], ['no-record', 'no-record', 'declined']],
    ['decline the offer', { r1: 'none', marks: ['offered.md'] }, 'declined.md', () => MARK['declined.md'], ['offered', 'offered', 'declined'], ['offered', 'offered', 'declined']],
    ['skip after an offer', { r1: 'none', marks: ['offered.md'] }, 'skipped.md', () => MARK['skipped.md'], ['offered', 'offered', 'skipped'], ['offered', 'offered', 'skipped']],
    ['skip again', { r1: 'none', marks: ['skipped.md'] }, 'skipped.md', () => MARK['skipped.md'].replace('Rename the Docs button.', 'Fix the Docs title.'), ['skipped', 'skipped', 'skipped'], ['skipped', 'skipped', 'skipped']],
    ['make r1', { r1: 'unwritten' }, 'r1', () => recordIn(1, 'awaiting'), ['uncommitted', 'uncommitted', 'awaiting'], ['no-record', 'no-record', 'awaiting']],
    ['make r1 after the offer', { r1: 'unwritten', marks: ['offered.md'] }, 'r1', () => recordIn(1, 'awaiting'), ['uncommitted', 'uncommitted', 'awaiting'], ['offered', 'offered', 'awaiting']],
    ['answer r1', { r1: 'awaiting' }, 'r1', () => recordIn(1, 'selected'), ['awaiting', 'awaiting', 'selected'], ['awaiting', 'awaiting', 'selected']],
    ['refuse after r1 was shown', { r1: 'awaiting', marks: ['offered.md'] }, 'r1', () => recordIn(1, 'declined'), ['awaiting', 'awaiting', 'revision-declined'], ['awaiting', 'awaiting', 'revision-declined']],
    ['feedback on r1', { r1: 'awaiting' }, 'r1', () => readText(path.join(example, 'r1/CHOICE.md')), ['awaiting', 'awaiting', 'replaced'], ['awaiting', 'awaiting', 'replaced']],
    ['skip a small change after the build', { r1: 'selected' }, 'skipped.md', () => MARK['skipped.md'], ['selected', 'selected', 'selected'], ['selected', 'selected', 'selected']],
    ['make r2 after feedback', { r1: 'replaced-from-feedback', r2: 'edited' }, 'r2', () => r2Record(), ['uncommitted', 'uncommitted', 'awaiting'], ['replaced', 'replaced', 'awaiting']],
    ['make r2 over a selected r1', { r1: 'selected', r2: 'edited' }, 'r2', () => set(r2Record(), 'Request', '"Show the list as cards."'), ['uncommitted', 'uncommitted', 'replace-pending'], ['selected', 'selected', 'awaiting']],
    ['make r2 over a declined r1', { r1: 'declined', r2: 'edited' }, 'r2', () => set(r2Record(), 'Request', '"Show me a design after all."'), ['uncommitted', 'uncommitted', 'replace-pending'], ['revision-declined', 'revision-declined', 'awaiting']],
  ])('reaches the expected row at every publication boundary of the transition "%s", the marks included, and its recovery ends', (name, staged, target, text, rows, ends) => {
    BOUNDARIES.forEach((at, i) => {
      const page = stage(staged);
      publish(target.endsWith('.md') ? path.join(page, target) : choice(page, target), text(), at);
      expect(stateOf(page), `${name}, ${at}`).toBe(rows[i]);
      const first = recover(page);
      expect(first.state, `${name}, ${at}, recovered`).toBe(ends[i]);
      // One recovery step for a row that does one (remove the unfinished revision, finish the pair), else none.
      expect(first.steps, `${name}, ${at}, steps`).toBe(['uncommitted', 'replace-pending'].includes(rows[i]) ? 1 : 0);
      expect(recover(page), `${name}, ${at}, again`).toEqual({ state: ends[i], steps: 0 });
    });
  });

  // The second half of a revise over an answered revision: r1 retired, stopped at each boundary.
  it.each(['selected', 'declined'])('reaches the expected row at every publication boundary of retiring a %s r1 in a revise, and its recovery ends', (answer) => {
    BOUNDARIES.forEach((at) => {
      const page = stage({ r1: answer, r2: 'edited' });
      writeFileSync(choice(page, 'r2'), r2Record());
      publish(choice(page, 'r1'), set(recordIn(1, answer), 'Status', 'replaced'), at);
      expect(stateOf(page), `retire ${answer} r1, ${at}`).toBe(at === 'renamed' ? 'awaiting' : 'replace-pending');
      expect(recover(page)).toEqual({ state: 'awaiting', steps: at === 'renamed' ? 0 : 1 });
      expect(readText(choice(page, 'r1'))).toBe(set(recordIn(1, answer), 'Status', 'replaced'));
    });
  });

  it.skipIf(process.platform === 'win32')('bundle case 1: a copy of r<n> into r<n+1> stopped part way is unfinished, removed and done again', () => {
    const step = readText(path.join(skill, 'references/revise.md')).split('\n## 2. ')[1].split('\n## ')[0];
    const block = /```bash\n([\s\S]*?)```/.exec(step)[1];
    for (const [from, to, r1] of [['r1', 'r2', 'selected'], ['r2', 'r3', null]]) {
      const page = r1 ? stage({ r1 }) : copyOf();
      if (!r1) writeFileSync(choice(page, 'r2'), set(readText(choice(page, 'r2')), 'Status', 'replaced').replace(/^- Person's words: .*$/m, '- Person\'s words: "Cards, please."'));
      const before = stateOf(page);
      const script = block.replaceAll('r<n+1>', to).replaceAll('r<n>', from).replaceAll('<page-id>', 'team-tasks');
      const run2 = () => execFileSync('sh', ['-c', script], { cwd: path.resolve(page, '../../..'), stdio: 'pipe' });
      writeFileSync(path.join(page, from, '.CHOICE.md.tmp'), 'half a record');
      run2();
      const files = readdirSync(path.join(page, from)).filter((n) => n !== 'CHOICE.md' && !n.startsWith('.')).sort();
      expect(readdirSync(path.join(page, to)).sort(), `${from} to ${to}`).toEqual(files);
      for (const f of files) expect(readText(path.join(page, to, f)), f).toBe(readText(path.join(page, from, f)));
      expect(stateOf(page)).toBe('uncommitted');
      // A folder there already stops the copy before it writes anything into it.
      writeFileSync(path.join(page, to, 'marker'), '');
      expect(run2).toThrow();
      expect(readdirSync(path.join(page, to)).sort()).toEqual([...files, 'marker'].sort());
      for (let i = 0; i <= files.length; i += 1) {
        rmSync(path.join(page, to), { recursive: true, force: true });
        mkdirSync(path.join(page, to));
        files.slice(0, i).forEach((f) => cpSync(path.join(page, from, f), path.join(page, to, f)));
        if (i < files.length) writeFileSync(path.join(page, to, files[i]), readText(path.join(page, from, files[i])).slice(0, 100));
        expect(stateOf(page), `stopped after ${i} file(s)`).toBe('uncommitted');
        expect(recover(page), `stopped after ${i} file(s)`).toEqual({ state: before, steps: 1 });
      }
      if (!canDenyRead) continue;
      rmSync(path.join(page, to), { recursive: true, force: true });
      const [first, ...rest] = files;
      expect(rest.length).toBeGreaterThan(0);
      chmodSync(path.join(page, from, first), 0o000);
      try {
        expect(run2).toThrow();
      } finally {
        chmodSync(path.join(page, from, first), 0o644);
      }
      for (const f of rest) expect(existsSync(path.join(page, to, f)), f).toBe(false);
    }
  });

  it('bundle case 2: a record published without its check is read by the check on the next entry, never built on', () => {
    const page = stage({ r1: 'unwritten' });
    // Published whole but with a field left empty: the next entry repairs CHOICE.md, never returns the folder.
    writeFileSync(choice(page, 'r1'), set(recordIn(1, 'selected'), 'Purpose', ''));
    expect(run(page).lines.slice(-2)).toEqual(['state: record-findings', '1 finding(s)']);
    // Published selected with a page that disagrees: the record is checked against the page, not taken as it is.
    writeFileSync(choice(page, 'r1'), set(recordIn(1, 'selected'), 'Chosen', 'z'));
    expect(stateOf(page)).toBe('record-findings');
    // Left as a copy of the template: unfinished, removed and done again.
    writeFileSync(choice(page, 'r1'), readText(path.join(skill, 'templates/CHOICE.md')));
    expect(stateOf(page)).toBe('uncommitted');
    writeFileSync(choice(page, 'r1'), recordIn(1, 'selected'));
    expect(run(page)).toEqual({ code: 0, lines: ['state: selected', 'clean: 0 findings'] });
  });

  it('bundle case 3: a selected revision with half a build hand-off is a record finding, never handed to the build', () => {
    const page = stage({ r1: 'awaiting' });
    const selected = recordIn(1, 'selected');
    // Written field by field and stopped: Status selected with hand-off fields still "none yet", or one empty.
    const half = (label) => `Status "selected" does not fit its Selection and Build hand-off fields: "none yet" in ${label}; filled in ${SELECTION.filter((l) => l !== label).join(', ')}; a choice fills every one at once`;
    for (const [label, value, finding] of [
      ['Route', NONE, half('Route')],
      ['Blocks', NONE, half('Blocks')],
      ['Menu place', '', 'field "Menu place" is empty; write "none" when there is nothing'],
      ['States to build', 'none', '"States to build" is "none" once selected, but the page has a States section; list every state it draws (a state the data cannot produce stays out)'],
    ]) {
      writeFileSync(choice(page, 'r1'), set(selected, label, value));
      expect(run(page).lines, `${label}: ${value}`).toEqual([`r1/CHOICE.md: [choice] ${finding}`, 'state: record-findings', '1 finding(s)']);
    }
    // Published through its temporary file and stopped before the rename: the awaiting record stands.
    writeFileSync(choice(page, 'r1'), recordIn(1, 'awaiting'));
    publish(choice(page, 'r1'), selected, 'temp');
    expect(stateOf(page)).toBe('awaiting');
  });

  it('bundle case 4: a revision replaced after it was selected keeps its choice, and needs the revision that replaces it', () => {
    const page = stage({ r1: 'selected', r2: 'edited' });
    writeFileSync(choice(page, 'r2'), set(readText(path.join(example, 'r2/CHOICE.md')), 'Request', '"Show the list as cards."'));
    expect(stateOf(page)).toBe('replace-pending');
    expect(recover(page)).toEqual({ state: 'awaiting', steps: 1 });
    const retired = readText(choice(page, 'r1'));
    expect(check.recordState(retired)).toBe('replaced-from-selected');
    for (const l of SELECTION) expect(retired, l).toContain(new RegExp(`^- ${l}: .*$`, 'm').exec(recordIn(1, 'selected'))[0]);
    // Retired with no revision after it: the lineage is broken, never read as a choice or as feedback.
    rmSync(path.join(page, 'r2'), { recursive: true });
    expect(run(page).lines).toEqual(['r1/CHOICE.md: [record] a selected revision replaced by a later request, with no revision after it', 'state: lineage-broken', '1 finding(s)']);
  });

  it('bundle case 5: a refusal after r1 was shown is Status declined in r1\'s CHOICE.md, held to its fields', () => {
    const page = stage({ r1: 'awaiting', marks: ['offered.md'] });
    const declined = recordIn(1, 'declined');
    const when = 'in a declined revision';
    for (const [label, value, want] of [
      [null, null, null],
      ['Selected on', 'soon', `"Selected on" must be a date, YYYY-MM-DD, ${when}`],
      ["Person's words", 'no', `"Person's words" must be the person's reply quoted word for word, in double quotes, ${when}`],
    ]) {
      writeFileSync(choice(page, 'r1'), label ? set(declined, label, value) : declined);
      expect(check.checkTarget(path.join(page, 'r1')), `${label}: ${value}`).toEqual(want ? [`CHOICE.md: [choice] ${want}`] : []);
    }
    for (const label of ['Chosen', 'Route']) {
      writeFileSync(choice(page, 'r1'), set(declined, label, label === 'Chosen' ? 'a' : '/tasks'));
      const [finding] = check.checkTarget(path.join(page, 'r1'));
      expect(finding, label).toMatch(/^CHOICE\.md: \[choice\] Status "declined" does not fit its Selection and Build hand-off fields: /);
      expect(finding, label).toContain('a refusal fills Person\'s words and Selected on at once and leaves every other one "none yet"');
    }
    writeFileSync(choice(page, 'r1'), declined);
    expect(run(page)).toEqual({ code: 0, lines: ['state: revision-declined', 'clean: 0 findings'] });
    // A declined.md written beside it is no refusal of its own: the revision decides.
    writeFileSync(path.join(page, 'declined.md'), MARK['declined.md']);
    expect(stateOf(page)).toBe('revision-declined');
    // A refusal stands with a finding of its frozen page beside it, which is named with it.
    const html = path.join(page, 'r1/proposal.html');
    writeFileSync(html, readText(html).replace('revision r1)"', 'revision r9)"'));
    const out = run(page);
    expect(out.lines).toEqual(['r1/proposal.html: [answer] data-subject "the Team tasks proposal (page team-tasks" does not name page team-tasks and revision r1 as its folder does', 'state: revision-declined', '1 finding(s)']);
  });
});

describe('the bounds of the output and the target of a page folder check', () => {
  // The record folder of a project, .frontx/proposals, holding the team-tasks page folder.
  const recordFolder = () => {
    const root = path.join(fresh('target'), '.frontx/proposals');
    cpSync(example, path.join(root, 'team-tasks'), { recursive: true });
    rmSync(path.join(root, 'team-tasks/CHOICE.selected.md'));
    return root;
  };

  it('stops long findings at 16 KB, before 200 are shown, then one line for the rest, and counts them all', () => {
    const dir = fresh('bounds');
    const file = path.join(dir, 'proposal.html');
    const base = readText(path.join(example, 'r2/proposal.html'));
    writeFileSync(file, base.replace('<main', `<main data-x="1">${Array.from({ length: 300 }, (_, i) => `<a href="https://x.invalid/${i}">a</a>`).join('')}</main><main`));
    const { code, lines } = run(file);
    expect(code).toBe(1);
    // Every finding is counted, past the ones shown: here 198, the most that fit in 16 KB, before 200 are reached.
    // One more than before: the page carries the frame-look block of its survey.json, and a page checked without
    // the record beside it has the block read against nothing, which is its own finding (checked above in full).
    expect(lines.at(-1)).toBe('308 finding(s)');
    expect(lines).toHaveLength(200);
    expect(lines.at(-2)).toBe('... and 110 more finding(s), not shown; fix these and check again');
    expect(Buffer.byteLength(lines.slice(0, -2).map((l) => `${l}\n`).join(''))).toBeLessThanOrEqual(16 * 1024);
  });

  // A quoted echo (snippet) keeps its first 40 characters inside the quotes; ESC and the bidi override are escaped.
  it('echoes a long record value cut, and escapes control characters before they reach the terminal', () => {
    const root = recordFolder();
    const r2 = path.join(root, 'team-tasks/r2/CHOICE.md');
    const long = 'y'.repeat(5000);
    writeFileSync(r2, set(readText(r2), 'Replaces', long));
    expect(run(path.join(root, 'team-tasks')).lines).toEqual(['r2/CHOICE.md: [choice] Replaces is "' + 'y'.repeat(40) + '"; revision r2 replaces r1', 'state: record-findings', '1 finding(s)']);
    writeFileSync(r2, set(readText(path.join(example, 'r2/CHOICE.md')), 'Replaces', 'r\u001b[31m1\u202e'));
    expect(run(path.join(root, 'team-tasks')).lines).toEqual(['r2/CHOICE.md: [choice] Replaces is "r\\u001b[31m1\\u202e"; revision r2 replaces r1', 'state: record-findings', '1 finding(s)']);
  });

  it('reads a folder as a page folder only by its page id and a revision or a mark in it, else names it', () => {
    const root = recordFolder();
    const notPage = (name, why) => [`${name}: [record] not a page folder: ${why}; give the check a page folder (.frontx/proposals/<page-id>), a revision folder or a page`, '1 finding(s)'];
    const other = 'it holds no revision folder (r1, r2, ...) and no mark, but other entries';
    expect(run(root)).toEqual({ code: 1, lines: notPage(path.basename(root), other) });
    mkdirSync(path.join(root, 'notes'));
    writeFileSync(path.join(root, 'notes/todo.txt'), 'x');
    // A page id folder in .frontx/proposals with only other entries has no record yet: row 1, its entries named.
    expect(run(path.join(root, 'notes'))).toEqual({ code: 1, lines: ['notes: [record] holds no revision folder (r1, r2, ...) and no mark, only other entries, which the record does not read: no record yet', 'state: no-record', '1 finding(s)'] });
    mkdirSync(path.join(root, 'Team_Tasks/r1'), { recursive: true });
    expect(run(path.join(root, 'Team_Tasks'))).toEqual({ code: 1, lines: notPage('Team_Tasks', 'its name is no page id (lower-case letters, digits and single hyphens)') });
    mkdirSync(path.join(root, 'new-page'));
    writeFileSync(path.join(root, 'new-page/.DS_Store'), '');
    // A page id folder holding nothing, or hidden entries only, has no record yet, but it is never called clean: nothing
    // in it was checked. The same outside .frontx/proposals.
    const empty = (n) => ({ code: 1, lines: [`${n}: [record] holds no entry but hidden ones (no revision folder, no mark): no record yet, and nothing in it was checked`, 'state: no-record', '1 finding(s)'] });
    expect(run(path.join(root, 'new-page'))).toEqual(empty('new-page'));
    mkdirSync(path.join(root, 'bare-page'));
    expect(run(path.join(root, 'bare-page'))).toEqual(empty('bare-page'));
    const outside = path.join(path.dirname(path.dirname(root)), 'home-page');
    mkdirSync(outside);
    expect(run(outside)).toEqual(empty('home-page'));
    for (const m of MARK_FILES) {
      mkdirSync(path.join(root, `mark-${m.split('.')[0]}`));
      writeFileSync(path.join(root, `mark-${m.split('.')[0]}`, m), MARK[m]);
      expect(run(path.join(root, `mark-${m.split('.')[0]}`)).lines.at(-2), m).toBe(`state: ${m.split('.')[0]}`);
    }
    expect(run(path.join(root, 'team-tasks'))).toEqual({ code: 0, lines: ['state: awaiting', 'clean: 0 findings'] });
  });

  it('reads a page folder holding a stray page as a page folder, its row printed with the stray page named', () => {
    const root = recordFolder();
    const stray = 'proposal.html: [record] a page in the page folder itself, outside any revision folder; a page lies only in its revision folder (r1, r2, ...)';
    cpSync(path.join(example, 'r1/proposal.html'), path.join(root, 'team-tasks/proposal.html'));
    expect(run(path.join(root, 'team-tasks'))).toEqual({ code: 1, lines: [stray, 'state: awaiting', '1 finding(s)'] });
    mkdirSync(path.join(root, 'offered-page'));
    writeFileSync(path.join(root, 'offered-page/offered.md'), MARK['offered.md']);
    cpSync(path.join(example, 'r1/proposal.html'), path.join(root, 'offered-page/proposal.html'));
    expect(run(path.join(root, 'offered-page'))).toEqual({ code: 1, lines: [stray, 'state: offered', '1 finding(s)'] });
    // A page id folder with a page and no revision or mark is still read as a (misnamed) revision folder.
    rmSync(path.join(root, 'offered-page/offered.md'));
    expect(run(path.join(root, 'offered-page')).lines).not.toContain('state: offered');
  });

  it('echoes a long argument of an input error cut to the bound of every other echo, its start and its end kept', () => {
    const long = `${'x'.repeat(3000)}-next-page`;
    for (const [args, head] of [[[`--${long}`], 'unknown argument: '], [[path.join(tmp, long)], 'no such file or folder: ']]) {
      const lines = [];
      expect(check.main(args, { log: (l) => lines.push(l), error: (l) => lines.push(l) })).toBe(2);
      const first = lines.join('\n').split('\n')[0];
      expect(first.startsWith(head), first.slice(0, 60)).toBe(true);
      expect(first.length).toBe(head.length + 43);
      expect(first).toBe(`${head}${args[0].slice(0, 20)}...${args[0].slice(-20)}`);
    }
  });

  it('prints state no-record for a page id with no folder yet in .frontx/proposals, and an input error for any other missing path', () => {
    const root = recordFolder();
    expect(run(path.join(root, 'next-page'))).toEqual({ code: 0, lines: ['state: no-record', 'clean: 0 findings'] });
    // The echo is bounded as every other echo is, 40 characters, but keeps its first 20 and its last 20: the missing
    // name stays in view.
    const missing = (rel) => ({ code: 2, lines: [`no such file or folder: ${rel.length > 40 ? `${rel.slice(0, 20)}...${rel.slice(-20)}` : rel}`] });
    for (const rel of ['no-such-folder/next-page', 'team-tasks/r9', 'team-tasks/r2/proposal', 'team-tasks/proposal', 'team-tasks/next-page']) expect(run(path.join(root, rel)), rel).toEqual(missing(path.join(root, rel)));
    // A mistyped path outside .frontx/proposals (docs/team-tasks, or a folder named proposals elsewhere) is no page folder.
    const project = path.dirname(path.dirname(root));
    mkdirSync(path.join(project, 'docs'));
    mkdirSync(path.join(project, 'proposals'));
    for (const rel of ['docs/team-tasks', 'proposals/team-tasks', 'team-tasks']) expect(run(path.join(project, rel)), rel).toEqual(missing(path.join(project, rel)));
  });

  it('prints state no-record for a page of a project with no .frontx/proposals folder yet', () => {
    const project = fresh('no-proposals');
    expect(run(path.join(project, '.frontx/proposals/team-tasks'))).toEqual({ code: 0, lines: ['state: no-record', 'clean: 0 findings'] });
    mkdirSync(path.join(project, '.frontx'));
    expect(run(path.join(project, '.frontx/proposals/team-tasks'))).toEqual({ code: 0, lines: ['state: no-record', 'clean: 0 findings'] });
    // A file where the record folder should be is no record folder.
    writeFileSync(path.join(project, '.frontx/proposals'), 'x');
    expect(run(path.join(project, '.frontx/proposals/team-tasks')).code).toBe(2);
  });

  it('reserves page ids shaped like a revision: a page folder r1 is named in a finding, and a missing one is no page', () => {
    const root = recordFolder();
    const page = path.join(root, 'r1');
    cpSync(path.join(example, 'r1'), path.join(page, 'r1'), { recursive: true });
    const finding = 'r1: [record] the page id is lower-case letters, digits and single hyphens, and never a revision name (r1, r2, ...)';
    expect(check.checkTarget(path.join(page, 'r1'))).toContain(finding);
    // In a record folder with no such entry: a page id shaped like a revision is an input error, never state no-record.
    const other = recordFolder();
    expect(run(path.join(other, 'r7')).code).toBe(2);
    for (const id of ['r', 'r0', 'r01', 'rr1', 'r1-list']) expect(run(path.join(other, id)), id).toEqual({ code: 0, lines: ['state: no-record', 'clean: 0 findings'] });
  });

  it.skipIf(!canLink)('prints state damaged when a page folder check is refused or cannot read the folder', () => {
    const root = recordFolder();
    symlinkSync(path.join(root, 'team-tasks'), path.join(root, 'linked-page'));
    expect(run(path.join(root, 'linked-page'))).toEqual({ code: 1, lines: ['linked-page: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder', 'state: damaged', '1 finding(s)'] });
    // A link that leads nowhere, or to a file, is refused the same way: never an input error, never read through.
    symlinkSync(path.join(root, 'nowhere'), path.join(root, 'dangling-page'));
    symlinkSync(path.join(root, 'team-tasks/r1/CHOICE.md'), path.join(root, 'file-page'));
    for (const name of ['dangling-page', 'file-page']) expect(run(path.join(root, name)), name).toEqual({ code: 1, lines: [`${name}: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder`, 'state: damaged', '1 finding(s)'] });
    // The record folder itself a link: a page id with no folder yet is reached through it, and refused.
    const elsewhere = fresh('elsewhere');
    renameSync(root, path.join(elsewhere, 'proposals'));
    symlinkSync(path.join(elsewhere, 'proposals'), root);
    try {
      const through = `[record] the path to it passes through a symbolic link (${ends(root)}), which the check does not follow; give its real path`;
      expect(run(path.join(root, 'next-page'))).toEqual({ code: 1, lines: [`next-page: ${through}`, 'state: damaged', '1 finding(s)'] });
      expect(run(path.join(root, 'team-tasks'))).toEqual({ code: 1, lines: [`team-tasks: ${through}`, 'state: damaged', '1 finding(s)'] });
    } finally {
      // unlink, never rmSync: root is the symlink the try put in place, and fs.rmSync of a directory
      // symlink is an ERR_FS_EISDIR on node 25 and older node's "remove the link" besides.
      unlinkSync(root);
      renameSync(path.join(elsewhere, 'proposals'), root);
    }
    if (!canDenyRead) return;
    chmodSync(root, 0o000);
    try {
      expect(run(path.join(root, 'team-tasks'))).toEqual({ code: 1, lines: ['team-tasks: [record] the page folder cannot be read', 'state: damaged', '1 finding(s)'] });
    } finally {
      chmodSync(root, 0o755);
    }
  });

  it.skipIf(!canLink)('refuses a page id under a linked parent with the same output whatever lies behind the link, and touches nothing there', () => {
    // Behind the link: a page folder holding r1, and a page-id folder holding only another file. Read through the link,
    // the first is a page folder and the second is none; refused, both are named as page folders by their name alone.
    const real = fresh('behind');
    mkdirSync(path.join(real, 'with-revision/r1'), { recursive: true });
    mkdirSync(path.join(real, 'other-file'));
    writeFileSync(path.join(real, 'other-file/notes.txt'), 'notes');
    const ids = ['with-revision', 'other-file'];
    const listing = () => ids.map((id) => readdirSync(path.join(real, id)).sort().join(','));
    const before = listing();
    const lnk = `${real}-lnk`;
    symlinkSync(real, lnk);
    try {
      for (const id of ids) {
        const through = `${id}: [record] the path to it passes through a symbolic link (${ends(lnk)}), which the check does not follow; give its real path`;
        expect(run(path.join(lnk, id)), id).toEqual({ code: 1, lines: [through, 'state: damaged', '1 finding(s)'] });
      }
    } finally {
      unlinkSync(lnk);
    }
    expect(listing()).toEqual(before);
  });
});

describe('the read status of each file, calendar dates, bounded echoes and map thumbnails', () => {
  const copyOf = () => {
    const page = path.join(fresh('p2'), '.frontx/proposals/team-tasks');
    cpSync(example, page, { recursive: true });
    rmSync(path.join(page, 'CHOICE.selected.md'));
    return page;
  };

  it('takes readability from fileStatus: a readable CHOICE.md whose Status quotes a diagnostic is a record finding, not damage', () => {
    const page = copyOf();
    for (const status of ['note: [record] not a regular file', 'x: [record] 9 bytes, over the 1 byte cap', 'y: [record] a symbolic link']) {
      writeFileSync(choice(page, 'r2'), set(readText(path.join(example, 'r2/CHOICE.md')), 'Status', status));
      const out = run(page);
      expect(out.lines.slice(-2), status).toEqual(['state: record-findings', `${out.lines.length - 2} finding(s)`]);
      expect(out.lines, status).toContain(`r2/CHOICE.md: [choice] unknown Status ${JSON.stringify(status.slice(0, 40))}; one of awaiting selection, selected, declined, replaced`);
    }
  });

  it.skipIf(!canLink)('checks the record even when the page cannot be read: a three-line .CHOICE.md.tmp beside a page that is a folder or a link', () => {
    const page = copyOf();
    const r2 = path.join(page, 'r2');
    const pageFile = path.join(r2, 'proposal.html');
    writeFileSync(path.join(r2, '.CHOICE.md.tmp'), '# Proposal record\n- Page id: team-tasks\n- Revision: r2\n');
    for (const make of [() => mkdirSync(pageFile), () => symlinkSync(path.join(example, 'r2/proposal.html'), pageFile)]) {
      rmSync(pageFile, { recursive: true, force: true });
      make();
      // The command refuses the publication first: the page folder is damaged by the unreadable page.
      expect(run(path.join(r2, '.CHOICE.md.tmp'))).toEqual({ code: 1, lines: ['CHOICE.md: [record] team-tasks/r2: the record is damaged; nothing is published over it: report the findings with the folder\'s absolute path and ask the person what to do', '1 finding(s)'] });
      const out = check.checkTarget(r2, { choice: '.CHOICE.md.tmp' });
      // The page is named unreadable, and the record is still read: every field it lacks is a finding.
      expect(out[0]).toBe(lstatSync(pageFile).isSymbolicLink() ? 'proposal.html: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder' : 'proposal.html: [record] not a regular file');
      expect(out).toContain('CHOICE.md: [choice] field "Status" is missing');
      expect(out.filter((l) => l.startsWith('CHOICE.md: ')).length).toBe(32);
      // The page folder itself is damaged by the unreadable page, whatever its record holds.
      expect(stateOf(page)).toBe('damaged');
    }
  });

  it('reads every date the record and the marks hold as a real calendar day', () => {
    const selected = recordIn(2, 'selected');
    const dateFinding = (text) => check.checkChoice(text, { options: null }).filter((f) => f.includes('"Selected on" must be a date'));
    for (const [date, ok] of [['2026-02-29', false], ['2026-13-45', false], ['2026-04-31', false], ['2026-00-10', false], ['1900-02-29', false], ['2028-02-29', true], ['2000-02-29', true], ['2026-12-31', true]]) {
      expect(dateFinding(set(selected, 'Selected on', date)), date).toHaveLength(ok ? 0 : 1);
      const declined = set(recordIn(2, 'declined'), 'Selected on', date);
      expect(check.checkChoice(declined, { options: null }).some((f) => f.includes('"Selected on" must be a date')), `declined ${date}`).toBe(!ok);
    }
    const page = copyOf();
    rmSync(path.join(page, 'r1'), { recursive: true });
    rmSync(path.join(page, 'r2'), { recursive: true });
    for (const m of MARK_FILES) {
      for (const [date, ok] of [['2026-02-29', false], ['2026-13-45', false], ['2028-02-29', true]]) {
        writeFileSync(path.join(page, m), MARK[m].replace('2026-12-08', date));
        expect(run(path.join(page, m)).code, `${m} ${date}`).toBe(ok ? 0 : 1);
        expect(stateOf(page), `${m} ${date}`).toBe(ok ? m.replace('.md', '') : 'damaged');
        rmSync(path.join(page, m));
      }
    }
  });

  it('keeps every finding line bounded: long ids, attribute values, tag names and many short values', () => {
    const dir = fresh('bounds');
    cpSync(path.join(example, 'r2'), dir, { recursive: true });
    const file = path.join(dir, 'proposal.html');
    const long = (c) => c.repeat(6000);
    const many = Array.from({ length: 400 }, (_, i) => `a${i}`);
    const extra = [
      `<div id="${long('i')}" class="${long('k')}" data-x="${long('v')}"><a href="#${long('h')}">x</a></div>`,
      `<div id="${long('i')}"></div>`,
      `<${long('q')} ${many.join(' ')}></${long('q')}>`,
      `<what ${many.join(' ')}></what>`,
      `<a href="https://${long('e')}.example/">out</a>`,
      `<span class="chip" data-state="${long('s')}">x</span>`,
      `<span class="term" data-term="${long('t')}">x</span>`,
      `<a class="pinref" href="#${long('d')}" data-n="${long('n')}">x</a>`,
    ].join('\n');
    const html = readText(file).replace('</main>', `${extra}\n</main>`);
    // Many short pins used twice in one drawing: the list of them is cut (each also has no note).
    const pins = many.map((_, i) => `<span data-note="${i + 100}"></span><span data-note="${i + 100}"></span>`).join('');
    writeFileSync(file, html.replace(/(<figure class="drawing" id="draw-list"[^>]*>)/, `$1${pins}`));
    const found = check.checkTarget(file);
    // The 400 pins with no note, the list of them used twice, and the 10 findings of the long values.
    expect(found.length).toBe(411);
    // A list of page values is cut like one value: its first 40 characters, then "...".
    const cut = (s) => `${s.slice(0, 40)}...`;
    expect(found).toContain(`proposal.html: [pins] #draw-list: pin ${cut(many.map((_, i) => i + 100).join(', '))} used twice`);
    expect(found.some((f) => f.startsWith(`proposal.html: [text] <what ${cut(many.join(' '))}> is not an HTML element`))).toBe(true);
    // No long value is echoed past the 40-character cut, and no line passes the longest fixed message by much.
    const out = run(file);
    for (const line of [...found, ...out.lines]) {
      for (const c of 'ikvhqestdn') expect(line, c).not.toContain(c.repeat(41));
      expect(line.length, line.slice(0, 120)).toBeLessThanOrEqual(400);
    }
  });

  it('ties each map node\'s thumbnail to the screen it links: swapped thumbnails are findings', () => {
    const dir = fresh('map');
    cpSync(path.join(example, 'r2'), dir, { recursive: true });
    const file = path.join(dir, 'proposal.html');
    expect(check.checkTarget(file)).toEqual([]);
    const html = readText(file)
      .replace('href="#screen-list"><span class="mini" data-mini-of="draw-list"', 'href="#screen-list"><span class="mini" data-mini-of="@@"')
      .replace('href="#screen-details"><span class="mini" data-mini-of="draw-details"', 'href="#screen-details"><span class="mini" data-mini-of="draw-list"')
      .replace('data-mini-of="@@"', 'data-mini-of="draw-details"');
    writeFileSync(file, html);
    expect(check.checkTarget(file).filter((f) => f.includes('[map]'))).toEqual([
      'proposal.html: [map] map node #screen-list shows "draw-details", a drawing outside that screen; its thumbnail shows the screen it links',
      'proposal.html: [map] map node #screen-details shows "draw-list", a drawing outside that screen; its thumbnail shows the screen it links',
    ]);
  });
});

describe('the first-stage review fixes: linear quotes, links, the output budget, the read through one descriptor', () => {
  const project = () => {
    const root = fresh('p3');
    const page = path.join(root, '.frontx/proposals/team-tasks');
    cpSync(example, page, { recursive: true });
    rmSync(path.join(page, 'CHOICE.selected.md'));
    return { root, page };
  };
  const timed = (f) => {
    const start = performance.now();
    const value = f();
    return { value, ms: performance.now() - start };
  };

  it('reads an unclosed 250 KB quote in linear time, in CHOICE.md and in a mark', () => {
    const open = `"${'a'.repeat(250_000)}`;
    const record = set(recordIn(2, 'declined'), "Person's words", open);
    const choiceRun = timed(() => check.checkChoice(record, { options: null }));
    expect(choiceRun.value).toContain('[choice] "Person\'s words" must be the person\'s reply quoted word for word, in double quotes, in a declined revision');
    expect(choiceRun.ms).toBeLessThan(2000);
    const { page } = project();
    rmSync(path.join(page, 'r1'), { recursive: true });
    rmSync(path.join(page, 'r2'), { recursive: true });
    writeFileSync(path.join(page, 'declined.md'), MARK['declined.md'].replace('"Forget it."', open));
    const markRun = timed(() => run(page));
    expect(markRun.value.lines).toEqual(['declined.md: [record] "- Person\'s words:" is missing or not quoted word for word, in double quotes', 'state: damaged', '1 finding(s)']);
    expect(markRun.ms).toBeLessThan(2000);
  });

  it.skipIf(!canLink)('refuses to publish a mark or a record over a link or a folder', () => {
    const { root, page } = project();
    const outside = path.join(root, 'outside.md');
    writeFileSync(outside, 'kept');
    // A mark published by mv -f onto a planted link would write where it leads.
    writeFileSync(path.join(page, '.skipped.md.tmp'), MARK['skipped.md']);
    symlinkSync(outside, path.join(page, 'skipped.md'));
    expect(run(path.join(page, '.skipped.md.tmp'))).toEqual({ code: 1, lines: ['skipped.md: [record] a symbolic link; renaming .skipped.md.tmp over a link to a file would replace the link itself, and mv -f onto a link to a folder would move the file into that folder, so it is refused and the file is not published', '1 finding(s)'] });
    rmSync(path.join(page, 'skipped.md'));
    mkdirSync(path.join(page, 'skipped.md'));
    expect(run(path.join(page, '.skipped.md.tmp')).lines).toEqual(['skipped.md: [record] not a regular file; renaming .skipped.md.tmp over it would not put the file in its place, so the file is not published', '1 finding(s)']);
    rmSync(path.join(page, 'skipped.md'), { recursive: true });
    // With no link and no folder there, the state rule decides: beside a revision awaiting selection no mark is published.
    expect(run(path.join(page, '.skipped.md.tmp')).lines[0]).toMatch(/^skipped\.md: \[record\] team-tasks: the record is awaiting; skipped\.md is not published there: /);
    // The record of a revision: CHOICE.md a link beside its .CHOICE.md.tmp.
    const r2 = path.join(page, 'r2');
    writeFileSync(path.join(r2, '.CHOICE.md.tmp'), readText(choice(page, 'r2')));
    rmSync(choice(page, 'r2'));
    symlinkSync(outside, choice(page, 'r2'));
    expect(run(path.join(r2, '.CHOICE.md.tmp')).lines).toEqual(['CHOICE.md: [record] a symbolic link; renaming .CHOICE.md.tmp over a link to a file would replace the link itself, and mv -f onto a link to a folder would move the file into that folder, so it is refused and the file is not published', '1 finding(s)']);
    expect(readText(outside)).toBe('kept');
  });

  it.skipIf(!canLink)('names a page folder damaged when a mark is a link or no regular file, though a revision decides', () => {
    const { root, page } = project();
    writeFileSync(path.join(root, 'outside.md'), 'kept');
    symlinkSync(path.join(root, 'outside.md'), path.join(page, 'skipped.md'));
    expect(run(page)).toEqual({ code: 1, lines: ['skipped.md: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder', 'state: damaged', '1 finding(s)'] });
    rmSync(path.join(page, 'skipped.md'));
    mkdirSync(path.join(page, 'declined.md'));
    expect(run(page)).toEqual({ code: 1, lines: ['declined.md: [record] not a regular file', 'state: damaged', '1 finding(s)'] });
    rmSync(path.join(page, 'declined.md'), { recursive: true });
    // A damaged highest entry never hides a linked mark: a link r3 to r2 (whose republication would write into r2's
    // kept record) and a linked mark are both reported, and nothing is changed.
    const kept = readFileSync(choice(page, 'r2'));
    symlinkSync(path.join(page, 'r2'), path.join(page, 'r3'));
    symlinkSync(path.join(root, 'outside.md'), path.join(page, 'skipped.md'));
    expect(run(page)).toEqual({ code: 1, lines: ['r3: [record] a symbolic link, not a revision folder', 'skipped.md: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder', 'state: damaged', '2 finding(s)'] });
    expect(readFileSync(choice(page, 'r2')).equals(kept)).toBe(true);
    unlinkSync(path.join(page, 'r3'));
    rmSync(path.join(page, 'skipped.md'));
    // A whole mark beside a revision decides nothing.
    writeFileSync(path.join(page, 'skipped.md'), MARK['skipped.md']);
    expect(run(page)).toEqual({ code: 0, lines: ['state: awaiting', 'clean: 0 findings'] });
  });

  it.skipIf(!canLink)('lists a linked mark beside an unfinished revision above a damaged or unwritten one', () => {
    // r3 has no CHOICE.md (unfinished); r2 below it is damaged (a Revision naming another folder) or not written. The
    // damaged return of the unfinished branch still lists the linked declined.md beside them.
    for (const below of ['damaged', 'unwritten']) {
      const { root, page } = project();
      writeFileSync(path.join(root, 'outside.md'), 'kept');
      cpSync(path.join(page, 'r2'), path.join(page, 'r3'), { recursive: true });
      rmSync(choice(page, 'r3'));
      if (below === 'damaged') writeFileSync(choice(page, 'r2'), set(readText(choice(page, 'r2')), 'Revision', 'r7'));
      else rmSync(choice(page, 'r2'));
      symlinkSync(path.join(root, 'outside.md'), path.join(page, 'declined.md'));
      const { code, lines } = run(page);
      expect(code, below).toBe(1);
      expect(lines, below).toHaveLength(4);
      if (below === 'damaged') expect(lines[0], below).toBe('r2/CHOICE.md: [record] names Revision "r7", another revision; the record is kept and reported, never removed');
      else expect(lines[0], below).toMatch(/^r3: \[record\] .+, an unfinished revision, above r2, which is not written either; both are kept and reported, never removed$/);
      expect(lines.slice(1), below).toEqual(['declined.md: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder', 'state: damaged', '2 finding(s)']);
      expect(readText(path.join(root, 'outside.md'))).toBe('kept');
    }
  });

  it.skipIf(!canLink)('refuses a page given as a file when it is a link or is reached through one inside the project', () => {
    const { page } = project();
    const linked = path.join(page, 'r2/linked.html');
    symlinkSync(path.join(page, 'r2/proposal.html'), linked);
    expect(run(linked)).toEqual({ code: 1, lines: ['linked.html: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder', '1 finding(s)'] });
    symlinkSync(path.join(page, 'r2'), path.join(page, 'r9'));
    expect(run(path.join(page, 'r9/proposal.html'))).toEqual({ code: 1, lines: [`proposal.html: [record] the path to it passes through a symbolic link (${ends(path.join(page, 'r9'))}), which the check does not follow; give its real path`, '1 finding(s)'] });
  });

  it.skipIf(!canLink)('reads a page through one descriptor that never follows a link, also when the check is called directly', () => {
    const { page } = project();
    const linked = path.join(page, 'r2/linked.html');
    symlinkSync(path.join(page, 'r2/proposal.html'), linked);
    expect(check.checkTarget(linked)).toEqual(['linked.html: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder']);
    expect(check.checkTarget(path.join(page, 'r2/proposal.html'))).toEqual([]);
  });

  it('keeps the printed findings under 16 KB and prints the svg rule once', () => {
    const dir = fresh('svg');
    cpSync(path.join(example, 'r2'), dir, { recursive: true });
    const file = path.join(dir, 'proposal.html');
    writeFileSync(file, readText(file).replace('</main>', `<svg>${'<blink></blink>'.repeat(2000)}</svg>\n</main>`));
    const { code, lines } = run(file);
    expect(code).toBe(1);
    const total = Number(/^(\d+) finding\(s\)$/.exec(lines.at(-1))?.[1]);
    const shown = lines.length - 2;
    expect(lines.at(-2)).toBe(`... and ${total - shown} more finding(s), not shown; fix these and check again`);
    expect(Buffer.byteLength(lines.slice(0, -2).map((l) => `${l}\n`).join(''))).toBeLessThanOrEqual(16 * 1024);
    const rule = 'each closed by its own end tag';
    expect(lines.filter((l) => l.includes(rule))).toHaveLength(1);
    expect(lines.filter((l) => l.includes('the full rule is in the first svg finding above')).length).toBe(shown - 1);
  });

  it.skipIf(!canDenyRead)('names the unexpected error that stops the check, and never calls the folder or the page clean (L4)', () => {
    const { page } = project();
    chmodSync(page, 0o000);
    try {
      // The page folder: entry() stops on the folder it cannot list.
      const folder = run(page);
      expect(folder.code).toBe(1);
      expect(folder.lines).toHaveLength(3);
      expect(folder.lines[0]).toMatch(/^team-tasks: \[external\] the check stopped on an unexpected error \(EACCES: permission denied, scandir '.+team-tasks'\); the folder is not clean$/);
      expect(folder.lines.slice(1)).toEqual(['state: damaged', '1 finding(s)']);
    } finally {
      chmodSync(page, 0o755);
    }
    // A revision folder given on its own: main stops on the page it cannot look up.
    const r2 = path.join(page, 'r2');
    chmodSync(r2, 0o000);
    try {
      const out = run(r2);
      expect(out.code).toBe(1);
      expect(out.lines).toHaveLength(2);
      expect(out.lines[0]).toMatch(/^r2: \[external\] the check stopped on an unexpected error \(EACCES: permission denied, lstat '.+proposal\.html'\); the page is not clean$/);
      expect(out.lines[1]).toBe('1 finding(s)');
    } finally {
      chmodSync(r2, 0o755);
    }
  });
});

describe('the target read is the target walked: ".." through a link, and the cap of 200 findings', () => {
  const project = () => {
    const root = fresh('p8');
    const proposals = path.join(root, '.frontx/proposals');
    const page = path.join(proposals, 'team-tasks');
    cpSync(example, page, { recursive: true });
    rmSync(path.join(page, 'CHOICE.selected.md'));
    return { root, proposals, page };
  };
  // proposals/alias leads to outside/x, so the kernel reads proposals/alias/.. as outside, while the lexical path stays in
  // the project.
  const aliased = () => {
    const { root, proposals, page } = project();
    const outside = fresh('p8-outside');
    mkdirSync(path.join(outside, 'x'));
    mkdirSync(path.join(outside, 'team-tasks/r2'), { recursive: true });
    writeFileSync(path.join(outside, 'team-tasks/r2/proposal.html'), '<html>outside</html>');
    symlinkSync(path.join(outside, 'x'), path.join(proposals, 'alias'));
    // Not path.join: it would drop the ".." before the kernel sees it.
    return { root, proposals, page, outside, via: `${proposals}/alias/../team-tasks` };
  };
  // The walk stops at the link, before the ".." after it: the refusal names proposals/alias, as the argument spells it.
  const upThrough = (name, proposals) => `${name}: [record] the path to it passes through a symbolic link (${ends(`${proposals}/alias`)}), which the check does not follow; give its real path`;

  it.skipIf(!canLink)('refuses a page given with ".." through a link, and never reads the file it leads to', () => {
    const { proposals, via } = aliased();
    expect(run(`${via}/r2/proposal.html`)).toEqual({ code: 1, lines: [upThrough('proposal.html', proposals), '1 finding(s)'] });
  });

  it.skipIf(!canLink)('refuses a record not yet published given with ".." through a link', () => {
    const { page, proposals, outside, via } = aliased();
    for (const dir of [path.join(page, 'r2'), path.join(outside, 'team-tasks/r2')]) writeFileSync(path.join(dir, '.CHOICE.md.tmp'), readText(choice(page, 'r2')));
    expect(run(`${via}/r2/.CHOICE.md.tmp`)).toEqual({ code: 1, lines: [upThrough('.CHOICE.md.tmp', proposals), '1 finding(s)'] });
  });

  it.skipIf(!canLink)('refuses a mark not yet published given with ".." through a link', () => {
    const { page, proposals, outside, via } = aliased();
    for (const dir of [page, path.join(outside, 'team-tasks')]) writeFileSync(path.join(dir, '.skipped.md.tmp'), MARK['skipped.md']);
    expect(run(`${via}/.skipped.md.tmp`)).toEqual({ code: 1, lines: [upThrough('.skipped.md.tmp', proposals), '1 finding(s)'] });
  });

  it('reads a plain ".." between real folders as it lies', () => {
    const { page } = project();
    expect(run(`${page}/r1/../r2/proposal.html`)).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), readText(choice(page, 'r2')));
    expect(run(`${page}/r1/../r2/.CHOICE.md.tmp`)).toEqual({ code: 0, lines: ['clean: 0 findings'] });
  });

  it('prints at most 200 findings when all of them fit in 16 KB, then one line for the rest', () => {
    const dir = fresh('cap');
    const file = path.join(dir, 'proposal.html');
    const base = readText(path.join(example, 'r2/proposal.html'));
    // 260 short findings of about 65 bytes each: 200 of them take about 13 KB, so the cap stops the output, not the budget.
    writeFileSync(file, base.replace('<main', `<main data-x="1">${Array.from({ length: 260 }, (_, i) => `<a href="//a/${i}">a</a>`).join('')}</main><main`));
    const { code, lines } = run(file);
    expect(code).toBe(1);
    // One more than before: the page carries the frame-look block of its survey.json, and a page checked without
    // the record beside it has the block read against nothing, which is its own finding (checked above in full).
    expect(lines.at(-1)).toBe('268 finding(s)');
    expect(lines).toHaveLength(202);
    expect(lines.at(-3)).toBe('proposal.html: [external] <a href="//a/199"> points outside the page');
    expect(lines.at(-2)).toBe('... and 68 more finding(s), not shown; fix these and check again');
    expect(Buffer.byteLength(lines.slice(0, -2).map((l) => `${l}\n`).join(''))).toBeLessThan(16 * 1024);
  });
});

// The record checks both design skills share (alignment part 3): the same block stands in the FrontX skill's
// tests/proposal-record.test.mjs and the standalone skill's tests/design-choice-page.test.mjs, each run on its own
// worked example team-tasks (r1 replaced after feedback, r2 awaiting selection, the same questions in both).
describe('the record checks both design skills share', () => {
  const team = path.join(skill, 'assets/proposals/team-tasks');
  const made = [];
  afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });
  // A fresh folder under the real temporary folder (no link on the way, so the link rule passes).
  const freshRoot = () => {
    const root = path.join(realpathSync(os.tmpdir()), `record-shared-${process.pid}-${made.length}-${Date.now()}`);
    mkdirSync(root, { recursive: true });
    made.push(root);
    return root;
  };
  const pageCopy = () => {
    const page = path.join(freshRoot(), 'team-tasks');
    for (const r of ['r1', 'r2']) cpSync(path.join(team, r), path.join(page, r), { recursive: true });
    return page;
  };
  const cli = (target) => {
    const lines = [];
    const code = check.main([target], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
    return { code, lines };
  };
  const edit = (file, from, to) => {
    const text = readFileSync(file, 'utf8');
    const next = text.replace(from, to);
    expect(next, String(from)).not.toBe(text);
    writeFileSync(file, next);
  };
  const choiceOf = (page, rev = 'r2') => path.join(page, rev, 'CHOICE.md');
  const recordFindings = (page) => check.checkTarget(path.join(page, 'r2')).filter((f) => f.startsWith('CHOICE.md: '));
  const OPEN = /^- Open questions:\n(?:[ \t]+- .*\n)*/m;

  // A mark is published only into a page folder: never into a revision folder or a folder whose
  // name is no page id, where no entry state reads it.
  it('refuses to publish a mark into a revision folder or a folder whose name is no page id', () => {
    const page = pageCopy();
    for (const folder of [path.join(page, 'r2'), path.join(path.dirname(page), 'Not_A_Page')]) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, '.declined.md.tmp'), '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n');
      expect(cli(path.join(folder, '.declined.md.tmp')), folder).toEqual({ code: 1, lines: [
        `declined.md: [record] ${path.basename(folder)}: no page folder; a mark is published only into its page folder, whose name is a page id (lower-case letters, digits and single hyphens)`,
        '1 finding(s)',
      ] });
    }
  });

  // Every pattern that reads record text runs in linear time: a run at the end of a question line,
  // which plain() compares with the page, and in a refusal's words costs about eight times as much at 200 KB as at
  // 25 KB, not sixty-four (expectLinear). Each file stays under its 256 KB cap, so it is read.
  it.each([[' '], ['.'], ['ab'], [' .']])('reads a run of %j in the record text in linear time', { timeout: 120_000 }, (unit) => {
    const folders = new Map();
    const withRun = (n) => {
      if (!folders.has(n)) {
        const run = unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
        const page = pageCopy();
        edit(choiceOf(page), /^(- Open questions:\n[ \t]+- q-\d+: )(.*)$/m, `$1$2${run}x`);
        const declined = path.join(freshRoot(), 'declined.md');
        writeFileSync(declined, `# Declined\n\n- Date: 2026-12-08\n- Person's words: "${run}x"\n`);
        folders.set(n, [path.join(page, 'r2'), declined]);
      }
      return folders.get(n);
    };
    expectLinear((n) => { const [rev, declined] = withRun(n); check.checkTarget(rev); cli(declined); }, 25_000, `record text, a run of ${JSON.stringify(unit)}`);
    expect(check.checkTarget(withRun(200_000)[0]).some((f) => f.startsWith('CHOICE.md: [choice] Open questions q-'))).toBe(true);
    expect(cli(withRun(200_000)[1])).toEqual({ code: 0, lines: ['clean: 0 findings'] });
  });

  // A field label on more than one line is a finding: the check reads the first line, a reader may
  // take another.
  it('names a field label that stands on more than one line, in CHOICE.md and in declined.md', () => {
    const page = pageCopy();
    edit(choiceOf(page), /^- Status: awaiting selection$/m, '- Status: awaiting selection\n- Status: selected');
    expect(recordFindings(page)).toEqual(['CHOICE.md: [choice] field "- Status:" stands on more than one line; write it once']);
    const declined = path.join(freshRoot(), 'declined.md');
    writeFileSync(declined, '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "no"\n- Person\'s words: "yes, draw it"\n');
    expect(cli(declined)).toEqual({ code: 1, lines: ['declined.md: [record] "- Person\'s words:" stands on more than one line; write it once', '1 finding(s)'] });
  });

  it('reads each question list as "- q-N: <text>" lines and compares them with the page, its note in brackets (items 19, 20, 25)', () => {
    const page = pageCopy();
    const original = readFileSync(choiceOf(page), 'utf8');
    expect(recordFindings(page)).toEqual([]);
    const cases = [
      [OPEN, '- Open questions: who may change a status; is a data service planned\n', 'CHOICE.md: [choice] field "Open questions" is "none" with no lines under it, or empty with one "- q-N: <text>" line per question under it'],
      [OPEN, '- Open questions:\n', 'CHOICE.md: [choice] field "Open questions" is empty; write "none", or one "- q-N: <text>" line per question under it'],
      ['- Ready answers:\n', '- Ready answers: none\n', 'CHOICE.md: [choice] field "Ready answers" is "none" with no lines under it, or empty with one "- q-N: <text>" line per question under it'],
      ['  - q-1: anyone on the team', '  - 1. anyone on the team', 'CHOICE.md: [choice] Ready answers: the line "1. anyone on the team (suggested), only " is not "- q-N: <text>"'],
      [/^  - q-2: Is a tasks data service .*\n/m, '', 'CHOICE.md: [choice] Open questions lists q-1; the page asks q-1, q-2'],
      ["Who may change a task's status: anyone, or only the assignee?", 'Who may edit a task?', 'CHOICE.md: [choice] Open questions q-1 is not the page\'s question "Who may change a task\'s status: anyone, " (with the part it touches in brackets after it)'],
      [' (the Status select on Task details)', '', 'CHOICE.md: [choice] Open questions q-1 does not end with the page\'s note on the part it touches, "(the Status select on Task details)", word for word'],
      ['(the Status select on Task details)', '()', 'CHOICE.md: [choice] Open questions q-1 ends with empty brackets; name the part the question touches in them, or drop them when the page gives no note'],
      ['anyone on the team (suggested)', 'anyone on the team', 'CHOICE.md: [choice] Ready answers q-1 marks 0 answers "(suggested)"; exactly one'],
      ['anyone on the team (suggested), only the assignee', 'anyone on the team (suggested), only the lead', 'CHOICE.md: [choice] Ready answers q-1 is not the page\'s answers "Anyone on the team (suggested), Only the"'],
    ];
    for (const [from, to, finding] of cases) {
      writeFileSync(choiceOf(page), original);
      edit(choiceOf(page), from, to);
      const found = recordFindings(page);
      expect(found, String(from)).toContain(finding);
    }
  });

  it('checks the Proposal field and leaves the person\'s quoted words out of the placeholder scan (item 20)', () => {
    const page = pageCopy();
    const original = readFileSync(choiceOf(page), 'utf8');
    edit(choiceOf(page), /^- Proposal: .*$/m, '- Proposal: page.html');
    expect(recordFindings(page)).toEqual(['CHOICE.md: [choice] Proposal "page.html" is not "proposal.html", the page of this revision folder']);
    writeFileSync(choiceOf(page), original);
    edit(choiceOf(page), /^- Request: ".*"$/m, '- Request: "Show <Admin> settings."');
    expect(recordFindings(page)).toEqual([]);
    writeFileSync(choiceOf(page), original);
    edit(choiceOf(page), /^- Request: ".*"$/m, '- Request: "<the request in the person\'s own words>"');
    expect(recordFindings(page)).toEqual(['CHOICE.md: [choice] placeholder <the request in the person\'s own words> left']);
  });

  it('checks the questions Decisions cite against this page and, beside it, the revision it replaces (item 19)', () => {
    const page = pageCopy();
    const original = readFileSync(choiceOf(page), 'utf8');
    edit(choiceOf(page), 'open q-2', 'open q-3');
    expect(recordFindings(page)).toEqual(['CHOICE.md: [choice] Decisions leave q-3 open, which is no open question of this page; an open decision waits on a question the page asks']);
    writeFileSync(choiceOf(page), original);
    // q-3 is a question of r1, the revision r2 replaces, which lies beside it.
    edit(choiceOf(page), /^(- Decisions: .*)$/m, '$1; the Done column (your answer to q-3 on r1): accepted');
    const target = check.checkTarget(path.join(page, 'r2'));
    expect(target.filter((f) => f.startsWith('CHOICE.md: '))).toEqual([]);
    expect(target.fileStatus['r1/proposal.html']).toBe('read');
    writeFileSync(choiceOf(page), original);
    edit(choiceOf(page), /^(- Decisions: .*)$/m, '$1; the Done column (your answer to q-4 on r1): accepted');
    expect(recordFindings(page)).toEqual(['CHOICE.md: [choice] Decisions cite q-4, which is no open question of this page or of r1']);
    // Without r1 beside it, only the questions of this page count.
    writeFileSync(choiceOf(page), original);
    edit(choiceOf(page), /^(- Decisions: .*)$/m, '$1; the Done column (your answer to q-3 on r1): accepted');
    rmSync(path.join(page, 'r1'), { recursive: true });
    expect(recordFindings(page)).toContain('CHOICE.md: [choice] Decisions cite q-3, which is no open question of this page');
  });

  it('compares each option line with the page\'s option name and Recommended with its recommended letter', () => {
    const page = pageCopy();
    const findingsOf = (rev) => check.checkTarget(path.join(page, rev)).filter((f) => f.startsWith('CHOICE.md: '));
    const original = readFileSync(choiceOf(page, 'r1'), 'utf8');
    // The right ones: r1 names each option as its heading does and recommends the page's recommended option.
    expect(findingsOf('r1')).toEqual([]);
    const cases = [
      ['- Option b: Cards.', '- Option b: Tiles.', ['CHOICE.md: [choice] Option b does not start with the page\'s name for it, "Cards"']],
      ['- Option b: Cards.', '- Option b: Cardstock.', ['CHOICE.md: [choice] Option b does not start with the page\'s name for it, "Cards"']],
      ['- Option c: Board by status.', '- Option c: board by status.', []],
      ['- Recommended: a,', '- Recommended: b,', ['CHOICE.md: [choice] Recommended "b, for the task list, because the reques" does not start with the page\'s recommended option, a']],
    ];
    for (const [from, to, want] of cases) {
      writeFileSync(choiceOf(page, 'r1'), original);
      edit(choiceOf(page, 'r1'), from, to);
      expect(findingsOf('r1'), to).toEqual(want);
    }
    // One design: Recommended is "none", the page recommending no option.
    expect(findingsOf('r2')).toEqual([]);
    edit(choiceOf(page), /^- Recommended: .*$/m, '- Recommended: a, the table');
    expect(findingsOf('r2')).toEqual(['CHOICE.md: [choice] Recommended is "none" with one design: the page recommends no option']);
  });

  it('names a page lying in the page folder itself and still prints the row of the folder (item 21)', () => {
    const page = pageCopy();
    cpSync(path.join(page, 'r2/proposal.html'), path.join(page, 'proposal.html'));
    expect(cli(page)).toEqual({ code: 1, lines: ['proposal.html: [record] a page in the page folder itself, outside any revision folder; a page lies only in its revision folder (r1, r2, ...)', 'state: awaiting', '1 finding(s)'] });
  });

  it('reports an unfinished highest revision above an unwritten or damaged one, the damaged one by its own line (item 22)', () => {
    const page = pageCopy();
    cpSync(path.join(page, 'r2'), path.join(page, 'r3'), { recursive: true });
    rmSync(choiceOf(page, 'r3'));
    const kept = readFileSync(choiceOf(page), 'utf8');
    rmSync(choiceOf(page));
    expect(cli(page)).toEqual({ code: 1, lines: ['r3: [record] no CHOICE.md, an unfinished revision, above r2, which is not written either; both are kept and reported, never removed', 'state: damaged', '1 finding(s)'] });
    writeFileSync(choiceOf(page), kept);
    edit(choiceOf(page), /^- Revision: r2$/m, '- Revision: r7');
    expect(cli(page)).toEqual({ code: 1, lines: ['r2/CHOICE.md: [record] names Revision "r7", another revision; the record is kept and reported, never removed', 'state: damaged', '1 finding(s)'] });
  });

  it.skipIf(process.platform === 'win32')('refuses a link named as a page id wherever it leads, nowhere or to a file, as a damaged page folder (item 23)', () => {
    const root = freshRoot();
    writeFileSync(path.join(root, 'file.md'), 'kept');
    symlinkSync(path.join(root, 'nowhere'), path.join(root, 'ghost-page'));
    symlinkSync(path.join(root, 'file.md'), path.join(root, 'file-page'));
    for (const name of ['ghost-page', 'file-page']) {
      expect(cli(path.join(root, name)), name).toEqual({ code: 1, lines: [`${name}: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder`, 'state: damaged', '1 finding(s)'] });
    }
  });

  it('words the shared messages the same: Changed since and the answer cards (item 26)', () => {
    // (a) the revision digits clipped in the "Changed since" message.
    const digits = '9'.repeat(45);
    const r2 = readFileSync(path.join(team, 'r2/proposal.html'), 'utf8');
    const long = r2.replace('revision <code>r2</code>', `revision <code>r${digits}</code>`);
    expect(long).not.toBe(r2);
    expect(check.checkPage(long).findings).toContain(`[revision] revision r${digits.slice(0, 40)}... needs the line "Changed since r${'9'.repeat(39)}...: ..." (.changed) in the head`);
    // (b) each card's data-say cut like any value.
    const account = readFileSync(path.join(skill, 'assets/proposals/account-settings/r1/proposal.html'), 'utf8');
    const later = account.replace('data-say="change it first, as written under Changes"', 'data-say="change it later"');
    expect(later).not.toBe(account);
    expect(check.checkPage(later).findings.some((f) => f.includes('(build "Build it as drawn" say "build it as drawn", change "Change it first" say "change it first, as written under Change")'))).toBe(true);
  });

  // The worked examples themselves are checked clean by the examples tests; this one adds the selected record.
  it('keeps the worked example\'s selected record clean, its questions one per line with the page\'s notes (item 25)', () => {
    const page = pageCopy();
    cpSync(path.join(team, 'CHOICE.selected.md'), choiceOf(page));
    expect(cli(page)).toEqual({ code: 0, lines: ['state: selected', 'clean: 0 findings'] });
  });
});

describe('after a choice: no offer or decline mark, the latest skipped.md or the next revision (references/offer.md, "After a choice")', () => {
  const AFTER_CHOICE = 'after a choice no offer or decline mark is written: a request the person wants drawn makes the next revision (references/revise.md), and a refusal or a small request is published as skipped.md (references/record.md, "Marks")';
  const refused = (words, request = 'Add a board view of the tasks.') => `# Skipped\n\n- Date: 2026-12-09\n- Request: "${request}"\n- Reason: "refused"\n- Person's words: "${words}"\n`;
  const OFFER_AGAIN = MARK['offered.md'].replace('Add a Tasks page.', 'Add a board view of the tasks.').replace('2026-12-08', '2026-12-09');
  const DECLINE_AGAIN = MARK['declined.md'].replace('"Forget it."', '"No drawing, just build the board."').replace('2026-12-08', '2026-12-09');
  /** Publishes `text` as `file` the documented way: its temporary file checked, renamed over it only when no line names it. */
  const publishAs = (file, text) => {
    const name = path.basename(file);
    const temp = path.join(path.dirname(file), `.${name}.tmp`);
    writeFileSync(temp, text);
    const out = run(temp);
    const mine = out.lines.filter((l) => l.startsWith(`${name}: `) || l.startsWith(`.${name}.tmp: `));
    if (mine.length) rmSync(temp);
    else renameSync(temp, file);
    return mine;
  };
  /** The worked example up to a selected r1 the documented way: offered, accepted, r1 drawn, r1 selected. */
  const toSelectedR1 = () => {
    const root = fresh('after-choice');
    const page = path.join(root, '.frontx/proposals/team-tasks');
    cpSync(example, page, { recursive: true });
    for (const n of ['CHOICE.selected.md', 'r2']) rmSync(path.join(page, n), { recursive: true });
    rmSync(choice(page, 'r1'));
    // r1 is drawn only after the offer is accepted: it waits outside the page folder until then.
    const drawn = path.join(root, 'r1-drawn');
    renameSync(path.join(page, 'r1'), drawn);
    expect(stateOf(page)).toBe('no-record');
    expect(publishAs(path.join(page, 'offered.md'), MARK['offered.md'])).toEqual([]);
    expect(stateOf(page)).toBe('offered');
    renameSync(drawn, path.join(page, 'r1'));
    expect(stateOf(page)).toBe('uncommitted');
    expect(publishAs(choice(page, 'r1'), recordIn(1, 'awaiting'))).toEqual([]);
    expect(stateOf(page)).toBe('awaiting');
    expect(publishAs(choice(page, 'r1'), recordIn(1, 'selected'))).toEqual([]);
    expect(run(page)).toEqual({ code: 0, lines: ['state: selected', 'clean: 0 findings'] });
    return page;
  };
  const REFUSED_BEFORE_R1 = '[record] Reason "refused" in a page folder with no revision folder: a skip is refused only after a choice; a refusal before the first revision is published as declined.md (references/record.md, "Record a refusal")';
  const refusalOf = (file) => [`${file}: [record] team-tasks: the record is selected; ${file} is not published there: ${AFTER_CHOICE}`];

  it('refuses offered.md and declined.md after a choice, naming skipped.md and the next revision instead; the old offer stays as history', () => {
    const page = toSelectedR1();
    const before = readText(path.join(page, 'offered.md'));
    expect(publishAs(path.join(page, 'offered.md'), OFFER_AGAIN)).toEqual(refusalOf('offered.md'));
    expect(publishAs(path.join(page, 'declined.md'), DECLINE_AGAIN)).toEqual(refusalOf('declined.md'));
    expect(readText(path.join(page, 'offered.md'))).toBe(before);
    expect(existsSync(path.join(page, 'declined.md'))).toBe(false);
    // The same with page findings beside the selected record: page-findings with Status selected takes the same cells.
    rmSync(path.join(page, 'r1/survey.json'));
    expect(stateOf(page)).toBe('page-findings');
    const pf = (file) => [`${file}: [record] team-tasks: the record is page-findings; ${file} is not published there: ${AFTER_CHOICE}`];
    expect(publishAs(path.join(page, 'offered.md'), OFFER_AGAIN)).toEqual(pf('offered.md'));
    expect(publishAs(path.join(page, 'declined.md'), DECLINE_AGAIN)).toEqual(pf('declined.md'));
  });

  it('a refusal of the suggestion is the latest skipped.md with Reason refused and the words, round after round, with no lock', () => {
    const page = toSelectedR1();
    expect(publishAs(path.join(page, 'skipped.md'), refused('No drawing, just build the board.'))).toEqual([]);
    expect(run(page)).toEqual({ code: 0, lines: ['state: selected', 'clean: 0 findings'] });
    // A second round: the next refusal replaces the first, whose words are then gone.
    const second = refused('Not now, add the filter as it is.', 'Add a filter by owner.');
    expect(publishAs(path.join(page, 'skipped.md'), second)).toEqual([]);
    expect(readText(path.join(page, 'skipped.md'))).toBe(second);
    expect(run(page)).toEqual({ code: 0, lines: ['state: selected', 'clean: 0 findings'] });
    // Still no offer mark, and a small change after it is a skip as before.
    expect(publishAs(path.join(page, 'offered.md'), OFFER_AGAIN)).toEqual(refusalOf('offered.md'));
    expect(publishAs(path.join(page, 'skipped.md'), MARK['skipped.md'])).toEqual([]);
    expect(stateOf(page)).toBe('selected');
  });

  it('an agreement makes r2 through uncommitted, with no mark; a refusal after r2 is chosen is a skip again', () => {
    const page = toSelectedR1();
    cpSync(path.join(page, 'r1'), path.join(page, 'r2'), { recursive: true, filter: (src) => path.basename(src) !== 'CHOICE.md' });
    for (const f of ['proposal.html', 'survey.json']) writeFileSync(path.join(page, 'r2', f), readText(path.join(example, 'r2', f)));
    expect(stateOf(page)).toBe('uncommitted');
    const r2 = set(readText(path.join(example, 'r2/CHOICE.md')), 'Request', '"Show the list as cards."');
    expect(publishAs(choice(page, 'r2'), r2)).toEqual([]);
    expect(stateOf(page)).toBe('replace-pending');
    expect(publishAs(choice(page, 'r1'), set(recordIn(1, 'selected'), 'Status', 'replaced'))).toEqual([]);
    expect(run(page)).toEqual({ code: 0, lines: ['state: awaiting', 'clean: 0 findings'] });
    expect(MARK_FILES.filter((m) => m !== 'offered.md' && existsSync(path.join(page, m)))).toEqual([]);
    // r2 chosen: the next substantial request, refused, is the latest skip; an offer mark is still refused.
    const chosen = SELECTION.reduce((t, l) => set(t, l, new RegExp(`^- ${l}: (.*)$`, 'm').exec(donor)[1]), set(r2, 'Status', 'selected'));
    expect(publishAs(choice(page, 'r2'), chosen)).toEqual([]);
    expect(stateOf(page)).toBe('selected');
    expect(publishAs(path.join(page, 'skipped.md'), refused('Leave it as it is.'))).toEqual([]);
    expect(publishAs(path.join(page, 'offered.md'), OFFER_AGAIN)).toEqual(refusalOf('offered.md'));
    expect(run(page)).toEqual({ code: 0, lines: ['state: selected', 'clean: 0 findings'] });
  });

  it('holds the Reason of skipped.md to the closed list, and a refusal to its words', () => {
    const page = path.join(fresh('skip-reason'), '.frontx/proposals/team-tasks');
    mkdirSync(page, { recursive: true });
    const mark = path.join(page, 'skipped.md');
    const LIST = '"the person already gave the design", "the change is small", "refused"';
    const WORDS = 'skipped.md: [record] "- Person\'s words:" is missing or not quoted word for word, in double quotes: a skip with Reason "refused" carries the refusal word for word';
    // This page folder has no revision folder, so every refused skip here also carries that finding (the test below).
    const NO_CHOICE = `skipped.md: ${REFUSED_BEFORE_R1}`;
    const base = MARK['skipped.md'];
    for (const [what, text, want] of [
      ['refused, with the words', refused('No drawing, thanks.'), [NO_CHOICE]],
      ['refused, no words line', base.replace('"the change is small"', '"refused"'), [WORDS, NO_CHOICE]],
      ['refused, the words line empty', `${base.replace('"the change is small"', '"refused"')}- Person's words:\n`, [WORDS, NO_CHOICE]],
      ['refused, the words an empty quote', `${base.replace('"the change is small"', '"refused"')}- Person's words: ""\n`, [WORDS, NO_CHOICE]],
      ['a Reason outside the list', base.replace('"the change is small"', '"the person said no"'), [`skipped.md: [record] "- Reason:" is "the person said no", not one of ${LIST} (references/record.md, "Marks")`]],
      ['a refusal in free text is not a refusal', base.replace('"the change is small"', '"refused, the person wants it built now"'), [`skipped.md: [record] "- Reason:" is "refused, the person wants it built now", not one of ${LIST} (references/record.md, "Marks")`]],
      ['a small change, no words line', base, []],
      ['the design given, no words line', base.replace('"the change is small"', '"the person already gave the design"'), []],
    ]) {
      writeFileSync(mark, text);
      expect(run(mark).lines.slice(0, -1), what).toEqual(want);
      expect(stateOf(page), what).toBe(want.length ? 'damaged' : 'skipped');
    }
  });

  it('takes no skip with Reason refused in a page folder with no revision folder, naming declined.md instead', () => {
    // No choice was made there, so the refusal is the offer's: declined.md (references/record.md, "Record a refusal").
    const page = path.join(fresh('refused-before-r1'), '.frontx/proposals/team-tasks');
    mkdirSync(page, { recursive: true });
    const words = refused('No drawing, thanks.');
    expect(publishAs(path.join(page, 'skipped.md'), words)).toEqual([
      'skipped.md: [record] team-tasks: the record is no-record; published, it would leave the record damaged: a drawing starts r1 (references/propose.md); a refusal before r1 comes only after an offer, so offered.md is published first (references/offer.md); a refusal of an r1 taken at once hands the build back with no mark',
      `.skipped.md.tmp: ${REFUSED_BEFORE_R1}`,
    ]);
    expect(existsSync(path.join(page, 'skipped.md'))).toBe(false);
    writeFileSync(path.join(page, 'skipped.md'), words);
    expect(run(page)).toEqual({ code: 1, lines: [`skipped.md: ${REFUSED_BEFORE_R1}`, 'state: damaged', '1 finding(s)'] });
  });

  it('reads the list of Reasons from one constant, the one record.md writes once', () => {
    const marks = readText(path.join(skill, 'references/record.md')).split('\n## Marks\n')[1];
    const sentence = /Reason takes exactly one of these values, the closed list the check holds: ([^.]*)\./.exec(marks)[1];
    expect([...sentence.matchAll(/`"([^"`]+)"`/g)].map((m) => m[1])).toEqual(check.SKIP_REASONS);
    expect(marks.match(/closed list the check holds/g)).toHaveLength(1);
  });
});

describe('the Kit version of the record', () => {
  // The record of the worked example's r2, selected: the state a build hand-off is read in.
  const selected = recordIn(2, 'selected');
  const found = (text) => check.checkChoice(text, { options: null }).filter((f) => f.includes('Kit version'));

  it.each([
    ['banana', 'no version at all'],
    ['@gears-frontx/ui-kit', 'the kit named, no version'],
    ['@gears-frontx/ui-kit latest', 'a word where the version stands'],
    ['0.7', 'two numbers, no patch'],
    // The placeholder rule reads these with the inline code and the address
    // form removed, so it reports none of them; the Kit version check must
    // then see the version half the same way and name the value once.
    ['`<version>`', 'the whole value in inline code'],
    ['@gears-frontx/ui-kit `<version>`', 'the version in inline code'],
    ['garbage /x/<id>', 'a placeholder an address form covers'],
  ])('names a Kit version of %s (%s) as one finding with the expected form', (value, what) => {
    const list = found(set(selected, 'Kit version', value));
    expect(list, what).toHaveLength(1);
    expect(list[0], what).toContain('"Kit version" is not "@gears-frontx/ui-kit <version>" or a bare "<version>"');
  });

  it('takes the kit named and a bare version clean, a prerelease included', () => {
    for (const value of ['@gears-frontx/ui-kit 0.7.1', '0.7.1', '@gears-frontx/ui-kit 1.0.0-alpha.2', '1.0.0-alpha.2']) {
      expect(found(set(selected, 'Kit version', value)), value).toEqual([]);
    }
  });

  it('reports a placeholder value once, by the placeholder rule alone', () => {
    for (const value of [
      '<@gears-frontx/ui-kit version from node_modules/@gears-frontx/ui-kit/package.json>',
      '<@gears-frontx/ui-kit version from its package.json>',
      // The form the finding message itself suggests: a value that holds a placeholder
      // but is not entirely one is still the placeholder rule's finding alone.
      '@gears-frontx/ui-kit <version>',
    ]) {
      const list = check.checkChoice(set(selected, 'Kit version', value), { options: null });
      expect(list.filter((f) => f.includes('placeholder')), value).toHaveLength(1);
      expect(found(set(selected, 'Kit version', value)), value).toEqual([]);
    }
  });
});

describe('the Kit version of the bundled example records', () => {
  // template-shell/package.json pins the kit the examples were drawn with: every bundled record names that pin, so
  // a kit update that moves the pin cannot leave a record behind.
  const pin = JSON.parse(readText(path.join(here, '../../template-shell/package.json'))).dependencies['@gears-frontx/ui-kit'];
  const records = readdirSync(path.join(skill, 'assets/proposals')).flatMap((page) => {
    const dir = path.join(skill, 'assets/proposals', page);
    return ['CHOICE.selected.md', ...readdirSync(dir).filter((n) => /^r\d+$/.test(n)).map((n) => `${n}/CHOICE.md`)]
      .filter((n) => existsSync(path.join(dir, n)))
      .map((n) => [`${page}/${n}`, readText(path.join(dir, n))]);
  });
  const kitFindings = (text) => check.checkChoice(text, { options: null }).filter((f) => f.includes('Kit version'));

  it('holds the six records the skill ships', () => {
    expect(records.map(([name]) => name).sort()).toEqual([
      'account-settings/r1/CHOICE.md',
      'docs-redesign/r1/CHOICE.md',
      'invite-teammate/r1/CHOICE.md',
      'team-tasks/CHOICE.selected.md',
      'team-tasks/r1/CHOICE.md',
      'team-tasks/r2/CHOICE.md',
    ]);
  });

  it('names the pinned version in every one of them, in the form the check takes', () => {
    for (const [name, text] of records) {
      const value = /^- Kit version: (.*)$/m.exec(text)?.[1];
      expect(value, name).toBe(`@gears-frontx/ui-kit ${pin}`);
      expect(kitFindings(text), name).toEqual([]);
    }
  });
});

describe('the States to build and Data fields of a selected record against the page', () => {
  const copyOf = () => {
    const page = path.join(fresh('handoff'), '.frontx/proposals/team-tasks');
    cpSync(example, page, { recursive: true });
    rmSync(path.join(page, 'CHOICE.selected.md'));
    return page;
  };
  // The States or Data section of the r2 page goes, its entry in the position cue with it, so the page stays a page.
  const withoutSection = (page, id) => {
    const file = path.join(page, 'r2/proposal.html');
    writeFileSync(file, readText(file)
      .replace(new RegExp(`\\n<section class="sec" id="${id}">[\\s\\S]*?\\n</section>`), '')
      .replace(`<li><a href="#${id}">`, '<li data-gone>'));
  };
  const select = (page) => writeFileSync(choice(page, 'r2'), donor);
  const recordFindings = (page) => run(page).lines.filter((l) => l.startsWith('r2/CHOICE.md: [choice]'));
  const NONE_REASON = 'none: the page has no loading, empty or error state';

  it('holds a filled States to build against the page: with no States section on it the list comes from nowhere', () => {
    const page = copyOf();
    select(page);
    expect(recordFindings(page)).toEqual([]);
    withoutSection(page, 'states');
    expect(recordFindings(page)).toEqual(['r2/CHOICE.md: [choice] "States to build" lists states, but the page has no States section they could come from; add the section to the page or correct the field']);
  });

  it('asks for the reason on a bare none, and takes "none: <reason>" when the page has no States section', () => {
    const page = copyOf();
    withoutSection(page, 'states');
    select(page);
    writeFileSync(choice(page, 'r2'), set(donor, 'States to build', 'none'));
    expect(recordFindings(page)).toEqual(['r2/CHOICE.md: [choice] "States to build" is "none"; when the page has no States section write "none: <reason>", why it has none']);
    writeFileSync(choice(page, 'r2'), set(donor, 'States to build', NONE_REASON));
    expect(recordFindings(page)).toEqual([]);
  });

  it('holds "none", with or without a reason, against a page that has a States section', () => {
    const page = copyOf();
    select(page);
    const finding = 'r2/CHOICE.md: [choice] "States to build" is "none" once selected, but the page has a States section; list every state it draws (a state the data cannot produce stays out)';
    for (const value of ['none', NONE_REASON]) {
      writeFileSync(choice(page, 'r2'), set(donor, 'States to build', value));
      expect(recordFindings(page), value).toEqual([finding]);
    }
  });

  // A state can be named with the word ("None selected"): the list it opens is no "none".
  it('holds States to build whose first state starts with none as the states it names, not as none', () => {
    const page = copyOf();
    const value = 'None selected (toolbar hidden), loading, empty';
    writeFileSync(choice(page, 'r2'), set(donor, 'States to build', value));
    expect(recordFindings(page)).toEqual([]);
    withoutSection(page, 'states');
    expect(recordFindings(page)).toEqual(['r2/CHOICE.md: [choice] "States to build" lists states, but the page has no States section they could come from; add the section to the page or correct the field']);
    for (const none of ['none', 'None.', 'none - static page']) {
      writeFileSync(choice(page, 'r2'), set(donor, 'States to build', none));
      expect(recordFindings(page), none).toEqual(['r2/CHOICE.md: [choice] "States to build" is "none"; when the page has no States section write "none: <reason>", why it has none']);
    }
  });

  it('holds "none: <reason>" against no page at all too: a chosen page needs its states, reason or not', () => {
    const page = copyOf();
    select(page);
    writeFileSync(choice(page, 'r2'), set(donor, 'States to build', NONE_REASON));
    rmSync(path.join(page, 'r2', 'proposal.html'));
    // The revision folder alone: no page beside the record, so the field has
    // nothing to be held against and "none" cannot be, whatever reason says.
    expect(run(path.join(page, 'r2')).lines).toEqual([
      'proposal.html: [record] missing',
      'CHOICE.md: [choice] "States to build" cannot be "none" once selected: the build of the chosen page needs it',
      '2 finding(s)',
    ]);
  });

  it('holds Data fields against the page the same way: no Data section, no fields the list could come from', () => {
    const page = copyOf();
    select(page);
    withoutSection(page, 'data');
    expect(recordFindings(page)).toEqual(['r2/CHOICE.md: [choice] "Data fields" lists fields, but the page has no Data section they could come from; add the section to the page or correct the field']);
    writeFileSync(choice(page, 'r2'), set(donor, 'Data fields', 'none'));
    expect(recordFindings(page)).toEqual([]);
  });

  // An answer that only starts with "none" names fields ("None of these exist today: title, owner; ..."), so it is
  // a filled list, never "none": held against the page both ways, and "none: <reason>" stays the none it is.
  it('holds a Data fields answer that only starts with none as the fields it names, not as none', () => {
    const page = copyOf();
    const value = 'None of these exist today: title, owner; needs a new data request, to be agreed';
    select(page);
    writeFileSync(choice(page, 'r2'), set(donor, 'Data fields', value));
    expect(recordFindings(page)).toEqual([]);
    withoutSection(page, 'data');
    expect(recordFindings(page)).toEqual(['r2/CHOICE.md: [choice] "Data fields" lists fields, but the page has no Data section they could come from; add the section to the page or correct the field']);
    writeFileSync(choice(page, 'r2'), set(donor, 'Data fields', 'none: the page shows no data'));
    expect(recordFindings(page)).toEqual([]);
  });

  // A none is the word at the start that no other word follows: the text ends, or white space and then punctuation.
  // "None of these exist today: ..." stays the filled list it names.
  it('takes a none answer with punctuation as none', () => {
    const page = copyOf();
    withoutSection(page, 'data');
    select(page);
    for (const value of ['None.', 'none (static page)', 'none - static page']) {
      writeFileSync(choice(page, 'r2'), set(donor, 'Data fields', value));
      expect(recordFindings(page), value).toEqual([]);
    }
    const value = 'None of these exist today: title, owner';
    writeFileSync(choice(page, 'r2'), set(donor, 'Data fields', value));
    expect(recordFindings(page)).toEqual(['r2/CHOICE.md: [choice] "Data fields" lists fields, but the page has no Data section they could come from; add the section to the page or correct the field']);
  });

  it('keeps the rules of a record not selected yet: an awaiting record is clean without both sections', () => {
    const page = copyOf();
    withoutSection(page, 'states');
    withoutSection(page, 'data');
    expect(recordFindings(page)).toEqual([]);
  });
});
