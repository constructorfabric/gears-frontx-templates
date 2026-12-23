/**
 * Minimal Chrome DevTools Protocol client over Node's built-in WebSocket
 * (Node >= 22). Deliberately not a browser-automation framework: the runner
 * needs exactly navigate / emulate width / evaluate / screenshot / console
 * capture, and carrying a framework for that would put a heavyweight
 * dependency into every consumer project for no added capability.
 *
 * The WebSocket constructor is injectable so the protocol logic (request
 * correlation, console aggregation, error surfacing) is unit-testable
 * without a browser.
 */

// A screen's module can sit behind a signed or session-bound address, and
// the browser's own errors name such an address whole. What a query, a hash
// or a login carries is the page's business; what the runner prints and
// stores is not. One rule decides, not a list of forms: every run of
// characters without white space, a double quote or angle brackets is read as a
// whole, and a run that holds a `/` anywhere is an address. Everything from
// the run's first `?` or `#` goes, whatever came before it; only a trailing
// stack position with line and column and its closing `)` is put back, so a
// cause still names the frame that threw. The login after `//` up to the
// last `@` before the next `/`, or before the end of the text when no `/`
// follows, goes too, with or without a scheme.
//
// A run with no `/` at all is a query, not ordinary text, when it opens a
// query entry from its first `?` or `#`, or when it holds a joined one
// (`&name=`); the query goes the way an address's goes. A page that logs
// `location.search` prints its query without a slash, and a page that logs
// `location.hash` prints its fragment alone, so without this the token stayed
// in the line. A name the `#` opens is a fragment entry (`HASH_ENTRY`), not a
// query entry: `QUERY_ENTRY` stays the query's own rule. Text that holds no
// entry behind its first `?` or `#` and no joined one stays: `why?`, `#fff`,
// `a=b`, `x&y`, `Error #12`.
//
// The space takes a query value apart into runs, so after a run whose query
// was cut, everything on the same line up to and including the last run that
// continues the query is the rest of that query and goes with it; the words
// after it stay. A run continues the query when it holds `&name=` and no `?`
// of its own stands before it; a run that opens its own query is cleaned as
// itself, and the search for continuations starts anew behind it. A single
// value with a space and no later continuation cannot be told from ordinary
// words: it stays, and a secret the page put in it survives.
//
// A single or double quote right behind an entry's `=` opens a quoted value
// (`name="MADEUP x"`, `name='MADEUP x'`): the value, its quotes included, is
// part of the address's own match, so the query the entry belongs to takes it
// away, and a quote with no closing one on the line takes the rest of the line
// with it. A quote that closes the quotes the address stands in ends the
// address and opens nothing - the address stands in double quotes when the
// character right before its first character is a double quote, and in single
// quotes when its own first character is one, since a single quote does not
// end a run - so the words after it stay. An entry behind a quoted value
// belongs to the query as before, also one with a quoted value of its own.
//
// The query is not dropped blindly: a `screen` entry whose value is a name
// of the router's grammar (from the entry's start to its first `;`) is kept
// as `?screen=<name>`, so a state's route, its label and its screenshot name
// keep saying which screen was measured. A value outside the grammar is no
// clean name, so the query goes whole. The hash goes as today. The
// navigation itself uses the address as given; only what is printed and
// stored is cleaned.
const FIRST_QUERY_OR_HASH = /[?#]/;
/** A trailing :line:column of a stack frame, with its closing `)`. A frame always carries both. */
const FRAME_TAIL = /(?::\d{1,9}){2}\)?$/;
/** A query entry: a name, its `=`, opened by the query's own `?` or by `&`. */
const QUERY_ENTRY = /(?:^|[?&])[^\s"'<>&=#]+=/;
/** A fragment entry: a name, its `=`, opened by the `#` of a fragment. */
const HASH_ENTRY = /#[^\s"'<>&=#]+=/;
/** A query entry that joins a previous one: `&name=`. */
const NEXT_QUERY_ENTRY = /&[^\s"'<>&=#]+=/;
/** A run that opens its own query: a `?` of its own opens a query entry. */
const OPENS_OWN_QUERY = /\?[^\s"'<>&=#]+=/;
/** An entry whose `=` is the run's last character: a quoted value may follow it. */
const ENTRY_AT_END = /(?:^|[?&#])[^\s"'<>&=#]+=$/;
/** The screen entry of a query: its value runs to the next `&`, the `#` or the run's end. */
const SCREEN_ENTRY = /(?:^|[?&])screen=([^&#\s"'<>]*)/;
/** A screen name of the router's grammar. */
const SCREEN_NAME = /^[a-z][a-z0-9-]*$/;

/**
 * The part of an address before its query with every login removed. A login
 * sits after a `//` and runs to the last `@` before the next `/`, the way
 * URL parsing reads it; with no `/` after the authority it runs to the end
 * of the text instead. The scan restarts at that `/`, so a second address
 * joined to the first without white space is cleaned too.
 *
 * @param {string} address
 * @returns {string}
 */
export function withoutLogins(address) {
  let kept = '';
  let from = 0;
  for (;;) {
    const authority = address.indexOf('//', from);
    if (authority === -1) return kept + address.slice(from);
    const path = address.indexOf('/', authority + 2);
    // With no path the authority runs to the end of the text, so the login
    // runs there too: the last `@` decides what a login carries, exactly as
    // with a path. A text with no `@` keeps its whole last run, so ordinary
    // words joined by `//` are not touched.
    const login = address.slice(authority + 2, path === -1 ? address.length : path);
    kept += address.slice(from, authority + 2) + login.slice(login.lastIndexOf('@') + 1);
    if (path === -1) return kept;
    from = path;
  }
}

/**
 * What the cut leaves where the query of one run stood: `?screen=<name>`
 * when the removed part holds a screen entry whose value is a name of the
 * router's grammar (up to the entry's first `;`), the run's trailing stack
 * position with line and column and its closing `)` in every case, else
 * nothing.
 *
 * @param {string} removed the part of the run the cut takes away
 * @returns {string}
 */
export function keptQuery(removed) {
  const screen = SCREEN_ENTRY.exec(removed);
  const name = screen === null ? '' : screen[1].split(';')[0];
  const tail = FRAME_TAIL.exec(removed)?.[0] ?? '';
  return (SCREEN_NAME.test(name) ? `?screen=${name}` : '') + tail;
}

/**
 * One run of a line, cleaned. A run that holds a `/` is an address: its
 * query, hash and login go, its path stays. A run without a `/` loses its
 * query only when it reads as one: a query entry from its first `?`, a
 * fragment entry from its first `#`, or a joined `&name=` entry anywhere,
 * with the whole run as the query when no `?` or `#` stands before it. Text
 * without an entry stays.
 *
 * @param {string} run
 * @returns {{text: string, queryCut: boolean}} what stays of the run, and
 *   whether its query was cut (the rest-of-the-query rule reads it)
 */
function cleanRun(run) {
  const mark = run.search(FIRST_QUERY_OR_HASH);
  if (!run.includes('/')) {
    if (mark === -1) {
      // No `?` and no `#`: the run reads as a query only when a joined entry
      // names one (`&name=`); the whole run is that query then, and it goes.
      // `a=b` alone opens no query and stays.
      if (!NEXT_QUERY_ENTRY.test(run)) return { text: run, queryCut: false };
      return { text: keptQuery(run), queryCut: true };
    }
    const removed = run.slice(mark);
    // A name a `#` opens is a fragment entry (`HASH_ENTRY`), not a query
    // entry: `QUERY_ENTRY` stays the query's own rule.
    if (!QUERY_ENTRY.test(removed) && !HASH_ENTRY.test(removed) && !NEXT_QUERY_ENTRY.test(run)) {
      return { text: run, queryCut: false };
    }
    return { text: run.slice(0, mark) + keptQuery(removed), queryCut: true };
  }
  if (mark === -1) return { text: withoutLogins(run), queryCut: false };
  return { text: withoutLogins(run.slice(0, mark)) + keptQuery(run.slice(mark)), queryCut: true };
}

/**
 * Whether the run continues the query before it: it holds a joined `&name=`
 * entry and no `?` of its own stands before that entry. A run whose own `?`
 * opens a query of its own (`http://b.example/z?k=1&l=2`) is no continuation
 * - it is cleaned as itself, and the search for continuations starts anew
 * behind it.
 *
 * @param {string} run
 * @returns {boolean}
 */
function continuesQuery(run) {
  const joined = NEXT_QUERY_ENTRY.exec(run);
  return joined !== null && !run.slice(0, joined.index).includes('?');
}

/** The characters a run of an address stops at: white space and angle brackets. */
const RUN_BREAK = /[\s<>]/;

/**
 * The runs of one line, in order, out of one scan. A run is what an address
 * can be made of: characters without white space, angle brackets or a double
 * quote. A single quote is an ordinary character of a run - `fetch('...')` is
 * one run, and the words of a line keep their apostrophes - except in its two
 * roles. A single or double quote right behind an entry's `=` opens a quoted
 * value (runner/cdp.mjs header): the value, its quotes included, joins the
 * run's text and the run ends there, so the query the entry belongs to takes
 * it away; with no closing quote on the line the value runs to the end of the
 * line. A single quote in a run that stands in single quotes - the run's own
 * first character is one - closes them: it ends the run and stays in the line.
 * Any other double quote ends the run and stays in the line as it is.
 *
 * A double quote the scan passed on its own stands right behind the next run:
 * the run then stands in quotes - the character right before its first
 * character is the same quote - and a quote right behind an entry's `=`
 * closes them instead of opening a value. A quote a value's own scan consumed
 * says nothing about the run behind it, so an entry behind a quoted value
 * opens a quoted value of its own.
 *
 * The scan is linear in the length of the line: every character is consumed
 * once, and the search for a closing quote never goes back.
 *
 * @param {string} line
 * @returns {Array<{text: string, start: number, end: number}>} the runs with
 *   their span in the line
 */
function scanRuns(line) {
  const runs = [];
  let i = 0;
  let quotedBefore = false;
  while (i < line.length) {
    const c = line[i];
    if (c === '"') {
      i += 1;
      quotedBefore = true;
      continue;
    }
    if (RUN_BREAK.test(c)) {
      i += 1;
      continue;
    }
    const start = i;
    const standsInQuotes = quotedBefore && start > 0 && line.charCodeAt(start - 1) === 0x22;
    // A run whose own first character is a single quote stands in single
    // quotes: a later single quote of the run closes them and ends the run,
    // whatever the run holds. A single quote before a run always joins the
    // run itself, since a single quote does not end a run - so the run's own
    // first character is where its single quotes are told from, and a quote a
    // value's own scan consumed says nothing about the run behind it.
    const standsInApostrophes = line.charCodeAt(start) === 0x27;
    quotedBefore = false;
    let text = '';
    for (;;) {
      const ch = line[i];
      if (ch === undefined || RUN_BREAK.test(ch)) break;
      if (ch === '"') {
        if (ENTRY_AT_END.test(text) && !standsInQuotes) {
          const close = line.indexOf('"', i + 1);
          const end = close === -1 ? line.length : close + 1;
          text += line.slice(i, end);
          i = end;
        }
        break;
      }
      if (ch === "'") {
        // A single quote is an ordinary character of the run - `fetch('...')`
        // is one run, and the words of a line keep their apostrophes - except
        // in its two roles: behind an entry's `=` it opens a quoted value
        // that may hold white space, and in a run that stands in single
        // quotes it closes them, ends the run and stays in the line.
        if (standsInApostrophes && i > start) break;
        if (ENTRY_AT_END.test(text)) {
          const close = line.indexOf("'", i + 1);
          const end = close === -1 ? line.length : close + 1;
          text += line.slice(i, end);
          i = end;
          break;
        }
        text += ch;
        i += 1;
        continue;
      }
      text += ch;
      i += 1;
    }
    runs.push({ text, start, end: i });
  }
  return runs;
}

/**
 * One line of the text, cleaned. After a run whose query was cut, everything
 * on the line up to and including the last run that continues the query is
 * the rest of the query the space took apart and goes with it; the words
 * after it stay. A single value with a space and no later continuation
 * cannot be told from ordinary words: it stays. A run that opens its own
 * query is cleaned as itself, and the search for continuations starts anew
 * behind it. A quoted value is part of the run it was opened behind
 * (scanRuns), so it goes with the query that run loses.
 *
 * @param {string} line
 * @returns {string}
 */
function cleanLine(line) {
  const runs = scanRuns(line);
  if (runs.length === 0) return line;
  const cleaned = runs.map((run) => cleanRun(run.text));
  // Per cut run, the runs its rest of the query covers: the last later run
  // that continues it ends the span, and the words in between two
  // continuations cannot be told from the value they split, so they go with
  // it. A run that opens its own query ends the search instead, and its own
  // continuations are searched behind it.
  const dropped = runs.map(() => false);
  for (let from = 0; from < runs.length; from += 1) {
    if (!cleaned[from].queryCut) continue;
    let last = -1;
    for (let j = from + 1; j < runs.length; j += 1) {
      if (continuesQuery(runs[j].text)) {
        last = j;
        continue;
      }
      if (OPENS_OWN_QUERY.test(runs[j].text)) break;
    }
    if (last !== -1) {
      for (let j = from + 1; j <= last; j += 1) dropped[j] = true;
      from = last;
    }
  }
  let out = '';
  let copiedTo = 0;
  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i];
    if (dropped[i]) {
      // The run sits in the rest of the query: it and the space before it go
      // with the value they continued.
      copiedTo = run.end;
      continue;
    }
    out += line.slice(copiedTo, run.start) + cleaned[i].text;
    copiedTo = run.end;
  }
  return out + line.slice(copiedTo);
}

/**
 * The text with every address cut to its path: a query, a hash or a login may
 * hold a secret. A run without a `/` is read as a query by the same rule, and
 * the rest of a query the space took apart goes with the query. The screen's
 * own name stays readable (keptQuery). A trailing :line:column and the
 * closing `)` of a stack line stay.
 *
 * @param {string} text
 * @returns {string}
 */
export function withoutAddressSecrets(text) {
  // The rest-of-the-query rule is a rule about one line: a stack trace's
  // frames are cleaned line by line, and one frame's cut never reaches into
  // the next.
  return text.split('\n').map(cleanLine).join('\n');
}

export class CdpSession {
  /**
   * @param {string} wsUrl target's webSocketDebuggerUrl
   * @param {{WebSocketImpl?: typeof WebSocket, commandTimeoutMs?: number}} [options]
   */
  constructor(wsUrl, options = {}) {
    this.wsUrl = wsUrl;
    this.WebSocketImpl = options.WebSocketImpl ?? globalThis.WebSocket;
    this.commandTimeoutMs = options.commandTimeoutMs ?? 30_000;
    this.nextId = 1;
    /** @type {Map<number, {resolve: Function, reject: Function, timer: ReturnType<typeof setTimeout>}>} */
    this.pending = new Map();
    /** @type {string[]} every console line seen on this session */
    this.consoleLines = [];
    /**
     * The width the emulation stands at, from the last setWidth this session
     * answered: a caller that sets the width again can tell a real change
     * from a width that already stands. The override survives a navigation,
     * so it stays the page's width across loads. Null before the first
     * setWidth.
     * @type {number | null}
     */
    this.width = null;
    this.ws = null;
    /**
     * Why the session is over, set once the socket errors or closes or the
     * session is closed, and never cleared: a closed socket answers nothing,
     * so every command after that must fail at once instead of stalling on
     * its own deadline.
     * @type {Error | null}
     */
    this.closed = null;
    /**
     * The loader ids whose main-frame navigation the browser has committed,
     * from `Page.frameNavigated`. An event can arrive before the reply that
     * names the same load, so what arrived is kept and a navigate that comes
     * later finds its commit here.
     * @type {Set<string>}
     */
    this.committedNavigations = new Set();
    /**
     * The navigations waiting for their commit: `{loaderId, timer, settle,
     * reject}`. Bounded by each waiter's own timer, and ended at once when
     * the session closes.
     * @type {Set<{loaderId: string, timer: ReturnType<typeof setTimeout>, settle: Function, reject: Function}>}
     */
    this.navigationWaiters = new Set();
  }

  async connect() {
    if (typeof this.WebSocketImpl !== 'function') {
      throw new Error('global WebSocket is unavailable - the runner needs Node >= 22');
    }
    this.ws = new this.WebSocketImpl(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error(`CDP WebSocket failed to open: ${withoutAddressSecrets(this.wsUrl)}`));
    });
    this.ws.onmessage = (event) => this.handleMessage(String(event.data));
    // A socket that dies mid-command must not leave navigate()/evaluate()/
    // screenshot() awaiting a reply that can never arrive. The reason is
    // kept on the session: a caller that catches a rejection (the screen
    // wait treats a failed page read as waiting) must be able to tell a
    // lost connection from a page that answered badly.
    this.ws.onerror = () => {
      this.markClosed(new Error(`connection to the browser was lost (CDP WebSocket error: ${withoutAddressSecrets(this.wsUrl)})`));
      this.rejectPending(this.closed);
    };
    this.ws.onclose = () => {
      this.markClosed(new Error(`connection to the browser was lost (CDP WebSocket closed: ${withoutAddressSecrets(this.wsUrl)})`));
      this.rejectPending(this.closed);
    };
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('Page.enable');
  }

  /** @param {string} data */
  handleMessage(data) {
    /** @type {any} */
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const { resolve, reject, timer } = this.pending.get(msg.id);
      clearTimeout(timer);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
      else resolve(msg.result);
      return;
    }
    if (msg.method === 'Page.frameNavigated') {
      // A navigation is committed when the main frame - a frame with no
      // parentId - reports the loader id the navigation reply named. A child
      // frame, or an event of another load, says nothing about the navigation
      // the runner waits for.
      const frame = msg.params?.frame;
      if (frame && frame.parentId === undefined && typeof frame.loaderId === 'string' && frame.loaderId !== '') {
        this.committedNavigations.add(frame.loaderId);
        for (const waiter of [...this.navigationWaiters]) {
          if (waiter.loaderId !== frame.loaderId) continue;
          this.navigationWaiters.delete(waiter);
          clearTimeout(waiter.timer);
          waiter.settle();
        }
      }
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = (msg.params.args ?? [])
        .map((a) => (a.value !== undefined ? String(a.value) : (a.description ?? a.type)))
        .join(' ');
      this.consoleLines.push(withoutAddressSecrets(`${msg.params.type}: ${text}`));
    } else if (msg.method === 'Runtime.exceptionThrown') {
      // An uncaught exception never passes through the console API. An Error
      // carries the browser's description with its stack; a thrown value that
      // is not an Error carries only a remote object with a value, so the
      // details text and that value stand in - the line must name the thrown
      // value, not stop at "Uncaught".
      const details = msg.params.exceptionDetails ?? {};
      const thrown = details.exception;
      const text =
        thrown?.description ??
        (thrown?.value !== undefined ? `${details.text ?? 'Uncaught'} ${String(thrown.value)}` : undefined) ??
        details.text ??
        '';
      this.consoleLines.push(withoutAddressSecrets(`exception: ${text}`));
    } else if (msg.method === 'Log.entryAdded') {
      this.consoleLines.push(withoutAddressSecrets(`log.${msg.params.entry.level}: ${msg.params.entry.text}`));
    }
  }

  /**
   * @param {string} method
   * @param {object} [params]
   * @returns {Promise<any>}
   */
  /** Reject and drop every in-flight command. @param {Error} error */
  rejectPending(error) {
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const { reject, timer } of entries) {
      clearTimeout(timer);
      reject(error);
    }
  }

  /** Keep the first reason the session ended. @param {Error} reason */
  markClosed(reason) {
    if (this.closed) return;
    this.closed = reason;
    // A navigation wait the closing answers: its commit event can never
    // arrive on a socket that is gone.
    const waiters = [...this.navigationWaiters];
    this.navigationWaiters.clear();
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(reason);
    }
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(this.closed);
    const id = this.nextId;
    this.nextId += 1;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      // A live but unresponsive socket fires neither onerror nor onclose, so
      // each command carries its own deadline. One stalled reply means the
      // session is wedged, so the deadline tears the whole session down
      // (rejecting every in-flight command) rather than skipping one reply.
      const timer = setTimeout(() => {
        this.close(new Error(`CDP command ${method} got no reply within ${this.commandTimeoutMs}ms`));
      }, this.commandTimeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
    });
  }

  /**
   * Evaluate an expression in the page. Returns `{value}` or `{error}` -
   * page-side exceptions are data for the report, never runner crashes.
   *
   * @param {string} expression
   * @param {{awaitPromise?: boolean}} [options]
   */
  async evaluate(expression, options = {}) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: options.awaitPromise ?? false,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      return {
        error: withoutAddressSecrets(
          result.exceptionDetails.exception?.description ?? result.exceptionDetails.text,
        ),
      };
    }
    return { value: result.result?.value };
  }

  /**
   * Navigate the page and wait until the main frame has committed that
   * navigation: a `Page.frameNavigated` whose frame has no `parentId` and
   * whose `loaderId` is the one the reply named. The reply only says that the
   * navigation started, and chrome-headless-shell can be past the blank
   * page's commit before the next command arrives, which loses the reply to
   * that command - so the commit is what this waits for, not the reply. The
   * commit event can arrive before the reply; what arrived is kept, so the
   * order does not matter. A reply with no `loaderId` is a navigation within
   * the document and has nothing to wait for; a reply with an `errorText` is
   * an error that names it. The wait is bounded by the command timeout: a
   * browser that never commits the page fails the run, it does not stall it.
   *
   * @param {string} url
   */
  async navigate(url) {
    const reply = await this.send('Page.navigate', { url });
    if (reply?.errorText) {
      throw new Error(
        `CDP navigation to ${withoutAddressSecrets(url)} failed: ${withoutAddressSecrets(reply.errorText)}`,
      );
    }
    const loaderId = reply?.loaderId;
    if (typeof loaderId !== 'string' || loaderId === '') return;
    if (this.committedNavigations.has(loaderId)) return;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.navigationWaiters.delete(waiter);
        reject(
          new Error(
            `the browser did not open ${withoutAddressSecrets(url)} within ${this.commandTimeoutMs}ms: ` +
              'the navigation the reply started was never committed',
          ),
        );
      }, this.commandTimeoutMs);
      timer.unref?.();
      const waiter = {
        loaderId,
        timer,
        settle: resolve,
        reject,
      };
      this.navigationWaiters.add(waiter);
      // The session can close between the reply and this registration: the
      // closing above never saw the waiter, so the reason it kept is applied
      // here.
      if (this.closed) {
        this.navigationWaiters.delete(waiter);
        clearTimeout(timer);
        reject(this.closed);
      }
    });
  }

  /** @param {number} width @param {number} [height] */
  async setWidth(width, height = 900) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    // Only a width the emulation took counts as the one it stands at.
    this.width = width;
  }

  /** @returns {Promise<string>} base64 PNG data */
  async screenshot() {
    const result = await this.send('Page.captureScreenshot', { format: 'png' });
    return result.data;
  }

  /**
   * Wait until a console line matching `pattern` arrives (scanning from
   * `fromIndex`), or the timeout elapses. Bounded by contract: the
   * design skill forbids open-ended waits on console output.
   *
   * @param {RegExp} pattern
   * @param {number} fromIndex
   * @param {number} timeoutMs
   * @returns {Promise<string | undefined>} the matching line, if any
   */
  async waitForConsoleLine(pattern, fromIndex, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    let index = fromIndex;
    for (;;) {
      for (; index < this.consoleLines.length; index += 1) {
        if (pattern.test(this.consoleLines[index])) return this.consoleLines[index];
      }
      if (Date.now() >= deadline) return undefined;
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  /**
   * End the session: every command still in flight is rejected with
   * `reason`, and every command sent after this fails at once with it.
   *
   * @param {Error} [reason] why the session is going away
   */
  close(reason = new Error('CDP session closed')) {
    this.markClosed(reason);
    this.rejectPending(this.closed);
    try {
      this.ws?.close();
    } catch {
      /* already closed */
    }
  }
}

/**
 * Create a fresh about:blank target on a DevTools HTTP endpoint and return
 * its webSocketDebuggerUrl.
 *
 * @param {string} cdpHttpUrl e.g. http://127.0.0.1:9222
 * @param {typeof fetch} [fetchImpl]
 */
export async function newTarget(cdpHttpUrl, fetchImpl = fetch) {
  const base = cdpHttpUrl.replace(/\/$/, '');
  const response = await fetchImpl(`${base}/json/new?about:blank`, { method: 'PUT' });
  if (!response.ok) {
    throw new Error(
      withoutAddressSecrets(`CDP endpoint refused new target: HTTP ${response.status} from ${base}`),
    );
  }
  const info = await response.json();
  if (!info.webSocketDebuggerUrl) {
    throw new Error(
      withoutAddressSecrets(`CDP endpoint returned no webSocketDebuggerUrl: ${JSON.stringify(info)}`),
    );
  }
  return info.webSocketDebuggerUrl;
}
