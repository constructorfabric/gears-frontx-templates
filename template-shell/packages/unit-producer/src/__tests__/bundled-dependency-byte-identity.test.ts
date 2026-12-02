import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConsumerBarrelResolver } from '../ConsumerBarrelResolver';
import { ConsumerBarrelRewriteLedger } from '../ConsumerBarrelRewriteLedger';
import { ConsumerBarrelRewriteTransform } from '../ConsumerBarrelRewriteTransform';
import { UnitProducer, type ProducedSharedPackage } from '../UnitProducer';

/**
 * Scenario: which consumer bindings were rewritten must not change a
 * shared unit's bytes. One install tree serves three consumer shapes:
 *
 *  - the consumer imports `icons` members directly (no dependency);
 *  - `kit` is shared, so its own import of an `icons` member is answered
 *    when the producer builds `kit` (no consumer rewrite at all);
 *  - `kit` is excluded from sharing, so its published file is bundled
 *    into the consumer and its barrel import is rewritten (this work's
 *    change), and the rewrite's targets join the direct imports.
 *
 * Every run's emitted `icons` files must match the specifiers it was
 * given, and the `icons` units the runs have in common must be
 * byte-identical: shared unit bytes never depend on which consumer
 * bindings were rewritten.
 */

const MEMBERS = ['a', 'b', 'c', 'd', 'e', 'f'];

const memberName = (member: string): string => member.toUpperCase();

/** The consumer's own source: members `A` and `B` from the barrel. */
const OWN_SOURCE = "import { A, B } from 'icons';\nexport const own = [A, B];\n";

/** The bundled dependency's published file: member `C`, bare barrel. */
const BUNDLED_SOURCE = "import { C } from 'icons';\nexport const kitC = C;\n";

let root: string;
/** The rewrite's targets, as the ledger holds them for the excluded run. */
let excludedKitSpecifiers: string[];

function write(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

async function produce(
  outDir: string,
  options: { consumerSpecifiers: string[]; exclude?: string[] }
): Promise<ProducedSharedPackage[]> {
  return new UnitProducer({
    packageRoot: root,
    outputDir: outDir,
    ...options,
  }).produce((message) => {
    throw new Error(message);
  });
}

/**
 * The emitted `icons` files of an output directory, by module stem (the
 * deterministic chunk name without its content hash): `dist-a` and so
 * on, plus `dist-index` for the barrel entry.
 */
function iconsModuleStems(outDir: string): string[] {
  const key = readdirSync(outDir).find((entry) => entry.startsWith('icons@'));
  if (key === undefined) return [];
  return readdirSync(join(outDir, key))
    .filter((file) => file.endsWith('.js'))
    .map((file) => file.replace(/\.[0-9a-f]{64}\.js$/, ''))
    .sort();
}

/** The emitted `icons` files of an output directory, bytes keyed by stem. */
function iconsBytesByStem(outDir: string): Map<string, string> {
  const key = readdirSync(outDir).find((entry) => entry.startsWith('icons@'));
  const bytes = new Map<string, string>();
  if (key === undefined) return bytes;
  const dir = join(outDir, key);
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.js')) continue;
    bytes.set(file.replace(/\.[0-9a-f]{64}\.js$/, ''), readFileSync(join(dir, file), 'utf-8'));
  }
  return bytes;
}

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'bundled-dep-bytes-')));
  write(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'consumer',
      version: '0.0.0',
      dependencies: { 'icons': '1.0.0', 'kit': '1.0.0' },
    })
  );
  write(
    join(root, 'node_modules', 'icons', 'package.json'),
    JSON.stringify({
      name: 'icons',
      version: '1.0.0',
      type: 'module',
      sideEffects: false,
      exports: { '.': './dist/index.js' },
    })
  );
  write(
    join(root, 'node_modules', 'icons', 'dist', 'index.js'),
    MEMBERS.map((m) => `export { ${memberName(m)} } from './${m}.js';\n`).join('')
  );
  for (const member of MEMBERS) {
    write(
      join(root, 'node_modules', 'icons', 'dist', `${member}.js`),
      `export const ${memberName(member)} = '${memberName(member)}_BODY';\n`
    );
  }
  write(
    join(root, 'node_modules', 'kit', 'package.json'),
    JSON.stringify({
      name: 'kit',
      version: '1.0.0',
      type: 'module',
      sideEffects: false,
      exports: { '.': './dist/index.js' },
    })
  );
  write(join(root, 'node_modules', 'kit', 'dist', 'index.js'), BUNDLED_SOURCE);

  // The rewrite the "kit excluded" consumer applies, so its producer run
  // is fed exactly what the consumer build would feed it.
  const ledger = new ConsumerBarrelRewriteLedger();
  const transform = new ConsumerBarrelRewriteTransform({
    resolver: new ConsumerBarrelResolver({
      packageRoot: root,
      isShared: (name) => name === 'icons',
    }),
    ledger,
    establishedShared: (name) => name === 'icons',
  });
  const ownEmitted = await transform.transform(OWN_SOURCE, join(root, 'src', 'App.tsx'));
  const bundledEmitted = await transform.transform(
    BUNDLED_SOURCE,
    join(root, 'node_modules', 'kit', 'dist', 'index.js')
  );
  excludedKitSpecifiers = [...new Set(ledger.targets())].sort();
  // Both rewrites must stand, for this scenario to be the fixed one.
  expect(ownEmitted?.code).toContain("from 'icons/dist/a.js';");
  expect(ownEmitted?.code).toContain("from 'icons/dist/b.js';");
  expect(bundledEmitted?.code).toContain("from 'icons/dist/c.js';");

  // The three consumer shapes, each with the producer inputs the shape's
  // build would feed it.
  await produce(join(root, 'out-direct'), {
    consumerSpecifiers: ['icons/dist/a.js', 'icons/dist/b.js'],
    // No dependency in this shape's picture.
    exclude: ['kit'],
  });
  await produce(join(root, 'out-kit-shared'), {
    consumerSpecifiers: ['kit'],
  });
  await produce(join(root, 'out-kit-excluded'), {
    consumerSpecifiers: excludedKitSpecifiers,
    exclude: ['kit'],
  });
}, 60_000);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('shared unit bytes against which consumer bindings were rewritten', () => {
  it('the direct and the excluded consumer ship exactly their specifiers', () => {
    // Direct: the two members the consumer's own source imports.
    expect(iconsModuleStems(join(root, 'out-direct'))).toEqual(['dist-a', 'dist-b']);

    // Kit excluded: the direct imports plus the dependency rewrite's
    // targets - no bare barrel specifier anywhere.
    expect(excludedKitSpecifiers).toEqual([
      'icons/dist/a.js',
      'icons/dist/b.js',
      'icons/dist/c.js',
    ]);
    expect(iconsModuleStems(join(root, 'out-kit-excluded'))).toEqual([
      'dist-a',
      'dist-b',
      'dist-c',
    ]);
  }, 240_000);

  it('the shared-kit consumer is answered for its dependency import', () => {
    // The producer builds kit for the shared shape, and kit's own
    // import of `C` is answered by the icons unit that defines it.
    const shared = iconsModuleStems(join(root, 'out-kit-shared'));
    expect(shared).toContain('dist-c');
  }, 240_000);

  it('units common to the shapes are byte-identical across them', () => {
    const direct = iconsBytesByStem(join(root, 'out-direct'));
    const kitShared = iconsBytesByStem(join(root, 'out-kit-shared'));
    const kitExcluded = iconsBytesByStem(join(root, 'out-kit-excluded'));

    // Every icons unit two shapes have in common carries the same bytes:
    // which consumer bindings were rewritten does not reach a unit.
    const common = (a: Map<string, string>, b: Map<string, string>): string[] =>
      [...a.keys()].filter((stem) => b.has(stem)).sort();
    expect(common(direct, kitExcluded)).toEqual(['dist-a', 'dist-b']);
    expect(common(kitShared, kitExcluded)).toContain('dist-c');
    for (const [a, b, pair] of [
      [direct, kitExcluded, 'direct/excluded'],
      [kitShared, kitExcluded, 'shared/excluded'],
    ] as const) {
      for (const stem of common(a, b)) {
        expect(a.get(stem), `${stem} (${pair})`).toBe(b.get(stem));
      }
    }
  }, 240_000);
});
