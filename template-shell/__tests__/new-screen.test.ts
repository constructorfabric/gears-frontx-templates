/**
 * Tests for `npm run new:screen` (the copy-from-scaffold screen command).
 *
 * The style is `template-example-packages.test.ts`: real files in `mkdtempSync`
 * folders. A synthetic scaffold (a `scaffold.json` of format 1 covering every
 * substitution kind, with matching tiny files) is built per test, so each
 * refusal and each value is asserted against files that are actually read and
 * written. `node:fs` and `node:crypto` are the real modules, except where a
 * case sets `faults`: a second volume, a file system without hard links and a
 * collision of random names do not exist on every machine the suite runs on.
 *
 * The last block runs against the real `_blank-mfe` scaffold and is skipped
 * when it is absent: a composed project has it under
 * `src-app/mfe_packages/_blank-mfe`, this repository has it under
 * `../template-mfe/src-app/mfe_packages/_blank-mfe`.
 */

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi, type TestContext } from 'vitest';

import { parseArguments } from '../scripts/new-screen/arguments';
import {
  createScreen,
  ScreenError,
  STAGING_ROOT_RELATIVE,
} from '../scripts/new-screen/create';
import { NEVER_COPIED } from '../scripts/new-screen/scaffold';
import { DEFAULT_HOST_PORT } from '../scripts/verify-preflight';
import {
  packageTokenFromDirectoryName,
  PROJECT_IDENTITY_RELATIVE,
  resolveProjectIdentity,
} from '../scripts/new-screen/project-identity';
import {
  chooseScreenPreviewPort,
  declaredPreviewPorts,
} from '../scripts/new-screen/port';
import {
  assertFiveInstanceTokens,
  computeScreenValues,
  slugToSnake,
  substitutionValue,
} from '../scripts/new-screen/values';
import { getMFEPackages } from '../scripts/lib/mfe-tools';
import { FRONTX_SCREEN_DOMAIN } from '../src/gts/constants';

/** What the machine under the command does differently in one case; empty means the real thing. */
const faults = vi.hoisted(
  (): {
    /** Runs before a rename; throws to fail it. */
    beforeRename?: (from: string, to: string) => void;
    /** Runs before a hard link; throws to fail it. */
    beforeLink?: () => void;
    /** The byte every random name is made of. */
    randomByte?: number;
  } => ({})
);

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return {
    ...real,
    renameSync: (from: string, to: string) => {
      faults.beforeRename?.(from, to);
      real.renameSync(from, to);
    },
    linkSync: (from: string, to: string) => {
      faults.beforeLink?.();
      real.linkSync(from, to);
    },
  };
});

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return {
    ...real,
    randomBytes: (size: number) =>
      faults.randomByte === undefined ? real.randomBytes(size) : Buffer.alloc(size, faults.randomByte),
  };
});

const SHELL_ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');

/**
 * The real scaffold, when this checkout or the composed project carries it.
 * `describe.skipIf` turns the whole block off where neither path exists.
 */
function realScaffoldDir(): string | undefined {
  const candidates = [
    join(SHELL_ROOT, 'src-app/mfe_packages/_blank-mfe'),
    join(SHELL_ROOT, '../template-mfe/src-app/mfe_packages/_blank-mfe'),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'scaffold.json'))) return candidate;
  }
  return undefined;
}

const REAL_SCAFFOLD_DIR = realScaffoldDir();

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'frontx-new-screen-'));
});

afterEach(() => {
  delete faults.beforeRename;
  delete faults.beforeLink;
  delete faults.randomByte;
  rmSync(workspace, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Fixture builders
// ---------------------------------------------------------------------------

/**
 * Every file and directory under `root`, sorted, for the nothing-was-written
 * assertions. A file is recorded as its relative path plus a hash of its
 * content (so a run that edits a file in place is caught, not only one that
 * adds or removes paths), a directory as its relative path with a trailing
 * slash (so an emptied or newly created directory is caught too).
 * `node_modules` stays out: the run's staging area lives under
 * `node_modules/.cache/` and is asserted by the staging cases on its own.
 */
function snapshotTree(root: string): string[] {
  const walk = (directory: string): string[] => {
    const found: string[] = [];
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    )) {
      if (entry.name === 'node_modules') continue;
      const absolute = join(directory, entry.name);
      const relativePath = relative(root, absolute);
      if (entry.isDirectory()) {
        found.push(`${relativePath}/`, ...walk(absolute));
      } else {
        const hash = createHash('sha256').update(readFileSync(absolute)).digest('hex');
        found.push(`${relativePath} ${hash}`);
      }
    }
    return found;
  };
  return existsSync(root) ? walk(root) : [];
}

/**
 * Builds the synthetic scaffold: a `_blank-mfe` package whose `scaffold.json`
 * covers every substitution kind, with the tiny files those kinds address.
 */
function writeSyntheticScaffold(projectRoot: string): void {
  const scaffoldDir = join(projectRoot, 'src-app/mfe_packages/_blank-mfe');
  mkdirSync(join(scaffoldDir, 'src/slices'), { recursive: true });
  mkdirSync(join(scaffoldDir, 'src/screens/home/i18n'), { recursive: true });

  writeFileSync(
    join(scaffoldDir, 'scaffold.json'),
    JSON.stringify(
      {
        formatVersion: 1,
        omit: ['scaffold.json'],
        removeJsonKeys: [{ file: 'mfe.json', key: 'templateExample' }],
        substitutions: [
          { kind: 'package-name', find: '@gears-frontx/blank-mfe', files: ['package.json'] },
          { kind: 'preview-port', find: '--port 3099', files: ['package.json'] },
          { kind: 'gts-manifest-instance', find: 'frontx.blank.mfe.manifest.v1', files: ['mfe.json'] },
          { kind: 'gts-entry-instance', find: 'frontx.blank.mfe.home.v1', files: ['mfe.json'] },
          { kind: 'gts-extension-instance', find: 'frontx.blank.screens.home.v1', files: ['mfe.json'] },
          { kind: 'route', find: '/blank-home', files: ['mfe.json'] },
          { kind: 'menu-label', find: 'Blank Home', files: ['mfe.json'] },
          { kind: 'html-title', find: 'Blank MFE Remote', files: ['index.html'] },
          { kind: 'slice-name', find: '_blank/home', files: ['src/slices/homeSlice.ts', 'src/init.test.ts'] },
          { kind: 'app-id', find: 'blank-mfe-app', files: ['src/init.test.ts'] },
          { kind: 'screen-title', jsonKey: 'title', files: ['src/screens/home/i18n/*.json'] },
        ],
      },
      null,
      2
    ),
    'utf8'
  );

  writeFileSync(
    join(scaffoldDir, 'package.json'),
    JSON.stringify({
      name: '@gears-frontx/blank-mfe',
      private: true,
      scripts: {
        dev: 'vite build && vite preview --port 3099',
        preview: 'vite preview --port 3099',
      },
    }),
    'utf8'
  );

  writeFileSync(
    join(scaffoldDir, 'mfe.json'),
    JSON.stringify(
      {
        templateExample: true,
        exposes: {
          './lifecycle': [
            'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.blank.mfe.home.v1',
          ],
        },
        manifest: {
          id: 'gts.frontx.mfes.mfe.mf_manifest.v1~frontx.blank.mfe.manifest.v1',
        },
        entries: [
          {
            id: 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.blank.mfe.home.v1',
            requiredProperties: [],
            actions: [],
            domainActions: [],
          },
        ],
        extensions: [
          {
            id: 'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~frontx.blank.screens.home.v1',
            domain: 'gts.frontx.mfes.ext.domain.v1~frontx.screensets.layout.screen.v1',
            entry: 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.blank.mfe.home.v1',
            route: '/blank-home',
            presentation: { label: 'Blank Home', icon: 'lucide:home', order: 100 },
          },
        ],
      },
      null,
      2
    ),
    'utf8'
  );

  writeFileSync(
    join(scaffoldDir, 'index.html'),
    '<!DOCTYPE html>\n<html>\n  <head><title>Blank MFE Remote</title></head>\n</html>\n',
    'utf8'
  );
  writeFileSync(
    join(scaffoldDir, 'src/slices/homeSlice.ts'),
    "export const sliceName = '_blank/home';\n",
    'utf8'
  );
  writeFileSync(
    join(scaffoldDir, 'src/init.test.ts'),
    "const slice = { name: '_blank/home' };\nconst app = { id: 'blank-mfe-app' };\n",
    'utf8'
  );
  writeFileSync(join(scaffoldDir, 'src/screens/home/HomeScreen.tsx'), 'export const Home = 1;\n', 'utf8');
  writeFileSync(
    join(scaffoldDir, 'src/screens/home/i18n/en.json'),
    '{"title":"Home","empty_state":"Nothing yet."}\n',
    'utf8'
  );
  writeFileSync(
    join(scaffoldDir, 'src/screens/home/i18n/de.json'),
    '{"title":"Start","empty_state":"Noch nichts."}\n',
    'utf8'
  );
}

/** Runs the command against the fixture project with the install step off. */
async function run(
  slug: string,
  title: string,
  projectRoot: string = workspace
): Promise<Awaited<ReturnType<typeof createScreen>>> {
  return createScreen({ projectRoot, slug, title, install: false });
}

/** Runs the command expecting a refusal; returns the error for message assertions. */
async function runRefused(
  slug: string,
  title: string,
  projectRoot: string = workspace
): Promise<ScreenError> {
  try {
    await run(slug, title, projectRoot);
  } catch (error) {
    if (error instanceof ScreenError) return error;
    throw error;
  }
  throw new Error(`Expected the creation of "${slug}" to be refused, but it succeeded.`);
}

/** Writes an existing package whose `mfe.json` (and `package.json`) is given. */
function writeExistingPackage(
  name: string,
  options: {
    packageName?: string;
    port?: number;
    mfeJson?: Record<string, unknown>;
  } = {}
): void {
  const packagePath = join(workspace, 'src-app/mfe_packages', name);
  mkdirSync(packagePath, { recursive: true });
  writeFileSync(
    join(packagePath, 'package.json'),
    JSON.stringify({
      name: options.packageName ?? `@gears-frontx/${name}`,
      scripts: { preview: `vite preview --port ${options.port ?? 3990}` },
    }),
    'utf8'
  );
  writeFileSync(
    join(packagePath, 'mfe.json'),
    JSON.stringify(
      options.mfeJson ?? {
        manifest: { id: `gts.frontx.mfes.mfe.mf_manifest.v1~fixture.${name}.mfe.${name}_manifest.v1` },
        entries: [],
        extensions: [],
      }
    ),
    'utf8'
  );
}

/**
 * Moves an existing package out of `src-app/mfe_packages` and links it back in,
 * the way a package kept in another checkout is used. Skips the case where the
 * system refuses to create the link.
 */
function linkExistingPackage(ctx: TestContext, name: string): void {
  const linked = join(workspace, 'elsewhere', name);
  mkdirSync(dirname(linked), { recursive: true });
  renameSync(join(workspace, 'src-app/mfe_packages', name), linked);
  try {
    symlinkSync(linked, join(workspace, 'src-app/mfe_packages', name), 'junction');
  } catch (error) {
    ctx.skip(`the system refuses to create a directory link: ${String(error)}`);
  }
}

/** The shape of the synthetic scaffold.json, for the tests that edit it. */
type SyntheticScaffoldJson = {
  formatVersion: number;
  omit: string[];
  removeJsonKeys: Array<{ file: string; key: string }>;
  substitutions: Array<{ kind: string; find?: string; jsonKey?: string; files: string[] }>;
};

/** Edits the synthetic scaffold's scaffold.json on disk and writes it back. */
function editSyntheticScaffold(edit: (scaffold: SyntheticScaffoldJson) => void): void {
  const scaffoldPath = join(workspace, 'src-app/mfe_packages/_blank-mfe/scaffold.json');
  const scaffold = JSON.parse(readFileSync(scaffoldPath, 'utf8')) as SyntheticScaffoldJson;
  edit(scaffold);
  writeFileSync(scaffoldPath, JSON.stringify(scaffold, null, 2), 'utf8');
}

/** One substitution of the synthetic scaffold, with a clear failure when absent. */
function syntheticSubstitution(scaffold: SyntheticScaffoldJson, kind: string) {
  const substitution = scaffold.substitutions.find((entry) => entry.kind === kind);
  if (substitution === undefined) throw new Error(`fixture broken: no ${kind} substitution`);
  return substitution;
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

describe('argument validation', () => {
  const accepted: Array<[string, string]> = [['files', 'Files'], ['media-library', 'Media Library']];
  for (const [slug, title] of accepted) {
    it(`accepts ${slug} "${title}"`, () => {
      expect(parseArguments([slug, title])).toEqual({
        ok: true,
        arguments: { slug, title, install: true },
      });
    });
  }

  const rejected: Array<[string[], string]> = [
    [[], 'slug'],
    [['files'], 'title'],
    [['Files', 'Files'], 'kebab'],
    [['1files', 'Files'], 'kebab'],
    [['files-x-', 'Files'], 'kebab'],
    [['files--x', 'Files'], 'kebab'],
    [['files', 'Files', 'extra'], 'Unexpected'],
    [['a'.repeat(41), 'Files'], '40'],
    [['files-mfe', 'Files'], '-mfe'],
    [['blank', 'Files'], 'reserved'],
    [['shared', 'Files'], 'reserved'],
    [['files', ''], 'empty'],
    [['files', '   '], 'empty'],
    [['files', 'a'.repeat(61)], '60'],
    [['files', 'Two\nLines'], 'line break'],
    [['files', 'Two\rLines'], 'line break'],
    [['--yes', 'Files'], 'option'],
  ];
  for (const [argv, fragment] of rejected) {
    it(`refuses ${JSON.stringify(argv)}`, () => {
      const parsed = parseArguments(argv);
      expect(parsed.ok).toBe(false);
      if (parsed.ok) return;
      expect(parsed.reason).toContain(fragment);
      expect(parsed.reason).not.toBe('');
    });
  }

  it('accepts --no-install anywhere and skips the npm -- separator', () => {
    expect(parseArguments(['files', 'Files', '--', '--no-install'])).toEqual({
      ok: true,
      arguments: { slug: 'files', title: 'Files', install: false },
    });
    expect(parseArguments(['--no-install', 'files', 'Files'])).toEqual({
      ok: true,
      arguments: { slug: 'files', title: 'Files', install: false },
    });
  });

  it('changes nothing on a wrong argument', async () => {
    writeSyntheticScaffold(workspace);
    const before = snapshotTree(workspace);
    const error = await runRefused('Files', 'Files');
    expect(error.kind).toBe('arguments');
    expect(snapshotTree(workspace)).toEqual(before);
  });
});

// ---------------------------------------------------------------------------
// Preconditions
// ---------------------------------------------------------------------------

describe('precondition: the scaffold', () => {
  it('refuses a project with no screen scaffold', async () => {
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('No screen scaffold in this project');
    expect(error.message).toContain('frontx add @gears-frontx/frontx-template-mfe .');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('asks for matching template versions when the scaffold folder is there without its scaffold.json', async () => {
    writeSyntheticScaffold(workspace);
    rmSync(join(workspace, 'src-app/mfe_packages/_blank-mfe/scaffold.json'));
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('Update both templates to matching versions.');
    expect(error.message).toContain('has no scaffold.json');
    expect(error.message).not.toContain('Add the screen template');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a scaffold of format version 2', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(
      join(workspace, 'src-app/mfe_packages/_blank-mfe/scaffold.json'),
      JSON.stringify({ formatVersion: 2, substitutions: [] }),
      'utf8'
    );
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('The screen scaffold (format 2) and this command do not match');
    expect(error.message).toContain('Update both templates to matching versions.');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses an unknown substitution kind and names it', async () => {
    writeSyntheticScaffold(workspace);
    const scaffoldPath = join(workspace, 'src-app/mfe_packages/_blank-mfe/scaffold.json');
    const scaffold = JSON.parse(readFileSync(scaffoldPath, 'utf8')) as {
      substitutions: Array<{ kind: string; files?: string[] }>;
    };
    scaffold.substitutions.push({ kind: 'widget-name', files: ['mfe.json'] });
    writeFileSync(scaffoldPath, JSON.stringify(scaffold), 'utf8');

    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('The screen scaffold (format 1) and this command do not match');
    expect(error.message).toContain('Unknown substitution kind: "widget-name"');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a find string absent from the file it is listed for, naming both', async () => {
    writeSyntheticScaffold(workspace);
    const scaffoldPath = join(workspace, 'src-app/mfe_packages/_blank-mfe/scaffold.json');
    const scaffold = JSON.parse(readFileSync(scaffoldPath, 'utf8')) as {
      substitutions: Array<{ kind: string; find?: string; files: string[] }>;
    };
    const route = scaffold.substitutions.find((entry) => entry.kind === 'route');
    if (route?.find === undefined) throw new Error('fixture broken: no route substitution');
    route.find = '/not-in-any-file';
    writeFileSync(scaffoldPath, JSON.stringify(scaffold), 'utf8');

    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('/not-in-any-file');
    expect(error.message).toContain('mfe.json');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a keyed title file that holds an array, before anything is staged', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(
      join(workspace, 'src-app/mfe_packages/_blank-mfe/src/screens/home/i18n/en.json'),
      '[]\n',
      'utf8'
    );

    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('src/screens/home/i18n/en.json');
    expect(error.message).toContain('screen-title');
    expect(error.message).toContain('does not hold a JSON object');
    expect(existsSync(join(workspace, STAGING_ROOT_RELATIVE))).toBe(false);
    expect(snapshotTree(workspace)).toEqual(before);
  });
});

describe('precondition: the scaffold path entries', () => {
  it('refuses an entry that leaves the scaffold folder, naming the entry', async () => {
    writeSyntheticScaffold(workspace);
    editSyntheticScaffold((scaffold) => {
      syntheticSubstitution(scaffold, 'package-name').files = ['../outside.json'];
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('"../outside.json"');
    expect(error.message).toContain('leaves the scaffold folder');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses an absolute entry, naming the entry', async () => {
    writeSyntheticScaffold(workspace);
    const absolutePath = join(workspace, 'src-app/mfe_packages/_blank-mfe/package.json');
    editSyntheticScaffold((scaffold) => {
      syntheticSubstitution(scaffold, 'package-name').files = [absolutePath];
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain(`"${absolutePath}"`);
    expect(error.message).toContain('absolute path');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses an entry with two stars in its last path segment', async () => {
    writeSyntheticScaffold(workspace);
    editSyntheticScaffold((scaffold) => {
      syntheticSubstitution(scaffold, 'screen-title').files = ['src/screens/home/i18n/*-*.json'];
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('"src/screens/home/i18n/*-*.json"');
    expect(error.message).toContain('more than once in the last path segment');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses an entry that matches no file or folder, naming the entry', async () => {
    writeSyntheticScaffold(workspace);
    editSyntheticScaffold((scaffold) => {
      syntheticSubstitution(scaffold, 'screen-title').files = ['src/screens/home/i18n/*.properties'];
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('"src/screens/home/i18n/*.properties"');
    expect(error.message).toContain('names no existing file or folder');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a substitution whose file the omit list covers, naming the entry and the omitted path', async () => {
    writeSyntheticScaffold(workspace);
    // A locale file the `screen-title` glob matches is also omitted: the copy
    // would leave it out, so the keyed substitution could not run on it.
    editSyntheticScaffold((scaffold) => {
      scaffold.omit = [...scaffold.omit, 'src/screens/home/i18n/en.json'];
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('"src/screens/home/i18n/*.json"');
    expect(error.message).toContain(`(${join('src/screens/home/i18n/en.json')} is omitted)`);
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a scaffold that contains a symbolic link, naming the path inside the scaffold', async () => {
    writeSyntheticScaffold(workspace);
    const scaffoldDir = join(workspace, 'src-app/mfe_packages/_blank-mfe');
    mkdirSync(join(scaffoldDir, 'src/a'), { recursive: true });
    symlinkSync(join(scaffoldDir, 'package.json'), join(scaffoldDir, 'src/a/linked.ts'));
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('symbolic link');
    expect(error.message).toContain('src/a/linked.ts');
    expect(snapshotTree(workspace)).toEqual(before);
  });
});

describe('precondition: the title', () => {
  it('refuses a title that contains a value the scaffold reserves', async () => {
    writeSyntheticScaffold(workspace);
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Blank Home');
    expect(error.kind).toBe('precondition');
    expect(error.message).toBe(
      'The title "Blank Home" contains "Blank Home", a value the scaffold reserves. Choose another title.'
    );
    expect(snapshotTree(workspace)).toEqual(before);
  });
});

describe('precondition: existing packages', () => {
  it('refuses when the target package directory already exists', async () => {
    writeSyntheticScaffold(workspace);
    mkdirSync(join(workspace, 'src-app/mfe_packages/files-mfe'), { recursive: true });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('src-app/mfe_packages/files-mfe already exists');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a package name an existing package already carries', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('other', { packageName: '@gears-frontx/files-mfe' });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('@gears-frontx/files-mfe');
    expect(error.message).toContain('src-app/mfe_packages/other/package.json');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a route an existing package already declares', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('other', {
      mfeJson: {
        manifest: { id: 'gts.a.b.mfe.mf_manifest.v1~org_a.app_b.mfe.other_manifest.v1' },
        entries: [],
        extensions: [{ domain: FRONTX_SCREEN_DOMAIN, route: '/files' }],
      },
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('The route /files is already taken');
    expect(error.message).toContain('src-app/mfe_packages/other/mfe.json');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a GTS instance id an existing package already carries', async () => {
    writeSyntheticScaffold(workspace);
    const values = computeScreenValues('files', 'Files', 3010, {
      vendor: 'project_0123abcd4567',
      package: 'my_app',
    });
    writeExistingPackage('other', {
      mfeJson: {
        manifest: { id: `gts.frontx.mfes.mfe.mf_manifest.v1~${values.gtsManifestInstance}` },
        entries: [],
        extensions: [],
      },
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain(values.gtsManifestInstance);
    expect(error.message).toContain('src-app/mfe_packages/other/mfe.json');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('does not refuse a slug whose instance segment an existing id only extends (v10 does not take v1)', async () => {
    writeSyntheticScaffold(workspace);
    // The instance segment `my_org.my_app.mfe.files.v10` carries the entry
    // instance of `files` as a prefix; an exact segment comparison must not
    // read the longer id as the shorter one.
    writeExistingPackage('other', {
      mfeJson: {
        manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.files.v10' },
        entries: [],
        extensions: [],
      },
    });

    const created = await run('files', 'Files');
    expect(created.identity).toEqual({ vendor: 'my_org', package: 'my_app' });
    expect(existsSync(join(workspace, 'src-app/mfe_packages/files-mfe/package.json'))).toBe(true);
  });

  it('refuses a slug whose instance segment an existing id carries exactly', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('other', {
      mfeJson: {
        manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.files.v1' },
        entries: [],
        extensions: [],
      },
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('The GTS id my_org.my_app.mfe.files.v1 is already present');
    expect(error.message).toContain('src-app/mfe_packages/other/mfe.json');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('counts the preview port and the GTS id of a package that is a directory link', async (ctx) => {
    writeSyntheticScaffold(workspace);
    writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), '{"vendor":"acme","package":"app"}\n', 'utf8');
    writeExistingPackage('other', {
      port: 3010,
      mfeJson: { manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~acme.app.mfe.files.v1' } },
    });
    linkExistingPackage(ctx, 'other');

    expect(declaredPreviewPorts(join(workspace, 'src-app/mfe_packages')).get('other')).toBe(3010);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain(
      'The GTS id acme.app.mfe.files.v1 is already present in src-app/mfe_packages/other/mfe.json'
    );
  });

  /** An own package whose manifest id gives the pair `my_org.my_app`, with these collections in its `mfe.json`. */
  function writeReferringPackage(collections: Record<string, unknown>): void {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('other', {
      mfeJson: {
        manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.other_manifest.v1' },
        ...collections,
      },
    });
  }

  const FILES_SCREEN =
    'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~my_org.my_app.screens.files.v1';
  const MOUNT = 'gts.frontx.mfes.comm.action.v1~frontx.mfes.ext.mount_ext.v1~';
  const elsewhere = { action: { type: MOUNT, target: FRONTX_SCREEN_DOMAIN } };
  const toFiles = { action: { type: MOUNT, target: FILES_SCREEN } };
  const hook = (actionsChain: unknown) => ({ lifecycle: [{ stage: 'x', actions_chain: actionsChain }] });

  // The same id is taken as an instance and free as a type, which its closing ~ makes it.
  it('refuses a slug whose instance id an existing package lists', async () => {
    writeReferringPackage({ entries: [{ actions: ['gts.frontx.mfes.comm.action.v1~my_org.my_app.mfe.files.v1'] }] });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('The GTS id my_org.my_app.mfe.files.v1 is already present');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  const typeIds: Array<[what: string, collections: Record<string, unknown>]> = [
    ['an action type', { entries: [{ actions: ['gts.frontx.mfes.comm.action.v1~my_org.my_app.mfe.files.v1~'] }] }],
    ['the extensionsTypeId of a domain', { domains: [{ extensionsTypeId: `${FILES_SCREEN}~` }] }],
    ['the target of an action', { extensions: [hook({ action: { type: MOUNT, target: `${FILES_SCREEN}~` } })] }],
  ];
  for (const [what, collections] of typeIds) {
    it(`creates a screen whose id an existing package carries only as a type id (closing ~), ${what}`, async () => {
      writeReferringPackage(collections);

      expect((await run('files', 'Files')).identity).toEqual({ vendor: 'my_org', package: 'my_app' });
    });
  }

  const references: Array<[what: string, collections: Record<string, unknown>]> = [
    ['the action target of an extension hook', { extensions: [hook(toFiles)] }],
    ['the action target of a domain hook', { domains: [hook(toFiles)] }],
    ['an action target in next', { extensions: [hook({ ...elsewhere, next: { ...elsewhere, next: toFiles } })] }],
    ['an action target in fallback', { domains: [hook({ ...elsewhere, next: { ...elsewhere, fallback: toFiles } })] }],
    [
      'the subject of a mount_ext payload',
      { extensions: [hook({ action: { ...elsewhere.action, payload: { subject: FILES_SCREEN } } })] },
    ],
    [
      'the stage of a hook',
      { extensions: [{ lifecycle: [{ stage: 'gts.frontx.mfes.lifecycle.stage.v1~my_org.my_app.screens.files.v1' }] }] },
    ],
    [
      'the target an own action schema fixes',
      { schemas: [{ properties: { target: { anyOf: [{ 'x-gts-instance-ref': FILES_SCREEN }] } } }] },
    ],
  ];
  for (const [what, collections] of references) {
    it(`refuses a slug whose instance id an existing package refers to as ${what}`, async () => {
      writeReferringPackage(collections);
      const before = snapshotTree(workspace);
      const error = await runRefused('files', 'Files');
      expect(error.message).toContain(
        'The GTS id my_org.my_app.screens.files.v1 is already present in src-app/mfe_packages/other/mfe.json'
      );
      expect(snapshotTree(workspace)).toEqual(before);
    });
  }

  const takenFields: Array<[field: string, collections: Record<string, unknown>]> = [
    ['extensions[1].id', { extensions: [{}, { id: FILES_SCREEN }] }],
    [
      'extensions[0].lifecycle[1].actions_chain.next.action.target',
      {
        extensions: [
          { lifecycle: [{ stage: 'x' }, { stage: 'x', actions_chain: { ...elsewhere, next: toFiles } }] },
        ],
      },
    ],
    [
      'schemas[0].properties.target.x-gts-instance-ref',
      { schemas: [{ properties: { target: { 'x-gts-instance-ref': FILES_SCREEN } } }] },
    ],
  ];
  for (const [field, collections] of takenFields) {
    it(`names the field ${field} that takes the id`, async () => {
      writeReferringPackage(collections);
      const error = await runRefused('files', 'Files');
      expect(error.message).toBe(
        'The GTS id my_org.my_app.screens.files.v1 is already present in ' +
          `src-app/mfe_packages/other/mfe.json, in the field ${field}. Choose another slug.`
      );
    });
  }

  it('does not count a dot folder under a workspace glob as a package', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(
      join(workspace, 'package.json'),
      JSON.stringify({ name: 'fixture-project', workspaces: ['packages/*'] }),
      'utf8'
    );
    mkdirSync(join(workspace, 'packages/.saved'), { recursive: true });
    writeFileSync(
      join(workspace, 'packages/.saved/package.json'),
      JSON.stringify({ name: '@gears-frontx/files-mfe' }),
      'utf8'
    );

    await run('files', 'Files');
    expect(existsSync(join(workspace, 'src-app/mfe_packages/files-mfe/package.json'))).toBe(true);
  });

  it('skips a dangling entry in src-app/mfe_packages and still creates the package', async () => {
    writeSyntheticScaffold(workspace);
    symlinkSync(
      join(workspace, 'no-such-target'),
      join(workspace, 'src-app/mfe_packages/dangling')
    );

    const created = await run('files', 'Files');
    expect(created.directoryRelative).toBe('src-app/mfe_packages/files-mfe');
    expect(existsSync(join(workspace, 'src-app/mfe_packages/files-mfe/package.json'))).toBe(true);
  });

  it('refuses a package name a workspace folder outside mfe_packages already uses', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(
      join(workspace, 'package.json'),
      JSON.stringify({ name: 'fixture-project', workspaces: ['packages/*'] }),
      'utf8'
    );
    mkdirSync(join(workspace, 'packages/files-mfe'), { recursive: true });
    writeFileSync(
      join(workspace, 'packages/files-mfe/package.json'),
      JSON.stringify({ name: '@gears-frontx/files-mfe' }),
      'utf8'
    );
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('@gears-frontx/files-mfe');
    expect(error.message).toContain('packages/files-mfe');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a package name an explicit workspace path already uses', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(
      join(workspace, 'package.json'),
      JSON.stringify({ name: 'fixture-project', workspaces: ['tools/cli', 'packages/*'] }),
      'utf8'
    );
    mkdirSync(join(workspace, 'tools/cli'), { recursive: true });
    writeFileSync(
      join(workspace, 'tools/cli/package.json'),
      JSON.stringify({ name: '@gears-frontx/files-mfe' }),
      'utf8'
    );
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('@gears-frontx/files-mfe');
    expect(error.message).toContain('tools/cli/package.json');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('reads the object form of workspaces ({ packages: [...] }) as well as the array form', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(
      join(workspace, 'package.json'),
      JSON.stringify({
        name: 'fixture-project',
        workspaces: { packages: ['src-app/mfe_packages/*', 'tools/plugins/files'] },
      }),
      'utf8'
    );
    mkdirSync(join(workspace, 'tools/plugins/files'), { recursive: true });
    writeFileSync(
      join(workspace, 'tools/plugins/files/package.json'),
      JSON.stringify({ name: '@gears-frontx/files-mfe' }),
      'utf8'
    );
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('@gears-frontx/files-mfe');
    expect(error.message).toContain('tools/plugins/files/package.json');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('creates a screen whose slug an existing package carries only as a menu label, not as a route', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('documents', {
      mfeJson: {
        manifest: { id: 'gts.a.b.mfe.mf_manifest.v1~org_a.app_b.mfe.other_manifest.v1' },
        entries: [],
        extensions: [
          { domain: FRONTX_SCREEN_DOMAIN, route: '/documents', presentation: { label: 'Files' } },
        ],
      },
    });

    const created = await run('files', 'Files');

    expect(created.directoryRelative).toBe('src-app/mfe_packages/files-mfe');
    expect(created.route).toBe('/files');
  });

  it('creates a screen whose GTS id an existing package carries only as a menu label', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), '{"vendor":"acme","package":"app"}\n', 'utf8');
    writeExistingPackage('documents', {
      mfeJson: {
        manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~acme.app.mfe.documents_manifest.v1' },
        entries: [],
        extensions: [
          {
            domain: FRONTX_SCREEN_DOMAIN,
            route: '/documents',
            presentation: { label: 'gts.a.b.c.d.v1~acme.app.mfe.files.v1' },
          },
        ],
      },
    });

    const created = await run('files', 'Files');

    expect(created.directoryRelative).toBe('src-app/mfe_packages/files-mfe');
  });

  it('creates a screen beside a package whose mfe.json holds collections of the wrong shape', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), '{"vendor":"acme","package":"app"}\n', 'utf8');
    writeExistingPackage('broken', {
      mfeJson: { manifest: null, exposes: { './a': null }, domains: {}, entries: [null, 5], extensions: [null] },
    });

    const created = await run('files', 'Files');

    expect(created.directoryRelative).toBe('src-app/mfe_packages/files-mfe');
  });

  it('refuses a GTS id the shared folder carries, which is no package but is scanned for conflicts', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), '{"vendor":"acme","package":"app"}\n', 'utf8');
    writeExistingPackage('shared', {
      mfeJson: { entries: [{ id: 'gts.frontx.mfes.mfe.entry.v1~acme.app.mfe.files.v1' }], extensions: [] },
    });

    const error = await runRefused('files', 'Files');

    expect(error.message).toContain('The GTS id acme.app.mfe.files.v1 is already present in src-app/mfe_packages/shared/mfe.json');
  });

  it('creates a screen whose slug an existing package carries only inside an array that names no route', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('other', {
      mfeJson: {
        manifest: { id: 'gts.a.b.mfe.mf_manifest.v1~org_a.app_b.mfe.other_manifest.v1' },
        entries: [],
        extensions: [],
        required: ['target'],
      },
    });

    const created = await run('target', 'Target');

    expect(created.directoryRelative).toBe('src-app/mfe_packages/target-mfe');
  });

  it('refuses a route an existing package declares without its leading slash', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('other', {
      mfeJson: {
        manifest: { id: 'gts.a.b.mfe.mf_manifest.v1~org_a.app_b.mfe.other_manifest.v1' },
        entries: [],
        extensions: [{ domain: FRONTX_SCREEN_DOMAIN, route: 'files' }],
      },
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('The route /files is already taken');
    expect(error.message).toContain('src-app/mfe_packages/other/mfe.json');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a route an existing package declares with a different letter case', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('other', {
      mfeJson: {
        manifest: { id: 'gts.a.b.mfe.mf_manifest.v1~org_a.app_b.mfe.other_manifest.v1' },
        entries: [],
        extensions: [{ domain: FRONTX_SCREEN_DOMAIN, route: '/Files' }],
      },
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('The route /files is already taken');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('reuses the identity file written for the first screen in the run that creates the next one', async () => {
    writeSyntheticScaffold(workspace);

    const first = await run('files', 'Files');
    const identityPath = join(workspace, PROJECT_IDENTITY_RELATIVE);
    const written = readFileSync(identityPath, 'utf8');
    expect(JSON.parse(written)).toEqual(first.identity);

    // The consistent intermediate state: the identity file of the first run
    // without any package. The next run reads its pair from the file instead
    // of refusing, and chains its ids onto it.
    rmSync(join(workspace, 'src-app/mfe_packages/files-mfe'), { recursive: true, force: true });
    const second = await run('media-library', 'Media Library');
    expect(second.identity).toEqual(first.identity);
    expect(readFileSync(identityPath, 'utf8')).toBe(written);
    expect(existsSync(join(workspace, 'src-app/mfe_packages/media-library-mfe/mfe.json'))).toBe(true);
  });

  it('refuses the run whose pair another concurrent run put in the identity file first, and leaves no package', async () => {
    // Two runs on one fresh project: each derives its own random vendor
    // token, so the run that loses the identity file was built on a pair the
    // file does not name. The loser must be refused before its package is
    // moved into place, leaving exactly one package.
    writeSyntheticScaffold(workspace);

    const results = await Promise.allSettled([run('files', 'Files'), run('settings', 'Settings')]);
    const created: string[] = [];
    const refused: ScreenError[] = [];
    for (const result of results) {
      if (result.status === 'fulfilled') created.push(result.value.arguments.slug);
      else if (result.reason instanceof ScreenError) refused.push(result.reason);
    }
    expect(created).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(refused[0]?.kind).toBe('precondition');
    expect(refused[0]?.message).toContain(PROJECT_IDENTITY_RELATIVE);
    expect(refused[0]?.message).toContain('another run with a different vendor and package');

    const refusedSlug = created[0] === 'files' ? 'settings' : 'files';
    expect(existsSync(join(workspace, 'src-app/mfe_packages', `${refusedSlug}-mfe`))).toBe(false);
    expect(existsSync(join(workspace, 'src-app/mfe_packages', `${created[0]}-mfe/package.json`))).toBe(true);
    const identity = JSON.parse(readFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), 'utf8')) as {
      vendor: string;
      package: string;
    };
    expect(identity.vendor).toMatch(/^project_[0-9a-f]{12}$/);
    expect(readdirSync(join(workspace, STAGING_ROOT_RELATIVE))).toEqual([]);
  });

  it('refuses a project.json directory in identity resolution as one that does not parse as JSON, and leaves no package', async () => {
    writeSyntheticScaffold(workspace);
    // A directory where the identity file belongs cannot be read as JSON, so
    // identity resolution refuses before the identity commit and its hard
    // link are ever reached.
    mkdirSync(join(workspace, PROJECT_IDENTITY_RELATIVE), { recursive: true });

    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain(PROJECT_IDENTITY_RELATIVE);
    expect(error.message).toContain('does not parse as JSON');
    expect(snapshotTree(workspace)).toEqual(before);
    expect(existsSync(join(workspace, 'src-app/mfe_packages/files-mfe'))).toBe(false);
    const mfePackagesDir = join(workspace, 'src-app/mfe_packages');
    expect(
      readdirSync(mfePackagesDir).filter((name) => name.startsWith('.project.json'))
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Values per substitution kind
// ---------------------------------------------------------------------------

describe('value computation per kind', () => {
  const identity = { vendor: 'project_0123abcd4567', package: 'my_app' };

  it('derives every literal value from the slug, the title and the identity', () => {
    const values = computeScreenValues('media-library', 'Media Library', 3040, identity);
    expect(values.packageName).toBe('@gears-frontx/media-library-mfe');
    expect(values.previewPort).toBe('--port 3040');
    expect(values.gtsManifestInstance).toBe('project_0123abcd4567.my_app.mfe.media_library_manifest.v1');
    expect(values.gtsEntryInstance).toBe('project_0123abcd4567.my_app.mfe.media_library.v1');
    expect(values.gtsExtensionInstance).toBe('project_0123abcd4567.my_app.screens.media_library.v1');
    expect(values.route).toBe('/media-library');
    expect(values.menuLabel).toBe('Media Library');
    expect(values.htmlTitle).toBe('Media Library');
    expect(values.sliceName).toBe('media-library/home');
    expect(values.appId).toBe('media-library-mfe-app');
    expect(values.screenTitle).toBe('Media Library');
  });

  it('maps every literal kind to its own value and leaves the keyed kind out', () => {
    const values = computeScreenValues('files', 'Files', 3010, identity);
    expect(substitutionValue('package-name', values)).toBe('@gears-frontx/files-mfe');
    expect(substitutionValue('preview-port', values)).toBe('--port 3010');
    expect(substitutionValue('gts-manifest-instance', values)).toBe(
      'project_0123abcd4567.my_app.mfe.files_manifest.v1'
    );
    expect(substitutionValue('gts-entry-instance', values)).toBe('project_0123abcd4567.my_app.mfe.files.v1');
    expect(substitutionValue('gts-extension-instance', values)).toBe(
      'project_0123abcd4567.my_app.screens.files.v1'
    );
    expect(substitutionValue('route', values)).toBe('/files');
    expect(substitutionValue('menu-label', values)).toBe('Files');
    expect(substitutionValue('html-title', values)).toBe('Files');
    expect(substitutionValue('slice-name', values)).toBe('files/home');
    expect(substitutionValue('app-id', values)).toBe('files-mfe-app');
    expect(substitutionValue('screen-title', values)).toBeUndefined();
  });

  it('keeps exactly five tokens in every GTS instance segment', () => {
    const values = computeScreenValues('media-library', 'Media Library', 3010, identity);
    for (const id of [values.gtsManifestInstance, values.gtsEntryInstance, values.gtsExtensionInstance]) {
      expect(id.split('.')).toHaveLength(5);
      expect(() => assertFiveInstanceTokens(id, 'id')).not.toThrow();
    }
    expect(() => assertFiveInstanceTokens('a.b.c.v1', 'id')).toThrow(/five/);
    expect(() => assertFiveInstanceTokens('a.b.c.d.e.f', 'id')).toThrow(/five/);
  });

  it('turns the slug into the snake form for the id tokens', () => {
    expect(slugToSnake('media-library')).toBe('media_library');
    expect(slugToSnake('files')).toBe('files');
  });
});

// ---------------------------------------------------------------------------
// Escaping a hostile title
// ---------------------------------------------------------------------------

describe('escaping of a hostile title', () => {
  const HOSTILE_TITLE = 'Files & "Media" <1>';

  it('writes the title intact into JSON and escaped into HTML', async () => {
    writeSyntheticScaffold(workspace);
    await run('files', HOSTILE_TITLE);

    const packageDir = join(workspace, 'src-app/mfe_packages/files-mfe');
    const mfeJson = JSON.parse(readFileSync(join(packageDir, 'mfe.json'), 'utf8')) as {
      extensions: Array<{ presentation: { label: string } }>;
    };
    expect(mfeJson.extensions[0]?.presentation?.label).toBe(HOSTILE_TITLE);

    const en = JSON.parse(readFileSync(join(packageDir, 'src/screens/home/i18n/en.json'), 'utf8')) as {
      title: string;
      empty_state: string;
    };
    expect(en.title).toBe(HOSTILE_TITLE);
    expect(en.empty_state).toBe('Nothing yet.');

    const de = JSON.parse(readFileSync(join(packageDir, 'src/screens/home/i18n/de.json'), 'utf8')) as {
      title: string;
    };
    expect(de.title).toBe(HOSTILE_TITLE);

    const html = readFileSync(join(packageDir, 'index.html'), 'utf8');
    expect(html).toContain('<title>Files &amp; &quot;Media&quot; &lt;1&gt;</title>');
    expect(html).not.toContain('<title>Files & "Media"');

    const slice = readFileSync(join(packageDir, 'src/slices/homeSlice.ts'), 'utf8');
    expect(slice).toContain("'files/home'");
  });

  it('puts the unescaped menu label on the Menu output line', async () => {
    writeSyntheticScaffold(workspace);
    const created = await run('files', HOSTILE_TITLE);
    expect(created.lines).toContain('Menu: Files & "Media" <1>');
  });
});

// ---------------------------------------------------------------------------
// Port choice
// ---------------------------------------------------------------------------

/**
 * Whether `port` is one of the preview port sequence the documents state:
 * 3010 to 3990 in steps of 10.
 */
function isInPreviewPortSequence(port: number): boolean {
  return port >= 3010 && port <= 3990 && (port - 3010) % 10 === 0;
}

describe('port choice', () => {
  it('skips ports the project packages declare and takes the next in the sequence', async () => {
    // The injected probe answers true for every port, so the only reason to
    // skip 3010 and 3020 is their declaration, and the choice is exact
    // whatever the machine this runs on holds.
    writeExistingPackage('one', { port: 3010 });
    writeExistingPackage('two', { port: 3020 });

    expect(declaredPreviewPorts(join(workspace, 'src-app/mfe_packages'))).toEqual(
      new Map([
        ['one', 3010],
        ['two', 3020],
      ])
    );

    const choice = await chooseScreenPreviewPort({
      mfePackagesDir: join(workspace, 'src-app/mfe_packages'),
      hostPort: 5173,
      isFree: () => Promise.resolve(true),
    });
    expect(choice).toEqual({
      ok: true,
      port: 3030,
      declaredBy: new Map([
        ['one', 3010],
        ['two', 3020],
      ]),
    });
  });

  it('never takes a port a real listener already holds', async (ctx) => {
    const { createServer } = await import('node:net');
    // The fixture owns a port before the chooser runs: it binds the sequence
    // ports in order until one listen succeeds, so the port the chooser must
    // skip is really busy from the start, not free-then-taken in a race.
    let blocker: Awaited<ReturnType<typeof createServer>> | undefined;
    let held: number | undefined;
    for (let port = 3010; port <= 3990 && blocker === undefined; port += 10) {
      const server = createServer();
      const bound = await new Promise<boolean>((resolve) => {
        server.once('error', () => resolve(false));
        server.listen(port, '127.0.0.1', () => resolve(true));
      });
      if (bound) {
        blocker = server;
        held = port;
      }
    }
    if (blocker === undefined || held === undefined) {
      ctx.skip('no port of the 3010 to 3990 sequence could be bound on 127.0.0.1 on this machine right now');
      return;
    }

    try {
      const choice = await chooseScreenPreviewPort({
        mfePackagesDir: join(workspace, 'src-app/mfe_packages'),
        hostPort: 5173,
      });
      // Both outcomes are accepted: the chooser takes another port of the
      // sequence, or refuses when the sequence is exhausted for it. Holding
      // the port this fixture owns would fail the case.
      if (choice.ok) {
        expect(isInPreviewPortSequence(choice.port)).toBe(true);
        expect(choice.port).not.toBe(held);
      } else {
        expect(choice.reason).toContain('No free preview port between 3010 and 3990');
      }
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });

  it('never takes the host dev port', async () => {
    // The injected probe answers true for every port, so the only reason to
    // skip 3010 is that it is the host's, and the choice is exact whatever
    // the machine this runs on holds.
    const choice = await chooseScreenPreviewPort({
      mfePackagesDir: join(workspace, 'src-app/mfe_packages'),
      hostPort: 3010,
      isFree: () => Promise.resolve(true),
    });
    expect(choice).toEqual({ ok: true, port: 3020, declaredBy: new Map() });
  });

  it('refuses when every port of the sequence is unavailable', async () => {
    const choice = await chooseScreenPreviewPort({
      mfePackagesDir: join(workspace, 'src-app/mfe_packages'),
      hostPort: 5173,
      isFree: () => Promise.resolve(false),
    });
    expect(choice.ok).toBe(false);
    if (!choice.ok) expect(choice.reason).toContain('No free preview port between 3010 and 3990');
  });

  it('the created package declares the chosen port in dev and preview', async () => {
    writeSyntheticScaffold(workspace);
    const created = await run('files', 'Files');
    expect(isInPreviewPortSequence(created.port)).toBe(true);
    const packageJson = JSON.parse(
      readFileSync(join(workspace, 'src-app/mfe_packages/files-mfe/package.json'), 'utf8')
    ) as { scripts: Record<string, string> };
    expect(packageJson.scripts.preview).toContain(`--port ${created.port}`);
    expect(packageJson.scripts.dev).toContain(`--port ${created.port}`);
    expect(packageJson.scripts.preview).not.toContain('3099');
  });

  it('refuses a FRONTX_VERIFY_HOST_PORT that is not a port', async () => {
    writeSyntheticScaffold(workspace);
    const previous = process.env.FRONTX_VERIFY_HOST_PORT;
    process.env.FRONTX_VERIFY_HOST_PORT = 'abc';
    try {
      const before = snapshotTree(workspace);
      const error = await runRefused('files', 'Files');
      expect(error.kind).toBe('precondition');
      expect(error.message).toContain('FRONTX_VERIFY_HOST_PORT');
      expect(error.message).toContain('"abc"');
      expect(snapshotTree(workspace)).toEqual(before);
    } finally {
      if (previous === undefined) delete process.env.FRONTX_VERIFY_HOST_PORT;
      else process.env.FRONTX_VERIFY_HOST_PORT = previous;
    }
  });
});

// ---------------------------------------------------------------------------
// Project identity
// ---------------------------------------------------------------------------

describe('project identity', () => {
  it('writes a new identity file as part of a successful creation', async () => {
    writeSyntheticScaffold(workspace);
    await run('files', 'Files');

    const identityPath = join(workspace, PROJECT_IDENTITY_RELATIVE);
    expect(existsSync(identityPath)).toBe(true);
    const identity = JSON.parse(readFileSync(identityPath, 'utf8')) as {
      vendor: string;
      package: string;
    };
    expect(identity.vendor).toMatch(/^project_[0-9a-f]{12}$/);
    expect(identity.package).toMatch(/^[a-z][a-z0-9_]*$/);
  });

  it('derives the package token from the project folder name', () => {
    expect(packageTokenFromDirectoryName('My App')).toBe('my_app');
    expect(packageTokenFromDirectoryName('my-app')).toBe('my_app');
    expect(packageTokenFromDirectoryName('9lives')).toBe('lives');
    expect(packageTokenFromDirectoryName('__weird__name__')).toBe('weird_name');
    expect(packageTokenFromDirectoryName('***')).toBe('app');
  });

  it('reuses the identity file on the second screen and never rewrites it', async () => {
    writeSyntheticScaffold(workspace);
    await run('files', 'Files');
    const identityPath = join(workspace, PROJECT_IDENTITY_RELATIVE);
    const first = readFileSync(identityPath, 'utf8');

    await run('settings', 'Settings');

    expect(readFileSync(identityPath, 'utf8')).toBe(first);
    const identity = JSON.parse(first) as { vendor: string; package: string };
    const pair = `${identity.vendor}.${identity.package}`;
    for (const name of ['files-mfe', 'settings-mfe']) {
      const mfeJson = JSON.parse(
        readFileSync(join(workspace, 'src-app/mfe_packages', name, 'mfe.json'), 'utf8')
      ) as { manifest: { id: string }; entries: Array<{ id: string }>; extensions: Array<{ id: string }> };
      const ids = [mfeJson.manifest.id, ...mfeJson.entries.map((e) => e.id), ...mfeJson.extensions.map((e) => e.id)];
      expect(ids.length).toBeGreaterThanOrEqual(3);
      for (const id of ids) {
        const tokens = (id.split('~').at(-1) ?? '').split('.');
        expect(`${tokens[0]}.${tokens[1]}`).toBe(pair);
      }
    }
  });

  it('derives the identity from an existing own package', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('billing', {
      mfeJson: {
        manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.billing_manifest.v1' },
        entries: [],
        extensions: [],
      },
    });

    const resolution = resolveProjectIdentity(workspace, join(workspace, 'src-app/mfe_packages'));
    expect(resolution.ok).toBe(true);
    if (!resolution.ok) return;
    expect(resolution.identity).toEqual({ vendor: 'my_org', package: 'my_app' });
    expect(resolution.existed).toBe(false);
  });

  it('derives the identity from an own package that is a directory link', async (ctx) => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('billing', {
      mfeJson: {
        manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.billing_manifest.v1' },
        entries: [],
        extensions: [],
      },
    });
    linkExistingPackage(ctx, 'billing');

    const created = await run('files', 'Files');

    expect(created.identity).toEqual({ vendor: 'my_org', package: 'my_app' });
  });

  for (const includeExamples of ['', '1']) {
    it(`takes no pair from a linked template example with FRONTX_INCLUDE_TEMPLATE_EXAMPLES="${includeExamples}"`, async (ctx) => {
      writeSyntheticScaffold(workspace);
      writeExistingPackage('demo', {
        mfeJson: {
          templateExample: true,
          manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.demo_manifest.v1' },
          entries: [],
          extensions: [],
        },
      });
      linkExistingPackage(ctx, 'demo');

      vi.stubEnv('FRONTX_INCLUDE_TEMPLATE_EXAMPLES', includeExamples);
      try {
        const created = await run('files', 'Files');
        expect(created.identity.vendor).toMatch(/^project_[0-9a-f]{12}$/);
      } finally {
        vi.unstubAllEnvs();
      }
    });
  }

  // The type id's own `frontx.mfes` is the template's, never the project's.
  const idsWithoutPair: Array<[string, string]> = [
    ['a type id', 'gts.frontx.mfes.mfe.mf_manifest.v1'],
    ['a type id with its closing ~', 'gts.frontx.mfes.mfe.mf_manifest.v1~'],
    ['a chained type id', 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.billing_manifest.v1~'],
    ['an instance named by a UUID', 'gts.frontx.mfes.mfe.mf_manifest.v1~7a1d2f34-5678-49ab-9012-abcdef123456'],
    ['a wildcard pattern', 'gts.frontx.mfes.mfe.mf_manifest.v1~acme.billing.*'],
    ['a malformed id', 'gts.frontx.mfes.mfe.mf_manifest.v1~Acme.App.mfe.billing_manifest.v1'],
  ];
  for (const [what, id] of idsWithoutPair) {
    it(`refuses when the only own package carries ${what}, naming the id`, async () => {
      writeSyntheticScaffold(workspace);
      writeExistingPackage('billing', { mfeJson: { manifest: { id }, entries: [], extensions: [] } });

      const before = snapshotTree(workspace);
      const error = await runRefused('files', 'Files');
      expect(error.kind).toBe('precondition');
      expect(error.message).toContain('none of their manifest ids names a vendor and package pair');
      expect(error.message).toContain(`billing: ${JSON.stringify(id)}`);
      expect(error.message).toContain('Create src-app/mfe_packages/project.json by hand');
      expect(existsSync(join(workspace, PROJECT_IDENTITY_RELATIVE))).toBe(false);
      expect(snapshotTree(workspace)).toEqual(before);
    });
  }

  // `text` replaces the mfe.json of a package that is otherwise complete.
  const manifestsWithoutId: Array<[what: string, text: string, reason: string]> = [
    ['does not parse', '{ "manifest": ', 'mfe.json does not parse as JSON'],
    ['holds no object', 'null', 'mfe.json has no manifest.id string'],
    ['has no manifest', '{ "entries": [], "extensions": [] }', 'mfe.json has no manifest.id string'],
    ['has a manifest.id that is a number', '{ "manifest": { "id": 5 } }', 'mfe.json has no manifest.id string'],
  ];
  for (const [what, text, reason] of manifestsWithoutId) {
    it(`refuses when the mfe.json of the only own package ${what}, naming the package and the reason`, async () => {
      writeSyntheticScaffold(workspace);
      writeExistingPackage('billing');
      writeFileSync(join(workspace, 'src-app/mfe_packages/billing/mfe.json'), text, 'utf8');

      const before = snapshotTree(workspace);
      const error = await runRefused('files', 'Files');
      expect(error.kind).toBe('precondition');
      expect(error.message).toContain(`(billing: ${reason})`);
      expect(error.message).toContain('Create src-app/mfe_packages/project.json by hand');
      expect(snapshotTree(workspace)).toEqual(before);
    });
  }

  it('names every own package with its own reason when none of them gives a pair', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('billing', { mfeJson: { manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1' } } });
    writeExistingPackage('orders', { mfeJson: { entries: [] } });
    writeExistingPackage('reports');
    writeFileSync(join(workspace, 'src-app/mfe_packages/reports/mfe.json'), '{', 'utf8');

    const error = await runRefused('files', 'Files');

    expect(error.message).toContain('billing: "gts.frontx.mfes.mfe.mf_manifest.v1"');
    expect(error.message).toContain('orders: mfe.json has no manifest.id string');
    expect(error.message).toContain('reports: mfe.json does not parse as JSON');
  });

  it('takes the pair of a readable own package beside packages that give none', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('billing', {
      mfeJson: { manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.billing_manifest.v1' } },
    });
    writeExistingPackage('orders', { mfeJson: { entries: [] } });
    writeExistingPackage('reports');
    writeFileSync(join(workspace, 'src-app/mfe_packages/reports/mfe.json'), '{', 'utf8');

    expect((await run('files', 'Files')).identity).toEqual({ vendor: 'my_org', package: 'my_app' });
  });

  it('generates a pair beside a folder without an mfe.json and a template example without a manifest', async () => {
    writeSyntheticScaffold(workspace);
    mkdirSync(join(workspace, 'src-app/mfe_packages/notes'));
    writeExistingPackage('demo', { mfeJson: { templateExample: true } });

    expect((await run('files', 'Files')).identity.vendor).toMatch(/^project_[0-9a-f]{12}$/);
  });

  it('takes no pair and no preview port from the shared folder, which is no package', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('shared', {
      port: 3010,
      mfeJson: { manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.shared_manifest.v1' } },
    });

    expect((await run('files', 'Files')).identity.vendor).toMatch(/^project_[0-9a-f]{12}$/);
    expect([...declaredPreviewPorts(join(workspace, 'src-app/mfe_packages')).keys()]).not.toContain('shared');
  });

  it('escapes control characters and line breaks of a manifest id it names', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('billing', {
      mfeJson: { manifest: { id: '\u001b[2J\nCreated ok' }, entries: [], extensions: [] },
    });

    const error = await runRefused('files', 'Files');

    expect(error.message).toContain(String.raw`(billing: "\u001b[2J\nCreated ok")`);
  });

  it('refuses own packages whose pairs disagree, listing the pairs', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('one', {
      mfeJson: {
        manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~org_one.app_one.mfe.one_manifest.v1' },
        entries: [],
        extensions: [],
      },
    });
    writeExistingPackage('two', {
      mfeJson: {
        manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~org_two.app_two.mfe.two_manifest.v1' },
        entries: [],
        extensions: [],
      },
    });

    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('org_one.app_one');
    expect(error.message).toContain('org_two.app_two');
    expect(error.message).toContain('Create src-app/mfe_packages/project.json by hand');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses an invalid identity file, naming the file', async () => {
    writeSyntheticScaffold(workspace);
    mkdirSync(join(workspace, 'src-app/mfe_packages'), { recursive: true });
    writeFileSync(
      join(workspace, PROJECT_IDENTITY_RELATIVE),
      JSON.stringify({ vendor: 'My Org', package: 'my_app' }),
      'utf8'
    );
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain(PROJECT_IDENTITY_RELATIVE);
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('does not write the identity file when a precondition fails after the identity is resolved', async () => {
    writeSyntheticScaffold(workspace);
    // An exposes entry the "entries" do not declare: the refusal comes from
    // the staged-copy check, which runs after the identity is resolved and
    // held, so a regression that wrote the file inside identity resolution
    // fails here.
    const mfeJsonPath = join(workspace, 'src-app/mfe_packages/_blank-mfe/mfe.json');
    const mfeJson = JSON.parse(readFileSync(mfeJsonPath, 'utf8')) as {
      exposes: Record<string, string[]>;
    };
    mfeJson.exposes['./ghost'] = [
      'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.blank.mfe.ghost.v1',
    ];
    writeFileSync(mfeJsonPath, JSON.stringify(mfeJson, null, 2), 'utf8');

    await runRefused('files', 'Files');
    expect(existsSync(join(workspace, PROJECT_IDENTITY_RELATIVE))).toBe(false);
  });

  it('reports a failure of the identity commit as a precondition naming the file, and leaves no identity and no package', async (ctx) => {
    if (process.platform === 'win32') {
      ctx.skip('Windows has no directory permission bits a test can take away');
      return;
    }
    if (process.getuid?.() === 0) {
      ctx.skip('root writes into a directory whose write permission was removed');
      return;
    }
    writeSyntheticScaffold(workspace);
    const mfePackagesDir = join(workspace, 'src-app/mfe_packages');
    chmodSync(mfePackagesDir, 0o555);
    try {
      const before = snapshotTree(workspace);
      const error = await runRefused('files', 'Files');
      expect(error.kind).toBe('precondition');
      expect(error.message.startsWith('Could not create src-app/mfe_packages/project.json')).toBe(true);
      expect(existsSync(join(mfePackagesDir, 'files-mfe'))).toBe(false);
      expect(existsSync(join(mfePackagesDir, 'project.json'))).toBe(false);
      expect(readdirSync(mfePackagesDir).filter((name) => name.startsWith('.project.json'))).toEqual([]);
      expect(snapshotTree(workspace)).toEqual(before);
    } finally {
      chmodSync(mfePackagesDir, 0o755);
    }
  });

  it('refuses a derived pair whose tokens do not match the identity pattern, naming the pair', async () => {
    writeSyntheticScaffold(workspace);
    writeExistingPackage('billing', {
      mfeJson: {
        manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~_acme.app.mfe.billing_manifest.v1' },
        entries: [],
        extensions: [],
      },
    });
    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('"_acme.app"');
    expect(error.message).toContain('Create src-app/mfe_packages/project.json by hand');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('keeps an identity file that already holds the pair and does not rewrite it', async () => {
    writeSyntheticScaffold(workspace);
    const identityPath = join(workspace, PROJECT_IDENTITY_RELATIVE);
    const original = '{ "vendor": "my_org", "package": "my_app" }\n';
    writeFileSync(identityPath, original, 'utf8');

    const created = await run('files', 'Files');
    expect(created.identity).toEqual({ vendor: 'my_org', package: 'my_app' });
    expect(readFileSync(identityPath, 'utf8')).toBe(original);
    const mfeJson = JSON.parse(
      readFileSync(join(workspace, 'src-app/mfe_packages/files-mfe/mfe.json'), 'utf8')
    ) as { manifest: { id: string } };
    expect(mfeJson.manifest.id.startsWith('gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Staging and creation
// ---------------------------------------------------------------------------

describe('staging', () => {
  it('removes its own staging folder after a success and keeps the shared one', async () => {
    writeSyntheticScaffold(workspace);
    await run('files', 'Files');
    expect(readdirSync(join(workspace, STAGING_ROOT_RELATIVE))).toEqual([]);
  });

  it('removes its own staging folder after a failure and keeps the shared one', async () => {
    writeSyntheticScaffold(workspace);
    // A file the scaffold does not list the manifest find for still carries it
    // after the substitutions, so the staged-copy check refuses the copy.
    const slicePath = join(workspace, 'src-app/mfe_packages/_blank-mfe/src/slices/homeSlice.ts');
    writeFileSync(
      slicePath,
      "export const sliceName = '_blank/home';\n// copied id: frontx.blank.mfe.manifest.v1\n",
      'utf8'
    );

    await runRefused('files', 'Files');
    expect(readdirSync(join(workspace, STAGING_ROOT_RELATIVE))).toEqual([]);
  });

  it('leaves a leftover staging folder of another run in place', async () => {
    writeSyntheticScaffold(workspace);
    const leftover = join(workspace, STAGING_ROOT_RELATIVE, 'another-run');
    mkdirSync(leftover, { recursive: true });
    writeFileSync(join(leftover, 'marker.txt'), 'another run is staging here\n', 'utf8');

    await run('files', 'Files');

    expect(existsSync(join(leftover, 'marker.txt'))).toBe(true);
    expect(existsSync(join(workspace, 'src-app/mfe_packages/files-mfe/package.json'))).toBe(true);
    expect(readdirSync(join(workspace, STAGING_ROOT_RELATIVE)).sort()).toEqual(['another-run']);
  });

  it('gives the created package folder the mode of the scaffold folder, not the 0700 of the staging folder', async (ctx) => {
    if (process.platform === 'win32') {
      ctx.skip('Windows has no permission bits');
      return;
    }
    writeSyntheticScaffold(workspace);
    await run('files', 'Files');
    const scaffoldMode = statSync(join(workspace, 'src-app/mfe_packages/_blank-mfe')).mode & 0o777;
    const createdMode = statSync(join(workspace, 'src-app/mfe_packages/files-mfe')).mode & 0o777;
    expect(createdMode).toBe(scaffoldMode);
  });

  it('does not take over the setgid bit of a scaffold folder', async (ctx) => {
    writeSyntheticScaffold(workspace);
    const modeOf = (name: string): number =>
      statSync(join(workspace, 'src-app/mfe_packages', name, 'src')).mode & 0o7777;
    chmodSync(join(workspace, 'src-app/mfe_packages/_blank-mfe/src'), 0o2755);
    if (modeOf('_blank-mfe') !== 0o2755) {
      ctx.skip('the system refuses the setgid bit');
    }

    await run('files', 'Files');

    expect(modeOf('files-mfe').toString(8)).toBe('755');
  });

  it('copies a read-only scaffold and keeps the permissions of its folders and files', async (ctx) => {
    if (process.platform === 'win32' || process.getuid?.() === 0) {
      ctx.skip('neither Windows nor root is held back by permission bits');
      return;
    }
    writeSyntheticScaffold(workspace);
    const mfePackagesDir = join(workspace, 'src-app/mfe_packages');
    const paths = ['src/slices/homeSlice.ts', 'src/slices', 'src', 'package.json', '.'];
    const modesOf = (name: string): string[] =>
      paths.map((path) => `${path} ${(statSync(join(mfePackagesDir, name, path)).mode & 0o777).toString(8)}`);
    const setFolderModes = (name: string, mode: number): void => {
      for (const path of ['.', 'src', 'src/slices']) {
        if (existsSync(join(mfePackagesDir, name))) chmodSync(join(mfePackagesDir, name, path), mode);
      }
    };
    chmodSync(join(mfePackagesDir, '_blank-mfe/package.json'), 0o444);
    chmodSync(join(mfePackagesDir, '_blank-mfe/src/slices/homeSlice.ts'), 0o444);
    setFolderModes('_blank-mfe', 0o555);
    try {
      await run('files', 'Files');
      expect(modesOf('files-mfe')).toEqual(modesOf('_blank-mfe'));
      expect(readdirSync(join(workspace, STAGING_ROOT_RELATIVE))).toEqual([]);
    } finally {
      // The cleanup of the workspace needs to write into the folders again.
      setFolderModes('_blank-mfe', 0o755);
      setFolderModes('files-mfe', 0o755);
    }
  });

  it('copies the scaffold without the omitted files and without installed, built and local files at any depth', async () => {
    writeSyntheticScaffold(workspace);
    const scaffoldDir = join(workspace, 'src-app/mfe_packages/_blank-mfe');
    const packageDir = join(workspace, 'src-app/mfe_packages/files-mfe');
    // What the copy takes besides: names that only resemble the skipped ones.
    writeFileSync(join(scaffoldDir, 'src/local.ts'), 'export {};\n', 'utf8');
    writeFileSync(join(scaffoldDir, 'src/distance.ts'), 'export {};\n', 'utf8');
    await run('expected', 'Expected');
    const expected = snapshotTree(join(workspace, 'src-app/mfe_packages/expected-mfe')).map((line) => line.split(' ')[0]);

    for (const folder of ['node_modules/left-pad', 'dist', 'dist-ssr', '.vite/deps', 'certs.local', 'src/dist', 'src/.vite']) {
      mkdirSync(join(scaffoldDir, folder), { recursive: true });
      writeFileSync(join(scaffoldDir, folder, 'junk.js'), 'junk\n', 'utf8');
    }
    // The same names in capitals, in folders of their own: a file system that ignores case would merge them with the ones above.
    for (const folder of ['src/slices/Dist', 'src/slices/Node_Modules']) {
      mkdirSync(join(scaffoldDir, folder));
      writeFileSync(join(scaffoldDir, folder, 'junk.js'), 'junk\n', 'utf8');
    }
    for (const file of ['.env.local', 'src/settings.local', 'src/.ENV.LOCAL', 'src/slices/settings.LOCAL']) writeFileSync(join(scaffoldDir, file), 'KEY=1\n', 'utf8');

    await run('files', 'Files');

    expect(existsSync(join(packageDir, 'node_modules'))).toBe(false);
    expect(snapshotTree(packageDir).map((line) => line.split(' ')[0])).toEqual(expected);
    expect(expected).toEqual(expect.arrayContaining(['src/local.ts', 'src/distance.ts', 'src/slices/homeSlice.ts']));
    expect(expected).not.toContain('scaffold.json');
  });

  it('leaves out a linked node_modules folder instead of refusing the scaffold for the link', async (ctx) => {
    writeSyntheticScaffold(workspace);
    const linked = join(workspace, 'elsewhere');
    mkdirSync(linked);
    try {
      symlinkSync(linked, join(workspace, 'src-app/mfe_packages/_blank-mfe/node_modules'), 'junction');
    } catch (error) {
      ctx.skip(`the system refuses to create a directory link: ${String(error)}`);
    }

    await run('files', 'Files');

    expect(existsSync(join(workspace, 'src-app/mfe_packages/files-mfe/node_modules'))).toBe(false);
  });

  it('removes the templateExample key from the created mfe.json', async () => {
    writeSyntheticScaffold(workspace);
    await run('files', 'Files');
    const text = readFileSync(join(workspace, 'src-app/mfe_packages/files-mfe/mfe.json'), 'utf8');
    expect(text).not.toContain('templateExample');
    const mfeJson = JSON.parse(text) as Record<string, unknown>;
    expect('templateExample' in mfeJson).toBe(false);
  });

  it('fails before the rename when the staged copy is inconsistent, leaving the project unchanged', async () => {
    writeSyntheticScaffold(workspace);
    // An exposes entry naming an id the entries do not declare trips the
    // staged-copy consistency check, after the copy, before the rename.
    const mfeJsonPath = join(workspace, 'src-app/mfe_packages/_blank-mfe/mfe.json');
    const mfeJson = JSON.parse(readFileSync(mfeJsonPath, 'utf8')) as {
      exposes: Record<string, string[]>;
    };
    mfeJson.exposes['./ghost'] = ['gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.blank.mfe.ghost.v1'];
    writeFileSync(mfeJsonPath, JSON.stringify(mfeJson, null, 2), 'utf8');

    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('frontx.blank.mfe.ghost.v1');
    expect(error.message).toContain('entries');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a staged copy whose package name was not substituted, before the rename', async () => {
    writeSyntheticScaffold(workspace);
    // A scaffold without the package-name substitution leaves the blank name
    // in the copy; the staged-copy check must catch the mismatch.
    editSyntheticScaffold((scaffold) => {
      scaffold.substitutions = scaffold.substitutions.filter((entry) => entry.kind !== 'package-name');
    });

    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain('@gears-frontx/blank-mfe');
    expect(error.message).toContain('@gears-frontx/files-mfe');
    expect(error.message).toContain("the scaffold's scaffold.json does not substitute the package name");
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a staged copy whose preview port was not substituted, before the rename', async () => {
    writeSyntheticScaffold(workspace);
    editSyntheticScaffold((scaffold) => {
      scaffold.substitutions = scaffold.substitutions.filter((entry) => entry.kind !== 'preview-port');
    });

    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain("the scaffold's scaffold.json does not substitute the preview port");
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses a staged copy whose preview script keeps its own port while dev takes the chosen one', async () => {
    writeSyntheticScaffold(workspace);
    // dev:all serves the package on the port of its preview script.
    writeFileSync(
      join(workspace, 'src-app/mfe_packages/_blank-mfe/package.json'),
      JSON.stringify({
        name: '@gears-frontx/blank-mfe',
        scripts: { dev: 'vite build && vite preview --port 3099', preview: 'vite preview --port 5173' },
      }),
      'utf8'
    );

    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.kind).toBe('precondition');
    expect(error.message).toContain("the scaffold's scaffold.json does not substitute the preview port");
    expect(snapshotTree(workspace)).toEqual(before);
  });

  const unsubstituted: Array<[kind: string, missing: string]> = [
    ['gts-manifest-instance', 'the GTS id acme.app.mfe.files_manifest.v1'],
    ['gts-entry-instance', 'the GTS id acme.app.mfe.files.v1'],
    ['gts-extension-instance', 'the GTS id acme.app.screens.files.v1'],
    ['route', 'the screen route /files'],
  ];
  for (const [kind, missing] of unsubstituted) {
    it(`refuses a staged copy without the ${kind} substitution, naming what is missing, before the rename`, async () => {
      writeSyntheticScaffold(workspace);
      writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), '{"vendor":"acme","package":"app"}\n', 'utf8');
      editSyntheticScaffold((scaffold) => {
        scaffold.substitutions = scaffold.substitutions.filter((entry) => entry.kind !== kind);
      });

      const before = snapshotTree(workspace);
      const error = await runRefused('files', 'Files');
      expect(error.kind).toBe('precondition');
      expect(error.message).toContain(`does not hold ${missing}:`);
      expect(error.message).toContain('Update the scaffold and its scaffold.json together.');
      expect(snapshotTree(workspace)).toEqual(before);
    });
  }

  for (const [kind, instance] of [
    ['gts-manifest-instance', 'acme.app.mfe.files_manifest.v1'],
    ['gts-entry-instance', 'acme.app.mfe.files.v1'],
    ['gts-extension-instance', 'acme.app.screens.files.v1'],
  ]) {
    it(`refuses a staged copy without the ${kind} substitution when only the menu label carries the id`, async () => {
      writeSyntheticScaffold(workspace);
      writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), '{"vendor":"acme","package":"app"}\n', 'utf8');
      editSyntheticScaffold((scaffold) => {
        scaffold.substitutions = scaffold.substitutions.filter((entry) => entry.kind !== kind);
      });

      const before = snapshotTree(workspace);
      const error = await runRefused('files', `gts.a.b.c.d.v1~${instance}`);
      expect(error.kind).toBe('precondition');
      expect(error.message).toContain(`does not hold the GTS id ${instance}:`);
      expect(snapshotTree(workspace)).toEqual(before);
    });
  }

  for (const [kind, instance] of [
    ['gts-manifest-instance', 'acme.app.mfe.files_manifest.v1'],
    ['gts-entry-instance', 'acme.app.mfe.files.v1'],
    ['gts-extension-instance', 'acme.app.screens.files.v1'],
  ]) {
    it(`refuses a staged copy whose ${kind} lands only in a field that refers to an id`, async () => {
      writeSyntheticScaffold(workspace);
      writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), '{"vendor":"acme","package":"app"}\n', 'utf8');
      // The defining field keeps a fixed id, which every screen made from this scaffold would share.
      let find = '';
      editSyntheticScaffold((scaffold) => {
        find = syntheticSubstitution(scaffold, kind).find ?? '';
      });
      const mfeJsonPath = join(workspace, 'src-app/mfe_packages/_blank-mfe/mfe.json');
      const mfeJson = JSON.parse(
        readFileSync(mfeJsonPath, 'utf8').replaceAll(find, 'frontx.blank.mfe.fixed.v1')
      ) as { entries: Array<{ domainActions: string[] }> };
      mfeJson.entries[0]!.domainActions = [`gts.frontx.mfes.comm.action.v1~${find}`];
      writeFileSync(mfeJsonPath, JSON.stringify(mfeJson, null, 2), 'utf8');

      const before = snapshotTree(workspace);
      const error = await runRefused('files', 'Files');
      expect(error.kind).toBe('precondition');
      expect(error.message).toContain(`does not hold the GTS id ${instance}:`);
      expect(snapshotTree(workspace)).toEqual(before);
    });
  }

  it('refuses a staged copy whose manifest id is a type id (closing ~), before the rename', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), '{"vendor":"acme","package":"app"}\n', 'utf8');
    const mfeJsonPath = join(workspace, 'src-app/mfe_packages/_blank-mfe/mfe.json');
    writeFileSync(
      mfeJsonPath,
      readFileSync(mfeJsonPath, 'utf8').replace('frontx.blank.mfe.manifest.v1"', 'frontx.blank.mfe.manifest.v1~"'),
      'utf8'
    );

    const before = snapshotTree(workspace);
    const error = await runRefused('files', 'Files');
    expect(error.message).toContain('does not hold the GTS id acme.app.mfe.files_manifest.v1:');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  /** Makes the label substitution write the route, so the title of a run is the route's text. */
  function routeFromTitle(): void {
    writeSyntheticScaffold(workspace);
    const mfeJsonPath = join(workspace, 'src-app/mfe_packages/_blank-mfe/mfe.json');
    writeFileSync(mfeJsonPath, readFileSync(mfeJsonPath, 'utf8').replace('/blank-home', 'Blank Home'), 'utf8');
    editSyntheticScaffold((scaffold) => {
      scaffold.substitutions = scaffold.substitutions.filter((entry) => entry.kind !== 'route');
    });
  }

  it('accepts a staged screen route without its leading slash, as the router does', async () => {
    routeFromTitle();

    await run('files', 'files');

    const created = JSON.parse(
      readFileSync(join(workspace, 'src-app/mfe_packages/files-mfe/mfe.json'), 'utf8')
    ) as { extensions: Array<{ route: string }> };
    expect(created.extensions[0]?.route).toBe('files');
  });

  for (const route of ['/Files', 'Files', '/files/', '//files']) {
    it(`refuses the staged screen route ${route}, which the router does not take for the slug files`, async () => {
      routeFromTitle();

      const before = snapshotTree(workspace);
      const error = await runRefused('files', route);
      expect(error.message).toContain('does not hold the screen route /files:');
      expect(snapshotTree(workspace)).toEqual(before);
    });
  }

  const SECOND_SCREEN = {
    id: 'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~frontx.fixed.screens.second.v1',
    domain: FRONTX_SCREEN_DOMAIN,
    route: '/second',
  };
  const OTHER_DOMAIN = 'gts.frontx.mfes.ext.domain.v1~frontx.screensets.layout.popup.v1';

  /** Writes a scaffold whose screen extension takes `first`, with `rest` as its further extensions. */
  function writeScaffoldWithExtensions(first: Record<string, unknown>, rest: Array<Record<string, unknown>>): void {
    writeSyntheticScaffold(workspace);
    writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), '{"vendor":"acme","package":"app"}\n', 'utf8');
    const mfeJsonPath = join(workspace, 'src-app/mfe_packages/_blank-mfe/mfe.json');
    const mfeJson = JSON.parse(readFileSync(mfeJsonPath, 'utf8')) as { extensions: Array<Record<string, unknown>> };
    mfeJson.extensions = [{ ...mfeJson.extensions[0], ...first }, ...rest];
    writeFileSync(mfeJsonPath, JSON.stringify(mfeJson, null, 2), 'utf8');
  }

  const splitScreens: Array<
    [what: string, first: Record<string, unknown>, rest: Array<Record<string, unknown>>, lacking: string]
  > = [
    [
      'the new route is on another screen',
      { route: '/first' },
      [{ ...SECOND_SCREEN, route: '/blank-home' }],
      'the screen route /files',
    ],
    ['the new id is in another domain', { domain: OTHER_DOMAIN }, [], `the domain ${FRONTX_SCREEN_DOMAIN}`],
    [
      'the new id is in another domain and the new route on another screen',
      { domain: OTHER_DOMAIN, route: '/first' },
      [{ ...SECOND_SCREEN, route: '/blank-home' }],
      `the domain ${FRONTX_SCREEN_DOMAIN}, the screen route /files`,
    ],
  ];
  for (const [what, first, rest, lacking] of splitScreens) {
    it(`refuses a staged copy where ${what}, before the rename`, async () => {
      writeScaffoldWithExtensions(first, rest);

      const before = snapshotTree(workspace);
      const error = await runRefused('files', 'Files');
      expect(error.kind).toBe('precondition');
      expect(error.message).toContain(
        `extensions[0] of the staged copy's mfe.json has the GTS id acme.app.screens.files.v1 but not ${lacking}:`
      );
      expect(error.message).toContain('Update the scaffold and its scaffold.json together.');
      expect(snapshotTree(workspace)).toEqual(before);
    });
  }

  it('creates a package with two screens when one of them has both the new id and the new route', async () => {
    writeScaffoldWithExtensions({}, [SECOND_SCREEN]);
    // The new screen stands second, so the check cannot be about the first extension alone.
    const mfeJsonPath = join(workspace, 'src-app/mfe_packages/_blank-mfe/mfe.json');
    const mfeJson = JSON.parse(readFileSync(mfeJsonPath, 'utf8')) as { extensions: unknown[] };
    mfeJson.extensions.reverse();
    writeFileSync(mfeJsonPath, JSON.stringify(mfeJson, null, 2), 'utf8');

    await run('files', 'Files');

    const created = JSON.parse(
      readFileSync(join(workspace, 'src-app/mfe_packages/files-mfe/mfe.json'), 'utf8')
    ) as { extensions: Array<{ route: string }> };
    expect(created.extensions.map(({ route }) => route)).toEqual(['/second', '/files']);
  });

  for (const [entry, skipped] of [
    ['dist/en.json', 'dist'],
    ['dist-ssr/en.json', 'dist-ssr'],
    ['src/.vite/en.json', '.vite'],
    ['src/en.local', 'en.local'],
    ['Dist/en.json', 'Dist'],
    ['src/en.LOCAL', 'en.LOCAL'],
  ]) {
    it(`refuses the substitution target ${entry}, which the copy never takes`, async () => {
      writeSyntheticScaffold(workspace);
      const file = join(workspace, 'src-app/mfe_packages/_blank-mfe', entry);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ title: 'Home' }), 'utf8');
      editSyntheticScaffold((scaffold) => {
        syntheticSubstitution(scaffold, 'screen-title').files.push(entry);
      });

      const before = snapshotTree(workspace);
      const error = await runRefused('files', 'Files');
      expect(error.kind).toBe('precondition');
      expect(error.message).toContain(`"${entry}"`);
      expect(error.message).toContain(`the copy never takes ${skipped}`);
      expect(snapshotTree(workspace)).toEqual(before);
    });
  }
});

// ---------------------------------------------------------------------------
// Publishing on other file systems
// ---------------------------------------------------------------------------

describe('publishing where the file system differs', () => {
  const mfePackages = (...segments: string[]): string => join(workspace, 'src-app/mfe_packages', ...segments);

  function systemError(code: string): Error {
    return Object.assign(new Error(`${code}: simulated`), { code });
  }

  /** `node_modules` on another volume: nothing under it can be renamed out of it. */
  function putStagingOnAnotherVolume(): void {
    const stagingRoot = join(workspace, STAGING_ROOT_RELATIVE);
    faults.beforeRename = (from) => {
      if (from.startsWith(stagingRoot)) throw systemError('EXDEV');
    };
  }

  /** The names in `src-app/mfe_packages` a finished run must not leave behind. */
  const scratchEntries = (): string[] => readdirSync(mfePackages()).filter((name) => name.startsWith('.'));

  it('creates the package across volumes with the modes of the scaffold folder and its nested folders', async () => {
    writeSyntheticScaffold(workspace);
    // Two modes, so whatever default a umask gives new folders (0750 is one) differs from at least one.
    const folderModes: Array<[path: string, mode: number]> = [['.', 0o710], ['src', 0o750], ['src/slices', 0o710]];
    const modesOf = (name: string): string[] =>
      folderModes.map(([path]) => `${path} ${(statSync(mfePackages(name, path)).mode & 0o777).toString(8)}`);
    for (const [path, mode] of folderModes) chmodSync(mfePackages('_blank-mfe', path), mode);
    putStagingOnAnotherVolume();

    await run('files', 'Files');

    expect(existsSync(mfePackages('files-mfe/src/slices/homeSlice.ts'))).toBe(true);
    // Node 25 and later: cpSync creates nested folders with the umask default.
    expect(modesOf('files-mfe')).toEqual(modesOf('_blank-mfe'));
    expect(scratchEntries()).toEqual([]);
  });

  it('refuses across volumes when its scratch folder already exists, and leaves that folder alone', async () => {
    writeSyntheticScaffold(workspace);
    putStagingOnAnotherVolume();
    faults.randomByte = 0xab;
    const foreign = `.files-mfe.${'ab'.repeat(8)}`;
    mkdirSync(mfePackages(foreign));
    writeFileSync(mfePackages(foreign, 'package.json'), 'not from this run\n', 'utf8');

    const error = await runRefused('files', 'Files');

    expect(error.kind).toBe('precondition');
    expect(scratchEntries()).toEqual([foreign]);
    expect(readFileSync(mfePackages(foreign, 'package.json'), 'utf8')).toBe('not from this run\n');
    expect(existsSync(mfePackages('files-mfe'))).toBe(false);
  });

  it('removes only its own scratch folder when the package appears while it copies across volumes', async () => {
    writeSyntheticScaffold(workspace);
    putStagingOnAnotherVolume();
    const crossVolume = faults.beforeRename;
    faults.beforeRename = (from, to) => {
      crossVolume?.(from, to);
      mkdirSync(to);
      writeFileSync(join(to, 'package.json'), 'not from this run\n', 'utf8');
    };

    const error = await runRefused('files', 'Files');

    expect(error.kind).toBe('precondition');
    expect(scratchEntries()).toEqual([]);
    expect(readFileSync(mfePackages('files-mfe/package.json'), 'utf8')).toBe('not from this run\n');
  });

  it('leaves a file that already exists at its temporary identity name alone', async () => {
    writeSyntheticScaffold(workspace);
    faults.randomByte = 0xab;
    const foreign = `.project.json.${'ab'.repeat(8)}`;
    writeFileSync(mfePackages(foreign), 'not from this run\n', 'utf8');
    const before = snapshotTree(workspace);

    const error = await runRefused('files', 'Files');

    expect(error.kind).toBe('precondition');
    expect(snapshotTree(workspace)).toEqual(before);
  });

  it('refuses where hard links are missing, printing the identity file to create, and works once it exists', async () => {
    writeSyntheticScaffold(workspace);
    const before = snapshotTree(workspace);
    faults.beforeLink = () => {
      throw systemError('ENOTSUP');
    };

    const error = await runRefused('files', 'Files');

    expect(error.kind).toBe('precondition');
    expect(error.message).toContain(`Create ${PROJECT_IDENTITY_RELATIVE} by hand`);
    expect(snapshotTree(workspace)).toEqual(before);

    const content = /\{.*\}/.exec(error.message)?.[0] ?? '';
    writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), content, 'utf8');
    expect((await run('files', 'Files')).identity).toEqual(JSON.parse(content));
  });

  describe('when the identity file appears while the run creates it', () => {
    beforeEach(() => {
      writeSyntheticScaffold(workspace);
      // The run builds on my_org.my_app, the pair of the project's own package.
      writeExistingPackage('billing', {
        mfeJson: {
          manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.billing_manifest.v1' },
        },
      });
    });

    /** Another process creates the file; this file system has no hard links either. */
    function identityAppears(content: string): void {
      faults.beforeLink = () => {
        writeFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), content, 'utf8');
        throw systemError('ENOTSUP');
      };
    }

    it('continues when it names the same pair', async () => {
      identityAppears('{ "vendor": "my_org", "package": "my_app" }\n');
      expect((await run('files', 'Files')).identity).toEqual({ vendor: 'my_org', package: 'my_app' });
    });

    const refused: Array<[string, string, string]> = [
      ['another pair', '{ "vendor": "other_org", "package": "my_app" }\n', 'a different vendor and package'],
      ['an invalid pair', '{ "vendor": "My Org", "package": "my_app" }\n', 'carries an invalid identity'],
      ['nothing yet', '', 'does not parse as JSON'],
    ];
    for (const [what, content, reason] of refused) {
      it(`refuses when it holds ${what}, and keeps it`, async () => {
        identityAppears(content);

        const error = await runRefused('files', 'Files');

        expect(error.message).toContain(reason);
        expect(readFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), 'utf8')).toBe(content);
        expect(existsSync(mfePackages('files-mfe'))).toBe(false);
      });
    }
  });
});

// ---------------------------------------------------------------------------
// The title lands trimmed
// ---------------------------------------------------------------------------

describe('the title lands trimmed', () => {
  it('stores the title without its surrounding spaces in the label, the locale file and the output line', async () => {
    writeSyntheticScaffold(workspace);
    const created = await run('files', '  Files  ');

    const packageDir = join(workspace, 'src-app/mfe_packages/files-mfe');
    const mfeJson = JSON.parse(readFileSync(join(packageDir, 'mfe.json'), 'utf8')) as {
      extensions: Array<{ presentation: { label: string } }>;
    };
    expect(mfeJson.extensions[0]?.presentation?.label).toBe('Files');

    const en = JSON.parse(
      readFileSync(join(packageDir, 'src/screens/home/i18n/en.json'), 'utf8')
    ) as { title: string };
    expect(en.title).toBe('Files');

    expect(created.menuLabel).toBe('Files');
    expect(created.lines).toContain('Menu: Files');
  });
});

// ---------------------------------------------------------------------------
// Success output
// ---------------------------------------------------------------------------

describe('success output', () => {
  it('prints exactly the documented lines', async () => {
    writeSyntheticScaffold(workspace);
    const created = await createScreen({
      projectRoot: workspace,
      slug: 'files',
      title: 'Files',
      install: true,
      runInstall: () => {},
    });
    const identity = JSON.parse(
      readFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), 'utf8')
    ) as { vendor: string; package: string };
    expect(isInPreviewPortSequence(created.port)).toBe(true);
    expect(created.lines).toEqual([
      'Created @gears-frontx/files-mfe',
      'Directory: src-app/mfe_packages/files-mfe',
      'Route: /files',
      'Address: /?screen=files',
      'Menu: Files',
      `Preview port: ${created.port}`,
      `GTS vendor and package: ${identity.vendor}.${identity.package} (${PROJECT_IDENTITY_RELATIVE})`,
      '',
      'Edit: src-app/mfe_packages/files-mfe/src/screens/home/HomeScreen.tsx',
      'Run: npm run dev:all (restart it if it is running)',
    ]);
  });

  it('adds the Next: npm install line with --no-install', async () => {
    writeSyntheticScaffold(workspace);
    const created = await run('files', 'Files');
    const withoutInstall = created.lines;
    expect(withoutInstall).toContain('Next: npm install');
    expect(withoutInstall.indexOf('Next: npm install')).toBe(
      withoutInstall.indexOf('Edit: src-app/mfe_packages/files-mfe/src/screens/home/HomeScreen.tsx') - 1
    );
  });

  it('runs the CLI end to end: exit code 0, the lines on stdout', () => {
    writeSyntheticScaffold(workspace);
    const require_ = createRequire(import.meta.url);
    const tsxCli = require_.resolve('tsx/cli');
    const scriptPath = join(SHELL_ROOT, 'scripts/new-screen.ts');

    const result = spawnSync(
      process.execPath,
      [tsxCli, scriptPath, 'files', 'Files', '--', '--no-install'],
      { cwd: workspace, encoding: 'utf8' }
    );
    expect(result.status).toBe(0);
    const identity = JSON.parse(
      readFileSync(join(workspace, PROJECT_IDENTITY_RELATIVE), 'utf8')
    ) as { vendor: string; package: string };
    const stdoutLines = result.stdout.split('\n');
    const portLine = stdoutLines.find((line) => line.startsWith('Preview port: '));
    if (portLine === undefined) throw new Error('the CLI printed no "Preview port:" line');
    const port = Number(portLine.slice('Preview port: '.length));
    expect(isInPreviewPortSequence(port)).toBe(true);
    expect(stdoutLines).toEqual([
      'Created @gears-frontx/files-mfe',
      'Directory: src-app/mfe_packages/files-mfe',
      'Route: /files',
      'Address: /?screen=files',
      'Menu: Files',
      `Preview port: ${port}`,
      `GTS vendor and package: ${identity.vendor}.${identity.package} (${PROJECT_IDENTITY_RELATIVE})`,
      '',
      'Next: npm install',
      'Edit: src-app/mfe_packages/files-mfe/src/screens/home/HomeScreen.tsx',
      'Run: npm run dev:all (restart it if it is running)',
      '',
    ]);
  });

  describe("when the project's Vite config cannot be loaded", () => {
    /** Runs the CLI in a child process and returns everything it wrote: esbuild writes to stderr by itself. */
    function runCliWithViteConfig(config: string): { status: number | null; stderr: string; firstLine: string; rest: string[] } {
      writeSyntheticScaffold(workspace);
      writeFileSync(join(workspace, 'vite.config.ts'), config, 'utf8');
      // Node reports an unreadable extra certificate file on stderr, which is not this command's output.
      const env: NodeJS.ProcessEnv = { ...process.env, NODE_EXTRA_CA_CERTS: '' };
      delete env.FRONTX_VERIFY_HOST_PORT;
      const result = spawnSync(
        process.execPath,
        [createRequire(import.meta.url).resolve('tsx/cli'), join(SHELL_ROOT, 'scripts/new-screen.ts'), 'files', 'Files', '--no-install'],
        { cwd: workspace, encoding: 'utf8', env }
      );
      const [firstLine = '', ...rest] = result.stdout.split('\n');
      return { status: result.status, stderr: result.stderr, firstLine, rest };
    }

    const assumed = `[new-screen] the project's Vite config could not be loaded, so port ${DEFAULT_HOST_PORT} was assumed for the host: `;
    const advice = " If the project's packages are not built yet, `npm run build:packages` fixes this.";

    it('creates the screen and says in one line that a package is not built, with nothing on stderr', () => {
      const plugin = join(workspace, 'node_modules/unbuilt-plugin');
      mkdirSync(plugin, { recursive: true });
      writeFileSync(join(plugin, 'package.json'), JSON.stringify({ name: 'unbuilt-plugin', type: 'module', main: './dist/index.js' }));

      const result = runCliWithViteConfig("import plugin from 'unbuilt-plugin';\nexport default { plugins: [plugin()] };\n");

      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      expect(result.firstLine.startsWith(`${assumed}Failed to resolve entry for package "unbuilt-plugin".`), result.firstLine).toBe(true);
      expect(result.firstLine.endsWith(advice), result.firstLine).toBe(true);
      // The cause ends with a full stop of its own, and the line adds one.
      expect(result.firstLine).not.toContain('..');
      expect(result.rest[0]).toBe('Created @gears-frontx/files-mfe');
    });

    for (const [what, config, cause] of [
      ['does not parse', 'export default {\n  server: { port: 5630 ];\n', 'vite.config.ts:2: Expected "}" but found "]".'],
      ['throws', "throw new Error('broken fixture config\\nsecond line');\n", 'broken fixture config.'],
    ] as const) {
      it(`names the cause in the line when the config ${what}`, () => {
        const result = runCliWithViteConfig(config);

        expect(result.stderr).toBe('');
        expect(result.status).toBe(0);
        expect(result.firstLine).toBe(`${assumed}${cause}${advice}`);
        expect(result.rest[0]).toBe('Created @gears-frontx/files-mfe');
      });
    }
  });

  it('keeps the port of the host for the host when the Vite config sends a message while it loads', async () => {
    writeSyntheticScaffold(workspace);
    writeFileSync(join(workspace, 'vite.config.ts'), "process.send?.('ready');\nexport default { server: { port: 3010 } };\n", 'utf8');
    vi.stubEnv('FRONTX_VERIFY_HOST_PORT', '');
    try {
      const created = await run('files', 'Files');
      const portLine = created.lines.find((line) => line.startsWith('Preview port: '));
      // 3020, or a later port of the sequence when a process of this machine holds that one.
      const port = Number(portLine?.slice('Preview port: '.length));
      expect(isInPreviewPortSequence(port)).toBe(true);
      expect(port).not.toBe(3010);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('runs the CLI end to end: exit code 2 with the reason and the usage line on stderr', () => {
    writeSyntheticScaffold(workspace);
    const require_ = createRequire(import.meta.url);
    const tsxCli = require_.resolve('tsx/cli');
    const scriptPath = join(SHELL_ROOT, 'scripts/new-screen.ts');

    const result = spawnSync(process.execPath, [tsxCli, scriptPath, 'Files', 'Files'], {
      cwd: workspace,
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('kebab');
    expect(result.stderr).toContain('Usage: npm run new:screen -- <slug> "<Title>" [--no-install]');
    expect(existsSync(join(workspace, 'src-app/mfe_packages/files-mfe'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The install failure
// ---------------------------------------------------------------------------

describe('the install failure', () => {
  it('keeps the package and the identity file, and reports the reason', async () => {
    writeSyntheticScaffold(workspace);
    let error: ScreenError | undefined;
    try {
      await createScreen({
        projectRoot: workspace,
        slug: 'files',
        title: 'Files',
        install: true,
        runInstall: () => {
          throw new Error('boom');
        },
      });
    } catch (thrown) {
      if (!(thrown instanceof ScreenError)) throw thrown;
      error = thrown;
    }
    if (error === undefined) throw new Error('Expected the failed install to throw a ScreenError.');
    expect(error.kind).toBe('install');
    expect(error.message).toContain(
      'Created the package, but npm install failed. Fix the cause and run npm install.'
    );
    expect(error.message).toContain('boom');
    expect(existsSync(join(workspace, 'src-app/mfe_packages/files-mfe/package.json'))).toBe(true);
    expect(existsSync(join(workspace, PROJECT_IDENTITY_RELATIVE))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Against the real scaffold
// ---------------------------------------------------------------------------

describe.skipIf(REAL_SCAFFOLD_DIR === undefined)('the real _blank-mfe scaffold', () => {
  const scaffoldDir = REAL_SCAFFOLD_DIR ?? '';

  it('leaves out of a copy exactly what the .gitignore of the scaffold ignores', () => {
    const ignored = readFileSync(join(scaffoldDir, '.gitignore'), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));
    expect([...NEVER_COPIED].sort()).toEqual(ignored.sort());
  });

  /** Copies the real scaffold into the fixture project (no node_modules, no dist). */
  function copyRealScaffold(projectRoot: string): void {
    const target = join(projectRoot, 'src-app/mfe_packages/_blank-mfe');
    mkdirSync(target, { recursive: true });
    const walk = (source: string, destination: string): void => {
      for (const entry of readdirSync(source, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist') continue;
        const from = join(source, entry.name);
        const to = join(destination, entry.name);
        if (entry.isDirectory()) {
          mkdirSync(to, { recursive: true });
          walk(from, to);
        } else {
          copyFileSync(from, to);
        }
      }
    };
    walk(scaffoldDir, target);
  }

  function listPackageFiles(packageDir: string): string[] {
    const walk = (directory: string): string[] => {
      const found: string[] = [];
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist') continue;
        const absolute = join(directory, entry.name);
        if (entry.isDirectory()) found.push(...walk(absolute));
        else found.push(absolute);
      }
      return found;
    };
    return walk(packageDir).sort();
  }

  function instanceSegmentOf(id: string): string {
    const segments = id.split('~').filter((segment) => segment !== '');
    return segments.at(-1) ?? '';
  }

  /** The extension of a file the import walk reads: TypeScript source only. */
  function isTypeScriptSource(file: string): boolean {
    return file.endsWith('.ts') || file.endsWith('.tsx');
  }

  /**
   * Every relative specifier the source imports or re-exports: a `from`
   * clause of an import or an export, a dynamic `import(...)`, and a
   * side-effect `import '...'`.
   */
  function relativeImportSpecifiers(text: string): string[] {
    const patterns = [
      /(?:^|\n)\s*(?:import|export)\s[^'";]*?from\s*['"]([^'"]+)['"]/g,
      /(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g,
      /import\(\s*['"]([^'"]+)['"]\s*\)/g,
    ];
    const specifiers = new Set<string>();
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        const specifier = match[1];
        if (specifier !== undefined && specifier.startsWith('.')) specifiers.add(specifier);
      }
    }
    return [...specifiers].sort();
  }

  /**
   * Whether the specifier resolves to a file that exists: tried as it is
   * written, then with `.ts`, `.tsx`, `/index.ts` and `/index.tsx` appended,
   * with a query such as `?inline` dropped first. Specifiers that leave the
   * package (the test files' `../../../__test-utils__/...`, which names the
   * project's own test utilities the command does not copy) are not the
   * package's to resolve and stay unasserted.
   */
  function relativeImportResolves(packageDir: string, file: string, rawSpecifier: string): boolean {
    const specifier = rawSpecifier.split('?')[0] ?? rawSpecifier;
    const base = resolve(dirname(file), specifier);
    if (relative(packageDir, base).startsWith('..')) return true;
    const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')];
    return candidates.some((candidate) => {
      if (!existsSync(candidate)) return false;
      try {
        return statSync(candidate).isFile();
      } catch {
        return false;
      }
    });
  }

  it('creates two screens that the scanners discover and that share one identity', async () => {
    // The case asserts exactly which packages discovery finds, so the shell
    // variable that puts the template's example packages back in must not
    // leak in from the environment this test runs in.
    const previousExamples = process.env.FRONTX_INCLUDE_TEMPLATE_EXAMPLES;
    delete process.env.FRONTX_INCLUDE_TEMPLATE_EXAMPLES;
    try {
      await runTwoScreensThatShareOneIdentity();
    } finally {
      if (previousExamples === undefined) delete process.env.FRONTX_INCLUDE_TEMPLATE_EXAMPLES;
      else process.env.FRONTX_INCLUDE_TEMPLATE_EXAMPLES = previousExamples;
    }
  });

  /** The body of the two-screen case, with the environment variable already deleted. */
  async function runTwoScreensThatShareOneIdentity(): Promise<void> {
    copyRealScaffold(workspace);
    const filesCreated = await run('files', 'Files');
    const filesSnapshot = listPackageFiles(join(workspace, 'src-app/mfe_packages/files-mfe')).map(
      (file) => [relative(join(workspace, 'src-app/mfe_packages/files-mfe'), file), readFileSync(file, 'utf8')]
    );

    const settingsCreated = await run('settings', 'Settings');

    const filesDir = join(workspace, 'src-app/mfe_packages/files-mfe');
    const settingsDir = join(workspace, 'src-app/mfe_packages/settings-mfe');

    for (const packageDir of [filesDir, settingsDir]) {
      for (const file of listPackageFiles(packageDir)) {
        const text = readFileSync(file, 'utf8');
        expect(text.toLowerCase(), `${file} carries a blank literal`).not.toContain('blank');
      }
    }

    const filesMfeJson = JSON.parse(readFileSync(join(filesDir, 'mfe.json'), 'utf8')) as Record<string, unknown>;
    const settingsMfeJson = JSON.parse(
      readFileSync(join(settingsDir, 'mfe.json'), 'utf8')
    ) as Record<string, unknown>;
    expect('templateExample' in filesMfeJson).toBe(false);
    expect('templateExample' in settingsMfeJson).toBe(false);

    const discovery = getMFEPackages(join(workspace, 'src-app/mfe_packages'));
    expect(discovery.packages.map((mfe) => mfe.name).sort()).toEqual(['files-mfe', 'settings-mfe']);

    // The two ports are whatever the machine let the runs take, as long as
    // both sit in the sequence, differ, and are the ports every reader sees.
    expect(filesCreated.port).not.toBe(settingsCreated.port);
    for (const port of [filesCreated.port, settingsCreated.port]) {
      expect(isInPreviewPortSequence(port)).toBe(true);
    }
    expect(discovery.packages.map((mfe) => mfe.port).sort((a, b) => a - b)).toEqual(
      [filesCreated.port, settingsCreated.port].sort((a, b) => a - b)
    );
    for (const [packageDir, created] of [
      [filesDir, filesCreated],
      [settingsDir, settingsCreated],
    ] as const) {
      const packageJson = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as {
        scripts: Record<string, string>;
      };
      expect(packageJson.scripts.dev).toContain(`--port ${created.port}`);
      expect(packageJson.scripts.preview).toContain(`--port ${created.port}`);
      expect(created.lines).toContain(`Preview port: ${created.port}`);
    }

    const idsOf = (mfeJson: Record<string, unknown>): string[] => {
      const manifestId = (mfeJson.manifest as { id: string }).id;
      const entries = (mfeJson.entries as Array<{ id: string }>).map((entry) => entry.id);
      const extensions = (mfeJson.extensions as Array<{ id: string }>).map((extension) => extension.id);
      return [manifestId, ...entries, ...extensions];
    };
    const filesIds = idsOf(filesMfeJson);
    const settingsIds = idsOf(settingsMfeJson);
    expect(new Set([...filesIds, ...settingsIds]).size).toBe(filesIds.length + settingsIds.length);

    const pairs = new Set(
      [...filesIds, ...settingsIds].map((id) => {
        const segment = instanceSegmentOf(id);
        const tokens = segment.split('.');
        return `${tokens[0]}.${tokens[1]}`;
      })
    );
    expect(pairs.size).toBe(1);

    // The first package is untouched by the second creation.
    const after = listPackageFiles(filesDir).map((file) => [
      relative(filesDir, file),
      readFileSync(file, 'utf8'),
    ]);
    expect(after).toEqual(filesSnapshot);

    // All 36 locale files of each package carry the title and share the key set.
    for (const [packageDir, title] of [
      [filesDir, 'Files'],
      [settingsDir, 'Settings'],
    ] as const) {
      const localeDir = join(packageDir, 'src/screens/home/i18n');
      const localeFiles = readdirSync(localeDir).sort();
      expect(localeFiles).toHaveLength(36);
      const keysOf = (name: string): string[] =>
        Object.keys(JSON.parse(readFileSync(join(localeDir, name), 'utf8')) as Record<string, unknown>);
      const referenceKeys = keysOf('en.json');
      for (const name of localeFiles) {
        const parsed = JSON.parse(readFileSync(join(localeDir, name), 'utf8')) as Record<string, unknown>;
        expect(parsed.title, `${packageDir}/${name} carries no title`).toBe(title);
        expect(keysOf(name)).toEqual(referenceKeys);
      }
    }
  }

  it('creates a package whose relative imports and exports resolve to files that exist', async () => {
    copyRealScaffold(workspace);
    await run('files', 'Files');

    const packageDir = join(workspace, 'src-app/mfe_packages/files-mfe');
    const checked: string[] = [];
    for (const file of listPackageFiles(packageDir)) {
      if (!isTypeScriptSource(file)) continue;
      for (const specifier of relativeImportSpecifiers(readFileSync(file, 'utf8'))) {
        checked.push(`${relative(packageDir, file)} -> ${specifier}`);
        expect(
          relativeImportResolves(packageDir, file, specifier),
          `${relative(packageDir, file)} imports "${specifier}", which resolves to no file in the created package`
        ).toBe(true);
      }
    }
    // The walk reaches the screen component's importer, so an omitted
    // HomeScreen.tsx cannot pass unnoticed (see the mutation note in the
    // report): at least one specifier names it.
    expect(
      checked.some((entry) => entry.includes('HomeScreen'))
    ).toBe(true);
  });

  it('creates target while another package lists "target" in an array that is no route', async () => {
    copyRealScaffold(workspace);
    // The shape demo-mfe ships: a JSON schema word inside a `required` list,
    // which no route ever uses, must not refuse the slug it spells.
    writeExistingPackage('other', {
      mfeJson: {
        manifest: { id: 'gts.frontx.mfes.mfe.mf_manifest.v1~my_org.my_app.mfe.other_manifest.v1' },
        entries: [],
        extensions: [],
        required: ['target'],
      },
    });

    const created = await run('target', 'Target');

    expect(created.directoryRelative).toBe('src-app/mfe_packages/target-mfe');
    expect(created.route).toBe('/target');
  });

  it('creates widgets and sign-in beside the shipped demo, whose area and popup carry those routes, and refuses its screen route', async (ctx) => {
    const demoSource = join(scaffoldDir, '../demo-mfe');
    if (!existsSync(join(demoSource, 'mfe.json'))) {
      ctx.skip('the project does not carry the shipped demo');
      return;
    }
    copyRealScaffold(workspace);
    const demo = join(workspace, 'src-app/mfe_packages/demo-mfe');
    mkdirSync(demo);
    for (const file of ['mfe.json', 'package.json']) copyFileSync(join(demoSource, file), join(demo, file));

    expect((await run('widgets', 'Widgets')).route).toBe('/widgets');
    expect((await run('sign-in', 'Sign in')).route).toBe('/sign-in');

    const error = await runRefused('widgets-host', 'Widgets host');
    expect(error.message).toContain('The route /widgets-host is already taken by src-app/mfe_packages/demo-mfe/mfe.json');
  });

  it('refuses a slug that produces a value the scaffold reserves, and writes nothing', async () => {
    copyRealScaffold(workspace);
    const before = snapshotTree(workspace);

    // `blank-homepage` produces values the find "/blank-home" is a leftover
    // of; the package name is the first value checked that carries it.
    const homepage = await runRefused('blank-homepage', 'Homepage');
    expect(homepage.kind).toBe('precondition');
    expect(homepage.message).toBe(
      'The slug "blank-homepage" produces "@gears-frontx/blank-homepage-mfe", ' +
        'which contains "/blank-home", a value the scaffold reserves. Choose another slug.'
    );

    // `blank-mfe-foo` turns the package-name find "@gears-frontx/blank-mfe"
    // into a leftover.
    const foo = await runRefused('blank-mfe-foo', 'Homepage');
    expect(foo.kind).toBe('precondition');
    expect(foo.message).toBe(
      'The slug "blank-mfe-foo" produces "@gears-frontx/blank-mfe-foo-mfe", ' +
        'which contains "@gears-frontx/blank-mfe", a value the scaffold reserves. Choose another slug.'
    );

    expect(snapshotTree(workspace)).toEqual(before);
  });
});
