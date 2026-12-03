/**
 * `MfeManifestEnricher` — merges the package's `mfe.json` with the
 * federation `mf-manifest.json` into `dist/mfe-manifest.json`: the closed
 * served manifest, exactly `id`, `exposes`, `metaData{publicPath,
 * sharedBase?}`, `units` and `lists` — the last two always present, shared
 * code described by them alone — and the entries, which stay pure GTS
 * entities. Each `exposes[K]` is `{ entries, module, css }`: `entries` from
 * the `exposes` build config of `mfe.json`, `module` the expose's entry
 * chunk, `css` its stylesheets. No `shared`, `remoteEntry`, `name`,
 * `buildInfo`, `type` or `globalName` is written.
 */

import type { SharedDepFetchList, SharedDepUnit } from '@gears-frontx/mfes/unit-format';
import type { MfManifest } from '@gears-frontx/mfes';

/** One `exposes[K]` record (the package root does not export its own name). */
type MfManifestExpose = MfManifest['exposes'][string];
import type {
  EnrichedMfeJson,
  FederationExpose,
  FederationManifest,
  MfeJson,
} from './types';

export class MfeManifestEnricher {
  enrich(
    mfeJson: MfeJson,
    mfManifest: FederationManifest,
    options?: {
      /** Shared-file base written into metaData (`'./<sharedOutDir>/'`). */
      sharedBase?: string;
      /** The unit table the plugin composed (absent means none). */
      units?: readonly SharedDepUnit[];
      /** Per-expose fetch lists the plugin composed, naming units by content identity. */
      lists?: Readonly<Record<string, SharedDepFetchList>>;
    }
  ): EnrichedMfeJson {
    const lists = options?.lists ?? {};
    const exposes = this.buildExposes(mfeJson, mfManifest.exposes);
    for (const key of Object.keys(exposes)) {
      if (lists[key] === undefined) {
        throw new Error(
          `[vite-plugin-mfe-gts] expose "${key}" has no fetch list: a ` +
            `manifest names the list of every module it exposes`
        );
      }
    }

    const manifest: MfManifest = {
      id: mfeJson.manifest.id,
      exposes,
      metaData: {
        publicPath: mfManifest.metaData.publicPath,
        ...(options?.sharedBase !== undefined
          ? { sharedBase: options.sharedBase }
          : {}),
      },
      units: [...(options?.units ?? [])],
      lists: { ...lists },
    };

    const { exposes: _buildConfig, ...rest } = mfeJson;
    void _buildConfig;
    return { ...rest, manifest };
  }

  /**
   * `exposes[K] = { entries, module, css }` for every exposed module of the
   * `exposes` build config. The build config binds every declared entry to
   * exactly one exposed module, and every exposed module is one the
   * federation manifest emitted.
   */
  private buildExposes(
    mfeJson: MfeJson,
    mfExposes: FederationExpose[]
  ): Record<string, MfManifestExpose> {
    const config = mfeJson.exposes;
    if (config === undefined || Object.keys(config).length === 0) {
      throw new Error(
        `[vite-plugin-mfe-gts] mfe.json declares no "exposes" build config: ` +
          `it maps each exposed module to the ids of the entries it serves`
      );
    }
    const declared = new Set(mfeJson.entries.map((entry) => entry.id));
    const bound = new Set<string>();
    for (const [key, ids] of Object.entries(config)) {
      for (const id of ids) {
        if (!declared.has(id)) {
          throw new Error(
            `[vite-plugin-mfe-gts] exposes "${key}" names entry "${id}", ` +
              `but mfe.json declares no such entry`
          );
        }
        if (bound.has(id)) {
          throw new Error(
            `[vite-plugin-mfe-gts] entry "${id}" is bound by more than one expose`
          );
        }
        bound.add(id);
      }
    }
    for (const id of declared) {
      if (!bound.has(id)) {
        throw new Error(
          `[vite-plugin-mfe-gts] entry "${id}" is bound by no expose: list it ` +
            `under an exposed module in the mfe.json "exposes" build config`
        );
      }
    }

    const exposesIndex = new Map(mfExposes.map((e) => [e.path, e]));
    const exposes: Record<string, MfManifestExpose> = {};
    for (const [key, ids] of Object.entries(config)) {
      const expose = exposesIndex.get(key);
      if (!expose) {
        throw new Error(
          `[vite-plugin-mfe-gts] No expose in mf-manifest.json matches ` +
            `exposed module "${key}"`
        );
      }
      const module = expose.assets.js.sync[0];
      if (module === undefined) {
        throw new Error(
          `[vite-plugin-mfe-gts] expose "${key}" has no entry chunk`
        );
      }
      exposes[key] = {
        entries: [...ids],
        module,
        css: [
          ...new Set([
            ...expose.assets.css.sync,
            ...(expose.assets.css.async ?? []),
          ]),
        ],
      };
    }
    for (const expose of mfExposes) {
      if (config[expose.path] === undefined) {
        console.warn(
          `[vite-plugin-mfe-gts] expose "${expose.path}" serves no entry: ` +
            `the mfe.json "exposes" build config does not list it`
        );
      }
    }
    return exposes;
  }
}
