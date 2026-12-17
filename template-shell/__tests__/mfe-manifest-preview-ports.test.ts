/**
 * Tests for the per-package preview port override of the `packages:publish`
 * dev mode (`--preview-port <package>=<port>`, passed by `dev:all` only for a
 * preview it moved off a taken port).
 *
 * The override must touch nothing but the port of the moved package's
 * publicPath, and of the address of its label dictionaries: without it the
 * package list and every served manifest are byte for byte what they were
 * before the override existed, and with it every other byte stays.
 *
 * Each fixture package carries its address both in its authored `mfe.json`
 * (`manifest.remoteEntry`) and in its built `dist/mfe-manifest.json`, with the
 * built publicPath left at Module Federation's "auto" placeholder, as the
 * template's own packages build today. The address then comes from the
 * remoteEntry origin, whichever of the two files the publish step reads it from.
 * The block for a package without an authored address is the exception: those
 * fixtures carry no `manifest.remoteEntry`, and the address comes from the
 * `--port` the package's own `preview` (or `dev`) script declares.
 *
 * The fixture is laid out as a project (`src-app/mfe_packages/<name>`,
 * `public/`), so the same packages also serve the cases that run the real
 * script with its command line, as `dev:all` does.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { publishPackages } from '../scripts/publish-packages';

const MFE_MANIFEST_PATH = 'dist/mfe-manifest.json';
const SHELL_DIR = resolve(__dirname, '..');
const TSX_LOADER = pathToFileURL(join(SHELL_DIR, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;

let workspace: string;
let mfePackagesDir: string;
let publicDir: string;
let outputFile: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'mfe-preview-ports-'));
  mfePackagesDir = join(workspace, 'src-app', 'mfe_packages');
  publicDir = join(workspace, 'public');
  outputFile = join(publicDir, 'generated-packages.json');
  mkdirSync(mfePackagesDir, { recursive: true });
  mkdirSync(join(workspace, 'public'));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(workspace, { recursive: true, force: true });
});

/**
 * One built package addressed at `remoteEntry`, named `<token>` (by default
 * `<name>`) in every id, whose built manifest names `publicPath` (by default
 * the build's "auto"), and whose `package.json` carries `scripts` when given
 * (by default none is written).
 */
function builtPackage(
  name: string,
  remoteEntry: string | undefined,
  token = name.replace(/-/g, '_'),
  publicPath = 'auto',
  scripts?: Record<string, string>,
): void {
  const packagePath = join(mfePackagesDir, name);
  mkdirSync(join(packagePath, 'dist'), { recursive: true });
  if (scripts !== undefined) {
    writeFileSync(join(packagePath, 'package.json'), JSON.stringify({ scripts }));
  }
  const manifestId = `gts.frontx.mfes.mfe.mf_manifest.v1~fixture.${token}.mfe.manifest.v1`;
  const entryId = `gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~fixture.${token}.mfe.home.v1`;
  writeFileSync(
    join(packagePath, 'mfe.json'),
    JSON.stringify({ manifest: { id: manifestId, ...(remoteEntry !== undefined && { remoteEntry }) } }),
  );
  writeFileSync(
    join(packagePath, MFE_MANIFEST_PATH),
    JSON.stringify({
      manifest: {
        id: manifestId,
        name,
        ...(remoteEntry !== undefined && { remoteEntry }),
        metaData: {
          name,
          type: 'app',
          buildInfo: { buildVersion: '0', buildName: name },
          remoteEntry: { name: 'remoteEntry.js', path: 'assets', type: 'module' },
          globalName: name,
          publicPath,
        },
        exposes: { './lifecycle': { entries: [entryId], module: 'assets/lifecycle.js', css: [] } },
        units: [],
        lists: { './lifecycle': { units: [], ownChunks: [] } },
      },
      entries: [
        {
          id: entryId,
          requiredProperties: [],
          actions: [],
          domainActions: [],
        },
      ],
      extensions: [
        {
          id: `gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~fixture.${token}.screens.home.v1`,
          domain: 'gts.frontx.mfes.ext.domain.v1~frontx.screensets.layout.screen.v1',
          entry: entryId,
        },
      ],
    }),
  );
}

function generate(previewPorts?: ReadonlyMap<string, number>): string {
  publishPackages({
    mfePackagesDir,
    mfeManifestPath: MFE_MANIFEST_PATH,
    target: { mode: 'dev', publicDir, baseUrl: null, previewPorts: previewPorts ?? new Map() },
  });
  return readOutput();
}

/** Everything the dev run wrote: the package list, then each manifest it addresses, in list order. */
function readOutput(): string {
  const list = readFileSync(outputFile, 'utf-8');
  const manifests = (JSON.parse(list) as Array<{ manifestUrl: string }>).map(({ manifestUrl }) =>
    readFileSync(join(publicDir, manifestUrl), 'utf-8'),
  );
  return [list, ...manifests].join('\n');
}

/** The `publicPath` of each package's served manifest, in package list order. */
function publicPaths(): string[] {
  return (JSON.parse(readFileSync(outputFile, 'utf-8')) as Array<{ manifestUrl: string }>).map(
    ({ manifestUrl }) =>
      (JSON.parse(readFileSync(join(publicDir, manifestUrl), 'utf-8')) as { metaData: { publicPath: string } })
        .metaData.publicPath,
  );
}

describe('the dev package list without a moved preview', () => {
  it('addresses every package at its remoteEntry origin, and an empty override changes no byte', () => {
    builtPackage('billing-mfe', 'http://localhost:3010/assets/remoteEntry.js');
    builtPackage('orders-mfe', 'http://localhost:3011/assets/remoteEntry.js');

    const plain = generate();

    expect(publicPaths()).toEqual(['http://localhost:3010/', 'http://localhost:3011/']);
    expect(generate(new Map())).toBe(plain);
  });
});

describe('the dev package list for a package without an authored address', () => {
  it('addresses a package whose preview script declares a port at that preview server', () => {
    builtPackage('billing-mfe', undefined, 'billing_mfe', 'auto', { preview: 'vite preview --port 3456' });

    generate();

    expect(publicPaths()).toEqual(['http://localhost:3456/']);
  });

  it('falls back to the port a dev script declares when there is no preview script', () => {
    builtPackage('billing-mfe', undefined, 'billing_mfe', 'auto', {
      dev: 'vite build && vite preview --port 3457',
    });

    generate();

    expect(publicPaths()).toEqual(['http://localhost:3457/']);
  });

  it('addresses a package whose authored remoteEntry does not parse at the port its preview script declares', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    builtPackage('billing-mfe', 'not a url', 'billing_mfe', 'auto', { preview: 'vite preview --port 3456' });

    generate();

    expect(publicPaths()).toEqual(['http://localhost:3456/']);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain('Cannot parse remoteEntry URL');
  });

  it('reads a port written as --port=<n>', () => {
    builtPackage('billing-mfe', undefined, 'billing_mfe', 'auto', { preview: 'vite preview --port=3456' });

    generate();

    expect(publicPaths()).toEqual(['http://localhost:3456/']);
  });

  it('keeps the "/" fallback, with a warning, for a package whose package.json does not parse', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    builtPackage('billing-mfe', undefined, 'billing_mfe', 'auto');
    writeFileSync(join(mfePackagesDir, 'billing-mfe', 'package.json'), '{ not json');

    generate();

    expect(publicPaths()).toEqual(['/']);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Cannot read the preview port'));
  });

  it('keeps the "/" fallback for a package whose scripts declare no port', () => {
    builtPackage('billing-mfe', undefined, 'billing_mfe', 'auto', { preview: 'vite preview', dev: 'vite dev' });

    generate();

    expect(publicPaths()).toEqual(['/']);
  });

  it('prefers the origin of a remoteEntry over the port a preview script declares', () => {
    builtPackage('billing-mfe', 'http://localhost:3001/assets/remoteEntry.js', 'billing_mfe', 'auto', {
      preview: 'vite preview --port 3999',
    });

    generate();

    expect(publicPaths()).toEqual(['http://localhost:3001/']);
  });
});

describe('the dev package list with a moved preview', () => {
  it('moves the port of a package addressed at the port its preview script declares', () => {
    builtPackage('billing-mfe', undefined, 'billing_mfe', 'auto', { preview: 'vite preview --port 3456' });

    generate(new Map([['billing-mfe', 51234]]));

    expect(publicPaths()).toEqual(['http://localhost:51234/']);
  });

  it('moves only the port of the named package and leaves every other byte as it was', () => {
    builtPackage('billing-mfe', 'http://localhost:3010/assets/remoteEntry.js');
    builtPackage('orders-mfe', 'http://localhost:3011/assets/remoteEntry.js');
    const plain = generate();

    const moved = generate(new Map([['orders-mfe', 51234]]));

    expect(publicPaths()).toEqual(['http://localhost:3010/', 'http://localhost:51234/']);
    // The moved package's manifest has other bytes, so its content-named address
    // differs; the hash of an unmoved package's manifest stays.
    const addressed = (output: string): string[] => output.match(/mfe-manifest\.[0-9a-f]{8}\.json/g) ?? [];
    expect(addressed(moved)[0]).toBe(addressed(plain)[0]);
    expect(addressed(moved)[1]).not.toBe(addressed(plain)[1]);
    const unhashed = (output: string): string => output.replace(/mfe-manifest\.[0-9a-f]{8}\.json/g, 'mfe-manifest.<hash>.json');
    expect(unhashed(moved.replaceAll('http://localhost:51234/', 'http://localhost:3011/'))).toBe(unhashed(plain));
  });

  it('keeps the host of the address and replaces only the port', () => {
    builtPackage('billing-mfe', 'http://127.0.0.1:3010/billing/remoteEntry.js');

    generate(new Map([['billing-mfe', 51234]]));

    expect(publicPaths()).toEqual(['http://127.0.0.1:51234/']);
  });

  it('moves the address of the package\'s label dictionaries with its port', () => {
    builtPackage('billing-mfe', 'http://localhost:3010/assets/remoteEntry.js');
    const packagePath = join(mfePackagesDir, 'billing-mfe');
    mkdirSync(join(packagePath, 'public', 'labels'), { recursive: true });
    writeFileSync(
      join(packagePath, 'public', 'labels', 'en.json'),
      JSON.stringify({
        type: 'gts.frontx.i18n.dict.screen_labels.v1~',
        language: 'en',
        labels: [
          {
            extension: 'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~fixture.billing_mfe.screens.home.v1',
            label: 'Home',
          },
        ],
      }),
    );
    const built = JSON.parse(readFileSync(join(packagePath, MFE_MANIFEST_PATH), 'utf-8')) as Record<string, unknown>;
    writeFileSync(
      join(packagePath, MFE_MANIFEST_PATH),
      JSON.stringify({ ...built, labelDictionaries: [{ language: 'en', file: 'labels/en.json' }] }),
    );

    generate(new Map([['billing-mfe', 51234]]));

    const [record] = JSON.parse(readFileSync(outputFile, 'utf-8')) as Array<{ labelDictionaries: unknown[] }>;
    expect(record.labelDictionaries).toEqual([{ language: 'en', url: 'http://localhost:51234/labels/en.json' }]);
  });

  it('refuses a moved port for a package it does not publish, and removes the package list an earlier run wrote', () => {
    builtPackage('billing-mfe', 'http://localhost:3010/assets/remoteEntry.js');
    generate();
    expect(existsSync(outputFile)).toBe(true);

    expect(() => generate(new Map([['biling-mfe', 51234]]))).toThrow(
      '--preview-port names no published MFE package: biling-mfe',
    );
    expect(existsSync(outputFile)).toBe(false);
  });

  it('refuses a moved port for a package addressed at "/", which names no port to move, and removes the earlier package list', () => {
    builtPackage('billing-mfe', undefined);
    generate();
    expect(existsSync(outputFile)).toBe(true);

    expect(() => generate(new Map([['billing-mfe', 51234]]))).toThrow(
      '[billing-mfe] --preview-port 51234 was given, but the package\'s publicPath "/" is not an absolute URL, ' +
        'so it names no port to move. Give its package.json preview script a --port, or set manifest.remoteEntry ' +
        'in its mfe.json to the address of its preview server.',
    );
    expect(existsSync(outputFile)).toBe(false);
  });

  it('refuses a moved port for a package whose built manifest names a relative publicPath, naming that field', () => {
    builtPackage('billing-mfe', 'http://localhost:3010/assets/remoteEntry.js', 'billing_mfe', '/billing/');

    expect(() => generate(new Map([['billing-mfe', 51234]]))).toThrow(
      'publicPath "/billing/" is not an absolute URL, so it names no port to move. It comes from ' +
        'metaData.publicPath in its built dist/mfe-manifest.json, which wins over manifest.remoteEntry',
    );
  });
});

describe('the publish command run with its command line', () => {
  /** The real script, run in the fixture project the way `dev:all` runs it. */
  function runPublish(...args: string[]) {
    const env = { ...process.env };
    delete env.FRONTX_INCLUDE_TEMPLATE_EXAMPLES;
    // spawnSync blocks the worker, so a stalled run is bounded here, not by the
    // test timeout. tsx's loader runs the script in this one process: the tsx
    // command would run it in a child that the kill of its parent leaves behind.
    const result = spawnSync(
      process.execPath,
      ['--import', TSX_LOADER, join(SHELL_DIR, 'scripts', 'publish-packages.ts'), ...args],
      { cwd: workspace, encoding: 'utf-8', env, timeout: 30_000, killSignal: 'SIGKILL' },
    );
    if (result.error) throw result.error;
    return result;
  }

  it('addresses the package named by --preview-port at that port', () => {
    builtPackage('billing-mfe', 'http://localhost:3010/assets/remoteEntry.js');
    builtPackage('orders-mfe', 'http://localhost:3011/assets/remoteEntry.js');

    const run = runPublish('--preview-port', 'orders-mfe=51234');

    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(publicPaths()).toEqual([
      'http://localhost:3010/',
      'http://localhost:51234/',
    ]);
  });

  it('takes the port after the last "=", so a package directory name may hold one', () => {
    builtPackage('odd=name-mfe', 'http://localhost:3010/assets/remoteEntry.js', 'odd_name_mfe');

    const run = runPublish('--preview-port', 'odd=name-mfe=51234');

    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(publicPaths()).toEqual(['http://localhost:51234/']);
  });

  it.each(['billing-mfe=0', 'billing-mfe=65536', 'billing-mfe=next', 'billing-mfe'])(
    'refuses --preview-port %s, naming the value, and removes the package list an earlier run wrote',
    (value) => {
      builtPackage('billing-mfe', 'http://localhost:3010/assets/remoteEntry.js');
      expect(runPublish().status).toBe(0);
      expect(existsSync(outputFile)).toBe(true);

      const run = runPublish('--preview-port', value);

      expect(run.status).toBe(1);
      expect(run.stderr).toContain(
        `--preview-port expects <package>=<port> with a port between 1 and 65535, got "${value}"`,
      );
      expect(existsSync(outputFile)).toBe(false);
    },
  );
});
