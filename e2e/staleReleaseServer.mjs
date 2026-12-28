/**
 * The tiny static server the stale-release spec serves its two-release stand
 * from (model: the stand-serve script of the issue-134 handoff stand, copy of
 * the idea, not the file). One server hosts ONE "published" folder the test
 * replaces between steps, under two header modes:
 *
 *   strict  files under `assets/` or `shared/` answer
 *           `public, max-age=31536000, immutable`; everything else answers
 *           `no-cache` with an ETag and 304 support
 *   naive   every file answers `public, max-age=600`
 *
 * A missing path WITH a file extension answers 404 `no-store`; a path without
 * one answers index.html (the SPA fallback a real host applies). Every request
 * is recorded with its status so the test can assert on 404s and on the
 * documents a step produced.
 *
 * Control endpoints (never recorded as content requests):
 *   /__e2e/requests          the request log so far, as JSON
 *   /__e2e/mode?value=naive  switches the header mode mid-run
 *   /__e2e/fail?path=<s>     forces 404 `no-store` for every path holding <s>
 *   /__e2e/fail?path=<s>&off=1  lifts the force again
 */

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

/**
 * Starts the server. The published folder may be replaced on disk while the
 * server runs: every request reads the file system afresh.
 *
 * @param {{ root: string, port: number, mode?: 'strict' | 'naive' }} options
 */
export async function startStaleReleaseServer({ root, port, mode = 'strict' }) {
  const state = { mode, forced404: /** @type {Set<string>} */ (new Set()) };
  /** @type {Array<{ path: string, status: number }>} */
  const requests = [];

  /** @param {string} relPath */
  const isHashedLocation = (relPath) =>
    relPath.split('/').some((segment) => segment === 'assets' || segment === 'shared');

  /** @param {Buffer} body */
  const etagOf = (body) => `"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"`;

  /** @param {string} cacheControl */
  function send304(res, cacheControl) {
    res.writeHead(304, { 'cache-control': cacheControl });
    res.end();
  }

  function send404(res, pathname, extraHeaders = {}) {
    requests.push({ path: pathname, status: 404 });
    res.writeHead(404, {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    });
    res.end('not found');
  }

  function route(req, res) {
    const url = new URL(req.url ?? '/', 'http://x');
    const pathname = decodeURIComponent(url.pathname);
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS' });
      res.end();
      return;
    }
    if (pathname === '/__e2e/requests') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(JSON.stringify({ mode: state.mode, requests }));
      return;
    }
    if (pathname === '/__e2e/mode') {
      const value = url.searchParams.get('value');
      if (value !== 'strict' && value !== 'naive') {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('value must be strict or naive');
        return;
      }
      state.mode = value;
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end(`mode ${state.mode}`);
      return;
    }
    if (pathname === '/__e2e/fail') {
      const path = url.searchParams.get('path');
      if (path === null || path === '') {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('path is required');
        return;
      }
      if (url.searchParams.get('off') === '1') state.forced404.delete(path);
      else state.forced404.add(path);
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end(`forced 404 for paths holding ${JSON.stringify(path)}: ${state.forced404.size} rule(s)`);
      return;
    }

    const cacheControl =
      state.mode === 'naive' ? 'public, max-age=600' : isHashedLocation(pathname) ? 'public, max-age=31536000, immutable' : 'no-cache';

    if (state.forced404.size > 0) {
      for (const needle of state.forced404) {
        if (pathname.includes(needle)) {
          send404(res, pathname);
          return;
        }
      }
    }

    const clean = normalize(pathname).replace(/^([/\\])+/, '');
    let file = join(root, clean);
    if (!existsSync(file) || !statSync(file).isFile()) {
      if (extname(clean) !== '') {
        send404(res, pathname);
        return;
      }
      // SPA fallback: a path without an extension answers index.html.
      file = join(root, 'index.html');
      if (!existsSync(file)) {
        send404(res, pathname);
        return;
      }
    }
    const body = readFileSync(file);
    const etag = etagOf(body);
    if (req.headers['if-none-match'] === etag) {
      requests.push({ path: pathname, status: 304 });
      send304(res, cacheControl);
      return;
    }
    requests.push({ path: pathname, status: 200 });
    res.writeHead(200, {
      'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': cacheControl,
      etag,
    });
    res.end(body);
  }

  /** The request's own path, read without decoding: it cannot throw. */
  function rawPathname(req) {
    return String(req.url ?? '/').split('?')[0];
  }

  const server = createServer((req, res) => {
    try {
      route(req, res);
    } catch {
      // The routing reads the file system afresh on every request, and a test
      // replaces the published folder between steps: a file can vanish
      // between the exists check and the read, and a malformed percent-escape
      // in the address throws while it is decoded. Any such throw answers 404
      // instead of killing the server mid-run.
      try {
        send404(res, rawPathname(req));
      } catch {
        // Even the 404 can be impossible (the failure hit after the headers
        // went out): close the response and leave it at that.
        try {
          res.end();
        } catch {
          // Nothing left to answer with.
        }
      }
    }
  });

  // The handle goes out only once the port is bound, so a test's first
  // navigation can never outrun the server.
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
    server.listen(port, '127.0.0.1');
  });
  return {
    /** The origin the published folder is served from. */
    origin: `http://localhost:${port}`,
    /** The request log so far; a copy, safe to hold across steps. */
    log: () => requests.map((entry) => ({ ...entry })),
    /** How many requests the log held at the call. */
    mark: () => requests.length,
    setMode: (value) => {
      state.mode = value;
    },
    force404: (needle, off = false) => {
      if (off) state.forced404.delete(needle);
      else state.forced404.add(needle);
    },
    // The browser opens connections ahead of its requests; close() waits for
    // one that carried none for good.
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve(undefined));
        server.closeAllConnections();
      }),
  };
}

/**
 * Waits until the request log has held steady for `quietMs`, so the requests
 * a step triggered are all accounted for before the test reads the log.
 *
 * @param {{ log: () => Array<{ path: string, status: number }> }} server
 * @param {{ quietMs?: number, timeoutMs?: number }} options
 */
export async function serverLogSettled(server, { quietMs = 1_000, timeoutMs = 15_000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let seen = server.log().length;
  let since = Date.now();
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const count = server.log().length;
    if (count !== seen) {
      seen = count;
      since = Date.now();
    } else if (Date.now() - since >= quietMs) {
      return server.log();
    }
    if (Date.now() > deadline) return server.log();
  }
}
