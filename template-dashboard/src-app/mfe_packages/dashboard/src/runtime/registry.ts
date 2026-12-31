import {
  ActionHandler,
  ConcurrentMountStrategy,
  ExtensionDomainImplementation,
  ExtensionDomainImplementationFactory,
  MfeHandler,
  MfeHandlerMF,
  TransientRetryErrorsHandlingStrategy,
  createMfeRegistryFactory,
  type ActionPayload,
  type ChildMfeBridge,
  type DomainContext,
  type ExtensionDomain,
  type MfeBridgeFactory,
  type MfeEntryLifecycle,
  type MfeEntryMF,
  type MfManifest,
  type MfeRegistry,
  type MountStrategy,
  type TypeSystemPlugin,
} from '@gears-frontx/mfes';

import { PICK_MARK_ACTION_ID, ENTRY_MF_TYPE_ID, RENDER_WIDGET_ACTION_ID } from '../contract';

/** The manifest type the widget bundles' served manifests are registered under. */
const MANIFEST_TYPE_ID = 'gts.frontx.mfes.mfe.mf_manifest.v1~';
import { WIDGETS_DOMAIN } from '../gts';

/*
 * The registry the dashboard root owns, with the `widgets` domain registered
 * in it (runtime FEATURE "Register the widgets domain"). The domain mounts
 * many extensions at once; each extension's container is a plain element the
 * root places into its cell.
 */

/** What the root observes of a widget's `render_widget` handler: each call from its start to its settle. */
export interface RenderObserver {
  started(extensionId: string): void;
  settled(extensionId: string): void;
}

/** Counts one registered `render_widget` handler call without changing its result or rejection. */
class ObservedActionHandler extends ActionHandler {
  private readonly extensionId: string;
  private readonly inner: ActionHandler;
  private readonly render: RenderObserver;

  constructor(extensionId: string, inner: ActionHandler, render: RenderObserver) {
    super();
    this.extensionId = extensionId;
    this.inner = inner;
    this.render = render;
  }

  handleAction(actionTypeId: string, payload: Record<string, unknown> | undefined): Promise<void> {
    this.render.started(this.extensionId);
    let result: Promise<void>;
    try {
      result = this.inner.handleAction(actionTypeId, payload);
    } catch (error) {
      this.render.settled(this.extensionId);
      throw error;
    }
    return Promise.resolve(result).then(
      (value) => {
        this.render.settled(this.extensionId);
        return value;
      },
      (error) => {
        this.render.settled(this.extensionId);
        throw error;
      },
    );
  }
}

/** A widget entry's lifecycle factory, called once per generated extension so no two extensions share module state. */
export type WidgetEntries = Readonly<Record<string, () => MfeEntryLifecycle>>;

/**
 * Loads each widget entry from its own bundle with the FrontX MF handler
 * (DESIGN §3.3 Widget bundles): the manifest that lists the entry gives the
 * bundle's address, and every generated extension gets its own evaluation of
 * the bundle and of its shared dependencies. A bundle that fails to load or
 * whose lifecycle throws fails only the cells of that extension, at mount.
 *
 * `entries` is for tests only, where no bundle server exists: an entry listed
 * there loads from the product's own bundle instead, with the widget's CSS
 * left in the page rather than in the widget's shadow root.
 */
export class WidgetEntryHandler extends MfeHandler<MfeEntryMF> {
  private readonly mf = new MfeHandlerMF(ENTRY_MF_TYPE_ID, MANIFEST_TYPE_ID, { errorsHandlingStrategy: new TransientRetryErrorsHandlingStrategy() });
  /**
   * The FrontX MF handler keeps loads in a page-wide cache keyed by the id it is given, for the page's life.
   * Generated extension ids are the same in every root that shows a widget, so the key carries this handler's own
   * random token (a counter would repeat across two copies of this module): each root gets its own evaluation of a
   * widget, and a root that shows a widget again reuses its own. Every root adds its own entries, so a product
   * creates its roots once, not per render.
   */
  private readonly scope = globalThis.crypto?.randomUUID?.().replace(/-/g, '') ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  readonly bridgeFactory: MfeBridgeFactory = this.mf.bridgeFactory;
  private readonly entries: WidgetEntries;
  private readonly bundleOrigins: ReadonlySet<string>;
  private readonly render?: RenderObserver;
  /** The wrapped lifecycle and bridge of each original, so a repeated load or mount never piles wrappers up. */
  private readonly lifecycles = new WeakMap<MfeEntryLifecycle, MfeEntryLifecycle>();
  private readonly bridges = new WeakMap<ChildMfeBridge, ChildMfeBridge>();

  constructor(entries: WidgetEntries, bundleOrigins: ReadonlySet<string>, render?: RenderObserver) {
    super(ENTRY_MF_TYPE_ID, 10);
    this.entries = entries;
    this.bundleOrigins = bundleOrigins;
    this.render = render;
  }

  override attachTypeSystem(typeSystem: TypeSystemPlugin): void {
    super.attachTypeSystem(typeSystem);
    this.mf.attachTypeSystem(typeSystem);
  }

  async load(entry: MfeEntryMF, extensionId: string): Promise<MfeEntryLifecycle> {
    const lifecycle = await this.loadEntry(entry, extensionId);
    return this.render ? this.observed(lifecycle) : lifecycle;
  }

  /** Passes the widget a bridge whose `render_widget` registration is observed, keeping the bridge stable per real bridge. */
  private observed(lifecycle: MfeEntryLifecycle): MfeEntryLifecycle {
    const existing = this.lifecycles.get(lifecycle);
    if (existing) return existing;
    const wrapped: MfeEntryLifecycle = {
      mount: (mountContainer, bridge, context) => lifecycle.mount(mountContainer, this.observedBridge(bridge), context),
      unmount: (mountContainer) => lifecycle.unmount(mountContainer),
    } as MfeEntryLifecycle;
    this.lifecycles.set(lifecycle, wrapped);
    return wrapped;
  }

  private observedBridge(bridge: ChildMfeBridge): ChildMfeBridge {
    const existing = this.bridges.get(bridge);
    if (existing) return existing;
    const provider = this.render!;
    const original = bridge.registerActionHandler;
    const register = (actionTypeId: string, handler: ActionHandler) =>
      original.call(bridge, actionTypeId, actionTypeId === RENDER_WIDGET_ACTION_ID ? new ObservedActionHandler(bridge.extensionId, handler, provider) : handler);
    const wrapped = new Proxy(bridge, {
      get: (target, property) => {
        if (property === 'registerActionHandler') {
          const current = Reflect.get(target, property, target);
          return current === original ? register : current;
        }
        const value = Reflect.get(target, property, target);
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    }) as ChildMfeBridge;
    this.bridges.set(bridge, wrapped);
    return wrapped;
  }

  private async loadEntry(entry: MfeEntryMF, extensionId: string): Promise<MfeEntryLifecycle> {
    const create = this.entries[entry.id];
    if (create) return create();
    // The manifest is found by lookup: the registered manifest whose `exposes` records list the entry's id.
    const manifest = this.manifestServing(entry.id);
    const expose = Object.values(manifest?.exposes ?? {}).find((record) => record?.entries?.includes(entry.id));
    const publicPath = manifest?.metaData?.publicPath;
    // Module Federation writes "auto" when a build sets no publicPath; it names no address.
    if (typeof publicPath !== 'string' || !publicPath || publicPath === 'auto') throw new Error(`the bundle of entry ${entry.id} has no bundle address: its manifest is missing or has no publicPath`);
    // Every file the handler fetches resolves against the bundle's base: the base itself, the shared modules (under
    // the shared base, which resolves against the bundle's base, through the manifest's unit table) and the entry's
    // module and stylesheets. The shared base, a unit, a list key, an own chunk or an asset may be written as an
    // absolute address, so each is checked; a relative address cannot leave the origin of what it resolves against.
    const unitTable = manifest as
      | {
          metaData?: { sharedBase?: unknown };
          units?: Array<{ location?: unknown } | undefined>;
          lists?: Record<string, { ownChunks?: unknown } | undefined>;
        }
      | undefined;
    const sharedBase = unitTable?.metaData?.sharedBase;
    const files = [
      ...(sharedBase === undefined ? [] : [sharedBase]),
      ...(unitTable?.units ?? []).map((unit) => unit?.location),
      // A list is keyed by the location of the chunk it belongs to and names the own chunks it reaches.
      ...Object.entries(unitTable?.lists ?? {}).flatMap(([key, list]) => [
        key,
        ...(Array.isArray(list?.ownChunks) ? (list.ownChunks as unknown[]) : []),
      ]),
      expose?.module,
      ...(Array.isArray(expose?.css) ? expose.css : []),
    ];
    let base: URL | undefined;
    try {
      base = new URL(String(publicPath), globalThis.document?.baseURI ?? globalThis.location?.href);
    } catch {
      // Left undefined: the check below fails the cell.
    }
    const outside = (address: unknown) => {
      if (typeof address !== 'string') return true;
      try {
        const url = new URL(address, base);
        return (url.protocol !== 'https:' && url.protocol !== 'http:') || !this.bundleOrigins.has(url.origin);
      } catch {
        return true;
      }
    };
    const allowed = [...this.bundleOrigins].join(', ');
    if (!base || outside(base.href)) throw new Error(`the bundle of entry ${entry.id} is served from ${String(publicPath)}, outside the allowed bundle origins (${allowed})`);
    // findIndex, not find: a missing address (undefined) is a stray as well.
    const stray = files.findIndex(outside);
    if (stray !== -1) throw new Error(`the bundle of entry ${entry.id} names ${String(files[stray])}, outside the allowed bundle origins (${allowed})`);
    return this.mf.load(entry, `${extensionId}#root-${this.scope}`);
  }

  /** The registered manifest that serves an entry, or undefined when none does. */
  private manifestServing(entryId: string): MfManifest | undefined {
    for (const id of this.typeSystem?.query(`${MANIFEST_TYPE_ID}*`) ?? []) {
      const schema = this.typeSystem?.getSchema(id) as MfManifest | undefined;
      const serves = Object.values(schema?.exposes ?? {}).some((record) => Array.isArray(record?.entries) && record.entries.includes(entryId));
      if (serves) return schema;
    }
    return undefined;
  }
}

/** What the root observes of the domain: a physical mount or unmount beginning and ending, a mount settling, and a widget's `pick_mark`. */
export interface DomainEvents {
  /** The domain has begun to mount the extension; throws when no running cell owns its slot; the returned function reports the end. */
  mounting(extensionId: string): () => void;
  /** The domain has begun to unmount the extension; the returned function reports the end. */
  unmounting(extensionId: string): () => void;
  mounted(extensionId: string, error?: unknown): void;
  /** A widget extension sent `pick_mark` to the domain: the payload as it carried it, its `extension` naming the sender. */
  picked(extensionId: string, payload: Record<string, unknown>): void;
}

class WidgetsDomain extends ExtensionDomainImplementation {
  private readonly strategy: ConcurrentMountStrategy;

  constructor(ctx: DomainContext, containers: Map<string, HTMLElement>, events: DomainEvents) {
    super();
    this.strategy = new ConcurrentMountStrategy(ctx.mounter, {
      create: (extensionId) => {
        const container = document.createElement('div');
        container.dataset.widgetExtension = extensionId;
        // The container fills the cell's slot; the widget inside its shadow root fills the container.
        container.style.cssText = 'display:flex;flex-direction:column;flex:1;min-block-size:0;min-inline-size:0';
        containers.set(extensionId, container);
        return container;
      },
      destroy: (extensionId) => {
        containers.get(extensionId)?.remove();
        containers.delete(extensionId);
      },
    });
    ctx.registerHandler(
      ctx.typeSystem.resolveMountExtActionId(),
      ActionHandler.fromFunction(async (_type, payload) => {
        const subject = (payload as ActionPayload).subject;
        const end = events.mounting(subject);
        try {
          try {
            await this.strategy.mount(payload as ActionPayload);
          } catch (error) {
            const reason = error || new Error('the mount rejected without a reason');
            events.mounted(subject, reason);
            throw reason;
          }
          events.mounted(subject);
        } finally {
          end();
        }
      }),
    );
    ctx.registerHandler(
      ctx.typeSystem.resolveUnmountExtActionId(),
      ActionHandler.fromFunction(async (_type, payload) => {
        const end = events.unmounting((payload as ActionPayload).subject);
        try {
          await this.strategy.unmount(payload as ActionPayload);
        } finally {
          end();
        }
      }),
    );
    // A widget's `pick_mark` (widget contract FEATURE, "Host pick of a mark"):
    // the extension names itself in the payload's `extension`, the mirror of
    // the `target` a `render_widget` action names. The runtime hands the
    // handler only the action's payload, so that field is the sender the root
    // reads the cell identity from and checks against the cells it mounted.
    ctx.registerHandler(
      PICK_MARK_ACTION_ID,
      ActionHandler.fromFunction(async (_type, payload) => {
        const extension = (payload as { extension?: unknown } | undefined)?.extension;
        events.picked(typeof extension === 'string' ? extension : '', (payload ?? {}) as Record<string, unknown>);
      }),
    );
  }

  protected getMountStrategies(): MountStrategy[] {
    return [this.strategy];
  }
}

class WidgetsDomainFactory extends ExtensionDomainImplementationFactory {
  private readonly containers: Map<string, HTMLElement>;
  private readonly events: DomainEvents;

  constructor(containers: Map<string, HTMLElement>, events: DomainEvents) {
    super();
    this.containers = containers;
    this.events = events;
  }

  build(ctx: DomainContext): ExtensionDomainImplementation {
    return new WidgetsDomain(ctx, this.containers, this.events);
  }
}

/** Builds the root's own registry and registers the `widgets` domain in it; throws when the domain is rejected. */
export function createWidgetsRegistry(
  typeSystem: TypeSystemPlugin,
  handler: WidgetEntryHandler,
  containers: Map<string, HTMLElement>,
  events: DomainEvents,
): MfeRegistry {
  const registry = createMfeRegistryFactory().build({ typeSystem, mfeHandlers: [handler] });
  registry.registerDomain(WIDGETS_DOMAIN as unknown as ExtensionDomain, new WidgetsDomainFactory(containers, events));
  return registry;
}
