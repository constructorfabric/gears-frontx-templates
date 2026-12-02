import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isBuiltin } from 'node:module';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ModuleLinkageScanner } from '../ModuleLinkageScanner';
import { UnitProducer, type ProducedSharedPackage } from '../UnitProducer';

/**
 * A unit's final TEXT and its own record must agree. The manifest-side
 * unit table lists, per unit, the specifier edges its loader resolves;
 * a static import specifier the unit's emitted code carries but its
 * record does not list is unresolvable in the browser
 * (`Failed to resolve module specifier`), even when some other unit
 * would answer the specifier. Measured on a real build: the units of
 * `d3-scale@4.0.2` kept side-effect imports of `d3-format/src/*.js`
 * deep paths while their records named only the bare `d3-format`.
 */

interface TextRecordMismatch {
  rule: 'text-not-in-record' | 'record-not-answered' | 'text-unparsed';
  pkg: string;
  unit: string;
  specifier: string;
}

/**
 * For every emitted unit (deduped by location across all lists): every
 * static import specifier found in the unit's final text (bare or deep
 * package specifiers; relative `./` ones and node builtins ignored) is
 * present in that unit's recorded `imports`; and every recorded
 * specifier import is answered by some unit (roots not delivered in
 * this output exempt, the same exemption `UnitOutputChecks` applies).
 */
/** Published units of the output: deduped by location, with text and record. */
interface PublishedUnit {
  pkg: string;
  location: string;
  text: string;
  imports: string[];
}

function publishedUnits(
  outDir: string,
  produced: readonly ProducedSharedPackage[]
): Map<string, PublishedUnit> {
  const units = new Map<string, PublishedUnit>();
  for (const pkg of produced) {
    for (const list of Object.values(pkg.lists)) {
      for (const item of list.items) {
        if (units.has(item.location)) continue;
        units.set(item.location, {
          pkg: pkg.name,
          location: item.location,
          text: readFileSync(join(outDir, item.location), 'utf-8'),
          imports: item.imports.filter((e): e is string => typeof e === 'string'),
        });
      }
    }
  }
  return units;
}

function textRecordMismatches(
  outDir: string,
  produced: readonly ProducedSharedPackage[]
): TextRecordMismatch[] {
  const deliveredRoots = new Set(produced.map((p) => p.name));
  const answered = new Set<string>();
  for (const pkg of produced) {
    for (const list of Object.values(pkg.lists)) {
      for (const item of list.items) {
        for (const answered_ of item.answers) answered.add(answered_);
      }
    }
  }
  const problems: TextRecordMismatch[] = [];
  for (const unit of publishedUnits(outDir, produced).values()) {
    const statements = ModuleLinkageScanner.statements(unit.text, unit.location);
    // A unit whose text does not parse cannot be checked at all: that is
    // a mismatch in itself, not a pass.
    if (statements === undefined) {
      problems.push({
        rule: 'text-unparsed',
        pkg: unit.pkg,
        unit: unit.location,
        specifier: '',
      });
      continue;
    }
    const textSpecifiers = new Set(
      statements
        .filter((s) => !s.typeOnly)
        .map((s) => s.specifier)
        .filter((sp) => !sp.startsWith('.') && !isBuiltin(sp))
    );
    for (const specifier of textSpecifiers) {
      if (!unit.imports.includes(specifier)) {
        problems.push({ rule: 'text-not-in-record', pkg: unit.pkg, unit: unit.location, specifier });
      }
    }
    for (const specifier of unit.imports) {
      if (isBuiltin(specifier)) continue;
      const root = specifier.startsWith('@')
        ? specifier.split('/').slice(0, 2).join('/')
        : specifier.split('/')[0];
      if (!deliveredRoots.has(root)) continue;
      if (!answered.has(specifier)) {
        problems.push({ rule: 'record-not-answered', pkg: unit.pkg, unit: unit.location, specifier });
      }
    }
  }
  return problems;
}

const formatMismatches = (problems: readonly TextRecordMismatch[]): string =>
  problems
    .map((p) => `[${p.rule}] ${p.pkg} unit ${p.unit} specifier "${p.specifier}"`)
    .join('\n');

let root: string;
let outDir: string;
let produced: ProducedSharedPackage[];

let controlRoot: string;
let controlOutDir: string;
let controlProduced: ProducedSharedPackage[];

function write(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function pkg(name: string, files: Record<string, string>, extra: object = {}): void {
  const dir = join(root, 'node_modules', name);
  write(
    join(dir, 'package.json'),
    JSON.stringify({ name, version: '1.0.0', type: 'module', main: './src/index.js', ...extra })
  );
  for (const [file, content] of Object.entries(files)) write(join(dir, file), content);
}

beforeAll(async () => {
  // `fmt` carries the d3-format shape: a pure re-export barrel whose
  // members are default exports re-exported under their barrel name, a
  // `sideEffects` list naming one member, no `exports` field. The list
  // keeps the barrel (a listed member is not side-effect-free), so the
  // package is delivered as ONE unit whose answers cover the bare
  // specifier and every deep path.
  root = realpathSync(mkdtempSync(join(tmpdir(), 'unit-text-record-')));
  outDir = join(root, 'out');
  write(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'host',
      version: '0.0.0',
      dependencies: { app: '1.0.0', scale: '1.0.0', fmt: '1.0.0' },
    })
  );
  pkg(
    'fmt',
    {
      'src/index.js': [
        "export { default as format } from './format.js';",
        "export { default as formatSpecifier } from './formatSpecifier.js';",
        "export { default as precisionFixed } from './precisionFixed.js';",
        "export { default as precisionPrefix } from './precisionPrefix.js';",
        "export { default as precisionRound } from './precisionRound.js';",
        "export { default as side } from './side.js';",
        '',
      ].join('\n'),
      'src/format.js': "export default function format() { return 'fmt-format'; }\n",
      'src/formatSpecifier.js': "export default function formatSpecifier() { return 'fmt-spec'; }\n",
      'src/precisionFixed.js': 'export default function precisionFixed() { return 1; }\n',
      'src/precisionPrefix.js': 'export default function precisionPrefix() { return 2; }\n',
      'src/precisionRound.js': 'export default function precisionRound() { return 3; }\n',
      'src/side.js': "export default (globalThis.__fmtSide ??= []).push('fmt');\n",
    },
    { sideEffects: ['./src/side.js'] }
  );
  // `scale` carries the d3-scale shape: side-effect-free modules, each
  // importing several names from the `fmt` barrel; one module uses the
  // names it takes, one does not (its import survives tree-shaking as a
  // side-effect-only import of the deep path, the shape the real build
  // shows in the `d3-scale` units).
  pkg(
    'scale',
    {
      'src/index.js': "export * from './linear.js';\nexport * from './identity.js';\nexport * from './tick.js';\n",
      'src/linear.js':
        "import { precisionRound } from 'fmt';\nexport function linear(x) { return precisionRound(x) + 1; }\n",
      'src/identity.js':
        "import { format } from 'fmt';\nexport function identity(x) { return x; }\n",
      'src/tick.js':
        "import { format, formatSpecifier, precisionFixed, precisionPrefix, precisionRound } from 'fmt';\n" +
        'export function tick(x) {\n' +
        '  return [format, formatSpecifier, precisionFixed, precisionPrefix, precisionRound].map((f) => f(x)).join("");\n' +
        '}\n',
    },
    { sideEffects: false, dependencies: { fmt: '1.0.0' } }
  );
  pkg(
    'app',
    {
      'src/index.js':
        "import { linear, identity, tick } from 'scale';\nexport const App = () => [linear(1), identity(2), tick(3)];\n",
    },
    { dependencies: { scale: '1.0.0', fmt: '1.0.0' } }
  );
  produced = await new UnitProducer({
    packageRoot: root,
    outputDir: outDir,
    consumerSpecifiers: ['app'],
  }).produce((message) => {
    throw new Error(message);
  });
}, 120_000);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  if (controlRoot !== undefined) rmSync(controlRoot, { recursive: true, force: true });
});

// The control fixture: a multi-package shape that already passes
// (four shared packages, one importing another's nested barrel with
// renamed bindings), the corpus shape of
// `shared-importer-barrel-respell.test.ts`.
async function produceControl(): Promise<void> {
  controlRoot = realpathSync(mkdtempSync(join(tmpdir(), 'unit-text-record-control-')));
  controlOutDir = join(controlRoot, 'out');
  const writeIn = (file: string, content: string): void => write(join(controlRoot, file), content);
  const controlPkg = (name: string, files: Record<string, string>, extra: object = {}): void => {
    const dir = join(controlRoot, 'node_modules', name);
    write(
      join(dir, 'package.json'),
      JSON.stringify({ name, version: '1.0.0', type: 'module', sideEffects: false, main: './index.js', ...extra })
    );
    for (const [file, content] of Object.entries(files)) write(join(dir, file), content);
  };
  writeIn(
    'package.json',
    JSON.stringify({
      name: 'host',
      version: '0.0.0',
      dependencies: { app: '1.0.0', kit: '1.0.0', ui: '1.0.0', lib: '1.0.0', shell: '1.0.0' },
    })
  );
  controlPkg('ui', {
    'index.js': "export * from './components/index.js';\n",
    'components/index.js':
      "export * from './Button/index.js';\nexport * from './Tag/index.js';\nexport { Plain } from './Plain.js';\n",
    'components/Button/index.js': "export { default as Button } from './Button.js';\n",
    'components/Button/Button.js': 'export default function Button() { return "button"; }\n',
    'components/Tag/index.js': "export { Tag as Chip } from './Tag.js';\n",
    'components/Tag/Tag.js': 'export function Tag() { return "tag"; }\n',
    'components/Plain.js': 'export function Plain() { return "plain"; }\n',
  });
  controlPkg(
    'app',
    { 'index.js': "import { Button, Chip, Plain } from 'ui';\nexport const App = () => [Button(), Chip(), Plain()];\n" },
    { dependencies: { ui: '1.0.0' } }
  );
  controlPkg(
    'kit',
    { 'index.js': "import { Button } from 'ui/components/index.js';\nexport const Kit = () => Button();\n" },
    { dependencies: { ui: '1.0.0' } }
  );
  controlPkg(
    'lib',
    { 'index.js': "export { default as Widget } from './Widget.js';\n", 'Widget.js': 'export default function Widget() { return "widget"; }\n' },
    { main: undefined, exports: { '.': './index.js', './Widget.js': './Widget.js' } }
  );
  controlPkg(
    'shell',
    { 'index.js': "import { Widget } from 'lib';\nexport const Shell = () => Widget();\n" },
    { dependencies: { lib: '1.0.0' } }
  );
  controlProduced = await new UnitProducer({
    packageRoot: controlRoot,
    outputDir: controlOutDir,
    consumerSpecifiers: ['app', 'kit', 'shell'],
  }).produce((message) => {
    throw new Error(message);
  });
}

describe('a unit text and its own recorded imports', () => {
  it('delivers the fixture premises: fmt is one unit with its barrel kept, scale is unit-per-module', () => {
    const fmt = produced.find((p) => p.name === 'fmt');
    expect(fmt, 'fmt is produced').toBeDefined();
    expect(`${fmt?.barrelMode}`).toBe('kept');
    expect(`${fmt?.unitMode}`).toBe('single');
    const scale = produced.find((p) => p.name === 'scale');
    expect(scale, 'scale is produced').toBeDefined();
    expect(`${scale?.unitMode}`).toBe('units');
  });

  it('traverses the respell-and-turn-back chain: a binding tree-shaken from a respelled import stays a side-effect import of the barrel', () => {
    // `identity` takes `{ format }` from the fmt barrel and never uses
    // it. Without the chain the unused named import of a side-effect-free
    // barrel is dropped outright. With it, the respell moves the binding
    // to `fmt/src/format.js`, tree-shaking leaves the module import as a
    // side-effect import of the deep path, and the turn-back writes the
    // barrel specifier back into the text.
    const identity = [...publishedUnits(outDir, produced).values()].find(
      (u) => u.pkg === 'scale' && u.location.includes('src-identity.')
    );
    expect(identity, 'the identity unit is published').toBeDefined();
    expect(identity?.text).toContain('import "fmt";');
    expect(identity?.text).not.toContain('fmt/src/');
  });

  it('lists every static import of a unit text in that unit record, and answers every recorded specifier', () => {
    const problems = textRecordMismatches(outDir, produced);
    expect(formatMismatches(problems)).toBe('');
  });

  it('control: the same agreement holds over the multi-package respell fixture', async () => {
    await produceControl();
    const problems = textRecordMismatches(controlOutDir, controlProduced);
    expect(formatMismatches(problems)).toBe('');
  }, 120_000);
});
