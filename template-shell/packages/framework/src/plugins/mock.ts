// @cpt-algo:cpt-frontx-algo-framework-composition-mock-toggle:p2

/**
 * Mock Plugin - Centralized mock mode control
 *
 * Framework Layer: L2
 *
 * Automatically registers mockSlice and initializes mock effects.
 * Apps don't need to manually call registerSlice(mockSlice) or initMockEffects().
 */

import type { FrontXPlugin } from '../types';
import { mockSlice } from '../slices/mockSlice';
import { initMockEffects, toggleMockMode } from '../effects/mockEffects';
import { apiRegistry, isMockPlugin } from '@gears-frontx/api';
import { getStore } from '@gears-frontx/state';

/**
 * Detect if running in development environment.
 * Uses runtime heuristics since framework is pre-built.
 */
function isDevEnvironment(): boolean {
  if (typeof window === 'undefined') return false;

  const { hostname } = window.location;
  // localhost, 127.0.0.1, or any .local domain
  return hostname === 'localhost'
    || hostname === '127.0.0.1'
    || hostname.endsWith('.local');
}

/**
 * Whether any registered API service carries a mock plugin. The warning below
 * only concerns builds whose services would answer in mock mode: without it,
 * a build with no mocks registered would be warned about a mode that has
 * nothing to switch on.
 */
function hasRegisteredMockPlugins(): boolean {
  for (const service of apiRegistry.getAll()) {
    for (const plugins of service.getPlugins().values()) {
      if (Array.from(plugins).some((plugin) => isMockPlugin(plugin))) return true;
    }
  }
  return false;
}

/** Whether the store's mock state is on now, as the mock effects read it to sync the mock plugins. */
function mockEnabledInStore(): boolean {
  const state: unknown = getStore().getState();
  if (!state || typeof state !== 'object' || !('mock' in state)) return false;
  const mockState: unknown = state.mock;
  return !!mockState && typeof mockState === 'object' && 'enabled' in mockState && mockState.enabled === true;
}

/**
 * Mock plugin configuration
 */
export interface MockPluginConfig {
  /**
   * Enable mock mode by default.
   * When true, mock plugins are activated immediately on app init.
   * @default true (enabled in dev mode by default)
   */
  enabledByDefault?: boolean;
}

/**
 * Mock plugin factory.
 *
 * Provides centralized mock mode control for API services.
 * Automatically registers the mock slice and initializes mock effects.
 * In dev mode, mock mode is enabled by default.
 *
 * @param config - Optional plugin configuration
 * @returns Mock plugin
 *
 * @example
 * ```typescript
 * const app = createFrontX()
 *   .use(effects())
 *   .use(mock())  // Automatic mock mode support (enabled in dev)
 *   .build();
 *
 * // Toggle mock mode via actions
 * app.actions.toggleMockMode(true);
 * ```
 */
// @cpt-begin:cpt-frontx-algo-framework-composition-mock-toggle:p2:inst-1
export function mock(config?: MockPluginConfig): FrontXPlugin {
  let cleanup: (() => void) | null = null;

  return {
    name: 'mock',
    dependencies: ['effects'],

    provides: {
      slices: [mockSlice],
      actions: {
        toggleMockMode,
      },
    },

    onInit() {
      // Initialize mock effects after store is ready
      cleanup = initMockEffects();

      // Determine if mock mode should be enabled by default
      // Auto-detect dev environment (localhost) unless explicitly configured
      const isDev = isDevEnvironment();
      const enabledByDefault = config?.enabledByDefault ?? isDev;

      if (enabledByDefault) {
        // Enable mock mode immediately after initialization
        toggleMockMode(true);
      } else if (
        config?.enabledByDefault === undefined
        && typeof window !== 'undefined'
        && !mockEnabledInStore()
        && hasRegisteredMockPlugins()
      ) {
        // Mock mode stays off because of the host name alone (an explicit
        // `enabledByDefault: false` is a decision, not a gap), while services
        // with mock plugins registered would answer nothing but network
        // requests. One line at start tells the visit, naming the host and
        // the option that turns mock mode on (issue 113, point 31). A plugin
        // whose onInit ran earlier may have turned mock mode on in the store,
        // which the mock effects synced the plugins from: then it is on, and
        // the line stays out.
        console.warn(
          `[mock] Mock mode is off on this host (${window.location.hostname}): mock mode is on by default only on local hosts (localhost, 127.0.0.1, *.local), and services with mock plugins are registered. Pass mock({ enabledByDefault: true }) to turn mock mode on here.`,
        );
      }
    },

    onDestroy() {
      // Cleanup event subscriptions
      if (cleanup) {
        cleanup();
        cleanup = null;
      }
    },
  };
}
// @cpt-end:cpt-frontx-algo-framework-composition-mock-toggle:p2:inst-1
