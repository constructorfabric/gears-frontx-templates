/**
 * Choosing the preview port of a new screen package.
 *
 * A project's screens each declare one port in their `preview` script, and
 * `dev:all` serves every screen on the port its package declares - so a new
 * screen takes the first port in the template's sequence that nothing else
 * holds: not declared by any package in the project (the shipped examples
 * included), not the port the host dev server serves on, and free on this
 * machine right now.
 */

import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { declaredPreviewPort, isNonPackageDirectory } from '../lib/mfe-tools.js';
import { isPortFree } from '../lib/preview-ports.js';

/** The first port of the sequence a new screen takes. */
export const FIRST_PREVIEW_PORT = 3010;
/** The last port of the sequence, inclusive. */
export const LAST_PREVIEW_PORT = 3990;
/** The step between the sequence's ports. */
export const PREVIEW_PORT_STEP = 10;

/**
 * The declared preview ports of the project's packages, by directory name.
 * Every directory under `src-app/mfe_packages/` is read (the shipped examples
 * included, the scaffold included): a port any of them declares is one a new
 * screen must not take. The read goes through the shared `declaredPreviewPort`,
 * so what counts as a declaration here is exactly what `dev:all` serves on.
 */
export function declaredPreviewPorts(mfePackagesDir: string): Map<string, number> {
  const declared = new Map<string, number>();
  let names: string[];
  try {
    names = readdirSync(mfePackagesDir).sort();
  } catch {
    return declared;
  }
  for (const name of names) {
    const packagePath = join(mfePackagesDir, name);
    try {
      if (!statSync(packagePath).isDirectory()) continue;
    } catch {
      continue;
    }
    if (isNonPackageDirectory(name)) continue;
    try {
      const port = declaredPreviewPort(packagePath);
      if (port !== undefined) declared.set(name, port);
    } catch {
      // A package whose package.json does not parse declares nothing here;
      // the scanners that read it for a build report it on their own terms.
    }
  }
  return declared;
}

export interface ScreenPortChoice {
  ok: true;
  port: number;
  /** The ports the project's packages already declare, for reporting. */
  declaredBy: Map<string, number>;
}

export interface ScreenPortRefusal {
  ok: false;
  reason: string;
}

/**
 * The first port of the sequence that no package declares, that is not the
 * host's dev port, and that is free on this machine.
 */
export async function chooseScreenPreviewPort(options: {
  mfePackagesDir: string;
  /** The port the host dev server serves on; never given to a screen. */
  hostPort: number;
  /** Injectable probe; the real one checks every loopback address. */
  isFree?: (port: number) => Promise<boolean>;
}): Promise<ScreenPortChoice | ScreenPortRefusal> {
  const isFree = options.isFree ?? isPortFree;
  const declaredBy = declaredPreviewPorts(options.mfePackagesDir);
  const declaredPorts = new Set(declaredBy.values());
  for (let port = FIRST_PREVIEW_PORT; port <= LAST_PREVIEW_PORT; port += PREVIEW_PORT_STEP) {
    if (declaredPorts.has(port)) continue;
    if (port === options.hostPort) continue;
    if (!(await isFree(port))) continue;
    return { ok: true, port, declaredBy };
  }
  return {
    ok: false,
    reason:
      `No free preview port between ${FIRST_PREVIEW_PORT} and ${LAST_PREVIEW_PORT} in steps of ` +
      `${PREVIEW_PORT_STEP}. Free a port (one a package declares, the host dev port ` +
      `${options.hostPort}, or one a process holds) and run the command again.`,
  };
}
