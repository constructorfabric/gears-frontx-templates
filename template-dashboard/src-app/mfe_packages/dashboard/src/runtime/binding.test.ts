import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DashboardRequest } from '../contract';
import { CellFailure, RequestFailed, SharedRequests, runBinding, variablesOfBinding, type Binding, type VariableValues } from './binding';
import { fetchHost, isSameOriginPath, REQUEST_TIMEOUT_MS, RESPONSE_SIZE_CAP, type DashboardHost } from './host';
import { extensionIdOf, stampIdOf, uuidv5 } from './ids';

const ORIGIN = 'https://app.example';

function hostOf(answers: Record<string, unknown>) {
  const sent: DashboardRequest[] = [];
  const host: DashboardHost = {
    loadFile: async () => ({ types: [], instances: [] }),
    request: async (request) => {
      sent.push(request);
      const answer = answers[request.path];
      if (answer instanceof Error) throw answer;
      return structuredClone(answer);
    },
  };
  return { host, sent };
}

const run = (binding: Binding, host: DashboardHost, requests: Record<string, DashboardRequest> = {}, isLive = () => true, values: VariableValues = {}) =>
  runBinding({ binding, host, shared: new SharedRequests(requests, host, ORIGIN), origin: ORIGIN, values, isLive });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('same-origin paths', () => {
  it.each(['/a?b=1', '/', '/api/x'])('accepts %s', (path) => expect(isSameOriginPath(path, ORIGIN)).toBe(true));
  it.each(['https://other/x', '//other/x', '/\\other', 'x/y', '/a\u0001b'])('rejects %s', (path) => expect(isSameOriginPath(path, ORIGIN)).toBe(false));
});

describe('the three binding forms', () => {
  it('own: sends the request and evaluates the transform on the response', async () => {
    const { host, sent } = hostOf({ '/n': { items: [{ name: 'a', n: 3 }] } });
    const result = await run({ request: { method: 'GET', path: '/n' }, transform: "{'slices': response.items.map(r, {'label': r.name, 'value': r.n})}" }, host);
    expect(result).toEqual({ dropped: false, data: { slices: [{ label: 'a', value: 3 }] } });
    expect(sent).toHaveLength(1);
  });

  it('shared: sends one request for every cell that names it', async () => {
    const { host, sent } = hostOf({ '/s': { v: 2 } });
    const shared = new SharedRequests({ s: { method: 'GET', path: '/s' } }, host, ORIGIN);
    const binding = (factor: number): Binding => ({ source: 's', params: { f: factor }, transform: "{'value': response.v * params.f}" });
    const [a, b] = await Promise.all([1, 3].map((factor) => runBinding({ binding: binding(factor), host, shared, origin: ORIGIN, isLive: () => true })));
    expect([a, b]).toEqual([{ dropped: false, data: { value: 2 } }, { dropped: false, data: { value: 6 } }]);
    expect(sent).toHaveLength(1);
  });

  it('static: evaluates the params with no request', async () => {
    const { host, sent } = hostOf({});
    expect(await run({ params: { x: 1 }, transform: "{'value': params.x}" }, host)).toEqual({ dropped: false, data: { value: 1 } });
    expect(sent).toHaveLength(0);
  });
});

describe('transform results as JSON', () => {
  const evaluate = (transform: string, params: Record<string, unknown> = { n: 42 }) => run({ params, transform }, hostOf({}).host);

  it.each(["{'value': int(params.n)}", "{'value': double(params.n)}", "{'value': uint(params.n)}", "{'value': 42u}"])('gives the number 42 for %s', async (transform) => {
    expect(await evaluate(transform)).toEqual({ dropped: false, data: { value: 42 } });
  });

  it('gives the CEL JSON text of a duration, a timestamp and bytes', async () => {
    const transform = "{'d': duration('90s'), 'f': duration('-1.5s'), 't': timestamp('2024-01-01T00:00:00Z'), 'b': b'abc'}";
    expect(await evaluate(transform)).toEqual({ dropped: false, data: { d: '90s', f: '-1.5s', t: '2024-01-01T00:00:00.000Z', b: 'YWJj' } });
  });

  // A difference of durations may come back with seconds and nanos of opposite signs (seconds -1, nanos +500000000).
  it.each([
    ["duration('1s') - duration('1.5s')", '-0.5s'],
    ["duration('-0.5s')", '-0.5s'],
    ["duration('0.000000001s')", '0.000000001s'],
  ])('gives the text of the duration %s as %s', async (expression, text) => {
    expect(await evaluate(`{'d': ${expression}}`)).toEqual({ dropped: false, data: { d: text } });
  });

  it('gives the base64 text of bytes at 0x80 and above', async () => {
    expect(await evaluate("{'b': b'\\x80\\xff'}")).toEqual({ dropped: false, data: { b: 'gP8=' } });
  });

  // An int or uint beyond Number.MAX_SAFE_INTEGER has no exact JSON number: the cell fails with the reason, never a rounded value.
  it.each(["{'value': 9007199254740993u}", "{'value': 9007199254740993}", "{'value': -9007199254740993}", "{'value': [uint(params.n), 18446744073709551615u]}"])(
    'fails the cell for an integer a JSON number cannot hold exactly: %s',
    async (transform) => {
      await expect(evaluate(transform)).rejects.toThrow(/^transform failed: the integer -?\d+ is outside the range a JSON number holds exactly/);
    },
  );

  it('keeps the largest exact integer', async () => {
    expect(await evaluate("{'value': uint(9007199254740991)}")).toEqual({ dropped: false, data: { value: Number.MAX_SAFE_INTEGER } });
  });

  it('fails the cell for a value with no JSON form', async () => {
    await expect(evaluate("{'value': type(1)}")).rejects.toThrow('transform failed: the result holds a CEL value with no JSON form');
  });
});

describe('cell failures', () => {
  it('rejects a cross-origin path and a method other than GET or POST before sending', async () => {
    const { host, sent } = hostOf({});
    await expect(run({ request: { method: 'GET', path: '//other/x' }, transform: 'response' }, host)).rejects.toBeInstanceOf(CellFailure);
    await expect(run({ request: { method: 'PUT' as 'GET', path: '/x' }, transform: 'response' }, host)).rejects.toBeInstanceOf(CellFailure);
    expect(sent).toHaveLength(0);
  });

  it('fails a transform that does not parse before anything is sent', async () => {
    const { host, sent } = hostOf({ '/n': {} });
    await expect(run({ request: { method: 'GET', path: '/n' }, transform: '{{' }, host)).rejects.toThrow(/does not parse/);
    expect(sent).toHaveLength(0);
  });

  it('fails a transform that uses an undeclared identifier', async () => {
    await expect(run({ params: {}, transform: 'secret + 1' }, hostOf({}).host)).rejects.toThrow(/transform failed/);
  });

  it('fails an unknown source', async () => {
    await expect(run({ source: 'nope', transform: 'response' }, hostOf({}).host)).rejects.toThrow(/unknown source/);
  });

  it('fails every cell that depends on a failed shared request', async () => {
    const { host } = hostOf({ '/s': new Error('500') });
    const shared = new SharedRequests({ s: { method: 'GET', path: '/s' } }, host, ORIGIN);
    const results = await Promise.allSettled([0, 1].map(() => runBinding({ binding: { source: 's', transform: 'response' }, host, shared, origin: ORIGIN, isLive: () => true })));
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
  });

  it('times out a request that never answers', async () => {
    vi.useFakeTimers();
    const host: DashboardHost = { loadFile: async () => ({ types: [], instances: [] }), request: () => new Promise(() => undefined) };
    const pending = run({ request: { method: 'GET', path: '/slow' }, transform: 'response' }, host);
    const assertion = expect(pending).rejects.toThrow(/no answer within 30000 ms/);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await assertion;
  });

  it('drops the result of a cell that left before the answer', async () => {
    const { host } = hostOf({ '/n': { v: 1 } });
    expect(await run({ request: { method: 'GET', path: '/n' }, transform: 'response' }, host, {}, () => false)).toEqual({ dropped: true });
  });
});

// The kind the root hands the host's onFailure: the step that failed, carried by the failure itself.
describe('the kind of each binding failure', () => {
  const kindOf = async (pending: Promise<unknown>) => {
    const error = await pending.then(() => undefined, (failure: unknown) => failure);
    return error instanceof CellFailure ? error.kind : 'not a cell failure';
  };
  const shared = { far: { method: 'GET', path: '//other/s' }, named: { method: 'GET', path: '/s', variables: { team: 'team' } }, down: { method: 'GET', path: '/s' } } as Record<string, DashboardRequest>;

  it.each([
    ['a method other than GET or POST', 'request_refused', { request: { method: 'PUT' as 'GET', path: '/x' }, transform: 'response' }],
    ['a path that is not same-origin', 'request_refused', { request: { method: 'GET', path: '//other/x' }, transform: 'response' }],
    ['a variable the host does not give', 'request_refused', { request: { method: 'GET', path: '/x', variables: { team: 'team' } }, transform: 'response' }],
    ['a POST body that is not an object', 'request_refused', { request: { method: 'POST', path: '/x', body: [1], variables: { team: 'period' } }, transform: 'response' }],
    ['an unknown shared source', 'request_refused', { source: 'nowhere', transform: 'response' }],
    ['a shared request whose path is not same-origin', 'request_refused', { source: 'far', transform: 'response' }],
    ['a shared request that names a variable the host does not give', 'request_refused', { source: 'named', transform: 'response' }],
    ['an own request the host rejects', 'request', { request: { method: 'GET', path: '/x' }, transform: 'response' }],
    ['a shared request the host rejects', 'request', { source: 'down', transform: 'response' }],
    ['a transform that does not parse', 'transform', { params: {}, transform: "{'a': }" }],
    ['a transform whose evaluation fails', 'transform', { params: {}, transform: "{'a': 1 / 0}" }],
  ] as [string, string, Binding][])('gives %s the kind %s', async (_name, kind, binding) => {
    const { host } = hostOf({ '/x': new Error('503'), '/s': new Error('network down') });
    expect(await kindOf(run(binding, host, shared, undefined, { period: '7d' }))).toBe(kind);
  });
});

describe('which failures are a failed request (the retry button)', () => {
  const kindOf = async (pending: Promise<unknown>) => {
    const error = await pending.then(() => undefined, (failure: unknown) => failure);
    return error instanceof RequestFailed ? 'request' : error instanceof CellFailure ? 'cell' : 'other';
  };

  it.each([
    ['an own request the host rejects', { request: { method: 'GET', path: '/x' }, transform: 'response' } as Binding],
    ['a shared request the host rejects', { source: 's', transform: 'response' } as Binding],
  ])('counts %s', async (_name, binding) => {
    const { host } = hostOf({ '/x': new Error('503'), '/s': new Error('network down') });
    expect(await kindOf(run(binding, host, { s: { method: 'GET', path: '/s' } }))).toBe('request');
  });

  it.each([
    ['an own request that times out', { request: { method: 'GET', path: '/slow' }, transform: 'response' } as Binding],
    ['a shared request that times out', { source: 's', transform: 'response' } as Binding],
  ])('counts %s', async (_name, binding) => {
    vi.useFakeTimers();
    const host: DashboardHost = { loadFile: async () => ({ types: [], instances: [] }), request: () => new Promise(() => undefined) };
    const kind = kindOf(run(binding, host, { s: { method: 'GET', path: '/slow' } }));
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(await kind).toBe('request');
  });

  it.each([
    ['a cross-origin own path', { request: { method: 'GET', path: '//other/x' }, transform: 'response' } as Binding, {}],
    ['a method other than GET or POST', { request: { method: 'PUT' as 'GET', path: '/x' }, transform: 'response' } as Binding, {}],
    ['a cross-origin shared path', { source: 'far', transform: 'response' } as Binding, {}],
    ['an unknown source', { source: 'nope', transform: 'response' } as Binding, {}],
    ['a variable the host does not give', { request: { method: 'GET', path: '/x', variables: { team: 'team' } }, transform: 'response' } as Binding, {}],
    ['a transform that fails on the answer', { request: { method: 'GET', path: '/ok' }, transform: 'response.missing.deeper' } as Binding, {}],
  ])('does not count %s', async (_name, binding, values) => {
    const { host } = hostOf({ '/ok': {} });
    expect(await kindOf(run(binding, host, { far: { method: 'GET', path: '//other/x' } }, () => true, values))).toBe('cell');
  });

  it('forgets a failed shared answer only: the next read sends it again once, a good or pending answer is kept', async () => {
    let fail = true;
    let calls = 0;
    let release: () => void = () => undefined;
    const host: DashboardHost = {
      loadFile: async () => ({ types: [], instances: [] }),
      request: async (request) => {
        calls += 1;
        if (request.path === '/slow') await new Promise<void>((resolve) => (release = resolve));
        if (request.path === '/s' && fail) throw new Error('503');
        return { ok: request.path };
      },
    };
    const shared = new SharedRequests({ s: { method: 'GET', path: '/s' }, good: { method: 'GET', path: '/good' }, slow: { method: 'GET', path: '/slow' } }, host, ORIGIN);
    await expect(shared.get('s')).rejects.toThrow('503');
    await shared.get('good');
    const slow = shared.get('slow');
    expect(calls).toBe(3);
    fail = false;
    for (const name of ['s', 'good', 'slow', 'unknown']) shared.forgetFailure(name);
    // Two readers after the retry share one new request.
    expect(await Promise.all([shared.get('s'), shared.get('s')])).toEqual([{ ok: '/s' }, { ok: '/s' }]);
    await shared.get('good');
    expect(shared.get('slow')).toBe(slow);
    expect(calls).toBe(4);
    release();
    await slow;
  });

  it('forgets the failed answer of the given variable values only: a retry of 7d sends one 7d request and keeps 30d held', async () => {
    const sent: string[] = [];
    const host: DashboardHost = {
      loadFile: async () => ({ types: [], instances: [] }),
      request: async (request) => {
        sent.push(request.path);
        throw new Error('503');
      },
    };
    const shared = new SharedRequests({ ci: { method: 'GET', path: '/ci', variables: { period: 'period' } } }, host, ORIGIN);
    await expect(shared.get('ci', { period: '7d' })).rejects.toThrow('503');
    await expect(shared.get('ci', { period: '30d' })).rejects.toThrow('503');
    expect(sent).toEqual(['/ci?period=7d', '/ci?period=30d']);
    shared.forgetFailure('ci', { period: '7d' });
    await expect(Promise.all([shared.get('ci', { period: '7d' }), shared.get('ci', { period: '7d' })])).rejects.toThrow('503');
    // The 30d failure is still held: reading it sends nothing.
    await expect(shared.get('ci', { period: '30d' })).rejects.toThrow('503');
    expect(sent).toEqual(['/ci?period=7d', '/ci?period=30d', '/ci?period=7d']);
  });
});

// A rejection the host gives with no usable toString (Object.create(null)) must not break the failure itself:
// the cell gets the same failed request a rejection with an Error gives, with a readable text.
describe('a rejection with no usable toString', () => {
  /** A host whose request for every path rejects with the given value. */
  const rejecting = (rejection: unknown): DashboardHost => ({
    loadFile: async () => ({ types: [], instances: [] }),
    request: async () => {
      throw rejection;
    },
  });
  const failureOf = async (pending: Promise<unknown>) => {
    const error = await pending.then(() => undefined, (failure: unknown) => failure);
    return {
      kind: error instanceof CellFailure ? error.kind : 'not a cell failure',
      text: error instanceof Error ? error.message : 'no text',
      retryable: error instanceof RequestFailed,
    };
  };
  const requests = { s: { method: 'GET', path: '/x' } } as Record<string, DashboardRequest>;

  it.each([
    ['an own request', { request: { method: 'GET', path: '/x' }, transform: 'response' } as Binding],
    ['a shared request', { source: 's', transform: 'response' } as Binding],
  ])('gives %s rejected with a value that has no text the failure any rejected request gives', async (_name, binding) => {
    const plain = await failureOf(run(binding, rejecting(new Error('503')), requests));
    expect(plain).toEqual({ kind: 'request', text: expect.stringContaining('failed: 503'), retryable: true });
    const silent = await failureOf(run(binding, rejecting(Object.create(null)), requests));
    expect(silent).toEqual({ kind: 'request', text: expect.stringContaining('failed: a value that cannot be shown'), retryable: true });
  });
});

describe('requests built from the host variable values', () => {
  const PERIOD = { period: 'a&b=c#d e' };
  const own = (request: DashboardRequest): Binding => ({ request, transform: 'response' });

  it('appends an encoded GET value after the query already in the path, and sends no variables field', async () => {
    const { host, sent } = hostOf({ '/n?team=web&period=a%26b%3Dc%23d+e': { v: 1 } });
    const result = await run(own({ method: 'GET', path: '/n?team=web', variables: { period: 'period' } }), host, {}, undefined, PERIOD);
    expect(result).toEqual({ dropped: false, data: { v: 1 } });
    expect(sent).toEqual([{ method: 'GET', path: '/n?team=web&period=a%26b%3Dc%23d+e' }]);
    expect(new URLSearchParams(sent[0].path.split('?')[1]).get('period')).toBe('a&b=c#d e');
  });

  it('puts a number or a boolean into the query as its text and into a POST body as given', async () => {
    const { host, sent } = hostOf({ '/n?days=7&open=true': {}, '/p': {} });
    const values = { days: 7, open: true };
    await run(own({ method: 'GET', path: '/n', variables: { days: 'days', open: 'open' } }), host, {}, undefined, values);
    await run(own({ method: 'POST', path: '/p', variables: { days: 'days', open: 'open' } }), host, {}, undefined, values);
    expect(sent).toEqual([
      { method: 'GET', path: '/n?days=7&open=true' },
      { method: 'POST', path: '/p', body: { days: 7, open: true } },
    ]);
  });

  it.each([
    ['NaN', Number.NaN],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['an object', { days: 7 }],
    ['an array', ['7d']],
    ['null', null],
    ['undefined', undefined],
  ])('fails the cell for a value that is %s, naming the variable and not the value, before anything is sent', async (_name, value) => {
    const { host, sent } = hostOf({});
    const values = { period: value } as unknown as VariableValues;
    await expect(run(own({ method: 'GET', path: '/n', variables: { period: 'period' } }), host, {}, undefined, values)).rejects.toThrow(
      new CellFailure('request GET /n: the value of the variable period is not a string, a finite number or a boolean', 'request_refused'),
    );
    expect(sent).toEqual([]);
  });

  it('sets a POST value as a top-level body field, an absent body counting as {}', async () => {
    const { host, sent } = hostOf({ '/p': {} });
    await run(own({ method: 'POST', path: '/p', body: { team: 'web' }, variables: { period: 'period' } }), host, {}, undefined, PERIOD);
    await run(own({ method: 'POST', path: '/p', variables: { period: 'period' } }), host, {}, undefined, PERIOD);
    expect(sent).toEqual([
      { method: 'POST', path: '/p', body: { team: 'web', period: 'a&b=c#d e' } },
      { method: 'POST', path: '/p', body: { period: 'a&b=c#d e' } },
    ]);
  });

  it.each([
    ['a key already in the path\'s query', { method: 'GET', path: '/n?period=7d', variables: { period: 'period' } }, 'request GET /n?period=7d: key period is already set'],
    ['a key already in the body', { method: 'POST', path: '/p', body: { period: '7d' }, variables: { period: 'period' } }, 'request POST /p: key period is already set'],
    ['a POST body that is not an object', { method: 'POST', path: '/p', body: [1], variables: { period: 'period' } }, 'request POST /p: the body is not an object'],
    ['a variable the host does not give', { method: 'GET', path: '/n', variables: { team: 'team' } }, 'request GET /n: the host gives no value for the variable team'],
  ] as [string, DashboardRequest, string][])('fails the cell for %s, before anything is sent', async (_name, request, reason) => {
    const { host, sent } = hostOf({});
    await expect(run(own(request), host, {}, undefined, PERIOD)).rejects.toThrow(reason);
    await expect(run(own(request), host, {}, undefined, PERIOD)).rejects.toBeInstanceOf(CellFailure);
    expect(sent).toHaveLength(0);
  });

  it('keeps a fragment of a GET path after the appended value', async () => {
    const { host, sent } = hostOf({ '/n?team=web&period=7d#top': {} });
    await run(own({ method: 'GET', path: '/n?team=web#top', variables: { period: 'period' } }), host, {}, undefined, { period: '7d' });
    expect(sent.map((request) => request.path)).toEqual(['/n?team=web&period=7d#top']);
  });

  it('encodes a control character in a value, so the built path passes the path check', async () => {
    const { host, sent } = hostOf({ '/n?period=a%01b': {} });
    await expect(run(own({ method: 'GET', path: '/n', variables: { period: 'period' } }), host, {}, undefined, { period: 'a\u0001b' })).resolves.toBeDefined();
    expect(sent.map((request) => request.path)).toEqual(['/n?period=a%01b']);
  });

  it('fails a cross-origin path that names a variable, before anything is sent', async () => {
    const { host, sent } = hostOf({});
    await expect(run(own({ method: 'GET', path: '//other/x', variables: { period: 'period' } }), host, {}, undefined, PERIOD)).rejects.toThrow(/not a same-origin path/);
    expect(sent).toHaveLength(0);
  });

  it.each([
    ['a null request', { request: null, transform: 'response' }],
    ['variables that are not an object', { request: { method: 'GET', path: '/n', variables: 'period' }, transform: 'response' }],
    ['a variable name that is not a string', { request: { method: 'GET', path: '/n', variables: { period: 7 } }, transform: 'response' }],
    // The shared request named "7" names a variable: only the string check keeps the number 7 from reading it.
    ['a source that is not a string', { source: 7, transform: 'response' }],
  ])('reads no variables from a binding with %s', (_name, binding) => {
    const shared = new SharedRequests({ 7: { method: 'GET', path: '/s', variables: { period: 'period' } } }, hostOf({}).host, ORIGIN);
    expect(variablesOfBinding(binding as unknown as Binding, shared)).toEqual([]);
  });

  it('sends a shared request once per built request, and again for a new value', async () => {
    const { host, sent } = hostOf({ '/s?period=7d': { v: 7 }, '/s?period=30d': { v: 30 } });
    const shared = new SharedRequests({ s: { method: 'GET', path: '/s', variables: { period: 'period' } } }, host, ORIGIN);
    const read = (period: string) => runBinding({ binding: { source: 's', transform: 'response.v' }, host, shared, origin: ORIGIN, values: { period }, isLive: () => true });
    expect(await Promise.all([read('7d'), read('7d')])).toEqual([{ dropped: false, data: 7 }, { dropped: false, data: 7 }]);
    expect(await read('30d')).toEqual({ dropped: false, data: 30 });
    expect(await read('7d')).toEqual({ dropped: false, data: 7 });
    expect(sent.map((request) => request.path)).toEqual(['/s?period=7d', '/s?period=30d']);
  });
});

describe('fetchHost', () => {
  const respond = (body: BodyInit | null, init: ResponseInit & { url?: string; type?: ResponseType } = {}) =>
    vi.stubGlobal('fetch', vi.fn(async () => Object.defineProperties(new Response(body, init), { url: { value: init.url ?? `${ORIGIN}/x` }, type: { value: init.type ?? 'basic' } })));
  const request = (method: 'GET' | 'POST' = 'GET') => fetchHost({ fileUrl: '/file.json', origin: ORIGIN }).request({ method, path: '/x', ...(method === 'POST' ? { body: { a: 1 } } : {}) }, new AbortController().signal);

  it('accepts a body of exactly 1 MiB and fails one byte more', async () => {
    const json = (size: number) => `"${'a'.repeat(size - 2)}"`;
    respond(json(RESPONSE_SIZE_CAP));
    await expect(request()).resolves.toHaveLength(RESPONSE_SIZE_CAP - 2);
    respond(json(RESPONSE_SIZE_CAP + 1));
    await expect(request()).rejects.toThrow(/over the 1 MiB cap/);
  });

  it.each([
    ['a non-2xx status', () => respond('{}', { status: 403 }), /answered 403/],
    ['an empty body', () => respond(''), /valid JSON/],
    ['a body that is not JSON', () => respond('<html>'), /valid JSON/],
    ['a redirect, opaque as a browser gives it', () => respond(null, { status: 200, type: 'opaqueredirect' }), /^\/x redirected$/],
    ['a redirect with its 3xx status', () => respond(null, { status: 302 }), /^\/x redirected$/],
    ['an answer from another origin', () => respond('{}', { url: 'https://other.example/x' }), /answered from another origin/],
  ])('fails %s', async (_name, arrange, reason) => {
    arrange();
    await expect(request()).rejects.toThrow(reason);
  });

  it('loads the served file from any URL, a CDN included, and applies the binding rules only to data requests', async () => {
    respond('{"types": [], "instances": []}', { url: 'https://cdn.example.com/f.json' });
    await expect(fetchHost({ fileUrl: 'https://cdn.example.com/f.json', origin: ORIGIN }).loadFile(new AbortController().signal)).resolves.toEqual({ types: [], instances: [] });
    await expect(fetchHost({ fileUrl: '/f.json', origin: ORIGIN }).request({ method: 'GET', path: 'https://cdn.example.com/x' }, new AbortController().signal)).rejects.toThrow(/not a same-origin path/);
  });

  it('answers the file followed by the parts of the served widget list, the list read against the file\'s address', async () => {
    const answers: Record<string, unknown> = {
      'https://cdn.example.com/served/file.json': { types: [{ $id: 'file-type' }], instances: [{ id: 'file-instance' }] },
      'https://cdn.example.com/served/widgets.json': ['parts/grid.json'],
      'https://cdn.example.com/served/parts/grid.json': { types: [{ $id: 'part-type' }], instances: [{ id: 'part-instance' }] },
    };
    const fetched: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (fetched.push(String(input)), new Response(JSON.stringify(answers[String(input)]), { status: 200 }))));
    const file = await fetchHost({ fileUrl: 'https://cdn.example.com/served/file.json', widgetList: 'widgets.json', origin: ORIGIN }).loadFile(new AbortController().signal);
    expect(fetched).toEqual(['https://cdn.example.com/served/file.json', 'https://cdn.example.com/served/widgets.json', 'https://cdn.example.com/served/parts/grid.json']);
    expect(file).toEqual([answers['https://cdn.example.com/served/file.json'], answers['https://cdn.example.com/served/parts/grid.json']]);
  });

  it('appends the parts of the served widget list to a served file that is already a list', async () => {
    const answers: Record<string, unknown> = {
      'https://cdn.example.com/served/file.json': [{ types: [{ $id: 'file-type' }], instances: [] }, { types: [], instances: [{ id: 'own-part' }] }],
      'https://cdn.example.com/served/widgets.json': ['parts/grid.json'],
      'https://cdn.example.com/served/parts/grid.json': { types: [{ $id: 'part-type' }], instances: [{ id: 'part-instance' }] },
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(answers[String(input)]), { status: 200 })));
    const file = await fetchHost({ fileUrl: 'https://cdn.example.com/served/file.json', widgetList: 'widgets.json', origin: ORIGIN }).loadFile(new AbortController().signal);
    expect(file).toEqual([...(answers['https://cdn.example.com/served/file.json'] as unknown[]), answers['https://cdn.example.com/served/parts/grid.json']]);
  });

  it('returns a served file that is not {types, instances} unchanged and reads no list', async () => {
    respond('"not a file"');
    await expect(fetchHost({ fileUrl: '/f.json', widgetList: '/widgets.json', origin: ORIGIN }).loadFile(new AbortController().signal)).resolves.toBe('not a file');
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['answers 500', () => respond('{}', { status: 500, url: `${ORIGIN}/n` }), '/n answered 500'],
    ['answers no valid JSON', () => respond('<html>', { url: `${ORIGIN}/n` }), '/n did not answer valid JSON'],
    ['answers over the cap', () => respond(`"${'a'.repeat(RESPONSE_SIZE_CAP)}"`, { url: `${ORIGIN}/n` }), '/n answered more than'],
    // The redirect answer is opaque, its target unread: the line quotes the requested path without its query, so it names no value.
    ['answers a redirect', () => respond(null, { status: 200, type: 'opaqueredirect', url: `${ORIGIN}/n?team=web&period=value-of-period` }), '/n redirected'],
  ])('keeps a host value out of the cell failure when the default host %s, for an own and a shared request and a POST', async (_name, arrange, reason) => {
    arrange();
    const host = fetchHost({ fileUrl: '/file.json', origin: ORIGIN });
    const values = { period: 'value-of-period' };
    const requests: Record<string, DashboardRequest> = { s: { method: 'GET', path: '/n?team=web', variables: { period: 'period' } } };
    const failures = await Promise.all(
      [
        { request: { method: 'GET', path: '/n?team=web', variables: { period: 'period' } }, transform: 'response' } as Binding,
        { source: 's', transform: 'response' } as Binding,
        { request: { method: 'POST', path: '/n', variables: { period: 'period' } }, transform: 'response' } as Binding,
      ].map((binding) => run(binding, host, requests, undefined, values).then(() => 'resolved', (error: unknown) => String(error))),
    );
    expect(failures).toEqual([
      expect.stringContaining(`request GET /n?team=web failed: ${reason}`),
      expect.stringContaining(`shared request s failed: ${reason}`),
      expect.stringContaining(`request POST /n failed: ${reason}`),
    ]);
    expect(failures.some((failure) => failure.includes('value-of-period'))).toBe(false);
  });

  it('does not follow a redirect on a data request, and leaves the served file request to the default', async () => {
    respond('{"types": [], "instances": []}');
    await request();
    await fetchHost({ fileUrl: '/file.json', origin: ORIGIN }).loadFile(new AbortController().signal);
    const [binding, file] = vi.mocked(fetch).mock.calls.map((call) => call[1]!);
    expect(binding.redirect).toBe('manual');
    expect(file).not.toHaveProperty('redirect');
  });

  it('fails only the cell whose request answers a redirect, quoting its path without the query', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
      String(input).startsWith(`${ORIGIN}/n?`)
        ? Object.defineProperties(new Response(null, { status: 200 }), { type: { value: 'opaqueredirect' }, url: { value: String(input) } })
        : Object.defineProperty(new Response('{"v": 1}'), 'url', { value: String(input) })));
    const host = fetchHost({ fileUrl: '/file.json', origin: ORIGIN });
    const values = { period: 'value-of-period' };
    const redirected = await run({ request: { method: 'GET', path: '/n', variables: { period: 'period' } }, transform: 'response' }, host, {}, undefined, values).then(() => 'resolved', (error: unknown) => String(error));
    expect(redirected).toContain('request GET /n failed: /n redirected');
    expect(redirected).not.toContain('value-of-period');
    await expect(run({ request: { method: 'GET', path: '/m', variables: { period: 'period' } }, transform: 'response.v' }, host, {}, undefined, values)).resolves.toEqual({ dropped: false, data: 1 });
  });

  it('sends a POST body as JSON', async () => {
    respond('{}');
    await request('POST');
    const init = vi.mocked(fetch).mock.calls[0][1]!;
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
  });

  it('keeps a fetch rejection with no usable toString from breaking the network failure line', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw Object.create(null);
    }));
    await expect(request()).rejects.toThrow(/network error: a value that cannot be shown/);
  });
});

describe('deterministic ids', () => {
  it('computes RFC 9562 UUIDv5', () => {
    // The DNS namespace example: uuid5(NAMESPACE_DNS, 'python.org').
    expect(uuidv5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });

  it('gives one id per widget and role, the same on every load and in any letter case', () => {
    const widget = 'gts.frontx.dashboard.widget.widget.v1~frontx.dashboard.widget.markdown_card.v1~0c9e4b72-3d1a-4f6e-8b25-91a7c4e0d6f3';
    expect(extensionIdOf(widget, 'cell', 'e')).toBe(extensionIdOf(widget.toUpperCase(), 'cell', 'E'));
    expect(extensionIdOf(widget, 'cell', 'e')).not.toBe(extensionIdOf(widget, 'larger_view', 'e'));
    expect(stampIdOf('t~', widget.toUpperCase(), 'cell')).toBe(stampIdOf('t~', widget, 'cell'));
    expect(stampIdOf('t~', widget, 'cell')).not.toBe(stampIdOf('t~', widget, 'larger_view'));
    expect(stampIdOf('t~', widget, 'cell')).toMatch(/^t~[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('keeps slot zero as today and adds a positive slot number to the name', () => {
    const widget = 'gts.frontx.dashboard.widget.widget.v1~frontx.dashboard.widget.markdown_card.v1~0c9e4b72-3d1a-4f6e-8b25-91a7c4e0d6f3';
    const zero = extensionIdOf(widget, 'cell', 'e');
    const one = extensionIdOf(widget, 'cell', 'e', 1);
    expect(extensionIdOf(widget, 'cell', 'e', 0)).toBe(zero);
    expect(one).not.toBe(zero);
    expect(one).toBe(zero.replace(uuidv5(`${widget.toLowerCase()}|cell|e`), uuidv5(`${widget.toLowerCase()}|cell|e|1`)));
    expect(extensionIdOf(widget.toUpperCase(), 'cell', 'E', 1)).toBe(one);
    expect(extensionIdOf(widget, 'larger_view', 'e', 1)).not.toBe(one);
    expect(extensionIdOf(widget, 'cell', 'e', 2)).not.toBe(one);
  });
});
