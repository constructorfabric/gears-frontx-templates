/**
 * Unit tests for the mock plugin's host gating.
 *
 * Mock mode is on by default only on local hosts (localhost, 127.0.0.1 and
 * *.local names). On any other host it stays off, and a build whose services
 * have mock plugins registered then answers every request from the network
 * with nothing on the console. What these tests pin is the one warning that
 * tells the visit about it: it fires once when mock plugins are registered
 * and the host name keeps mock mode off, it names the host and the
 * `enabledByDefault` option, and it stays silent on a local host, when the
 * configuration decided, and when no mock plugins are registered at all.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventBus, createStore, getStore, registerSlice, resetStore } from '@gears-frontx/state';
import { apiRegistry, BaseApiService, MOCK_PLUGIN, RestPlugin, RestProtocol } from '@gears-frontx/api';

import { mockSlice, setMockEnabled } from '../src/slices/mockSlice';
import { mock } from '../src/plugins/mock';

/**
 * A REST plugin marked as a mock plugin, the same stand-in the mock effects
 * tests use: the plugin factory only counts mock plugins, it never runs one.
 */
class TestMockPlugin extends RestPlugin {
  static readonly [MOCK_PLUGIN] = true;
}

class TestMockService extends BaseApiService {
  public readonly restProtocol: RestProtocol;
  public readonly mockPlugin: TestMockPlugin;

  constructor() {
    const rest = new RestProtocol();
    super({ baseURL: '/api/test' }, rest);
    this.restProtocol = rest;
    this.mockPlugin = new TestMockPlugin();
    this.registerPlugin(rest, this.mockPlugin);
  }
}

describe('mock plugin host gating', () => {
  const cleanups: Array<() => void> = [];

  beforeEach(() => {
    resetStore();
    apiRegistry.reset();
    createStore({});
    registerSlice(mockSlice);
  });

  afterEach(() => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      try {
        fn?.();
      } catch {
        // Teardown continues; the failure surfaces through the assertion.
      }
    }
    eventBus.clearAll();
    apiRegistry.reset();
    resetStore();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function initPlugin(config?: Parameters<typeof mock>[0]): ReturnType<typeof mock> {
    const plugin = mock(config);
    plugin.onInit?.(undefined as never);
    cleanups.push(() => plugin.onDestroy?.(undefined as never));
    return plugin;
  }

  function stubHost(hostname: string): void {
    vi.stubGlobal('window', { location: { hostname } });
  }

  it('warns once on a non-local host with mock plugins registered', () => {
    stubHost('trial.example.com');
    apiRegistry.register(TestMockService);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    initPlugin();

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const message = warnSpy.mock.calls[0]?.[0] as string;
    expect(message).toContain('trial.example.com');
    expect(message).toContain('enabledByDefault');
  });

  it('does not warn on localhost, where mock mode is on by default', () => {
    stubHost('localhost');
    apiRegistry.register(TestMockService);
    const service = apiRegistry.getService(TestMockService);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    initPlugin();

    expect(warnSpy).not.toHaveBeenCalled();
    // Mock mode came on: the registered mock plugin is in the protocol.
    expect(service.restProtocol.plugins.getAll()).toContain(service.mockPlugin);
  });

  it('does not warn on 127.0.0.1, where mock mode is on by default', () => {
    stubHost('127.0.0.1');
    apiRegistry.register(TestMockService);
    const service = apiRegistry.getService(TestMockService);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    initPlugin();

    expect(warnSpy).not.toHaveBeenCalled();
    expect(service.restProtocol.plugins.getAll()).toContain(service.mockPlugin);
  });

  it('does not warn on a *.local name, where mock mode is on by default', () => {
    stubHost('studio.local');
    apiRegistry.register(TestMockService);
    const service = apiRegistry.getService(TestMockService);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    initPlugin();

    expect(warnSpy).not.toHaveBeenCalled();
    expect(service.restProtocol.plugins.getAll()).toContain(service.mockPlugin);
  });

  it('does not warn and turns mock mode on where the configuration set enabledByDefault true, remote host included', () => {
    stubHost('trial.example.com');
    apiRegistry.register(TestMockService);
    const service = apiRegistry.getService(TestMockService);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    initPlugin({ enabledByDefault: true });

    expect(warnSpy).not.toHaveBeenCalled();
    expect(service.restProtocol.plugins.getAll()).toContain(service.mockPlugin);
  });

  it('does not warn when the configuration set enabledByDefault', () => {
    stubHost('trial.example.com');
    apiRegistry.register(TestMockService);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    initPlugin({ enabledByDefault: false });

    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('does not warn on a non-local host when an earlier plugin already turned mock mode on in the store', () => {
    stubHost('trial.example.com');
    apiRegistry.register(TestMockService);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // A plugin whose onInit runs before this one's dispatched the mock state on: the mock effects sync the mock
    // plugins on from that state, so mock mode is on and the line would tell the visit otherwise.
    getStore().dispatch(setMockEnabled(true));

    initPlugin();

    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('does not warn on a non-local host with no mock plugins registered', () => {
    stubHost('trial.example.com');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    initPlugin();

    expect(warnSpy).not.toHaveBeenCalled();
  });
});
