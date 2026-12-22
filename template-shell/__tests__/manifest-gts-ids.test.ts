/**
 * Tests for the readings of a manifest's GTS ids (`scripts/lib/manifest-gts-ids.ts`). In the
 * one the publish step and `npm run new:screen` share, the source `mfe.json` and the
 * enriched build manifest give the same ids and each id keeps the field it stands in. Both
 * it and the instance references only `new:screen` reads take JSON of any other shape
 * without a throw.
 */

import { describe, expect, it } from 'vitest';

import { collectGtsIds, collectInstanceReferences } from '../scripts/lib/manifest-gts-ids';

const MANIFEST = 'gts.frontx.mfes.mfe.mf_manifest.v1~acme.app.mfe.files_manifest.v1';
const ENTRY = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~acme.app.mfe.files.v1';
const EXTENSION = 'gts.frontx.mfes.ext.extension.v1~acme.app.screens.files.v1';
const DOMAIN = 'gts.frontx.mfes.ext.domain.v1~acme.app.areas.side.v1';

const collections = {
  domains: [
    {
      id: DOMAIN,
      sharedProperties: ['shared-0', 'shared-1'],
      actions: ['action-0'],
      extensionsActions: ['extensions-action-0'],
      lifecycleStages: ['stage-0'],
      extensionsLifecycleStages: ['extensions-stage-0'],
    },
    { sharedProperties: null },
  ],
  entries: [
    {
      id: ENTRY,
      requiredProperties: ['required-0'],
      optionalProperties: ['optional-0'],
      actions: ['entry-action-0', 7],
      domainActions: ['domain-action-0'],
    },
    { actions: [] },
  ],
  extensions: [
    { id: EXTENSION, domain: DOMAIN, entry: ENTRY, presentation: { label: MANIFEST } },
    { id: 5, domain: null },
  ],
};

const enriched = {
  manifest: {
    id: MANIFEST,
    exposes: { './lifecycle': { entries: [ENTRY, null], module: 'lifecycle.js' }, './bare': { module: 'bare.js' } },
  },
  ...collections,
};

const source = {
  manifest: { id: MANIFEST },
  exposes: { './lifecycle': [ENTRY, null] },
  ...collections,
};

describe('collectGtsIds', () => {
  it('lists every id field of an enriched manifest in order, a missing or non-string id included', () => {
    expect(collectGtsIds(enriched).map(({ field, id }) => [field, id])).toEqual([
      ['manifest.id', MANIFEST],
      ['manifest.exposes[./lifecycle].entries[0]', ENTRY],
      ['manifest.exposes[./lifecycle].entries[1]', null],
      ['domains[0].id', DOMAIN],
      ['domains[0].sharedProperties[0]', 'shared-0'],
      ['domains[0].sharedProperties[1]', 'shared-1'],
      ['domains[0].actions[0]', 'action-0'],
      ['domains[0].extensionsActions[0]', 'extensions-action-0'],
      ['domains[0].lifecycleStages[0]', 'stage-0'],
      ['domains[0].extensionsLifecycleStages[0]', 'extensions-stage-0'],
      ['domains[1].id', undefined],
      ['entries[0].id', ENTRY],
      ['entries[0].requiredProperties[0]', 'required-0'],
      ['entries[0].optionalProperties[0]', 'optional-0'],
      ['entries[0].actions[0]', 'entry-action-0'],
      ['entries[0].actions[1]', 7],
      ['entries[0].domainActions[0]', 'domain-action-0'],
      ['entries[1].id', undefined],
      ['extensions[0].id', EXTENSION],
      ['extensions[0].domain', DOMAIN],
      ['extensions[0].entry', ENTRY],
      ['extensions[1].id', 5],
      ['extensions[1].domain', null],
      ['extensions[1].entry', undefined],
    ]);
  });

  it('gives the same ids for the source mfe.json, whose exposes stand at the top level', () => {
    const ids = collectGtsIds(source);

    expect(ids.map(({ id }) => id)).toEqual(collectGtsIds(enriched).map(({ id }) => id));
    expect(ids[1]).toEqual({ field: 'exposes[./lifecycle][0]', id: ENTRY });
  });

  const shapes: unknown[] = [
    null,
    5,
    'text',
    [],
    {},
    { manifest: null, exposes: null, domains: null, entries: null, extensions: null },
    { manifest: 'text', exposes: 'text', domains: 'text', entries: 5, extensions: {} },
    { manifest: { exposes: { a: null, b: 'text', c: [ENTRY] } } },
    { exposes: { a: null, b: ENTRY } },
    { domains: [null, 5], entries: [null, 'text', []], extensions: [null, true] },
    { entries: [{ actions: ENTRY, requiredProperties: { 0: ENTRY } }] },
  ];
  for (const shape of shapes) {
    it(`reads no string id and does not throw on ${JSON.stringify(shape)}`, () => {
      expect(collectGtsIds(shape).filter(({ id }) => typeof id === 'string')).toEqual([]);
    });
  }
});

describe('collectInstanceReferences', () => {
  const chain = (target: unknown, rest: object = {}) => ({ action: { type: 'type', target }, ...rest });

  it('lists the instances that hooks and schemas refer to, each with its field, and no type', () => {
    const references = collectInstanceReferences({
      domains: [
        { extensionsTypeId: 'type', lifecycle: [{ stage: 'stage-0', actions_chain: chain('domain-target') }] },
      ],
      extensions: [
        {
          lifecycle: [
            {
              stage: 'stage-1',
              actions_chain: chain('target', {
                next: chain('next', { fallback: chain('next-fallback') }),
                fallback: { action: { target: 'fallback', payload: { subject: 'subject', other: 'other' } } },
              }),
            },
          ],
        },
      ],
      schemas: [
        { $id: 'type', properties: { target: { 'x-gts-instance-ref': 'fixed' }, type: { 'x-gts-type-ref': 'type' } } },
      ],
    });

    expect(Object.fromEntries(references.map(({ field, id }) => [id, field]))).toEqual({
      'stage-0': 'domains[0].lifecycle[0].stage',
      'domain-target': 'domains[0].lifecycle[0].actions_chain.action.target',
      'stage-1': 'extensions[0].lifecycle[0].stage',
      target: 'extensions[0].lifecycle[0].actions_chain.action.target',
      next: 'extensions[0].lifecycle[0].actions_chain.next.action.target',
      'next-fallback': 'extensions[0].lifecycle[0].actions_chain.next.fallback.action.target',
      fallback: 'extensions[0].lifecycle[0].actions_chain.fallback.action.target',
      subject: 'extensions[0].lifecycle[0].actions_chain.fallback.action.payload.subject',
      fixed: 'schemas[0].properties.target.x-gts-instance-ref',
    });
    expect(references).toHaveLength(9);
  });

  // Built as text: a depth JSON.parse reads and a recursive walk does not.
  it('reads the last action of a chain and the last reference of a schema at any depth', () => {
    const depth = 200_000;
    const nested = (key: string, last: string) => `{"${key}":`.repeat(depth) + last + '}'.repeat(depth);
    const manifest: unknown = JSON.parse(
      `{"extensions":[{"lifecycle":[{"actions_chain":${nested('next', '{"action":{"target":"deep"}}')}}]}],` +
        `"schemas":[${nested('not', '{"x-gts-instance-ref":"deep-schema"}')}]}`
    );

    const references = collectInstanceReferences(manifest);
    expect(references.map(({ id }) => id)).toEqual(['deep', 'deep-schema']);
    // Compared as a boolean: a failure would print a path of a megabyte.
    expect(references[0]?.field === `extensions[0].lifecycle[0].actions_chain${'.next'.repeat(depth)}.action.target`).toBe(
      true
    );
    expect(references[1]?.field === `schemas[0]${'.not'.repeat(depth)}.x-gts-instance-ref`).toBe(true);
  });

  const hooks = (lifecycle: unknown) => ({ domains: [{ lifecycle }], extensions: [{ lifecycle }, null, 5] });
  const shapes: unknown[] = [
    null,
    5,
    'text',
    [],
    {},
    { domains: 'text', extensions: {}, schemas: 'text' },
    hooks(null),
    hooks({ stage: 'text' }),
    hooks([null, 5, 'text', {}]),
    hooks([{ stage: 5, actions_chain: 'text' }, { actions_chain: [null] }]),
    hooks([{ actions_chain: { action: null, next: 'text', fallback: [5] } }]),
    hooks([{ actions_chain: { action: { target: {}, payload: 'text' }, next: { action: { payload: { subject: 5 } } } } }]),
    { schemas: { a: [null, { 'x-gts-instance-ref': { type: 'string' } }] } },
  ];
  for (const shape of shapes) {
    it(`reads nothing and does not throw on ${JSON.stringify(shape)}`, () => {
      expect(collectInstanceReferences(shape)).toEqual([]);
    });
  }
});
