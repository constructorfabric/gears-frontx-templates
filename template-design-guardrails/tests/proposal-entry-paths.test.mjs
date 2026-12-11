/**
 * Paths through the record of the frontx-design-proposal skill that span more than one entry, each run the way an agent
 * runs it: every command a child process (node on the skill's scripts, sh on the commands the references give), the
 * state read from the `state:` line the check prints.
 *
 * - `surveyed` (references/record.md, "Entering again", row 6): the survey written and the framing questions asked,
 *   kept for the next entry, in r1 and in a later revision.
 * - a record whose Status is missing, unknown or mixed (row 11): its one way out, the answer published as the next
 *   revision with Replaces naming it, and the publication after that.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
const CHECK = path.join(skill, 'scripts/check-proposal.mjs');
const SURVEY = path.join(skill, 'scripts/survey-app.mjs');
const example = path.join(skill, 'assets/proposals/team-tasks');
const readText = (p) => readFileSync(p, 'utf8');
// The real temp folder: a path through a system link (macOS /var) is refused by the check.
const tmpRoot = realpathSync(os.tmpdir());
const made = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); }, 60_000);
const canLink = process.platform !== 'win32';

/** A project folder with a package.json and an empty .frontx/proposals. */
function project() {
  const root = mkdtempSync(path.join(tmpRoot, 'fx-paths-'));
  made.push(root);
  writeFileSync(path.join(root, 'package.json'), '{ "name": "paths" }\n');
  mkdirSync(path.join(root, '.frontx/proposals'), { recursive: true });
  return root;
}
const node = (root, script, args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });
/** The check run from the project root: exit code and output lines. */
const check = (root, target) => {
  const r = node(root, CHECK, [target]);
  return { code: r.status, lines: `${r.stdout}${r.stderr}`.trimEnd().split('\n') };
};
const stateOf = (root, page) => {
  const { lines } = check(root, page);
  const line = lines.at(-2) ?? '';
  return line.startsWith('state: ') ? line.slice('state: '.length) : `no state line: ${lines.join(' | ')}`;
};

describe('surveyed: the framing questions asked after the survey, kept for the next entry', () => {
  const OFFERED = '# Offered\n\n- Date: 2026-12-08\n- Offer: "Want to see the Tasks page drawn before it is built?"\n- Request: "Add a Tasks page."\n';

  it('the offer accepted, the survey written, the questions asked: the next entry reads surveyed and keeps r1', () => {
    const root = project();
    const page = '.frontx/proposals/tasks';
    mkdirSync(path.join(root, page));
    writeFileSync(path.join(root, page, 'offered.md'), OFFERED);
    expect(stateOf(root, page)).toBe('offered');
    // The step taken: the survey of references/propose.md, step 1, with the request kept beside it.
    const survey = node(root, SURVEY, ['--project', '.', '--out', `${page}/r1/survey.json`, '--request', 'Add a Tasks page.']);
    expect(survey.status, survey.stderr).not.toBe(2);
    expect(JSON.parse(readText(path.join(root, page, 'r1/survey.json'))).request).toBe('Add a Tasks page.');
    // The questions asked, the turn over. The next entry: the folder is kept, the marks beside it decide nothing.
    expect(check(root, page)).toEqual({ code: 1, lines: ['r1: [record] survey.json alone: the framing questions were asked; kept, the next entry continues at references/propose.md, step 2, the survey not run again', 'state: surveyed', '1 finding(s)'] });
    expect(readdirSync(path.join(root, page, 'r1'))).toEqual(['survey.json']);
    // The survey is not run again over it.
    const again = node(root, SURVEY, ['--project', '.', '--out', `${page}/r1/survey.json`]);
    expect(again.status).toBe(2);
    expect(again.stderr).toContain("the page folder's entry state is surveyed");
    expect(JSON.parse(readText(path.join(root, page, 'r1/survey.json'))).request).toBe('Add a Tasks page.');
  });

  it('a refusal while surveyed: the folder removed, offered decides, and declined.md keeps the Request', () => {
    const root = project();
    const page = '.frontx/proposals/tasks';
    mkdirSync(path.join(root, page));
    writeFileSync(path.join(root, page, 'offered.md'), OFFERED);
    const survey = node(root, SURVEY, ['--project', '.', '--out', `${page}/r1/survey.json`, '--request', 'Add a Tasks page.']);
    expect(survey.status, survey.stderr).not.toBe(2);
    expect(stateOf(root, page)).toBe('surveyed');
    const row = readText(path.join(skill, 'references/record.md')).split('\n').find((l) => l.startsWith('| | | | an explicit refusal, or an explicit wish to build now |'));
    expect(row).toContain('Remove the folder');
    expect(readText(path.join(skill, 'references/propose.md'))).toContain('An explicit refusal, or an explicit wish to build now, ends the step instead: remove the revision folder');
    // The reply refuses: the folder goes, its page never drawn, and the check names what remains.
    rmSync(path.join(root, page, 'r1'), { recursive: true });
    expect(stateOf(root, page)).toBe('offered');
    // Row 4: declined.md, published whole (written to its temporary file, checked, renamed), quoting the offer's Request.
    const declined = '# Declined\n\n- Date: 2026-12-09\n- Person\'s words: "No, just build it."\n- Request: "Add a Tasks page."\n';
    writeFileSync(path.join(root, page, '.declined.md.tmp'), declined);
    expect(check(root, `${page}/.declined.md.tmp`)).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    execFileSync('mv', ['-f', path.join(root, page, '.declined.md.tmp'), path.join(root, page, 'declined.md')]);
    expect(check(root, page)).toEqual({ code: 0, lines: ['state: declined', 'clean: 0 findings'] });
    expect(readText(path.join(root, page, 'declined.md'))).toContain('- Request: "Add a Tasks page."');
  });

  it('keeps a request that starts with -- word for word, and refuses an empty one', () => {
    const root = project();
    const page = '.frontx/proposals/tasks';
    const kept = node(root, SURVEY, ['--project', '.', '--out', `${page}/r1/survey.json`, '--request', '--no-sidebar on Tasks']);
    expect(kept.status, kept.stderr).not.toBe(2);
    expect(JSON.parse(readText(path.join(root, page, 'r1/survey.json'))).request).toBe('--no-sidebar on Tasks');
    rmSync(path.join(root, page), { recursive: true });
    for (const args of [['--request', ''], ['--request']]) {
      const empty = node(root, SURVEY, ['--project', '.', '--out', `${page}/r1/survey.json`, ...args]);
      expect([empty.status, empty.stderr.split('\n')[0]]).toEqual([2, '--request needs a text']);
    }
    expect(existsSync(path.join(root, page))).toBe(false);
  });

  it('a survey.json beside a page, a link or not a regular file is no surveyed folder: uncommitted, removed', () => {
    const root = project();
    const page = '.frontx/proposals/tasks';
    const r1 = path.join(root, page, 'r1');
    mkdirSync(r1, { recursive: true });
    cpSync(path.join(example, 'r1/survey.json'), path.join(r1, 'survey.json'));
    expect(stateOf(root, page)).toBe('surveyed');
    writeFileSync(path.join(r1, 'proposal.html'), readText(path.join(example, 'r1/proposal.html')));
    expect(stateOf(root, page)).toBe('uncommitted');
    rmSync(r1, { recursive: true });
    mkdirSync(path.join(r1, 'survey.json'), { recursive: true });
    expect(stateOf(root, page)).toBe('uncommitted');
    rmSync(r1, { recursive: true });
    mkdirSync(r1);
    expect(stateOf(root, page)).toBe('uncommitted');
    // Row 5 names each of them: anything other than a folder holding a regular survey.json alone.
    const row = readText(path.join(skill, 'references/record.md')).split('\n').find((l) => l.startsWith('| 5 | `uncommitted` |'));
    expect(row).toContain('it is anything other than a folder holding a regular `survey.json` alone (row 6), an empty folder and a `survey.json` that is a link or a folder included');
    if (!canLink) return;
    rmSync(r1, { recursive: true });
    mkdirSync(r1);
    writeFileSync(path.join(root, 'elsewhere.json'), readText(path.join(example, 'r1/survey.json')));
    symlinkSync(path.join(root, 'elsewhere.json'), path.join(r1, 'survey.json'));
    expect(stateOf(root, page)).toBe('uncommitted');
  });

  it('a later revision: the survey run again into r<n+1> before the copy, kept there, and the copy of revise.md after it', () => {
    const root = project();
    const page = '.frontx/proposals/team-tasks';
    cpSync(example, path.join(root, page), { recursive: true });
    rmSync(path.join(root, page, 'CHOICE.selected.md'));
    // r2 selected, then a substantial new request: references/revise.md, step 2, the survey first.
    cpSync(path.join(example, 'CHOICE.selected.md'), path.join(root, page, 'r2/CHOICE.md'));
    expect(stateOf(root, page)).toBe('selected');
    // The survey makes r3 whenever the framing questions are asked, so the pause is surveyed and the request on disk:
    // the commands of revise.md, step 2, as given there.
    const text = readText(path.join(skill, 'references/revise.md')).split('\n## 2. ')[1].split('\n## ')[0];
    expect(text).toContain('The survey comes first whenever the framing questions of `references/propose.md`, step 2, are asked');
    const [, mkdir, run] = /`(mkdir [^`]+)`, then `(node "\$S\/scripts\/survey-app\.mjs" [^`]+)`/.exec(text);
    const fill = (cmd) => cmd.replaceAll('r<n+1>', 'r3').replaceAll('<page-id>', 'team-tasks').replace("'<the request this revision answers, word for word>'", "'Show the list as cards.'");
    const surveyRun = spawnSync('sh', ['-c', `${fill(mkdir)} && ${fill(run)}`], { cwd: root, encoding: 'utf8', env: { ...process.env, S: skill } });
    expect(surveyRun.status, surveyRun.stderr).not.toBe(2);
    expect(check(root, page)).toEqual({ code: 1, lines: ['r3: [record] survey.json alone: the framing questions were asked; kept, the next entry continues at references/revise.md, step 2, after the survey; Replaces names r2, the survey not run again', 'state: surveyed', '1 finding(s)'] });
    // The next entry: the copy of revise.md, step 2, keeps the survey written into r3.
    const step = readText(path.join(skill, 'references/revise.md')).split('\n## 2. ')[1].split('\n## ')[0];
    const block = /```bash\n([\s\S]*?)```/.exec(step)[1].replaceAll('r<n+1>', 'r3').replaceAll('r<n>', 'r2').replaceAll('<page-id>', 'team-tasks');
    execFileSync('sh', ['-c', block], { cwd: root, stdio: 'pipe' });
    expect(readdirSync(path.join(root, page, 'r3')).sort()).toEqual(['proposal.html', 'survey.json']);
    expect(JSON.parse(readText(path.join(root, page, 'r3/survey.json'))).request).toBe('Show the list as cards.');
    expect(stateOf(root, page)).toBe('uncommitted');
    expect(existsSync(path.join(root, page, 'r2/CHOICE.md'))).toBe(true);
  });
});

describe('the way out of surveyed: a refusal or a wish to build now ends in a row that does what was asked', () => {
  const set = (text, label, value) => text.replace(new RegExp(`^- ${label}:.*$`, 'm'), `- ${label}: ${value}`);
  /** Publishes `text` as `file` the way record.md, invariant 1, says: the temporary file, its check, mv -f. */
  const publish = (root, file, text) => {
    const tmp = path.join(path.dirname(file), `.${path.basename(file)}.tmp`);
    writeFileSync(path.join(root, tmp), text);
    const checked = check(root, tmp);
    if (checked.code === 0) execFileSync('mv', ['-f', tmp, file], { cwd: root });
    return checked;
  };
  /** r2 awaiting selection, then feedback whose new request needs the framing questions: revise.md, step 2, the survey into r3. */
  const surveyedAfterAwaiting = () => {
    const root = project();
    const page = '.frontx/proposals/team-tasks';
    cpSync(example, path.join(root, page), { recursive: true });
    rmSync(path.join(root, page, 'CHOICE.selected.md'));
    expect(stateOf(root, page)).toBe('awaiting');
    const text = readText(path.join(skill, 'references/revise.md')).split('\n## 2. ')[1].split('\n## ')[0];
    const [, mkdir, run] = /`(mkdir [^`]+)`, then `(node "\$S\/scripts\/survey-app\.mjs" [^`]+)`/.exec(text);
    const fill = (cmd) => cmd.replaceAll('r<n+1>', 'r3').replaceAll('<page-id>', 'team-tasks').replace("'<the request this revision answers, word for word>'", "'Add a Tasks page.'");
    const surveyRun = spawnSync('sh', ['-c', `${fill(mkdir)} && ${fill(run)}`], { cwd: root, encoding: 'utf8', env: { ...process.env, S: skill } });
    expect(surveyRun.status, surveyRun.stderr).not.toBe(2);
    expect(stateOf(root, page)).toBe('surveyed');
    // Step 1 records the feedback only after the answers: r2 is still awaiting selection.
    expect(readText(path.join(root, page, 'r2/CHOICE.md'))).toContain('- Status: awaiting selection');
    return { root, page };
  };

  it('revise.md records the feedback on an awaiting revision only after the framing questions are answered', () => {
    const revise = readText(path.join(skill, 'references/revise.md'));
    expect(revise).toContain('the feedback is recorded before the copy of step 2, after its survey when it runs one and after the answers when it asks the framing questions');
    expect(revise).toContain('so its row 15 takes the refusal, or the request to build');
  });

  it('after an awaiting revision, a wish to build now leaves it awaiting (row 15), the same on every entry', () => {
    const { root, page } = surveyedAfterAwaiting();
    const request = JSON.parse(readText(path.join(root, page, 'r3/survey.json'))).request;
    rmSync(path.join(root, page, 'r3'), { recursive: true });
    expect(request).toBe('Add a Tasks page.');
    expect(check(root, page)).toEqual({ code: 0, lines: ['state: awaiting', 'clean: 0 findings'] });
    // Row 15 takes a request to build with no answer: one short question that settles the choice, nothing redrawn.
    const row = readText(path.join(skill, 'references/record.md')).split('\n').find((l) => l.startsWith('| | | | a reply that is not a choice, a request to build with no answer, or none |'));
    expect(row).toContain('ask one short question that settles the choice');
    expect(stateOf(root, page)).toBe('awaiting');
  });

  it('after an awaiting revision, a refusal is recorded there and the record reads revision-declined', () => {
    const { root, page } = surveyedAfterAwaiting();
    rmSync(path.join(root, page, 'r3'), { recursive: true });
    const awaiting = readText(path.join(root, page, 'r2/CHOICE.md'));
    const declined = set(set(set(awaiting, 'Status', 'declined'), "Person's words", '"No, forget the redesign."'), 'Selected on', '2026-12-11');
    expect(publish(root, `${page}/r2/CHOICE.md`, declined)).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    expect(check(root, page)).toEqual({ code: 0, lines: ['state: revision-declined', 'clean: 0 findings'] });
  });

  it('after an awaiting revision, the answers record the feedback while surveyed, and the copy follows', () => {
    const { root, page } = surveyedAfterAwaiting();
    const awaiting = readText(path.join(root, page, 'r2/CHOICE.md'));
    const replaced = set(set(awaiting, 'Status', 'replaced'), "Person's words", '"Show me the cards too."');
    // Into the surveyed r3 itself no record goes.
    expect(publish(root, `${page}/r3/CHOICE.md`, replaced).code).toBe(1);
    rmSync(path.join(root, page, 'r3/.CHOICE.md.tmp'));
    expect(publish(root, `${page}/r2/CHOICE.md`, replaced)).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    expect(stateOf(root, page)).toBe('surveyed');
    const step = readText(path.join(skill, 'references/revise.md')).split('\n## 2. ')[1].split('\n## ')[0];
    const block = /```bash\n([\s\S]*?)```/.exec(step)[1].replaceAll('r<n+1>', 'r3').replaceAll('r<n>', 'r2').replaceAll('<page-id>', 'team-tasks');
    execFileSync('sh', ['-c', block], { cwd: root, stdio: 'pipe' });
    expect(stateOf(root, page)).toBe('uncommitted');
  });

  /** r1 taken at once with no offer mark (row 1), or beside a skip alone (row 3): the survey into r1, the questions asked. */
  const surveyedWithoutOffer = (marks) => {
    const root = project();
    const page = '.frontx/proposals/tasks';
    mkdirSync(path.join(root, page));
    for (const [name, text] of Object.entries(marks)) writeFileSync(path.join(root, page, name), text);
    const survey = node(root, SURVEY, ['--project', '.', '--out', `${page}/r1/survey.json`, '--request', 'Add a Tasks page.']);
    expect(survey.status, survey.stderr).not.toBe(2);
    expect(stateOf(root, page)).toBe('surveyed');
    return { root, page };
  };
  const SKIPPED = '# Skipped\n\n- Date: 2026-12-08\n- Request: "Rename the Docs button."\n- Reason: "the change is small"\n';

  it.each([
    ['no mark', {}, 'no-record', 'a refusal of an r1 taken at once hands the build back with no mark'],
    ['a skip alone', { 'skipped.md': SKIPPED }, 'skipped', 'declined.md is published here only beside offered.md'],
  ])('with %s, a refusal or a wish to build now hands the build back with no choice and no mark', (_, marks, after, says) => {
    for (const answer of ['refusal', 'build now']) {
      const { root, page } = surveyedWithoutOffer(marks);
      const request = JSON.parse(readText(path.join(root, page, 'r1/survey.json'))).request;
      rmSync(path.join(root, page, 'r1'), { recursive: true });
      expect([answer, request]).toEqual([answer, 'Add a Tasks page.']);
      const before = readdirSync(path.join(root, page)).sort();
      // No mark records the refusal: declined.md comes only after an offer, and the check refuses it here.
      const declined = publish(root, `${page}/declined.md`, '# Declined\n\n- Date: 2026-12-11\n- Person\'s words: "No drawing, thanks."\n- Request: "Add a Tasks page."\n');
      expect(declined.code).toBe(1);
      expect(declined.lines[0]).toContain(says);
      rmSync(path.join(root, page, '.declined.md.tmp'));
      expect(readdirSync(path.join(root, page)).sort()).toEqual(before);
      expect(stateOf(root, page)).toBe(after);
    }
    const record = readText(path.join(skill, 'references/record.md')).split('\n');
    const row = record.find((l) => l.startsWith('| | | | an explicit refusal, or an explicit wish to build now, after the framing questions of an `r1` taken at once'));
    expect(row).toContain('Hand the build back with no choice and no mark');
    expect(readText(path.join(skill, 'references/propose.md'))).toContain('with no `offered.md` (`no-record`, or `skipped`), either answer hands the build back with no choice and no mark');
  });
});

describe('a record whose Status is missing, unknown or mixed: the answer goes into the next revision', () => {
  const page = '.frontx/proposals/team-tasks';
  const set = (text, label, value) => text.replace(new RegExp(`^- ${label}:.*$`, 'm'), `- ${label}: ${value}`);
  const KINDS = {
    missing: (t) => t.replace(/^- Status:.*\n/m, ''),
    unknown: (t) => set(t, 'Status', 'pending'),
    mixed: (t) => set(t, 'Chosen', 'design'),
  };
  /** Publishes `text` as `rev`'s CHOICE.md as record.md, invariant 1, says: the temporary file, its check, mv -f. */
  const publish = (root, rev, text) => {
    const tmp = `${page}/${rev}/.CHOICE.md.tmp`;
    writeFileSync(path.join(root, tmp), text);
    const checked = check(root, tmp);
    if (checked.code === 0) execFileSync('mv', ['-f', tmp, `${page}/${rev}/CHOICE.md`], { cwd: root });
    return checked;
  };

  it.each(Object.keys(KINDS))('Status %s: r3 replaces r2, which stays as it is; the next choice is recorded in r3', (kind) => {
    const root = project();
    cpSync(example, path.join(root, page), { recursive: true });
    rmSync(path.join(root, page, 'CHOICE.selected.md'));
    const awaiting = readText(path.join(example, 'r2/CHOICE.md'));
    const damaged = KINDS[kind](awaiting);
    writeFileSync(path.join(root, page, 'r2/CHOICE.md'), damaged);
    expect(stateOf(root, page)).toBe('record-findings');
    // Publishing over r2 is refused, naming the way out.
    const over = publish(root, 'r2', awaiting);
    expect(over.code).toBe(1);
    expect(over.lines[0]).toContain('nothing is published over it: ask the person; the answer goes into a new revision r3 with Replaces r2');
    // The way out: references/revise.md, step 2 (the copy, the page set to its own folder), then step 3.
    const step = readText(path.join(skill, 'references/revise.md')).split('\n## 2. ')[1].split('\n## ')[0];
    const block = /```bash\n([\s\S]*?)```/.exec(step)[1].replaceAll('r<n+1>', 'r3').replaceAll('r<n>', 'r2').replaceAll('<page-id>', 'team-tasks');
    execFileSync('sh', ['-c', block], { cwd: root, stdio: 'pipe' });
    const html = path.join(root, page, 'r3/proposal.html');
    writeFileSync(html, readText(html).replaceAll('<code>r2</code>', '<code>r3</code>').replaceAll('revision r2)', 'revision r3)').replace('Changed since r1:', 'Changed since r2:'));
    expect(stateOf(root, page)).toBe('uncommitted');
    const r3 = set(set(awaiting, 'Revision', 'r3'), 'Replaces', 'r2');
    expect(publish(root, 'r3', r3)).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    expect(check(root, page)).toEqual({ code: 0, lines: [`r2/CHOICE.md: [history] its Status is ${kind === 'mixed' ? 'mixed with its decision fields' : kind}; kept as it is, damaged history that r3 replaces`, 'state: awaiting', 'clean: 0 findings'] });
    expect(readText(path.join(root, page, 'r2/CHOICE.md'))).toBe(damaged);
    // r2 takes the same bytes only: no refusal, its own findings still reported by the content check.
    expect(publish(root, 'r2', awaiting).lines[0]).toContain('r2 is below the highest revision r3');
    const same = publish(root, 'r2', damaged);
    expect(same.lines.filter((l) => l.startsWith('CHOICE.md: [record] team-tasks/r2: '))).toEqual([]);
    expect(same.code).toBe(1);
    // A second entry: the person chooses, recorded in r3.
    const chosen = set(set(readText(path.join(example, 'CHOICE.selected.md')), 'Revision', 'r3'), 'Replaces', 'r2');
    expect(publish(root, 'r3', chosen)).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    expect(stateOf(root, page)).toBe('selected');
    expect(readText(path.join(root, page, 'r2/CHOICE.md'))).toBe(damaged);
  });
});

describe('a refusal scoped to its request: the Request line of declined.md', () => {
  const DECLINED = '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n';
  const page = '.frontx/proposals/tasks';
  const lay = (text) => {
    const root = project();
    mkdirSync(path.join(root, page));
    writeFileSync(path.join(root, page, 'declined.md'), text);
    return root;
  };

  it('reads a declined.md with its Request, and an older one without it, as declined', () => {
    for (const text of [`${DECLINED}- Request: "Add a Tasks page."\n`, DECLINED]) {
      expect(check(lay(text), page)).toEqual({ code: 0, lines: ['state: declined', 'clean: 0 findings'] });
    }
  });

  // The texts that hand the build back after a refusal say the same as rows 2 and 12: only for the request it records.
  it('build.md, SKILL.md and the marks of record.md scope a refusal to its request, each row to its own Request', () => {
    const doc = (name) => readText(path.join(skill, name));
    expect(doc('references/build.md')).toContain('`declined` and `revision-declined` for the request they record (an older `declined.md` without Request: any request)');
    expect(doc('references/build.md')).toContain('a different request after a refusal is judged afresh, as rows 2 and 12 of `references/record.md`');
    expect(doc('SKILL.md')).toContain('a decline mark and a refusal recorded in a shown revision for the request they record (an older `declined.md` without Request: any request)');
    expect(doc('SKILL.md')).toContain('a different request after a refusal is judged afresh (rows 2 and 12)');
    const marks = doc('references/record.md');
    expect(marks).toContain('row 2 compares a later request with it, and a different request is judged afresh; row 12 compares a later request with the Request of the declined revision\'s own CHOICE.md instead.');
    expect(marks).not.toContain('rows 2 and 12 compare a later request with it');
  });

  it('names a Request that is not quoted, or given twice, and the page folder damaged', () => {
    expect(check(lay(`${DECLINED}- Request: Add a Tasks page.\n`), page)).toEqual({ code: 1, lines: ['declined.md: [record] "- Request:" is not quoted word for word, in double quotes', 'state: damaged', '1 finding(s)'] });
    expect(check(lay(`${DECLINED}- Request: "Add a Tasks page."\n- Request: "Add a Docs page."\n`), page)).toEqual({ code: 1, lines: ['declined.md: [record] "- Request:" stands on more than one line; write it once', 'state: damaged', '1 finding(s)'] });
  });
});

describe('references/revise.md, step 3: the new page passes the checks of references/propose.md, step 6, before the publication', () => {
  it('runs the rendered check at 1280 and 390 px and the fresh reader before r<n+1>/CHOICE.md is published, as propose.md orders step 6 before step 7, and keeps the fallback without them', () => {
    const revise = readText(path.join(skill, 'references/revise.md'));
    const step = revise.split('\n## 3. ')[1].split('\n## ')[0];
    const publish = step.indexOf('Publish `r<n+1>/CHOICE.md`');
    expect(publish).toBeGreaterThan(-1);
    for (const part of ['`references/propose.md`, step 6', 'at 1280 and at 390 px', '`checkProposalLayout()`', 'fresh reader']) {
      expect(step.indexOf(part), part).toBeGreaterThan(-1);
      expect(step.indexOf(part), part).toBeLessThan(publish);
    }
    expect(step).toContain('When the session has no browser, or the host cannot start a fresh reader, skip that part and say so when you hand the page over');
    // Nothing of the rendered check is left after the publication, where a session stopped between the steps would never run it.
    const after = revise.split('\n## 4. ')[1];
    for (const part of ['at 1280 and at 390 px', '`checkProposalLayout()`', 'one fresh reader']) expect(after, part).not.toContain(part);
    const propose = readText(path.join(skill, 'references/propose.md'));
    expect(propose.indexOf('\n## 6. Check')).toBeLessThan(propose.indexOf('\n## 7. Record'));
    // Step 6 itself asks for the fresh reader on a revision that adds, moves or merges a section.
    expect(propose).toContain('on a revision that adds, moves or merges a section');
  });
});
