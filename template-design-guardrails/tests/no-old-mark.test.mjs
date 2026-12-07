/**
 * The repository holds the new FrontX mark only: no file carries the old grid-of-dots mark any more.
 * The guard walks the repository's tracked text files (git ls-files; a folder walk skipping
 * node_modules, .git and dist when git is not available to the test) and fails on the old mark's
 * first path, which no other drawing shares.
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '../..');
const OLD_MARK = 'M42.817,43.713';
// This test names the old mark to search for it, so it never scans itself. Forward slashes, as git
// ls-files lists paths, so the self-exclusion matches on Windows too.
const SELF = path.relative(repo, fileURLToPath(import.meta.url)).split(path.sep).join('/');
// Text extensions git ls-files lists in this repository: html, css, pcss, mjs, js, cjs, jsx, ts,
// tsx, json, md, txt, svg, yml, xml, mfe, toml, gitignore, npmrc, lock. Three tracked text files
// carry no extension (CODEOWNERS, LICENSE, NOTICE); the bare names below bring them into the scan.
const TEXT_EXT = /\.(?:html?|css|pcss|mjs|js|cjs|jsx|ts|tsx|json|md|txt|svg|ya?ml|xml|mfe|toml|gitignore|npmrc|lock)$/i;
const TEXT_NAMES = new Set(['CODEOWNERS', 'LICENSE', 'NOTICE']);
const SKIP = new Set(['node_modules', '.git', 'dist', '.apb']);

/** The repository's tracked text files: git's list, or a walk of the folders when git is not available. */
const trackedTextFiles = () => {
  const isText = (name) => TEXT_EXT.test(name) || TEXT_NAMES.has(name);
  try {
    const out = execFileSync('git', ['ls-files', '-z'], { cwd: repo, maxBuffer: 64 * 1024 * 1024 }).toString();
    return out.split('\0').filter(Boolean).filter((f) => isText(f.split('/').pop()));
  } catch {
    const files = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        if (SKIP.has(name)) continue;
        const full = path.join(dir, name);
        // lstat without throwing: a dangling symlink or a link cycle is skipped, not a crash or an endless walk.
        const stat = lstatSync(full, { throwIfNoEntry: false });
        if (!stat || stat.isSymbolicLink()) continue;
        if (stat.isDirectory()) walk(full);
        // Forward slashes, as git ls-files lists paths and as SELF is built, so the
        // self-exclusion below matches the walked list on Windows too.
        else if (isText(name)) files.push(path.relative(repo, full).split(path.sep).join('/'));
      }
    };
    walk(repo);
    return files;
  }
};

describe('no file of the repository carries the old FrontX mark', () => {
  // Reading the whole repository takes longer than the default 5 s under load.
  it('the tracked text files hold no M42.817,43.713 path', { timeout: 120_000 }, () => {
    const files = trackedTextFiles().filter((f) => f !== SELF);
    // A list this small means the extension filter or git ls-files broke: the scan would pass
    // without reading the repository. The repository tracks 1679 text files.
    expect(files.length, `${files.length} tracked text files scanned, expected at least 1000`).toBeGreaterThanOrEqual(1000);
    const hits = files.filter((f) => readFileSync(path.join(repo, f), 'utf8').includes(OLD_MARK));
    expect(hits, hits.map((f) => `${f} carries the old FrontX mark`)).toEqual([]);
  });
});
