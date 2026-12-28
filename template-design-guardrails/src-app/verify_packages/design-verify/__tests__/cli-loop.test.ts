// @vitest-environment node
// The runner's state loop over the real main(): a scripted CDP page answers
// every read, and the cases say what the loop itself decides - which state is
// swept, which request a page is judged against and what a width carries as
// its evidence. No production seam: WebSocket and fetch are stubbed globals.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main } from '../runner/cli.mjs';
import { SCREEN_STATE_EXPRESSION } from '../runner/screen.mjs';

type Page = {
  mounted: string | null;
  failed?: object | null;
  container?: boolean;
  /** What the page read of the shell's boot fallback (runner/screen.mjs). */
  shell?: boolean;
  bootFallback?: string | null;
  /** The failure line the shell prints while the page is measured (a sweep or a probe). */
  sweepError?: string;
  /** What the sweep returns instead of an empty list. */
  sweepFindings?: unknown[];
  /** The text the page's sweep call rejects with. */
  sweepRejects?: string;
  /** Commands whose expression carries this are refused by the browser. */
  failExpression?: string;
  /** Commands whose expression carries this close the browser mid-call. */
  dieExpression?: string;
  /** What the page answers when the applied theme cannot be read. */
  themeReadError?: string;
  /** The path the page went on to by itself, in place of the one it was opened at. */
  pathname?: string;
  /** The applied theme the page names in place of the stored one. */
  theme?: string;
  /** The 0-based count of the data-theme-id read the page refuses like any command. */
  refuseThemeReadAt?: number;
  /** The 0-based count of the setWidth command the browser refuses. */
  failWidthAt?: number;
  /**
   * The browser refuses the navigation and quotes its address, in the reply or
   * as a command error, or it answers and never commits the page.
   */
  refuseNavigation?: 'reply' | 'error' | 'uncommitted';
  /** The console errors the page prints at its load. */
  prints?: string | string[];
};

// A DOM good enough for SCREEN_STATE_EXPRESSION on the page of a screen that
// threw on its first render: the lifecycle's style element is in the shadow
// root and nothing else is. Elements carry attributes, children and parents,
// and match the selector forms the expression uses; a querySelectorAll never
// descends into a shadow root, as in a real page.
function crashedScreenRead(): Record<string, unknown> {
  type Node = {
    tag: string;
    attributes: Record<string, string>;
    children: Node[];
    childNodes: Node[];
    parent: Node | null;
    shadowRoot: Node | null;
    nodeType: number;
    hasAttribute(name: string): boolean;
    getAttribute(name: string): string | null;
    matches(selector: string): boolean;
    closest(selector: string): Node | null;
    querySelectorAll(selector: string): Node[];
  };
  const matchesSelector = (node: Node, selector: string): boolean => {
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
  const matches = (node: Node, selector: string): boolean =>
    selector.split(',').some((part) => matchesSelector(node, part.trim()));
  const make = (tag: string, attributes: Record<string, string> = {}, children: Node[] = []): Node => {
    const node: Node = {
      tag,
      attributes,
      children,
      childNodes: children,
      parent: null,
      shadowRoot: null,
      nodeType: 1,
      hasAttribute: (name) => name in node.attributes,
      getAttribute: (name) => (name in node.attributes ? node.attributes[name] : null),
      matches: (selector) => matches(node, selector),
      closest(selector) {
        for (let at: Node | null = node; at !== null; at = at.parent) {
          if (matches(at, selector)) return at;
        }
        return null;
      },
      querySelectorAll(selector) {
        const descendants: Node[] = [];
        const walk = (at: Node) => {
          for (const child of at.children) {
            descendants.push(child);
            walk(child);
          }
        };
        walk(node);
        return selector === '*' ? descendants : descendants.filter((at) => matches(at, selector));
      },
    };
    for (const child of children) child.parent = node;
    return node;
  };
  const host = make('div', { 'data-extension-id': 'orders' });
  host.shadowRoot = make('#shadow-root', {}, [make('style')]);
  const gate = make('div', { 'data-mfe-style-gate': '', 'data-mfe-styles': 'applied' }, [host]);
  const container = make('div', { 'data-mfe-screen-container': '' }, [gate]);
  const body = make('body', {}, [container]);
  const all: Node[] = [];
  const walk = (node: Node) => {
    all.push(node);
    for (const child of node.children) walk(child);
  };
  walk(body);
  const found = (selector: string) =>
    selector === '*' ? all : all.filter((node) => matches(node, selector));
  return JSON.parse(
    JSON.stringify(
      vm.runInNewContext(SCREEN_STATE_EXPRESSION, {
        document: {
          querySelector: (selector: string) => found(selector)[0] ?? null,
          querySelectorAll: (selector: string) => found(selector),
        },
        location: { search: '?screen=orders' },
      }),
    ),
  ) as Record<string, unknown>;
}

// The page of a screen that shows nothing under the shell's open modal layer,
// the way the shell writes it (MfeScreenContainer.tsx): the layer carries
// data-modal-layer and, while it is open, role="dialog" and aria-modal="true",
// and it holds a mounted modal with healthy content of its own - a title and a
// form behind a style gate that applied. The expression reads that page, so
// the wait judges what the page really holds. Elements carry boxes and
// computed styles and a Range reads a text node's box, so the walk could read
// the layer's content too: the read leaves it out because the layer is the
// shell's dialog, not the screen's.
function modalLayerScreenRead(): Record<string, unknown> {
  type Node = {
    tag: string;
    attributes: Record<string, string>;
    children: Node[];
    childNodes: Node[];
    parent: Node | null;
    shadowRoot: Node | null;
    nodeType: number;
    rect: { width: number; height: number };
    hasAttribute(name: string): boolean;
    getAttribute(name: string): string | null;
    matches(selector: string): boolean;
    closest(selector: string): Node | null;
    querySelectorAll(selector: string): Node[];
    getBoundingClientRect(): { width: number; height: number };
    getClientRects(): Array<{ width: number; height: number }>;
  };
  type TextNode = { nodeType: 3; textContent: string; rect: { width: number; height: number } };
  const matchesSelector = (node: Node, selector: string): boolean => {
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
  const matches = (node: Node, selector: string): boolean =>
    selector.split(',').some((part) => matchesSelector(node, part.trim()));
  const rect = { width: 100, height: 24 };
  const make = (tag: string, attributes: Record<string, string> = {}, children: Node[] = []): Node => {
    const node: Node = {
      tag,
      attributes,
      children,
      childNodes: children,
      parent: null,
      shadowRoot: null,
      nodeType: 1,
      rect,
      hasAttribute: (name) => name in node.attributes,
      getAttribute: (name) => (name in node.attributes ? node.attributes[name] : null),
      matches: (selector) => matches(node, selector),
      closest(selector) {
        for (let at: Node | null = node; at !== null; at = at.parent) {
          if (matches(at, selector)) return at;
        }
        return null;
      },
      querySelectorAll(selector) {
        const descendants: Node[] = [];
        const walk = (at: Node) => {
          for (const child of at.children) {
            descendants.push(child);
            walk(child);
          }
        };
        walk(node);
        return selector === '*' ? descendants : descendants.filter((at) => matches(at, selector));
      },
      getBoundingClientRect: () => node.rect,
      getClientRects: () => [node.rect],
    };
    for (const child of children) child.parent = node;
    return node;
  };
  const text = (value: string): TextNode => ({ nodeType: 3, textContent: value, rect });
  const host = make('div', { 'data-extension-id': 'orders' });
  host.shadowRoot = make('#shadow-root', {}, [make('style')]);
  const gate = make('div', { 'data-mfe-style-gate': '', 'data-mfe-styles': 'applied' }, [host]);
  const container = make('div', { 'data-mfe-screen-container': '' }, [gate]);
  const layer = make(
    'div',
    { 'data-modal-layer': '', 'data-modal-open': 'true', role: 'dialog', 'aria-modal': 'true' },
    [
      make('div', { 'data-mfe-style-gate': '', 'data-mfe-styles': 'applied' }, [
        make('h2', {}, [text('New order') as unknown as Node]),
        make('form', {}, [make('input')]),
      ]),
    ],
  );
  const body = make('body', {}, [container, layer]);
  const all: Array<Node | TextNode> = [];
  const walk = (node: Node | TextNode) => {
    all.push(node);
    if ((node as Node).children) for (const child of (node as Node).children) walk(child);
  };
  walk(body);
  const found = (selector: string) =>
    selector === '*'
      ? all
      : all.filter((node): node is Node => (node as Node).matches?.(selector) ?? false);
  return JSON.parse(
    JSON.stringify(
      vm.runInNewContext(SCREEN_STATE_EXPRESSION, {
        document: {
          querySelector: (selector: string) => found(selector)[0] ?? null,
          querySelectorAll: (selector: string) => found(selector),
          // A Range around a text node reads the box the test gave it.
          createRange: () => {
            let node: TextNode | null = null;
            return {
              selectNodeContents: (target: TextNode | null) => {
                node = target;
              },
              getBoundingClientRect: () => node?.rect ?? { width: 0, height: 0 },
            };
          },
        },
        getComputedStyle: () => ({ visibility: 'visible', backgroundImage: 'none', content: undefined }),
        location: { search: '?screen=orders' },
      }),
    ),
  ) as Record<string, unknown>;
}

describe('cli main: the state loop over a scripted page', () => {
  const dirs: string[] = [];
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  const DESIGN_MD = [
    '---',
    'name: "Fixture"',
    'version: "0.0.0"',
    'description: "x"',
    'colors:',
    '  fg: "var(--fg)"',
    '  bg: "var(--bg)"',
    'components:',
    '  card:',
    '    textColor: "{colors.fg}"',
    '    backgroundColor: "{colors.bg}"',
    '---',
    '',
  ].join('\n');

  /** The one pair result the probe of the DESIGN_MD above must give back: white on black passes. */
  const PAIR_RESULT = {
    component: 'card',
    background: 'rgb(0, 0, 0)',
    text: 'rgb(255, 255, 255)',
    backgroundRgb: [0, 0, 0],
    textRgb: [255, 255, 255],
    fontSizePx: 16,
    fontWeight: 400,
    empty: [],
  };

  /**
   * Runs main over a fake CDP target. `read(load, width, at)` is what the
   * page shows at that page load and width, `load` counting every load of an
   * address: the loop loads each page twice (before and after the theme
   * seed), so one route+theme spans two loads. The theme takes on a page
   * only when a load happened after the seed was written. `at` counts what
   * the page has been through: `sweeps` and `probes` so far, so a page can
   * change while it is measured. `clickPage`, when given, is the page the
   * menu click expression runs over (a real DOM in a `vm` context, as
   * SCREEN_STATE_EXPRESSION is run over); without it the click sees the one
   * default menu item, or none when `testId` is null. `baseUrl` replaces
   * the `--url` the run passes (a login test needs one of its own).
   */
  async function run(
    args: string[],
    read: (load: number, width: number, at: { sweeps: number; probes: number; refused: number; reads: number; widths: number; themeReads: number; url: string }) => Page,
    testId: string | null = 'menu-item-orders',
    clickPage?: { document: { querySelectorAll: (selector: string) => unknown[] } },
    baseUrl = 'http://app/',
    sweep: Array<{ id: string; target?: string }> = [],
  ) {
    const SWEEP = sweep;
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-loop-'));
    dirs.push(out);
    const calls = {
      loads: 0,
      navigations: [] as string[],
      sweeps: [] as number[],
      shots: [] as number[],
      shotGaps: [] as number[],
      probes: [] as number[],
      refused: [] as string[],
      widths: [] as number[],
      themeReads: 0,
      reads: 0,
      firstReadAt: 0,
      sweepAt: 0,
    };
    let width = 0;
    let widthAt = 0;
    let search = '';
    let url = '';
    let seeded: string | null = null;
    let loadedAfterSeed = false;
    // What the page has been through when the page is asked what it shows.
    const at = () => ({
      sweeps: calls.sweeps.length,
      probes: calls.probes.length,
      refused: calls.refused.length,
      reads: calls.reads,
      widths: calls.widths.length,
      themeReads: calls.themeReads,
      url,
    });
    class FakePage {
      onopen?: () => void;
      onmessage?: (event: { data: string }) => void;
      onclose?: () => void;
      constructor() {
        queueMicrotask(() => this.onopen?.());
      }
      close() {}
      say(type: string, value: string) {
        this.onmessage?.({ data: JSON.stringify({ method: 'Runtime.consoleAPICalled', params: { type, args: [{ value }] } }) });
      }
      /** One line for each finding, as the real checker prints it (src/designDefects.ts runDesignDefectCheck). */
      sayFindings(findings: unknown[]) {
        for (const { id, detail, target, kind } of findings as Array<Record<string, string | undefined>>) {
          const review = kind === 'needs-review' ? 'needs review ' : '';
          this.say('warning', `[design-defects] ${review}${id}: ${detail}${target ? ` \u2014 ${target}` : ''}`);
        }
      }
      value(expression: string): unknown {
        const page = read(calls.loads, width, at());
        if (expression.includes('__frontxDesignDefects')) {
          calls.sweeps.push(width);
          calls.sweepAt = Date.now();
          // The real checker prints its [design-defects] line at every run
          // (src/designDefects.ts), so every width has lines of its own that
          // must stay its evidence and not leak into another width's.
          this.say('log', `[design-defects] sweep at ${width}`);
          // The shell prints its failure line while the page is being swept,
          // so a screen can fail after the sweep of one width and be read at
          // the next one.
          const swept = read(calls.loads, width, at());
          if (swept.sweepError) this.say('error', swept.sweepError);
          const findings = swept.sweepFindings ?? SWEEP;
          this.sayFindings(findings);
          return findings;
        }
        if (expression.includes('data-mfe-screen-container')) {
          calls.reads += 1;
          if (calls.firstReadAt === 0) calls.firstReadAt = Date.now();
          return { container: true, failed: null, search, pathname: new URL(url).pathname, anyShadowRoot: true, ...page };
        }
        if (expression.includes("'li,button,a'")) {
          if (clickPage) return vm.runInNewContext(expression, clickPage);
          const item = { textContent: 'Orders', querySelector: () => null, matches: () => false, click() {}, getAttribute: () => testId };
          return vm.runInNewContext(expression, { document: { querySelectorAll: () => (testId === null ? [] : [item]) } });
        }
        if (expression.includes('data-design-md-probe')) {
          calls.probes.push(width);
          // The shell prints its failure line while the probe paints too.
          const probed = read(calls.loads, width, at());
          if (probed.sweepError) this.say('error', probed.sweepError);
          return { results: [PAIR_RESULT] };
        }
        if (expression.includes('localStorage.setItem')) {
          const entries = JSON.parse(expression.slice(expression.indexOf('[['), expression.indexOf(') localStorage')));
          seeded = entries[0][1];
          return undefined;
        }
        if (expression.includes('data-theme-id')) {
          return { id: page.theme ?? (loadedAfterSeed ? seeded : null), attribute: null, stored: null };
        }
        return undefined;
      }
      send(data: string) {
        const { id, method, params } = JSON.parse(data);
        let result: object = {};
        let rejected: object | null = null;
        let died = false;
        if (method === 'Page.navigate') {
          calls.navigations.push(params.url);
          if (params.url !== 'about:blank') {
            calls.loads += 1;
            loadedAfterSeed = seeded !== null;
            search = new URL(params.url).search;
            url = params.url;
          }
        }
        if (method === 'Emulation.setDeviceMetricsOverride') {
          // A width command the browser refuses - the page went away while it
          // was addressed - is a rejected call like a refused evaluate.
          const page = read(calls.loads, width, at());
          calls.widths.push(params.width as number);
          if (page.failWidthAt !== undefined && calls.widths.length - 1 === page.failWidthAt) {
            rejected = { error: { code: -32000, message: 'Inspected target navigated or closed' } };
          }
          width = params.width;
          widthAt = Date.now();
        }
        if (method === 'Page.captureScreenshot') {
          calls.shots.push(width);
          calls.shotGaps.push(Date.now() - widthAt);
        }
        if (method === 'Runtime.evaluate') {
          const page = read(calls.loads, width, at());
          // A command the browser refuses - a page that navigated or closed
          // while it was addressed - is a rejected call, not a page answer.
          if (page.failExpression !== undefined && String(params.expression).includes(page.failExpression)) {
            calls.refused.push(String(params.expression).slice(0, 40));
            rejected = { error: { code: -32000, message: 'Inspected target navigated or closed' } };
          } else if (page.dieExpression !== undefined && String(params.expression).includes(page.dieExpression)) {
            // A browser that goes away mid-command drops it and closes the
            // socket; nothing is answered.
            died = true;
          } else if (page.themeReadError !== undefined && String(params.expression).includes('data-theme-id')) {
            // A theme read the page cannot answer (a SecurityError on
            // localStorage, say) makes the whole expression throw, and a
            // thrown expression comes back as an exception, not as a value.
            result = { exceptionDetails: { exception: { description: page.themeReadError } } };
          } else if (page.sweepRejects !== undefined && String(params.expression).includes('__frontxDesignDefects')) {
            // An awaited promise that rejects comes back as an exception too.
            result = { exceptionDetails: { text: 'Uncaught (in promise)', exception: { description: page.sweepRejects } } };
          } else if (String(params.expression).includes('data-theme-id')) {
            // The run's data-theme-id reads, in order: one of them can be
            // refused like any other command the page went away for.
            const index = calls.themeReads++;
            if (page.refuseThemeReadAt === index) {
              calls.refused.push(String(params.expression).slice(0, 40));
              rejected = { error: { code: -32000, message: 'Inspected target navigated or closed' } };
            } else {
              result = { result: { value: this.value(params.expression) } };
            }
          } else {
            result = { result: { value: this.value(params.expression) } };
          }
        }
        if (method === 'Page.captureScreenshot') result = { data: '' };
        queueMicrotask(() => {
          if (died) {
            this.onclose?.();
            return;
          }
          // The browser commits every navigation, the blank page's included,
          // and names the load in the event and the reply; the event is sent
          // before the reply here, as a browser that is already past the
          // commit sends it.
          const refusal = method === 'Page.navigate' && params.url !== 'about:blank' && read(calls.loads, 0, at()).refuseNavigation;
          if (method === 'Page.navigate' && refusal !== 'uncommitted') {
            this.onmessage?.({
              data: JSON.stringify({
                method: 'Page.frameNavigated',
                params: { frame: { frameId: 'F', loaderId: `L${id}` } },
              }),
            });
          }
          if (method === 'Page.navigate' && params.url !== 'about:blank') {
            this.say('error', `load ${calls.loads} broke`);
            const page = read(calls.loads, 0, at());
            for (const line of [page.prints ?? []].flat()) this.say('error', line);
            // The checker sweeps once on its own after the app settles.
            this.sayFindings(page.sweepFindings ?? SWEEP);
            this.say('log', '[design-defects] clean');
          }
          if (refusal === 'reply' || refusal === 'error') {
            const message = `cannot open ${params.url} or ${new URL(params.url).href} now`;
            const answer = refusal === 'reply' ? { result: { errorText: message } } : { error: { code: -32000, message } };
            this.onmessage?.({ data: JSON.stringify({ id, ...answer }) });
            return;
          }
          const reply =
            method === 'Page.navigate' ? { frameId: 'F', loaderId: `L${id}` } : (rejected ?? result);
          this.onmessage?.({ data: JSON.stringify(rejected ? { id, ...rejected } : { id, result: reply }) });
        });
      }
    }
    vi.stubGlobal('WebSocket', FakePage);
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ webSocketDebuggerUrl: 'ws://fake' }) }));
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // A spy set twice in one test is the same spy: each run reads its own lines.
    for (const spy of [log, warn, error]) spy.mockClear();
    const code = await main([
      '--url', baseUrl, '--cdp-url', 'http://chrome', '--out', out,
      '--themes', 'light', '--settle-ms', '1', '--sweep-timeout-ms', '1',
      ...args,
    ]);
    // A run refused before its first page writes no report.
    const file = path.join(out, 'findings.json');
    const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const report = raw === '' ? { states: [] } : JSON.parse(raw);
    // Everything the runner printed: log, warn and error, in call order.
    const printed = [log, warn, error]
      .flatMap((spy) => spy.mock.calls.flat())
      .map(String)
      .join('\n');
    return { code, calls, states: report.states, logged: printed, raw, report, file };
  }

  it('reuses one load for every width, and each state carries that load\'s console lines', async () => {
    const { code, calls, states } = await run(['--routes', '/?screen=orders', '--widths', '1440,768'], () => ({ mounted: 'orders' }));
    expect(code).toBe(0);
    expect(calls).toMatchObject({ loads: 2, sweeps: [1440, 768] });
    for (const state of states) expect(state.consoleLines).toContain('error: load 2 broke');
    // The checker prints a line at every sweep; the other width's is not
    // this state's evidence.
    expect(states[1].consoleLines).toContain('log: [design-defects] sweep at 768');
    expect(states[1].consoleLines).not.toContain('log: [design-defects] sweep at 1440');
  });

  it('does not sweep a screen that left the page at a width, and loads the page again for the next', async () => {
    const { code, calls, states, logged } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440,768,390'],
      (load, width) => ({ mounted: load <= 2 && width === 768 ? null : 'orders' }),
    );
    expect(code).toBe(2);
    expect(calls).toMatchObject({ loads: 4, sweeps: [1440, 390] });
    expect(states.map((s: { environmentError?: string }) => s.environmentError)).toEqual([
      undefined, 'no screen opened at "/?screen=orders" within 1ms', undefined,
    ]);
    expect(logged).toContain(
      '768px - ENVIRONMENT: no screen opened at "/?screen=orders" within 1ms' +
        ' - page errors: error: load 1 broke | error: load 2 broke',
    );
  });

  it('judges a second page by its own request and gives its widths only its own console lines', async () => {
    const { code, states } = await run(
      ['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440,768'],
      (load) => ({ mounted: load <= 2 ? 'orders' : 'tasks' }),
    );
    expect(code).toBe(0);
    const [, , , last] = states;
    expect(last.consoleLines).toContain('error: load 4 broke');
    expect(last.consoleLines).not.toContain('error: load 1 broke');
  });

  it('opens the requested address again for the second load, so the seeded theme takes', async () => {
    // The shell may rewrite the page's address once a screen opens; the
    // second load must be a load of the address the state asked for, or the
    // theme seeded between the loads never takes and the page is not
    // confirmed in it.
    const { code, calls, states } = await run(['--routes', '/?screen=orders', '--widths', '1440'], () => ({ mounted: 'orders' }));
    expect(code).toBe(0);
    expect(states[0].appliedTheme).toBe('light');
    expect(calls.loads).toBe(2);
    expect(calls.navigations).toEqual([
      'about:blank', 'http://app/?screen=orders', 'about:blank', 'http://app/?screen=orders',
    ]);
  });

  it('never sweeps a screen that did not open, and records the state', async () => {
    const { code, calls, states } = await run(['--routes', '/?screen=orders', '--widths', '1440'], () => ({ mounted: null }));
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    expect(states).toHaveLength(1);
  });

  // A screen that throws on its first render leaves only the lifecycle's
  // styles in its shadow root. That page is read through the real screen
  // state expression (crashedScreenRead): with styles read as content the
  // wait sees the screen open and sweeps a blank page clean.
  it('ends a page whose screen holds only styles as an environment failure naming the page exception', async () => {
    const read = crashedScreenRead();
    const { code, calls, states, logged } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440'],
      () => ({ ...read, prints: 'TypeError: screen crashed on render' }) as Page,
    );
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    // The host is there, so the deadline names the screen that shows
    // nothing, not a page that never opened one.
    expect(states[0].environmentError).toBe('screen "orders" is mounted and shows nothing after 1ms');
    expect(logged).toContain('1440px - ENVIRONMENT: screen "orders" is mounted and shows nothing after 1ms - page errors:');
    // The printed line names the page's own exception, not only the wait's
    // timeout: the cause sits in the console, the mark carries nothing.
    expect(logged).toContain('error: TypeError: screen crashed on render');
  });

  // A screen that draws nothing itself and only sits under the shell's open
  // modal extension reads as showing nothing: at the deadline the message
  // says so - the dialog open over the screen is the shell's layer, not
  // content of the screen the wait was measuring.
  it('names the shell modal layer in the deadline of a screen that shows nothing under it', async () => {
    const read = { ...crashedScreenRead(), modalLayer: true } as unknown as Page;
    const { code, states, logged } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440'],
      () => read,
    );
    expect(code).toBe(2);
    const message =
      'screen "orders" is mounted and shows nothing after 1ms; ' +
      "the shell's modal dialog is open over it and is not the screen's content";
    expect(states[0].environmentError).toBe(message);
    expect(logged).toContain(`1440px - ENVIRONMENT: ${message} - page errors:`);
  });

  // The same wait over what the page really holds when the layer is open with
  // healthy content of its own: a title and a form the shell's modal carries
  // are no content of the empty screen under it, so the deadline still fails
  // the state and names the layer.
  it('names the shell modal layer in the deadline of an empty screen under an open healthy layer', async () => {
    const read = modalLayerScreenRead() as unknown as Page;
    const { code, states, logged } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440'],
      () => read,
    );
    expect(code).toBe(2);
    const message =
      'screen "orders" is mounted and shows nothing after 1ms; ' +
      "the shell's modal dialog is open over it and is not the screen's content";
    expect(states[0].environmentError).toBe(message);
    expect(logged).toContain(`1440px - ENVIRONMENT: ${message} - page errors:`);
  });

  it('a failed screen costs its theme no contrast probe', async () => {
    // The probe is measured on the first page of a theme whose screen the
    // wait saw open: the page that never opened its screen is swept nowhere
    // and probed nowhere, and the page that opened carries the theme's one
    // probe.
    const designMd = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-loop-design-')), 'DESIGN.md');
    dirs.push(path.dirname(designMd));
    fs.writeFileSync(designMd, DESIGN_MD);
    const { code, calls, states } = await run(
      ['--routes', '/?screen=broken,/?screen=orders', '--widths', '1440', '--design-md', designMd],
      (load) => ({ mounted: load <= 2 ? null : 'orders' }),
    );
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([1440]);
    expect(calls.probes).toEqual([1440]);
    const probed = states.filter((s: { check?: string }) => s.check === 'design-md-contrast');
    expect(probed).toHaveLength(1);
    expect(probed[0]).toMatchObject({ theme: 'light', probedWidth: 1440, findings: [] });
  });

  it('sweeps an address without a screen name only once the wait is over', async () => {
    // A page without the container is a project without this shell only
    // after the wait has sat out its deadline; until then it is not swept.
    const { code, calls, states } = await run(
      ['--routes', '/', '--widths', '1440', '--sweep-timeout-ms', '1200'],
      () => ({ container: false, mounted: null }),
    );
    expect(code).toBe(0);
    expect(calls.sweeps).toEqual([1440]);
    expect(calls.firstReadAt > 0).toBe(true);
    expect(calls.sweepAt - calls.firstReadAt).toBeGreaterThanOrEqual(1000);
    expect(states[0].environmentError).toBeUndefined();
  });

  // A page without the shell says which page it is by its path alone.
  const bare = { container: false, mounted: null };
  const short = ['--widths', '1440', '--sweep-timeout-ms', '1200'];

  it('fails a page without the shell that went on to another path', async () => {
    const { code, calls, states } = await run(['--routes', '/settings', ...short], () => ({ ...bare, pathname: '/sign-in' }));
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    expect(states[0].environmentError).toBe(
      'the page opened "/sign-in", not "/settings": if that page is the one to measure, name it in --routes by its path under --url',
    );
  });

  it('fails a page without the shell that goes on to another path while it is swept', async () => {
    const { code, states } = await run(['--routes', '/settings', ...short], (_load, _width, at) => ({
      ...bare, ...(at.sweeps > 0 ? { pathname: '/sign-in' } : {}),
    }));
    expect(code).toBe(2);
    expect(states[0].environmentError).toContain('the page opened "/sign-in", not "/settings"');
  });

  it.each([
    ['a path above the base of --url', '/..', '/sign-in', 'http://app.test/app/child', '"/sign-in", not "/app/"'],
    ['an encoded percent that turns plain', '/100%25', '/100%', undefined, '"/100%", not "/100%25"'],
    ['an encoded slash that turns plain', '/a%2Fb', '/a/b', undefined, '"/a/b", not "/a%2Fb"'],
  ])('fails a page without the shell: %s', async (_what, route, pathname, base, named) => {
    const { code, calls, states } = await run(['--routes', route, ...short], () => ({ ...bare, pathname }), null, undefined, ...(base ? [base] : []));
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    expect(states[0].environmentError).toContain(named);
  });

  it('names no login a path holds in that failure', async () => {
    const { states } = await run(['--routes', '/settings', ...short], () => ({ ...bare, pathname: '/go//user:MADEUP@h/x' }));
    expect(states[0].environmentError).toContain('the page opened "/go//h/x"');
  });

  it.each([
    ['the root that goes on to a page', '/', '/home', undefined],
    ['a slash at the end that the page drops', '/settings/', '/settings', undefined],
    ['a slash at the end that the page adds', '/settings', '/settings/', undefined],
    ['the root under a base path', '/', '/app/home', 'http://app.test/app'],
    ['a route under a base path', '/settings', '/app/settings', 'http://app.test/app'],
    ['a percent-encoded path', '/caf%c3%a9 bar', '/caf%C3%A9%20bar', undefined],
    ['an encoded character the page writes plain', '/%7Eme', '/~me', undefined],
    ['a path with a broken escape', '/%7Ename%', '/~name%', undefined],
    ['the root with a query under a base path', '/?tab=1', '/app/home', 'http://app.test/app/'],
    ['a query the page drops', '/settings?tab=1#top', '/settings', undefined],
  ])('measures a page without the shell: %s', async (_what, route, pathname, base) => {
    const { code, calls, states } = await run(['--routes', route, ...short], () => ({ ...bare, pathname }), null, undefined, ...(base ? [base] : []));
    expect(states[0].environmentError).toBeUndefined();
    expect(code).toBe(0);
    expect(calls.sweeps).toEqual([1440]);
  });

  // The shell's boot fallback overlay covers the whole page: the app did not
  // start, so the state is an environment failure at once, and the printed
  // line carries the page's own error next to it (pageErrorsSuffix).
  it('fails a page still on the shell boot fallback, and names the app error in the printed line', async () => {
    const { code, calls, states, logged } = await run(
      ['--routes', '/', '--widths', '1440'],
      () => ({
        container: false,
        mounted: null,
        shell: true,
        bootFallback: 'This page could not be loaded.',
        prints: 'TypeError: boot failed',
      }),
    );
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    expect(states[0].environmentError).toBe('the app did not start: "This page could not be loaded."');
    expect(logged).toContain('1440px - ENVIRONMENT: the app did not start: "This page could not be loaded."');
    expect(logged).toContain('error: TypeError: boot failed');
  });

  // A shell that stands on its fallback markup but never drew the container
  // is a shell that drew nothing, not a project without a shell: the page is
  // never measured as it is, with or without the grace.
  it('fails an address without a screen name whose shell never drew the container', async () => {
    const { code, calls, states } = await run(
      ['--routes', '/', '--widths', '1440'],
      () => ({ container: false, mounted: null, shell: true }),
    );
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    expect(states[0].environmentError).toMatch(/belongs to this shell/);
    expect(states[0].environmentError).toMatch(/--no-shell/);
  });

  // The pre-sweep wait shares pageShell with the load's wait: once a read of
  // this page load has seen the container, a page without it is a page that
  // lost it, never a project without the shell, and must not be swept clean.
  it('does not sweep a page that lost the container the load saw', async () => {
    const { code, calls } = await run(['--routes', '/', '--widths', '1440'], (_load, width) =>
      width === 1440 ? { container: false, mounted: null } : { mounted: 'home' },
    );
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
  });

  // pageShell is per page load: what the previous page showed of the shell
  // says nothing about the next one.
  it('starts over on what it knows of the shell at every page load', async () => {
    const { code, calls } = await run(['--routes', '/,/help', '--widths', '1440'], (load) =>
      load <= 2 ? { mounted: 'home' } : { container: false, mounted: null },
    );
    expect(code).toBe(0);
    expect(calls.sweeps).toEqual([1440, 1440]);
  });

  // The failure cause of a state is read from its own page's lines only: a
  // page that failed at the last width of the previous route, or only at
  // this width, must not name what the previous page printed.
  it.each([
    ['during the load', [768, 1440]],
    ['only at the width', [1440]],
  ])('names no cause of an earlier page for a screen that fails %s', async (_when, failsAt) => {
    // The second page loads at the last width of the first, 768, and is then
    // set to 1440.
    const failed = { extensionId: '', stage: 'bootstrap', message: 'the mark' };
    const { states } = await run(
      ['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440,768'],
      (load, width) =>
        load <= 2
          ? { mounted: 'orders', prints: '[MFE Bootstrap] Failed to bootstrap MFE: another page' }
          : { mounted: 'tasks', failed: failsAt.includes(width) ? failed : null },
    );
    expect(states[2].environmentError).toBe('screen failed to load (bootstrap): the mark');
  });

  // A failed path cleared the page key: the route the matrix lists again is
  // loaded again, not skipped because a page with its key already failed.
  it('loads a route again when a failed page stood in between', async () => {
    const { calls, states } = await run(
      ['--routes', '/?screen=orders,/?screen=tasks,/?screen=orders', '--widths', '1440'],
      (load) => ({ mounted: load === 3 || load === 4 ? null : 'orders' }),
    );
    expect(calls.loads).toBe(6);
    expect(states[2].environmentError).toBeUndefined();
  });

  // The shell's own failure mark for a screen that never started wins over
  // the missing menu item: the item is gone because the shell never came up.
  it('names the shell\'s own failure when the menu item is missing because the shell never started', async () => {
    const failed = { extensionId: '', stage: 'bootstrap', message: 'the mark' };
    const { states } = await run(['--menu', 'Orders', '--widths', '1440'], () => ({ mounted: null, failed }), null);
    expect(states[0].environmentError).toBe('screen failed to load (bootstrap): the mark');
  });

  // The menu item is gone because the app never started: the boot fallback
  // the page still shows is this state's failure, not the missing item.
  it('names the boot fallback when the menu item is missing because the app never started', async () => {
    const { code, calls, states } = await run(
      ['--menu', 'Profile', '--widths', '1440'],
      () => ({ container: false, mounted: null, shell: true, bootFallback: 'This page could not be loaded.' }),
      null,
    );
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    expect(states[0].environmentError).toBe('the app did not start: "This page could not be loaded."');
  });

  // The state line is printed through printable at the print point, and a
  // failed load is shot at its own width: neither the page's escape codes
  // nor the previous state's viewport may reach what a person reads.
  it('prints no control character of the page, and shoots a failed load at its own width', async () => {
    const { calls, states, logged } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440,768', '--screenshots'],
      () => ({ mounted: null, prints: 'gone \u001b[2J' }),
    );
    expect(logged).toContain('gone \\u001b[2J');
    expect(logged).not.toContain('\u001b');
    expect(calls.shots).toEqual([1440, 768]);
    expect(states.map((s: { screenshot?: string }) => s.screenshot)).toEqual([
      'screen-orders-light-1440.png', 'screen-orders-light-768.png',
    ]);
  });

  it('judges a menu click by the clicked item\'s own screen', async () => {
    const { code, calls } = await run(['--menu', 'Orders', '--widths', '1440'], () => ({ mounted: 'home' }));
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    const opened = await run(['--menu', 'Orders', '--widths', '1440,768'], () => ({ mounted: 'orders' }));
    expect(opened.code).toBe(0);
  });

  // A page for the menu click expression, run over a real DOM: a tree of
  // elements with a tag, an optional menu-item- test id, a click and the
  // selector forms the expression uses, in a `vm` context.
  type ClickNode = {
    tag: string;
    testId: string | null;
    text: string;
    children: ClickNode[];
    parent: ClickNode | null;
    clicked: boolean;
    textContent: string;
    click(): void;
    matches(selector: string): boolean;
    getAttribute(name: string): string | null;
    querySelector(selector: string): ClickNode | null;
    closest(selector: string): ClickNode | null;
  };

  function clickEl(
    tag: string,
    opts: { testId?: string; text?: string; disabled?: boolean } = {},
    children: ClickNode[] = [],
  ): ClickNode {
    const node: ClickNode = {
      tag,
      testId: opts.testId ?? null,
      text: opts.text ?? '',
      children,
      parent: null,
      clicked: false,
      textContent: '',
      click() {
        node.clicked = true;
      },
      matches: (selector: string) => selector === ':disabled' && opts.disabled === true,
      getAttribute: (name: string) => (name === 'data-testid' ? node.testId : null),
      querySelector: (selector: string) => {
        const tags = selector.split(',').map((part) => part.trim());
        const walk = (at: ClickNode): ClickNode | null => {
          for (const child of at.children) {
            if (tags.includes(child.tag)) return child;
            const found = walk(child);
            if (found) return found;
          }
          return null;
        };
        return walk(node);
      },
      closest(selector: string) {
        const tags = selector.split(',').map((part) => part.trim());
        for (let at: ClickNode | null = node; at !== null; at = at.parent) {
          if (tags.includes(`[data-testid^="menu-item-"]`) && typeof at.testId === 'string' && at.testId.startsWith('menu-item-')) {
            return at;
          }
        }
        return null;
      },
    };
    for (const child of children) child.parent = node;
    return node;
  }

  function clickPageOf(...roots: ClickNode[]) {
    const all: ClickNode[] = [];
    const walk = (node: ClickNode) => {
      all.push(node);
      for (const child of node.children) walk(child);
    };
    for (const root of roots) walk(root);
    for (const node of all) node.textContent = node.text + node.children.map((child) => child.textContent).join('');
    const matches = (node: ClickNode, selector: string): boolean =>
      selector.split(',').some((part) => {
        const wanted = part.trim();
        if (wanted === 'li' || wanted === 'button' || wanted === 'a') return node.tag === wanted;
        if (wanted === '[data-testid^="menu-item-"]') {
          return typeof node.testId === 'string' && node.testId.startsWith('menu-item-');
        }
        throw new Error(`the test DOM cannot match the selector ${wanted}`);
      });
    return {
      document: {
        querySelectorAll: (selector: string) => all.filter((node) => matches(node, selector)),
      },
    };
  }

  // The shell names its menu items with a menu-item- test id; a label is
  // looked for there first, so a button the page carries before the menu
  // with the same text never takes the click.
  it('clicks the shell menu item although an earlier element carries the same label', async () => {
    const extra = clickEl('button', { text: 'Profile' });
    const item = clickEl('button', { testId: 'menu-item-profile', text: 'Profile' });
    const { code, calls } = await run(
      ['--menu', 'Profile', '--widths', '1440'],
      () => ({ mounted: 'profile' }),
      'menu-item-profile',
      clickPageOf(extra, item),
    );
    expect(code).toBe(0);
    expect(calls.sweeps).toEqual([1440]);
    expect(item.clicked).toBe(true);
    expect(extra.clicked).toBe(false);
  });

  // The browser fires no click on it, so the page that stays would be
  // measured under the item's name.
  it('fails a menu item that is disabled', async () => {
    const item = clickEl('button', { text: 'Orders', disabled: true });
    const { code, calls, states } = await run(
      ['--menu', 'Orders', '--widths', '1440'],
      () => ({ container: false, mounted: null }),
      null,
      clickPageOf(item),
    );
    expect(code).toBe(2);
    expect(states[0].environmentError).toBe('menu item "Orders" could not be clicked: disabled');
    expect(calls.sweeps).toEqual([]);
  });

  it('reads a menu item whose test id names no screen as one without an id', async () => {
    const item = clickEl('button', { text: 'Orders', testId: 'menu-item-' });
    const { code, calls } = await run(
      ['--menu', 'Orders', '--widths', '1440', '--sweep-timeout-ms', '1200'],
      () => ({ container: false, mounted: null }),
      null,
      clickPageOf(item),
    );
    expect(code).toBe(0);
    expect(calls.sweeps).toEqual([1440]);
  });

  // The id is the item's own, whatever it says.
  it.each(['disabled', 'not-found'])('clicks a menu item whose id is %s', async (id) => {
    const item = clickEl('button', { text: 'Orders', testId: `menu-item-${id}` });
    const { code, calls } = await run(
      ['--menu', 'Orders', '--widths', '1440'],
      () => ({ mounted: id }),
      null,
      clickPageOf(item),
    );
    expect(item.clicked).toBe(true);
    expect(code).toBe(0);
    expect(calls.sweeps).toEqual([1440]);
  });

  // A label that only an element outside the shell's menu carries clicked
  // that element, and whatever the page already shows is not the screen the
  // label stands for: a failure, not a measurement of the open screen.
  it('fails a label that only an element outside the shell menu carries', async () => {
    const extra = clickEl('button', { text: 'Profile' });
    const { code, calls, states } = await run(
      ['--menu', 'Profile', '--widths', '1440'],
      () => ({ mounted: 'home' }),
      null,
      clickPageOf(extra),
    );
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    expect(extra.clicked).toBe(true);
    expect(states[0].environmentError).toBe('"Profile" is not a menu item of the shell: no menu-item- element has this label');
  });

  // A project without this shell has no menu-item- elements and no container:
  // the click falls back to the element the page carries, as before.
  it('clicks a plain element with the label on a page without the shell', async () => {
    const plain = clickEl('button', { text: 'Profile' });
    const { code, calls } = await run(
      ['--menu', 'Profile', '--widths', '1440'],
      () => ({ container: false, mounted: null }),
      null,
      clickPageOf(plain),
    );
    expect(code).toBe(0);
    expect(calls.sweeps).toEqual([1440]);
    expect(plain.clicked).toBe(true);
  });

  // The shell marks the menu item on the element that holds the button
  // (`<li data-testid="menu-item-x"><button>`): the click goes to the button
  // inside it, and the id is read from the element the test id names, or the
  // state would fail as not a menu item of the shell.
  it('clicks the button inside a shell menu item and keeps the item id', async () => {
    const button = clickEl('button', { text: 'Profile' });
    const item = clickEl('li', { testId: 'menu-item-profile' }, [button]);
    const { code, calls } = await run(
      ['--menu', 'Profile', '--widths', '1440'],
      () => ({ mounted: 'profile' }),
      'menu-item-profile',
      clickPageOf(item),
    );
    expect(code).toBe(0);
    expect(calls.sweeps).toEqual([1440]);
    expect(button.clicked).toBe(true);
    expect(item.clicked).toBe(false);
  });

  // A label the plain search found still counts as the shell's menu item when
  // an ancestor of the label carries a menu-item- test id: the element with
  // the test id holds more text than the label, so only the label inside it
  // matches the plain search.
  it('takes the id from an ancestor of a label the plain search found', async () => {
    const button = clickEl('button', { text: 'Profile' });
    const item = clickEl('li', { testId: 'menu-item-profile' }, [
      clickEl('span', { text: 'Settings and ' }),
      button,
    ]);
    const { code, calls } = await run(
      ['--menu', 'Profile', '--widths', '1440'],
      () => ({ mounted: 'profile' }),
      'menu-item-profile',
      clickPageOf(item),
    );
    expect(code).toBe(0);
    expect(calls.sweeps).toEqual([1440]);
    expect(button.clicked).toBe(true);
  });

  // The menu screen opened at the first width, so the page is one of this
  // shell's; at the second width the container is gone and a shadow root of
  // something else stands (the harness keeps `anyShadowRoot` true). A request
  // with the clicked item's extension id waits for the container, so this
  // width is an environment failure - the foreign shadow root must not give
  // the missing screen a clean sweep.
  it('fails a width whose page lost the container the menu screen opened in', async () => {
    const { code, calls, states } = await run(
      ['--menu', 'Orders', '--widths', '1440,768'],
      (_load, width) => (width === 768 ? { container: false, mounted: 'other' } : { mounted: 'orders' }),
    );
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([1440]);
    expect(states[1].environmentError).toBe('menu item "Orders" was clicked but no screen mounted within 1ms');
  });

  // A sweep the browser refused on a width that reuses the menu page is the
  // error of that command: the page's request is the clicked item's, so the
  // cause read cannot answer that the label is no menu item of the shell -
  // the item was clicked and measured one width before.
  it('names the refused sweep of a width that reuses the menu page', async () => {
    const { code, calls, states } = await run(
      ['--menu', 'Orders', '--widths', '1440,768'],
      (_load, width, at) => ({
        mounted: 'orders',
        failExpression: width === 768 && at.refused === 0 ? '__frontxDesignDefects' : undefined,
      }),
    );
    expect(code).toBe(2);
    expect(calls.refused).toHaveLength(1);
    expect(states[0].environmentError).toBeUndefined();
    expect(states[1].environmentError).toBe('CDP -32000: Inspected target navigated or closed');
  });

  // A command refused before the click answered (the theme seed here) is its
  // own error too: the label was not looked up yet, so the page names no
  // request the cause could be read against, and nothing on it is a failure
  // of the state.
  it('names the refused command of the state that loads the menu page, before the click', async () => {
    const { code, calls, states } = await run(
      ['--menu', 'Orders', '--widths', '1440'],
      (_load, _width, at) => ({
        mounted: 'orders',
        failExpression: at.refused === 0 ? 'localStorage.setItem' : undefined,
      }),
    );
    expect(code).toBe(2);
    expect(calls.refused).toHaveLength(1);
    expect(states[0].environmentError).toBe('CDP -32000: Inspected target navigated or closed');
  });

  // A failure mark the reused page carries from the refused command on is the
  // cause: the mark names the clicked item, so it counts only when the cause
  // is read against the request the click answered, and it wins over the
  // command's error.
  it('names the mark a reused menu page carries over the refused command', async () => {
    const { code, calls, states } = await run(
      ['--menu', 'Orders', '--widths', '1440,768'],
      (_load, width, at) => ({
        mounted: 'orders',
        refuseThemeReadAt: at.themeReads === 2 ? 2 : undefined,
        failed: width === 768 && at.refused > 0 ? { extensionId: 'orders', stage: 'bootstrap', message: 'the mark' } : null,
      }),
    );
    expect(code).toBe(2);
    expect(calls.refused).toHaveLength(1);
    // The theme read is refused right before the sweep, so only the first
    // width is measured.
    expect(calls.sweeps).toEqual([1440]);
    expect(states[0].environmentError).toBeUndefined();
    expect(states[1].environmentError).toBe('screen failed to load (bootstrap, orders): the mark');
  });

  // A command refused on the width that loads the menu page: before the click
  // only the page's own failure is the cause, after it the clicked item's mark.
  it.each<[string, Partial<Page>, Page, string]>([
    ['before the click on a page with its own mark', { failExpression: 'localStorage.setItem' },
      { mounted: null, failed: { extensionId: '', stage: 'bootstrap', message: 'the mark' } },
      'screen failed to load (bootstrap): the mark'],
    ['before the click on a page with the boot fallback', { failExpression: 'localStorage.setItem' },
      { container: false, mounted: null, shell: true, bootFallback: 'This page could not be loaded.' },
      'the app did not start: "This page could not be loaded."'],
    ['before the click on a page with the mark of another screen', { failExpression: 'localStorage.setItem' },
      { mounted: null, failed: { extensionId: 'tasks', stage: 'bootstrap', message: 'the mark' } },
      'CDP -32000: Inspected target navigated or closed'],
    ['after the click on a page with the mark of the item', { refuseThemeReadAt: 0 },
      { mounted: 'orders', failed: { extensionId: 'orders', stage: 'bootstrap', message: 'the mark' } },
      'screen failed to load (bootstrap, orders): the mark'],
  ])('names the cause of a command refused %s', async (_when, refusing, broken, message) => {
    const { code, calls, states } = await run(['--menu', 'Orders', '--widths', '1440'], (_load, _width, at) =>
      at.refused === 0 ? { mounted: 'orders', ...refusing } : broken,
    );
    expect(code).toBe(2);
    expect(calls.refused).toHaveLength(1);
    expect(states[0].environmentError).toBe(message);
  });

  // A width whose load failed never reaches the loop's own setWidth, so the
  // shot's own width call is the one that changes the width: it gives the
  // layout the settle the run was given, or the picture lands on a layout
  // still moving.
  it('gives the shot of a failed load the settle time the run was given', async () => {
    const { calls } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440', '--screenshots', '--settle-ms', '80'],
      () => ({ mounted: null }),
    );
    expect(calls.shots).toEqual([1440]);
    expect(calls.shotGaps[0]).toBeGreaterThanOrEqual(70);
  });

  // A clicked element whose test id carries no extension id is not one of the
  // shell's menu items: where the container is, the label was looked for
  // among them first, so the state fails at once instead of measuring the
  // screen the page already shows, at every width of the run.
  it('fails a menu item without an extension id once the container is there', async () => {
    const { code, calls, states } = await run(
      ['--menu', 'Orders', '--widths', '1440,768'],
      (_load, width) => (width === 768 ? { container: false, mounted: null } : { mounted: 'orders' }),
      'orders',
    );
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    expect(states[0].environmentError).toBe('"Orders" is not a menu item of the shell: no menu-item- element has this label');
    expect(states[1].environmentError).toBe('"Orders" is not a menu item of the shell: no menu-item- element has this label');
  });

  // A page reused by the next width keeps the failure mark an earlier width
  // left in it, so a cause read from before this page's first read names an
  // earlier page's error as this width's own.
  it('names no cause of an earlier page for a later width of a reused page', async () => {
    const failed = { extensionId: '', stage: 'bootstrap', message: 'the mark' };
    let firstWidthRead = false;
    const { calls, states } = await run(
      ['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440,768'],
      (load, width) => {
        if (load <= 2) return { mounted: 'orders', prints: '[MFE Bootstrap] Failed to bootstrap MFE: another page' };
        if (width === 1440) firstWidthRead = true;
        return { mounted: 'tasks', failed: firstWidthRead && width === 768 ? failed : null };
      },
    );
    expect(calls.sweeps).toEqual([1440, 768, 1440]);
    expect(states[3].environmentError).toBe('screen failed to load (bootstrap): the mark');
  });

  it('reports a menu item that is not on the page', async () => {
    const { code, states } = await run(['--menu', 'Orders', '--widths', '1440'], () => ({ mounted: 'home' }), null);
    expect(code).toBe(2);
    expect(states[0].environmentError).toContain('menu item "Orders" could not be clicked: not-found');
  });

  // The shell printed its failure line while the first width was being
  // swept, so the line sits after the load's evidence window and before the
  // second width's own lines. The second width read the failure mark, and
  // its cause is that line: a cause read only from the state's own window
  // falls back to the mark's fixed text and loses what the page said.
  it('names the failure a width inherits from the sweep before it', async () => {
    const { states, logged } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440,768'],
      (_load, width) =>
        width === 768
          ? { mounted: null, failed: { extensionId: '', stage: 'bootstrap', message: 'the mark' } }
          : { mounted: 'orders', sweepError: '[MFE Bootstrap] Failed to bootstrap MFE: the sweep broke it' },
    );
    expect(states[1].environmentError).toBe('screen failed to load (bootstrap): the sweep broke it');
    expect(logged).toContain(
      '768px - ENVIRONMENT: screen failed to load (bootstrap): the sweep broke it' +
        ' - page errors: error: load 1 broke | error: load 2 broke' +
        ' | error: [MFE Bootstrap] Failed to bootstrap MFE: the sweep broke it',
    );
  });

  // The sweep runs for seconds over a page that can go bad while it runs,
  // and the loop read the page only before it: a screen that failed or left
  // during the sweep was reported clean, and with one width the failure was
  // lost for good. After the sweep the page is read once more by the same
  // rule the pre-sweep wait used, and only an open verdict lets the sweep's
  // result stand.
  it('does not store the sweep of a screen that broke while it was measured', async () => {
    const mark = { extensionId: '', stage: 'bootstrap', message: 'the mark' };
    const { code, calls, states, logged } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440'],
      (_load, _width, at) =>
        at.sweeps > 0
          ? {
              mounted: null,
              failed: mark,
              sweepError: '[MFE Bootstrap] Failed to bootstrap MFE: the sweep broke it',
              sweepFindings: [{ id: 'overlay-overlap', detail: 'x', target: 'button' }],
            }
          : { mounted: 'orders' },
    );
    expect(code).toBe(2);
    expect(states[0].environmentError).toBe('screen failed to load (bootstrap): the sweep broke it');
    // The findings the sweep answered are not stored, and the report counts
    // none.
    expect(states[0].findings).toBeUndefined();
    // The line the page printed about them is its console's, and stays there.
    expect(JSON.stringify(states.map((s: object) => ({ ...s, consoleLines: [] })))).not.toContain('overlay-overlap');
    expect(logged).toContain('1440px - ENVIRONMENT: screen failed to load (bootstrap): the sweep broke it');
    expect(calls.sweeps).toEqual([1440]);
    // The page failed, so the next width loads it again.
    expect(calls.loads).toBe(2);
  });

  it('loads the page again for the next width when the screen broke during the sweep', async () => {
    const mark = { extensionId: '', stage: 'bootstrap', message: 'the mark' };
    const { code, calls, states } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440,768'],
      (load, _width, at) =>
        load <= 2 && at.sweeps > 0
          ? { mounted: null, failed: mark, sweepError: '[MFE Bootstrap] Failed to bootstrap MFE: the sweep broke it' }
          : { mounted: 'orders' },
    );
    // The first width is an environment failure, so the run exits 2 even
    // though the second width measured the page it loaded again.
    expect(code).toBe(2);
    // The first width failed, so the second loaded the page again and
    // measured it there.
    expect(calls.loads).toBe(4);
    expect(calls.sweeps).toEqual([1440, 768]);
    expect(states.map((s: { environmentError?: string }) => s.environmentError)).toEqual([expect.any(String), undefined]);
    expect(states[0].environmentError).toContain('the sweep broke it');
    expect(states[1].findings).toEqual([]);
  });

  // A sweep whose command the browser refused - the page navigated away
  // while it was addressed - is judged by the screen that comes after it:
  // the page's own cause, not the general CDP error.
  it('names the screen when the page went away during the sweep', async () => {
    const mark = { extensionId: '', stage: 'bootstrap', message: 'the mark' };
    const { code, calls, states } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440'],
      (load, _width, at) =>
        load <= 2 && (at.sweeps > 0 || at.refused > 0)
          ? { mounted: null, failed: mark }
          : {
              mounted: 'orders',
              prints: '[MFE Bootstrap] Failed to bootstrap MFE: the page went away',
              failExpression: '__frontxDesignDefects',
            },
    );
    expect(code).toBe(2);
    expect(calls.refused).toHaveLength(1);
    expect(states[0].environmentError).toBe('screen failed to load (bootstrap): the page went away');
    expect(states[0].environmentError).not.toContain('CDP -32000');
  });

  // The screen can come back on its own: what the sweep read is then not
  // trusted, so the page is swept once more and read once more, and the
  // second result is the width's - swept twice, stored once. The busy read is
  // the post-sweep one: the third screen read of the run, after the first
  // sweep.
  it('sweeps again when the screen showed its placeholder again and stores the second sweep once', async () => {
    const { code, calls, states } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440'],
      (_load, _width, at) =>
        at.sweeps === 1 && at.reads === 2 ? { mounted: 'orders', busy: 'orders' } : { mounted: 'orders' },
    );
    expect(code).toBe(0);
    expect(calls.sweeps).toEqual([1440, 1440]);
    expect(states).toHaveLength(1);
    expect(states[0].environmentError).toBeUndefined();
    expect(states[0].findings).toEqual([]);
  });

  it('gives a healthy screen one read after the sweep and no extra wait', async () => {
    const timerSpy = vi.spyOn(globalThis, 'setTimeout');
    try {
      const { code, calls, states } = await run(
        ['--routes', '/?screen=orders', '--widths', '1440,768'],
        () => ({ mounted: 'orders' }),
      );
      expect(code).toBe(0);
      // One load wait, one pre-sweep check and one post-sweep read per
      // width: nothing more, and no polling pause anywhere in the run.
      expect(calls.reads).toBe(5);
      expect(calls.sweeps).toEqual([1440, 768]);
      expect(states).toHaveLength(2);
      expect(timerSpy.mock.calls.filter((timer) => timer[1] === 250)).toHaveLength(0);
    } finally {
      timerSpy.mockRestore();
    }
  });

  it('sweeps a page accepted without the shell once, without waiting for a container again', async () => {
    const { code, calls, states } = await run(['--routes', '/', '--widths', '1440', '--sweep-timeout-ms', '1200'], () => ({
      container: false,
      mounted: null,
    }));
    expect(code).toBe(0);
    // Accepted at the grace and swept once: the post-sweep read opens the
    // page the same way and no second sweep happens.
    expect(calls.sweeps).toEqual([1440]);
    expect(states[0].environmentError).toBeUndefined();
  });

  // The probe paints and reads the page like the sweep does, so the same
  // rule applies: when the screen no longer shows, the probe is neither
  // stored nor printed, the theme stays for the next page of this theme to
  // probe, and the width fails in its own wait.
  it('stores no contrast probe taken from a screen that broke while it was probed', async () => {
    const designMd = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-loop-design-')), 'DESIGN.md');
    dirs.push(path.dirname(designMd));
    fs.writeFileSync(designMd, DESIGN_MD);
    const mark = { extensionId: '', stage: 'bootstrap', message: 'the mark' };
    const { code, calls, states } = await run(
      ['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440', '--design-md', designMd],
      (load, _width, at) =>
        load <= 2 && at.probes > 0 && at.sweeps === 0
          ? { mounted: null, failed: mark, sweepError: '[MFE Bootstrap] Failed to bootstrap MFE: the probe broke it' }
          : { mounted: load <= 2 ? 'orders' : 'tasks' },
    );
    expect(code).toBe(2);
    // The first page's probe was thrown away and the theme was measured on
    // the second page instead; the broken width failed in its own wait.
    expect(calls.probes).toEqual([1440, 1440]);
    const probed = states.filter((s: { check?: string }) => s.check === 'design-md-contrast');
    expect(probed).toHaveLength(1);
    expect(probed[0]).toMatchObject({ theme: 'light', probedWidth: 1440, findings: [] });
    expect(states[0].environmentError).toContain('the probe broke it');
    expect(states[0].check).toBeUndefined();
  });

  it('says so when no page is left to probe a theme whose probe broke', async () => {
    const designMd = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-loop-design-')), 'DESIGN.md');
    dirs.push(path.dirname(designMd));
    fs.writeFileSync(designMd, DESIGN_MD);
    const mark = { extensionId: '', stage: 'bootstrap', message: 'the mark' };
    const { code, calls, states, logged } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440', '--design-md', designMd],
      (_load, _width, at) =>
        at.probes > 0 && at.sweeps === 0
          ? { mounted: null, failed: mark, sweepError: '[MFE Bootstrap] Failed to bootstrap MFE: the probe broke it' }
          : { mounted: 'orders' },
    );
    expect(code).toBe(2);
    expect(calls.probes).toEqual([1440]);
    // No silent pass: the theme's pairs are named as never measured.
    const probed = states.filter((s: { check?: string }) => s.check === 'design-md-contrast');
    expect(probed).toHaveLength(1);
    expect(probed[0].environmentError).toBe(
      'contrast not measured: the page probed for this theme did not stay open while it was probed',
    );
    expect(logged).toContain('contrast not measured');
  });

  // One refused browser command must not cost the run its report and every
  // state measured before it: the command is an environment failure of the
  // one state it hit, the next state loads its page again and is measured,
  // and the run goes on. The seed, the theme read, the sweep and the contrast
  // probe are the commands of one state, and each is refused here.
  it.each([
    ['the theme seed', 'localStorage.setItem', 3],
    ['the theme read', 'data-theme-id', 4],
    ['the sweep', '__frontxDesignDefects', 4],
  ])('costs one state when %s is refused, and measures the next state', async (_what, expression, loads) => {
    const { code, calls, states } = await run(
      ['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440'],
      // One refused command, the first that matches: the page of the second
      // route loads after it and is measured whole.
      (_load, _width, at) => ({
        mounted: _load <= 1 ? 'orders' : 'tasks',
        failExpression: at.refused === 0 ? expression : undefined,
      }),
    );
    expect(code).toBe(2);
    expect(calls.refused).toHaveLength(1);
    expect(states[0].environmentError).toBe('CDP -32000: Inspected target navigated or closed');
    expect(states[0].findings).toBeUndefined();
    // The second state loaded its own page and was measured; a page spans
    // two loads (before and after the theme seed), and the refused command
    // decides how many loads the broken state got through first.
    expect(calls.loads).toBe(loads);
    expect(calls.sweeps).toEqual([1440]);
    expect(states[1].environmentError).toBeUndefined();
    expect(states[1].findings).toEqual([]);
  });

  it('costs one state when the contrast probe is refused, and probes the next page', async () => {
    const designMd = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-loop-design-')), 'DESIGN.md');
    dirs.push(path.dirname(designMd));
    fs.writeFileSync(designMd, DESIGN_MD);
    const { code, calls, states } = await run(
      ['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440', '--design-md', designMd],
      (_load, _width, at) => ({
        mounted: _load <= 1 ? 'orders' : 'tasks',
        failExpression: at.refused === 0 ? 'data-design-md-probe' : undefined,
      }),
    );
    expect(code).toBe(2);
    expect(calls.refused).toHaveLength(1);
    expect(states[0].environmentError).toBe('CDP -32000: Inspected target navigated or closed');
    // The probe command was refused before it ran, so only the next page of
    // the theme probes it, and measures it.
    expect(calls.probes).toEqual([1440]);
    const probed = states.filter((s: { check?: string }) => s.check === 'design-md-contrast');
    expect(probed).toHaveLength(1);
    expect(probed[0]).toMatchObject({ theme: 'light', probedWidth: 1440 });
  });

  // Whatever stops the probe in between - the width command, the read of the
  // applied theme, the screen read after the probe - costs its state and
  // gives the theme back: the next page of the theme probes it, and with no
  // next page the report says the contrast was not measured.
  it.each([
    ['the width command', (_load: number, _width: number, at: { widths: number }) => ({
      mounted: 'orders',
      failWidthAt: at.widths === 0 ? 0 : undefined,
    })],
    ['the read of the applied theme', (_load: number, _width: number, at: { themeReads: number }) => ({
      mounted: 'orders',
      refuseThemeReadAt: at.themeReads === 0 ? 0 : undefined,
    })],
    // The screen read the probe block makes after the probe: the only screen
    // reads of the first page load that come after its probe are this one
    // and the state's own failure cause, so the count of refused reads
    // decides. One refused read per page, so the next page is judged whole.
    ['the screen read after the probe', (load: number, _width: number, at: { probes: number; reads: number; refused: number }) => ({
      mounted: 'orders',
      // The probe block reads the screen once right after its probe, before
      // any wait of the page runs again: on the first page that is the
      // second screen read of the run, and the state's own failure cause
      // makes the third. Only the first page's read is refused, so the next
      // page of the theme is judged whole.
      failExpression: load <= 2 && at.probes === 1 && at.refused === 0 ? 'data-mfe-screen-container' : undefined,
    })],
  ])('gives the theme back when %s is refused', async (_what, page) => {
    const designMd = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-loop-design-')), 'DESIGN.md');
    dirs.push(path.dirname(designMd));
    fs.writeFileSync(designMd, DESIGN_MD);

    // A next page of the theme probes it and measures it.
    const withNext = await run(
      ['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440', '--design-md', designMd],
      page as never,
    );
    expect(withNext.code).toBe(2);
    expect(withNext.states[0].environmentError).toBe('CDP -32000: Inspected target navigated or closed');
    const probed = withNext.states.filter((s: { check?: string }) => s.check === 'design-md-contrast');
    expect(probed).toHaveLength(1);
    expect(probed[0]).toMatchObject({ theme: 'light', probedWidth: 1440 });

    // No next page: the report says the contrast was not measured.
    const alone = await run(
      ['--routes', '/?screen=orders', '--widths', '1440', '--design-md', designMd],
      page as never,
    );
    expect(alone.code).toBe(2);
    const unprobed = alone.states.filter((s: { check?: string }) => s.check === 'design-md-contrast');
    expect(unprobed).toHaveLength(1);
    expect(unprobed[0].environmentError).toContain('contrast not measured');
  });

  // A lost connection cannot be measured around: the state it hit is stored
  // as an environment failure, the states not reached are not made up, the
  // states measured before are kept, and findings.json and the summary are
  // still written with exit 2.
  it('stores the state the connection was lost in, and keeps the states measured before', async () => {
    const { code, calls, states } = await run(
      ['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440'],
      // The second state's page is the one the browser goes away with, on
      // the load that takes the theme (a page spans two loads).
      (load) => ({ mounted: 'orders', dieExpression: load === 4 ? 'data-mfe-screen-container' : undefined }),
    );
    expect(code).toBe(2);
    expect(states).toHaveLength(2);
    expect(states[0].environmentError).toBeUndefined();
    expect(states[0].findings).toEqual([]);
    expect(states[1].environmentError).toContain('connection to the browser was lost');
    expect(calls.loads).toBe(4);
  });

  // A state that failed still says what theme the page was in, when the
  // page can say it: the applied theme is read the way the sweep reads it,
  // so a person can tell a page in another theme from one whose theme never
  // took. A page that cannot be read for it leaves the field out and keeps
  // its own error.
  it('names the applied theme of a state that failed while its page can still say it', async () => {
    const { code, states } = await run(
      ['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440'],
      (_load, _width, at) => ({
        mounted: _load <= 1 ? 'orders' : 'tasks',
        failExpression: at.refused === 0 ? '__frontxDesignDefects' : undefined,
      }),
    );
    expect(code).toBe(2);
    expect(states[0].environmentError).toBe('CDP -32000: Inspected target navigated or closed');
    expect(states[0].appliedTheme).toBe('light');
  });

  it('fails a state whose theme changes while it is swept', async () => {
    const { code, states } = await run(['--routes', '/?screen=orders', '--widths', '1440'], (_load, _width, at) => ({
      mounted: 'orders', ...(at.sweeps > 0 ? { theme: 'dark' } : {}),
    }));
    expect(code).toBe(2);
    expect(states[0].environmentError).toContain('theme not applied: requested "light", the page shows data-theme-id="dark"');
    expect(states[0].appliedTheme).toBe('dark');
  });

  it('leaves the applied theme out of a state that failed while its page cannot say it', async () => {
    const { code, states } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440'],
      () => ({ mounted: null, themeReadError: 'the page is gone' }),
    );
    expect(code).toBe(2);
    expect(states[0].environmentError).toBe('no screen opened at "/?screen=orders" within 1ms');
    expect(states[0].appliedTheme).toBeUndefined();
  });

  // --no-shell is the person's word that this project's pages have no screen
  // container on purpose. The fake page has one (every read answers
  // container: true), so the flag does not apply to it: the state is an
  // environment failure at once, for a menu click the same as for an
  // address, and the message says to drop the flag.
  it('fails a --no-shell run whose page has the shell container', async () => {
    const message =
      'this page has the shell\'s screen container, so --no-shell does not apply to it: drop the flag';
    const routed = await run(
      ['--routes', '/?screen=orders', '--widths', '1440', '--no-shell'],
      () => ({ mounted: 'orders' }),
    );
    expect(routed.code).toBe(2);
    expect(routed.calls.sweeps).toEqual([]);
    expect(routed.states[0].environmentError).toBe(message);
    const menu = await run(['--menu', 'Orders', '--widths', '1440', '--no-shell'], () => ({ mounted: 'orders' }));
    expect(menu.code).toBe(2);
    expect(menu.states[0].environmentError).toBe(message);
  });

  // The record is stored as the page gave it, and JSON.stringify escapes
  // only U+0000 to U+001F: a C1 character (U+007F to U+009F) in a page error
  // would reach findings.json raw, and a terminal that accepts 8-bit
  // controls obeys U+009B as an escape.
  it('writes findings.json with no raw C1 control character in it', async () => {
    const { code, raw } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440'],
      () => ({ mounted: 'orders', prints: 'boot \u009b[2J' }),
    );
    expect(code).toBe(0);
    expect(raw).not.toContain('\u009b');
    expect(raw).toContain('\\u009b');
  });

  // A socket that dies while the loop reads the page must not read as a page
  // that keeps waiting: the reply can never come, so the run would stall on
  // the command timer or end without a report, and a crashed browser would
  // look like a measured run. The read the connection dies in is the screen
  // read of the load's wait - the one place a rejection says nothing about
  // the page - and it is never answered. The run still ends with a report:
  // the state it died in is its environment failure.
  it('ends the run with a report when the connection to the browser is lost mid-read', async () => {
    const { code, calls, states } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440'],
      () => ({ mounted: 'orders', dieExpression: 'data-mfe-screen-container' }),
    );
    expect(code).toBe(2);
    expect(calls.sweeps).toEqual([]);
    expect(states).toHaveLength(1);
    expect(states[0].environmentError).toContain('connection to the browser was lost');
    expect(fs.existsSync(path.join(dirs.at(-1) as string, 'findings.json'))).toBe(true);
  });

  // One wait is enough for a page whose screen never opens: the other widths
  // of its route and theme are recorded without a load of their own.
  describe('a page load whose screen never opens', () => {
    type State = { route: string; theme: string; width: number; environmentError?: string; appliedTheme?: string; consoleLines: string[] };
    const NOT_MEASURED = 'not measured: the page load for this route and theme failed: ';
    const MODES: Array<[string, string[], string]> = [
      ['a route', ['--routes', '/?screen=orders'], 'no screen opened at "/?screen=orders" within 1ms'],
      ['a menu item', ['--menu', 'Orders'], 'menu item "Orders" was clicked but no screen mounted within 1ms'],
    ];

    it.each(MODES)('is waited for once per theme (%s)', async (_mode, screen, message) => {
      const { code, calls, states, logged } = await run(
        [...screen, '--themes', 'light,dark', '--widths', '1440,768,390'],
        (load) => ({ mounted: null, prints: `TypeError: page ${load}` }),
      );
      expect(code).toBe(2);
      // One load navigates to the address twice.
      expect(calls.loads).toBe(4);
      expect(states.map((s: State) => [s.theme, s.width, s.environmentError])).toEqual([
        ['light', 1440, message], ['light', 768, NOT_MEASURED + message], ['light', 390, NOT_MEASURED + message],
        ['dark', 1440, message], ['dark', 768, NOT_MEASURED + message], ['dark', 390, NOT_MEASURED + message],
      ]);
      for (const [index, state] of (states as State[]).entries()) {
        const [first, second] = index < 3 ? [1, 2] : [3, 4];
        expect(state.appliedTheme).toBe(state.theme);
        expect(state.consoleLines).toEqual([
          `error: load ${first} broke`, `error: TypeError: page ${first}`, 'log: [design-defects] clean',
          `error: load ${second} broke`, `error: TypeError: page ${second}`, 'log: [design-defects] clean',
        ]);
        expect(logged).toContain(
          `${state.theme} ${state.width}px - ENVIRONMENT: ${state.environmentError} - page errors: ` +
            `error: TypeError: page ${first} | ` +
            `error: load ${second} broke | error: TypeError: page ${second}`,
        );
      }
    });

    it.each(MODES)('is loaded again at every width when the page says at once that it failed (%s)', async (_mode, screen) => {
      const failed = { extensionId: '', stage: 'bootstrap', message: 'the mark' };
      const { calls, states } = await run([...screen, '--widths', '1440,768,390'], () => ({ mounted: null, failed }));
      expect(calls.loads).toBe(6);
      expect(states.map((s: State) => s.environmentError)).toEqual(
        Array(3).fill('screen failed to load (bootstrap): the mark'),
      );
    });

    it('is no rule for a deadline behind the width of a menu item: the next width loads again', async () => {
      const [, screen, message] = MODES[1];
      const { calls, states } = await run([...screen, '--widths', '1440,768,390'], (load, width) => ({
        mounted: load <= 2 && width === 768 ? null : 'orders',
      }));
      expect(calls).toMatchObject({ loads: 4, sweeps: [1440, 390] });
      expect(states.map((s: State) => s.environmentError)).toEqual([undefined, message, undefined]);
    });

    it('costs no other route, and not its own route asked for again later', async () => {
      const { calls, states } = await run(
        ['--routes', '/?screen=orders,/?screen=tasks,/?screen=orders', '--widths', '1440,768'],
        (load) => ({ mounted: load <= 2 ? null : load <= 4 ? 'tasks' : 'orders' }),
      );
      expect(calls).toMatchObject({ loads: 6, sweeps: [1440, 768, 1440, 768] });
      expect(states.map((s: State) => s.environmentError === undefined)).toEqual([false, false, true, true, true, true]);
    });

    // The connection is lost in the read of the applied theme, behind the
    // deadline: the next state says so and ends the run.
    it('makes up no record once the connection to the browser is gone', async () => {
      const { code, calls, states } = await run(
        ['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440,768,390'],
        () => ({ mounted: null, dieExpression: 'data-theme-id' }),
      );
      expect(code).toBe(2);
      expect(calls.loads).toBe(2);
      expect(states.map((s: State) => [s.width, s.environmentError])).toEqual([
        [1440, 'no screen opened at "/?screen=orders" within 1ms'],
        [768, expect.stringContaining('connection to the browser was lost')],
      ]);
    });
  });

  // A token in the query of `--url` is the runner's own input: with `--menu`,
  // which opens the address as given, it reaches no printed line, no
  // findings.json value and no written file name. The navigation itself uses
  // the address as given, and the state still says which screen it measured:
  // the menu label.
  it('prints and stores no query of --url', async () => {
    const { code, calls, states, logged, raw } = await run(
      ['--menu', 'Orders', '--widths', '1440', '--screenshots'],
      () => ({ mounted: 'orders' }),
      'menu-item-orders',
      undefined,
      'http://app/?token=made-up-1',
    );
    expect(code).toBe(0);
    expect(calls.loads).toBe(2);
    expect(states[0].route).toBe('Orders');
    expect(logged).toContain('design-verify: Orders light 1440px');
    expect(logged).toContain('waiting for http://app/[cut]');
    for (const place of [logged, raw, fs.readdirSync(dirs.at(-1) as string).join(' ')]) {
      expect(place).not.toContain('made-up');
    }
  });

  // The error of the sweep call is text from outside: its token and its login
  // reach no printed line and no findings.json value.
  it('prints and stores no token and no login from the error of a rejected sweep', async () => {
    const { code, states, logged, raw } = await run(['--routes', '/?screen=orders', '--widths', '1440'], () => ({
      mounted: 'orders',
      sweepRejects: 'Error: no row at /reset?token=MADEUP\n    at https://u:MADEUPP@h/x:1:2',
    }));
    expect(code).toBe(2);
    expect(states[0].environmentError).toMatch(/^sweep threw: Error: no row at \/reset/);
    expect(states[0].findings).toBeUndefined();
    for (const place of [logged, raw]) {
      expect(place).toContain('sweep threw');
      expect(place).not.toContain('MADEUP');
    }
  });

  // The route is written behind --url, so behind a query or a fragment the
  // browser opens another page, and a project without the shell has nothing
  // on it that tells: the run would report the route as clean.
  it('measures no page for a --url with a query and a route', async () => {
    const { code, calls, logged } = await run(
      ['--routes', '/about', '--widths', '1440'],
      () => ({ container: false, mounted: null }),
      'menu-item-orders',
      undefined,
      'http://app/app?tenant=a',
    );
    expect(code).toBe(2);
    expect(logged).toContain('--url with a "?" or "#" cannot be joined with a route');
    expect(logged).not.toContain('tenant');
    expect(calls.navigations).toEqual([]);
  });

  // `new URL()` drops white space at the end, tabs and line breaks, and reads
  // a `\` as a `/`: the page opened is the route under the address it reads.
  it.each([
    ['http://app/base'],
    ['http://app/base/'],
    ['http://app/base '],
    ['http://app/ba\nse/\t'],
    ['http://app/base\\'],
  ])('opens the route under --url %j', async (url) => {
    const { code, calls } = await run(
      ['--routes', '/about', '--widths', '1440'],
      () => ({ container: false, mounted: null }),
      'menu-item-orders',
      undefined,
      url,
    );
    expect(code).toBe(0);
    expect(calls.navigations.filter((to) => to !== 'about:blank').map((to) => new URL(to).href)).toEqual(
      Array(2).fill('http://app/base/about'),
    );
  });

  // What looks like a login in a route is a path to `new URL()`; the label cuts
  // it, so the error of a navigation that failed shows the address cut too.
  const quoted = (shown: string) => `cannot open ${shown} or ${shown} now`;
  it.each<[NonNullable<Page['refuseNavigation']>, (shown: string) => string]>([
    ['reply', (shown) => `CDP navigation to ${shown} failed: ${quoted(shown)}`],
    ['error', (shown) => `CDP -32000: ${quoted(shown)}`],
    ['uncommitted', (shown) => `the browser did not open ${shown} within 30000ms: `],
  ])('prints and stores no login look of a route whose navigation fails (%s)', async (refuseNavigation, message) => {
    // The wait for a commit is 30 s long.
    vi.useFakeTimers();
    try {
      for (const [route, shown] of [
        ['//u:MADEUP@h/x', 'http://app//h/x'],
        ['//u:MADE UP@h/x', 'http://app//h/x'],
        ['//u:MADE UP@h/x?token=KEY', 'http://app//h/x[cut]'],
        // `new URL()` drops the segment, and the route still holds it.
        ['//u:MADEUP@h/../x', 'http://app//x'],
        ['//u:MADEUP@x/%2e%2e', 'http://app//'],
        // Nothing to cut: the address stays as it was given.
        ['/a b/u@h', 'http://app/a b/u@h'],
        ['/a/../x', 'http://app/a/../x'],
      ]) {
        // The page stays blank, so it names no cause of its own.
        const blank: Page = { mounted: null, container: false, refuseNavigation };
        const running = run(['--routes', route, '--widths', '1440'], () => blank);
        await vi.advanceTimersByTimeAsync(120_000);
        const { code, calls, states, logged, raw } = await running;
        expect(code).toBe(2);
        expect(calls.navigations).toContain(`http://app/${route.slice(1)}`);
        const given = refuseNavigation !== 'uncommitted' && shown === `http://app${route}`
          ? message(shown).replace(` or ${shown} now`, ` or ${new URL(shown).href} now`)
          : message(shown);
        expect(states[0].environmentError).toContain(given);
        expect(logged).toContain(given);
        expect(logged + raw).not.toMatch(/\bu:|MADE|UP@|token|KEY/);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['http://app//u:MADEUP@h/../x', 'http://app//x'],
    ['http://app//u:MADEUP@x/%2e%2e', 'http://app//'],
    ['http://app/a/../x', 'http://app/a/../x'],
  ])('prints and stores --url %s without a login in a segment the browser drops', async (url, shown) => {
    const { code, report, logged, raw } = await run(['--widths', '1440'], () => ({ mounted: 'orders' }), 'menu-item-orders', undefined, url);
    expect(code).toBe(0);
    expect(report.baseUrl).toBe(shown);
    expect(logged).toContain(`waiting for ${shown} (max`);
    expect(logged + raw).not.toMatch(/\bu:|MADEUP/);
  });

  it('stores a plain --url as it was given', async () => {
    const { report, logged } = await run(['--widths', '1440'], () => ({ mounted: 'orders' }), 'menu-item-orders', undefined, 'http://app:8900');
    expect(report.baseUrl).toBe('http://app:8900');
    expect(logged).toContain('waiting for http://app:8900 (max');
  });

  // A quoted value a page's own console line carries is the secret itself:
  // it goes with the query it belongs to before the line is captured, so
  // neither the printed output nor findings.json holds it.
  it('prints and stores no quoted value a page console line carries', async () => {
    const { logged, raw } = await run(
      ['--routes', '/?screen=orders', '--widths', '1440'],
      () => ({ mounted: null, prints: 'GET /api/find?name="MADEUP x" failed' }),
    );
    expect(logged).toContain('page errors: error: GET /api/find[cut]');
    for (const place of [logged, raw]) {
      expect(place).not.toContain('MADEUP');
    }
  });

  // The same rule holds on a run where things go wrong: a sweep command the
  // browser refused, a screen that breaks while it is measured, a lost
  // connection and the applied-theme read all name the page by its label.
  // Every route of the run carries a token; nothing printed or stored may
  // carry it, while the navigation still loads the addresses as they were
  // given.
  it('prints and stores no token on a run with a refused command, a screen broken in the sweep and a lost connection', async () => {
    const mark = { extensionId: '', stage: 'bootstrap', message: 'the mark' };
    const { code, calls, states, logged, raw } = await run(
      [
        '--routes',
        '/?screen=orders&token=made-up-1,/?screen=tasks&token=made-up-1,/?screen=audit&token=made-up-1,/?screen=payslips&token=made-up-1',
        '--widths', '1440',
      ],
      (load, _width, at) => {
        // The first state: the sweep command is refused, and the page's own
        // failure is what the state names. The page prints its failure line
        // at its load, so the cause is the page's word, not the CDP error.
        if (load <= 2) {
          return at.sweeps > 0 || at.refused > 0
            ? { mounted: null, failed: mark }
            : {
                mounted: 'orders',
                prints: '[MFE Bootstrap] Failed to bootstrap MFE: the page went away',
                failExpression: '__frontxDesignDefects',
              };
        }
        // The second state: no screen opens, so the wait's deadline names it.
        if (load <= 4) return { mounted: null };
        // The third state: the screen breaks while it is measured.
        if (load <= 6) {
          return at.sweeps > 0
            ? { mounted: null, failed: mark, sweepError: '[MFE Bootstrap] Failed to bootstrap MFE: the sweep broke it' }
            : { mounted: 'audit' };
        }
        // The fourth state: the browser goes away with the page.
        return { mounted: 'payslips', dieExpression: 'data-mfe-screen-container' };
      },
      'menu-item-orders',
      undefined,
      'http://app/',
    );
    expect(code).toBe(2);
    expect(states).toHaveLength(4);
    expect(states.map((s: { route: string }) => s.route)).toEqual([
      '/?screen=orders [56450140]', '/?screen=tasks [33aa804d]', '/?screen=audit [91fdcabf]', '/?screen=payslips [1baeabbf]',
    ]);
    expect(states[0].environmentError).toBe('screen failed to load (bootstrap): the page went away');
    expect(states[1].environmentError).toBe('no screen opened at "/?screen=tasks [33aa804d]" within 1ms');
    expect(states[2].environmentError).toBe('screen failed to load (bootstrap): the sweep broke it');
    expect(states[3].environmentError).toContain('connection to the browser was lost');
    // The navigation keeps the addresses as given, token included.
    expect(calls.navigations.filter((url: string) => url !== 'about:blank')).toEqual([
      'http://app/?screen=orders&token=made-up-1',
      'http://app/?screen=orders&token=made-up-1',
      'http://app/?screen=tasks&token=made-up-1',
      'http://app/?screen=tasks&token=made-up-1',
      'http://app/?screen=audit&token=made-up-1',
      'http://app/?screen=audit&token=made-up-1',
      'http://app/?screen=payslips&token=made-up-1',
      'http://app/?screen=payslips&token=made-up-1',
    ]);
    for (const place of [logged, raw, fs.readdirSync(dirs.at(-1) as string).join(' ')]) {
      expect(place).not.toContain('made-up');
    }
  });

  // A waiver covers the state of its own route only: two routes that differ
  // only behind their first `?` keep two identities, so a finding the waiver
  // of the first route cannot cover still gates on the second, and an entry
  // for a route the run never asked for waives nothing.
  it('waives each of two routes by its own waiver, and the other finding gates', async () => {
    const waiverDir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-waivers-'));
    dirs.push(waiverDir);
    const waiversPath = path.join(waiverDir, 'design-waivers.json');
    fs.writeFileSync(
      waiversPath,
      JSON.stringify({
        waivers: [
          { gate: 'LAY-005', screen: { route: '/?screen=orders&tab=a' }, reason: 'First tab on purpose.' },
          { gate: 'LAY-005', screen: { route: '/both#/orders' }, reason: 'A route the run never asked for.' },
        ],
      }),
    );
    const { code, states, raw } = await run(
      [
        '--routes', '/?screen=orders&tab=a,/?screen=orders&tab=b', '--widths', '1440',
        '--waivers', waiversPath, '--fail-on-findings',
      ],
      () => ({ mounted: 'orders' }),
      'menu-item-orders',
      undefined,
      'http://app/',
      [{ id: 'control-height-mismatch' }],
    );
    // The finding the waiver of the first tab covers is waived there; the
    // same finding on the second tab is new for the run and gates.
    expect(code).toBe(1);
    expect(states.map((s: { route: string }) => s.route)).toEqual([
      '/?screen=orders [fa81cd7c]',
      '/?screen=orders [68592377]',
    ]);
    const stateOf = (route: string) =>
      states.find((s: { route: string }) => s.route === route) as {
        findings?: Array<{ id: string }>;
        waived?: Array<{ id: string }>;
      };
    expect(stateOf('/?screen=orders [fa81cd7c]')?.waived?.map((w) => w.id)).toEqual(['control-height-mismatch']);
    expect(stateOf('/?screen=orders [68592377]')?.findings?.map((f) => f.id)).toEqual(['control-height-mismatch']);
    // The entry for the fragment route the run never asked for says so, in
    // the label form of its route.
    const section = JSON.parse(raw).waivers;
    expect(section.applied).toBe(1);
    expect(section.notApplicable.map((w: { needs: string }) => w.needs)).toEqual([
      'needs --routes /both [f0156d6b]',
    ]);
  });

  // A waiver for one route never waives the finding of another route the run
  // sweeps in its place, however alike the two addresses cut: the finding
  // gates.
  it('does not waive a finding of the route a waiver for another route names', async () => {
    const waiverDir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-waivers-'));
    dirs.push(waiverDir);
    const waiversPath = path.join(waiverDir, 'design-waivers.json');
    fs.writeFileSync(
      waiversPath,
      JSON.stringify({
        waivers: [
          { gate: 'LAY-005', screen: { route: '/?screen=orders&tab=a' }, reason: 'First tab on purpose.' },
        ],
      }),
    );
    const { code, states } = await run(
      ['--routes', '/?screen=orders&tab=b', '--widths', '1440', '--waivers', waiversPath, '--fail-on-findings'],
      () => ({ mounted: 'orders' }),
      'menu-item-orders',
      undefined,
      'http://app/',
      [{ id: 'control-height-mismatch' }],
    );
    expect(code).toBe(1);
    const only = states[0] as { findings?: Array<{ id: string }>; waived?: Array<{ id: string }> };
    expect(only.waived).toBeUndefined();
    expect(only.findings?.map((f) => f.id)).toEqual(['control-height-mismatch']);
  });

  // One table drives every check of a route's label: a value that stands in a
  // query, alone and behind a kept screen name, and the pieces of it that may
  // appear nowhere. `--routes` splits at commas, so no value holds one.
  const VALUES: Array<[value: string, pieces: string[]]> = [
    ['10:30:00', ['10:30', '30:00']],
    ['2026-01-01T10:30:00', ['2026-01', 'T10', '30:00']],
    ['MADEUP:1234:5678', ['MADEUP', '1234', '5678']],
    ["ab'MADEUP", ["ab'", 'MADEUP']],
    ['"MADEUP x"', ['MADEUP', ' x"']],
    ['\\"MADEUP\\"', ['MADEUP']],
    ['MADE UP', ['MADE', ' UP']],
    ['MADE#UP', ['MADE', '#UP']],
    ['MADE?UP', ['MADE', '?UP']],
    ['MADE%3DUP%26x', ['MADE', '%3D', 'UP%26']],
    ['', []],
  ];
  const ROUTES: Array<[route: string, pieces: string[]]> = [
    ...VALUES.flatMap(([value, pieces]): Array<[string, string[]]> => [
      [`/?q=${value}`, [...pieces, 'q=']],
      [`/?screen=orders&q=${value}`, [...pieces, 'q=']],
    ]),
    ['/?screen=orders&screen=MADEUP', ['MADEUP']],
    ['/?screen=MADEUP&screen=orders', ['MADEUP']],
    ['//u:MADEUP@h/x', ['MADEUP', 'u:']],
  ];
  /** Another route whose value alone differs. */
  const otherValue = (route: string) => (route.includes('@') ? route.replace('@', 'z@') : `${route}z`);

  /** The findings.json the runner wrote for ROUTES and for a menu run before its routes were labels. */
  const published = () =>
    JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'published-findings.json'), 'utf8')) as Record<
      'route' | 'menu',
      { routeForm?: string; states: Array<{ route: string }> }
    >;
  const FINDING = [{ id: 'control-height-mismatch', target: 'div.row' }];
  const jsonFile = (value: unknown) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-input-'));
    dirs.push(dir);
    const file = path.join(dir, 'input.json');
    fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
    return file;
  };
  const waiverFile = (route: string) =>
    jsonFile({ waivers: [{ gate: 'LAY-005', screen: { route }, reason: 'On purpose.' }] });
  /** One width of each route, with one finding each; a route with a path of its own is a page without the shell. */
  const sweepRoutes = (routes: string[], args: string[] = [], findings = FINDING) =>
    run(
      ['--routes', routes.join(','), '--widths', '1440', ...args],
      (_load, _width, { url }) => (url.includes('@h/x') ? { mounted: null, container: false } : { mounted: 'orders' }),
      'menu-item-orders',
      undefined,
      'http://app/',
      findings,
    );
  /** Everything a run gave out, without the clock's own digits. */
  const given = ({ logged, raw }: { logged: string; raw: string }) => `${logged}\n${raw.replace(/"generatedAt": .*/, '')}`;

  it.each(ROUTES)('knows the route %s by its label alone, in every file and line', async (route, pieces) => {
    const other = otherValue(route);
    const outputs: string[] = [];
    const sweep = async (routes: string[], args: string[] = []) => {
      const result = await sweepRoutes(routes, args);
      outputs.push(given(result));
      return result;
    };
    const first = await sweep([route, other]);
    expect(first.code).toBe(0);
    const [label, otherLabel] = first.states.map((s: { route: string }) => s.route);
    expect(label).not.toBe(otherLabel);

    // The report reads back as a baseline, whatever the order of --routes.
    const again = await sweep([other, route], ['--baseline', first.file, '--fail-on-findings']);
    expect(again.states.map((s: { route: string }) => s.route)).toEqual([otherLabel, label]);
    expect(again.report.baselineComparison).toMatchObject({ new: [], resolved: [], unverified: [], carriedOver: 2 });
    expect(again.code).toBe(0);

    // A report from before the labels holds the route as it was given: it
    // matches this route and hides nothing of the other.
    const old = published().route;
    const baseline = jsonFile({ ...old, states: old.states.filter((s) => s.route === route) });
    const later = await sweep([route, other], ['--baseline', baseline, '--fail-on-findings']);
    expect(later.report.baselineComparison).toMatchObject({ resolved: [], unverified: [], carriedOver: 1 });
    expect(later.report.baselineComparison.new.map((f: { route: string }) => f.route)).toEqual([otherLabel]);
    expect(later.code).toBe(1);

    // A waiver names the route as it was given, or the printed label.
    for (const value of [route, label]) {
      const waived = await sweep([route, other], ['--waivers', waiverFile(value)]);
      expect(waived.states.map((s: { waived?: unknown[] }) => s.waived?.length ?? 0)).toEqual([1, 0]);
      expect(waived.report.waivers).toMatchObject({ applied: 1, unused: [], notApplicable: [] });
    }
    // A waiver whose route is not in the run is named by its label.
    const absent = await sweep([other], ['--waivers', waiverFile(route)]);
    expect(absent.logged).toContain(`(route ${label}): not applicable to this run (needs --routes ${label})`);

    const padded = await sweep([route], ['--waivers', waiverFile(`${route} `)]);
    expect(padded.code).toBe(2);
    expect(padded.logged).toMatch(/waivers\[0\]: screen\.route .* has leading or trailing whitespace/);

    for (const output of outputs) for (const piece of pieces) expect(output).not.toContain(piece);
  });

  it('carries over the whole report the runner wrote before its routes were labels', async () => {
    const routes = published().route.states.filter((s) => s.route !== 'DESIGN.md').map((s) => s.route);
    expect(routes).toEqual([...ROUTES.map(([route]) => route), '/?screen=orders']);
    const { code, states, report, logged, raw } = await sweepRoutes(routes, [
      '--baseline', jsonFile(published().route), '--fail-on-findings',
    ]);
    expect(new Set(states.map((s: { route: string }) => s.route)).size).toBe(routes.length);
    expect(report.baselineComparison).toMatchObject({ new: [], resolved: [], unverified: [], carriedOver: routes.length });
    expect(code).toBe(0);
    expect(given({ logged, raw })).not.toMatch(/MADE|q=/);
  });

  // findings.json says that its routes are labels, and a form this runner
  // does not know is refused before any page is loaded.
  it('names the form of its routes in findings.json and refuses a baseline of another form', async () => {
    const { report } = await sweepRoutes(['/?screen=orders&q=1']);
    expect(report.routeForm).toBe('label');
    for (const routeForm of ['address', null, 1]) {
      const { code, logged, calls } = await sweepRoutes(['/'], ['--baseline', jsonFile({ ...report, routeForm })]);
      expect(code).toBe(2);
      expect(logged).toContain(`"routeForm" is ${JSON.stringify(routeForm)}, and this runner reads only "label"`);
      expect(calls.loads).toBe(0);
    }
  });

  // A menu name is no route: whatever it holds, it stays as it is in the
  // page's line, the report and the comparison, also from a report written
  // before the field that names the form of the routes.
  it('keeps the names of a menu run as they are, from an old baseline too', async () => {
    const names = ["What's new?", 'Orders #1', 'a//b'];
    const items = names.map((textContent) => ({
      textContent, querySelector: () => null, matches: () => false, click() {}, getAttribute: () => 'menu-item-orders',
    }));
    const sweepMenu = (menus: string[], args: string[] = []) =>
      run(
        ['--menu', menus.join(','), '--widths', '1440', ...args],
        () => ({ mounted: 'orders' }), 'menu-item-orders', { document: { querySelectorAll: () => items } }, 'http://app/', FINDING,
      );
    const first = await sweepMenu(names);
    expect(first.states.map((s: { route: string }) => s.route)).toEqual(names);
    for (const name of names) expect(first.logged).toContain(`design-verify: ${name} light 1440px - 1 finding(s)`);
    for (const baseline of [first.file, jsonFile(published().menu)]) {
      const again = await sweepMenu(names, ['--baseline', baseline]);
      expect(again.report.baselineComparison).toMatchObject({ new: [], resolved: [], unverified: [], carriedOver: 3 });
      const fewer = await sweepMenu(['a//b'], ['--baseline', baseline]);
      expect(fewer.logged).toContain("UNVERIFIED What's new? light 1440px");
      expect(fewer.logged).toContain('UNVERIFIED Orders #1 light 1440px');
      expect(fewer.report.baselineComparison.unverified.map((f: { route: string }) => f.route)).toEqual(names.slice(0, 2));
    }
    // An old report that shares no name with the menu holds routes, and a
    // waiver for a route is named by its label in a menu run as well.
    const crossed = await sweepMenu(['a//b'], [
      '--baseline', jsonFile(published().route), '--waivers', waiverFile('/x?token=MADEUP'),
    ]);
    expect(crossed.logged).toContain('UNVERIFIED /?screen=orders light 1440px');
    expect(crossed.logged).toMatch(/\(route \/x \[[0-9a-f]{8}\]\): not applicable to this run \(needs route mode/);
    expect(given(crossed)).not.toMatch(/MADE|q=/);
  });

  // The checker prints a finding's selector in a console line of the page, and
  // the runner stores and prints lines of the page in more places than one.
  describe('a token in the selector of a line the checker prints', () => {
    const SELECTORS = ['a[href="reset?MADEUP"]', 'a[href$="reset#MADEUP"]', 'a[href="https:/u:MADEUP@h/"]', 'a[href$="u:MADEUP@host"]'];
    const findings = [
      ...SELECTORS.map((target) => ({ id: 'axe/link-name', detail: 'a \u2014 b, a 5" gap', target })),
      ...SELECTORS.map((target) => ({ id: 'axe-incomplete/color-contrast', detail: '[x="y', target, kind: 'needs-review' })),
    ];
    const args = ['--routes', '/?screen=orders', '--widths', '1440'];
    const checkerLines = (state: { consoleLines: string[] }) =>
      state.consoleLines.filter((line) => /^warning: \[design-defects\] .* a\[href\$?="[^"?#@]* \[[0-9a-f]{8}\]"\]$/.test(line));

    it('reaches neither the measured state nor the contrast state', async () => {
      const designMd = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'design-verify-loop-design-')), 'DESIGN.md');
      dirs.push(path.dirname(designMd));
      fs.writeFileSync(designMd, DESIGN_MD);
      const result = await run([...args, '--design-md', designMd], () => ({ mounted: 'orders', sweepFindings: findings }));
      const [contrast, state] = result.states;
      expect(contrast.check).toBe('design-md-contrast');
      // Both loads print their lines, and the sweep prints its own.
      expect(checkerLines(contrast)).toHaveLength(16);
      expect(checkerLines(state)).toHaveLength(24);
      expect(state.consoleLines.join('\n')).toContain(state.needsReview[0].target);
      expect(given(result)).not.toContain('MADEUP');
    });

    it('reaches neither a failed state nor its printed page errors', async () => {
      const result = await run(args, () => ({
        mounted: null,
        sweepFindings: findings,
        prints: SELECTORS.map((selector) => `[design-defects] sweep failed: ${selector}`),
      }));
      expect(result.states[0].environmentError).toBeDefined();
      expect(checkerLines(result.states[0])).toHaveLength(16);
      expect(result.logged).toMatch(/page errors: error: \[design-defects\] sweep failed: a\[href\$="reset \[[0-9a-f]{8}\]"\] \| /);
      expect(given(result)).not.toContain('MADEUP');
    });

    it.each(SELECTORS)('reaches no cause of a failed screen: %s', async (selector) => {
      for (const prints of [
        `[MFE Bootstrap] Failed to load screen orders: [design-defects] x: d \u2014 ${selector}`,
        `[design-defects] sweep failed: [MFE Bootstrap] Failed to load screen orders: ${selector}`,
      ]) {
        const result = await run(args, () => ({
          mounted: null, failed: { extensionId: 'orders', stage: 'mount', message: 'the mark' }, prints,
        }));
        expect(result.states[0].environmentError).toMatch(
          /^screen failed to load \(mount, orders\): .*a\[href\$?="[^"?#@]* \[[0-9a-f]{8}\]"\]$/,
        );
        expect(given(result)).not.toContain('MADEUP');
      }
    });

    it('reaches no failure of the checker package', async () => {
      const result = await run(args, () => ({
        mounted: 'orders', prints: `[verify-packages] x failed to load: [design-defects] ${SELECTORS[0]}`,
      }));
      expect(result.states[0].environmentError).toMatch(/failed to load: \[design-defects\] a\[href="reset \[[0-9a-f]{8}\]"\]$/);
      expect(given(result)).not.toContain('MADEUP');
    });
  });

  // An address of the page's markup stands in a finding's selector. Whatever
  // the baseline says of its routes, its selectors are read as this run shows
  // its own, so the same page brings nothing new and nothing resolved.
  describe('a token in the selector of a finding', () => {
    const entries = (token: string) => [
      { id: 'tiny-text', detail: 'd', target: `a[href="/reset?token=${token}"]` },
      { id: 'tiny-text', detail: 'd', target: `a[href="/reset?token=${token}2"]` },
      { id: 'control-height-mismatch', detail: 'd', target: `a[href$="reset#${token}"] vs a` },
      { id: 'axe-incomplete/color-contrast', detail: 'd', kind: 'needs-review', target: `[data-url="https:/u:${token}@h/"]` },
    ];
    const ROUTE = '/?screen=orders';
    const waived = () => ['--waivers', waiverFile(ROUTE)];
    const sweep = (token: string, args: string[] = []) => sweepRoutes([ROUTE], args, entries(token));
    /** The report as it was written before its selectors were cut. */
    const raw = (report: { states: object[] }, token: string) => {
      const [tiny, tiny2, waivedEntry, review] = entries(token);
      const [state] = report.states;
      const reason = { waiver: { index: 0, reason: 'On purpose.' } };
      return {
        ...report,
        states: [{ ...state, findings: [tiny, tiny2], needsReview: [review], waived: [{ ...waivedEntry, ...reason }] }],
      };
    };

    it('reaches no list, no line and no file', async () => {
      const first = await sweep('MADEUP', waived());
      expect(first.states[0]).toMatchObject({ findings: [{}, {}], needsReview: [{}], waived: [{}] });
      expect(first.logged).toMatch(/WAIVED .* @ a\[href\$="reset \[[0-9a-f]{8}\]"\] vs a - waiver #0/);
      expect(first.logged).toMatch(/NEEDS REVIEW .* @ \[data-url="https:\/h\/ \[[0-9a-f]{8}\]"\]/);
      expect(first.raw).toContain('/reset [');
      expect(given(first)).not.toContain('MADEUP');
    });

    it('carries over from every form of a baseline', async () => {
      const first = await sweep('MADEUP', waived());
      const old = raw(first.report, 'MADEUP');
      const { routeForm, ...formless } = old as typeof old & { routeForm: string };
      expect(routeForm).toBe('label');
      for (const baseline of [first.file, jsonFile(old), jsonFile(formless)]) {
        const again = await sweep('MADEUP', [...waived(), '--baseline', baseline, '--fail-on-findings']);
        expect(again.report.baselineComparison).toMatchObject({ new: [], resolved: [], unverified: [], carriedOver: 2 });
        expect(again.code).toBe(0);
        expect(given(again)).not.toContain('MADEUP');
      }
      // A menu run's old report shares its names with --menu.
      const state = { ...formless.states[0], route: 'Orders', findings: entries('MADEUP').slice(0, 3) };
      const again = await run(
        ['--menu', 'Orders', '--widths', '1440', '--baseline', jsonFile({ states: [state] })],
        () => ({ mounted: 'orders' }), 'menu-item-orders', undefined, 'http://app/', entries('MADEUP'),
      );
      expect(again.report.baselineComparison).toMatchObject({ new: [], resolved: [], unverified: [], carriedOver: 3 });
      expect(given(again)).not.toContain('MADEUP');
    });

    it('is one new and one resolved finding once it changes, and unverified in a state not swept', async () => {
      const one = (token: string) => entries(token).slice(0, 1);
      const first = await sweepRoutes([ROUTE], [], one('MADEUP'));
      const old = { ...first.report, states: [{ ...first.states[0], findings: one('MADEUP') }] };
      const changed = await sweepRoutes([ROUTE], ['--baseline', jsonFile(old)], one('MADEUPz'));
      expect(changed.report.baselineComparison).toMatchObject({ new: [{ count: 1 }], resolved: [{ count: 1 }], unverified: [], carriedOver: 0 });
      expect(changed.logged).toMatch(/ {2}NEW .* @ a\[href="\/reset \[[0-9a-f]{8}\]"\]/);
      expect(changed.logged).toMatch(/ {2}RESOLVED .* @ a\[href="\/reset \[[0-9a-f]{8}\]"\]/);
      expect(given(changed)).not.toContain('MADEUP');
      const elsewhere = await sweepRoutes(['/?screen=healthy'], ['--baseline', jsonFile(old)], []);
      expect(elsewhere.logged).toMatch(/ {2}UNVERIFIED .* @ a\[href="\/reset \[[0-9a-f]{8}\]"\]/);
      expect(given(elsewhere)).not.toContain('MADEUP');
    });
  });

  // A finished line of the runner is printed as it is: the waiver's label and
  // the words behind it stay.
  it('prints the waiver lines whole', async () => {
    const { logged } = await sweepRoutes(['/?screen=healthy'], ['--waivers', waiverFile('/?screen=healthy')], []);
    expect(logged).toContain('  UNUSED WAIVER #0 LAY-005 (route /?screen=healthy): matched no finding in this run');
  });

  // An input file the parser refuses is named with the place of the error:
  // the parser's own words quote the text around it, which can hold a route.
  it.each(['--waivers', '--baseline'])('prints nothing of a %s file that is not JSON', async (flag) => {
    for (const text of ['{"route":/x?token=MADEUP}', '{"route":"/x?token=MADEUP" "a"}', 'MADEUP', '{"route":"MADEUP']) {
      const { code, logged } = await sweepRoutes(['/'], [flag, jsonFile(text)]);
      expect(code).toBe(2);
      expect(logged).toContain('input.json could not be read: it is not valid JSON');
      expect(logged).not.toContain('MADEUP');
    }
  });

  // The console text a page prints is no part of a finding's identity.
  it('carries a finding over between two runs whose console text differs', async () => {
    const sweep = (prints: string, args: string[] = []) =>
      run(['--routes', '/?screen=orders', '--widths', '1440', ...args], () => ({ mounted: 'orders', prints }), undefined, undefined, undefined, FINDING);
    const first = await sweep('GET /a?t=1 failed');
    const { code, report } = await sweep('something else', ['--baseline', first.file, '--fail-on-findings']);
    expect(report.states[0].consoleLines).not.toEqual(first.states[0].consoleLines);
    expect(report.baselineComparison).toMatchObject({ new: [], resolved: [], unverified: [], carriedOver: 1 });
    expect(code).toBe(0);
  });

  // Every value of the table in a line the page prints, in quotes of each
  // kind and bare: the line loses everything from the query on.
  it.each([...VALUES, ['MADEUP&screen=MADEUP', ['MADEUP']] as [string, string[]]])(
    'prints and stores nothing of the value %s a console line carries',
    async (value, pieces) => {
      const quoted = ["'", '"', '`'].map((quote) => `GET ${quote}/api?q=${value}${quote} failed`);
      const bare = [`GET /api?q=${value} failed`, `at ?q=${value}`, `{"url":"/api?q=${value}"}`];
      const login = 'to //u:MADEUP@h/x now';
      // The first route fails behind the first two loads, the second behind its own two.
      const { logged, raw } = await run(['--routes', '/?screen=orders,/?screen=tasks', '--widths', '1440'], (load) => ({
        mounted: null, prints: load <= 2 ? quoted : [login, ...bare],
      }));
      expect(logged).toContain("page errors: error: GET '/api[cut] | error: GET \"/api[cut] | error: GET `/api[cut]");
      expect(logged).toContain('page errors: error: GET /api[cut] | error: at [cut] | error: {"url":"/api[cut]');
      expect(raw).toContain('to //h/x now');
      for (const piece of [...pieces, 'q=', 'u:MADEUP']) expect(given({ logged, raw })).not.toContain(piece);
    },
  );

  // The cause of a failed screen is found in the line as the page printed it,
  // also when an address stands in the words before it, and is cut only in
  // the message.
  it('finds the cause of a failed screen in the raw line and cuts it in the message', async () => {
    const { states, logged, raw } = await run(['--routes', '/?screen=orders', '--widths', '1440'], () => ({
      mounted: null,
      failed: { extensionId: 'orders', stage: 'mount', message: 'the mark' },
      prints: 'on /a?t=MADEUP [MFE Bootstrap] Failed to load screen orders: no module http://h/o.js?sig=MADEUP here',
    }));
    expect(states[0].environmentError).toBe('screen failed to load (mount, orders): no module http://h/o.js[cut]');
    expect(states[0].consoleLines).toContain('error: on /a[cut]');
    expect(logged + raw).not.toContain('MADEUP');
  });
});
