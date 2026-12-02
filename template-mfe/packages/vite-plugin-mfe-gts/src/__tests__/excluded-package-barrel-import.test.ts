/**
 * Real build of a scratch MFE that excludes a package from sharing: the
 * excluded package's published file is bundled into the MFE's own chunk,
 * and its barrel import of a package that stays shared is a bundled
 * dependency module's import. The consumer barrel rewrite carries it to
 * the defining modules under the two dependency guards, so no emitted
 * chunk imports the bare barrel specifier, and the shared output covers
 * exactly the units of the members the MFE and its bundled dependency
 * actually import - not the whole barrel.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { put, readJson } from './helpers/files';
import { installPackage, scratchMfe, type FixtureRun } from './helpers/fixtureRun';
import { outputOf, runViteBuild } from './helpers/vite';

const runs: FixtureRun[] = [];
afterEach(() => {
  for (const run of runs.splice(0)) run.remove();
});

/** The members of the `icons` barrel: `a.js` exporting `A`, and so on. */
const MEMBERS = ['a', 'b', 'c', 'd', 'e', 'f'];

const memberName = (member: string): string => member.toUpperCase();

/** `icons`: a side-effect-free pure re-export barrel over six members. */
function installIcons(run: FixtureRun): void {
  installPackage(
    run,
    'icons',
    { sideEffects: false, exports: { '.': './dist/index.js' } },
    {
      'dist/index.js': MEMBERS.map((m) => `export { ${memberName(m)} } from './${m}.js';\n`).join(''),
      ...Object.fromEntries(
        MEMBERS.map((m) => [`dist/${m}.js`, `export const ${memberName(m)} = '${memberName(m)}_BODY';\n`])
      ),
    }
  );
}

/** `kit`: excluded from sharing; its published file imports two members. */
function installKit(run: FixtureRun): void {
  installPackage(
    run,
    'kit',
    { sideEffects: false, exports: { '.': './dist/index.js' } },
    {
      'dist/index.js':
        "import { B, C } from 'icons';\nexport const kitB = B;\nexport const kitC = C;\n",
    }
  );
}

/** A chunk file's module stem: the deterministic name without its hash. */
const stemOf = (location: string): string =>
  path
    .basename(decodeURIComponent(location))
    .replace(/\.[0-9a-f]{64}\.js$/, '');

describe('a bundled dependency importing a shared barrel in a real build', () => {
  it('ships exactly the imported members and no bare barrel specifier', () => {
    const run = scratchMfe({
      name: 'excluded-kit',
      exposes: { './lifecycle': './src/lifecycle.js' },
      exclude: ['kit'],
    });
    runs.push(run);
    put(
      path.join(run.dir, 'package.json'),
      JSON.stringify({
        name: 'mfe',
        version: '0.0.0',
        dependencies: { icons: '1.0.0', kit: '1.0.0' },
      })
    );
    put(
      path.join(run.dir, 'src', 'lifecycle.js'),
      "import { A } from 'icons';\nimport { kitB } from 'kit';\n" +
        'export default { mount() { return [A, kitB]; }, unmount() {} };\n'
    );
    installIcons(run);
    installKit(run);

    const outDir = path.join(run.dir, 'out');
    const result = runViteBuild({ cwd: run.dir, args: ['--outDir', outDir, '--logLevel', 'info'], env: run.env });
    expect(result.status, outputOf(result).slice(-3000)).toBe(0);

    // No emitted chunk under out/assets imports the bare `icons`: the
    // bundled dependency's import moved to the defining module, so the
    // whole entry is never answered.
    const chunkSources = fs
      .readdirSync(path.join(outDir, 'assets'))
      .filter((f) => f.endsWith('.js'))
      .map((f) => fs.readFileSync(path.join(outDir, 'assets', f), 'utf-8'))
      .join('\n');
    expect(chunkSources).toMatch(/from\s*["']icons\/dist\/a\.js["']/);
    expect(chunkSources).not.toMatch(/from\s*["']icons["']/);

    const { manifest } = readJson<{
      manifest: { units?: Array<{ location: string; answers: string[] }> };
    }>(path.join(outDir, 'mfe-manifest.json'));

    // The icons units the manifest names answer exactly the three
    // imported members: `A` from the MFE's own source, `B` and `C` from
    // the bundled dependency. Not the barrel, not the unused members.
    const iconUnits = (manifest.units ?? []).filter((u) =>
      decodeURIComponent(u.location).startsWith('icons@')
    );
    const answered = new Set(iconUnits.flatMap((u) => u.answers));
    expect([...answered].sort()).toEqual([
      'icons/dist/a.js',
      'icons/dist/b.js',
      'icons/dist/c.js',
    ]);

    // The files under out/shared cover exactly those three members.
    const sharedIcons = fs
      .readdirSync(path.join(outDir, 'shared', 'icons@1.0.0'))
      .filter((f) => f.endsWith('.js'))
      .map(stemOf)
      .sort();
    expect(sharedIcons).toEqual(['dist-a', 'dist-b', 'dist-c']);
  });
});
