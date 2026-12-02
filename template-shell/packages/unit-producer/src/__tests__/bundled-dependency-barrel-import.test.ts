import {
  mkdirSync,
  mkdtempSync,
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
 * Scenario: a bundled dependency's barrel import makes a whole shared
 * package reachable. A remote excludes a package (`kit`) from sharing,
 * so `kit`'s published file is bundled into the remote's own chunk. That
 * file imports two names from the barrel of a package that stays shared
 * (`icons`, a side-effect-free pure re-export barrel of six members).
 * The consumer barrel rewrite must carry those imports to the defining
 * modules the same way it carries the remote's own imports. When it
 * does not, the emitted consumer chunk keeps the bare `icons` import,
 * the bare specifier is answered by `icons`' whole entry, and the fetch
 * list the consumer ships for that specifier reaches every member of
 * the barrel instead of the members actually imported.
 */

let root: string;
let produced: ProducedSharedPackage[];
let ownEmitted: string;
let bundledEmitted: string;
let consumerSpecifiers: string[];
const ledger = new ConsumerBarrelRewriteLedger();

/** The members of the `icons` barrel: `a.js` exporting `A`, and so on. */
const MEMBERS = ['a', 'b', 'c', 'd', 'e', 'f'];

const memberName = (member: string): string => member.toUpperCase();

/**
 * A bare import of the `icons` barrel left in emitted code, in either
 * quote style, semicolon optional: the exact text the emitter writes
 * varies, the bare specifier does not.
 */
const BARE_BARREL = /from ['"]icons['"];?/;

/** The remote's own source: one member imported from the barrel. */
const OWN_SOURCE = "import { A } from 'icons';\nexport const own = A;\n";

/** The bundled dependency's published file: two members, bare barrel. */
const BUNDLED_SOURCE = "import { B, C } from 'icons';\nexport const kitB = B;\nexport const kitC = C;\n";

function write(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/**
 * The consumer build's transform pipeline (the plugin's `transform`
 * hook, `MfeGtsPlugin.transformModule` and its shell counterpart): a
 * module the transform admits - the consumer's own source or a bundled
 * dependency's script file - is rewritten, every other module is bundled
 * exactly as written.
 */
async function emit(
  transform: ConsumerBarrelRewriteTransform,
  code: string,
  id: string
): Promise<string> {
  if (!ConsumerBarrelRewriteTransform.isConsumerModule(id)) return code;
  return (await transform.transform(code, id))?.code ?? code;
}

/**
 * The transform of a consumer build whose shared set holds `icons` (and
 * `fx` for the guard controls) but not `kit`: `kit` is excluded from
 * sharing, so nothing about it is rewritten away, and no barrel rewrite
 * exclude is set. The dependency guards take the established shared set
 * the consumer build carries: here, the packages the consumer's build
 * graph has already established as shared.
 */
function makeTransform(targetLedger: ConsumerBarrelRewriteLedger): ConsumerBarrelRewriteTransform {
  return new ConsumerBarrelRewriteTransform({
    resolver: new ConsumerBarrelResolver({
      packageRoot: root,
      isShared: (name) => name === 'icons' || name === 'fx',
    }),
    ledger: targetLedger,
    establishedShared: (name) => name === 'icons' || name === 'fx',
  });
}

/** The `icons` unit files the build published into the output directory. */
function publishedIconsLocations(): string[] {
  const out = join(root, 'out');
  const key = readdirSync(out).find((entry) => entry.startsWith('icons@'));
  if (key === undefined) return [];
  return readdirSync(join(out, key)).map((file) => `${key}/${file}`);
}

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'bundled-dep-barrel-')));
  write(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'consumer',
      version: '0.0.0',
      dependencies: { 'icons': '1.0.0', 'kit': '1.0.0', 'fx': '1.0.0' },
    })
  );
  // `icons`: a side-effect-free pure re-export barrel over six members.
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
  // `kit`: excluded from sharing, bundled into the remote's own chunk.
  // Its published file imports the shared package through the barrel.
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
  // `fx`: a barrel with side effects (no declared side-effect freedom,
  // and an own statement in the entry).
  write(
    join(root, 'node_modules', 'fx', 'package.json'),
    JSON.stringify({
      name: 'fx',
      version: '1.0.0',
      type: 'module',
      exports: { '.': './dist/index.js' },
    })
  );
  write(
    join(root, 'node_modules', 'fx', 'dist', 'index.js'),
    "export { A } from './a.js';\nglobalThis.__fx_evaluated = true;\n"
  );
  write(join(root, 'node_modules', 'fx', 'dist', 'a.js'), 'export const A = 1;\n');

  const transform = makeTransform(ledger);
  ownEmitted = await emit(transform, OWN_SOURCE, join(root, 'src', 'App.tsx'));
  bundledEmitted = await emit(
    transform,
    BUNDLED_SOURCE,
    join(root, 'node_modules', 'kit', 'dist', 'index.js')
  );
  const emitted = `${ownEmitted}\n${bundledEmitted}`;
  // A bare import of the shared package the emitted code still carries
  // is answered by the package's whole entry: the fetch list the
  // consumer ships for that specifier is the barrel's own list.
  const bareBarrel = BARE_BARREL.test(emitted) ? ['icons'] : [];
  consumerSpecifiers = [...new Set([...ledger.targets(), ...bareBarrel])].sort();
  produced = await new UnitProducer({
    packageRoot: root,
    outputDir: join(root, 'out'),
    consumerSpecifiers,
    // The consumer build excludes `kit` from sharing - the scenario's
    // premise - so the producer, like the plugin, must not treat it as
    // a shared package of its own (which would pull the whole barrel
    // through kit's own import and answer the defect's question by
    // sharing kit instead).
    exclude: ['kit'],
  }).produce((message) => {
    throw new Error(message);
  });
}, 60_000);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('a bundled dependency importing a shared barrel', () => {
  it('rewrites the consumer\'s own import to the defining module as before', () => {
    expect(ownEmitted).toContain("from 'icons/dist/a.js';");
    expect(ownEmitted).not.toMatch(BARE_BARREL);
  });

  it('ships only the units of the imported members and their needs, not the whole barrel', () => {
    const icons = produced.find((p) => p.name === 'icons')!;
    expect(icons.unitMode).toBe('units');
    const published = new Set(publishedIconsLocations());
    const reached = icons.units.filter((unit) => published.has(unit.location));
    const modules = reached.flatMap((unit) => unit.modulePaths).sort();
    expect(modules).toEqual(['dist/a.js', 'dist/b.js', 'dist/c.js']);
  });

  it('leaves no bare barrel specifier for the consumer chunk to ship the whole entry for', () => {
    expect(consumerSpecifiers).not.toContain('icons');
    expect(consumerSpecifiers).toEqual([
      'icons/dist/a.js',
      'icons/dist/b.js',
      'icons/dist/c.js',
    ]);
  });
});

describe('ConsumerBarrelRewriteTransform and a bundled dependency module', () => {
  it('rewrites the bundled dependency module\'s barrel import of a shared package when the policy allows it', async () => {
    const targetLedger = new ConsumerBarrelRewriteLedger();
    const out = await emit(
      makeTransform(targetLedger),
      "import { D } from 'icons';\nexport const d = D;\n",
      join(root, 'node_modules', 'kit', 'dist', 'page.js')
    );
    expect(out).toContain("from 'icons/dist/d.js';");
    expect(out).not.toMatch(BARE_BARREL);
    expect(targetLedger.targets()).toContain('icons/dist/d.js');
  });

  it('keeps the bundled dependency module\'s import of a barrel with side effects on the barrel', async () => {
    const out = await emit(
      makeTransform(new ConsumerBarrelRewriteLedger()),
      "import { A } from 'fx';\nexport const x = A;\n",
      join(root, 'node_modules', 'kit', 'dist', 'page.js')
    );
    expect(out).toContain("import { A } from 'fx';");
  });

  it('keeps the bundled dependency module\'s namespace import on the barrel', async () => {
    const out = await emit(
      makeTransform(new ConsumerBarrelRewriteLedger()),
      "import * as I from 'icons';\nexport const all = I;\n",
      join(root, 'node_modules', 'kit', 'dist', 'page.js')
    );
    expect(out).toContain("import * as I from 'icons';");
  });
});

/**
 * The two guards a bundled dependency module's imports pass. Fixture
 * separate from the pipeline scenario above: one case installs a nested
 * different version of the shared package under the dependency, which
 * must never enter the shared set the producer works on.
 */
describe('the dependency guards of the bundled dependency rewrite', () => {
  let guardRoot: string;
  /** A dependency module whose directory cannot resolve `icons` at all. */
  let isolatedImporter: string;
  /** The trees the isolated importer lives in, removed afterwards. */
  const isolatedRoots: string[] = [];

  const write = (file: string, content: string): void => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };

  const barrelPackageJson = JSON.stringify({
    name: 'icons',
    version: '1.0.0',
    type: 'module',
    sideEffects: false,
    exports: { '.': './dist/index.js' },
  });

  /** The six-member pure barrel, written under `base/node_modules/icons`. */
  const installIcons = (base: string): void => {
    write(join(base, 'node_modules', 'icons', 'package.json'), barrelPackageJson);
    write(
      join(base, 'node_modules', 'icons', 'dist', 'index.js'),
      MEMBERS.map((m) => `export { ${memberName(m)} } from './${m}.js';\n`).join('')
    );
    for (const member of MEMBERS) {
      write(
        join(base, 'node_modules', 'icons', 'dist', `${member}.js`),
        `export const ${memberName(member)} = '${memberName(member)}_BODY';\n`
      );
    }
  };

  /**
   * The transform over `guardRoot`, with `icons` shared and established,
   * and the resolver's barrel-rewrite exclude as given. `aliased` models
   * `resolve.alias` mapping `icons` itself to a shim file: the transform
   * then sees the specifier the way the bundler presents it.
   * `aliasedTarget` models the alias matching only the member module
   * path the rewrite emits (`icons/dist/b.js`), not the barrel
   * specifier: the bundler would rewrite the emitted import too.
   */
  const guardTransform = (
    ledger: ConsumerBarrelRewriteLedger,
    options?: {
      established?: boolean;
      exclude?: string[];
      aliased?: boolean;
      aliasedTarget?: boolean;
    }
  ): ConsumerBarrelRewriteTransform => {
    const aliased =
      options?.aliased === true
        ? (specifier: string): boolean => specifier === 'icons'
        : options?.aliasedTarget === true
          ? (specifier: string): boolean => specifier === 'icons/dist/b.js'
          : undefined;
    return new ConsumerBarrelRewriteTransform({
      resolver: new ConsumerBarrelResolver({
        packageRoot: guardRoot,
        isShared: (name) => name === 'icons',
        exclude: options?.exclude,
      }),
      ledger,
      establishedShared: (name) => (options?.established ?? true) && name === 'icons',
      aliased,
    });
  };

  beforeAll(() => {
    guardRoot = realpathSync(mkdtempSync(join(tmpdir(), 'bundled-dep-guards-')));
    write(
      join(guardRoot, 'package.json'),
      JSON.stringify({
        name: 'consumer',
        version: '0.0.0',
        dependencies: { 'icons': '1.0.0', 'kit': '1.0.0' },
      })
    );
    installIcons(guardRoot);
    const installExcludedDep = (name: string): void => {
      write(
        join(guardRoot, 'node_modules', name, 'package.json'),
        JSON.stringify({
          name,
          version: '1.0.0',
          type: 'module',
          sideEffects: false,
          exports: { '.': './dist/index.js' },
        })
      );
    };
    // `kit`: the dependency whose own files resolve `icons` to the
    // consumer's install of it (the positive cases).
    installExcludedDep('kit');
    // The positive control and the aliased binding.
    write(
      join(guardRoot, 'node_modules', 'kit', 'dist', 'alias.js'),
      "import { B as X } from 'icons';\nexport const x = X;\n"
    );
    // A binding the barrel does not export at all.
    write(
      join(guardRoot, 'node_modules', 'kit', 'dist', 'missing.js'),
      "import { Nope } from 'icons';\nexport const n = Nope;\n"
    );
    // `kit2`: the dependency carrying a nested different version of the
    // shared package - what kit2's own import of `icons` resolves to.
    installExcludedDep('kit2');
    // `solo`: installed but not in the sharing rule at all - what a
    // dependency's import of an unshared package ledgered before.
    installExcludedDep('solo');
    write(
      join(guardRoot, 'node_modules', 'kit2', 'node_modules', 'icons', 'package.json'),
      JSON.stringify({
        name: 'icons',
        version: '2.0.0',
        type: 'module',
        sideEffects: false,
        exports: { '.': './index.js' },
      })
    );
    write(
      join(guardRoot, 'node_modules', 'kit2', 'node_modules', 'icons', 'index.js'),
      "export const B = 'NESTED_B';\nexport const C = 'NESTED_C';\n"
    );
    write(
      join(guardRoot, 'node_modules', 'kit2', 'dist', 'nested.js'),
      "import { B } from 'icons';\nexport const b = B;\n"
    );
    // A dependency module in its own tree that cannot locate `icons`
    // from anywhere above it.
    const isolated = realpathSync(mkdtempSync(join(tmpdir(), 'bundled-dep-iso-')));
    isolatedRoots.push(isolated);
    isolatedImporter = join(isolated, 'node_modules', 'iso', 'dist', 'page.js');
    write(isolatedImporter, "import { C } from 'icons';\nexport const c = C;\n");
  });

  afterAll(() => {
    rmSync(guardRoot, { recursive: true, force: true });
    for (const isolated of isolatedRoots) {
      rmSync(isolated, { recursive: true, force: true });
    }
  });

  it('carries an aliased binding to its defining module like any named import', async () => {
    const ledger = new ConsumerBarrelRewriteLedger();
    const out = await guardTransform(ledger).transform(
      "import { B as X } from 'icons';\nexport const x = X;\n",
      join(guardRoot, 'node_modules', 'kit', 'dist', 'alias.js')
    );
    expect(out?.code).toContain("import { B as X } from 'icons/dist/b.js';");
    expect(out?.code).not.toMatch(BARE_BARREL);
    expect(ledger.targets()).toContain('icons/dist/b.js');
  });

  it('keeps the import when the target package is not established as shared', async () => {
    const ledger = new ConsumerBarrelRewriteLedger();
    const source = "import { B } from 'icons';\nexport const b = B;\n";
    const out = await guardTransform(ledger, { established: false }).transform(
      source,
      join(guardRoot, 'node_modules', 'kit', 'dist', 'page.js')
    );
    expect(out).toBeNull();
    expect(ledger.targets()).toEqual([]);
    expect(JSON.stringify(ledger.packages())).toMatch(/not already established as shared/);
  });

  it('keeps the import when resolve.alias rewrites the shared specifier', async () => {
    const ledger = new ConsumerBarrelRewriteLedger();
    const source = "import { B } from 'icons';\nexport const b = B;\n";
    const out = await guardTransform(ledger, { aliased: true }).transform(
      source,
      join(guardRoot, 'node_modules', 'kit', 'dist', 'page.js')
    );
    expect(out).toBeNull();
    expect(ledger.targets()).toEqual([]);
    expect(JSON.stringify(ledger.packages())).toMatch(/resolve\.alias rewrites it/);
  });

  it('keeps the import when resolve.alias rewrites the target the rewrite emits', async () => {
    const ledger = new ConsumerBarrelRewriteLedger();
    const source = "import { B } from 'icons';\nexport const b = B;\n";
    const out = await guardTransform(ledger, { aliasedTarget: true }).transform(
      source,
      join(guardRoot, 'node_modules', 'kit', 'dist', 'page.js')
    );
    expect(out).toBeNull();
    expect(ledger.targets()).toEqual([]);
    // JSON.stringify escapes the quotes around the target, so the
    // matcher takes the quote characters as they come, escaped or not.
    expect(JSON.stringify(ledger.packages())).toMatch(
      /the rewritten target \\?"icons\/dist\/b\.js\\?" is rewritten by the bundler's resolve\.alias/
    );
    // Several bindings on one statement, one refused: the refused
    // binding stays on the barrel in its own statement, the others move.
    const splitLedger = new ConsumerBarrelRewriteLedger();
    const split = await guardTransform(splitLedger, { aliasedTarget: true }).transform(
      "import { B, C } from 'icons';\nexport const bc = [B, C];\n",
      join(guardRoot, 'node_modules', 'kit', 'dist', 'page.js')
    );
    expect(split?.code).toBe(
      "import { B } from 'icons';\nimport { C } from 'icons/dist/c.js';\nexport const bc = [B, C];\n"
    );
  });

  it('keeps the import when the dependency resolves a nested different version of the target', async () => {
    const ledger = new ConsumerBarrelRewriteLedger();
    const source = "import { B } from 'icons';\nexport const b = B;\n";
    const out = await guardTransform(ledger).transform(
      source,
      join(guardRoot, 'node_modules', 'kit2', 'dist', 'nested.js')
    );
    expect(out).toBeNull();
    expect(ledger.targets()).toEqual([]);
    expect(JSON.stringify(ledger.packages())).toMatch(/does not resolve from the importing dependency/);
  });

  it('keeps the import when the importer cannot resolve the target package', async () => {
    const ledger = new ConsumerBarrelRewriteLedger();
    const source = "import { C } from 'icons';\nexport const c = C;\n";
    const out = await guardTransform(ledger).transform(source, isolatedImporter);
    expect(out).toBeNull();
    expect(ledger.targets()).toEqual([]);
    expect(JSON.stringify(ledger.packages())).toMatch(/does not resolve from the importing dependency/);
  });

  it('ledger-silences builtin and unshared targets and keeps only the not-established shared one', async () => {
    const ledger = new ConsumerBarrelRewriteLedger();
    const source = [
      "import { EventEmitter } from 'events';",
      "import { S } from 'solo';",
      "import { B } from 'icons';",
      'export const out = [EventEmitter, S, B];',
    ].join('\n');
    const out = await guardTransform(ledger, { established: false }).transform(
      source,
      join(guardRoot, 'node_modules', 'kit', 'dist', 'mixed.js')
    );
    expect(out).toBeNull();
    // A Node builtin and a package the sharing rule does not share at
    // all are report noise, as for the consumer's own modules: no
    // ledger entry. Only the shared-but-not-established target stays.
    expect(ledger.packages().map((record) => record.name)).toEqual(['icons']);
    expect(JSON.stringify(ledger.packages())).toMatch(/not already established as shared/);
  });

  it('keeps the barrel when a binding is missing from it, for the fallback to answer', async () => {
    const ledger = new ConsumerBarrelRewriteLedger();
    const out = await guardTransform(ledger).transform(
      "import { Nope } from 'icons';\nexport const n = Nope;\n",
      join(guardRoot, 'node_modules', 'kit', 'dist', 'missing.js')
    );
    expect(out).toBeNull();
    expect(ledger.targets()).toEqual([]);
    expect(JSON.stringify(ledger.packages())).toMatch(/cannot be placed past the barrel/);
  });

  it('keeps the import when barrelRewriteExclude names the target package', async () => {
    const ledger = new ConsumerBarrelRewriteLedger();
    const out = await guardTransform(ledger, { exclude: ['icons'] }).transform(
      "import { C } from 'icons';\nexport const c = C;\n",
      join(guardRoot, 'node_modules', 'kit', 'dist', 'page.js')
    );
    expect(out).toBeNull();
    expect(ledger.targets()).toEqual([]);
    expect(JSON.stringify(ledger.packages())).toMatch(/package excluded from barrel rewriting/);
  });
});
