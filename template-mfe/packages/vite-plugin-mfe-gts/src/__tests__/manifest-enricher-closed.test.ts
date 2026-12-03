/**
 * The enriched `dist/mfe-manifest.json` is the closed served contract: the
 * manifest carries exactly `id`, `exposes`, `metaData`, `units` and `lists`
 * (`units` and `lists` always present, one `lists[K]` per expose) — none of
 * `shared`, `remoteEntry`, `name`, `buildInfo`, `type` or `globalName` —
 * each `exposes[K]` is exactly `{ entries, module, css }` written from the
 * `mfe.json` `exposes` build config, entries stay pure GTS entities, and the
 * type system's closed `mf_manifest` / `entry_mf` schemas accept it.
 */

import { describe, expect, it } from 'vitest';
import { GtsEntityValidator } from '../GtsEntityValidator';
import { MfeManifestEnricher } from '../MfeManifestEnricher';
import type { FederationManifest, MfeJson } from '../types';

const MANIFEST_ID =
  'gts.frontx.mfes.mfe.mf_manifest.v1~acme.demo.mfe.manifest.v1';
const ENTRY_ID =
  'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~acme.demo.mfe.entry.v1';
const ENTRY_B_ID =
  'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~acme.demo.mfe.entry_b.v1';

const mfeJson = (): MfeJson => ({
  manifest: { id: MANIFEST_ID },
  exposes: { './lifecycle': [ENTRY_ID] },
  entries: [
    {
      id: ENTRY_ID,
      requiredProperties: [],
      actions: [],
      domainActions: [],
    },
  ],
});

const federation = (withCssAsync: boolean): FederationManifest => ({
  id: 'demo',
  name: 'demo',
  metaData: {
    name: 'demo',
    type: 'app',
    buildInfo: { buildVersion: '1.0.0', buildName: 'demo' },
    remoteEntry: { name: 'remoteEntry.js', path: '', type: 'module' },
    globalName: 'demo',
    publicPath: 'http://localhost:3001/',
  },
  shared: [],
  remotes: [],
  exposes: [
    {
      id: 'demo:lifecycle',
      name: 'lifecycle',
      path: './lifecycle',
      assets: {
        js: { sync: ['assets/lifecycle.js'], async: ['assets/lazy.js'] },
        css: {
          sync: ['assets/lifecycle.css'],
          ...(withCssAsync ? { async: ['assets/lazy.css'] } : {}),
        } as { sync: string[]; async: string[] },
      },
    },
  ],
});

function enrich(withCssAsync = true) {
  return new MfeManifestEnricher().enrich(
    mfeJson(),
    federation(withCssAsync),
    {
      sharedBase: './shared/',
      units: [
        {
          location: 'react@19.2.4/index.js',
          contentHash: 'a'.repeat(64),
          answers: ['react'],
          imports: [],
        },
      ],
      lists: {
        './lifecycle': { units: ['a'.repeat(64)], ownChunks: ['assets/own.js'] },
      },
    }
  );
}

describe('MfeManifestEnricher closed output', () => {
  it('emits exactly id, exposes, metaData, units and lists', () => {
    const { manifest } = enrich();
    expect(Object.keys(manifest).sort()).toEqual(
      ['exposes', 'id', 'lists', 'metaData', 'units'].sort()
    );
    expect(manifest.metaData).toEqual({
      publicPath: 'http://localhost:3001/',
      sharedBase: './shared/',
    });
  });

  it('carries none of shared, remoteEntry, name, buildInfo, type or globalName', () => {
    const { manifest } = enrich();
    for (const field of ['shared', 'remoteEntry', 'name', 'buildInfo', 'type', 'globalName']) {
      expect(field in manifest).toBe(false);
      expect(field in manifest.metaData).toBe(false);
    }
  });

  it('writes exposes[K] as exactly entries, module and css from the mfe.json exposes config', () => {
    const { manifest } = enrich();
    expect(Object.keys(manifest.exposes)).toEqual(['./lifecycle']);
    const expose = manifest.exposes['./lifecycle']!;
    expect(Object.keys(expose).sort()).toEqual(['css', 'entries', 'module']);
    expect(expose).toEqual({
      entries: [ENTRY_ID],
      module: 'assets/lifecycle.js',
      css: ['assets/lifecycle.css', 'assets/lazy.css'],
    });
  });

  it('writes an empty css when the expose has no stylesheet', () => {
    const fed = federation(false);
    fed.exposes[0]!.assets.css = { sync: [], async: [] };
    const { manifest } = new MfeManifestEnricher().enrich(mfeJson(), fed, {
      lists: { './lifecycle': { units: [], ownChunks: [] } },
    });
    expect(manifest.exposes['./lifecycle']!.css).toEqual([]);
  });

  it('writes units and lists always, one list per expose', () => {
    const { manifest } = new MfeManifestEnricher().enrich(
      mfeJson(),
      federation(true),
      { lists: { './lifecycle': { units: [], ownChunks: [] } } }
    );
    expect(manifest.units).toEqual([]);
    expect(Object.keys(manifest.lists)).toEqual(['./lifecycle']);
  });

  it('keeps entries pure GTS entities, with no manifest, exposedModule or exposeAssets', () => {
    const { entries } = enrich();
    expect(entries).toHaveLength(1);
    for (const field of ['manifest', 'exposedModule', 'exposeAssets']) {
      expect(field in entries[0]!).toBe(false);
    }
  });

  it('consumes the exposes build config: the served file carries it only inside the manifest', () => {
    expect('exposes' in enrich()).toBe(false);
  });

  it('is accepted by the closed gts-plugin manifest and entry schemas', () => {
    const enriched = enrich();
    expect(() =>
      new GtsEntityValidator().assertValid({
        manifest: enriched.manifest,
        entries: enriched.entries,
      })
    ).not.toThrow();
  });

  it('fails the build when an expose lists an entry mfe.json does not declare', () => {
    const json = mfeJson();
    json.exposes = { './lifecycle': [ENTRY_ID, ENTRY_B_ID] };
    expect(() => new MfeManifestEnricher().enrich(json, federation(true), {
      lists: { './lifecycle': { units: [], ownChunks: [] } },
    })).toThrow(/exposes "\.\/lifecycle" names entry .*entry_b.* no such entry/);
  });

  it('fails the build when a declared entry is bound by no expose', () => {
    const json = mfeJson();
    json.entries.push({ id: ENTRY_B_ID });
    expect(() => new MfeManifestEnricher().enrich(json, federation(true), {
      lists: { './lifecycle': { units: [], ownChunks: [] } },
    })).toThrow(/entry .*entry_b.* is bound by no expose/);
  });

  it('fails the build when one entry sits under two exposes', () => {
    const json = mfeJson();
    json.exposes = { './lifecycle': [ENTRY_ID], './other': [ENTRY_ID] };
    expect(() => new MfeManifestEnricher().enrich(json, federation(true))).toThrow(
      /entry .*entry\.v1.* is bound by more than one expose/
    );
  });

  it('fails the build when mfe.json declares no exposes config', () => {
    const json = mfeJson();
    delete json.exposes;
    expect(() => new MfeManifestEnricher().enrich(json, federation(true))).toThrow(
      /mfe\.json declares no "exposes"/
    );
  });

  it('fails the build when an exposed module has no federation expose', () => {
    const json = mfeJson();
    json.exposes = { './missing': [ENTRY_ID] };
    expect(() => new MfeManifestEnricher().enrich(json, federation(true))).toThrow(
      /No expose in mf-manifest\.json matches exposed module "\.\/missing"/
    );
  });

  it('fails the build when an expose has no fetch list', () => {
    expect(() => new MfeManifestEnricher().enrich(mfeJson(), federation(true), {
      lists: {},
    })).toThrow(/expose "\.\/lifecycle" has no fetch list/);
  });

  it('is rejected by the type system when an unlisted shared[] field is added', () => {
    const enriched = enrich();
    expect(() =>
      new GtsEntityValidator().assertValid({
        manifest: {
          ...enriched.manifest,
          shared: [{ name: 'react', version: '19.2.4', chunkPath: 'shared/react.js', graphFile: 'x' }],
        },
        entries: enriched.entries,
      })
    ).toThrow(/rejected by the type system/);
  });

  it('is rejected by the type system when an unlisted entry field is added', () => {
    const enriched = enrich();
    expect(() =>
      new GtsEntityValidator().assertValid({
        manifest: enriched.manifest,
        entries: [{ ...enriched.entries[0]!, extra: true }],
      })
    ).toThrow(/rejected by the type system/);
  });

  it('is rejected by the type system when an expose carries a field outside entries, module and css', () => {
    const enriched = enrich();
    expect(() =>
      new GtsEntityValidator().assertValid({
        manifest: {
          ...enriched.manifest,
          exposes: { './lifecycle': { ...enriched.manifest.exposes['./lifecycle']!, name: 'x' } },
        },
        entries: enriched.entries,
      })
    ).toThrow(/rejected by the type system/);
  });

  it('is rejected by the type system when an unlisted manifest field is added', () => {
    const enriched = enrich();
    expect(() =>
      new GtsEntityValidator().assertValid({
        manifest: { ...enriched.manifest, extra: 'demo' },
        entries: enriched.entries,
      })
    ).toThrow(/rejected by the type system/);
  });
});
