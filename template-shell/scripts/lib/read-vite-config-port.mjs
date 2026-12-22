/**
 * The child process of `viteConfigPort` in `scripts/verify-preflight.ts`:
 * loads the Vite config of the folder given as the only argument and writes one
 * line of JSON to the pipe at descriptor 3: `{ port }`, or `{ cause }` with one
 * line when the config, or Vite itself, cannot be loaded. A process of its own,
 * because a failed load is printed twice on the way: by Vite's logger and by
 * the esbuild service, which writes to the stderr it inherits and takes no
 * option from Vite. The parent gives this process no stderr, so neither reaches
 * the terminal. Plain JavaScript, so it starts without a TypeScript loader.
 *
 * The pipe is not Node's message channel, so the config finds on `process`
 * what a dev start has. Node keeps the descriptor from the processes the config
 * starts.
 */

import { Socket } from 'node:net';
import process from 'node:process';

/** The first error esbuild reports, with its place in the user's file, or the first line of any other error. */
function causeOf(error) {
  const first = error?.errors?.[0];
  if (typeof first?.text === 'string') {
    // An error a plugin raised is located in the plugin, not in the config.
    const { pluginName, location, text } = first;
    return firstLine(pluginName || !location ? text : `${location.file}:${location.line}: ${text}`);
  }
  const line = firstLine(error instanceof Error ? error.message || error.name : String(error));
  // Vite runs the config from a temporary file, which is gone when the line is read.
  return line.replace(/ imported from .*\.timestamp-[^/\\]*$/, '');
}

function firstLine(text) {
  return text.trim().split(/[\r\n]/)[0];
}

const parent = new Socket({ fd: 3 });

/** Sends the result. The parent closes the pipe once it has read all of it, and that ends this process. */
function finish(result) {
  // An error raised later must not break off the first result.
  if (parent.writableEnded) return;
  parent.end(`${JSON.stringify(result)}\n`);
}

// The pipe closes when the parent has the result or is gone. Either way nobody waits for this process, and the
// config may have left timers or servers open. Unref lets a config that never settles still end the process.
parent.on('close', () => process.exit());
parent.resume();
parent.unref();
// An error thrown outside the load below; an unhandled rejection arrives here too.
process.on('uncaughtException', (error) => finish({ cause: causeOf(error) }));

try {
  const { loadConfigFromFile } = await import('vite');
  const loaded = await loadConfigFromFile(
    { command: 'serve', mode: 'development', isSsrBuild: false, isPreview: false },
    undefined,
    process.argv[2]
  );
  const port = loaded?.config.server?.port;
  // As text, because JSON turns NaN into null, and the line that refuses the port would name null.
  finish({ port: typeof port === 'number' ? String(port) : undefined });
} catch (error) {
  finish({ cause: causeOf(error) });
}
