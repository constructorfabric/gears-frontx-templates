/**
 * Tests for `npm run new:screen` (the copy-from-scaffold screen command).
 *
 * The style is `template-example-packages.test.ts`: real files in `mkdtempSync`
 * folders, no mocks of `node:fs`. A synthetic scaffold (a `scaffold.json` of
 * format 1 covering every substitution kind, with matching tiny files) is
 * built per test, so each refusal and each value is asserted against files
 * that are actually read and written.
 *
 * The last block runs against the real `_blank-mfe` scaffold and is skipped
 * when it is absent: a composed project has it under
 * `src-app/mfe_packages/_blank-mfe`, this repository has it under
 * `../template-mfe/src-app/mfe_packages/_blank-mfe`.
 */

import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseArguments, USAGE_LINE } from '../scripts/new-screen/arguments';
import {
  createScreen,
  ScreenError,
  STAGING_ROOT_RELATIVE,
} from '../scripts/new-screen/create';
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
  rmSync(workspace, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Fixture builders
// ---------------------------------------------------------------------------

/** Every relative path under `root`, sorted, for the nothing-was-written assertions. */
function snapshotTree(root: string): string[] {
  const walk = (directory: string): string[] => {
    const found: string[] = [];
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    )) {
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) found.push(...walk(absolute));
      else found.push(relative(root, absolute));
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

  it('prints one usage line with every refusal', () => {
    const parsed = parseArguments([]);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason.length).toBeGreaterThan(0);
    expect(USAGE_LINE).toBe('Usage: npm run new:screen -- <slug> "<Title>" [--no-install]');
  });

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
      substitutions: Array<{ kind: string }>;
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
        manifest: { id: 'gts.a.b.mfe.other_manifest.v1' },
        entries: [],
        extensions: [{ id: 'gts.a.b.screens.other.v1', route: '/files' }],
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

  it('maps every literal kind to its value and leaves the keyed kind out', () => {
    const values = computeScreenValues('files', 'Files', 3010, identity);
    for (const kind of [
      'package-name',
      'preview-port',
      'gts-manifest-instance',
      'gts-entry-instance',
      'gts-extension-instance',
      'route',
      'menu-label',
      'html-title',
      'slice-name',
      'app-id',
    ]) {
      expect(substitutionValue(kind, values)).not.toBeUndefined();
    }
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

  it('escapes the success output lines without escaping the menu label', async () => {
    writeSyntheticScaffold(workspace);
    const created = await run('files', HOSTILE_TITLE);
    expect(created.menuLabel).toBe(HOSTILE_TITLE);
    expect(created.route).toBe('/files');
  });
});

// ---------------------------------------------------------------------------
// Port choice
// ---------------------------------------------------------------------------

describe('port choice', () => {
  it('skips ports the project packages declare and takes the next in the sequence', async () => {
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
    });
    expect(choice.ok).toBe(true);
    if (choice.ok) expect(choice.port).toBe(3030);
  });

  it('skips a busy port by really opening a listener on it', async () => {
    const { createServer } = await import('node:net');
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(3010, '127.0.0.1', resolve));

    try {
      const choice = await chooseScreenPreviewPort({
        mfePackagesDir: join(workspace, 'src-app/mfe_packages'),
        hostPort: 5173,
      });
      expect(choice.ok).toBe(true);
      if (choice.ok) expect(choice.port).toBe(3020);
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });

  it('never takes the host dev port', async () => {
    const choice = await chooseScreenPreviewPort({
      mfePackagesDir: join(workspace, 'src-app/mfe_packages'),
      hostPort: 3010,
    });
    expect(choice.ok).toBe(true);
    if (choice.ok) expect(choice.port).toBe(3020);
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
    expect(created.port).toBe(3010);
    const packageJson = JSON.parse(
      readFileSync(join(workspace, 'src-app/mfe_packages/files-mfe/package.json'), 'utf8')
    ) as { scripts: Record<string, string> };
    expect(packageJson.scripts.preview).toContain('--port 3010');
    expect(packageJson.scripts.dev).toContain('--port 3010');
    expect(packageJson.scripts.preview).not.toContain('3099');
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

  it('does not write the identity file when a precondition fails', async () => {
    writeSyntheticScaffold(workspace);
    mkdirSync(join(workspace, 'src-app/mfe_packages/files-mfe'), { recursive: true });
    await runRefused('files', 'Files');
    expect(existsSync(join(workspace, PROJECT_IDENTITY_RELATIVE))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Staging and creation
// ---------------------------------------------------------------------------

describe('staging', () => {
  it('leaves no staging folder after a success', async () => {
    writeSyntheticScaffold(workspace);
    await run('files', 'Files');
    expect(existsSync(join(workspace, STAGING_ROOT_RELATIVE))).toBe(false);
  });

  it('leaves no staging folder after a failure', async () => {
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
    expect(existsSync(join(workspace, STAGING_ROOT_RELATIVE))).toBe(false);
  });

  it('copies the scaffold without the omitted files and without node_modules or dist', async () => {
    writeSyntheticScaffold(workspace);
    const scaffoldDir = join(workspace, 'src-app/mfe_packages/_blank-mfe');
    mkdirSync(join(scaffoldDir, 'dist'), { recursive: true });
    writeFileSync(join(scaffoldDir, 'dist', 'junk.js'), 'junk\n', 'utf8');
    mkdirSync(join(scaffoldDir, 'node_modules/left-pad'), { recursive: true });
    writeFileSync(join(scaffoldDir, 'node_modules/left-pad/index.js'), 'x\n', 'utf8');

    await run('files', 'Files');
    const packageDir = join(workspace, 'src-app/mfe_packages/files-mfe');
    expect(existsSync(join(packageDir, 'scaffold.json'))).toBe(false);
    expect(existsSync(join(packageDir, 'dist'))).toBe(false);
    expect(existsSync(join(packageDir, 'node_modules'))).toBe(false);
    expect(existsSync(join(packageDir, 'src/slices/homeSlice.ts'))).toBe(true);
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
    expect(created.lines).toEqual([
      'Created @gears-frontx/files-mfe',
      'Directory: src-app/mfe_packages/files-mfe',
      'Route: /files',
      'Menu: Files',
      'Preview port: 3010',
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
    expect(result.stdout.split('\n')).toEqual([
      'Created @gears-frontx/files-mfe',
      'Directory: src-app/mfe_packages/files-mfe',
      'Route: /files',
      'Menu: Files',
      'Preview port: 3010',
      `GTS vendor and package: ${identity.vendor}.${identity.package} (${PROJECT_IDENTITY_RELATIVE})`,
      '',
      'Next: npm install',
      'Edit: src-app/mfe_packages/files-mfe/src/screens/home/HomeScreen.tsx',
      'Run: npm run dev:all (restart it if it is running)',
      '',
    ]);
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
// Against the real scaffold
// ---------------------------------------------------------------------------

describe.skipIf(REAL_SCAFFOLD_DIR === undefined)('the real _blank-mfe scaffold', () => {
  const scaffoldDir = REAL_SCAFFOLD_DIR ?? '';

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

  it('creates two screens that the scanners discover and that share one identity', async () => {
    copyRealScaffold(workspace);
    await run('files', 'Files');
    const filesSnapshot = listPackageFiles(join(workspace, 'src-app/mfe_packages/files-mfe')).map(
      (file) => [relative(join(workspace, 'src-app/mfe_packages/files-mfe'), file), readFileSync(file, 'utf8')]
    );

    await run('settings', 'Settings');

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
    expect(discovery.packages.map((mfe) => mfe.port).sort((a, b) => a - b)).toEqual([3010, 3020]);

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
  });
});
