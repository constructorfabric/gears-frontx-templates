#!/usr/bin/env node

/**
 * New Screen Command (`npm run new:screen`)
 *
 * Creates a screen package from the project's copy-from scaffold
 * (`src-app/mfe_packages/_blank-mfe/`) in one command, so that adding a screen
 * to an existing project is not a 359-line manual procedure:
 *
 *   npm run new:screen -- files "Files"
 *
 * The command computes every value a copy needs (the package name, a free
 * preview port, the GTS instance ids, the route, the labels, the slice and app
 * ids); `scaffold.json` in the scaffold says where each value goes. It stages
 * the copy under `node_modules/.cache/frontx-new-screen/`, verifies it, writes
 * the project identity file (`src-app/mfe_packages/project.json`, atomically
 * by hard link, before the package exists) when the project has no identity
 * yet, renames the copy into `src-app/mfe_packages/<slug>-mfe`, and runs
 * `npm install` unless `--no-install` is given.
 *
 * Arguments and flags:
 *   <slug>         required, lowercase kebab case, at most 40 characters,
 *                  not ending in `-mfe`, not `blank` or `shared`
 *   "<Title>"      required, the human-readable menu and page title
 *   --no-install   skip the `npm install` step (for scripts and for creating
 *                  several screens in a row)
 *
 * npm strips the first `--` after the script name and forwards the rest
 * verbatim, so the flag reaches this script both as
 * `npm run new:screen -- files "Files" -- --no-install` (the second `--`
 * arrives as an argument and is skipped) and as
 * `npm run new:screen -- files "Files" --no-install`.
 *
 * A successful run prints, in order:
 *   Created @gears-frontx/<slug>-mfe
 *   Directory: src-app/mfe_packages/<slug>-mfe
 *   Route: /<slug>
 *   Address: /?screen=<slug>
 *   Menu: <Title>
 *   Preview port: <port>
 *   GTS vendor and package: <vendor>.<package> (src-app/mfe_packages/project.json)
 *
 *   [Next: npm install]
 *   Edit: <the source file to edit first>
 *   Run: npm run dev:all (restart it if it is running)
 *
 * A line before these names the host port the run assumed when the project's
 * Vite config cannot be loaded, which is so until the project's packages are
 * built, and the cause.
 *
 * The address is the one that opens the screen in the shell: the `screen`
 * query parameter takes the route without its leading slash, so the screen
 * with the route `/files` opens at `/?screen=files`.
 *
 * Exit codes: 0 on success, 2 for wrong or missing arguments (nothing is
 * changed), 1 for a precondition failure (nothing is changed, except that on
 * a project without an identity file src-app/mfe_packages/project.json may
 * already be written, and the next run reuses it, and that empty tool folders
 * may stay under node_modules: .cache/frontx-new-screen and .vite-temp) and
 * for a failed `npm install` (the created package is kept).
 *
 * The logic lives in `scripts/new-screen/` as small modules with exported
 * pure functions; this file is argument parsing, printing and the exit code.
 * Paths resolve against the working directory, the same convention the other
 * scripts use.
 */

import { isProcessEntryPoint } from './lib/entry-point.js';
import { parseArguments, USAGE_LINE } from './new-screen/arguments.js';
import { createScreen, ScreenError } from './new-screen/create.js';

export async function runCli(argv: readonly string[], projectRoot: string): Promise<number> {
  const parsed = parseArguments(argv);
  if (!parsed.ok) {
    console.error(parsed.reason);
    console.error(USAGE_LINE);
    return 2;
  }

  try {
    const created = await createScreen({
      projectRoot,
      slug: parsed.arguments.slug,
      title: parsed.arguments.title,
      install: parsed.arguments.install,
    });
    for (const line of created.lines) {
      console.log(line);
    }
    return 0;
  } catch (error) {
    if (error instanceof ScreenError) {
      console.error(error.message);
      return error.kind === 'arguments' ? 2 : 1;
    }
    console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    return 1;
  }
}

if (isProcessEntryPoint(import.meta.url)) {
  runCli(process.argv.slice(2), process.cwd()).then((code) => {
    process.exit(code);
  });
}
