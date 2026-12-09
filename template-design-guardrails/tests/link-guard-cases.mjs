/**
 * The table of inputs for scripts/link-guard.mjs: data only, no test code.
 *
 * Every path is relative to a fresh temporary folder T, made under the system's temp folder and never resolved to its
 * real path (on macOS T lies under /var, itself a link: every row also shows that a working folder under a system link
 * passes). `{records}` stands for the folder the skill keeps its page folders in, filled in by the test that reads the
 * table. A row:
 * - `links`: [where, to] pairs: a symbolic link at T/where leading to T/to;
 * - `cwd`: the working folder, T/cwd as spelled (so through any link on it);
 * - `target`: the argument, relative to the working folder, or, with `absolute`, T/target spelled as given;
 * - `file`: the target is a temporary file to publish, so it must be a regular file;
 * - `refused`: null when the path passes, else `why` (link, up, not-a-file), `at` (the component, T-relative) and
 *   `named` (the argument as spelled up to the link; T-relative with `absolute`).
 */

export const LAYOUT = {
  dirs: [
    'work/app/{records}/tasks/r1',
    'work/app/{records}/tasks/r2',
    'work/app/{records}/skip-page/.declined.md.tmp',
    'work/loose/team-tasks/r2',
    'work/real/Notes',
    'outside/app/{records}/tasks/r2',
    'outside/real',
    'home-real/work/{records}/tasks/r2',
  ],
  files: [
    'work/app/{records}/tasks/r2/CHOICE.md',
    'work/app/{records}/tasks/r2/.CHOICE.md.tmp',
    'work/app/{records}/tasks/.declined.md.tmp',
    'work/loose/team-tasks/r2/CHOICE.md',
    'work/loose/team-tasks/r2/.CHOICE.md.tmp',
    'work/real/Notes/.declined.md.tmp',
    'outside/app/{records}/tasks/r2/CHOICE.md',
    'outside/real/.CHOICE.md.tmp',
    'home-real/work/{records}/tasks/r2/CHOICE.md',
  ],
};

const R2 = 'app/{records}/tasks/r2';

export const CASES = [
  // Paths that pass: no link, or a link only on the working folder and its parents.
  { name: 'a record in a project inside the working folder', cwd: 'work', target: `${R2}/CHOICE.md`, refused: null },
  { name: 'a temporary record given by its absolute path, the working folder under the temp folder', cwd: 'work', target: `work/${R2}/.CHOICE.md.tmp`, absolute: true, file: true, refused: null },
  { name: 'a temporary mark in a page folder', cwd: 'work', target: 'app/{records}/tasks/.declined.md.tmp', file: true, refused: null },
  { name: 'a record outside the working folder with no link on its path', cwd: 'work', target: 'outside/app/{records}/tasks/r2/CHOICE.md', absolute: true, refused: null },
  { name: 'a record outside a project, in a page folder named as a page id', cwd: 'work', target: 'loose/team-tasks/r2/.CHOICE.md.tmp', file: true, refused: null },
  { name: 'a plain ".." between real folders', cwd: 'work', target: 'app/{records}/tasks/r1/../r2/CHOICE.md', refused: null },
  { name: 'a ".." above the working folder and back into a real folder', cwd: 'work', target: '../outside/app/{records}/tasks/r2/CHOICE.md', refused: null },
  { name: 'a folder given with a trailing slash', cwd: 'work', target: `${R2}/`, refused: null },
  { name: 'a missing intermediate level', cwd: 'work', target: 'app/{records}/next-page/r1/CHOICE.md', refused: null },
  { name: 'a folder, when no file is asked', cwd: 'work', target: R2, refused: null },
  { name: 'the working folder itself under a link, the target given relative', links: [['sys', 'home-real']], cwd: 'sys/work', target: '{records}/tasks/r2/CHOICE.md', refused: null },
  { name: 'the working folder itself under a link, the target given absolute through it', links: [['sys', 'home-real']], cwd: 'sys/work', target: 'sys/work/{records}/tasks/r2/CHOICE.md', absolute: true, refused: null },

  // A link at each level of the path.
  { name: 'the target itself a link', links: [[`work/${R2}/linked.md`, `work/${R2}/CHOICE.md`]], cwd: 'work', target: `${R2}/linked.md`, refused: { why: 'link', at: `work/${R2}/linked.md`, named: `${R2}/linked.md` } },
  { name: 'the target a link that leads nowhere', links: [[`work/${R2}/gone.md`, 'work/nowhere.md']], cwd: 'work', target: `${R2}/gone.md`, refused: { why: 'link', at: `work/${R2}/gone.md`, named: `${R2}/gone.md` } },
  { name: 'the temporary file itself a link to the record it would replace', links: [['work/app/{records}/tasks/r1/.CHOICE.md.tmp', `work/${R2}/CHOICE.md`]], cwd: 'work', target: 'app/{records}/tasks/r1/.CHOICE.md.tmp', file: true, refused: { why: 'link', at: 'work/app/{records}/tasks/r1/.CHOICE.md.tmp', named: 'app/{records}/tasks/r1/.CHOICE.md.tmp' } },
  { name: 'the revision folder a link (r3 to r2)', links: [['work/app/{records}/tasks/r3', `work/${R2}`]], cwd: 'work', target: 'app/{records}/tasks/r3/.CHOICE.md.tmp', file: true, refused: { why: 'link', at: 'work/app/{records}/tasks/r3', named: 'app/{records}/tasks/r3' } },
  { name: 'the page folder a link, named as a page id', links: [['work/app/{records}/tasks-link', 'work/app/{records}/tasks']], cwd: 'work', target: 'app/{records}/tasks-link/r2/.CHOICE.md.tmp', file: true, refused: { why: 'link', at: 'work/app/{records}/tasks-link', named: 'app/{records}/tasks-link' } },
  { name: 'the page folder a link, named as no page id', links: [['work/app/{records}/Tasks_Link', 'work/app/{records}/tasks']], cwd: 'work', target: 'app/{records}/Tasks_Link/.declined.md.tmp', file: true, refused: { why: 'link', at: 'work/app/{records}/Tasks_Link', named: 'app/{records}/Tasks_Link' } },
  { name: 'the folder that holds the page folders a link, inside a project', links: [['work/app3/{records}', 'work/app/{records}']], cwd: 'work', target: 'app3/{records}/tasks/r2/CHOICE.md', refused: { why: 'link', at: 'work/app3/{records}', named: 'app3/{records}' } },
  { name: 'the project folder a link, above the records, inside the working folder', links: [['work/app-link', 'work/app']], cwd: 'work', target: 'app-link/{records}/tasks/r2/CHOICE.md', refused: { why: 'link', at: 'work/app-link', named: 'app-link' } },
  { name: 'outside a project, the page folder a link named as a page id', links: [['work/loose/tt-link', 'work/loose/team-tasks']], cwd: 'work', target: 'loose/tt-link/r2/.CHOICE.md.tmp', file: true, refused: { why: 'link', at: 'work/loose/tt-link', named: 'loose/tt-link' } },
  { name: 'outside a project, a mark under a linked folder named as no page id, inside the working folder', links: [['work/Linked', 'work/real']], cwd: 'work', target: 'Linked/Notes/.declined.md.tmp', file: true, refused: { why: 'link', at: 'work/Linked', named: 'Linked' } },
  { name: 'a temporary record in a shallow folder that is a link, outside the working folder', links: [['sh', 'outside/real']], cwd: 'work', target: 'sh/.CHOICE.md.tmp', absolute: true, file: true, refused: { why: 'link', at: 'sh', named: 'sh' } },
  { name: 'a folder above a project outside the working folder a link', links: [['outside-link', 'outside']], cwd: 'work', target: 'outside-link/app/{records}/tasks/r2/CHOICE.md', absolute: true, refused: { why: 'link', at: 'outside-link', named: 'outside-link' } },
  { name: 'a page outside the working folder reached through a link that is no parent of it', links: [['sys', 'home-real']], cwd: 'work', target: 'sys/work/{records}/tasks/r2/CHOICE.md', absolute: true, refused: { why: 'link', at: 'sys', named: 'sys' } },
  { name: 'a neighbour of the working folder whose name starts the same, itself a link', links: [['work2', 'outside']], cwd: 'work', target: 'work2/app/{records}/tasks/r2/CHOICE.md', absolute: true, refused: { why: 'link', at: 'work2', named: 'work2' } },
  { name: 'the same neighbour reached with ".." from the working folder', links: [['work2', 'outside']], cwd: 'work', target: '../work2/app/{records}/tasks/r2/CHOICE.md', refused: { why: 'link', at: 'work2', named: '../work2' } },
  { name: 'a link before "..", where the kernel goes up from where the link leads', links: [['work/alias', 'outside/real']], cwd: 'work', target: `alias/../${R2}/CHOICE.md`, refused: { why: 'link', at: 'work/alias', named: 'alias' } },
  { name: 'a component named "safe\\alias" that is a link: on POSIX a backslash is part of the name, never a separator', links: [['work/safe\\alias', `work/${R2}`]], cwd: 'work', target: 'safe\\alias/CHOICE.md', refused: { why: 'link', at: 'work/safe\\alias', named: 'safe\\alias' } },
  { name: 'a link given with a trailing slash', links: [['work/app/{records}/tasks/r4', `work/${R2}`]], cwd: 'work', target: 'app/{records}/tasks/r4/', refused: { why: 'link', at: 'work/app/{records}/tasks/r4', named: 'app/{records}/tasks/r4' } },

  // ".." out of a level that is no folder, or out of a link of the working folder.
  { name: 'a ".." out of a missing level', cwd: 'work', target: `nope/../${R2}/CHOICE.md`, refused: { why: 'up', at: 'work/nope', named: 'nope' } },
  { name: 'a ".." out of a file', cwd: 'work', target: `${R2}/CHOICE.md/../CHOICE.md`, refused: { why: 'up', at: `work/${R2}/CHOICE.md`, named: `${R2}/CHOICE.md` } },
  { name: 'a ".." out of the link the working folder lies under', links: [['sys', 'home-real']], cwd: 'sys/work', target: '../../outside/real/.CHOICE.md.tmp', file: true, refused: { why: 'up', at: 'sys', named: '..' } },

  // A target to publish that is no regular file.
  { name: 'a temporary mark that is a folder', cwd: 'work', target: 'app/{records}/skip-page/.declined.md.tmp', file: true, refused: { why: 'not-a-file', at: 'work/app/{records}/skip-page/.declined.md.tmp', named: 'app/{records}/skip-page/.declined.md.tmp' } },
];
