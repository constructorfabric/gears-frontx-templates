#!/usr/bin/env node

/**
 * Dynamic dev:all orchestrator
 *
 * Scans src-app/mfe_packages/ for MFE packages and automatically starts
 * all found packages in parallel with the main app.
 *
 * Port discovery: reads each package's package.json preview (or dev) script
 * for a --port NNNN argument. No separate registry file required.
 *
 * With FRONTX_VERIFY_MOVE_PREVIEW_PORTS=1 a preview whose declared port is
 * taken is started on a free port instead, and the development package list
 * addresses that package there (scripts/lib/preview-ports.ts).
 */

import { spawn } from 'child_process';
import { relative } from 'path';
import { concurrently } from 'concurrently';
import {
  buildMfesSequentially,
  getMFEPackages,
  noDiscoveredPackagesNotice,
  type MfeInfo,
} from './lib/mfe-tools.js';
import {
  choosePreviewPortsBesideHost,
  findHostPreviewPortClashes,
  findSharedPreviewPorts,
  findTakenPreviewPorts,
  hostPreviewPortClashMessage,
  isPortFree,
  generatorPreviewPorts,
  movedPreviewPortsMessage,
  previewCommand,
  previewPortsMovable,
  sharedPreviewPortsMessage,
  takenPreviewPortsMessage,
  type PreviewCommand,
} from './lib/preview-ports.js';
// The variable's name and the resolution of its value live with the preflight
// that sets the variable; importing both keeps the two scripts on one name,
// one set of accepted values and one message. The import is side-effect free:
// that script runs its command only as the entry point.
import { FRONTX_VERIFY_HOST_PORT, resolveEnvHostPort, resolveHostPort, viteConfigPort } from './verify-preflight.js';

/**
 * The command the host (the shell itself) is started with. Without
 * FRONTX_VERIFY_HOST_PORT this is plain `vite`, whose port comes from the
 * project's own vite.config.ts, exactly as before any verification run. The
 * variable is set by verify-preflight to the port it resolved and waits for:
 * `--port` then overrides the config so the host serves on exactly that port,
 * and `--strictPort` fails the run instead of drifting to the next free port
 * when the port is taken in between (the same rule the MFE previews run on).
 * A run that moved a preview pins the host the same way, on the port it
 * resolved without the variable.
 */
function hostCommand(hostPort: number | undefined): string {
  return hostPort === undefined ? 'vite' : `vite --port ${hostPort} --strictPort`;
}

// Build preview-only commands (no build step - MFEs are pre-built). The host
// command arrives already resolved: resolving it here would run first in
// Step 3, after the MFE builds, and an invalid FRONTX_VERIFY_HOST_PORT would
// only be reported once they are done.
function buildPreviewCommands(
  mfes: MfeInfo[],
  hostCmd: string,
  movedPorts: ReadonlyMap<string, number>,
): PreviewCommand[] {
  const commands: PreviewCommand[] = [];

  // Add main app
  commands.push({ command: hostCmd });

  // MFE preview only (build already done in the sequential step), each in
  // its package on a strict port (scripts/lib/preview-ports.ts)
  for (const mfe of mfes) {
    commands.push(previewCommand(mfe, movedPorts.get(mfe.name)));
  }

  return commands;
}

/** One argument for `/bin/sh -c`, quoted so the shell passes it as it is. */
function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

// Run a package script as a child process. A failure rejects with `failure`.
function runNpmScript(command: string, failure: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('/bin/sh', ['-c', command], {
      stdio: 'inherit',
      cwd: process.cwd(),
    });

    proc.on('error', reject);
    proc.on('exit', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${failure} failed with exit code ${code}`));
      }
    });
  });
}

// Run the menu icon generation after MFE builds.
function generateMenuIcons(): Promise<void> {
  console.log('🎨 Generating menu icons...\n');
  return runNpmScript('npm run generate:menu-icons', 'Menu icon generation');
}

// Publish the package list after MFE builds. A moved preview is passed on as
// `--preview-port <package>=<port>`; without one the command is unchanged.
function publishPackages(movedPorts: ReadonlyMap<string, number>): Promise<void> {
  console.log('📋 Publishing MFE packages...\n');

  const overrides = [...movedPorts].map(([name, port]) => ` --preview-port ${shellQuote(`${name}=${port}`)}`);
  const command = `npm run packages:publish${overrides.length > 0 ? ` --${overrides.join('')}` : ''}`;
  return runNpmScript(command, 'Package publishing');
}

// Main execution
async function main() {
  console.log('🚀 Starting dev:all...\n');

  const { packages, skippedExamples } = getMFEPackages();

  if (packages.length === 0) {
    console.log(noDiscoveredPackagesNotice(skippedExamples));
    console.log('Starting main app only...\n');
  } else {
    console.log(`✅ Found ${packages.length} MFE package(s):`);
    packages.forEach((mfe, idx) => {
      console.log(`  [${idx}] ${mfe.name} (port ${mfe.port})`);
    });
    console.log();
  }

  // Step 0: every port this run will hold must be free before any package is
  // built. The host port is resolved and probed here, next to the preview port
  // checks: a FRONTX_VERIFY_HOST_PORT that is not a port, or that names a port
  // something else already holds, fails the run here rather than after the MFE
  // builds, where the host command is first used and `vite --strictPort` would
  // fail only then.
  const hostEnv = resolveEnvHostPort(process.env);
  if (hostEnv.error !== undefined) {
    throw new Error(hostEnv.error);
  }

  // The port the host will serve on, resolved as the preflight resolves it:
  // the variable, then the port of the project's Vite config, then 5173.
  // Resolved before the gate below, so a package that declares this very port
  // as its preview port stops the run before anything is built; the moved-run
  // branch below reuses the resolution instead of reading the config twice.
  const { port: hostPort, source: hostPortSource } = await resolveHostPort({
    flagPort: undefined,
    envPort: hostEnv.port,
    configRoot: process.cwd(),
    resolveConfigPort: viteConfigPort,
    scriptName: 'dev-all',
  });

  const shared = findSharedPreviewPorts(packages);
  if (shared.length > 0) {
    throw new Error(sharedPreviewPortsMessage(shared));
  }

  // A package whose declared preview port is the host dev port: the host and
  // that preview would take one port between them, so the run stops here,
  // before any build.
  const hostClashes = findHostPreviewPortClashes(packages, hostPort);
  if (hostClashes.length > 0) {
    throw new Error(hostPreviewPortClashMessage(hostClashes, hostPort));
  }

  const taken = await findTakenPreviewPorts(packages);
  let movedPorts = new Map<string, number>();
  let movedRunHostPort: number | undefined;
  if (taken.length > 0) {
    if (!previewPortsMovable()) {
      throw new Error(takenPreviewPortsMessage(taken));
    }
    // The moved run says the host keeps this port. The variable's port is
    // probed and pinned below; any other is probed here and pinned too, since
    // plain `vite` would drift off a taken port, maybe onto a moved preview's.
    if (hostEnv.port === undefined) {
      if (!(await isPortFree(hostPort))) {
        throw new Error(
          `Host port ${hostPort} (${hostPortSource === 'config' ? "the project's Vite config" : "Vite's default"}) is already in use; ` +
            `stop the process holding it, or set ${FRONTX_VERIFY_HOST_PORT} to a free port, and run dev:all again.`,
        );
      }
      movedRunHostPort = hostPort;
    }
    movedPorts = await choosePreviewPortsBesideHost(packages, taken, hostPort);
    console.log(`${movedPreviewPortsMessage(taken, movedPorts, hostPort)}\n`);
  }
  if (hostEnv.port !== undefined && !(await isPortFree(hostEnv.port))) {
    throw new Error(
      `Host port ${hostEnv.port} (${FRONTX_VERIFY_HOST_PORT}) is already in use; stop the process holding it and run dev:all again.`,
    );
  }
  const hostCmd = hostCommand(hostEnv.port ?? movedRunHostPort);

  // Step 1: Build all MFEs (produces dist/ with mf-manifest.json)
  await buildMfesSequentially(packages);

  // Step 2: Generate the menu icons (public/generated-menu-icons.json), then
  // publish the packages (reads each dist/mfe-manifest.json, writes
  // public/generated-packages.json and public/mfe/<package>/mfe-manifest.<hash>.json).
  // The publish runs once per start, after the MFE builds, and no file watcher
  // re-runs it: a rebuilt MFE is picked up by restarting dev:all. That child is
  // also where the skipped-examples notice is printed, once per run.
  await generateMenuIcons();
  await publishPackages(generatorPreviewPorts(movedPorts));

  // Step 3: Start host + MFE preview servers concurrently
  const commands = buildPreviewCommands(packages, hostCmd, movedPorts);

  console.log('📝 Running concurrently:');
  commands.forEach(({ command, cwd }, idx) => {
    console.log(`  [${idx}] ${command}${cwd ? ` (in ${relative(process.cwd(), cwd)})` : ''}`);
  });
  console.log();

  // `concurrently` comes from the devDependency pinned in package.json, so
  // dev:all never fetches it from the registry and works offline. Removing
  // that dependency fails `type-check:scripts` (TS2307).
  const { result } = concurrently(commands, { killOthersOn: ['success', 'failure'] });

  // Exit as the `concurrently` CLI does: 0 when every command succeeded, 1 otherwise.
  result.then(
    () => process.exit(0),
    () => process.exit(1),
  );
}

// The rejection is already phrased as a full report - `buildMfesSequentially`
// names the package, how it failed and the command that shows the real error -
// so it is printed as its message rather than as a value. `console.error` with
// an Error object prints a stack trace, which buries a multi-line hint in frames
// that point at this script instead of at the package to fix.
main().catch((err) => {
  console.error(`❌ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
