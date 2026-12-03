/**
 * The fetch lists of the own-code pattern imports, derived from a
 * captured chunk graph and composed with the exposed modules' lists: one
 * list per matching own chunk file keyed by its location relative to
 * `publicPath`, named in the `patterns` of the list whose closure makes
 * the call, holding only the own chunks its parent chain has not
 * delivered.
 */

import { describe, expect, it } from 'vitest';

import { ExposeListComposer } from '../ExposeListComposer';
import { SpecifiersDeriver } from '../SpecifiersDeriver';
import type { CapturedChunk } from '../types';

const chunk = (fileName: string, rest: Partial<CapturedChunk> = {}): CapturedChunk => ({
  fileName,
  cssAssets: [],
  imports: [],
  dynamicImports: [],
  cssModules: [],
  ...rest,
});

const exposes = [{ path: './lifecycle', assets: { js: { sync: ['assets/lifecycle-1.js'] } } }];
const fail = (message: string): never => {
  throw new Error(message);
};

function graph(entries: CapturedChunk[]): Map<string, CapturedChunk> {
  return new Map(entries.map((c) => [c.fileName, c]));
}

function compose(chunks: Map<string, CapturedChunk>) {
  const sharedDepNames = new Set<string>();
  const patterns = SpecifiersDeriver.ownPatternLists({ exposes, chunks, sharedDepNames, onError: fail });
  const lazyChunkOwnChunks = SpecifiersDeriver.lazyChunkOwnChunks({ chunks, sharedDepNames });
  return {
    patterns,
    composed: ExposeListComposer.compose({
      produced: [],
      exposeSpecifiers: new Map([['./lifecycle', []]]),
      lazyChunkSpecifiers: new Map(
        Object.entries(SpecifiersDeriver.lazyChunkSpecifiers({ chunks, sharedDepNames }))
      ),
      exposeOwnChunks: new Map(Object.entries(SpecifiersDeriver.entryOwnChunks({ exposes, chunks, sharedDepNames }))),
      lazyChunkOwnChunks: new Map(Object.entries(lazyChunkOwnChunks)),
      patternTargets: new Map(Object.entries(patterns.targets)),
      patternCallers: new Map(Object.entries(patterns.callers)),
      onError: fail,
    }),
  };
}

const call = { prefix: './pages/', suffix: '.js' };

describe('own-code pattern import lists', () => {
  it('emits one list per page, each carrying the split-out helper', () => {
    const { composed } = compose(
      graph([
        chunk('assets/lifecycle-1.js', { patternCalls: [call] }),
        chunk('assets/pages/a-1.js', { imports: ['assets/helper-1.js'] }),
        chunk('assets/pages/b-1.js', { imports: ['assets/helper-1.js'] }),
        chunk('assets/helper-1.js'),
        chunk('assets/other-1.js'),
      ])
    );
    const keys = ['assets/pages/a-1.js', 'assets/pages/b-1.js'];
    expect(composed.lists['./lifecycle'].patterns).toEqual(keys);
    for (const key of keys) {
      expect(composed.lists[key]).toMatchObject({ units: [], ownChunks: ['assets/helper-1.js'] });
    }
    expect(composed.lists['assets/other-1.js']).toBeUndefined();
  });

  it('leaves out what the exposed module already delivers', () => {
    const { composed } = compose(
      graph([
        chunk('assets/lifecycle-1.js', { imports: ['assets/helper-1.js'], patternCalls: [call] }),
        chunk('assets/pages/a-1.js', { imports: ['assets/helper-1.js'] }),
        chunk('assets/helper-1.js'),
      ])
    );
    expect(composed.lists['./lifecycle'].ownChunks).toEqual(['assets/helper-1.js']);
    expect(composed.lists['assets/pages/a-1.js'].ownChunks).toEqual([]);
  });

  it('names a pattern list in the list of the lazy chunk that makes the call, holding only its own delta', () => {
    const { composed } = compose(
      graph([
        chunk('assets/lifecycle-1.js', { dynamicImports: ['assets/router-1.js'] }),
        chunk('assets/router-1.js', { imports: ['assets/shell-1.js'], patternCalls: [call] }),
        chunk('assets/shell-1.js'),
        chunk('assets/pages/a-1.js', { imports: ['assets/shell-1.js', 'assets/helper-1.js'] }),
        chunk('assets/helper-1.js'),
      ])
    );
    expect(composed.lists['assets/router-1.js'].patterns).toEqual(['assets/pages/a-1.js']);
    expect(composed.lists['./lifecycle'].patterns).toBeUndefined();
    expect(composed.lists['assets/pages/a-1.js'].ownChunks).toEqual(['assets/helper-1.js']);
  });

  it('chains a pattern file that makes a pattern call itself, cycles included', () => {
    const { composed } = compose(
      graph([
        chunk('assets/lifecycle-1.js', { patternCalls: [call] }),
        chunk('assets/pages/a-1.js', { patternCalls: [{ prefix: './', suffix: '.js' }] }),
        chunk('assets/pages/b-1.js'),
      ])
    );
    expect(composed.lists['assets/pages/a-1.js'].patterns).toEqual(['assets/pages/a-1.js', 'assets/pages/b-1.js']);
  });

  it('fails the build for a pattern that names no emitted file', () => {
    expect(() =>
      compose(graph([chunk('assets/lifecycle-1.js', { patternCalls: [call] }), chunk('assets/x-1.js')]))
    ).toThrow(/matches no emitted chunk file/);
  });

  it('matches by the last prefix segment and the suffix', () => {
    const chunks = graph([
      chunk('assets/lifecycle-1.js', { patternCalls: [{ prefix: './page-', suffix: '.js' }] }),
      chunk('assets/page-a-1.js'),
      chunk('assets/other-1.js'),
      chunk('assets/page-b-1.css'),
    ]);
    const { patterns } = compose(chunks);
    expect(Object.keys(patterns.targets)).toEqual(['assets/page-a-1.js']);
  });
});
