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
// the browser's own errors name such an address whole. What a query, a
// fragment or a login carries is the page's business; what the runner prints
// and stores is not. Text that comes from outside the runner (console lines,
// page and browser errors, server output, the start command) therefore loses,
// in each line, the logins of its addresses and everything from the start of
// its first query or fragment to the end of the line, `[cut]` standing in its
// place. A list of entries printed without its `?` goes from its first entry.
// Nothing tells where a value ends - it can hold quotes, spaces,
// colons - so the words behind the address and a stack position go with it;
// a value with a raw line break ends at the break. The cut is made on the
// outside text alone, before it goes into a sentence of the runner: a
// finished sentence is never cut, or its own words and labels would go.

/** What stands where a query or a fragment was. */
const CUT = '[cut]';
const SPACE = /\s/;
/** A run of a line that can hold an address. */
const ADDRESS_RUN = /[^\s"<>]+/g;

/**
 * The part of an address before its query with every login removed. A login
 * sits after a `//` and runs to the last `@` before the next `/`, the way
 * URL parsing reads it; with no `/` after the authority it runs to the end
 * of the text instead. The scan restarts at that `/`, so a second address
 * joined to the first without white space is cleaned too.
 *
 * @param {string} address
 * @param {string[]} [removed] receives each login that was removed
 * @returns {string}
 */
export function withoutLogins(address, removed) {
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
    const host = address.slice(authority + 2, path === -1 ? address.length : path);
    const login = host.slice(0, host.lastIndexOf('@') + 1);
    if (login !== '') removed?.push(login);
    kept += address.slice(from, authority + 2) + host.slice(login.length);
    if (path === -1) return kept;
    from = path;
  }
}

/**
 * Where the first query or fragment of a line starts: a `?` or `#` before a
 * character other than white space, in a run that already holds a `/`; or, in
 * any run, a `?`, `#` or `&` that opens an entry `name=`. Ordinary words
 * (`why? yes`, `item #12`, `a & b`, `name=value`) open none. An `&` that opens
 * an entry shows that the entries before it in its run are a list printed
 * without its `?`, so the start is the first of them: a `name=` at the start of
 * the run or behind a quote or an opening bracket. A space inside a quoted
 * value does not end the run. One pass.
 *
 * @param {string} line
 * @returns {number} the index of its mark, or -1
 */
function queryStart(line) {
  let inAddress = false;
  // The mark that opened the name being read, or -1.
  let opened = -1;
  // Where a name of an entry without a mark would start, or -1 in a path.
  let name = 0;
  // The first such entry of the run, or -1, and the quote its value is in.
  let first = -1;
  let quote = '';
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '/') {
      inAddress = true;
      name = -1;
    } else if (c === '?' || c === '#') {
      if (inAddress && i + 1 < line.length && !SPACE.test(line[i + 1])) return i;
      // A `?` may stand inside a name, a `#` always ends one.
      if (c === '#' || opened === -1) opened = i;
    } else if (c === '&') {
      opened = i;
    } else if (c === '=') {
      if (opened !== -1 && i > opened + 1) return line[opened] === '&' && first !== -1 ? first : opened;
      opened = -1;
      if (first === -1 && name !== -1 && i > name) first = name;
    } else if (SPACE.test(c)) {
      inAddress = false;
      opened = -1;
      name = i + 1;
      if (quote === '') first = -1;
    } else if (c === '"' || c === "'" || c === '<' || c === '>') {
      opened = -1;
      name = i + 1;
      if (c === quote) quote = '';
      else if (quote === '' && first !== -1 && line[i - 1] === '=' && (c === '"' || c === "'")) quote = c;
    } else if (c === '(' || c === '{' || (c === '[' && (name === -1 || name === i))) {
      // A `[` inside a name belongs to it (`a[]=`).
      name = i + 1;
    }
  }
  return -1;
}

/**
 * The one cut of outside text: each line without the logins of its addresses
 * and without everything from the start of its first query or fragment.
 *
 * @param {string} text
 * @param {string} mark what stands where a query or a fragment was
 * @param {string[]} [removed] receives each piece that was removed
 * @returns {string}
 */
export function cutAddresses(text, mark, removed) {
  return text
    .split('\n')
    .map((line) => {
      const start = queryStart(line);
      const kept = (start === -1 ? line : line.slice(0, start)).replace(ADDRESS_RUN, (run) => withoutLogins(run, removed));
      if (start === -1) return kept;
      removed?.push(line.slice(start));
      return kept + mark;
    })
    .join('\n');
}

/**
 * Text from outside the runner as it may be printed or stored (see above).
 *
 * @param {string} text
 * @returns {string}
 */
export function withoutAddressSecrets(text) {
  return cutAddresses(text, CUT);
}

/**
 * One address the runner opens (`--url`, `--cdp-url`, a WebSocket address) as
 * it may be printed or stored: without its login, query and fragment, `[cut]`
 * standing for the last two. `new URL()` alone says what those are, the way
 * the runtime reads the address, so no look of the text decides it
 * (`http:/u:p@h/` holds a login too). To `new URL()` a `//user:password@`
 * behind the host is a path; it is cut too, by the rule a route's label goes
 * by (withoutLogins). An address with nothing to cut is shown as it was given,
 * and one that cannot be read is never shown. `new URL()` drops a segment
 * before a `..`, so the given text is asked for a login as well.
 *
 * @param {string} address
 * @returns {string}
 */
export function shownAddress(address) {
  if (!URL.canParse(address)) return 'an address that cannot be read';
  const url = new URL(address);
  const { href } = url;
  url.search = '';
  url.hash = '';
  const mark = url.href === href ? '' : CUT;
  url.username = '';
  url.password = '';
  const shown = withoutLogins(url.href) + mark;
  // Its slashes as `new URL()` reads them: a `\` is one, a tab or a line break is nothing.
  const given = address.replace(/[\t\n\r]/g, '').replaceAll('\\', '/');
  return shown === href && withoutLogins(given) === given ? address : shown;
}

/**
 * Text from outside about an address the runner opens. The text may quote that
 * address, as it was given or as `new URL()` writes it: both are known values
 * and give way to the shown form before the rest is cut as any outside text.
 *
 * @param {string} text
 * @param {string} address
 * @returns {string}
 */
export function withoutOwnAddress(text, address) {
  const shown = shownAddress(address);
  if (shown === address) return withoutAddressSecrets(text);
  // The longer first: the given form can be the start of the other.
  const forms = [address, ...(URL.canParse(address) ? [new URL(address).href] : [])].sort((a, b) => b.length - a.length);
  return withoutAddressSecrets(forms.reduce((rest, form) => rest.replaceAll(form, () => shown), text));
}

/**
 * The message of an error the runtime gave for an address the runner opens, cut.
 *
 * @param {unknown} error
 * @param {string} address
 */
export const errorText = (error, address) =>
  withoutOwnAddress(error instanceof Error ? error.message : String(error), address);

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
    /** @type {Map<number, {resolve: Function, reject: Function, timer: ReturnType<typeof setTimeout>, address: string}>} */
    this.pending = new Map();
    /**
     * Every console line seen on this session, as the page gave it: a cause is
     * found in the raw line, and what is printed or stored of one is cut there.
     * @type {string[]}
     */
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
    try {
      this.ws = new this.WebSocketImpl(this.wsUrl);
    } catch (error) {
      // An address the runtime refuses is named whole in its own error.
      throw new Error(`CDP WebSocket failed to open: ${shownAddress(this.wsUrl)} (${errorText(error, this.wsUrl)})`);
    }
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error(`CDP WebSocket failed to open: ${shownAddress(this.wsUrl)}`));
    });
    this.ws.onmessage = (event) => this.handleMessage(String(event.data));
    // A socket that dies mid-command must not leave navigate()/evaluate()/
    // screenshot() awaiting a reply that can never arrive. The reason is
    // kept on the session: a caller that catches a rejection (the screen
    // wait treats a failed page read as waiting) must be able to tell a
    // lost connection from a page that answered badly.
    this.ws.onerror = () => {
      this.markClosed(new Error(`connection to the browser was lost (CDP WebSocket error: ${shownAddress(this.wsUrl)})`));
      this.rejectPending(this.closed);
    };
    this.ws.onclose = () => {
      this.markClosed(new Error(`connection to the browser was lost (CDP WebSocket closed: ${shownAddress(this.wsUrl)})`));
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
      const { resolve, reject, timer, address } = this.pending.get(msg.id);
      clearTimeout(timer);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${withoutOwnAddress(String(msg.error.message), address)}`));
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
      this.consoleLines.push(`${msg.params.type}: ${text}`);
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
      this.consoleLines.push(`exception: ${text}`);
    } else if (msg.method === 'Log.entryAdded') {
      this.consoleLines.push(`log.${msg.params.entry.level}: ${msg.params.entry.text}`);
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
      // A refused navigation can quote the address it was given.
      this.pending.set(id, { resolve, reject, timer, address: params.url ?? 'about:blank' });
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
        `CDP navigation to ${shownAddress(url)} failed: ${withoutOwnAddress(reply.errorText, url)}`,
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
            `the browser did not open ${shownAddress(url)} within ${this.commandTimeoutMs}ms: ` +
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
  const address = `${base}/json/new?about:blank`;
  // The runtime's own error names the whole address, or quotes the answer.
  const outside = (error) => {
    throw new Error(errorText(error, address));
  };
  const response = await fetchImpl(address, { method: 'PUT' }).catch(outside);
  if (!response.ok) {
    throw new Error(`CDP endpoint refused new target: HTTP ${response.status} from ${shownAddress(base)}`);
  }
  const info = await response.json().catch(outside);
  if (!info.webSocketDebuggerUrl) {
    throw new Error(
      `CDP endpoint returned no webSocketDebuggerUrl: ${withoutAddressSecrets(JSON.stringify(info))}`,
    );
  }
  return info.webSocketDebuggerUrl;
}
