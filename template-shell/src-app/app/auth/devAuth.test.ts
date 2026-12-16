/**
 * The switch that keeps the development auth provider out of a run that did
 * not ask for it: only a development run started with `VITE_FRONTX_AUTH=1`
 * gets the config and the plugin, any other run gets none.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('devAuthConfig and devAuthPlugins', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('is absent in development without VITE_FRONTX_AUTH', async () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_FRONTX_AUTH', '');
    const { devAuthConfig, devAuthPlugins } = await import('./devAuth');
    expect(devAuthConfig).toBeUndefined();
    expect(devAuthPlugins()).toEqual([]);
  });

  it('is set in development with VITE_FRONTX_AUTH=1', async () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_FRONTX_AUTH', '1');
    const { devAuthConfig, devAuthPlugins } = await import('./devAuth');
    expect(devAuthConfig).toBeDefined();
    expect(devAuthConfig?.provider).toBeDefined();
    expect(devAuthPlugins()).toHaveLength(1);
  });

  it('stays absent in development with VITE_FRONTX_AUTH=true: only 1 turns it on', async () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_FRONTX_AUTH', 'true');
    const { devAuthConfig, devAuthPlugins } = await import('./devAuth');
    expect(devAuthConfig).toBeUndefined();
    expect(devAuthPlugins()).toEqual([]);
  });

  it('is absent outside development even with VITE_FRONTX_AUTH=1', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_FRONTX_AUTH', '1');
    const { devAuthConfig, devAuthPlugins } = await import('./devAuth');
    expect(devAuthConfig).toBeUndefined();
    expect(devAuthPlugins()).toEqual([]);
  });
});
