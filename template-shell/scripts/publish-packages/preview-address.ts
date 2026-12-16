/**
 * The address a package is served at in development: its preview server.
 *
 * The development package list addresses every package at its preview server,
 * and writes each served manifest with that address as `metaData.publicPath`.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { declaredPreviewPort } from '../lib/mfe-tools.js';
import { PREVIEW_HOST } from '../lib/preview-ports.js';
import type { RawEnrichedMfeJson } from './types.js';

/**
 * Resolve publicPath for this MFE.
 * Priority:
 *   1. --base-url CLI flag (global override for all packages)
 *   2. publicPath from enriched mfe-manifest.json manifest.metaData (set by plugin) -
 *      ONLY when it is a concrete, already-resolved value
 *   3. Origin of the package's authored mfe.json manifest.remoteEntry, when it has one
 *   4. The package's own preview server: localhost at the `--port` its preview
 *      (or dev) script declares
 *   5. "/" for a package that declares no port
 *
 * An authored remoteEntry wins over the preview port, so a package that authors
 * one must keep its port equal to the `--port` of its preview script: `dev:all`
 * serves the package at the script's port.
 */
export function resolvePublicPath(
  mfeJson: RawEnrichedMfeJson,
  pkgPath: string,
  packageDir: string,
  globalBaseUrl: string | null,
): string {
  if (globalBaseUrl !== null) {
    return globalBaseUrl.endsWith('/') ? globalBaseUrl : `${globalBaseUrl}/`;
  }

  // Use publicPath from enriched manifest (set by the plugin from mfe-manifest.json).
  //
  // "auto" (and its normalized "auto/" form) is Module Federation's own
  // build-time placeholder meaning "resolve at runtime from wherever the
  // remoteEntry/manifest was actually served" — it is NEVER a usable base
  // URL on its own. This is the DEFAULT publicPath value MF emits whenever
  // an MFE's vite.config.ts does not set `federation({ ... publicPath })`
  // explicitly (true for every MFE in src-app/mfe_packages/ today). Treating
  // it as already-resolved (as a naive `!== '/'` truthy check would) writes
  // the literal string "auto/" into the package list, which the
  // runtime handler (MfeHandlerMF) then concatenates onto every chunk
  // filename — producing a same-origin relative URL that Vite's SPA
  // fallback answers with a 200 index.html instead of a 404, masking the
  // failure as a silent no-op mount.
  const manifestPublicPath = mfeJson.manifest.metaData.publicPath;
  const isUnresolvedAutoPlaceholder =
    manifestPublicPath === 'auto' || manifestPublicPath === 'auto/';
  if (
    manifestPublicPath &&
    manifestPublicPath !== '/' &&
    !isUnresolvedAutoPlaceholder
  ) {
    return manifestPublicPath.endsWith('/')
      ? manifestPublicPath
      : `${manifestPublicPath}/`;
  }

  // Fall back to the origin of the authored mfe.json manifest.remoteEntry.
  const remoteEntry = readAuthoredRemoteEntry(pkgPath);
  if (remoteEntry) {
    try {
      return `${new URL(remoteEntry).origin}/`;
    } catch {
      console.warn(
        `[${packageDir}] Cannot parse remoteEntry URL "${remoteEntry}", falling back to the --port of its preview script, or "/" when it declares none`
      );
    }
  }

  // No authored address: the package's own preview server, at the port its
  // preview script declares, which is where `dev:all` serves it.
  let port: number | undefined;
  try {
    port = declaredPreviewPort(pkgPath);
  } catch {
    console.warn(`[${packageDir}] Cannot read the preview port from its package.json, defaulting publicPath to "/"`);
    return '/';
  }
  if (port !== undefined) return `http://${PREVIEW_HOST}:${port}/`;

  return '/';
}

/** The authored `manifest.remoteEntry` of the package's mfe.json, when it has one. */
function readAuthoredRemoteEntry(pkgPath: string): string | undefined {
  try {
    const authored = JSON.parse(readFileSync(join(pkgPath, 'mfe.json'), 'utf-8')) as {
      manifest?: { remoteEntry?: unknown };
    };
    const value = authored.manifest?.remoteEntry;
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The resolved publicPath of a package whose preview `dev:all` moved, with
 * the moved port in place of the declared one; any other package's publicPath
 * unchanged. Applied after `resolvePublicPath`, so where the address comes
 * from stays decided there.
 */
export function atPreviewPort(
  publicPath: string,
  packageDir: string,
  previewPorts: ReadonlyMap<string, number>,
  globalBaseUrl: string | null,
  mfeManifestPath: string,
): string {
  const port = previewPorts.get(packageDir);
  if (port === undefined) {
    return publicPath;
  }
  let url: URL;
  try {
    url = new URL(publicPath);
  } catch {
    // Name the field resolvePublicPath took the address from: "/" is its
    // fallback for a package with neither a usable manifest.remoteEntry nor a
    // declared preview port.
    const fix =
      globalBaseUrl !== null
        ? 'It comes from --base-url: pass the absolute address of the preview server there.'
        : publicPath === '/'
          ? 'Give its package.json preview script a --port, or set manifest.remoteEntry in its mfe.json ' +
            'to the address of its preview server.'
          : `It comes from metaData.publicPath in its built ${mfeManifestPath}, which wins over ` +
            `manifest.remoteEntry: make it the absolute address of the preview server, or leave it "auto" ` +
            `so the origin of manifest.remoteEntry in its mfe.json is used.`;
    throw new Error(
      `[${packageDir}] --preview-port ${port} was given, but the package's publicPath "${publicPath}" ` +
        `is not an absolute URL, so it names no port to move. ${fix}`
    );
  }
  url.port = String(port);
  return url.href;
}
