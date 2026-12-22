/**
 * The child process of `viteConfigPort` in `scripts/verify-preflight.ts`:
 * loads the Vite config of the folder given as the only argument and sends the
 * parent `{ port }`, or `{ cause }` with one line when the config cannot be
 * loaded. A process of its own, because a failed load is printed twice on the
 * way: by Vite's logger and by the esbuild service, which writes to the stderr
 * it inherits and takes no option from Vite. The parent gives this process no
 * stderr, so neither reaches the terminal. Plain JavaScript, so it starts
 * without a TypeScript loader.
 */

import process from 'node:process';
import { loadConfigFromFile } from 'vite';

/** The first error esbuild reports, with its place in the user's file, or the first line of any other error. */
function causeOf(error) {
  const first = error?.errors?.[0];
  if (typeof first?.text === 'string') {
    // An error a plugin raised is located in the plugin, not in the config.
    const { pluginName, location, text } = first;
    return firstLine(pluginName || !location ? text : `${location.file}:${location.line}: ${text}`);
  }
  return firstLine(error instanceof Error ? error.message || error.name : String(error));
}

function firstLine(text) {
  return text.trim().split(/\r?\n/)[0];
}

let result;
try {
  const loaded = await loadConfigFromFile(
    { command: 'serve', mode: 'development', isSsrBuild: false, isPreview: false },
    undefined,
    process.argv[2]
  );
  const port = loaded?.config.server?.port;
  result = { port: typeof port === 'number' ? port : undefined };
} catch (error) {
  result = { cause: causeOf(error) };
}
// The config may have left timers or servers open, which must not hold the run.
process.send(result, () => process.exit(0));
