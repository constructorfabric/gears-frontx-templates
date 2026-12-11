/**
 * The publish check of references/record.md, "Publishing": every cell of the publish table (publish-cases.mjs, shared
 * by the two skills byte for byte, and this skill's own mark cells), run through check-proposal.mjs main on a copy of the
 * worked example, then published with mv -f when it is allowed; and the cases the guarantee names: the physical
 * destination decides, whatever spelling or link reached it.
 *
 * The body below the header is the same in both skills, the header naming the skill; it holds the check's exit code
 * before it publishes: 0 and clean, or 1 with findings of the shown page alone for a CHOICE.md; and exit 0 for the r5
 * comparison.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { CASES, COLUMNS, LAYOUTS, TABLE, TITLE } from './publish-cases.mjs';

// The skill: where it lies, its name in the shared table, its record folder, its look file and its own mark cells.
const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
const SKILL = '149';
const RECORDS = '.frontx/proposals';
const LOOK = 'survey.json';
const OWN = await import('./publish-marks-cases.mjs');

const check = await import(pathToFileURL(path.join(skill, 'scripts/check-proposal.mjs')).href);
const example = path.join(skill, 'assets/proposals/team-tasks');
const readText = (p) => readFileSync(p, 'utf8');
const BASES = { awaiting: readText(path.join(example, 'r2/CHOICE.md')), selected: readText(path.join(example, 'CHOICE.selected.md')), r1: readText(path.join(example, 'r1/CHOICE.md')) };
const ALL_COLUMNS = { ...COLUMNS, ...(OWN?.MARK_COLUMNS ?? {}) };
const ALL_LAYOUTS = { ...LAYOUTS, ...(OWN?.MARK_LAYOUTS ?? {}) };
// Symbolic links need a privilege on Windows: those cases run elsewhere.
const canLink = process.platform !== 'win32';
// The real temp folder: an absolute path given to main passes no system link (macOS /var).
const tmpRoot = realpathSync(os.tmpdir());
const made = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); }, 60_000);

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A record from its recipe (publish-cases.mjs); in a revision other than r2, its Revision and Replaces follow it. */
function record({ from, set = {}, drop = [], title = null }, rev) {
  let text = BASES[from];
  if (title !== null) text = text.replace(/^# .*$/m, title);
  const auto = rev && from !== 'r1' && rev !== 'r2' && /^r\d+$/.test(rev) ? { Revision: rev, Replaces: `r${Number(rev.slice(1)) - 1}` } : {};
  for (const [label, value] of Object.entries({ ...auto, ...set })) text = text.replace(new RegExp(`^- ${esc(label)}:.*$`, 'm'), value === '' ? `- ${label}:` : `- ${label}: ${value}`);
  for (const label of drop) text = text.replace(new RegExp(`^- ${esc(label)}:.*\\n`, 'm'), '');
  return text;
}
/** A copy of the worked example laid out by `steps`; the page folder is <T>/<records>/team-tasks. */
function lay(steps) {
  const T = mkdtempSync(path.join(tmpRoot, 'fx-publish-'));
  made.push(T);
  const page = path.join(T, RECORDS, 'team-tasks');
  cpSync(example, page, { recursive: true });
  rmSync(path.join(page, 'CHOICE.selected.md'));
  for (const [op, rel, arg] of steps) {
    const at = path.join(page, rel.replace('{look}', LOOK));
    if (op === 'rm') rmSync(at, { recursive: true });
    else if (op === 'text') writeFileSync(at, arg);
    else if (op === 'write') writeFileSync(at, record(arg, rel.split('/')[0]));
    else if (op === 'copy') {
      // A new revision from r2, as references/revise.md makes it: every file but CHOICE.md, the page naming its own folder.
      mkdirSync(path.join(page, arg));
      cpSync(path.join(at, LOOK), path.join(page, arg, LOOK));
      writeFileSync(path.join(page, arg, 'proposal.html'), readText(path.join(at, 'proposal.html')).replaceAll('<code>r2</code>', `<code>${arg}</code>`).replaceAll('revision r2)', `revision ${arg})`).replace('Changed since r1:', `Changed since r${Number(arg.slice(1)) - 1}:`));
    }
    else throw new Error(`no step ${op}`);
  }
  return { T, page };
}
const run = (target) => {
  const lines = [];
  const code = check.main([target], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
  return { code, lines };
};
/** Runs main from `dir` as a shell working there would: process.cwd() its real path, PWD as it is spelled. */
function mainIn(dir, args) {
  const before = { cwd: process.cwd(), pwd: process.env.PWD };
  const lines = [];
  process.chdir(dir);
  process.env.PWD = dir;
  try {
    return { code: check.main(args, { log: (l) => lines.push(l), error: (l) => lines.push(l) }), lines };
  } finally {
    process.chdir(before.cwd);
    if (before.pwd === undefined) delete process.env.PWD; else process.env.PWD = before.pwd;
  }
}
const stateOf = (page) => {
  const { lines } = run(page);
  const line = lines.at(-2) ?? '';
  return line.startsWith('state: ') ? line.slice('state: '.length) : `no state line: ${lines.join(' | ')}`;
};
/** Every file of the page folder but the temporary ones, with its bytes: what a refusal leaves as it was. */
function snapshot(page) {
  const out = {};
  for (const rel of readdirSync(page, { recursive: true })) {
    if (String(rel).endsWith('.tmp')) continue;
    const s = lstatSync(path.join(page, rel));
    out[rel] = s.isSymbolicLink() ? 'link' : s.isFile() ? readText(path.join(page, rel)) : 'dir';
  }
  return out;
}
const wantOf = (w) => (typeof w === 'string' ? { want: w } : 'want' in w ? w : { want: w[SKILL] });

/**
 * One publication: the layout laid out and its state checked, the temporary file written, the check run on it; an
 * allowed one is published with mv -f and the page folder's state read again, a refused one leaves every file as it was.
 */
function publish({ layout: name, steps, state: givenState, H: givenH, file, into, record: recipe, text, want, says }) {
  const layout = steps ? { steps, state: givenState, H: givenH } : ALL_LAYOUTS[name];
  const state = layout.state ?? name;
  const { page } = lay(layout.steps);
  expect(stateOf(page), 'the state laid out').toBe(state);
  const rev = into === 'H' ? layout.H : into === 'L' ? layout.L : into;
  const folder = rev && rev !== 'page' ? path.join(page, rev) : page;
  const dest = folder === page ? 'team-tasks' : `team-tasks/${rev}`;
  const tmp = path.join(folder, `.${file}.tmp`);
  const target = path.join(folder, file);
  writeFileSync(tmp, text ?? record(recipe, rev));
  const before = snapshot(page);
  const out = run(tmp);
  const [kind, after] = want.split(':');
  const refusals = (lines) => lines.filter((l) => l.startsWith(`${file}: [record] ${dest}: `) || l.startsWith(`${file}: [record] ${path.basename(RECORDS)}/`));
  if (kind === 'allowed') {
    // The content check that follows may name the shown page; no line names the file published.
    expect(out.lines.filter((l) => l.startsWith(`${file}: `) || l.startsWith(`.${file}.tmp: `)), out.lines.join('\n')).toEqual([]);
    // The check allowed it: clean, or, for a CHOICE.md only (references/record.md, "Entering again"), findings of the
    // shown page and its look record alone. An input error (exit 2) or any other line is no permission to publish.
    if (out.code === 0) expect(out.lines.at(-1), out.lines.join('\n')).toBe('clean: 0 findings');
    else {
      const findings = out.lines.slice(0, -1);
      expect([file, out.code, out.lines.at(-1)], out.lines.join('\n')).toEqual(['CHOICE.md', 1, `${findings.length} finding(s)`]);
      for (const line of findings) expect(line, out.lines.join('\n')).toMatch(new RegExp(`^(?:proposal\\.html|${esc(LOOK)}): \\[`));
    }
    execFileSync('mv', ['-f', tmp, target]);
    expect(stateOf(page), 'the state once published').toBe(after);
    return;
  }
  expect(out.code, out.lines.join('\n')).toBe(1);
  const head = {
    'no-revision': `${file}: [record] ${path.basename(RECORDS)}/team-tasks: no revision folder; `,
    'damaged-group': `${file}: [record] ${dest}: the record is ${state}; nothing is published over it: `,
    'refused-status': `${file}: [record] ${dest}: `,
  }[kind] ?? `${file}: [record] ${dest}: the record is ${state}; `;
  expect(out.lines[0], out.lines.join('\n')).toMatch(new RegExp(`^${esc(head)}`));
  const part = says ?? { 'same-only': 'only the same bytes are published over it', 'create-exists': 'is there already and is never rewritten', L: 'is below the highest revision' }[kind];
  if (part) expect(out.lines[0]).toContain(part);
  // Nothing was written: the check never writes, and the refused file is not published.
  expect(snapshot(page)).toEqual(before);
  if (kind === 'same-only' || kind === 'create-exists' || kind === 'damaged-group') {
    // The same bytes again: allowed outside the damaged group (its content still checked), refused inside it. Only a
    // damaged-group cell may have no file there to repeat (a mark not yet published); any other skip is a failure.
    if (!existsSync(target)) { expect(kind, `${file} is not there to publish again`).toBe('damaged-group'); return; }
    writeFileSync(tmp, readFileSync(target));
    const again = run(tmp);
    if (kind === 'damaged-group') expect(again.lines[0]).toMatch(new RegExp(`^${esc(head)}`));
    else expect(refusals(again.lines), again.lines.join('\n')).toEqual([]);
  }
}

describe('the publish table, cell by cell', () => {
  const tables = [TABLE, OWN?.MARK_TABLE ?? {}];
  const rows = [...new Set(tables.flatMap((t) => Object.keys(t)))];
  const cells = rows.flatMap((row) => Object.keys(ALL_COLUMNS).flatMap((column) => {
    const given = tables.map((t) => t[row]?.[column]).find((w) => w !== undefined);
    if (given === undefined) return [];
    const { want, record: own, says } = wantOf(given);
    const spec = ALL_COLUMNS[column];
    return [[`${row} x ${column}: ${want}`, { layout: row, ...spec, into: spec.file === 'CHOICE.md' && !ALL_LAYOUTS[row].H ? 'page' : spec.into, record: own ?? spec.record, want, says }]];
  }));

  it('covers every shared cell: each row of the table against each shared column', () => {
    for (const row of Object.keys(TABLE)) expect(Object.keys(TABLE[row]).sort(), row).toEqual(Object.keys(COLUMNS).sort());
  });

  // Each row in full, the shared table and this skill's own mark table together: every column but the cells the skill
  // lists as absent on purpose (OWN.ABSENT_CELLS), so a cell dropped from either table is noticed.
  it('covers every cell of every row, the shared table and the skill\'s own, but the cells listed as absent', () => {
    for (const row of rows) {
      const given = Object.keys(ALL_COLUMNS).filter((column) => tables.some((t) => t[row]?.[column] !== undefined));
      const absent = OWN?.ABSENT_CELLS?.[row] ?? [];
      expect(given.sort(), row).toEqual(Object.keys(ALL_COLUMNS).filter((column) => !absent.includes(column)).sort());
    }
  });

  it.each(cells)('%s', (_, c) => publish(c));
});

describe('the repair rule, the Status-only replacement and the predecessor of a new revision', () => {
  it.each(CASES.map((c) => [c.name, c]))('%s', (_, c) => publish(c));
});

describe('the state function the publish check relies on', () => {
  it.skipIf(!canLink)('names a page folder damaged when a linked declined.md lies beside an unfinished highest revision', () => {
    const { T, page } = lay(LAYOUTS.uncommitted.steps);
    expect(stateOf(page)).toBe('uncommitted');
    writeFileSync(path.join(T, 'elsewhere.md'), 'kept');
    symlinkSync(path.join(T, 'elsewhere.md'), path.join(page, 'declined.md'));
    expect(run(page).lines.slice(-3)).toEqual(['declined.md: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder', 'state: damaged', '1 finding(s)']);
  });
});

describe.skipIf(!canLink)('the physical destination decides, whatever spelling reached it', () => {
  it('cd into r3, a link to its sibling r2 (selected): relative and $PWD spellings give one answer, refused, naming r2', () => {
    const { page } = lay(LAYOUTS.selected.steps);
    const kept = readFileSync(path.join(page, 'r2/CHOICE.md'));
    symlinkSync('r2', path.join(page, 'r3'));
    writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), record({ from: 'awaiting' }, 'r3'));
    const spelled = path.join(page, 'r3');
    const relative = mainIn(spelled, ['.CHOICE.md.tmp']);
    const pwd = mainIn(spelled, [`${spelled}/.CHOICE.md.tmp`]);
    expect(relative).toEqual(pwd);
    expect(relative.code).toBe(1);
    expect(relative.lines[0]).toBe('CHOICE.md: [record] team-tasks/r2: the record is damaged; nothing is published over it: report the findings with the folder\'s absolute path and ask the person what to do');
    expect(readFileSync(path.join(page, 'r2/CHOICE.md')).equals(kept)).toBe(true);
  });

  it('page-a/r3, a link to page-b/r2: the state of page-b decides, whatever page-a holds', () => {
    const { T, page } = lay(LAYOUTS.selected.steps);
    const other = path.join(T, RECORDS, 'other-page');
    mkdirSync(other);
    symlinkSync(path.join(page, 'r2'), path.join(other, 'r3'));
    writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), record({ from: 'selected', title: TITLE }, 'r2'));
    const spelled = path.join(other, 'r3');
    const relative = mainIn(spelled, ['.CHOICE.md.tmp']);
    expect(mainIn(spelled, [`${spelled}/.CHOICE.md.tmp`])).toEqual(relative);
    expect(relative.lines[0]).toBe('CHOICE.md: [record] team-tasks/r2: the record is selected; only the same bytes are published over it: a new request makes a new revision (references/revise.md); the chosen revision keeps its record');
    // The page the link lies in is damaged by it, and its state is never read for the destination.
    expect(stateOf(other)).toBe('damaged');
  });

  it('a sibling r3 -> r2 below sound r4 and r5: the page is not damaged by the old link; r2 is refused by position, r5 follows its own state', () => {
    const { page } = lay([
      ['write', 'r2/CHOICE.md', { from: 'selected' }],
      ['copy', 'r2', 'r4'], ['write', 'r4/CHOICE.md', { from: 'awaiting', set: { Status: 'replaced', "Person's words": '"Show me the cards too."' } }],
      ['copy', 'r2', 'r5'], ['write', 'r5/CHOICE.md', { from: 'awaiting' }],
    ]);
    symlinkSync('r2', path.join(page, 'r3'));
    expect(stateOf(page)).toBe('awaiting');
    writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), record({ from: 'selected', title: TITLE }, 'r2'));
    expect(run(path.join(page, 'r2/.CHOICE.md.tmp')).lines[0]).toBe('CHOICE.md: [record] team-tasks/r2: the record is awaiting; r2 is below the highest revision r5, which takes no publication but its Status alone when the highest one replaces it (replace-pending)');
    // From physical r2, ../r5 reaches the highest revision without the link: r5's state decides, and it takes the answer.
    writeFileSync(path.join(page, 'r5/.CHOICE.md.tmp'), record({ from: 'selected' }, 'r5'));
    const fromR2 = mainIn(path.join(page, 'r2'), ['../r5/.CHOICE.md.tmp']);
    expect(fromR2).toEqual(run(path.join(page, 'r5/.CHOICE.md.tmp')));
    expect(fromR2.code, fromR2.lines.join('\n')).toBe(0);
    expect(fromR2.lines.filter((l) => l.startsWith('CHOICE.md: ')), fromR2.lines.join('\n')).toEqual([]);
    execFileSync('mv', ['-f', path.join(page, 'r5/.CHOICE.md.tmp'), path.join(page, 'r5/CHOICE.md')]);
    expect(stateOf(page)).toBe('selected');
  });
});

describe('from an ordinary folder, the documented commands', () => {
  const publishFrom = (T, rev, text) => {
    writeFileSync(path.join(T, RECORDS, 'team-tasks', rev, '.CHOICE.md.tmp'), text);
    return mainIn(T, [`${RECORDS}/team-tasks/${rev}/.CHOICE.md.tmp`]);
  };

  it('refuses a different selected record over a selected one, and a selected one over a declined revision', () => {
    const sel = lay(LAYOUTS.selected.steps);
    expect(publishFrom(sel.T, 'r2', record({ from: 'selected', set: { 'Requested changes': 'the due date first' } }, 'r2')).lines[0]).toBe('CHOICE.md: [record] team-tasks/r2: the record is selected; Requested changes is "none" there and would change: a filled decision field never changes; ask the person');
    const dec = lay(LAYOUTS['revision-declined'].steps);
    expect(publishFrom(dec.T, 'r2', record({ from: 'selected' }, 'r2')).lines[0]).toBe('CHOICE.md: [record] team-tasks/r2: the record is revision-declined; Status is "declined" there and would change: a filled decision field never changes; ask the person');
  });

  it('allows the same bytes over a selected record, and still reports the findings of the shown page', () => {
    const { T, page } = lay(LAYOUTS['page-findings-selected'].steps);
    const out = publishFrom(T, 'r2', readText(path.join(page, 'r2/CHOICE.md')));
    expect(out.code).toBe(1);
    expect(out.lines.filter((l) => l.startsWith('CHOICE.md: '))).toEqual([]);
    expect(out.lines).toContain(`${LOOK}: [record] missing`);
  });
});
