import path from 'node:path';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ROOT_RULES_FILE_NAMES,
  findDeclaredRootRulesFiles,
  findRootRulesFilesOnDisk,
  isRootRulesFilePath,
  runCli,
} from './root-rules-file-check.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @type {string | undefined} */
let rootDir;

afterEach(async () => {
  if (rootDir) await rm(rootDir, { recursive: true, force: true });
  rootDir = undefined;
});

async function makeRoot() {
  rootDir = await mkdtemp(path.join(tmpdir(), 'frontx-root-rules-'));
  return rootDir;
}

/**
 * @param {string} filePath
 * @param {string} content
 */
async function write(filePath, content) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content);
}

/**
 * @param {string} templateDir
 * @param {{ exclusiveSubtrees?: unknown; sharedFiles?: unknown }} boundaries
 */
async function writeManifest(templateDir, boundaries) {
  await write(
    path.join(templateDir, 'frontx-template.json'),
    JSON.stringify({ schemaVersion: '1.0', name: '@acme/t', version: '0.1.0', ownershipBoundaries: boundaries }),
  );
}

/** Runs the guard with its output captured, so a case can assert what it named. */
/** @param {string} root */
function run(root) {
  /** @type {string[]} */
  const lines = [];
  const capture = (/** @type {string} */ line) => {
    lines.push(line);
  };
  const exitCode = runCli({ rootDir: root, log: capture, logError: capture });
  return { exitCode, output: lines.join('\n') };
}

describe('isRootRulesFilePath', () => {
  it('names AGENTS.md and CLAUDE.md in any letter case, with or without a trailing slash', () => {
    for (const value of ['AGENTS.md', 'agents.md', 'Agents.MD', 'AGENTS.md/', 'CLAUDE.md', 'claude.md', 'Claude.md/']) {
      expect(isRootRulesFilePath(value)).toBe(true);
    }
  });

  it('reads a leading ./ and a backslash as the same root-level path', () => {
    expect(isRootRulesFilePath('./AGENTS.md')).toBe(true);
    expect(isRootRulesFilePath('.\\CLAUDE.md')).toBe(true);
  });

  it('leaves a file of that name below the root and a longer name alone', () => {
    for (const value of ['docs/AGENTS.md', 'packages/react/CLAUDE.md', 'AGENTS.md.bak', 'MY-AGENTS.md', 'AGENTS', '']) {
      expect(isRootRulesFilePath(value)).toBe(false);
    }
  });
});

describe('findDeclaredRootRulesFiles', () => {
  it('names an exclusive subtree entry and a shared file entry, string or { path }', () => {
    const hits = findDeclaredRootRulesFiles({
      ownershipBoundaries: {
        exclusiveSubtrees: ['src/', 'agents.md'],
        sharedFiles: [{ path: 'CLAUDE.md', mergeStrategy: 'region-union', ownedRegions: [] }, 'Agents.md'],
      },
    });
    expect(hits).toEqual([
      { field: 'ownershipBoundaries.exclusiveSubtrees[1]', value: 'agents.md' },
      { field: 'ownershipBoundaries.sharedFiles[0]', value: 'CLAUDE.md' },
      { field: 'ownershipBoundaries.sharedFiles[1]', value: 'Agents.md' },
    ]);
  });

  it('finds nothing in a manifest without boundaries or with malformed lists', () => {
    expect(findDeclaredRootRulesFiles({})).toEqual([]);
    expect(findDeclaredRootRulesFiles(null)).toEqual([]);
    expect(findDeclaredRootRulesFiles({ ownershipBoundaries: { exclusiveSubtrees: 'AGENTS.md', sharedFiles: [42, null] } })).toEqual(
      [],
    );
  });
});

describe('findRootRulesFilesOnDisk', () => {
  it('lists either file at the top level in any letter case, and nothing deeper', async () => {
    const root = await makeRoot();
    const template = path.join(root, 'template-x');
    await write(path.join(template, 'agents.md'), '# x\n');
    await write(path.join(template, 'Claude.md'), '@agents.md\n');
    await write(path.join(template, 'packages/lib/CLAUDE.md'), '# lib\n');
    await write(path.join(template, 'README.md'), '# x\n');
    expect(findRootRulesFilesOnDisk(template)).toEqual(['Claude.md', 'agents.md'].sort());
  });
});

describe('runCli', () => {
  it('passes for templates that neither declare nor ship a root rules file', async () => {
    const root = await makeRoot();
    await writeManifest(path.join(root, 'template-a'), {
      exclusiveSubtrees: ['src/', 'README.md', '.frontx/ai/@acme/t/'],
      sharedFiles: [],
    });
    await write(path.join(root, 'template-a/packages/lib/CLAUDE.md'), '# lib\n');
    // The repository's own rules files are not template ground.
    await write(path.join(root, 'AGENTS.md'), '# repo\n');
    await write(path.join(root, 'CLAUDE.md'), '# repo\n');

    const { exitCode, output } = run(root);
    expect(exitCode).toBe(0);
    expect(output).toContain('Root rules file check passed');
  });

  it('fails on a manifest that declares AGENTS.md, naming the template and the field', async () => {
    const root = await makeRoot();
    await writeManifest(path.join(root, 'template-a'), { exclusiveSubtrees: ['src/', 'AGENTS.md'], sharedFiles: [] });

    const { exitCode, output } = run(root);
    expect(exitCode).toBe(1);
    expect(output).toContain('template-a/frontx-template.json: ownershipBoundaries.exclusiveSubtrees[1] "AGENTS.md"');
  });

  it('fails on a lowercase claude.md declared as a shared file', async () => {
    const root = await makeRoot();
    await writeManifest(path.join(root, 'template-a'), {
      exclusiveSubtrees: ['src/'],
      sharedFiles: [{ path: 'claude.md', mergeStrategy: 'region-union', ownedRegions: ['x'] }],
    });

    const { exitCode, output } = run(root);
    expect(exitCode).toBe(1);
    expect(output).toContain('ownershipBoundaries.sharedFiles[0] "claude.md"');
  });

  it('fails on an undeclared AGENTS.md at a template top level', async () => {
    const root = await makeRoot();
    await writeManifest(path.join(root, 'template-a'), { exclusiveSubtrees: ['src/'], sharedFiles: [] });
    await write(path.join(root, 'template-a/AGENTS.md'), '# agents\n');

    const { exitCode, output } = run(root);
    expect(exitCode).toBe(1);
    expect(output).toContain("template-a/AGENTS.md: a root rules file at the template's top level");
  });

  it('checks the top level of a listed pre-manifest template too', async () => {
    const root = await makeRoot();
    await writeManifest(path.join(root, 'template-a'), { exclusiveSubtrees: ['src/'], sharedFiles: [] });
    await write(path.join(root, 'template-dashboard/CLAUDE.md'), '# dashboard\n');

    const { exitCode, output } = run(root);
    expect(exitCode).toBe(1);
    expect(output).toContain('template-dashboard/CLAUDE.md');
  });

  it('fails when no template is found, never a vacuous pass', async () => {
    const root = await makeRoot();
    await mkdir(path.join(root, 'not-a-template'));

    const { exitCode, output } = run(root);
    expect(exitCode).toBe(1);
    expect(output).toContain('Zero templates is a discovery bug');
  });

  it('fails with the cause on a manifest that is not JSON', async () => {
    const root = await makeRoot();
    await write(path.join(root, 'template-a/frontx-template.json'), '{ not json');

    const { exitCode, output } = run(root);
    expect(exitCode).toBe(1);
    expect(output).toContain('template-a/frontx-template.json cannot be read as JSON');
  });

  it('passes on this repository', () => {
    const { exitCode, output } = run(REPO_ROOT);
    expect(output).toContain('Root rules file check passed');
    expect(exitCode).toBe(0);
  });
});

describe('ROOT_RULES_FILE_NAMES', () => {
  it('are the two root rules files that belong to the project', () => {
    expect(ROOT_RULES_FILE_NAMES).toEqual(['AGENTS.md', 'CLAUDE.md']);
  });
});
