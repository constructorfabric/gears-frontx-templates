/**
 * `SpecifiersDeriver` — derives the shared specifiers each exposed
 * entry and each lazily loaded chunk reaches directly through its
 * static import chain, from Rollup's captured output graph. The
 * specifiers select which producer fetch lists merge into the entry's
 * manifest list (exposes) or its lazy chunk's nested list (lazy
 * chunks).
 */

import * as path from 'node:path';

import { SharedSpecifierMatcher } from '@gears-frontx/unit-producer';
import type { CapturedChunk } from './types';

export class SpecifiersDeriver {
  /**
   * Whether a chunk import is a shared specifier — root or subpath
   * (`react/jsx-runtime`) of a shared package — rather than another
   * chunk of the MFE.
   */
  private static isShared(
    specifier: string,
    chunks: ReadonlyMap<string, CapturedChunk>,
    sharedDepNames: ReadonlySet<string>
  ): boolean {
    return (
      !chunks.has(specifier) &&
      new SharedSpecifierMatcher(sharedDepNames).matches(specifier)
    );
  }

  /**
   * Reached specifiers per exposed entry, keyed by the expose path
   * (e.g. `'./lifecycle'`), the key of `exposes` and of `lists` in the
   * manifest.
   */
  static entrySpecifiers(params: {
    exposes: ReadonlyArray<{
      path: string;
      assets: { js: { sync: string[] } };
    }>;
    chunks: ReadonlyMap<string, CapturedChunk>;
    sharedDepNames: ReadonlySet<string>;
  }): Record<string, string[]> {
    const { exposes, chunks, sharedDepNames } = params;
    const specifiers: Record<string, string[]> = {};
    for (const expose of exposes) {
      const visited = new Set<string>();
      const reached = new Set<string>();
      const queue = [...expose.assets.js.sync];
      while (queue.length > 0) {
        const fileName = queue.pop() as string;
        if (visited.has(fileName)) continue;
        visited.add(fileName);
        const chunk = chunks.get(fileName);
        if (!chunk) continue;
        for (const imp of chunk.imports) {
          if (SpecifiersDeriver.isShared(imp, chunks, sharedDepNames)) {
            reached.add(imp);
          } else {
            queue.push(imp);
          }
        }
      }
      specifiers[expose.path] = [...reached].sort();
    }
    return specifiers;
  }

  /**
   * Reached specifiers per lazy target: a lazily loaded own chunk, keyed
   * by its file name (path relative to the asset base), and a shared
   * package the MFE's own code imports dynamically by bare specifier,
   * keyed by that specifier — the key the runtime looks its list up
   * under — reaching that specifier itself.
   */
  static lazyChunkSpecifiers(params: {
    chunks: ReadonlyMap<string, CapturedChunk>;
    sharedDepNames: ReadonlySet<string>;
  }): Record<string, string[]> {
    const { chunks, sharedDepNames } = params;
    const specifiers: Record<string, string[]> = {};
    const lazyChunks = new Set<string>();
    for (const chunk of chunks.values()) {
      for (const dyn of chunk.dynamicImports) lazyChunks.add(dyn);
    }
    for (const lazyChunkName of lazyChunks) {
      const chunk = chunks.get(lazyChunkName);
      if (!chunk) {
        if (SpecifiersDeriver.isShared(lazyChunkName, chunks, sharedDepNames)) {
          specifiers[lazyChunkName] = [lazyChunkName];
        }
        continue;
      }
      const reached = SpecifiersDeriver.reachedSpecifiers(
        lazyChunkName,
        chunk,
        chunks,
        sharedDepNames
      );
      specifiers[lazyChunkName] = reached;
    }
    return specifiers;
  }

  /**
   * The shared specifiers the static import chain of one own chunk
   * reaches, sorted.
   */
  private static reachedSpecifiers(
    fileName: string,
    chunk: CapturedChunk,
    chunks: ReadonlyMap<string, CapturedChunk>,
    sharedDepNames: ReadonlySet<string>
  ): string[] {
    const visited = new Set<string>([fileName]);
    const reached = new Set<string>();
    const queue = [...chunk.imports];
    while (queue.length > 0) {
      const name = queue.pop() as string;
      if (visited.has(name)) continue;
      visited.add(name);
      if (SpecifiersDeriver.isShared(name, chunks, sharedDepNames)) {
        reached.add(name);
        continue;
      }
      const inner = chunks.get(name);
      if (!inner) continue;
      for (const imp of inner.imports) {
        if (!visited.has(imp)) queue.push(imp);
      }
    }
    return [...reached].sort();
  }

  /**
   * The MFE's own chunks the static import chains of `roots` reach,
   * excluding the `excluded` entry chunk (requested in the first round)
   * and every shared specifier — the
   * `ownChunks` of a fetch list: file names relative to the asset base
   * (`metaData.publicPath`), sorted, no content identity.
   */
  private static reachedOwnChunks(
    roots: readonly string[],
    excluded: string,
    chunks: ReadonlyMap<string, CapturedChunk>,
    sharedDepNames: ReadonlySet<string>
  ): string[] {
    const visited = new Set<string>();
    const reached = new Set<string>();
    const queue = [...roots];
    while (queue.length > 0) {
      const fileName = queue.pop() as string;
      if (visited.has(fileName)) continue;
      visited.add(fileName);
      const chunk = chunks.get(fileName);
      if (!chunk) continue;
      // A removed CSS-only chunk has no emitted file: traverse through it,
      // never list it.
      if (fileName !== excluded && chunk.noEmittedFile !== true) {
        reached.add(fileName);
      }
      for (const imp of chunk.imports) {
        if (!SpecifiersDeriver.isShared(imp, chunks, sharedDepNames)) {
          queue.push(imp);
        }
      }
    }
    return [...reached].sort();
  }

  /**
   * Own chunks each exposed entry reaches statically beyond its own
   * entry chunk (requested in the first round), keyed by the expose
   * path.
   */
  static entryOwnChunks(params: {
    exposes: ReadonlyArray<{
      path: string;
      assets: { js: { sync: string[] } };
    }>;
    chunks: ReadonlyMap<string, CapturedChunk>;
    sharedDepNames: ReadonlySet<string>;
  }): Record<string, string[]> {
    const own: Record<string, string[]> = {};
    for (const expose of params.exposes) {
      // Only the entry chunk (the first sync asset) is requested in the
      // first round; any further sync asset is an own chunk to list.
      own[expose.path] = SpecifiersDeriver.reachedOwnChunks(
        expose.assets.js.sync,
        expose.assets.js.sync[0] ?? '',
        params.chunks,
        params.sharedDepNames
      );
    }
    return own;
  }

  /**
   * Own chunks each lazily loaded chunk reaches statically beyond the
   * chunk itself, keyed by the chunk's file name.
   */
  static lazyChunkOwnChunks(params: {
    chunks: ReadonlyMap<string, CapturedChunk>;
    sharedDepNames: ReadonlySet<string>;
  }): Record<string, string[]> {
    const { chunks, sharedDepNames } = params;
    const lazyChunks = new Set<string>();
    for (const chunk of chunks.values()) {
      for (const dyn of chunk.dynamicImports) lazyChunks.add(dyn);
    }
    const own: Record<string, string[]> = {};
    for (const lazyChunkName of lazyChunks) {
      if (!chunks.has(lazyChunkName)) continue;
      own[lazyChunkName] = SpecifiersDeriver.reachedOwnChunks(
        [lazyChunkName],
        lazyChunkName,
        chunks,
        sharedDepNames
      );
    }
    return own;
  }

  /**
   * The own chunk files a statically bounded pattern import can name:
   * the call's computed path resolves against the calling chunk's
   * location, so a file matches when it sits in the directory the
   * prefix names (relative to the calling chunk), its name starts with
   * the prefix's last segment and ends with the suffix. A file with no
   * emitted JavaScript is never a match.
   */
  private static patternMatches(
    caller: string,
    prefix: string,
    suffix: string,
    chunks: ReadonlyMap<string, CapturedChunk>
  ): string[] {
    const isDirPrefix = prefix === '' || prefix.endsWith('/');
    const base = path.posix.normalize(
      path.posix.join(path.posix.dirname(caller), prefix === '' ? './' : prefix)
    );
    const dir = isDirPrefix ? base.replace(/\/$/, '') : path.posix.dirname(base);
    const namePrefix = isDirPrefix ? '' : path.posix.basename(base);
    return [...chunks.values()]
      .filter((chunk) => chunk.noEmittedFile !== true)
      .map((chunk) => chunk.fileName)
      .filter((fileName) => {
        if (path.posix.dirname(fileName) !== (dir === '' ? '.' : dir)) return false;
        const name = path.posix.basename(fileName);
        return name.startsWith(namePrefix) && (suffix === '' || name.endsWith(suffix));
      })
      .sort();
  }

  /**
   * The fetch lists the pattern dynamic imports of the MFE's own code
   * need: one per own chunk file a pattern can name, keyed by the
   * file's location relative to the asset base (the form a literal lazy
   * target's key takes, and the key the runtime computes from the
   * call's path). Each list names the shared specifiers its file's
   * static closure reaches and, beyond the lists of its parent chain,
   * the own chunks of that closure. A parent is every list whose static
   * closure holds the chunk making the call: an exposed module, a lazy
   * chunk or another pattern file. `callers` names, per exposed module
   * or lazy chunk, the pattern lists its closure's calls reach; each
   * target's `patterns` names the ones its own closure's calls reach.
   * A pattern naming no file fails the build.
   */
  static ownPatternLists(params: {
    exposes: ReadonlyArray<{
      path: string;
      assets: { js: { sync: string[] } };
    }>;
    chunks: ReadonlyMap<string, CapturedChunk>;
    sharedDepNames: ReadonlySet<string>;
    onError: (message: string) => never;
  }): OwnPatternLists {
    const { exposes, chunks, sharedDepNames, onError } = params;
    const closure = (roots: readonly string[]): Set<string> => {
      const seen = new Set<string>();
      const queue = [...roots];
      while (queue.length > 0) {
        const fileName = queue.pop() as string;
        if (seen.has(fileName)) continue;
        seen.add(fileName);
        const chunk = chunks.get(fileName);
        if (!chunk) continue;
        for (const imp of chunk.imports) {
          if (!SpecifiersDeriver.isShared(imp, chunks, sharedDepNames)) queue.push(imp);
        }
      }
      return seen;
    };
    // The files each calling chunk's patterns can name.
    const targetsOf = new Map<string, Set<string>>();
    for (const chunk of chunks.values()) {
      for (const call of chunk.patternCalls ?? []) {
        const matched = SpecifiersDeriver.patternMatches(
          chunk.fileName,
          call.prefix,
          call.suffix,
          chunks
        );
        if (matched.length === 0) {
          onError(
            `[vite-plugin-mfe-gts] the pattern import with prefix ` +
              `"${call.prefix}" and suffix "${call.suffix}" in ` +
              `"${chunk.fileName}" matches no emitted chunk file`
          );
        }
        const held = targetsOf.get(chunk.fileName) ?? new Set<string>();
        for (const file of matched) held.add(file);
        targetsOf.set(chunk.fileName, held);
      }
    }
    const callers: Record<string, string[]> = {};
    const targets: Record<string, OwnPatternList> = {};
    if (targetsOf.size === 0) return { targets, callers };

    // Every list a pattern call can sit under, with the closure it delivers.
    const lazyChunks = new Set<string>();
    for (const chunk of chunks.values()) {
      for (const dyn of chunk.dynamicImports) {
        if (chunks.has(dyn)) lazyChunks.add(dyn);
      }
    }
    const patternFiles = new Set<string>();
    for (const files of targetsOf.values()) for (const file of files) patternFiles.add(file);
    const exposeClosures = new Map(
      exposes.map((e) => [e.path, closure(e.assets.js.sync)] as const)
    );
    let everyExpose: Set<string> | undefined;
    for (const reached of exposeClosures.values()) {
      if (everyExpose === undefined) everyExpose = new Set(reached);
      else for (const f of [...everyExpose]) if (!reached.has(f)) everyExpose.delete(f);
    }
    const lazyClosures = new Map([...lazyChunks].map((f) => [f, closure([f])] as const));
    const patternClosures = new Map([...patternFiles].map((f) => [f, closure([f])] as const));

    // The parents of each pattern file: lists whose closure holds a caller.
    const parentsOf = new Map<string, string[]>();
    const nameTargets = (parent: string, reached: ReadonlySet<string>, isPattern: boolean): void => {
      const named = new Set<string>();
      for (const [caller, files] of targetsOf) {
        if (!reached.has(caller)) continue;
        for (const file of files) named.add(file);
      }
      if (named.size === 0) return;
      for (const file of named) {
        parentsOf.set(file, [...(parentsOf.get(file) ?? []), parent]);
      }
      const keys = [...named].sort();
      if (isPattern) targets[parent].patterns = keys;
      else callers[parent] = keys;
    };
    for (const file of [...patternFiles].sort()) {
      targets[file] = {
        specifiers: SpecifiersDeriver.reachedSpecifiers(
          file,
          chunks.get(file) as CapturedChunk,
          chunks,
          sharedDepNames
        ),
        ownChunks: [],
        patterns: [],
      };
    }
    for (const [expose, reached] of exposeClosures) nameTargets(expose, reached, false);
    for (const [file, reached] of lazyClosures) nameTargets(file, reached, false);
    for (const [file, reached] of patternClosures) nameTargets(file, reached, true);

    // What a list's parent chain has delivered by the time it loads.
    const delivered = new Map<string, Set<string>>();
    const deliveredBy = (key: string, visiting: Set<string>): Set<string> => {
      const held = delivered.get(key);
      if (held !== undefined) return held;
      if (exposeClosures.has(key)) return exposeClosures.get(key) as Set<string>;
      visiting.add(key);
      let chain: Set<string> | undefined;
      const parents = parentsOf.get(key);
      const inherit = (from: ReadonlySet<string>): void => {
        if (chain === undefined) chain = new Set(from);
        else for (const f of [...chain]) if (!from.has(f)) chain.delete(f);
      };
      if (lazyClosures.has(key)) {
        inherit(everyExpose ?? new Set());
      }
      for (const parent of parents ?? []) {
        if (!visiting.has(parent)) inherit(deliveredBy(parent, visiting));
      }
      visiting.delete(key);
      const own = lazyClosures.get(key) ?? patternClosures.get(key) ?? new Set<string>();
      const all = new Set([...(chain ?? []), ...own]);
      delivered.set(key, all);
      return all;
    };
    for (const file of Object.keys(targets)) {
      let chain: Set<string> | undefined;
      for (const parent of parentsOf.get(file) ?? []) {
        const from = deliveredBy(parent, new Set([file]));
        if (chain === undefined) chain = new Set(from);
        else for (const f of [...chain]) if (!from.has(f)) chain.delete(f);
      }
      const skip = chain ?? new Set<string>();
      targets[file].ownChunks = SpecifiersDeriver.reachedOwnChunks(
        [file],
        file,
        chunks,
        sharedDepNames
      ).filter((chunk) => !skip.has(chunk));
    }
    return { targets, callers };
  }
}

/** One own chunk file a pattern import can name, as a fetch list's make-up. */
export interface OwnPatternList {
  /** Shared specifiers the file's static closure reaches. */
  specifiers: string[];
  /** Own chunks of the closure not delivered by the parent chain. */
  ownChunks: string[];
  /** Pattern lists the file's own closure's calls reach. */
  patterns: string[];
}

export interface OwnPatternLists {
  /** Pattern list key (the file's location) → its make-up. */
  targets: Record<string, OwnPatternList>;
  /** Exposed module or lazy chunk key → the pattern list keys it names. */
  callers: Record<string, string[]>;
}
