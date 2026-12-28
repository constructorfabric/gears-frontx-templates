/**
 * Guard for the `_blank-mfe` copy-from scaffold and its `scaffold.json`.
 *
 * `scaffold.json` is the machine-readable list of the values a copy of the
 * scaffold has to replace to become another package (the package name, the
 * preview port, the GTS id instances, the route, the menu label, the html
 * title, the slice name, the app id) and of the JSON keys rewritten per locale
 * (the screen title). It also lists the files a copy drops (the scaffold's own
 * README and this manifest) and the manifest keys it strips.
 *
 * This guard keeps that list true:
 * - the manifest parses and carries `formatVersion: 1`;
 * - every path it names resolves to at least one existing file in the scaffold;
 * - every literal `find` occurs at least once in each file it is listed for;
 * - `screen-title` matches only JSON files that carry the key;
 * - `mfe.json` still declares `templateExample: true` (what keeps the scaffold
 *   itself out of a running application);
 * - and the leak check: outside the omitted files, no file of the scaffold
 *   contains the string `blank` (case-insensitive) anywhere that is not
 *   covered by a substitution listed for that file. Implemented by deleting
 *   every listed `find` string from the file text in memory and asserting the
 *   remainder is clean - so a new `blank` literal in the scaffold fails here
 *   until it is either renamed or added to the substitutions with a kind;
 * - no copied file names `scaffold.json`, which a copy does not have, or a step
 *   of the `add-mfe-package` skill by its number, and the step the test files
 *   name is the one that lists their cases.
 *
 * The last block guards the order in the first step of that skill: the one
 * decision that has to be made before the command, the command, the refusals.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isNeverCopied } from '../template-shell/scripts/new-screen/scaffold.ts';

const SCAFFOLD_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'template-mfe',
  'src-app',
  'mfe_packages',
  '_blank-mfe'
);

const SKILL_FILE = path.resolve(
  SCAFFOLD_DIR,
  '../../../.frontx/ai/@gears-frontx/frontx-template-mfe/skills/add-mfe-package/SKILL.md'
);

/** The numbered steps of the skill, each with the bold name it opens with. */
const skillSteps = readFileSync(SKILL_FILE, 'utf8')
  .split(/^## Steps$/m)[1]
  .split(/^## /m)[0]
  .split(/^(?=\d+\. \*\*)/m)
  .slice(1)
  .map((text) => ({ name: text.match(/^\d+\. \*\*(.+?)\*\*/)[1], text }));

const scaffoldManifest = JSON.parse(readFileSync(path.join(SCAFFOLD_DIR, 'scaffold.json'), 'utf8'));

/**
 * Resolve one scaffold-relative path entry to the files it names. A `*` in the
 * last path segment is the only glob allowed; it expands against the
 * directory's own entries.
 */
function resolveEntry(entry) {
  const absolute = path.join(SCAFFOLD_DIR, entry);
  const lastSegment = entry.split('/').at(-1);
  if (lastSegment.includes('*')) {
    if ((lastSegment.match(/\*/g) ?? []).length !== 1) {
      throw new Error(`entry ${entry} carries more than one glob star`);
    }
    const directory = path.dirname(absolute);
    const pattern = new RegExp(
      `^${lastSegment.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*)')}$`
    );
    return readdirSync(directory)
      .filter((name) => pattern.test(name))
      .map((name) => path.join(directory, name));
  }
  return existsSync(absolute) ? [absolute] : [];
}

/** Every file a copy can take: an install or a build in the scaffold leaves folders the command never copies. */
function listAllFiles(directory) {
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (isNeverCopied(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...listAllFiles(absolute));
    } else {
      found.push(absolute);
    }
  }
  return found;
}

const allScaffoldFiles = listAllFiles(SCAFFOLD_DIR);
const omittedAbsolute = new Set(
  (scaffoldManifest.omit ?? []).flatMap((entry) => resolveEntry(entry))
);

describe('_blank-mfe scaffold.json', () => {
  it('parses and declares format version 1', () => {
    expect(scaffoldManifest.formatVersion).toBe(1);
  });

  it('resolves every listed path to at least one existing file', () => {
    const entries = [
      ...(scaffoldManifest.omit ?? []),
      ...(scaffoldManifest.removeJsonKeys ?? []).map((entry) => entry.file),
      ...scaffoldManifest.substitutions.flatMap((entry) => entry.files ?? []),
    ];
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      // The command refuses an entry that is absolute or leaves the scaffold
      // folder; the guard refuses the same entries, so both readers accept
      // exactly the same manifests.
      expect(path.isAbsolute(entry), `path ${entry} is absolute`).toBe(false);
      const relativeToScaffold = path.relative(SCAFFOLD_DIR, path.join(SCAFFOLD_DIR, entry));
      expect(relativeToScaffold.startsWith('..'), `path ${entry} leaves the scaffold folder`).toBe(false);
      const resolved = resolveEntry(entry);
      expect(resolved, `path ${entry} resolves to no file`).not.toHaveLength(0);
    }
  });

  it('finds every literal find string in each file it is listed for', () => {
    for (const substitution of scaffoldManifest.substitutions) {
      if (substitution.find === undefined) {
        continue;
      }
      for (const entry of substitution.files) {
        for (const file of resolveEntry(entry)) {
          const text = readFileSync(file, 'utf8');
          expect(
            text.includes(substitution.find),
            `${substitution.kind}: ${substitution.find} not found in ${path.relative(SCAFFOLD_DIR, file)}`
          ).toBe(true);
        }
      }
    }
  });

  it('matches screen-title only against JSON files carrying the key', () => {
    const titleSubstitutions = scaffoldManifest.substitutions.filter(
      (entry) => entry.kind === 'screen-title'
    );
    expect(titleSubstitutions).toHaveLength(1);
    const [titleSubstitution] = titleSubstitutions;
    expect(titleSubstitution.jsonKey).toBe('title');
    expect(titleSubstitution.find).toBeUndefined();

    const matched = titleSubstitution.files.flatMap((entry) => resolveEntry(entry));
    expect(matched).toEqual([path.join(SCAFFOLD_DIR, 'src/screens/home/i18n/en.json')]);
    for (const file of matched) {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      expect(typeof parsed[titleSubstitution.jsonKey], `${file} carries no title key`).toBe(
        'string'
      );
    }
  });

  it('ships exactly one locale file, en.json', () => {
    // A new package starts with English only: another language is added by
    // hand when a person asks for it, so the scaffold carries no other
    // locale file for the screen.
    expect(readdirSync(path.join(SCAFFOLD_DIR, 'src/screens/home/i18n')).sort()).toEqual([
      'en.json',
    ]);
  });

  it('mfe.json still declares the scaffold as a template example', () => {
    const mfeManifest = JSON.parse(readFileSync(path.join(SCAFFOLD_DIR, 'mfe.json'), 'utf8'));
    expect(mfeManifest.templateExample).toBe(true);
  });

  it('leaves no blank string outside the substitutions and the omitted files', () => {
    const findsByFile = new Map();
    for (const substitution of scaffoldManifest.substitutions) {
      if (substitution.find === undefined) {
        continue;
      }
      for (const entry of substitution.files) {
        for (const file of resolveEntry(entry)) {
          const finds = findsByFile.get(file) ?? [];
          finds.push(substitution.find);
          findsByFile.set(file, finds);
        }
      }
    }

    for (const file of allScaffoldFiles) {
      if (omittedAbsolute.has(file)) {
        continue;
      }
      let text = readFileSync(file, 'utf8');
      for (const find of findsByFile.get(file) ?? []) {
        text = text.split(find).join('');
      }
      const relative = path.relative(SCAFFOLD_DIR, file);
      const leftovers = [...text.matchAll(/blank/gi)].map((match) => match[0]);
      expect(leftovers, `${relative} carries an unlisted blank literal`).toEqual([]);
    }
  });

  it('copies no file that names scaffold.json or a step of the skill by its number', () => {
    for (const file of allScaffoldFiles.filter((name) => !omittedAbsolute.has(name))) {
      const text = readFileSync(file, 'utf8');
      const relative = path.relative(SCAFFOLD_DIR, file);
      expect(text, `${relative} names scaffold.json, which a copy does not have`).not.toContain('scaffold.json');
      expect(text, `${relative} names a step by its number`).not.toMatch(/\bsteps? \d/i);
    }
  });

  it.each(['src/lifecycle.test.tsx', 'src/screens/home/HomeScreen.test.tsx'])(
    '%s names the step of the skill that lists its cases',
    (file) => {
      const named = readFileSync(path.join(SCAFFOLD_DIR, file), 'utf8').match(/The step "(.+?)" of the add-mfe-package skill/)?.[1];
      const listing = skillSteps.filter(({ text }) => text.includes(`- \`${path.basename(file)}\`: `));
      expect(named).toBeDefined();
      expect(listing.map(({ name }) => name)).toEqual([expect.stringContaining(named)]);
    }
  );

  // The step names each case of HomeScreen.test.tsx as replaced or kept, so a
  // case the file gains, loses or renames has to be renamed in the skill too:
  // a person following the list must find exactly the cases the file has.
  it('lists exactly the cases HomeScreen.test.tsx has, as replaced or kept', () => {
    const step = skillSteps.find(({ text }) => text.includes('- `HomeScreen.test.tsx`: '));
    // Say which link broke instead of letting `step.text` throw a TypeError.
    expect(step, 'no skill step lists the HomeScreen.test.tsx cases').toBeDefined();
    // A name is wrapped over several lines like the rest of the skill text,
    // so each bullet is unwrapped to one line before its quoted names are read.
    const unwrap = (text) => text.replace(/\n\s+/g, ' ');
    const bullets = step.text
      .split(/\n\s+- /)
      .map(unwrap)
      .filter((bullet) => bullet.startsWith('`HomeScreen.test.tsx`: '));
    const named = bullets.flatMap((bullet) => [...bullet.matchAll(/"([^"]+)"/g)].map((match) => match[1]));
    // The sentences after the list quote a case name again when they say what
    // it reads, so the comparison is over the names named, not their count.
    const file = readFileSync(path.join(SCAFFOLD_DIR, 'src/screens/home/HomeScreen.test.tsx'), 'utf8');
    const cases = [...file.matchAll(/\bit(?:\.each\([^)]*\))?\(\s*'([^']+)'/g)].map((match) => match[1]);
    expect(cases.length).toBeGreaterThan(0);
    expect([...new Set(named)].sort()).toEqual([...new Set(cases)].sort());
  });
});

describe('the "Create the package" step of the add-mfe-package skill', () => {
  it('names the identity file, then gives the command, then the refusals', () => {
    const { text } = skillSteps.find(({ name }) => name === 'Create the package');
    const places = [/project\.json/, /npm run new:screen/, /\brefus/i].map((pattern) => text.search(pattern));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });
});
