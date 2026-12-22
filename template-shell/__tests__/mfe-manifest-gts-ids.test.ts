/**
 * Tests for the gate that stops an unparseable GTS identifier from reaching the
 * package list and the manifests served beside it.
 *
 * The failure this covers is silent everywhere else: an id one dot-token short
 * of the grammar builds, type-checks and generates, and only the host's
 * bootstrap rejects it, as a console error behind an empty navigation menu. So
 * the cases here assert the build refusal and the text that names where to edit,
 * not the parser, which is GTS's own.
 *
 * `publishPackages` takes its directories as arguments; the module-level
 * defaults resolve against the working directory at import time, which a test
 * cannot move afterwards.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Gts } from '@globaltypesystem/gts-ts';

import { publishPackages } from '../scripts/publish-packages';
import { assertGtsIdsAreValid } from '../scripts/publish-packages/gts-ids';

const MFE_MANIFEST_PATH = 'dist/mfe-manifest.json';

const PACKAGE_NAME = 'billing-mfe';

// The type portions every fixture id is chained onto. They are contracts rather
// than borrowed sample data: an entry or extension is an instance of exactly
// these types, so a fixture cannot pick neutral values for them.
const MANIFEST_TYPE = 'gts.frontx.mfes.mfe.mf_manifest.v1';
const ENTRY_TYPE = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1';
const EXTENSION_TYPE = 'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1';
const SCREEN_DOMAIN = 'gts.frontx.mfes.ext.domain.v1~frontx.screensets.layout.screen.v1';

const VALID_MANIFEST_ID = `${MANIFEST_TYPE}~fixture.billing.mfe.manifest.v1`;
const VALID_ENTRY_ID = `${ENTRY_TYPE}~fixture.billing.mfe.home.v1`;
const VALID_EXTENSION_ID = `${EXTENSION_TYPE}~fixture.billing.screens.home.v1`;

// Stands in for the output of a previous successful run. Its content is never
// read back - what the cases assert is that the file is gone, so any marker the
// publish step would not itself produce serves.
const EARLIER_GOOD_PACKAGE_LIST = '{ "earlier": "run" }';

// Four dot-tokens where GTS requires five: 'screens' is missing the namespace
// position, so the segment ends up one short. This is the exact shape that cost
// two scaffolding runs their debug time.
const FOUR_TOKEN_EXTENSION_ID = `${EXTENSION_TYPE}~fixture.billing.screens.v1`;

let workspace: string;
let mfePackagesDir: string;
let outputFile: string;

interface ManifestOverrides {
  manifestId?: string;
  entryId?: string;
  extensionId?: string;
  /** Writes the manifest with no `extensions` key at all, as an incomplete build would. */
  omitExtensions?: boolean;
  /** Writes the manifest with no `entries` key at all, as an incomplete build would. */
  omitEntries?: boolean;
  /** Writes both collections present but empty, which is what a contributing-nothing MFE emits. */
  emptyCollections?: boolean;
  labelDictionaries?: unknown;
  /** Extra fields merged into the enriched `manifest` object (e.g. `lists`). */
  manifestExtras?: Record<string, unknown>;
  /** Writes the manifest with no `exposes`, as an older producer does. */
  omitExposes?: boolean;
  /** The built manifest's `metaData.publicPath`; a concrete address by default. */
  publicPath?: string;
  /** The authored mfe.json `manifest.remoteEntry`, when the case has one. */
  authoredRemoteEntry?: string;
}

/**
 * Writes one package's enriched build output, with the ids a case wants to bend.
 * Everything else is the shape the vitePluginMfeGts plugin emits, so a refusal in a
 * case can only come from the id under test.
 */
function mfePackageWithIds(overrides: ManifestOverrides): void {
  const packagePath = join(mfePackagesDir, PACKAGE_NAME);
  mkdirSync(join(packagePath, 'dist'), { recursive: true });
  writeFileSync(join(packagePath, 'mfe.json'), JSON.stringify({
      ...(overrides.authoredRemoteEntry !== undefined && { manifest: { id: 'x', remoteEntry: overrides.authoredRemoteEntry } }),
      extensions: [],
    }), 'utf-8');

  const manifestId = overrides.manifestId ?? VALID_MANIFEST_ID;

  writeFileSync(
    join(packagePath, MFE_MANIFEST_PATH),
    JSON.stringify({
      manifest: {
        id: manifestId,
        metaData: {
          publicPath: overrides.publicPath ?? 'http://localhost:3010/',
        },
        ...(overrides.omitExposes
          ? {}
          : {
              exposes: {
                './lifecycle': { entries: [overrides.entryId ?? VALID_ENTRY_ID], module: 'assets/lifecycle.js', css: [] },
              },
            }),
        units: [],
        lists: { './lifecycle': { units: [], ownChunks: [] } },
        ...(overrides.manifestExtras ?? {}),
      },
      ...(overrides.labelDictionaries !== undefined && { labelDictionaries: overrides.labelDictionaries }),
      ...(overrides.omitEntries
        ? {}
        : {
            entries: overrides.emptyCollections
              ? []
              : [
                  {
                    id: overrides.entryId ?? VALID_ENTRY_ID,
                    requiredProperties: [],
                    actions: [],
                    domainActions: [],
                  },
                ],
          }),
      ...(overrides.omitExtensions
        ? {}
        : {
            extensions: overrides.emptyCollections
              ? []
              : [
                  {
                    id: overrides.extensionId ?? VALID_EXTENSION_ID,
                    domain: SCREEN_DOMAIN,
                    entry: overrides.entryId ?? VALID_ENTRY_ID,
                  },
                ],
          }),
    }),
    'utf-8',
  );
}

/** The parts of the built manifest a case bends into another shape. */
interface BuiltManifest {
  manifest: Record<string, unknown>;
  domains?: unknown;
  entries: Array<Record<string, unknown>>;
  extensions: Array<Record<string, unknown>>;
}

/** Edits the manifest `mfePackageWithIds` wrote. */
function editBuiltManifest(edit: (built: BuiltManifest) => void): void {
  const path = join(mfePackagesDir, PACKAGE_NAME, MFE_MANIFEST_PATH);
  const built = JSON.parse(readFileSync(path, 'utf-8')) as BuiltManifest;
  edit(built);
  writeFileSync(path, JSON.stringify(built), 'utf-8');
}

function generate(baseUrl: string | null = null): void {
  publishPackages({
    mfePackagesDir,
    mfeManifestPath: MFE_MANIFEST_PATH,
    target: { mode: 'dev', publicDir: join(workspace, 'public'), baseUrl, previewPorts: new Map() },
  });
}

interface PackageListRecord {
  entries: Array<Record<string, unknown>>;
  manifestUrl: string;
  labelDictionaries?: unknown[];
}

/** The package list the run wrote. */
function readPackageList(): PackageListRecord[] {
  return JSON.parse(readFileSync(outputFile, 'utf-8')) as PackageListRecord[];
}

/** The bare manifest the run wrote for the fixture package, at the address its record names. */
function readServedManifest(): Record<string, unknown> & { metaData: { publicPath: string } } {
  const [record] = readPackageList();
  return JSON.parse(readFileSync(join(workspace, 'public', record.manifestUrl), 'utf-8')) as never;
}

function writeDictionary(contents: unknown = {
  type: 'gts.frontx.i18n.dict.screen_labels.v1~',
  language: 'en',
  labels: [{ extension: VALID_EXTENSION_ID, label: 'Home' }],
}): void {
  const labelsDir = join(mfePackagesDir, PACKAGE_NAME, 'public', 'labels');
  mkdirSync(labelsDir, { recursive: true });
  writeFileSync(join(labelsDir, 'en.json'), typeof contents === 'string' ? contents : JSON.stringify(contents));
}

/**
 * The refusal message, so a case can read it rather than match a pattern
 * against it. A publish step that wrote a package list instead fails here with what
 * it did, not with an unmatched pattern.
 */
function messageFromRefusal(): string {
  try {
    generate();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('publishPackages wrote a package list where the case expected a refusal');
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'frontx-mfe-gts-ids-'));
  mfePackagesDir = join(workspace, 'src-app', 'mfe_packages');
  outputFile = join(workspace, 'public', 'generated-packages.json');
  mkdirSync(mfePackagesDir, { recursive: true });
  mkdirSync(join(workspace, 'public'), { recursive: true });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

describe('publishPackages - GTS identifier validation', () => {
  it('records each declared label dictionary as a language and the address where its file is served, with no file key', () => {
    mfePackageWithIds({ labelDictionaries: [{ language: 'en', file: 'labels/en.json' }] });
    writeDictionary();

    generate();

    // Development: the file is served by the package's preview server, at its publicPath.
    expect(readPackageList()[0].labelDictionaries).toEqual([
      { language: 'en', url: 'http://localhost:3010/labels/en.json' },
    ]);
  });

  it('refuses a label dictionary of a package whose publicPath is not an absolute address, naming the package and the file', () => {
    mfePackageWithIds({ labelDictionaries: [{ language: 'en', file: 'labels/en.json' }], publicPath: '/billing/' });
    writeDictionary();

    expect(messageFromRefusal()).toMatch(/\[billing-mfe\] its label dictionary labels\/en\.json .* "\/billing\/" is not an absolute URL/);
  });

  it('accepts an empty label dictionary declaration without a public directory', () => {
    mfePackageWithIds({ labelDictionaries: [] });

    generate();

    expect(readPackageList()[0].labelDictionaries).toEqual([]);
  });

  it.each([
    ['non-array declaration', 'labels/en.json', 'must be an array'],
    ['non-object item', [null], 'must be an object'],
    ['non-string language', [{ language: 12, file: 'labels/en.json' }], 'requires only string language and file'],
    ['non-string file', [{ language: 'en', file: 12 }], 'requires only string language and file'],
    ['extra item field', [{ language: 'en', file: 'labels/en.json', id: 'extra' }], 'requires only string language and file'],
    ['unsupported language', [{ language: 'xx', file: 'labels/en.json' }], 'unsupported language'],
    ['repeated language', [{ language: 'en', file: 'labels/en.json' }, { language: 'en', file: 'labels/en.json' }], 'repeats language'],
    ['missing file', [{ language: 'en', file: 'labels/missing.json' }], 'file not found'],
  ])('refuses %s in label dictionaries', (_name, declared, message) => {
    mfePackageWithIds({ labelDictionaries: declared });
    writeDictionary();

    expect(messageFromRefusal()).toContain(message);
    expect(existsSync(outputFile)).toBe(false);
  });

  it.each(['https://example.com/en.json', '/labels/en.json', '//example.com/en.json', '../en.json', 'labels/../en.json', 'labels\\en.json', 'labels/%2e%2e/x.json', 'labels/en.json?x'])('refuses dictionary path %s outside public', (file) => {
    mfePackageWithIds({ labelDictionaries: [{ language: 'en', file }] });
    writeDictionary();

    expect(messageFromRefusal()).toContain('relative path inside public/');
    expect(existsSync(outputFile)).toBe(false);
  });

  it('refuses a public directory linked outside the package', () => {
    mfePackageWithIds({ labelDictionaries: [{ language: 'en', file: 'labels/en.json' }] });
    const external = join(workspace, 'external');
    mkdirSync(external);
    symlinkSync(external, join(mfePackagesDir, PACKAGE_NAME, 'public'), 'junction');

    expect(messageFromRefusal()).toContain('public/ must be inside the package');
    expect(existsSync(outputFile)).toBe(false);
  });

  it('refuses a declaration when the package has no public directory', () => {
    mfePackageWithIds({ labelDictionaries: [{ language: 'en', file: 'labels/en.json' }] });

    expect(messageFromRefusal()).toContain('public/ directory, which is missing');
    expect(existsSync(outputFile)).toBe(false);
  });

  it('refuses a declared file that is a directory', () => {
    mfePackageWithIds({ labelDictionaries: [{ language: 'en', file: 'labels' }] });
    writeDictionary();

    expect(messageFromRefusal()).toContain('file not found under public/: labels');
    expect(existsSync(outputFile)).toBe(false);
  });

  it.each([
    ['invalid JSON', '{', 'not valid JSON'],
    ['wrong type', { type: 'wrong', language: 'en', labels: [] }, 'wrong type'],
    ['wrong language', { type: 'gts.frontx.i18n.dict.screen_labels.v1~', language: 'fr', labels: [] }, 'language does not match en'],
    ['missing labels', { type: 'gts.frontx.i18n.dict.screen_labels.v1~', language: 'en' }, 'labels must be an array'],
    ['non-object label', { type: 'gts.frontx.i18n.dict.screen_labels.v1~', language: 'en', labels: ['Home'] }, 'labels[0] must be an object'],
    ['non-string extension', { type: 'gts.frontx.i18n.dict.screen_labels.v1~', language: 'en', labels: [{ extension: 12, label: 'Home' }] }, 'labels[0].extension must be a string'],
    ['missing label', { type: 'gts.frontx.i18n.dict.screen_labels.v1~', language: 'en', labels: [{ extension: VALID_EXTENSION_ID }] }, 'labels[0].label must be a non-empty string'],
    ['empty label', { type: 'gts.frontx.i18n.dict.screen_labels.v1~', language: 'en', labels: [{ extension: VALID_EXTENSION_ID, label: '' }] }, 'labels[0].label must be a non-empty string'],
    ['foreign extension', { type: 'gts.frontx.i18n.dict.screen_labels.v1~', language: 'en', labels: [{ extension: `${EXTENSION_TYPE}~fixture.other.screens.home.v1`, label: 'Other' }] }, 'not owned'],
    ['repeated extension', { type: 'gts.frontx.i18n.dict.screen_labels.v1~', language: 'en', labels: [{ extension: VALID_EXTENSION_ID, label: 'Home' }, { extension: VALID_EXTENSION_ID, label: 'Start' }] }, 'labels[1] repeats extension'],
  ])('refuses dictionary file with %s', (_name, contents, message) => {
    mfePackageWithIds({ labelDictionaries: [{ language: 'en', file: 'labels/en.json' }] });
    writeDictionary(contents);

    expect(messageFromRefusal()).toContain(message);
    expect(existsSync(outputFile)).toBe(false);
  });

  it('refuses a dictionary label for an owned extension that is not a screen', () => {
    const widgetId = 'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.widget.v1~fixture.billing.widgets.card.v1';
    mfePackageWithIds({ extensionId: widgetId, labelDictionaries: [{ language: 'en', file: 'labels/en.json' }] });
    writeDictionary({ type: 'gts.frontx.i18n.dict.screen_labels.v1~', language: 'en', labels: [{ extension: widgetId, label: 'Card' }] });

    expect(messageFromRefusal()).toContain('labels[0].extension is not a screen extension');
    expect(existsSync(outputFile)).toBe(false);
  });

  it('refuses the run when an extension id carries a segment one dot-token short of five', () => {
    mfePackageWithIds({ extensionId: FOUR_TOKEN_EXTENSION_ID });

    expect(messageFromRefusal()).toContain(`extensions[0].id: "${FOUR_TOKEN_EXTENSION_ID}"`);
  });

  it('names the mfe.json to edit and teaches the grammar with an id that parses', () => {
    mfePackageWithIds({ extensionId: FOUR_TOKEN_EXTENSION_ID });

    const message = messageFromRefusal();

    expect(message).toContain(join(mfePackagesDir, PACKAGE_NAME, 'mfe.json'));
    expect(message).toContain('gts.vendor.package.namespace.type.vN');
  });

  it('offers an example the parser actually accepts, since the refusal is what teaches the shape', () => {
    mfePackageWithIds({ extensionId: FOUR_TOKEN_EXTENSION_ID });

    // Pull the example out of the message and put it back through GTS. Writing
    // the shape by hand is how the previous wording came to describe five
    // dot-tokens for a leading segment that needs the `gts.` prefix on top of
    // them, so the case reads the parser rather than a second hand-written rule.
    const example = messageFromRefusal().match(/For example: (\S+)/)?.[1];

    expect(example).toBeDefined();
    expect(Gts.validateGtsID(example as string).ok).toBe(true);
  });

  it('refuses a manifest carrying no extensions array, rather than writing a package list without one', () => {
    // The dangerous half: with every id valid, an absent `extensions` used to
    // pass validation and reach the package list with the key silently dropped by
    // JSON.stringify. That is a green build and an empty navigation menu, which
    // is the failure the id gate exists to prevent, reached another way.
    mfePackageWithIds({ omitExtensions: true });

    const message = messageFromRefusal();

    expect(message).toContain("carries no 'extensions' array");
    expect(existsSync(outputFile)).toBe(false);
  });

  it('refuses a manifest carrying no entries array, naming the package instead of dying inside buildEntries', () => {
    // The loud half, but loud in the wrong voice: `buildEntries` died on
    // `Cannot read properties of undefined (reading 'map')`, a stack pointing at
    // the generator rather than at the package to rebuild.
    mfePackageWithIds({ omitEntries: true });

    const message = messageFromRefusal();

    expect(message).toContain("carries no 'entries' array");
    expect(message).not.toContain('reading \'map\'');
  });

  it('names both collections when both are absent', () => {
    mfePackageWithIds({ omitEntries: true, omitExtensions: true });

    expect(messageFromRefusal()).toContain("carries no 'entries' and 'extensions' arrays");
  });

  it('accepts empty collections, which is what an MFE contributing nothing writes', () => {
    mfePackageWithIds({ emptyCollections: true });

    expect(() => generate()).not.toThrow();
    expect(existsSync(outputFile)).toBe(true);
  });

  it('writes no package list when an id is refused', () => {
    mfePackageWithIds({ extensionId: FOUR_TOKEN_EXTENSION_ID });

    expect(() => generate()).toThrow();
    expect(existsSync(outputFile)).toBe(false);
  });

  it('removes the package list an earlier good run left behind, and still names the offending id', () => {
    writeFileSync(outputFile, EARLIER_GOOD_PACKAGE_LIST, 'utf-8');
    mfePackageWithIds({ extensionId: FOUR_TOKEN_EXTENSION_ID });

    const message = messageFromRefusal();

    // The case the clean-tree assertion above cannot make: the file outlives the
    // run that wrote it, so a refusal has to unlink it rather than merely skip
    // writing. Left in place, the host mounts the last good manifest at bootstrap
    // and the failed generation leaves no visible trace.
    expect(existsSync(outputFile)).toBe(false);
    expect(message).toContain(FOUR_TOKEN_EXTENSION_ID);
  });

  it('removes the package list when a package fails for a reason other than its ids', () => {
    writeFileSync(outputFile, EARLIER_GOOD_PACKAGE_LIST, 'utf-8');
    // An unbuilt package: discovery accepts it on `mfe.json` alone, and the read
    // of its enriched manifest is what fails. Pins that the removal is scoped to
    // the generation run rather than to the id gate.
    mkdirSync(join(mfePackagesDir, PACKAGE_NAME), { recursive: true });
    writeFileSync(join(mfePackagesDir, PACKAGE_NAME, 'mfe.json'), '{ "extensions": [] }', 'utf-8');

    expect(() => generate()).toThrow(/not found/);
    expect(existsSync(outputFile)).toBe(false);
  });

  it('removes the package list when the packages directory cannot be read at all', () => {
    writeFileSync(outputFile, EARLIER_GOOD_PACKAGE_LIST, 'utf-8');
    // A file where the packages directory belongs: `existsSync` is satisfied, so
    // the run reaches `readdirSync` and dies there. Discovery failing is the one
    // way to fail that runs before any package is processed, so it is the case
    // that pins the guard around discovery rather than only around the packages.
    rmSync(mfePackagesDir, { recursive: true, force: true });
    writeFileSync(mfePackagesDir, 'not a directory', 'utf-8');

    expect(() => generate()).toThrow();
    expect(existsSync(outputFile)).toBe(false);
  });

  it('reports every invalid id in the package rather than stopping at the first', () => {
    mfePackageWithIds({
      manifestId: `${MANIFEST_TYPE}~fixture.billing.manifest.v1`,
      extensionId: FOUR_TOKEN_EXTENSION_ID,
    });

    expect(messageFromRefusal()).toContain('2 invalid GTS identifier(s)');
  });

  it('names every id field of the manifest that does not parse, in manifest order', () => {
    mfePackageWithIds({});
    const listFields = (names: string[]) => Object.fromEntries(names.map((name) => [name, [`bad ${name}`]]));
    editBuiltManifest((built) => {
      built.manifest.id = 'bad manifest';
      built.manifest.exposes = { './lifecycle': { entries: ['bad exposed'], module: 'assets/lifecycle.js' } };
      built.domains = [
        {
          id: 'bad domain',
          ...listFields(['extensionsLifecycleStages', 'lifecycleStages', 'extensionsActions', 'actions', 'sharedProperties']),
        },
      ];
      built.entries = [
        { id: 'bad entry', ...listFields(['domainActions', 'actions', 'optionalProperties', 'requiredProperties']) },
      ];
      built.extensions = [{ id: 'bad extension', domain: 'bad extension domain', entry: 'bad extension entry' }];
    });

    expect(messageFromRefusal().match(/^ {2}- .*$/gm)).toEqual([
      '  - manifest.id: "bad manifest"',
      '  - manifest.exposes[./lifecycle].entries[0]: "bad exposed"',
      '  - domains[0].id: "bad domain"',
      '  - domains[0].sharedProperties[0]: "bad sharedProperties"',
      '  - domains[0].actions[0]: "bad actions"',
      '  - domains[0].extensionsActions[0]: "bad extensionsActions"',
      '  - domains[0].lifecycleStages[0]: "bad lifecycleStages"',
      '  - domains[0].extensionsLifecycleStages[0]: "bad extensionsLifecycleStages"',
      '  - entries[0].id: "bad entry"',
      '  - entries[0].requiredProperties[0]: "bad requiredProperties"',
      '  - entries[0].optionalProperties[0]: "bad optionalProperties"',
      '  - entries[0].actions[0]: "bad actions"',
      '  - entries[0].domainActions[0]: "bad domainActions"',
      '  - extensions[0].id: "bad extension"',
      '  - extensions[0].domain: "bad extension domain"',
      '  - extensions[0].entry: "bad extension entry"',
    ]);
  });

  // Each of these holds no invalid id string, so a reader that passes over what
  // it does not recognise would publish the package.
  const malformed: Array<[what: string, edit: (built: BuiltManifest) => void]> = [
    ['an entry without an id', (built) => { delete built.entries[0].id; }],
    ['an extension id that is a number', (built) => { built.extensions[0].id = 5; }],
    ['an action list that is one valid id instead of an array', (built) => { built.entries[0].actions = VALID_ENTRY_ID; }],
    ['an entry that is null', (built) => { built.entries.push(null as never); }],
    ['an extension that is null', (built) => { built.extensions.push(null as never); }],
    ['a domains value that is an object', (built) => { built.domains = {}; }],
    ['a domain that is null', (built) => { built.domains = [null]; }],
    ['an expose that is null', (built) => { built.manifest.exposes = { './lifecycle': null }; }],
    ['an expose that lists the ids itself, as the source mfe.json does', (built) => {
      built.manifest.exposes = { './lifecycle': [VALID_ENTRY_ID] };
    }],
  ];
  for (const [what, edit] of malformed) {
    // The gate is called on its own: a later publish step may fail on the same
    // manifest for its own reasons, which would pass for a refusal.
    it(`refuses ${what} in the id gate itself`, () => {
      const packagePath = join(mfePackagesDir, PACKAGE_NAME);
      const manifestPath = join(packagePath, MFE_MANIFEST_PATH);
      const checkIds = (): void =>
        assertGtsIdsAreValid(JSON.parse(readFileSync(manifestPath, 'utf-8')), packagePath, PACKAGE_NAME, manifestPath);
      mfePackageWithIds({});
      expect(checkIds).not.toThrow();

      editBuiltManifest(edit);

      expect(checkIds).toThrow();
    });
  }

  it('writes nothing when an entry has no id', () => {
    mfePackageWithIds({});
    editBuiltManifest((built) => { delete built.entries[0].id; });

    expect(() => generate()).toThrow();
    expect(existsSync(outputFile)).toBe(false);
    expect(existsSync(join(workspace, 'public', 'mfe'))).toBe(false);
  });

  it('accepts an id carrying the optional minor version, which a five-token-exact rule would reject', () => {
    mfePackageWithIds({ manifestId: `${MANIFEST_TYPE}~fixture.billing.mfe.manifest.v1.2` });

    expect(() => generate()).not.toThrow();
  });

  it('writes the package list when every id parses', () => {
    mfePackageWithIds({});

    generate();

    expect(existsSync(outputFile)).toBe(true);
  });
});

describe('publishPackages - package list and bare manifest (development)', () => {
  it('writes a record that addresses its manifest and carries none, and serves the bare manifest there', () => {
    mfePackageWithIds({});

    generate();

    const [record] = readPackageList();
    expect(Object.keys(record).sort()).toEqual(['entries', 'extensions', 'manifestUrl']);
    expect(record.manifestUrl).toMatch(new RegExp(`^mfe/${PACKAGE_NAME}/mfe-manifest\\.[0-9a-f]{8}\\.json$`));
    const served = readServedManifest();
    expect(Object.keys(served).sort()).toEqual(['exposes', 'id', 'lists', 'metaData', 'units']);
    expect(served.id).toBe(VALID_MANIFEST_ID);
    expect(served.metaData.publicPath).toBe('http://localhost:3010/');
  });

  it('refuses a manifest id two packages declare, naming both, before writing anything', () => {
    mfePackageWithIds({});
    cpSync(join(mfePackagesDir, PACKAGE_NAME), join(mfePackagesDir, 'billing-copy-mfe'), { recursive: true });

    expect(messageFromRefusal()).toMatch(
      /declared by more than one package: (billing-mfe, billing-copy-mfe|billing-copy-mfe, billing-mfe)/,
    );
    expect(existsSync(outputFile)).toBe(false);
    expect(existsSync(join(workspace, 'public', 'mfe'))).toBe(false);
  });
});

describe('publishPackages - fetch-list manifest fields', () => {
  it('carries the unit table and the per-expose lists into the served manifest unchanged', () => {
    const units = [
      { location: 'react@19.2.4/index.0123abcd.js', contentHash: 'a'.repeat(64), answers: ['react'], imports: [] },
    ];
    const lists = {
      './lifecycle': { units: ['a'.repeat(64)], ownChunks: ['assets/own.js'] },
    };
    mfePackageWithIds({ manifestExtras: { units, lists } });

    generate();

    const manifest = readServedManifest();
    expect(manifest.units).toEqual(units);
    expect(manifest.lists).toEqual(lists);
    // An entry is a pure GTS entity: nothing in it binds it to a manifest or a module.
    expect(Object.keys(readPackageList()[0].entries[0]).sort()).toEqual(['actions', 'domainActions', 'id', 'requiredProperties']);
  });

  it('writes the expose records the build composed, entries first', () => {
    mfePackageWithIds({});

    generate();

    expect(readServedManifest().exposes).toEqual({
      './lifecycle': { entries: [VALID_ENTRY_ID], module: 'assets/lifecycle.js', css: [] },
    });
  });

  it('refuses a manifest that carries no exposes, as an older producer wrote it', () => {
    mfePackageWithIds({ omitExposes: true });

    expect(() => generate()).toThrow(/carries no 'exposes'/);
  });

  it('refuses an invalid entry id named by an expose record', () => {
    mfePackageWithIds({ manifestExtras: { exposes: { './lifecycle': { entries: ['not-a-gts-id'], module: 'a.js' } } } });

    expect(() => generate()).toThrow(/manifest\.exposes\[\.\/lifecycle\]\.entries\[0\]/);
  });

  it('carries only the closed manifest fields into the served manifest', () => {
    mfePackageWithIds({
      manifestExtras: { entryRoots: { './lifecycle': [] }, lazyChunkRoots: {}, shared: [] },
    });

    generate();

    expect(Object.keys(readServedManifest()).sort()).toEqual(['exposes', 'id', 'lists', 'metaData', 'units']);
  });

  describe('publicPath when the build wrote the "auto" placeholder', () => {
    const publicPathOf = (): string => readServedManifest().metaData.publicPath;

    it("addresses the package at the origin of its authored mfe.json remoteEntry", () => {
      mfePackageWithIds({ publicPath: 'auto', authoredRemoteEntry: 'http://localhost:3010/assets/remoteEntry.js' });
      generate();
      expect(publicPathOf()).toBe('http://localhost:3010/');
    });

    it('lets --base-url override it', () => {
      mfePackageWithIds({ publicPath: 'auto', authoredRemoteEntry: 'http://localhost:3010/assets/remoteEntry.js' });
      generate('http://localhost:4999');
      expect(publicPathOf()).toBe('http://localhost:4999/');
    });

    it('never writes the served manifest a remoteEntry', () => {
      mfePackageWithIds({ publicPath: 'auto', authoredRemoteEntry: 'http://localhost:3010/assets/remoteEntry.js' });
      generate();
      expect('remoteEntry' in readServedManifest()).toBe(false);
    });
  });
});
