/**
 * Real build of a scratch MFE whose own code makes a statically bounded
 * pattern dynamic import (``import(`./pages/${name}.js`)``) over two page
 * files that both import a helper Rollup splits into a chunk of its own.
 */

import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';

import { put, readJson } from './helpers/files';
import { scratchMfe, type FixtureRun } from './helpers/fixtureRun';
import { outputOf, runViteBuild } from './helpers/vite';

interface Manifest {
  manifest: {
    lists?: Record<string, { units: string[]; ownChunks: string[]; lazy?: string[]; patterns?: string[] }>;
  };
}

let run: FixtureRun;
let outDir = '';
let lists: NonNullable<Manifest['manifest']['lists']> = {};

beforeAll(() => {
  run = scratchMfe({ name: 'own-pattern', exposes: { './lifecycle': './src/lifecycle.js' } });
  put(path.join(run.dir, 'package.json'), JSON.stringify({ name: 'mfe', version: '0.0.0' }));
  // The pages are emitted into `assets/pages/`, where the call's path
  // `./pages/${name}.js` resolves against the calling chunk.
  const config = fs
    .readFileSync(path.join(run.dir, 'vite.config.mjs'), 'utf-8')
    .replace(
      'build: { emptyOutDir: true },',
      `build: {
    emptyOutDir: true,
    rollupOptions: {
      output: {
        chunkFileNames: (info) =>
          info.name.startsWith('page-') ? 'assets/pages/[name]-[hash].js' : 'assets/[name]-[hash].js',
      },
    },
  },`
    );
  put(path.join(run.dir, 'vite.config.mjs'), config);
  put(
    path.join(run.dir, 'src', 'lifecycle.js'),
    // The pages are bundled through a literal registry; the pattern call
    // is left to the runtime by `@vite-ignore`.
    "export const known = { a: () => import('./pages/page-a.js'), b: () => import('./pages/page-b.js') };\n" +
      'export default { mount(name) { return import(/* @vite-ignore */ `./pages/${name}.js`); }, unmount() {} };\n'
  );
  put(path.join(run.dir, 'src', 'helper.js'), "export const help = () => 'helper'.repeat(3);\n");
  put(path.join(run.dir, 'src', 'pages', 'page-a.js'), "import { help } from '../helper.js';\nexport default () => 'a' + help();\n");
  put(path.join(run.dir, 'src', 'pages', 'page-b.js'), "import { help } from '../helper.js';\nexport default () => 'b' + help();\n");
  outDir = path.join(run.dir, 'out');
  const result = runViteBuild({ cwd: run.dir, args: ['--outDir', outDir, '--logLevel', 'info'], env: run.env });
  if (result.error || result.status !== 0) {
    throw new Error(`vite build exited with ${result.status ?? result.signal}\n${outputOf(result).slice(-3000)}`);
  }
  lists = readJson<Manifest>(path.join(outDir, 'mfe-manifest.json')).manifest.lists ?? {};
}, 150_000);

afterAll(() => {
  run?.remove();
});

describe('an own-code pattern dynamic import', () => {
  const pages = (): string[] => Object.keys(lists).filter((k) => k.startsWith('assets/pages/')).sort();

  it('keeps the lazy-import call with its runtime-computed path', () => {
    const lifecycle = Object.keys(lists).find((k) => k.startsWith('assets/lifecycle-'))!;
    const text = fs.readFileSync(path.join(outDir, lifecycle), 'utf-8');
    expect(text).toContain('__frontx_lazy(`./pages/${');
  });

  it('holds one list per matching file, keyed by its location relative to publicPath', () => {
    expect(pages()).toHaveLength(2);
    for (const key of pages()) {
      expect(fs.existsSync(path.join(outDir, key))).toBe(true);
      expect(lists[key].ownChunks.filter((c) => c.includes('/helper-'))).toHaveLength(1);
    }
  });

  it('names the pattern lists in the lists of the chunk and the exposed module that make the call', () => {
    const lifecycle = Object.keys(lists).find((k) => k.startsWith('assets/lifecycle-'))!;
    expect(lists[lifecycle].patterns).toEqual(pages());
    expect(lists['./lifecycle'].patterns).toEqual(pages());
  });
});
