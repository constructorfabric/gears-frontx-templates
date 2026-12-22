/**
 * The child process of `viteConfigPort` in `scripts/verify-preflight.ts`:
 * loads the Vite config of the folder given as the only argument and sends the
 * parent `{ port }`, or `{ cause }` with one line when the config, or Vite
 * itself, cannot be loaded. A process of its own, because a failed load is
 * printed twice on the way: by Vite's logger and by the esbuild service, which
 * writes to the stderr it inherits and takes no option from Vite. The parent
 * gives this process no stderr, so neither reaches the terminal. Plain
 * JavaScript, so it starts without a TypeScript loader.
 *
 * The config runs here as in a dev start, which has no `process.send`: a
 * message of its own would reach the parent as the result. The rest of the
 * channel (`connected`, `disconnect`, `channel`) stays visible, because Node
 * reads it from `process` to send and to notice that the parent is gone.
 */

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
  return text.trim().split(/\r?\n/)[0];
}

const send = process.send.bind(process);
delete process.send;

/** Sends the result and ends: the config may have left timers or servers open, which must not hold the run. */
function finish(result) {
  send(result, () => process.exit(0));
}

// Nobody waits for the result once the parent is gone. The listener keeps the
// channel open, and unref lets a config that never settles still end the process.
process.on('disconnect', () => process.exit());
process.channel.unref();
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
  finish({ port: typeof port === 'number' ? port : undefined });
} catch (error) {
  finish({ cause: causeOf(error) });
}
