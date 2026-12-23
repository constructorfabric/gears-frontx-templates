// @vitest-environment node
// Unit tests for the runner's pure layers (config, report, chrome parsing)
// and its CDP protocol handling via an injected fake WebSocket. The
// browser-driving CLI itself is exercised end-to-end against a real app, not
// here - these tests pin the logic every run depends on.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main, screenshotState, waitForScreen } from '../runner/cli.mjs';
import {
  DEFAULTS,
  expandMatrix,
  parseArgs,
  resolvePaths,
  resolveServerCwd,
  routeLabel,
  routeSlug,
  shotName,
  USAGE,
} from '../runner/config.mjs';
import {
  buildReport,
  diffReports,
  errorEvidence,
  exitCode,
  gateLookup,
  measuredScreens,
  normalizeGeneratedIds,
  pageErrorsSuffix,
  printable,
  splitSweep,
  summaryLines,
  sweepState,
  waiveStates,
} from '../runner/report.mjs';
import { readSkillJson } from '../runner/skill.mjs';
import { diffStatic, staticExitCode } from '../runner/static.mjs';
import { appliedThemeExpression, STUDIO_THEME_KEY, themeMismatch, themeSeedExpression } from '../runner/theme.mjs';
import { coversRendered, parseWaivers, waiverLines, waiverReport } from '../runner/waivers.mjs';
import {
  CHROME_CANDIDATES,
  discoverCacheChromes,
  findChrome,
  parseDevtoolsEndpoint,
} from '../runner/chrome.mjs';
import { CdpSession, newTarget, withoutAddressSecrets } from '../runner/cdp.mjs';
import { isUrlReachable, startServer } from '../runner/server.mjs';
import {
  NO_SHELL_GRACE_MS,
  SCREEN_STATE_EXPRESSION,
  failureCause,
  menuRequest,
  screenRequest,
  screenVerdict,
} from '../runner/screen.mjs';

// The CLI's own wiring up to the first browser or server step: every input
// it cannot honour exits 2 before the server wait and the Chrome lookup. A
// run that got past the inputs would reach them, and an unreachable --url
// with a 1 ms wait and a missing --chrome keep that failure quick and loud.
describe('cli main: inputs checked before any browser work', () => {
  const dirs: string[] = [];
  // Every poll and delayed step a test schedules, cleared even when it fails.
  const timers = new Set<ReturnType<typeof setTimeout>>();
  afterEach(() => {
    vi.restoreAllMocks();
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  function later(ms: number, then: () => void) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      then();
    }, ms);
    timers.add(timer);
  }

  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  /** The PID a command wrote, once the file holds a whole one: never 0, which names this process group. */
  function readPid(file: string): number | undefined {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      return undefined;
    }
    const pid = Number(text.trim());
    return Number.isInteger(pid) && pid > 0 ? pid : undefined;
  }

  /** Kills a started command's process group (its PID leads it), or the process alone. */
  function killGroup(pid: number) {
    if (!(pid > 0) || !alive(pid)) return;
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
  }

  async function within<T>(promise: Promise<T>, ms: number): Promise<T | 'timed out'> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<'timed out'>((resolve) => {
          timer = setTimeout(() => resolve('timed out'), ms);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Writes the line a command blocked on `read line < fifo` waits for. The
   * open never blocks: with no reader yet it retries every 20 ms until
   * `until`, and then gives up.
   */
  function releaseFifo(fifo: string, until = Date.now() + 5_000) {
    let fd: number;
    try {
      fd = fs.openSync(fifo, fs.constants.O_WRONLY | fs.constants.O_NONBLOCK);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENXIO' && Date.now() < until) {
        later(20, () => releaseFifo(fifo, until));
      }
      return;
    }
    try {
      fs.writeSync(fd, 'x\n');
    } catch {
      /* the reader is gone */
    } finally {
      fs.closeSync(fd);
    }
  }

  /**
   * A Chrome stand-in that writes its temporary profile directory and its PID
   * where the test reads them, runs `start` and then runs until it is killed.
   * In `start`, `announce()` prints `endpointPort` as its DevTools endpoint,
   * `once(test, then)` runs `then` when `test()` first holds (polled every
   * 20 ms), and `gone(pidFile)` says the process whose PID that file holds has
   * ended and been reaped.
   */
  function fakeChrome(dir: string, endpointPort: number, start: string) {
    const file = path.join(dir, 'fake-chrome');
    const pidFile = path.join(dir, 'chrome.pid');
    const profileFile = path.join(dir, 'chrome.profile');
    fs.writeFileSync(
      file,
      [
        `#!${process.execPath}`,
        "const fs = require('fs');",
        "const profile = process.argv.find((arg) => arg.startsWith('--user-data-dir='));",
        `fs.writeFileSync(${JSON.stringify(profileFile)}, profile.slice('--user-data-dir='.length));`,
        `fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));`,
        'process.stderr.on(\'error\', () => {});',
        `const announce = () => process.stderr.write('DevTools listening on ws://127.0.0.1:${endpointPort}/devtools/browser/fake\\n');`,
        'const once = (test, then) => { const poll = setInterval(() => { if (test()) { clearInterval(poll); then(); } }, 20); };',
        'const gone = (pidFile) => {',
        "  const pid = Number(fs.existsSync(pidFile) ? fs.readFileSync(pidFile, 'utf8').trim() : '');",
        '  if (!(Number.isInteger(pid) && pid > 0)) return false;',
        "  try { process.kill(pid, 0); return false; } catch (error) { return error.code === 'ESRCH'; }",
        '};',
        start,
        'setInterval(() => {}, 1000);',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );
    return {
      file,
      pid: () => readPid(pidFile),
      profile: () => (fs.existsSync(profileFile) ? fs.readFileSync(profileFile, 'utf8') : undefined),
    };
  }

  async function freePort() {
    const probe = http.createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as AddressInfo;
    await new Promise((resolve) => probe.close(resolve));
    return port;
  }

  async function runCli(files: Record<string, string>, args: string[], chrome?: string) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-cli-'));
    dirs.push(root);
    for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(root, file), text);
    const errors: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((line: string) => errors.push(line));
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const at = (file: string) => path.join(root, file);
    let code: number | undefined;
    let thrown: unknown;
    try {
      code = await main([
        ...args.map((a) => (a.startsWith('@') ? at(a.slice(1)) : a)),
        '--chrome',
        chrome ?? at('no-chrome'),
      ]);
    } catch (error) {
      thrown = error;
    }
    return { code, thrown, errors: errors.join('\n'), logged: log.mock.calls.flat().join('\n') };
  }

  const DESIGN = [
    '---',
    'name: "Fixture"',
    'version: "0.0.0"',
    'description: "x"',
    'colors:',
    '  fg: "var(--fg)"',
    'components:',
    '  card:',
    '    textColor: "{colors.fg}"',
    '    backgroundColor: "{colors.nope}"',
    '---',
    '',
  ].join('\n');

  it.each([
    [
      'a waiver file with an error',
      { 'w.json': JSON.stringify({ waivers: [{ gate: 'COL-001', screen: { route: '/' }, reason: 'x' }] }) },
      ['--waivers', '@w.json'],
      /^design-verify: .*w\.json: waivers\[0\]: gate COL-001 has waiver "never"/,
    ],
    [
      'an out-of-range waiver date',
      { 'w.json': JSON.stringify({ waivers: [{ gate: 'LAY-005', screen: { route: '/' }, reason: 'x', until: '2026-13-01' }] }) },
      ['--waivers', '@w.json'],
      /waivers\[0\]: "until" must be a date/,
    ],
    ['a DESIGN.md the parser refuses', { 'DESIGN.md': '# no front matter\n' }, ['--design-md', '@DESIGN.md'], /^design-verify: DESIGN\.md has no front matter/],
    [
      'a DESIGN.md pair that names no token',
      { 'DESIGN.md': DESIGN },
      ['--design-md', '@DESIGN.md'],
      /^design-verify: DESIGN\.md components\.card\.backgroundColor: "\{colors\.nope\}" resolves to no var/,
    ],
    ['an unknown flag', {}, ['--nope'], /unknown flag/],
  ])('exits 2 on %s', async (_name, files, args, message) => {
    const result = await runCli(files, [...args, '--url', 'http://127.0.0.1:9/', '--server-timeout-ms', '1']);
    expect(result.errors).toMatch(message);
    expect(result.errors).not.toMatch(/\n\s+at /);
    expect(result.logged).not.toMatch(/launching headless Chrome|waiting for/);
    expect(result.code).toBe(2);
  });

  // Whatever already answers --url is not the server --start-server was asked
  // for: beside another project on the same port the sweep would measure that
  // project. The run refuses before starting anything or launching a browser.
  // An input error can quote the flag's own value, and the value can carry a
  // login or a token: the printed line is cut like every printed line.
  it('prints no login of an unknown flag value', async () => {
    const result = await runCli({}, ['--url=http://u:MADEUP@x']);
    expect(result.errors).toContain('design-verify: unknown flag: --url=http://x');
    expect(result.errors).not.toContain('MADEUP');
  });

  // The name of the command --start-server runs, and the server's own output
  // lines the runner prints on a failed start, can carry a secret of the
  // person's inputs or of the app's addresses: both are cut.
  it('prints no token of the start command and none of the server output', async () => {
    const url = `http://127.0.0.1:${await freePort()}/`;
    const result = await runCli({}, [
      '--url', url,
      '--server-timeout-ms', '2000',
      '--start-server', `node -e "console.log('listening on ${url}?token=MADEUP')"`,
    ]);
    expect(result.code).toBe(2);
    expect(result.logged).toContain('starting dev server: node -e');
    expect(result.errors).toMatch(/last output:\nlistening on/);
    for (const place of [result.logged, result.errors]) expect(place).not.toContain('MADEUP');
  });

  // Whatever already answers --url is not the server --start-server was asked
  // for: beside another project on the same port the sweep would measure that
  // project. The run refuses before starting anything or launching a browser.
  it('refuses --start-server when --url already answers, and starts nothing', async () => {
    const other = http.createServer((_req, res) => res.end('another project'));
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    try {
      const url = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`;
      const marker = path.join(os.tmpdir(), `design-verify-started-${process.pid}-${Date.now()}`);
      const command = `node -e "require('fs').writeFileSync(process.argv[1], 'x')" ${marker}`;
      // --cdp-url keeps a run that did attach away from any real browser.
      const result = await runCli({}, ['--url', url, '--start-server', command, '--cdp-url', url]);
      expect(result.code).toBe(2);
      expect(result.errors).toContain(`design-verify: ${url} already answers, but this run did not start that server`);
      expect(result.errors).toMatch(/stop the server holding it/);
      expect(result.errors).toMatch(/run without --start-server to measure the running server on purpose/);
      expect(result.logged).not.toMatch(/starting dev server|attaching|waiting for|launching headless Chrome/);
      await new Promise((r) => setTimeout(r, 300));
      expect(fs.existsSync(marker)).toBe(false);
    } finally {
      await new Promise((resolve) => other.close(resolve));
    }
  });

  // A failed request to --cdp-url is the one error the run's last line
  // prints: Node's fetch names the whole endpoint in the message, login and
  // query included. The line goes through the one cutter, so the login and
  // the query reach no terminal.
  it('prints no login or token of a failed --cdp-url request', async () => {
    const answering = http.createServer((_req, res) => res.end('the app'));
    await new Promise<void>((resolve) => answering.listen(0, '127.0.0.1', resolve));
    try {
      const url = `http://127.0.0.1:${(answering.address() as AddressInfo).port}/`;
      for (const cdpUrl of ['http://u:MADEUP@127.0.0.1:9', `127.0.0.1:9/?token=MADEUP`]) {
        const cli = spawn(
          process.execPath,
          [path.join(__dirname, '..', 'runner', 'cli.mjs'), '--url', url, '--cdp-url', cdpUrl],
          { stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let printed = '';
        cli.stdout.on('data', (chunk) => (printed += chunk));
        cli.stderr.on('data', (chunk) => (printed += chunk));
        const exited = new Promise<number | null>((resolve) => cli.on('exit', (code) => resolve(code)));
        expect(await within(exited, 20_000)).toBe(2);
        expect(printed).toMatch(/design-verify:/);
        expect(printed).not.toContain('MADEUP');
      }
    } finally {
      await new Promise((resolve) => answering.close(resolve));
    }
  });

  // Without --start-server, --url names the server to measure on purpose.
  it('measures the server on --url when no --start-server is given', async () => {    // The same listener refuses the DevTools call, so the run stops right
    // after the server step without any browser.
    const running = http.createServer((req, res) => {
      res.statusCode = req.url?.startsWith('/json/') ? 404 : 200;
      res.end('the app');
    });
    await new Promise<void>((resolve) => running.listen(0, '127.0.0.1', resolve));
    try {
      const url = `http://127.0.0.1:${(running.address() as AddressInfo).port}/`;
      const result = await runCli({}, ['--url', url, '--cdp-url', url]);
      expect(String(result.thrown)).toMatch(/CDP endpoint refused new target: HTTP 404/);
      expect(result.logged).toMatch(/waiting for/);
    } finally {
      await new Promise((resolve) => running.close(resolve));
    }
  });

  // A start that fails says why: the server's own last words and its exit
  // code, at once rather than after --server-timeout-ms.
  it('stops waiting when the started server exits, and prints its last output and exit code', async () => {
    const url = `http://127.0.0.1:${await freePort()}/`;
    // Both streams are read, but their order across two pipes is not fixed,
    // so each line is checked on its own; exitCode lets both drain first.
    const command = `node -e "console.log('building'); console.error('Preview ports already in use: port 3001'); process.exitCode = 1"`;
    const started = Date.now();
    const result = await runCli({}, ['--url', url, '--start-server', command, '--server-timeout-ms', '60000']);
    expect(result.code).toBe(2);
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(result.errors).toMatch(/the server command exited with code 1 before .* answered/);
    expect(result.errors).toMatch(/last output:\n(.*\n)*building$/m);
    expect(result.errors).toMatch(/last output:\n(.*\n)*Preview ports already in use: port 3001$/m);
    expect(result.logged).not.toMatch(/launching headless Chrome/);
  });

  // A background child of the command (`vite &`) can keep its pipes open long
  // after the command itself exited: the wait still ends on the exit, and the
  // output read so far is printed after a short bounded grace.
  it('stops waiting when the started command exits while a background child holds its output', async () => {
    const url = `http://127.0.0.1:${await freePort()}/`;
    const command = `echo 'before the exit'; sleep 30 & exit 3`;
    const started = Date.now();
    const result = await runCli({}, ['--url', url, '--start-server', command, '--server-timeout-ms', '60000']);
    const took = Date.now() - started;
    expect(result.code).toBe(2);
    expect(took).toBeLessThan(10_000);
    expect(result.errors).toMatch(/the server command exited with code 3 before .* answered/);
    expect(result.errors).toMatch(/last output:\nbefore the exit$/m);
  });

  /**
   * Another project's server on --url that the precheck misses: it answers the
   * precheck after 2 s, past the precheck's 1.5 s, and every later request at
   * `answerLater(done)`. `dir` holds the files the started command and the
   * test meet at.
   */
  async function slowServer(answerLater: (done: () => void) => void) {
    let requests = 0;
    const slow = http.createServer((req, res) => {
      requests += 1;
      res.statusCode = req.url?.startsWith('/json/') ? 404 : 200;
      if (requests === 1) setTimeout(() => res.end('another project'), 2_000);
      else answerLater(() => res.end('another project'));
    });
    await new Promise<void>((resolve) => slow.listen(0, '127.0.0.1', resolve));
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-slow-'));
    dirs.push(root);
    const { port } = slow.address() as AddressInfo;
    return {
      url: `http://127.0.0.1:${port}/`,
      port,
      dir: root,
      close: async () => {
        slow.closeAllConnections();
        await new Promise((resolve) => slow.close(resolve));
      },
    };
  }

  function whenExists(file: string, then: () => void) {
    if (fs.existsSync(file)) then();
    else later(20, () => whenExists(file, then));
  }

  /** The refusal once the command the run started has ended, beginning with the URL. */
  const endedRefusal = (url: string, ended: string) =>
    `design-verify: ${url} answered, but after the answer the server command this run started ` +
    `was found ended (${ended}): nothing this run started serves ${url} now, so it is not measured. ` +
    'Run again, or pass --url with a free port';

  // The precheck gives up on a server that is slow to answer, so the run
  // starts its command, which dies on the taken port, and the next probe gets
  // the other server's answer: the run refuses instead of measuring it. The
  // answer comes 700 ms after the command wrote its marker and exited, so its
  // exit is already recorded when the URL answers.
  it('refuses when --url answers after the command it started has already exited', async () => {
    let exitMarker = '';
    const slow = await slowServer((done) => whenExists(exitMarker, () => setTimeout(done, 700)));
    exitMarker = path.join(slow.dir, 'exiting');
    try {
      const command = `echo 'port in use'; echo x > '${exitMarker}'; exit 1`;
      const result = await runCli({}, ['--url', slow.url, '--start-server', command, '--cdp-url', slow.url]);
      expect(result.thrown).toBeUndefined();
      expect(result.code).toBe(2);
      expect(result.logged).toMatch(/starting dev server/);
      expect(result.errors).toContain(endedRefusal(slow.url, 'exited with code 1'));
      expect(result.errors).toMatch(/last output:\nport in use$/m);
      expect(result.logged).not.toMatch(/launching headless Chrome/);
    } finally {
      await slow.close();
    }
  });

  /**
   * The other server answers once the started command waits on a pipe, and
   * after that answer `releaseWhen` schedules `release()`, which writes the
   * line that lets the command exit, with no new process in between. The
   * command writes its PID to `serverPidFile` first. The release is written
   * once, and a command still waiting when the test ends is let go.
   */
  async function exitAfterAnswer(releaseWhen: (release: () => void, dir: string) => void) {
    let ready = '';
    let release = '';
    let released = false;
    const slow = await slowServer((done) =>
      whenExists(ready, () => {
        done();
        if (released) return;
        released = true;
        releaseWhen(() => releaseFifo(release), slow.dir);
      }),
    );
    ready = path.join(slow.dir, 'ready');
    release = path.join(slow.dir, 'release');
    const serverPidFile = path.join(slow.dir, 'server.pid');
    execFileSync('mkfifo', [release]);
    return {
      slow,
      serverPidFile,
      command: `echo $$ > '${serverPidFile}'; echo 'port in use'; echo x > '${ready}'; read line < '${release}'; exit 1`,
      close: async () => {
        releaseFifo(release, 0);
        await slow.close();
      },
    };
  }

  // The command's exit can arrive just after the other server's answer: the
  // run looks once more after a short pause.
  it('refuses when the command it started exits just after --url answered', async () => {
    const { slow, command, close } = await exitAfterAnswer((release) => later(50, release));
    try {
      const result = await runCli({}, ['--url', slow.url, '--start-server', command, '--cdp-url', slow.url]);
      expect(result.thrown).toBeUndefined();
      expect(result.code).toBe(2);
      expect(result.errors).toContain(endedRefusal(slow.url, 'exited with code 1'));
    } finally {
      await close();
    }
  });

  // An exit later than that pause is still caught before the browser attaches.
  // Ordered by events, not by time: Chrome is launched only after the first
  // check passed, so the command is let go once the fake Chrome wrote its PID,
  // and the fake announces its endpoint only once the command is gone and
  // reaped, which records its exit in the run.
  it('refuses when the command it started exits after the pause, before the browser attaches', async () => {
    let chromePidFile = '';
    const { slow, serverPidFile, command, close } = await exitAfterAnswer((release) => whenExists(chromePidFile, release));
    chromePidFile = path.join(slow.dir, 'chrome.pid');
    const chrome = fakeChrome(slow.dir, slow.port, `once(() => gone(${JSON.stringify(serverPidFile)}), announce);`);
    try {
      const result = await runCli({}, ['--url', slow.url, '--start-server', command], chrome.file);
      expect(result.thrown).toBeUndefined();
      expect(result.code).toBe(2);
      expect(result.logged).toMatch(/launching headless Chrome/);
      expect(result.errors).toContain(endedRefusal(slow.url, 'exited with code 1'));
    } finally {
      const pid = chrome.pid();
      if (pid !== undefined) killGroup(pid);
      await close();
    }
  });

  // The command runs in its own process group, which a Ctrl-C at the terminal
  // does not reach: the run stops it itself when it is interrupted, so the
  // server does not stay on --url and make the next run refuse.
  it.each([
    ['SIGHUP', 129],
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const)('stops the command it started when it gets %s, and exits %i', async (signal, exitCode) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-signal-'));
    dirs.push(root);
    const pidFile = path.join(root, 'server.pid');
    const url = `http://127.0.0.1:${await freePort()}/`;
    const cli = spawn(
      process.execPath,
      [
        path.join(__dirname, '..', 'runner', 'cli.mjs'),
        '--url',
        url,
        '--server-timeout-ms',
        '60000',
        '--start-server',
        `echo $$ > '${pidFile}'; exec sleep 47`,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let logged = '';
    cli.stdout.on('data', (chunk) => (logged += chunk));
    cli.stderr.resume();
    const exited = new Promise<number | null>((resolve) => cli.on('exit', (code) => resolve(code)));
    let serverPid: number | undefined;
    try {
      await vi.waitFor(
        () => {
          expect(logged).toMatch(/waiting for/);
          serverPid = readPid(pidFile);
          expect(serverPid).toBeDefined();
          expect(alive(serverPid!)).toBe(true);
        },
        { timeout: 10_000, interval: 50 },
      );
      cli.kill(signal);
      expect(await within(exited, 5_000)).toBe(exitCode);
      await vi.waitFor(() => expect(alive(serverPid!)).toBe(false), { timeout: 5_000, interval: 50 });
    } finally {
      if (cli.exitCode === null && cli.signalCode === null) cli.kill('SIGKILL');
      const pid = serverPid ?? readPid(pidFile);
      if (pid !== undefined) killGroup(pid);
    }
  });

  // A signal while Chrome is still starting: the run waits for the launch to
  // settle and stops that Chrome too, with its temporary profile.
  it('stops a Chrome that is still starting when it gets SIGINT, and removes its profile', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-signal-'));
    dirs.push(root);
    const serverPidFile = path.join(root, 'server.pid');
    const port = await freePort();
    const url = `http://127.0.0.1:${port}/`;
    const chrome = fakeChrome(root, port, 'setTimeout(announce, 3000);');
    const cli = spawn(
      process.execPath,
      [
        path.join(__dirname, '..', 'runner', 'cli.mjs'),
        '--url',
        url,
        '--chrome',
        chrome.file,
        '--start-server',
        `echo $$ > '${serverPidFile}'; exec node -e "require('http').createServer((q, s) => s.end()).listen(${port}, '127.0.0.1')"`,
      ],
      { stdio: ['ignore', 'ignore', 'ignore'] },
    );
    const exited = new Promise<number | null>((resolve) => cli.on('exit', (code) => resolve(code)));
    let profile: string | undefined;
    try {
      let chromePid: number | undefined;
      await vi.waitFor(
        () => {
          chromePid = chrome.pid();
          profile = chrome.profile();
          expect(chromePid).toBeDefined();
          expect(profile && fs.existsSync(profile)).toBe(true);
        },
        { timeout: 10_000, interval: 50 },
      );
      cli.kill('SIGINT');
      expect(await within(exited, 10_000)).toBe(130);
      await vi.waitFor(() => expect(alive(chromePid!)).toBe(false), { timeout: 5_000, interval: 50 });
      expect(fs.existsSync(profile!)).toBe(false);
    } finally {
      if (cli.exitCode === null && cli.signalCode === null) cli.kill('SIGKILL');
      const chromePid = chrome.pid();
      if (chromePid !== undefined && alive(chromePid)) process.kill(chromePid, 'SIGKILL');
      const serverPid = readPid(serverPidFile);
      if (serverPid !== undefined) killGroup(serverPid);
      if (profile) fs.rmSync(profile, { recursive: true, force: true });
    }
  });

  // A signal while Chrome is starting, and then the launch fails: the run
  // still ends with the signal's code, not with the failed launch's 2. The
  // fake Chrome exits with 1 only after the run took the signal, which the
  // test sees as the started command stopped.
  it("exits with the signal's code when the Chrome it was starting fails after SIGTERM", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-signal-'));
    dirs.push(root);
    const serverPidFile = path.join(root, 'server.pid');
    const failNow = path.join(root, 'fail-now');
    const port = await freePort();
    const url = `http://127.0.0.1:${port}/`;
    const chrome = fakeChrome(root, port, `once(() => fs.existsSync(${JSON.stringify(failNow)}), () => process.exit(1));`);
    const cli = spawn(
      process.execPath,
      [
        path.join(__dirname, '..', 'runner', 'cli.mjs'),
        '--url',
        url,
        '--chrome',
        chrome.file,
        '--start-server',
        `echo $$ > '${serverPidFile}'; exec node -e "require('http').createServer((q, s) => s.end()).listen(${port}, '127.0.0.1')"`,
      ],
      { stdio: ['ignore', 'ignore', 'ignore'] },
    );
    const exited = new Promise<number | null>((resolve) => cli.on('exit', (code) => resolve(code)));
    let profile: string | undefined;
    try {
      let chromePid: number | undefined;
      let serverPid: number | undefined;
      await vi.waitFor(
        () => {
          chromePid = chrome.pid();
          profile = chrome.profile();
          serverPid = readPid(serverPidFile);
          expect(chromePid).toBeDefined();
          expect(serverPid).toBeDefined();
          expect(profile && fs.existsSync(profile)).toBe(true);
        },
        { timeout: 10_000, interval: 50 },
      );
      cli.kill('SIGTERM');
      await vi.waitFor(() => expect(alive(serverPid!)).toBe(false), { timeout: 5_000, interval: 50 });
      fs.writeFileSync(failNow, '');
      expect(await within(exited, 10_000)).toBe(143);
      await vi.waitFor(() => expect(alive(chromePid!)).toBe(false), { timeout: 5_000, interval: 50 });
      expect(fs.existsSync(profile!)).toBe(false);
    } finally {
      if (cli.exitCode === null && cli.signalCode === null) cli.kill('SIGKILL');
      const chromePid = chrome.pid();
      if (chromePid !== undefined && alive(chromePid)) process.kill(chromePid, 'SIGKILL');
      const serverPid = readPid(serverPidFile);
      if (serverPid !== undefined) killGroup(serverPid);
      if (profile) fs.rmSync(profile, { recursive: true, force: true });
    }
  });

  it('prints the output of a server that never answered once --server-timeout-ms passes, and stops it', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-timeout-'));
    dirs.push(root);
    const pidFile = path.join(root, 'server.pid');
    const url = `http://127.0.0.1:${await freePort()}/`;
    const command = `echo $$ > '${pidFile}'; exec node -e "console.log('still booting'); setInterval(() => {}, 1000)"`;
    try {
      const result = await runCli({}, ['--url', url, '--start-server', command, '--server-timeout-ms', '1500']);
      expect(result.code).toBe(2);
      expect(result.errors).toMatch(/app URL never became reachable within 1500ms/);
      expect(result.errors).toMatch(/still running.*\n.*still booting/);
      const pid = readPid(pidFile);
      expect(pid).toBeDefined();
      await vi.waitFor(() => expect(alive(pid!)).toBe(false), { timeout: 5_000, interval: 50 });
    } finally {
      const pid = readPid(pidFile);
      if (pid !== undefined) killGroup(pid);
    }
  });

  // A healthy start stays quiet, and the server is stopped with the run.
  it('keeps the output of a server that came up out of the run and stops it at the end', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-healthy-'));
    dirs.push(root);
    const pidFile = path.join(root, 'server.pid');
    const port = await freePort();
    const url = `http://127.0.0.1:${port}/`;
    const command =
      `echo $$ > '${pidFile}'; exec node -e "console.log('SERVER' + ' NOISE'); require('http').createServer((q, s) => ` +
      `{ s.statusCode = q.url.startsWith('/json/') ? 404 : 200; s.end(); }).listen(${port}, '127.0.0.1')"`;
    try {
      const result = await runCli({}, ['--url', url, '--start-server', command, '--cdp-url', url]);
      expect(String(result.thrown)).toMatch(/CDP endpoint refused new target: HTTP 404/);
      expect(result.logged).toMatch(/starting dev server/);
      expect(`${result.logged}\n${result.errors}`).not.toMatch(/SERVER NOISE/);
      await vi.waitFor(async () => expect(await isUrlReachable(url)).toBe(false), { timeout: 5_000, interval: 100 });
    } finally {
      const pid = readPid(pidFile);
      if (pid !== undefined) killGroup(pid);
    }
  });
});

describe('config', () => {
  it('parses the full flag surface', () => {
    const { config, errors } = parseArgs([
      '--url', 'http://127.0.0.1:5174/',
      '--routes', '/login,/tasks',
      '--widths', '1440,320',
      '--themes', 'light,dark',
      '--theme-key', 'custom:key',
      '--out', 'shots',
      '--start-server', 'npm run dev:all',
      '--server-cwd', '/apps/best-app',
      '--fail-on-findings',
      '--no-screenshots',
    ]);
    expect(errors).toEqual([]);
    expect(config).toMatchObject({
      url: 'http://127.0.0.1:5174/',
      routes: ['/login', '/tasks'],
      widths: [1440, 320],
      themes: ['light', 'dark'],
      themeKey: 'custom:key',
      outDir: 'shots',
      startServer: 'npm run dev:all',
      serverCwd: '/apps/best-app',
      failOnFindings: true,
      screenshots: false,
    });
  });

  // APP-005 checks 1440, 768 and 390; LAY-002 needs the 320 px floor. The
  // matrix a flagless run sweeps, not the constants it is built from.
  it('sweeps the root route in both themes at the APP-005 widths and the LAY-002 floor by default', () => {
    const states = expandMatrix(parseArgs([]).config).map((s) => `${s.route} ${s.theme} ${s.width}`);
    expect(states).toEqual([
      '/ light 1440', '/ light 768', '/ light 390', '/ light 320',
      '/ dark 1440', '/ dark 768', '/ dark 390', '/ dark 320',
    ]);
  });

  // The shell restores its theme from `frontx:theme`
  // (template-shell src-app/app/themes/themePersistence.ts); Studio is a dev
  // tool and may be absent.
  it('seeds the theme under the key the shell reads by default', () => {
    expect(parseArgs([]).config.themeKey).toBe('frontx:theme');
  });

  // The runner writes Studio's key as JSON, which would overwrite the raw id
  // the check then reads back: every state would report a mismatch.
  it('rejects Studio\'s key as --theme-key and names the shell key', () => {
    const { config, errors } = parseArgs(['--theme-key', 'frontx:studio:theme']);
    expect(errors).toEqual([expect.stringMatching(/frontx:studio:theme is FrontX Studio's own key.*frontx:theme/)]);
    expect(config.themeKey).toBe('frontx:theme');
  });

  // The shell's Vite listens on `localhost`, which can be ::1 only.
  it('attaches to the dev server at Vite\'s default host', () => {
    expect(DEFAULTS.url).toBe('http://localhost:5173/');
  });

  it('applies defaults and rejects unknown flags and bad values', () => {
    expect(parseArgs([]).config.failOnFindings).toBe(false);
    // Screenshots are opt-in: findings.json is the evidence channel.
    expect(parseArgs([]).config.screenshots).toBe(false);
    expect(parseArgs(['--screenshots']).config.screenshots).toBe(true);
    expect(parseArgs(['--nope']).errors[0]).toMatch(/unknown flag/);
    expect(parseArgs(['--widths', '1440,huge']).errors[0]).toMatch(/positive integers/);
    // parseInt would silently truncate these; the parser must refuse them.
    expect(parseArgs(['--widths', '1.5']).errors[0]).toMatch(/positive integers/);
    expect(parseArgs(['--widths', '1440px']).errors[0]).toMatch(/positive integers/);
    expect(parseArgs(['--settle-ms', '700ms']).errors[0]).toMatch(/non-negative integer/);
    expect(parseArgs(['--sweep-timeout-ms', '1e3']).errors[0]).toMatch(/non-negative integer/);
    expect(parseArgs(['--settle-ms', ' 700 ']).config.settleMs).toBe(700);
    expect(parseArgs(['--routes']).errors[0]).toMatch(/needs a value/);
  });

  // The wait that bounds the checker's console line also bounds the screen
  // wait and, through it, the wait for the shell's screen container (the
  // screen wait and the cap on the container grace both sit in
  // runner/cli.mjs), so the flag's usage text has to name all three.
  it('documents every wait --sweep-timeout-ms bounds', () => {
    const line = USAGE.split('\n').find((l) => l.includes('--sweep-timeout-ms'));
    expect(line).toBeDefined();
    // The sentence wraps over two lines in the text, so compare it unwrapped.
    expect(USAGE.replace(/\s+/g, ' ')).toMatch(
      /Max wait for the checker's console line, for the screen, and for the shell's container/,
    );
  });

  it('expands the matrix route-outermost, width-innermost', () => {
    const states = expandMatrix({ routes: ['/a'], themes: ['light', 'dark'], widths: [1440, 320] });
    expect(states).toEqual([
      { route: '/a', label: '/a', theme: 'light', width: 1440 },
      { route: '/a', label: '/a', theme: 'light', width: 320 },
      { route: '/a', label: '/a', theme: 'dark', width: 1440 },
      { route: '/a', label: '/a', theme: 'dark', width: 320 },
    ]);
  });

  // The label a state prints and stores is the route's own identity
  // (runner/config.mjs routeLabel): a token in the route reaches no output,
  // and two routes that differ only behind their first `?` or `#` keep two
  // labels - the digest mark, not the order of `--routes`, tells them apart -
  // so neither the screenshot nor the baseline of one replaces the other's.
  it('labels every state by its own route, and keeps two like routes two identities', () => {
    const states = expandMatrix({
      routes: ['/?screen=orders&token=made-up-1', '/?screen=orders;id=5&token=made-up-1', '/'],
      themes: ['light'],
      widths: [1440],
    });
    const [orders, params, root] = states.map((s) => s.label);
    expect(root).toBe('/');
    expect(orders).toBe('/?screen=orders [56450140]');
    expect(params).not.toBe(orders);
    expect(params).toMatch(/^\/\?screen=orders \[[0-9a-f]{8}\]$/);
    expect(states.map((s) => s.route)).toEqual([
      '/?screen=orders&token=made-up-1',
      '/?screen=orders;id=5&token=made-up-1',
      '/',
    ]);
    // The screenshot name comes from the label and stays a valid file name.
    expect(shotName(orders, 'light', 1440)).toBe('screen-orders-56450140-light-1440.png');
    expect(shotName(params, 'light', 1440)).toMatch(/^screen-orders-[0-9a-f]{8}-light-1440\.png$/);
  });

  // The digest mark is the first 8 hex digits of the SHA-256 of the part the
  // cut took away, exactly as the route gave it, so two routes that differ
  // only behind their first `?` or `#` keep two labels.
  it('marks a cut label with the digest of the part the cut took away', () => {
    const digestOf = (cut: string) => createHash('sha256').update(cut).digest('hex').slice(0, 8);
    expect(routeLabel('/both?view=a')).toBe(`/both [${digestOf('?view=a')}]`);
    expect(routeLabel('/both?view=b')).toBe(`/both [${digestOf('?view=b')}]`);
    expect(routeLabel('/both?view=a')).not.toBe(routeLabel('/both?view=b'));
    expect(routeLabel('/both#/orders')).toBe(`/both [${digestOf('#/orders')}]`);
    expect(routeLabel('/?screen=orders&token=made-up-1')).toBe(
      `/?screen=orders [${digestOf('?screen=orders&token=made-up-1')}]`,
    );
    // The login goes the way of the query: the label names the address, and
    // the mark stands for what was cut.
    expect(routeLabel('http://user:secret@h.test/a?x=1')).toBe(`http://h.test/a [${digestOf('?x=1')}]`);
  });

  // A route with nothing cut keeps the label it always had, with no mark: a
  // bare address, and a query that names a screen the router reads. A
  // parameter behind the screen name is cut, as it always was, so that label
  // carries the mark.
  it('keeps the label of a route with nothing cut whole, with no mark', () => {
    expect(routeLabel('/')).toBe('/');
    expect(routeLabel('/both')).toBe('/both');
    expect(routeLabel('/tasks')).toBe('/tasks');
    expect(routeLabel('/?screen=orders')).toBe('/?screen=orders');
    expect(routeLabel('/?screen=orders;tab=open')).toMatch(/^\/\?screen=orders \[[0-9a-f]{8}\]$/);
  });

  // The cut reads the structure of the route: the first `?` or `#` decides,
  // so a quote or a space in a query value ends nothing, and the mark holds
  // no value - the digest of the part cut away, which a short guessable value
  // could still be confirmed against.
  it('cuts a quoted or spaced query value by the structure of the route', () => {
    const label = routeLabel('/shell?q="MADE UP"');
    expect(label).toMatch(/^\/shell \[[0-9a-f]{8}\]$/);
    expect(label).not.toContain('MADE UP');
    expect(routeLabel('/a?x=hello world&token=made-up-1')).toMatch(/^\/a \[[0-9a-f]{8}\]$/);
  });

  // A route that itself ends in the mark shape is no label: a text is a
  // label only when what stands before the mark is itself unchanged by
  // routeLabel; anything else is a route and is cut like any route.
  it('cuts a route that ends in the mark shape when the part before it is no label', () => {
    const digestOf = (cut: string) => createHash('sha256').update(cut).digest('hex').slice(0, 8);
    const cut = '?token=MADEUP [abcdef12]';
    expect(routeLabel(`/x${cut}`)).toBe(`/x [${digestOf(cut)}]`);
    // A label reads back as itself: what stands before its mark is the label
    // of a route with nothing cut.
    expect(routeLabel('/both [abcdef12]')).toBe('/both [abcdef12]');
    expect(routeLabel('/x [abcdef12]')).toBe('/x [abcdef12]');
  });

  // A label given back to routeLabel comes out unchanged: the digest mark is
  // recognised, so a waiver may name the printed label and a baseline's
  // stored label reads back as itself.
  it('gives a label back unchanged, over the labels of all test routes', () => {
    const routes = [
      '/',
      '/both',
      '/both?view=a',
      '/both?view=b',
      '/both#/orders',
      '/both#/tasks',
      '/?screen=orders',
      '/?screen=orders&token=made-up-1',
      '/?screen=orders;tab=open',
      '/hash?v=a',
      '/shell?q="MADE UP"',
      'http://user:secret@h.test/a?x=1',
      '/?a=1',
      '/?a=2',
    ];
    for (const route of routes) expect(routeLabel(routeLabel(route)), route).toBe(routeLabel(route));
  });

  // Two identical routes are the same state twice, and the order of --routes
  // changes no identity: the label is a function of the route alone.
  it('gives identical routes one label twice, and keeps labels over a reorder', () => {
    const twice = expandMatrix({ routes: ['/a', '/a'], themes: ['light'], widths: [1440] });
    expect(twice.map((s) => s.label)).toEqual(['/a', '/a']);
    const one = expandMatrix({ routes: ['/both?view=a', '/both?view=b'], themes: ['light'], widths: [1] });
    const other = expandMatrix({ routes: ['/both?view=b', '/both?view=a'], themes: ['light'], widths: [1] });
    const labelOf = (states: typeof one, route: string) => states.find((s) => s.route === route)?.label;
    expect(labelOf(one, '/both?view=a')).toBe(labelOf(other, '/both?view=a'));
    expect(labelOf(one, '/both?view=b')).toBe(labelOf(other, '/both?view=b'));
    expect(labelOf(one, '/both?view=a')).not.toBe(labelOf(one, '/both?view=b'));
  });

  it('parses --menu labels for action-mounted shells', () => {
    const { config, errors } = parseArgs(['--menu', 'Overview, Audit Log']);
    expect(errors).toEqual([]);
    expect(config.menus).toEqual(['Overview', 'Audit Log']);
    expect(parseArgs([]).config.menus).toEqual([]);
  });

  // A run that cannot name a screen measures `/` and ends clean: the same
  // refusal an empty --routes gets, and only when the flag was given.
  it('refuses a --menu that resolves to an empty list, and only then', () => {
    for (const value of ['', ',', ' , ']) {
      const { config, errors } = parseArgs(['--menu', value]);
      expect(errors, value).toEqual(['--menu resolved to an empty list']);
      expect(config.menus, value).toEqual([]);
    }
    expect(parseArgs([]).errors).toEqual([]);
  });

  // The person's word that this project's pages have no screen container on
  // purpose; off by default, and the usage text is where a person meets it.
  it('parses --no-shell as an off-by-default flag and documents it', () => {
    expect(parseArgs([]).config.noShell).toBe(false);
    expect(parseArgs(['--no-shell']).config.noShell).toBe(true);
    expect(USAGE).toMatch(/--no-shell/);
  });

  // A run addresses a screen either by a composed --routes address or by
  // walking --menu; the address list is what the loop loads, so a comma list
  // must come out as one request per screen.
  it('takes every address of a comma --routes list as the screen to open', () => {
    const { config, errors } = parseArgs(['--routes', '/?screen=login,/?screen=tasks']);
    expect(errors).toEqual([]);
    expect(config.routes).toEqual(['/?screen=login', '/?screen=tasks']);
  });

  it('runs --start-server from the flag, then npm invocation dir, then cwd', () => {
    // npm runs workspace scripts with cwd inside the package, where the app's
    // dev script does not exist — INIT_CWD points back at the invocation dir.
    expect(resolveServerCwd({ serverCwd: '/explicit' }, { INIT_CWD: '/root' }, '/pkg')).toBe('/explicit');
    expect(resolveServerCwd({ serverCwd: '' }, { INIT_CWD: '/root' }, '/pkg')).toBe('/root');
    expect(resolveServerCwd({ serverCwd: '' }, {}, '/pkg')).toBe('/pkg');
  });

  it('resolves --out, --baseline, --waivers and --server-cwd against the project root', () => {
    const { config } = parseArgs(['--waivers', 'w.json', '--baseline', '/abs/b.json', '--server-cwd', 'app']);
    expect(config.waivers).toBe('w.json');
    expect(resolvePaths(config, '/repo')).toMatchObject({
      outDir: '/repo/design-verify-report',
      baseline: '/abs/b.json',
      waivers: '/repo/w.json',
      serverCwd: '/repo/app',
    });
    expect(resolvePaths(parseArgs([]).config, '/repo')).toMatchObject({ baseline: '', waivers: '', serverCwd: '' });
  });

  it('names screenshots stably, with a root fallback slug', () => {
    expect(shotName('/tasks', 'dark', 320)).toBe('tasks-dark-320.png');
    expect(shotName('/a/b?c=1', 'light', 1440)).toBe('a-b-c-1-light-1440.png');
    expect(routeSlug('/')).toBe('root');
  });
});

describe('theme', () => {
  const pageWith = (storage: Map<string, string>, attributes: Record<string, string> = {}) => ({
    localStorage: {
      setItem: (key: string, value: string) => void storage.set(key, String(value)),
      getItem: (key: string) => storage.get(key) ?? null,
    },
    document: { documentElement: { getAttribute: (name: string) => attributes[name] ?? null } },
  });

  // The shell reads a raw id; Studio reads its own key as JSON and applies
  // it over the shell's after mount, so a stale Studio value would win.
  it('stores the raw theme id under the shell key and the JSON id under Studio\'s key', () => {
    const storage = new Map([[STUDIO_THEME_KEY, '"light"']]);
    vm.runInNewContext(themeSeedExpression('frontx:theme', 'dark'), pageWith(storage));
    expect(Object.fromEntries(storage)).toEqual({ 'frontx:theme': 'dark', 'frontx:studio:theme': '"dark"' });
  });

  it('reads data-theme-id, data-theme and the stored id from the page', () => {
    const storage = new Map([['frontx:theme', 'dark']]);
    const page = pageWith(storage, { 'data-theme-id': 'dracula', 'data-theme': 'dark' });
    const value = vm.runInNewContext(appliedThemeExpression('frontx:theme'), page);
    expect({ ...value }).toEqual({ id: 'dracula', attribute: 'dark', stored: 'dark' });
  });

  // Only the id the app stamps decides; storage is the runner's own input.
  it('measures a state whose page stamps the requested id', () => {
    const read = { value: { id: 'dracula', attribute: 'dark', stored: 'dark' } };
    expect(themeMismatch('dracula', read, 'frontx:theme')).toBeUndefined();
  });

  it('fails a state whose page stamps another id, whatever storage holds', () => {
    const read = { value: { id: 'default', attribute: 'light', stored: 'drakula' } };
    expect(themeMismatch('drakula', read, 'frontx:theme')).toBe(
      'theme not applied: requested "drakula", the page shows data-theme-id="default" (data-theme="light"; ' +
        'localStorage "frontx:theme" holds "drakula"); is "frontx:theme" the key the app restores its theme from, ' +
        'and "drakula" a registered theme id?',
    );
  });

  it('fails a state whose page does not stamp data-theme-id, and says the app must', () => {
    const result = themeMismatch('dark', { value: { id: null, attribute: 'dark', stored: 'dark' } }, 'frontx:theme');
    expect(result).toMatch(/^theme not confirmed: requested "dark", the page has no data-theme-id on <html>/);
    expect(result).toMatch(/the app must stamp the applied theme's registry id there/);
    expect(result).toMatch(/references\/verify\.md, "Theme id stamp"/);
  });

  // The whole round trip with the shell's own boot code: the runner seeds the
  // id, the shell's applyPersistedTheme (src-app/app/themes/themePersistence.ts,
  // three directories up in the composed app) restores it into a registry
  // holding the shell's ids, stampAppliedThemeId (themeIdAttribute.ts) names
  // the theme that took on <html>, and the runner reads back what the page
  // shows. An id the registry does not hold boots the fallback, so the run is
  // an environment failure, never a clean pass in the fallback theme.
  // A project seeded from an older shell has no themeIdAttribute.ts, so these
  // tests skip there, saying why, instead of failing to load the module.
  const shellThemes = new URL('../../../app/themes/', import.meta.url);
  const shellModules = ['themePersistence.ts', 'themeIdAttribute.ts'];
  const shellMissing = shellModules.filter((file) => !fs.existsSync(new URL(file, shellThemes)));
  const shellPresent = shellMissing.length === 0;
  const skipReason = shellPresent ? '' : ` (skipped: an older shell, no src-app/app/themes/${shellMissing.join(' or ')})`;

  describe.skipIf(!shellPresent)(`round trip through the shell boot${skipReason}`, () => {
    afterEach(() => vi.unstubAllGlobals());

    async function boot(requested: string, themeKey = 'frontx:theme') {
      const [{ applyPersistedTheme }, { stampAppliedThemeId }] = await Promise.all(
        shellModules.map((file) => import(/* @vite-ignore */ new URL(file, shellThemes).href)),
      );
      const storage = new Map<string, string>();
      const attributes: Record<string, string> = {};
      const appearance: Record<string, string> = { default: 'light', light: 'light', dark: 'dark', dracula: 'dark' };
      vm.runInNewContext(themeSeedExpression(themeKey, requested), pageWith(storage));
      const page = pageWith(storage, attributes);
      vi.stubGlobal('window', { localStorage: page.localStorage });
      vi.stubGlobal('document', {
        documentElement: {
          setAttribute: (name: string, value: string) => void (attributes[name] = value),
          removeAttribute: (name: string) => void delete attributes[name],
        },
      });

      // The registry surface applyPersistedTheme uses, keyed by the shell's ids.
      let current: { id: string } | undefined;
      const listeners: Array<() => void> = [];
      const registry = {
        get: (id: string) => (id in appearance ? { id } : undefined),
        getCurrent: () => current,
        apply: (id: string) => {
          current = { id };
          attributes['data-theme'] = appearance[id];
          for (const listener of listeners) listener();
        },
        subscribe: (listener: () => void) => void listeners.push(listener),
      };
      applyPersistedTheme(registry, 'default');
      stampAppliedThemeId(registry);

      const applied = { value: vm.runInNewContext(appliedThemeExpression(themeKey), page) };
      const state = sweepState({ route: '/', theme: requested, width: 1440 }, {
        applied, themeKey, sweep: { value: [] }, gateFor: () => 'APP-005', waivers: [], coversState: () => false,
      });
      return { state, code: exitCode(buildReport({ baseUrl: 'u', themeKey }, [state]), { failOnFindings: true }) };
    }

    it('fails the run as an environment failure for an id the shell has not registered', async () => {
      const { state, code } = await boot('drakula');
      expect(state.environmentError).toMatch(/requested "drakula", the page shows data-theme-id="default" \(data-theme="light"/);
      expect(code).toBe(2);
    });

    // The shell never reads the seeded key, but the runner's own seed sits
    // there: only the stamped id can tell the page booted the fallback.
    it('fails the run for an unused --theme-key, whatever the runner seeded there', async () => {
      const { state, code } = await boot('drakula', 'unused:key');
      expect(state.environmentError).toMatch(/requested "drakula", the page shows data-theme-id="default"/);
      expect(state.environmentError).toMatch(/localStorage "unused:key" holds "drakula"/);
      expect(code).toBe(2);
    });

    it('passes a registered custom id', async () => {
      const { state, code } = await boot('dracula');
      expect(state).toMatchObject({ appliedTheme: 'dracula' });
      expect(state.environmentError).toBeUndefined();
      expect(code).toBe(0);
    });
  });
});

describe('sweepState', () => {
  const gateFor = gateLookup(readSkillJson('rules/render-check.json'));
  const input = (applied: object, sweep: object) => ({
    applied, themeKey: 'frontx:theme', sweep, gateFor, waivers: [], coversState: () => false,
  });
  const defect = { id: 'page-horizontal-scroll', detail: '12px' };

  it('fills a state from the sweep of a page in the requested theme', () => {
    const state = sweepState(
      { route: '/', theme: 'dark', width: 1440 },
      input({ value: { id: 'dark', attribute: 'dark', stored: 'dark' } }, { value: [defect] }),
    );
    expect(state).toEqual({
      route: '/', theme: 'dark', width: 1440, appliedTheme: 'dark',
      findings: [{ ...defect, gate: 'LAY-002' }], needsReview: [],
    });
  });

  // The defect sweep ran, but on the light theme: never clean for dark.
  it('fails a state whose page is in another theme, whatever the sweep found', () => {
    const state = sweepState(
      { route: '/', theme: 'dark', width: 1440 },
      input({ value: { id: 'light', attribute: 'light', stored: 'light' } }, { value: [] }),
    );
    expect(state).not.toHaveProperty('findings');
    expect(state.appliedTheme).toBe('light');
    expect(state.environmentError).toMatch(/^theme not applied: requested "dark", the page shows data-theme-id="light"/);
    const report = buildReport({ baseUrl: 'u', themeKey: 'frontx:theme' }, [state]);
    expect(report.summary).toMatchObject({ statesClean: 0 });
    expect(exitCode(report, { failOnFindings: false })).toBe(2);
  });

  it('keeps the sweep failures it reported before', () => {
    const inDark = { value: { id: 'dark', attribute: 'dark', stored: 'dark' } };
    const record = () => ({ route: '/', theme: 'dark', width: 1440 });
    expect(sweepState(record(), input(inDark, { error: 'TypeError: window.__frontxDesignDefects is not a function' })).environmentError).toMatch(
      /^window\.__frontxDesignDefects is unavailable/,
    );
    expect(sweepState(record(), input(inDark, { error: 'boom' })).environmentError).toBe('sweep threw: boom');
    expect(sweepState(record(), input(inDark, { value: 3 })).environmentError).toBe('sweep returned a non-array: 3');
  });
});

describe('report', () => {
  const clean = { route: '/', theme: 'light', width: 1440, findings: [] };
  const dirty = {
    route: '/',
    theme: 'dark',
    width: 320,
    findings: [{ id: 'page-horizontal-scroll', detail: 'body overflows' }, { id: 'tiny-text', detail: '8px' }],
  };
  const broken = { route: '/x', theme: 'light', width: 1440, environmentError: 'checker unavailable' };

  it('aggregates counts by rule and separates environment failures', () => {
    const report = buildReport({ baseUrl: 'http://x/', themeKey: 'k' }, [clean, dirty, broken]);
    expect(report.summary).toEqual({
      statesRun: 3,
      statesClean: 1,
      environmentFailures: 1,
      screenshotFailures: 0,
      totalFindings: 2,
      needsReview: 0,
      waived: 0,
      byRule: { 'page-horizontal-scroll': 1, 'tiny-text': 1 },
      byGate: {},
    });
    expect(summaryLines(report).join('\n')).toContain('ENVIRONMENT /x light 1440px');
  });

  // A check the checker could not decide (axe's incomplete contrast) is not a
  // defect, so it neither counts as a finding nor gates --fail-on-findings;
  // it is not a pass either, so its state is not clean.
  it('keeps undecided checks out of the findings and their state out of clean', () => {
    const meta = { baseUrl: 'u', themeKey: 'k' };
    const undecided = { id: 'axe-incomplete/color-contrast', detail: 'background gradient', target: 'p.synced', kind: 'needs-review' };
    const defect = { id: 'tiny-text', detail: '8px' };
    expect(splitSweep([defect, undecided])).toEqual({ findings: [defect], needsReview: [undecided] });

    const review = { route: '/', theme: 'light', width: 320, ...splitSweep([undecided]) };
    const report = buildReport(meta, [clean, review]);
    expect(report.summary).toMatchObject({ statesRun: 2, statesClean: 1, totalFindings: 0, needsReview: 1, byRule: {} });
    expect(exitCode(report, { failOnFindings: true })).toBe(0);
    expect(exitCode(report, { failOnFindings: true }, diffReports(report, report))).toBe(0);
    const summary = summaryLines(report).join('\n');
    expect(summary).toContain('0 finding(s), 1 needing review');
    expect(summary).toContain('NEEDS REVIEW / light 320px: axe-incomplete/color-contrast @ p.synced');
  });

  // The gate comes from the skill's rules/render-check.json, the one table.
  it('tags every entry with its gate, unmapped ids included', () => {
    const gateFor = gateLookup(readSkillJson('rules/render-check.json'));
    expect(gateFor('page-horizontal-scroll')).toBe('LAY-002');
    expect(gateFor('axe/color-contrast')).toBe('COL-001');
    expect(gateFor('axe/heading-order')).toBe('unmapped');
    const { findings, needsReview } = splitSweep(
      [{ id: 'tiny-text' }, { id: 'axe-incomplete/color-contrast', kind: 'needs-review' }],
      gateFor,
    );
    expect(findings).toEqual([{ id: 'tiny-text', gate: 'TYP-001' }]);
    expect(needsReview[0].gate).toBe('COL-001');
    const report = buildReport({ baseUrl: 'u', themeKey: 'k' }, [{ route: '/', theme: 'light', width: 320, findings }]);
    expect(report.summary.byGate).toEqual({ 'TYP-001': 1 });
    expect(summaryLines(report).join('\n')).toContain('gate TYP-001: 1');
  });

  // A waived finding leaves the findings, so it neither gates nor enters the
  // baseline diff, but the report keeps it with the reason.
  it('moves waived findings out of the findings and keeps them in the report', () => {
    const registry = readSkillJson('rules/quality-gates.json');
    const waivers = parseWaivers(
      {
        waivers: [
          { gate: 'LAY-005', screen: { route: '/orders-screen' }, reason: 'Two kit sizes on purpose.' },
          { gate: 'LAY-005', screen: { route: '/quiet' }, reason: 'Unused.' },
          { gate: 'LAY-005', screen: { source: 'src/**' }, reason: 'For the static check.' },
          { gate: 'LAY-005', screen: { route: '/never-swept' }, reason: 'Not exercised.' },
        ],
      },
      registry,
      { file: 'design-waivers.json', today: '2026-11-06' },
    );
    const mismatch = { id: 'control-height-mismatch', gate: 'LAY-005', target: 'div.row' };
    const tiny = { id: 'tiny-text', gate: 'TYP-001', target: 'p' };
    const states = [
      { route: '/orders-screen', theme: 'light', width: 1440, findings: [mismatch, tiny] },
      { route: '/other', theme: 'light', width: 1440, findings: [mismatch] },
      { route: '/quiet', theme: 'light', width: 1440, findings: [] },
    ];
    waiveStates(states, waivers, coversRendered('route'));
    expect(states[0].findings).toEqual([tiny]);
    expect(states[0]).toMatchObject({ waived: [{ ...mismatch, waiver: { index: 0, reason: 'Two kit sizes on purpose.' } }] });
    expect(states[1].findings).toEqual([mismatch]);

    const report = buildReport(
      {
        baseUrl: 'u',
        themeKey: 'k',
        waivers: waiverReport(
          { file: 'design-waivers.json', waivers },
          { mode: 'route', gates: ['LAY-005', 'TYP-001'], exercised: measuredScreens(states) },
        ),
      },
      states,
    );
    expect(report.summary).toMatchObject({ totalFindings: 2, waived: 1 });
    expect(report.waivers).toMatchObject({
      applied: 1,
      notApplicable: [
        { index: 2, needs: 'needs screen.route or screen.menu' },
        { index: 3, needs: 'needs --routes /never-swept' },
      ],
    });
    expect((report.waivers as { unused: Array<{ index: number }> }).unused.map((w) => w.index)).toEqual([1]);
    const lines = summaryLines(report).join('\n');
    expect(lines).toContain('2 finding(s), 0 needing review, 1 waived');
    expect(lines).toContain('WAIVED /orders-screen light 1440px: LAY-005 control-height-mismatch @ div.row - waiver #0: Two kit sizes on purpose.');
    expect(lines).toContain('UNUSED WAIVER #1 LAY-005 (route /quiet): matched no finding in this run');
    // A route the run never swept is no evidence the deviation is gone.
    expect(lines).toContain('WAIVER #3 LAY-005 (route /never-swept): not applicable to this run (needs --routes /never-swept)');
    expect(lines).not.toContain('UNUSED WAIVER #3');
    // Against a baseline that has all three, the waived one reads as resolved, never new.
    const before = buildReport({ baseUrl: 'u', themeKey: 'k' }, [
      { route: '/orders-screen', theme: 'light', width: 1440, findings: [mismatch, tiny] },
      { route: '/other', theme: 'light', width: 1440, findings: [mismatch] },
    ]);
    const diff = diffReports(before, report);
    expect(diff.new).toEqual([]);
    expect(exitCode(report, { failOnFindings: true }, diff)).toBe(0);
  });

  it('judges render waivers only against screens with a measured sweep', () => {
    const registry = readSkillJson('rules/quality-gates.json');
    const waivers = parseWaivers(
      {
        waivers: [
          { gate: 'LAY-005', screen: { route: '/login' }, reason: 'Measured, nothing matched.' },
          { gate: 'LAY-005', screen: { route: '/orders' }, reason: 'Never asked for.' },
          { gate: 'LAY-005', screen: { route: '/broken' }, reason: 'Asked for, never measured.', until: '2026-01-01' },
        ],
      },
      registry,
      { file: 'design-waivers.json', today: '2026-11-06' },
    );
    const states = [
      { route: '/login', theme: 'light', width: 1440, findings: [] },
      { route: '/broken', theme: 'light', width: 1440, environmentError: 'page did not load' },
      { check: 'design-md-contrast', route: 'DESIGN.md', theme: 'light', findings: [] },
    ];
    expect(measuredScreens(states)).toEqual(['/login']);
    const section = waiverReport(
      { file: 'design-waivers.json', waivers },
      { mode: 'route', gates: ['LAY-005'], exercised: measuredScreens(states), requested: ['/login', '/broken'] },
    );
    expect(section?.unused.map((w) => w.index)).toEqual([0]);
    expect(section?.notApplicable.map((w) => [w.index, w.needs])).toEqual([
      [1, 'needs --routes /orders'],
      [2, 'needs a measured state of /broken; each one had an environment failure'],
    ]);
    expect(waiverLines(section).join('\n')).toContain(
      'WAIVER #2 LAY-005 (route /broken): not applicable to this run ' +
        '(needs a measured state of /broken; each one had an environment failure), expired after 2026-01-01',
    );
    const menu = parseWaivers(
      { waivers: [{ gate: 'LAY-005', screen: { menu: 'Billing' }, reason: 'Not swept.' }] },
      registry,
      { file: 'design-waivers.json', today: '2026-11-06' },
    );
    const menuSection = waiverReport(
      { file: 'design-waivers.json', waivers: menu },
      { mode: 'menu', gates: ['LAY-005'], exercised: ['Orders'], requested: ['Orders'] },
    );
    expect(menuSection?.notApplicable.map((w) => w.needs)).toEqual(['needs --menu Billing']);
    expect(menuSection?.unused).toEqual([]);
  });

  it('parses --baseline as a value flag', () => {
    expect(parseArgs(['--baseline', 'prior/findings.json']).config.baseline).toBe(
      'prior/findings.json',
    );
    expect(parseArgs([]).config.baseline).toBe('');
    expect(parseArgs(['--baseline']).errors[0]).toMatch(/needs a value/);
  });

  it('diffs runs by state + rule + target, ignoring the jittery detail text', () => {
    const meta = { baseUrl: 'u', themeKey: 'k' };
    const finding = (id: string, target: string, detail: string) => ({ id, target, detail });
    const baseline = buildReport(meta, [
      {
        route: '/a', theme: 'light', width: 320,
        findings: [finding('tiny-text', 'p.hint', '8px'), finding('clipped-text', 'h1', 'clip')],
      },
    ]);
    const current = buildReport(meta, [
      {
        route: '/a', theme: 'light', width: 320,
        // Same identity as the baseline's tiny-text, different measurement.
        findings: [finding('tiny-text', 'p.hint', '9px'), finding('skipped-heading', 'h3', 'h1->h3')],
      },
      // A state the baseline never swept: its findings count as new.
      { route: '/b', theme: 'dark', width: 1440, findings: [finding('tiny-text', 'em', '7px')] },
    ]);
    const diff = diffReports(baseline, current);
    expect(diff.carriedOver).toBe(1);
    expect(diff.new.map((f) => [f.route, f.id])).toEqual([
      ['/a', 'skipped-heading'],
      ['/b', 'tiny-text'],
    ]);
    expect(diff.resolved.map((f) => f.id)).toEqual(['clipped-text']);
    expect(diff.unverified).toEqual([]);
    expect(summaryLines(current, diff).join('\n')).toContain(
      '2 new, 1 resolved, 0 unverified, 1 carried over',
    );

    // With a baseline, --fail-on-findings gates on new findings only.
    expect(exitCode(current, { failOnFindings: true }, diff)).toBe(1);
    const allKnown = diffReports(current, current);
    expect(exitCode(current, { failOnFindings: true }, allKnown)).toBe(0);
    expect(exitCode(current, { failOnFindings: true })).toBe(1);
  });

  // Two identical cards each missing padding are two findings with one key.
  // A plain Map would keep one and let the second instance arrive unreported,
  // so a baseline with one and a run with two must report the extra as new,
  // and a run that drops from two to one must report one resolved, not zero.
  it('compares findings as a multiset: extra instances are new, fewer are resolved', () => {
    const meta = { baseUrl: 'u', themeKey: 'k' };
    const pad = { id: 'card-missing-padding', target: 'div.card', detail: 'left 0px' };
    const state = (findings: object[]) => ({ route: '/a', theme: 'light', width: 320, findings });
    const one = buildReport(meta, [state([pad])]);
    const two = buildReport(meta, [state([pad, pad])]);

    const grew = diffReports(one, two);
    expect(grew.new).toEqual([expect.objectContaining({ id: 'card-missing-padding', count: 1 })]);
    expect(grew.resolved).toEqual([]);
    expect(grew.carriedOver).toBe(1);
    expect(exitCode(two, { failOnFindings: true }, grew)).toBe(1);
    expect(summaryLines(two, grew).join('\n')).toContain('1 new, 0 resolved, 0 unverified, 1 carried over');

    const shrank = diffReports(two, one);
    expect(shrank.new).toEqual([]);
    expect(shrank.resolved).toEqual([expect.objectContaining({ id: 'card-missing-padding', count: 1 })]);
    expect(shrank.carriedOver).toBe(1);

    // Both instances new at once: the count travels with the entry and the
    // summary line shows the multiplicity.
    const fromNothing = diffReports(buildReport(meta, [state([])]), two);
    expect(fromNothing.new).toEqual([expect.objectContaining({ count: 2 })]);
    expect(summaryLines(two, fromNothing).join('\n')).toContain('NEW /a light 320px: card-missing-padding @ div.card (x2)');
  });

  // Absence is only evidence when the state was re-observed. A baseline
  // finding whose state hit an environment error now, or was left out of a
  // narrower matrix, is unverified - never resolved.
  it('does not resolve findings in states the current run did not complete', () => {
    const meta = { baseUrl: 'u', themeKey: 'k' };
    const f = { id: 'tiny-text', target: 'p.hint', detail: '8px' };
    const baseline = buildReport(meta, [
      { route: '/a', theme: 'light', width: 320, findings: [f] },
      { route: '/b', theme: 'dark', width: 1440, findings: [f] },
      { route: '/c', theme: 'light', width: 768, findings: [f] },
    ]);
    const current = buildReport(meta, [
      // /a re-observed clean: resolved.
      { route: '/a', theme: 'light', width: 320, findings: [] },
      // /b could not be swept: unverified, not resolved.
      { route: '/b', theme: 'dark', width: 1440, environmentError: 'checker unavailable' },
      // /c not in this run's matrix at all: unverified.
    ]);
    const diff = diffReports(baseline, current);
    expect(diff.resolved.map((e) => e.route)).toEqual(['/a']);
    expect(diff.unverified.map((e) => e.route)).toEqual(['/b', '/c']);
    expect(diff.new).toEqual([]);
    const lines = summaryLines(current, diff).join('\n');
    expect(lines).toContain('0 new, 1 resolved, 2 unverified, 0 carried over');
    expect(lines).toContain('UNVERIFIED /b dark 1440px: tiny-text @ p.hint');
    expect(lines).toContain('UNVERIFIED /c light 768px: tiny-text @ p.hint');
    // The environment failure still owns the exit code.
    expect(exitCode(current, { failOnFindings: true }, diff)).toBe(2);
  });

  // React's generated ids (useId) change on every run and stand inside longer
  // targets, so they must not make a finding read as new; the report keeps
  // the target as seen.
  it('compares targets with React-generated ids as one, and keeps the target as seen', () => {
    const meta = { baseUrl: 'u', themeKey: 'k' };
    const state = (findings: object[]) => ({ route: '/a', theme: 'light', width: 320, findings });
    const run = (target: string) => buildReport(meta, [state([{ id: 'tiny-text', target, detail: 'd' }])]);

    // The same finding, React having rolled its id between the runs: the
    // underscore form inside a longer id, the bare colon form, and the
    // CSS-escaped colon form a selector carries.
    for (const [before, after] of [
      ['div#base-ui-_r_1i_.card', 'div#base-ui-_r_7f_.card'],
      ['li\\:r3\\: > p', 'li\\:rk\\: > p'],
      ['[data-testid="x"]:r4:', '[data-testid="x"]:ra:'],
    ] as const) {
      const diff = diffReports(run(before), run(after));
      expect(diff.new).toEqual([]);
      expect(diff.resolved).toEqual([]);
      expect(diff.carriedOver).toBe(1);
    }

    // findings.json keeps the target as the page gave it.
    const kept = run('div#base-ui-_r_1i_.card');
    expect(kept.states[0]?.findings?.[0]?.target).toBe('div#base-ui-_r_1i_.card');

    // What differs outside a generated id is still a different finding.
    const changed = diffReports(run('div#_r_1i_.card'), run('div#_r_1i_.row'));
    expect(changed.new).toHaveLength(1);
    expect(changed.new[0]).toMatchObject({ target: 'div#_r_1i_.row' });
    expect(changed.resolved).toHaveLength(1);
  });

  // The whole `#id` part goes only when a tag name stands directly before
  // the `#`, the form describeElement writes its targets in; an id anywhere
  // else keeps the placeholder.
  it('drops a generated id that is the whole #id part, keeps the placeholder elsewhere', () => {
    expect(normalizeGeneratedIds('h3#_r_1i_')).toBe('h3');
    expect(normalizeGeneratedIds('h3#\\:r3\\:')).toBe('h3');
    expect(normalizeGeneratedIds('h3#_r_1i_.card')).toBe('h3.card');
    // A library id with the token inside it: the current run reports the
    // bare element, so an older report's longer form must read as one.
    expect(normalizeGeneratedIds('button#radix-:r1:')).toBe('button');
    expect(normalizeGeneratedIds('button#radix-:r1:-trigger')).toBe('button');
    expect(normalizeGeneratedIds('a#_r_1i_b')).toBe('a');
    // Not an id part, or not at its end: the placeholder stays.
    expect(normalizeGeneratedIds('[aria-labelledby=_r_1i_]')).toBe('[aria-labelledby=<generated-id>]');
    // The old form against the new one is the same finding, not a new one.
    const meta = { baseUrl: 'u', themeKey: 'k' };
    const run = (target: string) =>
      buildReport(meta, [{ route: '/a', theme: 'light', width: 320, findings: [{ id: 'tiny-text', target, detail: 'd' }] }]);
    const diff = diffReports(run('h3#_r_1i_'), run('h3'));
    expect(diff.new).toEqual([]);
    expect(diff.carriedOver).toBe(1);
  });

  // A comma ends an `#id` part like any other selector boundary: a target
  // that is a comma-joined selector list normalizes each part by the same
  // rule, so two runs that differ only in the generated ids read as one
  // finding.
  it('ends an #id part at a comma of a joined selector list', () => {
    expect(normalizeGeneratedIds('div#_r_1i_,div#_r_2i_')).toBe('div,div');
    // Parts with no tag name before the `#` keep their prefix and suffix,
    // the rule of the single-target case, now per part of the list.
    expect(normalizeGeneratedIds('#radix-\\:r1\\:-trigger,#radix-\\:r1\\:-content')).toBe(
      '#radix-<generated-id>-trigger,#radix-<generated-id>-content',
    );
    const meta = { baseUrl: 'u', themeKey: 'k' };
    const run = (target: string) =>
      buildReport(meta, [{ route: '/a', theme: 'light', width: 320, findings: [{ id: 'tiny-text', target, detail: 'd' }] }]);
    const diff = diffReports(run('div#_r_1i_,div#_r_2i_'), run('div,div'));
    expect(diff.new).toEqual([]);
    expect(diff.carriedOver).toBe(1);
  });

  // An axe target keeps its id: axe writes its own selector, whose `#id`
  // carries no tag name before it, so the placeholder takes the token's
  // place and the prefix and suffix around it stay. Two ids that differ
  // outside the generated token stay two different targets - a violation
  // moved from one element to the other is a new finding, not one carried
  // over.
  it('keeps the prefix and suffix of an axe id around the placeholder', () => {
    expect(normalizeGeneratedIds('#radix-\\:r1\\:-trigger')).toBe('#radix-<generated-id>-trigger');
    expect(normalizeGeneratedIds('#radix-\\:r1\\:-content')).toBe('#radix-<generated-id>-content');
    expect(normalizeGeneratedIds('#radix-:r1:-trigger')).toBe('#radix-<generated-id>-trigger');
    const meta = { baseUrl: 'u', themeKey: 'k' };
    const run = (target: string) =>
      buildReport(meta, [{ route: '/a', theme: 'light', width: 320, findings: [{ id: 'tiny-text', target, detail: 'd' }] }]);
    const diff = diffReports(run('#radix-\\:r1\\:-trigger'), run('#radix-\\:r1\\:-content'));
    expect(diff.new).toHaveLength(1);
    expect(diff.carriedOver).toBe(0);
  });

  it('exit codes: environment failure always wins; findings gate only when asked', () => {
    const meta = { baseUrl: 'u', themeKey: 'k' };
    expect(exitCode(buildReport(meta, [clean, dirty]), { failOnFindings: false })).toBe(0);
    expect(exitCode(buildReport(meta, [clean, dirty]), { failOnFindings: true })).toBe(1);
    expect(exitCode(buildReport(meta, [dirty, broken]), { failOnFindings: false })).toBe(2);
    expect(exitCode(buildReport(meta, [clean]), { failOnFindings: true })).toBe(0);
  });

  // A screenshot the run was asked for and could not produce is missing
  // evidence: the closing visual review cannot happen over it, so the state is
  // not clean and the run must not exit 0 - even when the sweep itself found
  // nothing and --fail-on-findings is off.
  it('treats a failed requested screenshot as incomplete verification (exit 2)', () => {
    const meta = { baseUrl: 'u', themeKey: 'k' };
    const shotLost = {
      route: '/', theme: 'light', width: 1440, findings: [], screenshotError: 'ENOSPC: disk full',
    };
    const report = buildReport(meta, [clean, shotLost]);
    expect(report.summary).toMatchObject({
      statesRun: 2,
      statesClean: 1,
      environmentFailures: 0,
      screenshotFailures: 1,
      totalFindings: 0,
    });
    expect(exitCode(report, { failOnFindings: false })).toBe(2);
    expect(exitCode(report, { failOnFindings: true }, diffReports(report, report))).toBe(2);
    expect(summaryLines(report).join('\n')).toContain('SCREENSHOT / light 1440px: ENOSPC: disk full');
    expect(summaryLines(report)[0]).toContain('1 screenshot failure(s)');
    // A captured screenshot is not a failure.
    const shotOk = { ...clean, screenshot: 'root-light-1440.png' };
    expect(buildReport(meta, [shotOk]).summary).toMatchObject({ statesClean: 1, screenshotFailures: 0 });
  });
});

// The state's own console window is the evidence an environment failure
// carries: the message says what the run could not do, the page's uncaught
// exceptions and console errors say what the page itself reported while it
// failed.
describe('environment failure evidence', () => {
  it('collects the uncaught exceptions and console errors of a state, the last three at most', () => {
    const lines = [
      'log: [design-defects] clean: no objective design defects detected',
      'error: [MFE Bootstrap] Failed to load screen orders: TypeError: gone',
      'exception: TypeError: Cannot read properties of null\n    at sweep (checker.ts:12:9)',
      'log.error: Uncaught [Timeout] the sweep took too long',
      'log.error: fourth error nobody will read',
      'warning: a warning is not an error',
    ];
    expect(errorEvidence(lines)).toEqual([
      'exception: TypeError: Cannot read properties of null\n    at sweep (checker.ts:12:9)',
      'log.error: Uncaught [Timeout] the sweep took too long',
      'log.error: fourth error nobody will read',
    ]);
    expect(errorEvidence([])).toEqual([]);
  });

  it('cuts each line to 300 characters and leaves the control characters to the print point', () => {
    const long = `exception: ${'x'.repeat(400)}`;
    const cut = errorEvidence([long])[0];
    expect(cut.length).toBe(300);
    expect(cut.endsWith('xxx')).toBe(true);
    // The evidence is stored as the page said it; what is printed about a
    // state goes through printable once, at the print point.
    expect(errorEvidence(['error: 0%\r10%\r100%'])).toEqual(['error: 0%\r10%\r100%']);
    expect(errorEvidence(['error: tab\there'])).toEqual(['error: tab\there']);
  });

  // Terminal escape codes are the practical case: the page's own error text
  // can carry one, and the printed line must hold its escape, neither the
  // raw character nor the text dropped.
  it('escapes a control character it has no name for as its unicode escape', () => {
    expect(printable('error: \u001b[31mred')).toBe('error: \\u001b[31mred');
    expect(printable('error: next\u0007line')).toBe('error: next\\u0007line');
  });

  // The characters that turn a line around or split it are not control
  // characters in the Cc class, but a terminal or a log viewer that applies
  // direction obeys them all the same, and the words after the cause can be
  // made to read as something else.
  it('escapes the text direction and line separator characters too', () => {
    expect(printable('error: \u202ereversed')).toBe('error: \\u202ereversed');
    expect(printable('error: a\u061cb\u200ec\u200fd')).toBe('error: a\\u061cb\\u200ec\\u200fd');
    expect(printable('error: x\u2028y\u2029z')).toBe('error: x\\u2028y\\u2029z');
    expect(printable('error: \u2066left\u2067right\u2068first\u2069')).toBe(
      'error: \\u2066left\\u2067right\\u2068first\\u2069',
    );
    expect(printable('error: \u202d\u202e')).toBe('error: \\u202d\\u202e');
  });

  // A page can put escape sequences in an error it reports, and the terminal
  // obeys them: a printed line is made printable once, at the print point,
  // so no state line, summary line or page errors part can redraw the run.
  it('a mount cause with escape sequences prints with no control character left', () => {
    const cause = 'screen failed to load (mount): TypeError: \u001b[2J\u001b]0;owned\u0007\r\u009b';
    const stateLine =
      `design-verify: /?screen=a light 320px - ENVIRONMENT: ${cause}` +
      ` - page errors: ${errorEvidence([`error: ${cause}`]).join(' | ')}`;
    expect(printable(stateLine)).not.toMatch(/\p{Cc}/u);
    const report = buildReport({ baseUrl: 'u', themeKey: 'k' }, [
      { route: '/?screen=a', theme: 'light', width: 320, environmentError: cause },
    ]);
    for (const line of summaryLines(report)) expect(line).not.toMatch(/\p{Cc}/u);
    // The stored record stays as the page gave it; the JSON escapes it.
    expect(report.states[0]?.environmentError).toBe(cause);
  });

  it('prints a page errors part only when the console window holds an error line', () => {
    const errors = ['error: [MFE Bootstrap] Failed to load screen orders: TypeError: gone'];
    expect(pageErrorsSuffix({ environmentError: 'no screen opened', consoleLines: errors })).toBe(
      ` - page errors: ${errors[0]}`,
    );
    // The sweep line and other ordinary output are no page errors: with none
    // in the window the failure line carries no page errors part at all.
    expect(
      pageErrorsSuffix({
        environmentError: 'no screen opened',
        consoleLines: ['log: [design-defects] clean: no objective design defects detected'],
      }),
    ).toBe('');
    expect(pageErrorsSuffix({ environmentError: 'no screen opened', consoleLines: [] })).toBe('');
    expect(pageErrorsSuffix({ consoleLines: errors })).toBe('');
  });
});

describe('server', () => {
  it('reports reachability as a boolean, any HTTP answer counting as up', async () => {
    await expect(isUrlReachable('http://x/', { fetchImpl: async () => ({}) as never })).resolves.toBe(true);
    await expect(
      isUrlReachable('http://x/', { fetchImpl: async () => { throw new Error('refused'); } }),
    ).resolves.toBe(false);
  });

  // The output is kept only as a tail, so a chatty server on a long run cannot
  // fill memory: at most the last 40 lines of the last 8 KB written. Written to one stream, so
  // the order is fixed (stderr is read too: see the cli tests above). The long
  // line is two-byte characters, and the 11 bytes after it ("\nthe cause\n")
  // leave an odd count of its bytes in the last 8192, so the cut splits one.
  it('keeps a bounded tail of the server output and reports how it ended', async () => {
    const script =
      "for (let i = 0; i < 100; i += 1) console.log('line ' + i); " +
      "console.log('\\u00e9'.repeat(10000)); console.log('the cause'); process.exitCode = 3";
    const server = startServer(`node -e "${script}"`);
    await vi.waitFor(() => expect(server.ended()).toBeDefined(), { timeout: 10_000, interval: 50 });
    await server.settled();
    expect(server.ended()).toBe('exited with code 3');
    const tail = server.output();
    expect(Buffer.byteLength(tail)).toBeLessThanOrEqual(8192);
    expect(tail.split('\n').length).toBeLessThanOrEqual(40);
    expect(tail).toMatch(/\u00e9{1000}\nthe cause$/);
    expect(tail).not.toContain('\uFFFD');
    expect(tail).not.toMatch(/line 0\b/);
    server.stop();
  });

  it('keeps the last 40 lines when they are short', async () => {
    const server = startServer(`node -e "for (let i = 0; i < 100; i += 1) console.log('line ' + i)"`);
    await vi.waitFor(() => expect(server.ended()).toBeDefined(), { timeout: 10_000, interval: 50 });
    await server.settled();
    expect(server.output().split('\n')).toEqual(Array.from({ length: 40 }, (_, i) => `line ${i + 60}`));
  });
});

describe('chrome', () => {
  it('parses the DevTools endpoint from startup stderr', () => {
    expect(
      parseDevtoolsEndpoint('DevTools listening on ws://127.0.0.1:39511/devtools/browser/ab-cd\n'),
    ).toBe('http://127.0.0.1:39511');
    expect(parseDevtoolsEndpoint('starting up...')).toBeUndefined();
  });

  it('resolves the executable by explicit path, then $CHROME_PATH, then candidates', () => {
    const exists = (p: string) => p === '/custom/chrome' || p === CHROME_CANDIDATES[1];
    expect(findChrome({ chromePath: '/custom/chrome', env: {}, exists })).toBe('/custom/chrome');
    expect(findChrome({ env: { CHROME_PATH: '/custom/chrome' }, exists })).toBe('/custom/chrome');
    expect(findChrome({ env: {}, exists })).toBe(CHROME_CANDIDATES[1]);
    expect(() => findChrome({ env: {}, exists: () => false })).toThrow(/--cdp-url/);
  });

  it('discovers Playwright/Puppeteer cache browsers, newest revision first', () => {
    const dirs: Record<string, string[]> = {
      // 999 vs 1000 and 99 vs 115: a string sort would rank the shorter,
      // older revisions first.
      '/h/.cache/ms-playwright': ['chromium-999', 'chromium-1208', 'chromium-1237', 'ffmpeg-1011', 'b'],
      '/h/.cache/ms-playwright/chromium-999': ['chrome-linux'],
      '/h/.cache/ms-playwright/chromium-1208': ['chrome-linux64'],
      '/h/.cache/ms-playwright/chromium-1237': ['chrome-linux'],
      '/h/.cache/puppeteer/chrome': ['linux-99.0.4844.51', 'linux-115.0.5790.98'],
      '/h/.cache/puppeteer/chrome/linux-99.0.4844.51': ['chrome-linux64'],
      '/h/.cache/puppeteer/chrome/linux-115.0.5790.98': ['chrome-linux64'],
    };
    const listDir = (dir: string) => dirs[dir] ?? [];
    expect(discoverCacheChromes({ home: '/h', listDir })).toEqual([
      '/h/.cache/ms-playwright/chromium-1237/chrome-linux/chrome',
      '/h/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome',
      '/h/.cache/ms-playwright/chromium-999/chrome-linux/chrome',
      '/h/.cache/puppeteer/chrome/linux-115.0.5790.98/chrome-linux64/chrome',
      '/h/.cache/puppeteer/chrome/linux-99.0.4844.51/chrome-linux64/chrome',
    ]);
    // findChrome falls through the fixed candidates into the caches.
    const cached = '/h/.cache/ms-playwright/chromium-1237/chrome-linux/chrome';
    expect(findChrome({ env: {}, exists: (p: string) => p === cached, home: '/h', listDir })).toBe(cached);
  });
});

describe('CdpSession protocol handling', () => {
  class FakeWebSocket {
    static instances: FakeWebSocket[] = [];
    sent: string[] = [];
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    constructor(public url: string) {
      FakeWebSocket.instances.push(this);
      queueMicrotask(() => this.onopen?.());
    }
    send(data: string) {
      this.sent.push(data);
      const msg = JSON.parse(data);
      // Auto-acknowledge the enable calls issued by connect().
      if (String(msg.method).endsWith('.enable')) {
        queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ id: msg.id, result: {} }) }));
      }
    }
    close() {
      this.onclose?.();
    }
    reply(payload: object) {
      this.onmessage?.({ data: JSON.stringify(payload) });
    }
  }

  async function connected() {
    const session = new CdpSession('ws://fake', { WebSocketImpl: FakeWebSocket as never });
    await session.connect();
    const ws = FakeWebSocket.instances.at(-1) as FakeWebSocket;
    return { session, ws };
  }

  it('correlates responses to requests and surfaces CDP errors as rejections', async () => {
    const { session, ws } = await connected();
    const pending = session.send('Page.navigate', { url: 'http://x/' });
    const sent = JSON.parse(ws.sent.at(-1) as string);
    expect(sent.method).toBe('Page.navigate');
    ws.reply({ id: sent.id, result: { frameId: 'f' } });
    await expect(pending).resolves.toEqual({ frameId: 'f' });

    const failing = session.send('Page.navigate');
    const failId = JSON.parse(ws.sent.at(-1) as string).id;
    ws.reply({ id: failId, error: { code: -32000, message: 'nope' } });
    await expect(failing).rejects.toThrow('CDP -32000: nope');
  });

  it('returns page exceptions as data, not runner crashes', async () => {
    const { session, ws } = await connected();
    const pending = session.evaluate('window.__frontxDesignDefects()', { awaitPromise: true });
    const id = JSON.parse(ws.sent.at(-1) as string).id;
    ws.reply({
      id,
      result: {
        result: { type: 'object' },
        exceptionDetails: { text: 'Uncaught', exception: { description: 'TypeError: not a function' } },
      },
    });
    await expect(pending).resolves.toEqual({ error: 'TypeError: not a function' });
  });

  // A screen's module can sit behind a signed address, and the browser's own
  // errors name it whole. The capture cleans the line once, so no query, hash
  // or login of an address can reach the state line, the summary or the
  // report JSON.
  it('cuts the query, hash and login of an address in a captured line and in a returned error', async () => {
    const { session, ws } = await connected();
    ws.reply({
      method: 'Runtime.consoleAPICalled',
      params: {
        type: 'error',
        args: [
          {
            value:
              '[MFE Bootstrap] Failed to load screen orders: TypeError: Failed to fetch dynamically imported module: https://cdn.test/a.js?sig=DUMMY',
          },
        ],
      },
    });
    expect(session.consoleLines[0]).toBe(
      'error: [MFE Bootstrap] Failed to load screen orders: TypeError: Failed to fetch dynamically imported module: https://cdn.test/a.js',
    );
    // An uncaught error and the browser's own log entry name addresses too.
    ws.reply({
      method: 'Runtime.exceptionThrown',
      params: {
        exceptionDetails: { text: 'Uncaught', exception: { description: 'TypeError: https://cdn.test/a.js?sig=DUMMY' } },
      },
    });
    ws.reply({
      method: 'Log.entryAdded',
      params: {
        entry: { level: 'error', text: "WebSocket connection to 'wss://u:DUMMY@cdn.test/live?sig=DUMMY' failed" },
      },
    });
    expect(session.consoleLines.slice(1).join('\n')).not.toContain('DUMMY');
    const pending = session.evaluate('1');
    const id = JSON.parse(ws.sent.at(-1) as string).id;
    ws.reply({
      id,
      result: {
        result: { type: 'object' },
        exceptionDetails: {
          text: 'Uncaught',
          exception: { description: 'TypeError: cannot import https://user:secret@cdn.test/a.js' },
        },
      },
    });
    await expect(pending).resolves.toEqual({
      error: 'TypeError: cannot import https://cdn.test/a.js',
    });
  });

  // A query may hold `)` and `'`: they end nothing, or the cut stops in the
  // middle of the query and leaves the rest of it in the line. A stack frame
  // keeps its trailing line and column, with its closing `)`, and text that
  // names no address is not touched.
  it('cuts a query past the characters a stack line needs, and keeps its line and column', () => {
    expect(withoutAddressSecrets('error: module https://h/a.js?x=(1)&token=S did not load')).toBe(
      'error: module https://h/a.js did not load',
    );
    expect(withoutAddressSecrets("https://h/a.js?x='v'&token=S")).toBe('https://h/a.js');
    expect(withoutAddressSecrets('at f (https://h/a.js?t=S:3:4)')).toBe('at f (https://h/a.js:3:4)');
    expect(withoutAddressSecrets('at f (https://h/a.js:3:4)')).toBe('at f (https://h/a.js:3:4)');
    expect(withoutAddressSecrets('at mount (https://cdn.test/a.js?sig=DUMMY:12:34)')).toBe(
      'at mount (https://cdn.test/a.js:12:34)',
    );
    expect(withoutAddressSecrets('https://cdn.test/a.js#top')).toBe('https://cdn.test/a.js');
    expect(withoutAddressSecrets('https://user:secret@cdn.test/a.js')).toBe('https://cdn.test/a.js');
    expect(withoutAddressSecrets('https://cdn.test/a.js')).toBe('https://cdn.test/a.js');
    expect(withoutAddressSecrets('TypeError: no address in this text')).toBe(
      'TypeError: no address in this text',
    );
  });

  // The forms the address reports name: a login runs to the last @ before
  // the path, an address a page built itself (page-relative, or without a
  // scheme) carries a query or a hash as well, and two addresses joined
  // without white space are matched as one. What stays is the address
  // itself, so the cause still names the module.
  it('cuts every address form that can carry a secret, and keeps the address itself', () => {
    // A login ends at the last @ before the path, the way URL parsing reads it.
    expect(withoutAddressSecrets('https://user@mail.test:secret@host/a.js')).toBe('https://host/a.js');
    expect(withoutAddressSecrets('https://u:SEC@RET@h.test/a.js')).toBe('https://h.test/a.js');
    // Two addresses joined without white space are one match to the cutter.
    expect(withoutAddressSecrets('https://a/x,https://u:p@b/y')).toBe('https://a/x,https://b/y');
    // An address the page's own code wrote: page-relative, and without a scheme.
    expect(withoutAddressSecrets('GET /api/me?token=SECRET failed')).toBe('GET /api/me failed');
    expect(withoutAddressSecrets('//h.test/a?token=SECRET')).toBe('//h.test/a');
    // One rule, not a list of forms: a run that holds a `/` anywhere is an
    // address, whatever wrote the run.
    expect(withoutAddressSecrets("fetch('/api/me?token=SECRET')")).toBe("fetch('/api/me");
    expect(withoutAddressSecrets('url=/api/me?token=SECRET')).toBe('url=/api/me');
    expect(withoutAddressSecrets('`/api/me?token=SECRET`')).toBe('`/api/me');
    expect(withoutAddressSecrets('./a.js?sig=SECRET')).toBe('./a.js');
    expect(withoutAddressSecrets('h.test/a?token=SECRET')).toBe('h.test/a');
    expect(withoutAddressSecrets('at (/api/me?token=SECRET)')).not.toContain('SECRET');
    expect(withoutAddressSecrets("load '/api/me?token=SECRET'")).not.toContain('SECRET');
    // The login goes with or without a scheme.
    expect(withoutAddressSecrets('//user:pass@h.test/a?x=1')).toBe('//h.test/a');
    expect(withoutAddressSecrets('//user:pass@h.test/a')).toBe('//h.test/a');
    expect(withoutAddressSecrets('ftp://u:p@h.test/a?x=1')).toBe('ftp://h.test/a');
    // A host with no path after it: the authority runs to the end of the
    // text, so the login runs there too and goes the same way.
    expect(withoutAddressSecrets('https://user:secret@cdn.test')).toBe('https://cdn.test');
    expect(withoutAddressSecrets('https://user:secret@cdn.test?x=1')).toBe('https://cdn.test');
    expect(withoutAddressSecrets('//user:pass@h.test#top')).toBe('//h.test');
    expect(withoutAddressSecrets('at f (https://user:secret@cdn.test:3:4)')).toBe(
      'at f (https://cdn.test:3:4)',
    );
    // Two addresses joined without white space both lose their login.
    expect(withoutAddressSecrets('https://u:p@a/x,https://u:p@b/y')).toBe('https://a/x,https://b/y');
    // The lines the runner matches on keep their prefixes after the cut, and
    // text that names no address stays whole.
    expect(withoutAddressSecrets('log: [design-defects] clean: no objective design defects detected')).toBe(
      'log: [design-defects] clean: no objective design defects detected',
    );
    expect(withoutAddressSecrets('[verify-packages] 2 failed to load: ./a.js?sig=SECRET')).toBe(
      '[verify-packages] 2 failed to load: ./a.js',
    );
    expect(withoutAddressSecrets("Cannot find module './orders/OrdersScreen'")).toBe(
      "Cannot find module './orders/OrdersScreen'",
    );
    expect(withoutAddressSecrets('[MFE Bootstrap] Failed to load screen orders: TypeError: gone')).toBe(
      '[MFE Bootstrap] Failed to load screen orders: TypeError: gone',
    );
    // Ordinary text of the address shape is cut too on purpose: losing words
    // is better than keeping a secret. A run with no `/` at all is not an
    // address and stays; an address may also stand after a `?` or a `#`
    // inside the same run, so the cut starts at the first of them whatever
    // came before.
    expect(withoutAddressSecrets('what? no/yes')).toBe('what? no/yes');
    expect(withoutAddressSecrets('what?no/yes')).toBe('what');
    expect(withoutAddressSecrets('?next=https://u:p@h.test/cb?token=S')).toBe('');
    expect(withoutAddressSecrets('failed?https://h.test/a?token=S')).toBe('failed');
    expect(withoutAddressSecrets('#/login?token=S')).toBe('');
    // Trailing digits after one colon are a query value, not a stack
    // position: a stack frame carries a line and a column.
    expect(withoutAddressSecrets('https://h.test/a?otp=:482913')).toBe('https://h.test/a');
    // A path that starts with @ is a path, not a login.
    expect(withoutAddressSecrets('https://h.test/@scope/a.js')).toBe('https://h.test/@scope/a.js');
  });

  // A run without a `/` is still a query when it opens or joins a `name=`
  // entry: a page that logs `location.search` prints it without a slash, and
  // the token must go the way a query in an address goes. Text that carries
  // no query entry stays.
  it('reads a run without a slash as a query when it holds a query entry', () => {
    expect(withoutAddressSecrets('?screen=orders&token=made-up-1')).toBe('?screen=orders');
    expect(withoutAddressSecrets('?token=made-up-1')).toBe('');
    expect(withoutAddressSecrets('token=made-up-1&x=1')).toBe('');
    expect(withoutAddressSecrets('screen=orders&token=made-up-1')).toBe('?screen=orders');
    // Ordinary text holds no query entry: `name=` needs a `?` or `&` before
    // the name, or an `&` before it. A name a `#` opens counts too (the hash
    // case above), so `#a=b` is cut like any fragment entry.
    expect(withoutAddressSecrets('why?')).toBe('why?');
    expect(withoutAddressSecrets('#fff')).toBe('#fff');
    expect(withoutAddressSecrets('a=b')).toBe('a=b');
    expect(withoutAddressSecrets('x&y')).toBe('x&y');
    expect(withoutAddressSecrets('Error #12')).toBe('Error #12');
    expect(withoutAddressSecrets('#a=b')).toBe('');
  });

  // A page that logs `location.hash` prints its fragment alone, and a
  // fragment can hold a token. A run without a `/` whose first `?` or `#`
  // opens a `name=` entry is a query and goes whole; a name a `#` opens
  // counts the way a name a `?` opens counts. Text with no entry behind the
  // mark stays.
  it('reads a run without a slash as a query when its first hash or question mark opens a query entry', () => {
    expect(withoutAddressSecrets('#access_token=made-up-1&state=x')).toBe('');
    expect(withoutAddressSecrets('#token=made-up-1')).toBe('');
    expect(withoutAddressSecrets('page#token=made-up-1')).toBe('page');
    expect(withoutAddressSecrets('#token=made-up-1&x=1')).toBe('');
    // No entry behind the `#`: ordinary text.
    expect(withoutAddressSecrets('#fff')).toBe('#fff');
    expect(withoutAddressSecrets('#main')).toBe('#main');
    expect(withoutAddressSecrets('Error #12')).toBe('Error #12');
  });

  // The space splits a query value into runs the address rule reads one by
  // one: after a run whose query was cut, everything on the line up to and
  // including the last run that holds `&name=` is the rest of that query and
  // goes with it. The words after it stay. A single value with a space and
  // no later `&name=` cannot be told from ordinary words and stays.
  it('drops the rest of a query the space split, up to its last joined entry', () => {
    expect(withoutAddressSecrets('https://host.example/orders?q=a b&token=made-up-1 failed')).toBe(
      'https://host.example/orders failed',
    );
    expect(
      withoutAddressSecrets('https://h.test/p?q=a b&token=made-up-1 mid c&token=made-up-1 done'),
    ).toBe('https://h.test/p done');
    // An address later on the line is no continuation: it keeps its path.
    expect(withoutAddressSecrets('https://h.test/a?q=x y&z=1 https://h.test/b')).toBe(
      'https://h.test/a https://h.test/b',
    );
    expect(withoutAddressSecrets('https://h.test/p?q=a b c')).toBe('https://h.test/p b c');
  });

  // A run that opens its own query is no continuation of the query before
  // it, even when it holds `&name=` too: only a run that continues the query
  // (an `&name=` with no `?` of its own before it) ends the rest of the
  // query, and the search for continuations starts anew behind a run that
  // opens its own query. The words between the two queries stay.
  it('ends the rest of a query at a run that opens its own query, and starts anew behind it', () => {
    expect(
      withoutAddressSecrets('load of http://a.example/x?v=1 failed, caused by http://b.example/z?k=1&l=2'),
    ).toBe('load of http://a.example/x failed, caused by http://b.example/z');
    expect(
      withoutAddressSecrets(
        'https://h.test/p?q=a b&token=made-up-1 mid https://h.test/q?x=2 c&token=made-up-1 done',
      ),
    ).toBe('https://h.test/p mid https://h.test/q done');
  });

  // The screen's name must stay readable everywhere: a query that names a
  // screen of the router's grammar keeps `?screen=<name>`, the rest of the
  // query goes. A value outside the grammar is no clean name and the query
  // goes whole. The hash goes as today.
  it('keeps the screen name of a cut query, and cuts every other query whole', () => {
    expect(withoutAddressSecrets('/?screen=orders&token=made-up-1')).toBe('/?screen=orders');
    expect(withoutAddressSecrets('?screen=orders;id=5&token=made-up-1')).toBe('?screen=orders');
    expect(withoutAddressSecrets('https://h.test/?screen=login&next=https://u:p@h.test/cb')).toBe(
      'https://h.test/?screen=login',
    );
    expect(withoutAddressSecrets('/?screen=Orders&token=made-up-1')).toBe('/');
    expect(withoutAddressSecrets('/?theme=dark&screen=orders&token=made-up-1')).toBe(
      '/?screen=orders',
    );
    // The hash never stays, with or without a screen name before it.
    expect(withoutAddressSecrets('/?screen=orders#top')).toBe('/?screen=orders');
    expect(withoutAddressSecrets('#/login?token=made-up-1')).toBe('');
  });

  // A double quote right behind an entry's `=` opens a quoted value, and the
  // value is the secret itself: it goes with the query the entry belongs to,
  // quotes included. The entries behind the value belong to the query as
  // before, also one with a quoted value of its own.
  it('removes a quoted query value with the query it belongs to', () => {
    expect(withoutAddressSecrets('GET /api/find?name="MADEUP" failed')).toBe('GET /api/find failed');
    expect(withoutAddressSecrets("GET /api/find?name='MADEUP' failed")).toBe('GET /api/find failed');
    expect(withoutAddressSecrets('GET /api/find?name="MADEUP x"&token=S2 failed')).toBe(
      'GET /api/find failed',
    );
    // A fragment entry's quoted value goes the same way.
    expect(withoutAddressSecrets('http://h/p#access_token="MADEUP y" z')).toBe('http://h/p z');
    // A quote with no closing one on the line: the rest of the line goes.
    expect(withoutAddressSecrets('GET /api/find?name="MADEUP x failed')).toBe('GET /api/find');
    expect(withoutAddressSecrets('?name="unclosed x')).toBe('');
    // A quote that closes the quotes the address stands in ends the address
    // and opens nothing: the quotes and the words behind it stay.
    expect(withoutAddressSecrets('"http://a/x?k=" failed "keep"')).toBe('"http://a/x" failed "keep"');
    expect(withoutAddressSecrets('{"url":"/x?k=","b":"keep"}')).toBe('{"url":"/x","b":"keep"}');
    expect(withoutAddressSecrets('"http://a/x?k=1" failed "keep"')).toBe('"http://a/x" failed "keep"');
    // An entry behind the quoted value belongs to the query as before, also
    // one with a quoted value of its own; a joined entry inside the value is
    // part of the value and goes with it.
    expect(withoutAddressSecrets('GET /api/find?name="a x"&keep="b y"&token=S done')).toBe(
      'GET /api/find done',
    );
    expect(withoutAddressSecrets('GET /api/find?name="a &b=1 c" done')).toBe('GET /api/find done');
  });

  // A single quote right behind an entry's `=` opens a quoted value exactly as
  // a double quote does: the value, its quotes included, goes with the query
  // the entry belongs to, up to the next single quote on the line, or to the
  // end of the line when no closing one stands there. A single quote is
  // otherwise an ordinary character of a run - an address a line stands in
  // single quotes keeps its own closing quote, and the words of the line keep
  // their apostrophes.
  it('removes a single-quoted query value with the query it belongs to', () => {
    expect(withoutAddressSecrets("GET /api/find?name='MADEUP' failed")).toBe('GET /api/find failed');
    expect(withoutAddressSecrets("GET /api/find?name='MADEUP x' failed")).toBe('GET /api/find failed');
    // A joined entry with a quoted value of its own behind a single-quoted
    // one belongs to the same query.
    expect(withoutAddressSecrets("GET /api/find?name='MADEUP x'&token=\"S2 y\" failed")).toBe(
      'GET /api/find failed',
    );
    // A quote with no closing one on the line: the rest of the line goes.
    expect(withoutAddressSecrets("GET /api/find?name='MADEUP x failed")).toBe('GET /api/find');
    // A single quote that closes the quotes the address stands in opens
    // nothing and stays, with or without a value behind the entry's `=`.
    expect(withoutAddressSecrets("'http://a/x?k=' failed 'keep'")).toBe("'http://a/x' failed 'keep'");
    expect(withoutAddressSecrets("'http://a/x?k=1' failed 'keep'")).toBe("'http://a/x' failed 'keep'");
    // A single quote that is no entry's value is an ordinary character: every
    // word of the line stays and only the query goes.
    expect(withoutAddressSecrets("it's at http://a/x?k=1 and isn't")).toBe("it's at http://a/x and isn't");
  });

  // The scan of a line stays linear in its length: one pass, every character
  // consumed once, the search for a closing quote never going back.
  it('cleans 200 kB lines under a second, quoted values and bare quotes included', () => {
    const values = '?a="'.repeat(55_000);
    const singleValues = "?a='".repeat(55_000);
    const quotes = '"'.repeat(210_000);
    const spaced = '?x=" ' + 'word '.repeat(40_000);
    for (const line of [values, singleValues, quotes, spaced]) {
      expect(line.length).toBeGreaterThan(200_000);
      const started = Date.now();
      withoutAddressSecrets(line);
      expect(Date.now() - started).toBeLessThan(1_000);
    }
  });

  // The DevTools address of a remote browser can carry a token of its own,
  // and the connection errors name it: they are cut by the same rule as the
  // page's lines, or the token reaches findings.json with the reason.
  it('cuts the browser address in the connection errors', async () => {
    const session = new CdpSession('ws://u:p@h.test/devtools/agent?token=SECRET', {
      WebSocketImpl: FakeWebSocket as never,
    });
    const opening = session.connect();
    const ws = FakeWebSocket.instances.at(-1) as FakeWebSocket;
    ws.onopen = null;
    ws.onerror?.();
    await expect(opening).rejects.toThrow('CDP WebSocket failed to open: ws://h.test/devtools/agent');

    const liveSession = new CdpSession('ws://u:p@h.test/devtools/agent?token=SECRET', {
      WebSocketImpl: FakeWebSocket as never,
    });
    await liveSession.connect();
    const live = { session: liveSession, ws: FakeWebSocket.instances.at(-1) as FakeWebSocket };
    live.ws.onclose?.();
    expect(live.session.closed?.message).toBe(
      'connection to the browser was lost (CDP WebSocket closed: ws://h.test/devtools/agent)',
    );
    await expect(live.session.evaluate('1')).rejects.toThrow(/connection to the browser was lost/);
  });

  // The DevTools endpoint address and the target info can carry a token of
  // their own, and the new target errors name both: they are cut by the same
  // rule as the page's lines, or the token reaches findings.json with the
  // reason.
  it('cuts the endpoint address and the target info in the new target errors', async () => {
    const refusing = (async () => ({ ok: false, status: 403, json: async () => ({}) })) as never;
    const refusal = await newTarget('http://127.0.0.1:9222/?token=SECRET', refusing).catch(
      (error: Error) => error,
    );
    expect(refusal.message).toBe('CDP endpoint refused new target: HTTP 403 from http://127.0.0.1:9222/');
    expect(refusal.message).not.toContain('SECRET');

    const empty = (async () => ({
      ok: true,
      status: 200,
      json: async () => ({ error: 'disallowed for ws://u:p@h.test/devtools/agent?token=SECRET' }),
    })) as never;
    const withoutUrl = await newTarget('http://127.0.0.1:9222', empty).catch((error: Error) => error);
    expect(withoutUrl.message).toBe(
      'CDP endpoint returned no webSocketDebuggerUrl: {"error":"disallowed for ws://h.test/devtools/agent"}',
    );
    expect(withoutUrl.message).not.toContain('SECRET');
  });

  it('rejects in-flight commands when the socket closes or the session is closed', async () => {
    const { session, ws } = await connected();
    const navigating = session.navigate('http://x/');
    const evaluating = session.evaluate('1 + 1');
    ws.onclose?.();
    await expect(navigating).rejects.toThrow(/CDP WebSocket closed/);
    await expect(evaluating).rejects.toThrow(/CDP WebSocket closed/);
    expect(session.pending.size).toBe(0);

    const second = await connected();
    const shot = second.session.screenshot();
    second.session.close();
    await expect(shot).rejects.toThrow(/session closed/);

    const third = await connected();
    const failing = third.session.send('Page.navigate');
    third.ws.onerror?.();
    await expect(failing).rejects.toThrow(/CDP WebSocket error/);
  });

  // A socket that dies between two commands answers nothing and fires
  // nothing, so every later command must fail at once with the first reason
  // the session ended, instead of stalling on its own deadline and naming
  // the timeout the cause.
  it.each<[string, (session: CdpSession, ws: FakeWebSocket) => void, RegExp]>([
    ['the socket closed', (_session, ws) => ws.onclose?.(), /connection to the browser was lost.*closed/],
    ['the socket failed', (_session, ws) => ws.onerror?.(), /connection to the browser was lost.*error/],
    ['the session was closed', (session) => session.close(new Error('no reply')), /no reply/],
  ])('refuses the next command at once after %s, with the first reason', async (_what, end, reason) => {
    const { session, ws } = await connected();
    end(session, ws);
    session.close(new Error('a later reason'));
    const sent = ws.sent.length;
    const next = session.evaluate('1');
    next.catch(() => undefined);
    expect(ws.sent).toHaveLength(sent);
    await expect(next).rejects.toThrow(reason);
  });

  it('tears the session down when a command gets no reply within the deadline', async () => {
    const session = new CdpSession('ws://fake', {
      WebSocketImpl: FakeWebSocket as never,
      commandTimeoutMs: 30,
    });
    await session.connect();
    const stalled = session.navigate('http://x/');
    const bystander = session.evaluate('1 + 1');
    await expect(stalled).rejects.toThrow(/Page\.navigate got no reply within 30ms/);
    await expect(bystander).rejects.toThrow(/no reply within 30ms/);
    expect(session.pending.size).toBe(0);
  });

  // The reply to Page.navigate only says that the navigation started.
  // chrome-headless-shell can start the blank page's commit before the next
  // command arrives, and the reply to that command is then lost; the runner
  // waits for the main frame to commit the navigation the reply named.
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('waits for the main frame to commit the navigation the reply started', async () => {
    const { session, ws } = await connected();
    const pending = session.navigate('about:blank');
    const sent = JSON.parse(ws.sent.at(-1) as string);
    ws.reply({ id: sent.id, result: { frameId: 'F', loaderId: 'L1' } });
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await flush();
    expect(settled).toBe(false);
    ws.reply({ method: 'Page.frameNavigated', params: { frame: { frameId: 'F', loaderId: 'L1' } } });
    await expect(pending).resolves.toBeUndefined();
  });

  it('keeps a commit that arrived before the reply', async () => {
    const { session, ws } = await connected();
    const pending = session.navigate('about:blank');
    const sent = JSON.parse(ws.sent.at(-1) as string);
    ws.reply({ method: 'Page.frameNavigated', params: { frame: { frameId: 'F', loaderId: 'L1' } } });
    ws.reply({ id: sent.id, result: { frameId: 'F', loaderId: 'L1' } });
    await expect(pending).resolves.toBeUndefined();
  });

  it('ends the wait only on a main-frame commit of the same load', async () => {
    const { session, ws } = await connected();
    const pending = session.navigate('about:blank');
    const sent = JSON.parse(ws.sent.at(-1) as string);
    ws.reply({ id: sent.id, result: { frameId: 'F', loaderId: 'L1' } });
    // A child frame and another load say nothing about this navigation.
    ws.reply({
      method: 'Page.frameNavigated',
      params: { frame: { frameId: 'child', parentId: 'F', loaderId: 'L1' } },
    });
    ws.reply({ method: 'Page.frameNavigated', params: { frame: { frameId: 'F', loaderId: 'L2' } } });
    await flush();
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await flush();
    expect(settled).toBe(false);
    ws.reply({ method: 'Page.frameNavigated', params: { frame: { frameId: 'F', loaderId: 'L1' } } });
    await expect(pending).resolves.toBeUndefined();
  });

  it('fails when the navigation never commits, naming the page and the time', async () => {
    const session = new CdpSession('ws://fake', {
      WebSocketImpl: FakeWebSocket as never,
      commandTimeoutMs: 50,
    });
    await session.connect();
    const ws = FakeWebSocket.instances.at(-1) as FakeWebSocket;
    const pending = session.navigate('about:blank');
    const sent = JSON.parse(ws.sent.at(-1) as string);
    ws.reply({ id: sent.id, result: { frameId: 'F', loaderId: 'L1' } });
    await expect(pending).rejects.toThrow('the browser did not open about:blank within 50ms');
  });

  it('ends the navigation wait when the connection is lost during it', async () => {
    const { session, ws } = await connected();
    const pending = session.navigate('about:blank');
    const sent = JSON.parse(ws.sent.at(-1) as string);
    ws.reply({ id: sent.id, result: { frameId: 'F', loaderId: 'L1' } });
    ws.onclose?.();
    await expect(pending).rejects.toThrow(/connection to the browser was lost/);
  });

  it('waits for nothing when the reply carries no loader id', async () => {
    const { session, ws } = await connected();
    const pending = session.navigate('http://x/#fragment');
    const sent = JSON.parse(ws.sent.at(-1) as string);
    ws.reply({ id: sent.id, result: { frameId: 'F' } });
    await expect(pending).resolves.toBeUndefined();
  });

  it('names the errorText of a navigation the browser refused', async () => {
    const { session, ws } = await connected();
    const pending = session.navigate('http://x/');
    const sent = JSON.parse(ws.sent.at(-1) as string);
    ws.reply({ id: sent.id, result: { errorText: 'ERR_NAME_NOT_RESOLVED' } });
    await expect(pending).rejects.toThrow(/ERR_NAME_NOT_RESOLVED/);
  });

  it('collects console lines and waitForConsoleLine matches only from the given index', async () => {
    const { session, ws } = await connected();
    ws.reply({
      method: 'Runtime.consoleAPICalled',
      params: { type: 'log', args: [{ value: '[design-defects] clean: no objective design defects detected' }] },
    });
    ws.reply({ method: 'Log.entryAdded', params: { entry: { level: 'error', text: 'boom' } } });
    expect(session.consoleLines).toEqual([
      'log: [design-defects] clean: no objective design defects detected',
      'log.error: boom',
    ]);
    await expect(
      session.waitForConsoleLine(/\[design-defects\]/, 0, 50),
    ).resolves.toContain('[design-defects] clean');
    await expect(session.waitForConsoleLine(/\[design-defects\]/, 1, 50)).resolves.toBeUndefined();
  });

  // An uncaught exception never passes through consoleAPICalled, so without
  // this the page's own crashes stayed out of the console window an
  // environment failure reports.
  it('collects uncaught exceptions as exception lines, first line and stack as the browser gives them', async () => {
    const { session, ws } = await connected();
    ws.reply({
      method: 'Runtime.exceptionThrown',
      params: {
        exceptionDetails: {
          text: 'Uncaught',
          exception: { description: 'TypeError: boom\n    at sweep (checker.ts:12:9)' },
        },
      },
    });
    expect(session.consoleLines).toEqual(['exception: TypeError: boom\n    at sweep (checker.ts:12:9)']);
    // A thrown value that is not an Error carries no description: the
    // details text is what the browser gives instead.
    ws.reply({
      method: 'Runtime.exceptionThrown',
      params: { exceptionDetails: { text: 'Uncaught 42 is out of range' } },
    });
    expect(session.consoleLines[1]).toBe('exception: Uncaught 42 is out of range');
    // A thrown primitive carries its value in the remote object, not in a
    // description: without it the line would say "exception: Uncaught" and
    // name nothing.
    ws.reply({
      method: 'Runtime.exceptionThrown',
      params: { exceptionDetails: { text: 'Uncaught', exception: { type: 'string', value: 'token expired' } } },
    });
    expect(session.consoleLines[2]).toBe('exception: Uncaught token expired');
    ws.reply({
      method: 'Runtime.exceptionThrown',
      params: {
        exceptionDetails: { text: 'Uncaught (in promise)', exception: { type: 'string', value: 'x' } },
      },
    });
    expect(session.consoleLines[3]).toBe('exception: Uncaught (in promise) x');
  });
});

// Both runners gate through gate.mjs, so one baseline case reads the same in
// each: a finding that came back twice, one that is gone where the run looked
// again, one that is gone where it did not, and one that is new.
describe('baseline diff shared by both runners', () => {
  it('classifies the same new, carried, resolved and unverified findings the same way', () => {
    type Found = Array<[string, string]>;
    const render = (findings: Found, places: string[]) => ({
      states: places.map((route) => ({
        route,
        theme: 'light',
        width: 1440,
        findings: findings.filter(([where]) => where === route).map(([, id]) => ({ id, target: 'main' })),
      })),
    });
    const source = (findings: Found, files: string[]) => ({
      files,
      findings: findings.map(([file, found]) => ({ file, gate: 'SYS-002', kind: 'color', found })),
    });
    const before: Found = [['/a', 'x'], ['/b', 'y'], ['/c', 'z']];
    const after: Found = [['/a', 'x'], ['/a', 'x'], ['/a', 'w']];
    type Counted = Array<{ count: number }>;
    const shape = (diff: { new: Counted; resolved: Counted; unverified: Counted; carriedOver: number }) => ({
      new: diff.new.map((e) => e.count),
      resolved: diff.resolved.map((e) => e.count),
      unverified: diff.unverified.map((e) => e.count),
      carriedOver: diff.carriedOver,
    });

    // /c is not looked at again: no state swept, no file checked.
    const renderDiff = diffReports(render(before, ['/a', '/b', '/c']), render(after, ['/a', '/b']));
    const staticDiff = diffStatic(source(before, ['/a', '/b', '/c']), source(after, ['/a', '/b']));
    expect(shape(renderDiff)).toEqual({ new: [1, 1], resolved: [1], unverified: [1], carriedOver: 1 });
    expect(shape(staticDiff)).toEqual(shape(renderDiff));
    expect(renderDiff.resolved[0]).toMatchObject({ route: '/b', id: 'y' });
    expect(staticDiff.resolved[0]).toMatchObject({ file: '/b', found: 'y' });

    // A partial report: both exit codes read its summary only.
    const renderReport = { summary: { environmentFailures: 0, screenshotFailures: 0, totalFindings: 3 } } as never;
    const staticReport = { summary: { parseErrors: 0, totalFindings: 3 } } as never;
    for (const config of [{ failOnFindings: true }, { failOnFindings: false }]) {
      for (const diff of [undefined, renderDiff, { ...renderDiff, new: [] }] as never[]) {
        expect(staticExitCode(staticReport, config, diff)).toBe(exitCode(renderReport, config, diff));
      }
    }
    expect(exitCode(renderReport, { failOnFindings: true }, renderDiff)).toBe(1);
    expect(exitCode(renderReport, { failOnFindings: true }, { ...renderDiff, new: [] })).toBe(0);
  });

  // The route is a label on both sides: a findings.json written before the
  // labels, with the route's full query, goes through `routeLabel` too, so it
  // compares equal to today's label and a baseline keeps holding across the
  // change; a baseline of one route never hides the finding of another.
  it('compares the baseline by the label of the route on both sides', () => {
    const finding = { id: 'x', target: 'main' };
    const baseline = {
      states: [
        { route: '/?screen=orders&token=made-up-1', theme: 'light', width: 1440, findings: [finding] },
      ],
    };
    const current = {
      states: [{ route: routeLabel('/?screen=orders&token=made-up-1'), theme: 'light', width: 1440, findings: [finding] }],
    };
    const diff = diffReports(baseline as never, current as never);
    expect(diff.new).toEqual([]);
    expect(diff.carriedOver).toBe(1);
    expect(diff.resolved).toEqual([]);
    expect(diff.unverified).toEqual([]);
    // Another route behind its own query is another identity: the finding it
    // holds is new, never carried over.
    const other = {
      states: [{ route: routeLabel('/?screen=orders&tab=other'), theme: 'light', width: 1440, findings: [finding] }],
    };
    const newDiff = diffReports(baseline as never, other as never);
    expect(newDiff.new).toHaveLength(1);
    expect(newDiff.carriedOver).toBe(0);
  });

  // A stored route without a path still goes through routeLabel: a text is
  // read by its `?`, `#` and `/`, so `?v=a` reaches the state's key by its
  // label and an old baseline of a query-only route still compares equal. A
  // menu label carries none of the three and is compared equal to itself.
  it('compares a baseline route that holds no slash by its label', () => {
    const finding = { id: 'x', target: 'main' };
    const baseline = {
      states: [{ route: '?v=a', theme: 'light', width: 1440, findings: [finding] }],
    };
    const current = {
      states: [{ route: routeLabel('?v=a'), theme: 'light', width: 1440, findings: [finding] }],
    };
    const diff = diffReports(baseline as never, current as never);
    expect(diff.carriedOver).toBe(1);
    expect(diff.new).toEqual([]);
    expect(diff.unverified).toEqual([]);
  });
});

// Whether a state's page shows its screen. The page expression is what the
// runner evaluates over CDP; e2e/mountedScreen.ts (waitForRevealedScreen)
// decides the same way, so the two stay one definition of "shown".
describe('screen state', () => {
  type Host = {
    id: string;
    reveal?: boolean;
    shadow?: boolean;
    gate?: 'applied' | 'pending' | 'none';
    /** The children the shadow root holds; the default is the gate sheet or one element. */
    content?: Array<'style' | 'link' | 'element' | 'gate-sheet' | FakeElement | FakeTextNode>;
  };
  /** A text node of the screen's content, with the box its range reads. */
  type FakeTextNode = { nodeType: 3; textContent: string; rect: { width: number; height: number } };
  type Mark = {
    on: 'container' | 'inside' | 'gate';
    extensionId?: string;
    stage?: string;
    message?: string;
    /** The gate attribute of the mark's own gate frame; only `on: 'gate'` reads it. */
    gate?: 'failed' | 'pending' | 'applied' | 'none';
    /** The extension id of the host inside the mark's gate. */
    hostInGate?: string;
  };

  // A DOM good enough for SCREEN_STATE_EXPRESSION: elements with attributes,
  // children, a shadow root and parents, matching only the selector forms the
  // expression uses (a tag, a tag with one attribute, a bare attribute). A
  // querySelectorAll never descends into a shadow root, as in a real page;
  // `anyShadowRoot` reads the shadowRoot property off the hosts themselves.
  type FakeElement = {
    tag: string;
    attributes: Record<string, string>;
    children: FakeElement[];
    parent: FakeElement | null;
    shadowRoot: FakeElement | null;
    parentElement: FakeElement | null;
    /** The inline style, of which the expression reads only `display`. */
    style: { display?: string };
    /** The element's text, of which only the boot fallback's text carries any. */
    textContent?: string;
    /** The child nodes, of which the expression reads the direct text: the element children by default. */
    childNodes: Array<FakeElement | { nodeType: number; textContent: string; rect?: { width: number; height: number } }>;
    /** The box the expression reads off the element; a boxless element carries a zero one. */
    rect: { width: number; height: number };
    nodeType: 1;
    /** The computed visibility, `visible` unless the test hides the element. */
    visibility?: string;
    /** The computed background image, `none` unless the test paints one. */
    backgroundImage?: string;
    /** The computed display, `block` unless the test says another. */
    display?: string;
    /** The computed content of the element's pseudo elements, by edge. */
    pseudo?: Record<string, string>;
    /** What a rule sets on the element's pseudo elements beside their content. */
    pseudoStyle?: { visibility?: string; display?: string; position?: string };
    /** Whether the element is laid out at all; false is a display: none one. */
    rendered?: boolean;
    hasAttribute(name: string): boolean;
    getAttribute(name: string): string | null;
    matches(selector: string): boolean;
    closest(selector: string): FakeElement | null;
    querySelectorAll(selector: string): FakeElement[];
    getBoundingClientRect(): { width: number; height: number };
    getClientRects(): Array<{ width: number; height: number }>;
  };

  const matchesSelector = (node: FakeElement, selector: string): boolean => {
    const parts = /^(?:([a-z]+))?(?:\[([a-z-]+)(?:="([a-z-]+)")?\])?$/.exec(selector);
    if (!parts) throw new Error(`the test DOM cannot match the selector ${selector}`);
    const [, tag, attribute, value] = parts;
    if (tag !== undefined && node.tag !== tag) return false;
    if (attribute !== undefined && !(attribute in node.attributes)) return false;
    if (attribute !== undefined && value !== undefined && node.attributes[attribute] !== value) {
      return false;
    }
    return true;
  };

  /** A selector list holds when one of its comma parts matches, as in a real page. */
  const matchesSelectorList = (node: FakeElement, selector: string): boolean =>
    selector.split(',').some((part) => matchesSelector(node, part.trim()));

  function el(
    tag: string,
    attributes: Record<string, string> = {},
    children: FakeElement[] = [],
    childNodes: FakeElement['childNodes'] = children,
    rect: { width: number; height: number } = { width: 100, height: 24 },
  ): FakeElement {
    const node: FakeElement = {
      tag,
      attributes,
      children,
      childNodes,
      rect,
      parent: null,
      shadowRoot: null,
      style: {},
      nodeType: 1,
      get parentElement() {
        return node.parent;
      },
      hasAttribute: (name) => name in node.attributes,
      getAttribute: (name) => (name in node.attributes ? node.attributes[name] : null),
      matches: (selector) => matchesSelectorList(node, selector),
      closest(selector) {
        for (let at: FakeElement | null = node; at !== null; at = at.parent) {
          if (matchesSelector(at, selector)) return at;
        }
        return null;
      },
      querySelectorAll(selector) {
        const descendants: FakeElement[] = [];
        const walk = (at: FakeElement) => {
          for (const child of at.children) {
            descendants.push(child);
            walk(child);
          }
        };
        walk(node);
        return selector === '*' ? descendants : descendants.filter((at) => matchesSelector(at, selector));
      },
      getBoundingClientRect: () => node.rect,
      // jsdom has no layout: an element is rendered unless the test marks it
      // display: none (rendered: false), the way getClientRects reads in a
      // real page.
      getClientRects: () => (node.rendered === false ? [] : [node.rect]),
    };
    for (const child of children) child.parent = node;
    return node;
  }

  /** Attaches a child in the light DOM, where the parent link is what makes it a child. */
  const append = (parent: FakeElement, child: FakeElement) => {
    child.parent = parent;
    parent.children.push(child);
  };

  /** A page with the shell's screen container, its hosts, an optional failure mark and an optional boot fallback. */
  function screenDom({
    hosts = [],
    mark,
    search = '',
    strayShadow = false,
    container = true,
    boot = 'absent',
    dialogs = [],
    containerDialogs = [],
    bootDialogs = [],
  }: {
    hosts?: Host[];
    mark?: Mark;
    search?: string;
    strayShadow?: boolean;
    container?: boolean;
    /** The shell's boot fallback element as index.html holds and reveals it. */
    boot?: 'absent' | 'visible' | 'visible-empty' | 'hidden' | 'display-none';
    /** Dialogs that stand on the body, outside the container. */
    dialogs?: FakeElement[];
    /** Dialogs that stand inside the shell's screen container. */
    containerDialogs?: FakeElement[];
    /** Dialogs that stand inside the boot fallback element. */
    bootDialogs?: FakeElement[];
  }): { document: object; location: object } {
    const body = el('body');
    if (boot !== 'absent') {
      // Outside the container, as index.html keeps it: the element survives
      // the app's mount and is revealed and dismissed inline.
      const overlay = el('div', { 'data-boot-fallback': '' });
      if (boot === 'hidden') overlay.attributes.hidden = '';
      overlay.style = { display: boot === 'display-none' ? 'none' : 'flex' };
      const text = el('p', { 'data-boot-fallback-text': '' });
      text.textContent = boot === 'visible-empty' ? '   ' : 'This page could not be loaded.';
      append(overlay, text);
      for (const dialog of bootDialogs) append(overlay, dialog);
      append(body, overlay);
    }
    if (container) {
      const box = el('div', { 'data-mfe-screen-container': '' });
      append(body, box);
      for (const dialog of containerDialogs) append(box, dialog);
      for (const host of hosts) {
        let parent: FakeElement = box;
        if (host.gate !== 'none') {
          const gate = el('div', {
            'data-mfe-style-gate': '',
            'data-mfe-styles': host.gate === 'pending' ? 'pending' : 'applied',
          });
          append(box, gate);
          parent = gate;
        }
        const element = el('div', { 'data-extension-id': host.id });
        append(parent, element);
        if (host.shadow) {
          const kinds = host.content ?? (host.reveal ? ['element'] : ['gate-sheet']);
          const children = kinds.map((kind) =>
            typeof kind === 'string'
              ? kind === 'style'
                ? el('style')
                : kind === 'link'
                  ? el('link')
                  : kind === 'gate-sheet'
                    ? el('style', { 'data-mfe-style-gate-sheet': '' })
                    : el('div')
              : kind,
          );
          element.shadowRoot = el('#shadow-root', {}, children as FakeElement[]);
        } else if (host.reveal) {
          append(element, el('div'));
        }
      }
      if (mark) {
        const attributes = {
          'data-frontx-screen-load-failed': mark.extensionId ?? '',
          'data-frontx-screen-load-stage': mark.stage ?? '',
          'data-frontx-screen-load-message': mark.message ?? '',
        };
        if (mark.on === 'container') {
          // The shell writes its bootstrap and mount marks on the container
          // element itself, so the box carries the attributes.
          Object.assign(box.attributes, attributes);
        } else if (mark.on === 'gate') {
          // The shell's styles mark: the wrapper that carries it and the gate
          // are siblings in the gate frame (MfeStyleGate.tsx), and the
          // mounted host sits inside the gate.
          const frame = el('div');
          append(box, frame);
          append(frame, el('div', attributes));
          const gate = el('div', {
            'data-mfe-style-gate': '',
            ...(mark.gate === 'none' ? {} : { 'data-mfe-styles': mark.gate ?? 'applied' }),
          });
          append(frame, gate);
          if (mark.hostInGate !== undefined) {
            append(gate, el('div', { 'data-extension-id': mark.hostInGate }));
          }
        } else {
          const holder = el('div');
          append(holder, el('div', attributes));
          append(box, holder);
        }
      }
    }
    if (strayShadow) {
      const stray = el('div');
      stray.shadowRoot = el('#shadow-root', {}, [el('div')]);
      append(body, stray);
    }
    for (const dialog of dialogs) append(body, dialog);
    const all: FakeElement[] = [];
    const walk = (node: FakeElement) => {
      all.push(node);
      for (const child of node.children) walk(child);
    };
    walk(body);
    const found = (selector: string) =>
      selector === '*' ? all : all.filter((node) => matchesSelectorList(node, selector));
    return {
      document: {
        querySelector: (selector: string) => found(selector)[0] ?? null,
        querySelectorAll: (selector: string) => found(selector),
      },
      location: { search },
    };
  }

  const evaluate = (page: ReturnType<typeof screenDom>) =>
    JSON.parse(
      JSON.stringify(
        vm.runInNewContext(SCREEN_STATE_EXPRESSION, {
          document: {
            ...page.document,
            // jsdom has no layout: the Range around a text node reads the box
            // the test gave it, and a text node with none reads as not
            // rendered.
            createRange: () => {
              let node: { rect?: { width: number; height: number } } | null = null;
              return {
                selectNodeContents: (target: { rect?: { width: number; height: number } } | null) => {
                  node = target;
                },
                getBoundingClientRect: () => node?.rect ?? { width: 0, height: 0 },
              };
            },
          },
          location: page.location,
          // jsdom has no computed styles: the tests give them on the element
          // itself. Visibility is inherited, by a pseudo element from its
          // element too; display is not.
          getComputedStyle: (el: FakeElement, edge?: string) => {
            let from: FakeElement | null = el;
            while (from !== null && from.visibility === undefined) from = from.parent;
            const visibility = from?.visibility ?? 'visible';
            return edge === undefined
              ? { visibility, display: el.display ?? 'block', backgroundImage: el.backgroundImage ?? 'none' }
              : { visibility, display: 'inline', ...el.pseudoStyle, content: el.pseudo?.[edge] ?? 'none' };
          },
        }),
      ),
    );

  it('reads the revealed screen of the container, the failure mark, the address and the shadow roots', () => {
    const doc = screenDom({
      hosts: [{ id: 'orders', shadow: true, reveal: true, gate: 'applied' }],
      mark: { on: 'container', extensionId: 'orders', stage: 'styles', message: 'the mark' },
      search: '?screen=orders',
    });
    expect(evaluate(doc)).toEqual({
      container: true,
      failed: { extensionId: 'orders', stage: 'styles', message: 'the mark' },
      mounted: 'orders',
      search: '?screen=orders',
      anyShadowRoot: true,
      shell: false,
      bootFallback: null,
      busy: null,
      empty: null,
      modalLayer: false,
    });
  });

  it('takes content in the shadow root as the shown screen only when the gate opened', () => {
    const open = screenDom({ hosts: [{ id: 'orders', shadow: true, reveal: true, gate: 'applied' }] });
    expect(evaluate(open).mounted).toBe('orders');
    const closed = screenDom({ hosts: [{ id: 'orders', shadow: true, reveal: true, gate: 'pending' }] });
    expect(evaluate(closed).mounted).toBeNull();
    // The sheet the style watch parks in a closed shadow root is not content.
    const sheetOnly = screenDom({ hosts: [{ id: 'orders', shadow: true, reveal: false, gate: 'applied' }] });
    expect(evaluate(sheetOnly).mounted).toBeNull();
    // A host without a shadow root shows its own children.
    const bare = screenDom({ hosts: [{ id: 'orders', shadow: false, reveal: true, gate: 'applied' }] });
    expect(evaluate(bare).mounted).toBe('orders');
  });

  it('takes a shadow root that holds only style and link elements as no content', () => {
    // The React lifecycle puts its cloned styles and stylesheet links into
    // the shadow root before it renders, and a screen that throws on its
    // first render leaves only them: the page shows no screen.
    const styleOnly = screenDom({ hosts: [{ id: 'orders', shadow: true, content: ['style'], gate: 'applied' }] });
    expect(evaluate(styleOnly).mounted).toBeNull();
    const linkOnly = screenDom({ hosts: [{ id: 'orders', shadow: true, content: ['link'], gate: 'applied' }] });
    expect(evaluate(linkOnly).mounted).toBeNull();
    // A style next to a real element does not hide the element.
    const styleAndElement = screenDom({
      hosts: [{ id: 'orders', shadow: true, content: ['style', 'element'], gate: 'applied' }],
    });
    expect(evaluate(styleAndElement).mounted).toBe('orders');
  });

  it('takes content as the shown screen when no style gate is around the host', () => {
    const doc = screenDom({ hosts: [{ id: 'orders', shadow: true, reveal: true, gate: 'none' }] });
    expect(evaluate(doc).mounted).toBe('orders');
  });

  it('reads a failure mark on an element inside the container too', () => {
    const doc = screenDom({
      mark: { on: 'inside', stage: 'bootstrap', message: 'the mark' },
    });
    const read = evaluate(doc);
    expect(read.failed).toEqual({ extensionId: '', stage: 'bootstrap', message: 'the mark' });
    expect(read.mounted).toBeNull();
  });

  it('reads the id of the shell styles mark from the host of its own gate frame', () => {
    // The mark carries no id (MfeStyleGate.tsx knows none); the gate frame
    // does, through the host mounted inside the gate.
    const doc = screenDom({
      mark: { on: 'gate', stage: 'styles', gate: 'failed', hostInGate: 'tasks', message: 'the mark' },
    });
    expect(evaluate(doc).failed).toEqual({ extensionId: 'tasks', stage: 'styles', message: 'the mark' });
  });

  it('leaves the id of a styles mark empty when its failed gate holds no host', () => {
    const doc = screenDom({
      mark: { on: 'gate', stage: 'styles', gate: 'failed', message: 'the mark' },
    });
    expect(evaluate(doc).failed).toEqual({ extensionId: '', stage: 'styles', message: 'the mark' });
  });

  it('takes a styles mark as stale when its gate is not failed', () => {
    // The watch writes the gate's attribute in the DOM at once and React
    // takes the mark out a moment later, so between two screens an old mark
    // can stand next to the new host: only the failed gate's mark counts.
    for (const gate of ['pending', 'applied', 'none'] as const) {
      const doc = screenDom({
        mark: { on: 'gate', stage: 'styles', gate, hostInGate: 'tasks', message: 'the mark' },
      });
      expect(evaluate(doc).failed).toBeNull();
    }
  });

  it('leaves a styles mark with its own id, and a mark of another stage, as they are', () => {
    const own = screenDom({
      mark: { on: 'gate', stage: 'styles', extensionId: 'orders', gate: 'pending', hostInGate: 'tasks' },
    });
    expect(evaluate(own).failed).toEqual({ extensionId: 'orders', stage: 'styles', message: '' });
    const boot = screenDom({
      mark: { on: 'gate', stage: 'bootstrap', gate: 'pending', hostInGate: 'tasks' },
    });
    expect(evaluate(boot).failed).toEqual({ extensionId: '', stage: 'bootstrap', message: '' });
  });

  it('reads a page without the shell container as such, keeping other shadow roots visible', () => {
    const doc = screenDom({ container: false, strayShadow: true, search: '?screen=orders' });
    expect(evaluate(doc)).toEqual({
      container: false,
      failed: null,
      mounted: null,
      search: '?screen=orders',
      anyShadowRoot: true,
      shell: false,
      bootFallback: null,
      busy: null,
      empty: null,
      modalLayer: false,
    });
  });

  it('keeps the first revealed host when several are mounted', () => {
    const doc = screenDom({
      hosts: [
        { id: 'first', shadow: false, reveal: true, gate: 'none' },
        { id: 'second', shadow: false, reveal: true, gate: 'none' },
      ],
    });
    expect(evaluate(doc).mounted).toBe('first');
  });

  // The shell's boot fallback (template-shell/index.html): the element stands
  // outside the root and survives the app's mount, so a page that holds it
  // belongs to this shell, and one the app has not dismissed covers the whole
  // page. index.html reveals it by taking `hidden` off and writing an inline
  // `display: flex`, and dismisses it by writing `hidden` and `display: none`
  // back, so both must be read; the text may be empty and still counts.
  it('reads the shell boot fallback element and the text of the visible one', () => {
    expect(evaluate(screenDom({ boot: 'visible' }))).toMatchObject({
      shell: true,
      bootFallback: 'This page could not be loaded.',
    });
    expect(evaluate(screenDom({ boot: 'visible-empty' }))).toMatchObject({
      shell: true,
      bootFallback: '',
    });
    expect(evaluate(screenDom({ boot: 'hidden' }))).toMatchObject({ shell: true, bootFallback: null });
    expect(evaluate(screenDom({ boot: 'display-none' }))).toMatchObject({ shell: true, bootFallback: null });
    expect(evaluate(screenDom({}))).toMatchObject({ shell: false, bootFallback: null });
  });

  // A screen that still shows only its loading placeholder is not shown yet:
  // every visible item it holds sitting inside busy elements is loading,
  // however the placeholder is wrapped; anything beside it - a title, a
  // second card - means the screen is shown and is measured. `mounted` keeps
  // its meaning either way. A text node renders by default; the tests give
  // the boxes and the rendered ranges explicitly.
  const textNode = (value: string, rect: { width: number; height: number } = { width: 40, height: 16 }): FakeTextNode => ({
    nodeType: 3,
    textContent: value,
    rect,
  });
  const placeholder = () => el('div', { role: 'status', 'aria-busy': 'true' });

  it('reads a screen whose whole content is busy as still loading', () => {
    const alone = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [placeholder()] }] });
    expect(evaluate(alone)).toMatchObject({ mounted: 'orders', busy: 'orders' });
    // One wrapper around the placeholder is busy in turn.
    const wrapped = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [el('div', {}, [placeholder()])] }],
    });
    expect(evaluate(wrapped)).toMatchObject({ mounted: 'orders', busy: 'orders' });
    // A style beside the placeholder is never content.
    const styled = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [el('style'), placeholder()] }],
    });
    expect(evaluate(styled)).toMatchObject({ mounted: 'orders', busy: 'orders' });
  });

  it('reads a screen with anything beside its busy placeholder as shown', () => {
    // A title with text of its own beside a busy card: the screen is shown.
    const titled = screenDom({
      hosts: [
        {
          id: 'orders',
          shadow: true,
          gate: 'applied',
          content: [el('h1', {}, [], [textNode('Orders')]), el('div', { 'aria-busy': 'true' })],
        },
      ],
    });
    expect(evaluate(titled)).toMatchObject({ mounted: 'orders', busy: null });

    // A busy table as the only content is still loading - until it frees.
    const table = el('table', { 'aria-busy': 'true' }, [
      el('tr', {}, [el('td', {}, [], [textNode('12')])]),
    ]);
    const loading = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [table] }] });
    expect(evaluate(loading)).toMatchObject({ mounted: 'orders', busy: 'orders' });
    delete table.attributes['aria-busy'];
    expect(evaluate(loading)).toMatchObject({ mounted: 'orders', busy: null });

    // A placeholder that stopped reporting busy is a shown screen.
    const off = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [el('div', { 'aria-busy': 'false' })] }],
    });
    expect(evaluate(off)).toMatchObject({ mounted: 'orders', busy: null });
  });

  // The one rule for a shown screen: a visible item outside every busy
  // element. A visible item is a rendered text node, or a leaf element with
  // a box, or an element that draws by itself whatever it holds; nothing
  // inside style, link, script, template or meta is one, and an item that
  // reads visibility: hidden is not. The healthy cases here each open; the
  // ones that follow must not.
  it('opens a screen that holds only an element that draws by itself', () => {
    for (const tag of ['canvas', 'svg', 'img']) {
      const doc = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [el(tag)] }] });
      expect(evaluate(doc), tag).toMatchObject({ mounted: 'orders', busy: null, empty: null });
    }
  });

  it('opens a screen of plain text', () => {
    const doc = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [textNode('Orders')] }] });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
  });

  it('opens a screen whose root element carries display: contents', () => {
    // The root element has no box of its own; what it holds is laid out as
    // the screen's, and that is what the rule reads.
    const section = el('section', {}, [], [textNode('Orders')]);
    const doc = screenDom({
      hosts: [
        {
          id: 'orders',
          shadow: true,
          gate: 'applied',
          content: [el('div', {}, [section], [section], { width: 0, height: 0 })],
        },
      ],
    });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
  });

  it('opens a screen that renders only after its first empty reads', () => {
    const doc = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [] }] });
    expect(evaluate(doc)).toMatchObject({ mounted: null, empty: 'orders' });
    // The same page later: the screen renders a card with text of its own.
    const host = (doc.document as { querySelector: (selector: string) => unknown }).querySelector(
      '[data-extension-id]',
    ) as FakeElement;
    const root = host.shadowRoot as FakeElement;
    root.children.push(el('div'));
    root.childNodes = root.children;
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
  });

  it('opens a host without a shadow root that holds a boxed child', () => {
    const doc = screenDom({ hosts: [{ id: 'orders', shadow: false, reveal: true, gate: 'applied' }] });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
  });

  it('does not open a screen whose only elements show nothing', () => {
    // A leaf without a box: an empty div that takes no space.
    const bare = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [el('div', {}, [], [], { width: 0, height: 0 })] }],
    });
    expect(evaluate(bare)).toMatchObject({ mounted: null, empty: 'orders' });
    // A display: none child has no box, so a wrapper around it shows nothing.
    const hidden = screenDom({
      hosts: [
        {
          id: 'orders',
          shadow: true,
          gate: 'applied',
          content: [el('div', {}, [el('p', {}, [], [], { width: 0, height: 0 })])],
        },
      ],
    });
    expect(evaluate(hidden)).toMatchObject({ mounted: null, empty: 'orders' });
    // A wrapper with a box around nothing visible: the box of an element
    // with children never counts, only what is inside it.
    const wrapped = screenDom({
      hosts: [
        {
          id: 'orders',
          shadow: true,
          gate: 'applied',
          content: [el('div', {}, [el('span', {}, [], [], { width: 0, height: 0 })])],
        },
      ],
    });
    expect(evaluate(wrapped)).toMatchObject({ mounted: null, empty: 'orders' });
  });

  // A box that paints a background image draws itself, so a hero picture
  // with an empty child is a shown screen; a background colour paints
  // nothing the walk can read and counts for nothing.
  it('opens a screen whose element paints a background image', () => {
    const hero = el('div', {}, [el('span', {}, [], [], { width: 0, height: 0 })]);
    hero.backgroundImage = 'url("hero.png")';
    const painted = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [hero] }],
    });
    expect(evaluate(painted)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
    // The image paints through a busy part around it too: the picture is the
    // content, and the screen is loading while every item sits inside a busy
    // element.
    const busy = el('div', { 'aria-busy': 'true' }, [hero]);
    const held = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [busy] }],
    });
    expect(evaluate(held)).toMatchObject({ mounted: 'orders', busy: 'orders' });
    // A background colour alone paints no image: the hero's own box counts
    // only when an image paints it, so the same shape without one shows
    // nothing.
    const plain = el('div', {}, [el('span', {}, [], [], { width: 0, height: 0 })]);
    plain.backgroundImage = 'none';
    const tinted = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [plain] }],
    });
    expect(evaluate(tinted)).toMatchObject({ mounted: null, empty: 'orders' });
  });

  // Text a pseudo element draws is content: an element whose ::before or
  // ::after computes to text is a visible item when it is not hidden and is
  // rendered, whatever box it has. A counter or an attr() computes to its
  // text; none, normal and the empty strings hold no text.
  it('opens a screen whose pseudo element draws text', () => {
    const drawn = el('span', {}, [], [], { width: 0, height: 0 });
    drawn.pseudo = { '::before': '"Orders"' };
    const before = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [drawn] }],
    });
    expect(evaluate(before)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
    const counter = el('span', {}, [], [], { width: 0, height: 0 });
    counter.pseudo = { '::after': '"3"' };
    const counted = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [counter] }],
    });
    expect(evaluate(counted)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
    const named = el('span', {}, [], [], { width: 0, height: 0 });
    named.pseudo = { '::before': '"admin"' };
    const attribute = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [named] }],
    });
    expect(evaluate(attribute)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
    // A counter computes to its text and a url() paints the element: both
    // count, quotes or no quotes.
    for (const content of ['counter(items)', 'url("http://h.test/i.png")']) {
      const drawn = el('span', {}, [], [], { width: 0, height: 0 });
      drawn.pseudo = { '::after': content };
      const doc = screenDom({
        hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [drawn] }],
      });
      expect(evaluate(doc), content).toMatchObject({ mounted: 'orders', busy: null, empty: null });
    }
    // The text a pseudo element draws inside a busy element is loading, the
    // same as any other item.
    const held = el('div', { 'aria-busy': 'true' }, [drawn]);
    const busy = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [held] }],
    });
    expect(evaluate(busy)).toMatchObject({ mounted: 'orders', busy: 'orders' });
  });

  it('does not open a screen whose pseudo element holds no text or is not rendered', () => {
    // none, normal and the empty strings hold no text. White space between
    // the quotes is no text either: `.x::after { content: " " }` is a common
    // way to clear floats, and an empty wrapper with it shows nothing.
    for (const content of ['none', 'normal', '""', "''", '" "', '"\u00a0"']) {
      const empty = el('span', {}, [], [], { width: 0, height: 0 });
      empty.pseudo = { '::before': content };
      const doc = screenDom({
        hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [empty] }],
      });
      expect(evaluate(doc), content).toMatchObject({ mounted: null, empty: 'orders' });
    }
    // A drawn pseudo element on an element the page does not lay out is not
    // rendered: no client rectangles, no item.
    const unrendered = el('span', {}, [], [], { width: 0, height: 0 });
    unrendered.pseudo = { '::before': '"Orders"' };
    unrendered.rendered = false;
    const doc = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [unrendered] }],
    });
    expect(evaluate(doc)).toMatchObject({ mounted: null, empty: 'orders' });
  });

  /** An element without a box that draws `content` through a pseudo element. */
  const drawing = (content: string, over: Partial<FakeElement> = {}) =>
    Object.assign(el('span', {}, [], [], { width: 0, height: 0 }), { pseudo: { '::before': content } }, over);
  const screenOf = (...content: Array<FakeElement | FakeTextNode>) =>
    evaluate(screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content }] }));
  const EMPTY = { mounted: null, busy: null, empty: 'orders' };
  const LOADING = { mounted: 'orders', busy: 'orders', empty: null };
  const SHOWN = { mounted: 'orders', busy: null, empty: null };

  // The same rule decides whether a pseudo element is drawn: its own
  // visibility and display, beside the visibility of its element.
  it('counts a pseudo element only when it is drawn itself', () => {
    expect(screenOf(drawing('"x"'))).toMatchObject(SHOWN);
    expect(screenOf(drawing('"x"', { pseudoStyle: { visibility: 'hidden' } }))).toMatchObject(EMPTY);
    expect(screenOf(drawing('"x"', { pseudoStyle: { display: 'none' } }))).toMatchObject(EMPTY);
    expect(screenOf(drawing('"x"', { visibility: 'hidden' }))).toMatchObject(EMPTY);
    // Hidden text still takes room, so the box of an empty element around it
    // is no content; a hidden tooltip out of the flow gives the element no box.
    const rect = { width: 100, height: 24 };
    const room = { rect, getBoundingClientRect: () => rect };
    expect(screenOf(drawing('"x"', { ...room, pseudoStyle: { visibility: 'hidden' } }))).toMatchObject(EMPTY);
    expect(screenOf(drawing('"x"', { ...room, pseudoStyle: { visibility: 'hidden', position: 'absolute' } }))).toMatchObject(SHOWN);
    expect(screenOf(drawing('"x"', { ...room, pseudoStyle: { display: 'none' } }))).toMatchObject(SHOWN);
  });

  // The alternative text of a content value, behind its `/`, is for a screen
  // reader and draws nothing; a `/` inside a string is text.
  it('reads the content of a pseudo element without its alternative text', () => {
    for (const content of ['"" / "alt"', '" " / "alt"', "'' / 'alt'", '"" / counter(n)', '"" ""']) {
      expect(screenOf(drawing(content)), content).toMatchObject(EMPTY);
    }
    for (const content of ['"x" / "alt"', '"x" / ""', 'url("a / b.png") / "alt"', '" / "', '"" "x"', '"\\"" / ""', 'counter(n) / ""']) {
      expect(screenOf(drawing(content)), content).toMatchObject(SHOWN);
    }
  });

  // A background around a busy part is the placeholder's own surface: it
  // counts only on an element that holds no busy part, in no shadow root
  // either.
  it('does not take the background of a placeholder for the screen', () => {
    const painted = (...children: FakeElement[]) => Object.assign(el('div', {}, children), { backgroundImage: 'linear-gradient(#fff, #eee)' });
    const skeleton = () => el('div', { 'aria-busy': 'true' }, [], [textNode('skeleton')]);
    const hosting = (rect: { width: number; height: number }, ...content: FakeElement[]) =>
      Object.assign(el('x-card', {}, [], [], rect), { shadowRoot: el('#shadow-root', {}, content) });
    const none = { width: 0, height: 0 };
    const nothing = () => el('span', {}, [], [], none);
    expect(screenOf(painted(skeleton()))).toMatchObject(LOADING);
    expect(screenOf(painted(el('div', {}, [skeleton()])))).toMatchObject(LOADING);
    expect(screenOf(painted(hosting(none, skeleton())))).toMatchObject(LOADING);
    expect(screenOf(painted(hosting(none, hosting(none, skeleton()))))).toMatchObject(LOADING);
    // A host with a box of its own is the same surface.
    expect(screenOf(painted(hosting({ width: 100, height: 24 }, skeleton())))).toMatchObject(LOADING);
    expect(screenOf(Object.assign(hosting({ width: 100, height: 24 }, skeleton()), { backgroundImage: 'url("a.png")' }))).toMatchObject(LOADING);
    // With no busy part inside, or with anything beside it, the screen is there.
    expect(screenOf(painted(nothing()))).toMatchObject(SHOWN);
    expect(screenOf(painted(hosting(none, nothing())))).toMatchObject(SHOWN);
    expect(screenOf(painted(skeleton(), el('p', {}, [], [textNode('Orders')])))).toMatchObject(SHOWN);
    expect(screenOf(painted(nothing()), skeleton())).toMatchObject(SHOWN);
    // aria-busy="false" is no busy part.
    expect(screenOf(painted(el('div', { 'aria-busy': 'false' }, [], [], none)))).toMatchObject(SHOWN);
  });

  // A dialog, and the host of a screen, are drawn by the same rule as any
  // element: text directly inside a hidden one is not visible, and a child
  // that sets visibility back is.
  it('reads no content in a hidden dialog, and the visible child of one', () => {
    const page = (...dialogs: FakeElement[]) => evaluate(screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied' }], dialogs }));
    const dialog = (over: Partial<FakeElement> = {}, children: FakeElement[] = [], nodes: FakeElement['childNodes'] = [textNode('Closed panel')]) =>
      Object.assign(el('div', { role: 'dialog' }, children, children.length > 0 ? children : nodes), over);
    expect(page(dialog())).toMatchObject(SHOWN);
    expect(page(dialog({ visibility: 'hidden' }))).toMatchObject(EMPTY);
    expect(page(dialog({ display: 'none' }))).toMatchObject(EMPTY);
    expect(page(Object.assign(el('div', {}, [dialog()]), { visibility: 'hidden' }))).toMatchObject(EMPTY);
    // The page lays out nothing below display: none.
    expect(page(Object.assign(el('div', {}, [dialog({}, [], [textNode('Closed', { width: 0, height: 0 })])]), { display: 'none' }))).toMatchObject(EMPTY);
    const child = (visibility: string) => Object.assign(el('p', {}, [], [textNode('Saved')]), { visibility });
    expect(page(dialog({ visibility: 'hidden' }, [child('visible')]))).toMatchObject(SHOWN);
    expect(page(dialog({ visibility: 'hidden' }, [child('hidden')]))).toMatchObject(EMPTY);
    // A closed panel beside an open dialog hides nothing of it.
    expect(page(dialog({ visibility: 'hidden' }), dialog())).toMatchObject(SHOWN);
  });

  it('reads the content of a dialog in its own shadow root', () => {
    const page = (over: Partial<FakeElement>, light: FakeElement['childNodes'], ...content: Array<FakeElement | FakeTextNode>) =>
      evaluate(
        screenDom({
          hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
          dialogs: [
            Object.assign(el('x-dialog', { role: 'dialog' }, light.filter((n) => n.nodeType === 1) as FakeElement[], light), over, {
              shadowRoot: el('#shadow-root', {}, content.filter((n) => n.nodeType === 1) as FakeElement[], content),
            }),
          ],
        }),
      );
    expect(page({}, [], el('p', {}, [], [textNode('Orders')]))).toMatchObject(SHOWN);
    expect(page({}, [], textNode('Orders'))).toMatchObject(SHOWN);
    expect(page({}, [], el('div', { 'aria-busy': 'true' }, [], [textNode('…')]))).toMatchObject(LOADING);
    expect(page({}, [], el('style'))).toMatchObject(EMPTY);
    expect(page({ visibility: 'hidden' }, [], textNode('Orders'))).toMatchObject(EMPTY);
    // Content the dialog's slot shows stands in the light tree.
    expect(page({}, [el('p', {}, [], [textNode('Orders')])], el('slot', {}, [], [], { width: 0, height: 0 }))).toMatchObject(SHOWN);
  });

  it('does not open a screen whose content sits in a template', () => {
    // A template's contents are inert: the walk never descends into one,
    // whatever the template holds.
    const doc = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [el('template', {}, [el('div')])] }],
    });
    expect(evaluate(doc)).toMatchObject({ mounted: null, empty: 'orders' });
  });

  it('does not open a screen whose placeholder hides inside a wrapper', () => {
    const doc = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [el('div', {}, [placeholder()])] }],
    });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: 'orders' });
  });

  it('does not open a screen whose only text is not rendered or hidden', () => {
    // A text node the page does not render (display: none up the tree) has
    // no client rectangle.
    const unrendered = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [textNode('Orders', { width: 0, height: 0 })] }],
    });
    expect(evaluate(unrendered)).toMatchObject({ mounted: null, empty: 'orders' });
    // A text under visibility: hidden keeps its rectangle, so the computed
    // visibility decides.
    const parent = el('div');
    parent.visibility = 'hidden';
    const hiddenText = textNode('Orders');
    parent.childNodes = [hiddenText];
    const hidden = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [parent] }] });
    expect(evaluate(hidden)).toMatchObject({ mounted: null, empty: 'orders' });
  });

  // A hidden element ends no walk: it is no item itself and text directly
  // inside it is not visible, but a child that sets visibility back to
  // visible is rendered, so the element children of a hidden element are
  // walked all the same.
  it('opens a screen whose visible item stands inside a hidden wrapper', () => {
    const inner = el('p', {}, [], [textNode('Hi')]);
    inner.visibility = 'visible';
    const wrapper = el('div', {}, [inner]);
    wrapper.visibility = 'hidden';
    const doc = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [wrapper] }] });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
  });

  // An element of the screen that carries an open shadow root of its own is
  // an item by its box when it has one. Without a box - display: contents,
  // or a host whose shadow content is position: absolute and leaves it no
  // height - it is no item, and what its shadow root holds decides, with the
  // busy state carried in; its light children are read after the shadow root.
  it('opens a screen whose item sits in the shadow root of a boxless element', () => {
    const contents = el('x-card', {}, [], [], { width: 0, height: 0 });
    contents.shadowRoot = el('#shadow-root', {}, [el('div')]);
    const doc = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [contents] }] });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
  });

  it('opens a screen whose boxless element holds its item out of flow', () => {
    const host = el('x-card', {}, [], [], { width: 100, height: 0 });
    host.shadowRoot = el('#shadow-root', {}, [el('div')]);
    const doc = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [host] }] });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
  });

  it('reads a placeholder in the shadow root of a boxless element as still loading', () => {
    const host = el('x-card', {}, [], [], { width: 0, height: 0 });
    host.shadowRoot = el('#shadow-root', {}, [placeholder()]);
    const doc = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [host] }] });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: 'orders', empty: null });
  });

  it('counts an element with a shadow root and a box as an item by its box', () => {
    // A child without a box and a shadow root without content: only the
    // element's own box makes it an item.
    const boxed = el('x-card', {}, [el('span', {}, [], [], { width: 0, height: 0 })]);
    boxed.shadowRoot = el('#shadow-root', {}, []);
    const doc = screenDom({ hosts: [{ id: 'orders', shadow: true, gate: 'applied', content: [boxed] }] });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
  });

  // A screen that mounts and draws all of its content in a dialog attached
  // to document.body holds nothing in its own root: without the dialog walk
  // such a screen reads as empty and its state ends at the deadline. When
  // the mounted screen itself has no visible item outside a busy element,
  // the page's dialogs are walked with the same visibleItems, and one free
  // item in one of them shows the screen.
  it('opens a screen whose content stands in a dialog on the body', () => {
    const cases: Array<[string, FakeElement]> = [
      ['role=dialog', el('div', { role: 'dialog' }, [], [textNode('Orders')])],
      ['role=alertdialog', el('div', { role: 'alertdialog' }, [], [textNode('Orders')])],
      ['dialog[open]', el('dialog', { open: '' }, [], [textNode('Orders')])],
    ];
    for (const [name, dialog] of cases) {
      const doc = screenDom({
        hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
        dialogs: [dialog],
      });
      expect(evaluate(doc), name).toMatchObject({ mounted: 'orders', busy: null, empty: null });
    }
  });

  it('does not open a screen through a dialog element that is not open', () => {
    const doc = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      dialogs: [el('dialog', {}, [], [textNode('Orders')])],
    });
    expect(evaluate(doc)).toMatchObject({ mounted: null, empty: 'orders' });
  });

  it('reads a screen whose dialog holds only busy content as still loading', () => {
    const doc = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      dialogs: [el('div', { role: 'dialog' }, [], [placeholder()])],
    });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: 'orders', empty: null });
  });

  it('reads a dialog that is busy as a whole as still loading', () => {
    // aria-busy on the dialog itself.
    const itself = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      dialogs: [el('div', { role: 'dialog', 'aria-busy': 'true' }, [], [textNode('Orders')])],
    });
    expect(evaluate(itself)).toMatchObject({ mounted: 'orders', busy: 'orders', empty: null });
    // aria-busy on an element the dialog stands inside.
    const held = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      dialogs: [
        el('div', { 'aria-busy': 'true' }, [el('div', { role: 'dialog' }, [], [textNode('Orders')])]),
      ],
    });
    expect(evaluate(held)).toMatchObject({ mounted: 'orders', busy: 'orders', empty: null });
  });

  it('does not walk a dialog inside the screen container or the boot fallback', () => {
    // The shell's own markup in the container is never the screen's content.
    const boxed = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      containerDialogs: [el('div', { role: 'dialog' }, [], [textNode('Orders')])],
    });
    expect(evaluate(boxed)).toMatchObject({ mounted: null, empty: 'orders' });
    // The boot fallback is judged before the walk: a dialog that stands in a
    // dismissed fallback is not the screen's content either.
    const booted = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      boot: 'hidden',
      bootDialogs: [el('div', { role: 'dialog' }, [], [textNode('Orders')])],
    });
    expect(evaluate(booted)).toMatchObject({ mounted: null, empty: 'orders' });
  });

  it('opens a screen whose dialog holds an embedded extension with a gate of its own', () => {
    // An extension embedded in the screen's dialog carries its own style
    // gate, and the gate rule of the container's hosts is not the dialog
    // walk's: what the embedded extension holds decides as it stands.
    const embedded = el(
      'div',
      { 'data-extension-id': 'widget', 'data-mfe-style-gate': '', 'data-mfe-styles': 'pending' },
      [el('div')],
    );
    const doc = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      dialogs: [el('div', { role: 'dialog' }, [embedded])],
    });
    expect(evaluate(doc)).toMatchObject({ mounted: 'orders', busy: null, empty: null });
  });

  // The shell's modal layer (MfeScreenContainer.tsx writes data-modal-layer
  // on it) is the shell's own dialog over the screen, never the screen's
  // content: a dialog that is, or stands inside, the layer is not walked,
  // whatever the layer holds and whatever a style gate inside it reports.
  it('reads the shell modal layer as open and never as the screen content', () => {
    const layer = (content: FakeElement[], closed = false) =>
      el(
        'div',
        closed
          ? { 'data-modal-layer': '', 'data-modal-open': 'false' }
          : { 'data-modal-layer': '', 'data-modal-open': 'true', role: 'dialog' },
        content,
      );
    const errorCard = el('div', {}, [], [textNode('Something went wrong')]);
    // An open layer over an empty screen: the card in it is no content, the
    // screen stays empty, and the read names the layer open.
    const open = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      dialogs: [layer([errorCard])],
    });
    expect(evaluate(open)).toMatchObject({ mounted: null, empty: 'orders', modalLayer: true });
    // A closed layer is not open and holds no content either way.
    const closed = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      dialogs: [layer([errorCard], true)],
    });
    expect(evaluate(closed)).toMatchObject({ mounted: null, empty: 'orders', modalLayer: false });
    // A healthy screen under an open layer is shown as before.
    const healthy = screenDom({
      hosts: [{ id: 'orders', shadow: true, reveal: true, gate: 'applied' }],
      dialogs: [layer([errorCard])],
    });
    expect(evaluate(healthy)).toMatchObject({ mounted: 'orders', busy: null, modalLayer: true });
  });

  // The layer the shell opens over a screen can hold healthy content of its
  // own - a modal with a title and a form behind a style gate that applied -
  // and the screen under it still shows nothing: that content is the shell's
  // dialog, never the screen's, so the read leaves the screen empty and names
  // the layer open, and the wait holds with the layer named for its deadline.
  it('keeps a healthy modal layer from standing in for an empty screen', () => {
    const layer = el(
      'div',
      { 'data-modal-layer': '', 'data-modal-open': 'true', role: 'dialog', 'aria-modal': 'true' },
      [
        el('div', { 'data-mfe-style-gate': '', 'data-mfe-styles': 'applied' }, [
          el('h2', {}, [], [textNode('New order')]),
          el('form', {}, [el('input')]),
        ]),
      ],
    );
    const doc = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      dialogs: [layer],
    });
    const state = evaluate(doc);
    expect(state).toMatchObject({ mounted: null, empty: 'orders', modalLayer: true });
    // The verdict the read gives waits with the layer named, so the wait's
    // deadline fails the state with the layer in the message.
    expect(
      screenVerdict({ ...state, consoleLines: [] }, screenRequest('/?screen=orders')),
    ).toEqual({ status: 'waiting', empty: 'orders', modalLayer: true });
  });

  it('fails an app that did not start even when a dialog stands open on the body', () => {
    // The boot fallback overlay covers the whole page, so it is judged
    // before any dialog of the page: a screen whose dialog holds content is
    // still behind an app that never started.
    const doc = screenDom({
      hosts: [{ id: 'orders', shadow: true, gate: 'applied' }],
      boot: 'visible',
      dialogs: [el('div', { role: 'dialog' }, [], [textNode('Orders')])],
    });
    expect(
      screenVerdict({ ...evaluate(doc), consoleLines: [] }, screenRequest('/?screen=orders')),
    ).toEqual({
      status: 'failed',
      message: 'the app did not start: "This page could not be loaded."',
    });
  });

  describe('failureCause', () => {
    const STYLES_PREFIX = '[MFE Bootstrap] Failed to load the styles of a screen';

    it('falls back to the mark message when the stage line carries no text after the prefix', () => {
      // The styles line is printed without the sheet addresses it could not
      // load; the empty text it leaves is no cause, the mark's own message is.
      expect(failureCause({ extensionId: 'orders', stage: 'styles', message: 'the mark text' }, [
        `error: ${STYLES_PREFIX}`,
      ])).toBe('the mark text');
    });

    it('reads the mount cause only from the line that names the mark extension id', () => {
      // Another screen of the same page may have failed earlier; its line
      // names another id and is not this mark's cause.
      const lines = ['error: [MFE Bootstrap] Failed to load screen other: TypeError: other broke'];
      expect(failureCause({ extensionId: 'orders', stage: 'mount', message: 'the mark' }, lines)).toBe('the mark');
      expect(
        failureCause(
          { extensionId: 'orders', stage: 'mount', message: 'the mark' },
          [...lines, 'error: [MFE Bootstrap] Failed to load screen orders: TypeError: gone'],
        ),
      ).toBe('TypeError: gone');
    });

    it('reads the styles cause from the line of the sheet that failed', () => {
      // The styles line names the sheet whose load failed (the runner cuts the
      // address it may carry to its path), so the cause says which sheet.
      expect(
        failureCause({ extensionId: 'orders', stage: 'styles', message: 'the mark' }, [
          `error: ${STYLES_PREFIX} https://host/missing.css`,
        ]),
      ).toBe('https://host/missing.css');
    });

    it('stops at the latest styles line when it names no sheet, taking the mark message', () => {
      // The styles line is not tied to an id, so the latest line of the stage
      // is the mark's own: a failed @import prints no address after the
      // prefix, and the older line of another screen's sheet below it in the
      // log must not stand for this mark's cause.
      expect(failureCause({ extensionId: 'orders', stage: 'styles', message: 'the mark text' }, [
        `error: ${STYLES_PREFIX} https://host/other.css`,
        `error: ${STYLES_PREFIX}`,
      ])).toBe('the mark text');
    });
  });

  describe('screenRequest', () => {
    it('reads the screen name and the root from the address as the person gave it', () => {
      expect(screenRequest('/')).toEqual({ mode: 'route', route: '/', screen: null, isRoot: true });
      expect(screenRequest('')).toEqual({ mode: 'route', route: '', screen: null, isRoot: true });
      expect(screenRequest('/?screen=orders;tab=open')).toEqual({
        mode: 'route',
        route: '/?screen=orders;tab=open',
        screen: 'orders',
        isRoot: true,
      });
      expect(screenRequest('/?screen=orders')).toEqual({
        mode: 'route',
        route: '/?screen=orders',
        screen: 'orders',
        isRoot: true,
      });
      expect(screenRequest('/login')).toEqual({ mode: 'route', route: '/login', screen: null, isRoot: false });
      expect(screenRequest('/login?other=1')).toEqual({
        mode: 'route',
        route: '/login?other=1',
        screen: null,
        isRoot: false,
      });
      expect(screenRequest('/?other=1')).toEqual({ mode: 'route', route: '/?other=1', screen: null, isRoot: true });
      // A route that starts with // is a path on the app's origin, not a
      // host: parsed as an address of its own it throws for one route and
      // reads another as the root, and routes[0] is parsed before the loop,
      // so one malformed --routes entry would abort the run with no report.
      // The double slash stays in the path, so neither reads as the root.
      expect(screenRequest('//?screen=orders')).toEqual({
        mode: 'route',
        route: '//?screen=orders',
        screen: 'orders',
        isRoot: false,
      });
      expect(screenRequest('//login')).toEqual({
        mode: 'route',
        route: '//login',
        screen: null,
        isRoot: false,
      });
      // A value that only carries parameters names no screen.
      expect(screenRequest('/?screen=;tab=open').screen).toBeNull();
      // A fragment is not part of the screen name: with it in, the request
      // never matches the screen the page settled on and only the sweep
      // timeout could end the wait.
      expect(screenRequest('/?screen=orders#top').screen).toBe('orders');
      expect(screenRequest('/#top').isRoot).toBe(true);
    });
  });

  describe('screenVerdict', () => {
    const read = (over: object) => ({
      container: true,
      failed: null,
      mounted: null,
      search: '',
      anyShadowRoot: false,
      consoleLines: [] as string[],
      ...over,
    });
    const BOOTSTRAP_LINE = 'error: [MFE Bootstrap] Failed to bootstrap MFE: TypeError: no registry';
    const MOUNT_LINE = 'error: [MFE Bootstrap] Failed to load screen orders: TypeError: gone\n    at mount';

    it('fails on a failure mark, with the last console line of that stage as the cause', () => {
      const verdict = screenVerdict(
        read({
          failed: { extensionId: 'orders', stage: 'mount', message: 'the mark' },
          consoleLines: ['error: before', MOUNT_LINE, 'error: after'],
        }),
        screenRequest('/?screen=orders'),
      );
      expect(verdict).toEqual({
        status: 'failed',
        message: 'screen failed to load (mount, orders): TypeError: gone',
      });
    });

    it('keeps the last matching line and only its first line, without the prefix', () => {
      const verdict = screenVerdict(
        read({
          failed: { extensionId: 'orders', stage: 'bootstrap', message: 'the mark' },
          consoleLines: [BOOTSTRAP_LINE, 'error: [MFE Bootstrap] Failed to bootstrap MFE: first\nsecond\nthird'],
        }),
        screenRequest('/'),
      );
      expect(verdict.message).toBe('screen failed to load (bootstrap, orders): first');
    });

    it('falls back to the mark message when the console carries no line of that stage', () => {
      const verdict = screenVerdict(
        read({ failed: { extensionId: 'orders', stage: 'styles', message: 'the mark text' } }),
        screenRequest('/?screen=orders'),
      );
      expect(verdict.message).toBe('screen failed to load (styles, orders): the mark text');
    });

    it('finds the mount cause even when the mark carries no extension id', () => {
      const verdict = screenVerdict(
        read({
          failed: { extensionId: '', stage: 'mount', message: 'the mark' },
          consoleLines: [MOUNT_LINE],
        }),
        screenRequest('/'),
      );
      expect(verdict.message).toBe('screen failed to load (mount): TypeError: gone');
    });

    it('fails an address that names no screen and is not the root', () => {
      expect(screenVerdict(read({}), screenRequest('/login'))).toEqual({
        status: 'failed',
        message: 'the address "/login" names no screen; a screen\'s address is "/?screen=<name>"',
      });
    });

    it('opens the root and a named screen only when the page shows them', () => {
      const request = screenRequest('/?screen=orders');
      expect(screenVerdict(read({ mounted: 'orders', search: '?screen=orders' }), request)).toEqual({ status: 'open' });
      // Mounted, but the address the page settled on names another screen.
      expect(screenVerdict(read({ mounted: 'orders', search: '?screen=other' }), request)).toEqual({ status: 'waiting' });
      expect(screenVerdict(read({ mounted: null, search: '?screen=orders' }), request)).toEqual({ status: 'waiting' });
      expect(screenVerdict(read({ mounted: 'orders' }), screenRequest('/'))).toEqual({ status: 'open' });
      expect(screenVerdict(read({}), screenRequest('/'))).toEqual({ status: 'waiting' });
    });

    it('holds a screen that is mounted and shows nothing, naming it for the deadline', () => {
      const request = screenRequest('/?screen=orders');
      expect(screenVerdict(read({ empty: 'orders', search: '?screen=orders' }), request)).toEqual({
        status: 'waiting',
        empty: 'orders',
      });
      // A page that shows a screen is open, whatever a blank host holds.
      expect(screenVerdict(read({ mounted: 'tasks', search: '?screen=orders' }), request)).toEqual({
        status: 'open',
      });
      expect(
        screenVerdict(read({ empty: 'orders', search: '?screen=orders' }), menuRequest('orders')),
      ).toEqual({ status: 'waiting', empty: 'orders' });
    });

    it('keeps the container rules for a page that has one, and menu mode on a page without one', () => {
      const boxed = read({ mounted: 'orders', search: '?screen=orders' });
      expect(screenVerdict(boxed, screenRequest('/?screen=orders')).status).toBe('open');
      expect(screenVerdict(read({}), screenRequest('/?screen=orders')).status).toBe('waiting');
      // A clicked item whose id is known waits for the container like an
      // address that names a screen: an unrelated shadow root - a widget
      // behind a redirect to sign-in - says nothing about that screen.
      const bare = read({ container: false });
      expect(screenVerdict({ ...bare, anyShadowRoot: true }, menuRequest('orders')).status).toBe('waiting');
      expect(screenVerdict(bare, menuRequest('orders')).status).toBe('waiting');
    });

    it('falls back to a mounted shadow root without an id only while no container was seen', () => {
      const bare = read({ container: false });
      expect(screenVerdict({ ...bare, anyShadowRoot: true }, menuRequest(null))).toEqual({ status: 'open' });
      expect(screenVerdict(bare, menuRequest(null)).status).toBe('waiting');
      // The container was seen earlier on this page load and is gone now: the
      // page is this shell's, so the label was already looked for among the
      // shell's menu items, and the state fails instead of opening on any
      // shadow root.
      expect(
        screenVerdict({ ...bare, anyShadowRoot: true }, menuRequest(null, 'Profile'), { containerSeen: true }),
      ).toEqual({
        status: 'failed',
        message: '"Profile" is not a menu item of the shell: no menu-item- element has this label',
      });
    });

    // Where the shell's container is, the click was looked for among the
    // shell's own menu items first: a label none of them carries clicked
    // something else, and whatever the page already shows is not the screen
    // the label stands for.
    it('fails a label that no shell menu item carries once the container is there', () => {
      const message = '"Profile" is not a menu item of the shell: no menu-item- element has this label';
      expect(screenVerdict(read({ mounted: 'home' }), menuRequest(null, 'Profile'))).toEqual({
        status: 'failed',
        message,
      });
      expect(screenVerdict(read({}), menuRequest(null, 'Profile'))).toEqual({ status: 'failed', message });
    });

    it('keeps the shadow-root fallback for a page without the container, unless it belongs to the shell', () => {
      const bare = read({ container: false });
      expect(screenVerdict({ ...bare, anyShadowRoot: true }, menuRequest(null, 'Profile'))).toEqual({ status: 'open' });
      expect(
        screenVerdict({ ...bare, anyShadowRoot: true, shell: true }, menuRequest(null, 'Profile')),
      ).toEqual({ status: 'waiting' });
      expect(
        screenVerdict({ ...bare, anyShadowRoot: true, shell: true }, menuRequest(null, 'Profile'), { noShell: true }),
      ).toEqual({ status: 'open' });
    });

    // --no-shell is the person's word that this project's pages have no
    // screen container on purpose. A page load that has one is not what the
    // word describes, so the call is wrong: the state fails at once, for
    // every kind of request, and the message says to drop the flag.
    it('fails at once when --no-shell is given and the page has the container', () => {
      const request = screenRequest('/?screen=orders');
      const message =
        'this page has the shell\'s screen container, so --no-shell does not apply to it: drop the flag';
      expect(screenVerdict(read({ mounted: 'orders', search: '?screen=orders' }), request, { noShell: true })).toEqual({
        status: 'failed',
        message,
      });
      // A container an earlier read of the same page load saw is enough.
      expect(screenVerdict(read({}), request, { noShell: true, containerSeen: true })).toEqual({
        status: 'failed',
        message,
      });
      // Every kind of request: a root address, a menu item with an id, and
      // one the click found no element for.
      expect(screenVerdict(read({}), screenRequest('/'), { noShell: true })).toEqual({
        status: 'failed',
        message,
      });
      expect(screenVerdict(read({}), menuRequest('orders'), { noShell: true })).toEqual({
        status: 'failed',
        message,
      });
      expect(screenVerdict(read({}), menuRequest(null, 'Profile'), { noShell: true })).toEqual({
        status: 'failed',
        message,
      });
    });

    it('names a screen failure mark and a visible boot fallback before the --no-shell refusal', () => {
      const request = screenRequest('/?screen=orders');
      const marked = read({
        failed: { extensionId: 'orders', stage: 'bootstrap', message: 'the mark' },
        consoleLines: [],
      });
      expect(screenVerdict(marked, request, { noShell: true })).toEqual({
        status: 'failed',
        message: 'screen failed to load (bootstrap, orders): the mark',
      });
      expect(screenVerdict(read({ bootFallback: 'This page could not be loaded.' }), request, { noShell: true })).toEqual({
        status: 'failed',
        message: 'the app did not start: "This page could not be loaded."',
      });
    });

    // A mounted screen whose whole content still reports busy is not shown
    // yet: the wait holds for every kind of request, and the wait's deadline
    // names that screen instead of a bare timeout.
    it('holds a mounted screen whose whole content is busy, for every request', () => {
      const loading = read({ mounted: 'orders', search: '?screen=orders', busy: 'orders' });
      expect(screenVerdict(loading, screenRequest('/?screen=orders'))).toEqual({ status: 'waiting', busy: 'orders' });
      expect(screenVerdict(read({ mounted: 'orders', busy: 'orders' }), screenRequest('/'))).toEqual({
        status: 'waiting',
        busy: 'orders',
      });
      expect(screenVerdict(loading, menuRequest('orders'))).toEqual({ status: 'waiting', busy: 'orders' });
      // The screen free again is open as before.
      expect(
        screenVerdict(read({ mounted: 'orders', search: '?screen=orders' }), screenRequest('/?screen=orders')),
      ).toEqual({ status: 'open' });
      // Another screen being busy says nothing about the requested one.
      expect(
        screenVerdict(read({ mounted: 'other', search: '?screen=other', busy: 'other' }), screenRequest('/?screen=orders')),
      ).toEqual({ status: 'waiting' });
    });

    // The screen's own dialogs are part of the one shown rule, so a screen
    // that shows nothing under the shell's open modal layer waits with the
    // layer named for the deadline; under a healthy layer - no dialog open
    // over the screen - the plain words hold, and a busy screen is named by
    // its own id whatever the layer does.
    it('names the shell modal layer on the empty wait only while its dialog is open', () => {
      const request = screenRequest('/?screen=orders');
      expect(screenVerdict(read({ empty: 'orders', modalLayer: true }), request)).toEqual({
        status: 'waiting',
        empty: 'orders',
        modalLayer: true,
      });
      expect(screenVerdict(read({ empty: 'orders' }), request)).toEqual({
        status: 'waiting',
        empty: 'orders',
      });
      expect(
        screenVerdict(read({ mounted: 'orders', search: '?screen=orders', busy: 'orders', modalLayer: true }), request),
      ).toEqual({ status: 'waiting', busy: 'orders' });
    });

    // A shell that has not drawn its container yet - the page still behind its
    // start or sign-in state - must not read as a project without the shell.
    it('waits for the container when the address names a screen, whatever the wait has clocked', () => {
      const bare = read({ container: false });
      expect(screenVerdict(bare, screenRequest('/?screen=orders'))).toEqual({ status: 'waiting' });
      expect(
        screenVerdict(bare, screenRequest('/?screen=orders'), { withoutContainerMs: 10_000 }),
      ).toEqual({ status: 'waiting' });
    });

    it('waits for the container on an address without a screen name, then measures the page as it is', () => {
      const bare = read({ container: false });
      expect(screenVerdict(bare, screenRequest('/'))).toEqual({ status: 'waiting' });
      expect(screenVerdict(bare, screenRequest('/login'))).toEqual({ status: 'waiting' });
      // Gone without a container for the grace: a project without this shell,
      // measured as the page is, and marked so the other widths need no wait.
      expect(screenVerdict(bare, screenRequest('/'), { withoutContainerMs: 5_000 })).toEqual({
        status: 'open',
        noShell: true,
      });
      // The runner caps the grace at its own timeout, and passes Infinity for a
      // page it already accepted.
      expect(
        screenVerdict(bare, screenRequest('/'), { withoutContainerMs: 1_000, acceptAfterMs: 1_000 }),
      ).toEqual({ status: 'open', noShell: true });
      expect(
        screenVerdict(bare, screenRequest('/'), {
          withoutContainerMs: Number.POSITIVE_INFINITY,
          acceptAfterMs: 5_000,
        }),
      ).toEqual({ status: 'open', noShell: true });
    });

    it('opens menu mode when the clicked item is the mounted screen', () => {
      expect(screenVerdict(read({ mounted: 'orders' }), menuRequest('orders'))).toEqual({ status: 'open' });
      expect(screenVerdict(read({ mounted: 'other' }), menuRequest('orders')).status).toBe('waiting');
      expect(screenVerdict(read({ mounted: null }), menuRequest('orders')).status).toBe('waiting');
      // An item whose test id carries no extension id clicked something
      // outside the shell's menu, and the container is there: whatever the
      // page shows is not the screen the label stands for, so it is a
      // failure ('fails a label that no shell menu item carries...' above),
      // never a measurement of the mounted screen.
      expect(screenVerdict(read({ mounted: 'other' }), menuRequest(null)).status).toBe('failed');
    });

    it('counts a menu-mode mark only for the clicked item or for an unknown item', () => {
      // The page's first screen may have failed on its own; that is not the clicked screen's failure.
      const other = read({ failed: { extensionId: 'other', stage: 'mount', message: 'the mark' }, consoleLines: [MOUNT_LINE] });
      expect(screenVerdict(other, menuRequest('orders')).status).toBe('waiting');
      const unknown = read({ failed: { extensionId: '', stage: 'bootstrap', message: 'the mark' }, consoleLines: [BOOTSTRAP_LINE] });
      expect(screenVerdict(unknown, menuRequest('orders')).status).toBe('failed');
      const clicked = read({ failed: { extensionId: 'orders', stage: 'mount', message: 'the mark' }, consoleLines: [MOUNT_LINE] });
      expect(screenVerdict(clicked, menuRequest('orders')).status).toBe('failed');
      // With no clicked id at all, the mark of another screen is not this
      // state's failure - but the container is there and no shell menu item
      // carries the label, so the state fails for that, and the unknown-item
      // mark still comes first.
      expect(screenVerdict(other, menuRequest(null)).status).toBe('failed');
      expect(screenVerdict(unknown, menuRequest(null)).status).toBe('failed');
    });

    // The styles mark's id comes from the expression, which reads it from the
    // mark's gate frame; here it is already resolved.
    it('gives a menu mode styles failure to the screen whose gate failed, and not to the clicked one', () => {
      const STYLES_LINE = 'error: [MFE Bootstrap] Failed to load the styles of a screen http://host/missing.css';
      // home failed its styles and tasks was clicked: the mark names home, so
      // the wait holds, and the state opens once tasks has mounted.
      const home = read({
        failed: { extensionId: 'home', stage: 'styles', message: 'the mark' },
        consoleLines: [STYLES_LINE],
        mounted: null,
      });
      expect(screenVerdict(home, menuRequest('tasks')).status).toBe('waiting');
      expect(screenVerdict({ ...home, mounted: 'tasks' }, menuRequest('tasks'))).toEqual({ status: 'open' });
      // tasks failed its own styles: the sheet address is the cause.
      const clicked = read({
        failed: { extensionId: 'tasks', stage: 'styles', message: 'the mark' },
        consoleLines: [STYLES_LINE],
      });
      expect(screenVerdict(clicked, menuRequest('tasks'))).toEqual({
        status: 'failed',
        message: 'screen failed to load (styles, tasks): http://host/missing.css',
      });
    });

    it('counts an empty-id styles mark in route mode as before', () => {
      const failed = read({
        failed: { extensionId: '', stage: 'styles', message: 'the mark' },
        consoleLines: ['error: [MFE Bootstrap] Failed to load the styles of a screen http://host/missing.css'],
      });
      expect(screenVerdict(failed, screenRequest('/?screen=orders'))).toEqual({
        status: 'failed',
        message: 'screen failed to load (styles): http://host/missing.css',
      });
    });

    // The boot fallback overlay covers the whole page, so nothing else on it
    // can be measured: the app did not start, whatever was asked for.
    const BOOT_TEXT = 'This page could not be loaded.';

    it('fails at once on a visible boot fallback, in every mode, container or not', () => {
      const message = `the app did not start: "${BOOT_TEXT}"`;
      expect(screenVerdict(read({ bootFallback: BOOT_TEXT }), screenRequest('/?screen=orders'))).toEqual({
        status: 'failed',
        message,
      });
      expect(screenVerdict(read({ bootFallback: BOOT_TEXT }), screenRequest('/'))).toEqual({
        status: 'failed',
        message,
      });
      const bare = read({ container: false, bootFallback: BOOT_TEXT });
      expect(screenVerdict(bare, screenRequest('/?screen=orders'))).toEqual({ status: 'failed', message });
      expect(screenVerdict(read({ bootFallback: BOOT_TEXT }), menuRequest(null))).toEqual({
        status: 'failed',
        message,
      });
      expect(screenVerdict({ ...bare, anyShadowRoot: true }, menuRequest(null))).toEqual({
        status: 'failed',
        message,
      });
      expect(screenVerdict(bare, menuRequest('orders'))).toEqual({ status: 'failed', message });
    });

    it('lets a failure mark of a screen come before the boot fallback', () => {
      const verdict = screenVerdict(
        read({
          failed: { extensionId: 'orders', stage: 'mount', message: 'the mark' },
          bootFallback: BOOT_TEXT,
          consoleLines: [MOUNT_LINE],
        }),
        screenRequest('/?screen=orders'),
      );
      expect(verdict.message).toBe('screen failed to load (mount, orders): TypeError: gone');
    });

    it('fails on a visible fallback whose text is empty', () => {
      expect(screenVerdict(read({ bootFallback: '' }), screenRequest('/'))).toEqual({
        status: 'failed',
        message: 'the app did not start: ""',
      });
    });

    it('reads a page whose fallback is dismissed as any other page of the shell', () => {
      expect(screenVerdict(read({ shell: true, mounted: 'orders' }), screenRequest('/'))).toEqual({ status: 'open' });
      expect(screenVerdict(read({ shell: true }), screenRequest('/'))).toEqual({ status: 'waiting' });
    });

    // A page that carries the shell's boot fallback markup belongs to this
    // shell: the wait holds it to its deadline instead of accepting it at the
    // grace, and the deadline is what names the failure.
    it('keeps waiting for a page of this shell that has no container, at the grace and past it', () => {
      const bare = read({ container: false, shell: true });
      const waiting = { status: 'waiting', shellNoContainer: true };
      expect(screenVerdict(bare, screenRequest('/'), { withoutContainerMs: 4_000 })).toEqual(waiting);
      expect(screenVerdict(bare, screenRequest('/'), { withoutContainerMs: 5_000 })).toEqual(waiting);
      // An acceptance already earned is blocked again while the page carries
      // the shell's markup.
      expect(
        screenVerdict(bare, screenRequest('/'), {
          withoutContainerMs: Number.POSITIVE_INFINITY,
          acceptAfterMs: 5_000,
        }),
      ).toEqual(waiting);
    });

    it('accepts the page at the grace with --no-shell even when it carries the shell markup', () => {
      const bare = read({ container: false, shell: true });
      expect(screenVerdict(bare, screenRequest('/'), { withoutContainerMs: 5_000, noShell: true })).toEqual({
        status: 'open',
        noShell: true,
      });
    });

    it('keeps the wait rules for an address that names a screen and a menu item with an id', () => {
      const bare = read({ container: false, shell: true });
      expect(screenVerdict(bare, screenRequest('/?screen=orders'), { withoutContainerMs: 10_000 })).toEqual({
        status: 'waiting',
      });
      expect(screenVerdict(bare, menuRequest('orders'), { withoutContainerMs: 10_000 })).toEqual({
        status: 'waiting',
      });
    });
  });
});

// The screen check right before a sweep, at every width, and the console
// window every state covers. Both run on the same session the page load used,
// so the tests drive them over a fake session whose page reads are queued.
describe('the sweep checks a width runs on the loaded page', () => {
  const open = { container: true, failed: null, mounted: 'orders', search: '?screen=orders', anyShadowRoot: true };
  const waiting = { container: true, failed: null, mounted: null, search: '?screen=orders', anyShadowRoot: true };
  const request = screenRequest('/?screen=orders');

  // A session whose page reads come back in the queued order; the last read
  // repeats, so a poll that never recovers keeps reading the same page.
  function fakeSession(reads: object[]) {
    const queue = [...reads];
    return {
      consoleLines: ['error: [MFE Bootstrap] Failed to load screen orders: TypeError: gone'],
      evaluate: async () => ({ value: queue.length > 1 ? queue.shift() : queue[0] }),
    };
  }

  it('opens the wait when the screen arrives while the check polls', async () => {
    // A container that appeared only after the load's first read is caught by
    // the same wait, not read once and judged blind.
    const session = fakeSession([waiting, open]) as never;
    await expect(waitForScreen(session, request, { timeoutMs: 1000 })).resolves.toEqual({
      status: 'open',
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // A shell still behind its start or sign-in state has no container yet; the
  // old wait read that as a clean page without a shell.
  it('fails an address that names a screen when the shell never draws its container', async () => {
    vi.useFakeTimers();
    const bare = { container: false, failed: null, mounted: null, search: '?screen=orders', anyShadowRoot: false };
    const session = fakeSession([bare]) as never;
    const waited = waitForScreen(session, request, { timeoutMs: 1000 });
    const settled = expect(waited).resolves.toEqual({
      status: 'failed',
      message: 'no screen opened at "/?screen=orders" within 1000ms',
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await settled;
  });

  it('accepts a root page without the container as a project without this shell only after the grace', async () => {
    const bare = { container: false, failed: null, mounted: null, search: '', anyShadowRoot: false };
    // Within the grace the page is still waited for: the shell may still be
    // on its way.
    vi.useFakeTimers();
    let settled = false;
    const waited = waitForScreen(fakeSession([bare]) as never, screenRequest('/'), {
      timeoutMs: 60_000,
    });
    void waited.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(4_750);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(250);
    expect(settled).toBe(true);
    await expect(waited).resolves.toEqual({ status: 'open', noShell: true });

    // The grace never outlives the wait: with a timeout below the constant
    // the page is accepted at the deadline, not failed by it.
    vi.useFakeTimers();
    const capped = waitForScreen(fakeSession([bare]) as never, screenRequest('/'), {
      timeoutMs: 1000,
    });
    const cappedSettled = expect(capped).resolves.toEqual({ status: 'open', noShell: true });
    await vi.advanceTimersByTimeAsync(1_000);
    await cappedSettled;
  });

  // A page of the shell whose start or sign-in takes long has no container
  // yet: the wait holds it to its deadline instead of failing at the grace,
  // and a container that arrives in time is judged by the normal rules.
  it('opens a page of the shell whose container arrives after the grace', async () => {
    vi.useFakeTimers();
    const bare = {
      container: false, failed: null, mounted: null, search: '', anyShadowRoot: false, shell: true, bootFallback: null,
    };
    const up = {
      container: true, failed: null, mounted: 'home', search: '', anyShadowRoot: false, shell: true, bootFallback: null,
    };
    const startedAt = Date.now();
    const session = {
      consoleLines: [],
      evaluate: async () => ({ value: Date.now() - startedAt < 14_000 ? bare : up }),
    };
    const waited = waitForScreen(session as never, screenRequest('/'), { timeoutMs: 20_000 });
    const settled = expect(waited).resolves.toEqual({ status: 'open' });
    await vi.advanceTimersByTimeAsync(14_000);
    await settled;
  });

  // The same page that never draws the container fails at the deadline of the
  // ordinary wait, not at the grace: a healthy app whose sign-in takes 6 to
  // 19 s is waited for, and the message names the whole wait.
  it('fails a page of the shell without the container at the deadline of the wait, not at the grace', async () => {
    vi.useFakeTimers();
    const bare = {
      container: false, failed: null, mounted: null, search: '', anyShadowRoot: false, shell: true, bootFallback: null,
    };
    const session = { consoleLines: [], evaluate: async () => ({ value: bare }) };
    let verdict: { status: string; message?: string } | undefined;
    const waited = waitForScreen(session as never, screenRequest('/'), { timeoutMs: 20_000 }).then((result) => {
      verdict = result as { status: string; message?: string };
    });
    await vi.advanceTimersByTimeAsync(NO_SHELL_GRACE_MS);
    expect(verdict).toBeUndefined();
    await vi.advanceTimersByTimeAsync(15_000);
    await waited;
    expect(verdict).toEqual({
      status: 'failed',
      message:
        'this page belongs to this shell, but the shell drew no screen container within 20000ms; ' +
        '--no-shell measures a page that has no screen container on purpose',
    });
  });

  // Acceptance and the deadline are judged on one reading of the clock per
  // round: the fake clock moves one millisecond on every reading, so a clock
  // that ticks between two reads of the same round shows up as time the wait
  // never spent, and a page accepted at the grace reads as a timeout.
  it('judges acceptance and the deadline on one reading of the clock', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    let reading = 0;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => {
      reading += 1;
      return reading;
    });
    const bare = { container: false, failed: null, mounted: null, search: '', anyShadowRoot: false };
    const opened = vi.fn();
    const waited = waitForScreen(fakeSession([bare]) as never, screenRequest('/'), {
      timeoutMs: 150,
    }).then(opened);
    try {
      for (let i = 0; i < 300 && opened.mock.calls.length === 0; i += 1) {
        await vi.advanceTimersByTimeAsync(250);
      }
      expect(opened).toHaveBeenCalledWith({ status: 'open', noShell: true });
      await waited;
    } finally {
      nowSpy.mockRestore();
    }
  });

  // A container read once makes the page one of this shell: a page that lost
  // the container again after the grace must not read as a project without
  // the shell and be swept clean.
  it('never accepts a page without the container once a read of the same page load has seen it', async () => {
    vi.useFakeTimers();
    const withContainer = { container: true, failed: null, mounted: null, search: '', anyShadowRoot: false };
    const bare = { container: false, failed: null, mounted: null, search: '', anyShadowRoot: false };
    const reads = [withContainer, bare];
    const session = {
      consoleLines: [],
      evaluate: async () => ({ value: reads.length > 1 ? reads.shift() : reads[0] }),
    };
    const waited = waitForScreen(session as never, screenRequest('/'), { timeoutMs: 60_000 });
    const settled = expect(waited).resolves.toEqual({
      status: 'failed',
      message: 'no screen opened at "/" within 60000ms',
    });
    await vi.advanceTimersByTimeAsync(60_000);
    await settled;
  });

  // The shell's boot fallback markup read once keeps the page one of this
  // shell for the load, like the container does: a later read that no longer
  // reports it must not read as a project without the shell, and the wait
  // holds the page to its deadline instead of accepting it at the grace.
  it('keeps the shell state a read of the page load saw, like the container', async () => {
    vi.useFakeTimers();
    const withShell = {
      container: false, failed: null, mounted: null, search: '', anyShadowRoot: false, shell: true, bootFallback: null,
    };
    const bare = {
      container: false, failed: null, mounted: null, search: '', anyShadowRoot: false, shell: false, bootFallback: null,
    };
    const reads = [withShell, bare];
    const session = {
      consoleLines: [],
      evaluate: async () => ({ value: reads.length > 1 ? reads.shift() : reads[0] }),
    };
    let verdict: { status: string; message?: string } | undefined;
    const waited = waitForScreen(session as never, screenRequest('/'), { timeoutMs: 60_000 }).then((result) => {
      verdict = result as { status: string; message?: string };
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(verdict).toBeUndefined();
    await vi.advanceTimersByTimeAsync(55_000);
    await waited;
    expect(verdict?.status).toBe('failed');
    expect(verdict?.message).toMatch(/belongs to this shell/);
    expect(verdict?.message).toMatch(/within 60000ms/);
  });

  // --no-shell travels from the run to the verdict through the wait: with it,
  // a page of the shell that never draws the container is measured as a page
  // without one, at the grace like any project without the shell.
  it('passes --no-shell from the run to the page it waits for', async () => {
    vi.useFakeTimers();
    const bare = {
      container: false, failed: null, mounted: null, search: '', anyShadowRoot: false, shell: true, bootFallback: null,
    };
    const session = { consoleLines: [], evaluate: async () => ({ value: bare }) };
    let verdict: { status: string; noShell?: boolean } | undefined;
    const waited = waitForScreen(session as never, screenRequest('/'), {
      timeoutMs: 60_000,
      noShell: true,
    }).then((result) => {
      verdict = result as { status: string; noShell?: boolean };
    });
    await vi.advanceTimersByTimeAsync(5_000);
    await waited;
    expect(verdict).toEqual({ status: 'open', noShell: true });
  });

  // A screen whose whole content still reports busy is never swept: the wait
  // ends at its deadline with a failure that names the screen, and one that
  // frees before the deadline opens as usual.
  it('fails at the deadline naming a screen whose content is still busy', async () => {
    vi.useFakeTimers();
    const loading = {
      container: true, failed: null, mounted: 'orders', search: '?screen=orders', anyShadowRoot: true, busy: 'orders',
    };
    const shown = {
      container: true, failed: null, mounted: 'orders', search: '?screen=orders', anyShadowRoot: true, busy: null,
    };
    const reads = [loading, loading];
    const session = {
      consoleLines: [],
      evaluate: async () => ({ value: reads.length > 1 ? reads.shift() : reads[0] }),
    };
    let verdict: { status: string; message?: string } | undefined;
    const waited = waitForScreen(session as never, request, { timeoutMs: 1_000 }).then((result) => {
      verdict = result as { status: string; message?: string };
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await waited;
    expect(verdict).toEqual({
      status: 'failed',
      message: 'screen "orders" is still loading: all of its content still reports aria-busy="true" after 1000ms',
    });

    const freeSession = { consoleLines: [], evaluate: async () => ({ value: shown }) };
    await expect(waitForScreen(freeSession as never, request, { timeoutMs: 1_000 })).resolves.toEqual({
      status: 'open',
    });
  });

  // A screen that is mounted and shows nothing is a different failure from
  // one still loading and from one that never opened: the deadline names the
  // screen it holds.
  it('fails at the deadline naming a screen that is mounted and shows nothing', async () => {
    vi.useFakeTimers();
    const blank = {
      container: true, failed: null, mounted: null, empty: 'orders', search: '?screen=orders', anyShadowRoot: true,
    };
    const session = {
      consoleLines: [],
      evaluate: async () => ({ value: blank }),
    };
    let verdict: { status: string; message?: string } | undefined;
    const waited = waitForScreen(session as never, request, { timeoutMs: 1_000 }).then((result) => {
      verdict = result as { status: string; message?: string };
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await waited;
    expect(verdict).toEqual({
      status: 'failed',
      message: 'screen "orders" is mounted and shows nothing after 1000ms',
    });
  });

  // --no-shell measures a page that has no screen container on purpose. A
  // container the page draws anyway - at once, or later than the grace, at
  // another width of the same page - is not what the word describes: the
  // wait fails at once and names the wrong call.
  it('fails a --no-shell wait whose page draws the container anyway', async () => {
    vi.useFakeTimers();
    const bare = { container: false, failed: null, mounted: null, search: '?screen=orders', anyShadowRoot: false };
    const withContainer = {
      container: true, failed: null, mounted: null, search: '?screen=orders', anyShadowRoot: true,
    };
    const reads = [bare, withContainer];
    const session = {
      consoleLines: [],
      evaluate: async () => ({ value: reads.length > 1 ? reads.shift() : reads[0] }),
    };
    let verdict: { status: string; message?: string } | undefined;
    const waited = waitForScreen(session as never, request, { timeoutMs: 60_000, noShell: true }).then((result) => {
      verdict = result as { status: string; message?: string };
    });
    await vi.advanceTimersByTimeAsync(60_000);
    await waited;
    expect(verdict).toEqual({
      status: 'failed',
      message: 'this page has the shell\'s screen container, so --no-shell does not apply to it: drop the flag',
    });
  });

  // The acceptance is the load's verdict for the page as it stood: once the
  // container shows, the page is this shell's, and the widths after that are
  // waited for by the normal rules again.
  it('a page accepted without the shell is waited for again after its container showed', async () => {
    vi.useFakeTimers();
    const bare = { container: false, failed: null, mounted: null, search: '', anyShadowRoot: false };
    const withContainer = { container: true, failed: null, mounted: null, search: '', anyShadowRoot: false };
    // The load's wait accepts the page without the shell once the grace is
    // over, and the page keeps that acceptance until a read sees the
    // container.
    const pageShell = { containerSeen: false, noShell: false };
    const loadSession = { consoleLines: [], evaluate: async () => ({ value: bare }) };
    const load = waitForScreen(loadSession as never, screenRequest('/'), {
      timeoutMs: 60_000,
      pageShell,
    });
    const loadSettled = expect(load).resolves.toEqual({ status: 'open', noShell: true });
    await vi.advanceTimersByTimeAsync(5_000);
    await loadSettled;
    expect(pageShell).toEqual({ containerSeen: false, noShell: true });

    // The next width: the container shows and is gone again. The wait must
    // hold the page to the shell's own rules, not read the old acceptance.
    const reads = [withContainer, bare];
    const widthSession = {
      consoleLines: [],
      evaluate: async () => ({ value: reads.length > 1 ? reads.shift() : reads[0] }),
    };
    const width = waitForScreen(widthSession as never, screenRequest('/'), {
      timeoutMs: 60_000,
      pageShell,
    });
    const widthSettled = expect(width).resolves.toEqual({
      status: 'failed',
      message: 'no screen opened at "/" within 60000ms',
    });
    await vi.advanceTimersByTimeAsync(60_000);
    await widthSettled;
    expect(pageShell).toEqual({ containerSeen: true, noShell: false });
  });

  it('sweeps a page the load already accepted without the shell, without waiting again', async () => {
    const bare = { container: false, failed: null, mounted: null, search: '', anyShadowRoot: false };
    const session = fakeSession([bare]) as never;
    vi.useFakeTimers();
    const opened = vi.fn();
    const waited = waitForScreen(session, screenRequest('/'), {
      timeoutMs: 60_000,
      pageShell: { containerSeen: false, noShell: true },
    }).then(opened);
    await vi.advanceTimersByTimeAsync(0);
    expect(opened).toHaveBeenCalledWith({ status: 'open', noShell: true });
    await waited;
  });

  // A width that reuses the page reads its evidence from the window the state
  // passes: the load's lines and its own, so the failure cause is this page's
  // and not another width's.
  it('reads the failure cause of a reused page from the window the state passes', async () => {
    const failed = {
      container: true,
      failed: { extensionId: 'orders', stage: 'mount', message: 'the mark' },
      mounted: null,
      search: '?screen=orders',
      anyShadowRoot: true,
    };
    const session = {
      consoleLines: [
        'log: another width swept here',
        'error: [MFE Bootstrap] Failed to load screen orders: TypeError: gone',
      ],
      evaluate: async () => ({ value: failed }),
    };
    await expect(
      waitForScreen(session as never, request, {
        consoleLines: () => [session.consoleLines[1]],
        timeoutMs: 0,
      }),
    ).resolves.toEqual({ status: 'failed', message: 'screen failed to load (mount, orders): TypeError: gone' });
  });

  // A read that fails is not a verdict: right after the theme reload and the
  // menu click the page can still be moving, and a read that would succeed a
  // few hundred ms later must not end the wait.
  it('treats a read that fails as waiting and keeps polling', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const session = {
      consoleLines: [],
      evaluate: async () => {
        calls += 1;
        if (calls < 3) throw new Error('Execution context was destroyed');
        return { value: open };
      },
    };
    const waited = waitForScreen(session as never, request, { timeoutMs: 5_000 });
    const settled = expect(waited).resolves.toEqual({ status: 'open' });
    await vi.advanceTimersByTimeAsync(1_000);
    await settled;
    expect(calls).toBe(3);
  });

  // The timeout names a read error only while the last read failed: a read
  // that succeeded after one says nothing about the screen any more, so it
  // must not stand as the cause of the timeout.
  it('forgets the last read error once a later read succeeds', async () => {
    vi.useFakeTimers();
    const waiting = { container: true, failed: null, mounted: null, search: '?screen=orders', anyShadowRoot: true };
    let calls = 0;
    const session = {
      consoleLines: [],
      evaluate: async () => {
        calls += 1;
        if (calls === 1) return { error: 'Execution context was destroyed' };
        return { value: waiting };
      },
    };
    const waited = waitForScreen(session as never, request, { timeoutMs: 1_000 });
    const settled = expect(waited).resolves.toEqual({
      status: 'failed',
      message: 'no screen opened at "/?screen=orders" within 1000ms',
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await settled;
  });

  it('fails at the deadline when no read succeeds, and names the last read error', async () => {
    vi.useFakeTimers();
    const cases = [
      {
        evaluate: async () => {
          throw new Error('Cannot find context with specified id');
        },
        error: 'Cannot find context with specified id',
      },
      { evaluate: async () => ({ error: 'TypeError: gone' }), error: 'TypeError: gone' },
    ];
    for (const { evaluate, error } of cases) {
      const session = { consoleLines: [], evaluate };
      const waited = waitForScreen(session as never, request, { timeoutMs: 500 });
      const settled = expect(waited).resolves.toEqual({
        status: 'failed',
        message: `no screen opened at "/?screen=orders" within 500ms: ${error}`,
      });
      await vi.advanceTimersByTimeAsync(500);
      await settled;
    }
  });
});

// A capture the loop asked for and could not take is reported, not thrown:
// a missing picture is evidence the report names, never a crashed run. The
// loop's own shooting (which state, which width) is covered by the cli-loop
// suite over the real main().
describe('the failure screenshot', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports a width or a capture that failed instead of throwing', async () => {
    const session = {
      setWidth: async () => {
        throw new Error('no such target');
      },
      screenshot: async () => 'png',
    };
    const result = await screenshotState(session as never, { route: '/', theme: 'dark', width: 320 }, '/out');
    expect(result).toEqual({ screenshotError: 'no such target' });
  });

  // A state that failed during its page load never ran the loop's setWidth
  // and settle, so the shot's own width call is the one that changes the
  // width: it gives the layout the settle the loop gives at every other
  // width change, and a width that already stands was settled when it was
  // set and waits nothing.
  it('gives a real width change the settle time before the picture, and a width that stands none', async () => {
    vi.useFakeTimers();
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-shot-'));
    try {
      const taken: Array<number | null> = [];
      let at: number | null = null;
      const session = {
        get width() {
          return at;
        },
        setWidth: async (width: number) => {
          at = width;
        },
        screenshot: async () => {
          taken.push(at);
          return 'png';
        },
      };
      const changed = screenshotState(
        session as never,
        { route: '/', theme: 'dark', width: 320 },
        out,
        40,
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(taken).toEqual([]);
      await vi.advanceTimersByTimeAsync(40);
      await expect(changed).resolves.toEqual({ screenshot: shotName('/', 'dark', 320) });
      expect(taken).toEqual([320]);

      const standing = screenshotState(
        session as never,
        { route: '/', theme: 'dark', width: 320 },
        out,
        40,
      );
      await vi.advanceTimersByTimeAsync(0);
      await expect(standing).resolves.toEqual({ screenshot: shotName('/', 'dark', 320) });
      expect(taken).toEqual([320, 320]);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});
