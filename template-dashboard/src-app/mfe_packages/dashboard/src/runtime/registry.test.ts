import { GtsPlugin } from '@gears-frontx/gts-plugin';
import { MfeHandlerMF, type MfeEntryLifecycle, type MfeEntryMF } from '@gears-frontx/mfes';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { IN_BUNDLE_PARTS } from '@gears-frontx/frontx-dashboard-widgets/testing';
import { ENTRY_MF_TYPE_ID } from '../contract';
import { registerBundle } from './register';
import { WidgetEntryHandler } from './registry';

/*
 * The entry handler of the widgets domain: an entry listed in `entries` loads
 * from its factory, any other entry loads from its bundle's origin, and a
 * bundle served from outside the allowed origins fails the cell before the
 * FrontX MF handler ever fetches it.
 */

interface ManifestInstance {
  id: string;
  metaData: { publicPath: string };
  [key: string]: unknown;
}

/** The manifest instance the widgets package serves for one catalog bundle, as a product would. */
const manifestOf = (widget: string): ManifestInstance => {
  const found = IN_BUNDLE_PARTS.instances.find((instance) => String(instance.id).endsWith(`frontx.dashboard.widgets.${widget}.v1`));
  if (!found) throw new Error(`no manifest of ${widget} in IN_BUNDLE_PARTS`);
  return found as ManifestInstance;
};

/** The entry instance the widgets package serves for one catalog bundle: a pure entity, bound to its manifest by the manifest's `exposes`. */
const entryOf = (widget: string): MfeEntryMF =>
  IN_BUNDLE_PARTS.instances.find((instance) => String(instance.id) === `${ENTRY_MF_TYPE_ID}frontx.dashboard.mfe.${widget}.v1`) as unknown as MfeEntryMF;

/** The manifest with the `exposes` record of the metric_card bundle changed. */
const withExpose = (manifest: ManifestInstance, change: Record<string, unknown>): ManifestInstance => {
  const exposes = manifest.exposes as Record<string, Record<string, unknown>>;
  return { ...manifest, exposes: { './metric_card': { ...exposes['./metric_card'], ...change } } };
};

const stubLifecycle = (): MfeEntryLifecycle => ({ mount() {}, unmount() {} });

/** A type system holding the manifest instance, as the root's registry does for the served file. */
function typesWith(manifest: ManifestInstance) {
  const types = new GtsPlugin({ isolated: true });
  registerBundle(types);
  // The manifest lists its entries by reference, so each entry registers first.
  for (const record of Object.values(manifest.exposes as Record<string, { entries: string[] }>)) {
    for (const id of record.entries) types.register(IN_BUNDLE_PARTS.instances.find((instance) => instance.id === id) as { id: string });
  }
  types.register(manifest);
  return types;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('WidgetEntryHandler', () => {
  it('loads an entry listed in entries from its factory and never asks the MF handler', async () => {
    const load = vi.spyOn(MfeHandlerMF.prototype, 'load');
    const lifecycle = stubLifecycle();
    const create = vi.fn(() => lifecycle);
    const entry = entryOf('metric_card');
    const handler = new WidgetEntryHandler({ [entry.id]: create }, new Set(['https://bundles.example.com']));
    await expect(handler.load(entry, 'ext-1')).resolves.toBe(lifecycle);
    expect(create).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
  });

  it('rejects an entry whose bundle is served from an origin outside the allowed bundle origins', async () => {
    const load = vi.spyOn(MfeHandlerMF.prototype, 'load');
    const manifest = manifestOf('metric_card');
    const handler = new WidgetEntryHandler({}, new Set(['https://bundles.example.com']));
    handler.attachTypeSystem(typesWith(manifest));
    const entry = entryOf('metric_card');
    await expect(handler.load(entry, 'ext-2')).rejects.toThrow(manifest.metaData.publicPath);
    await expect(handler.load(entry, 'ext-2')).rejects.toThrow(/outside the allowed bundle origins \(https:\/\/bundles\.example\.com\)/);
    expect(load).not.toHaveBeenCalled();
  });

  it.each([
    ['the shared base', (manifest: ManifestInstance) => ({ ...manifest, metaData: { ...manifest.metaData, sharedBase: 'https://evil.example.com/shared/' } })],
    ['a unit of the unit table', (manifest: ManifestInstance) => ({ ...manifest, units: [{ location: '//evil.example.com/unit.js', contentHash: '0'.repeat(64), answers: [], imports: [] }] })],
    ['the key of a list', (manifest: ManifestInstance) => ({ ...manifest, units: [], lists: { 'https://evil.example.com/lazy.js': { units: [], ownChunks: [] } } })],
    ['an own chunk of a list', (manifest: ManifestInstance) => ({ ...manifest, units: [], lists: { './metric_card': { units: [], ownChunks: ['//evil.example.com/own.js'] } } })],
    ['the entry module', (manifest: ManifestInstance) => withExpose(manifest, { module: 'https://evil.example.com/x.js' })],
    ['a stylesheet', (manifest: ManifestInstance) => withExpose(manifest, { css: ['//evil.example.com/x.css'] })],
  ])('rejects a bundle on an allowed origin whose %s is addressed on another origin', async (_name, manifestWith) => {
    const load = vi.spyOn(MfeHandlerMF.prototype, 'load');
    const handler = new WidgetEntryHandler({}, new Set([globalThis.location.origin]));
    const manifest = manifestWith(manifestOf('metric_card'));
    handler.attachTypeSystem(typesWith(manifest));
    const entry = entryOf('metric_card');
    await expect(handler.load(entry, 'ext-3')).rejects.toThrow(/evil\.example\.com.*outside the allowed bundle origins/);
    expect(load).not.toHaveBeenCalled();
  });

  it('loads an entry from an allowed bundle origin with the same entry and extension id', async () => {
    const lifecycle = stubLifecycle();
    const load = vi.spyOn(MfeHandlerMF.prototype, 'load').mockResolvedValue(lifecycle);
    const manifest = manifestOf('metric_card');
    const handler = new WidgetEntryHandler({}, new Set([globalThis.location.origin]));
    handler.attachTypeSystem(typesWith(manifest));
    const entry = entryOf('metric_card');
    const extensionId = 'gts.frontx.mfes.ext.extension.v1~frontx.dashboard.mfe.widget_ext.v1~0aa9a44b-6e37-4d0e-9b2f-2f5a8f9d1c01';
    await expect(handler.load(entry, extensionId)).resolves.toBe(lifecycle);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(entry, expect.stringMatching(/#root-[a-z0-9]+$/));
    expect(String(load.mock.calls[0][1]).startsWith(`${extensionId}#root-`)).toBe(true);
  });

  it.each([
    ['no manifest registered', undefined],
    ['the unresolved "auto" publicPath', 'auto'],
    ['an empty publicPath', ''],
  ])('rejects an entry with %s before the MF handler is asked', async (_name, publicPath) => {
    const load = vi.spyOn(MfeHandlerMF.prototype, 'load');
    const handler = new WidgetEntryHandler({}, new Set([globalThis.location.origin]));
    const manifest = manifestOf('metric_card');
    if (publicPath !== undefined) handler.attachTypeSystem(typesWith({ ...manifest, metaData: { ...manifest.metaData, publicPath } }));
    else handler.attachTypeSystem(new GtsPlugin({ isolated: true }));
    await expect(handler.load(entryOf('metric_card'), 'ext-4')).rejects.toThrow(/has no bundle address/);
    expect(load).not.toHaveBeenCalled();
  });

  it('never counts a data: address as allowed, even when a "null" origin is in the set', async () => {
    const load = vi.spyOn(MfeHandlerMF.prototype, 'load');
    const handler = new WidgetEntryHandler({}, new Set([globalThis.location.origin, 'null']));
    const manifest = withExpose(manifestOf('metric_card'), { css: ['data:text/css,*{}'] });
    handler.attachTypeSystem(typesWith(manifest));
    const entry = entryOf('metric_card');
    await expect(handler.load(entry, 'ext-6')).rejects.toThrow(/names data:text\/css/);
    expect(load).not.toHaveBeenCalled();
  });

  it('gives each root its own load key for the same extension, and the same key within one root', async () => {
    const load = vi.spyOn(MfeHandlerMF.prototype, 'load').mockResolvedValue(stubLifecycle());
    const manifest = manifestOf('metric_card');
    const entry = entryOf('metric_card');
    const first = new WidgetEntryHandler({}, new Set([globalThis.location.origin]));
    const second = new WidgetEntryHandler({}, new Set([globalThis.location.origin]));
    first.attachTypeSystem(typesWith(manifest));
    second.attachTypeSystem(typesWith(manifest));
    await first.load(entry, 'ext-7');
    await first.load(entry, 'ext-7');
    await second.load(entry, 'ext-7');
    const keys = load.mock.calls.map(([, key]) => key);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys.every((key) => key.startsWith('ext-7#root-'))).toBe(true);
  });
});
