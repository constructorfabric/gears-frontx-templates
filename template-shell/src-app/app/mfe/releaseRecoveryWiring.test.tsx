/**
 * The release recovery is wired to a real screen load: the container renders,
 * the screen domain mounts the first screen through the real
 * `MfeHandlerMF` whose manifest comes from the shell's `provideManifest`, the
 * manifest fetch fails, and the failed screen's load reaches the recovery,
 * which fetches the boot file again, finds it changed and puts the
 * new-version card up (prompt mode). Nothing in this file calls the recovery
 * by hand and nothing replaces it: the outcome on screen is what follows the
 * failed load.
 *
 * One case per file: `bootstrapOnce` bootstraps one app per module instance.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { SCREEN_DOMAIN } from './__test-utils__/modalHarness';

const MANIFEST_URL = 'mfe/wired/mfe-manifest.json';
const THEME = 'gts.frontx.mfes.comm.shared_property.v1~frontx.mfes.comm.theme.v1~';
const LANGUAGE = 'gts.frontx.mfes.comm.shared_property.v1~frontx.mfes.comm.language.v1~';
const ENTRY_ID = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.wired.mfe.overview.v1';
const EXTENSION_ID =
  'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~frontx.wired.screens.overview.v1';

/** The boot file text the page boots from; `route` makes two releases differ. */
const bootFileText = (route: string) =>
  JSON.stringify([
    {
      manifestUrl: MANIFEST_URL,
      entries: [{ id: ENTRY_ID, requiredProperties: [THEME, LANGUAGE], actions: [], domainActions: [] }],
      extensions: [
        {
          id: EXTENSION_ID,
          domain: SCREEN_DOMAIN,
          entry: ENTRY_ID,
          route,
          presentation: { label: 'Overview', icon: 'lucide:home', order: 0 },
        },
      ],
    },
  ]);

async function buildApp(provideManifest: (entryId: string) => Promise<never>) {
  const react = await import('@gears-frontx/react');
  const mfe = await import('@gears-frontx/react/mfe');
  const { gtsPlugin } = await import('@gears-frontx/gts-plugin');
  const { themeSchema, languageCodeSchema, languageSchema, screenLabelsSchema, FRONTX_MFE_ENTRY_MF, FRONTX_MFE_MANIFEST_MF } =
    await import('../../../src/index');
  gtsPlugin.registerSchema(themeSchema);
  gtsPlugin.registerSchema(languageCodeSchema);
  gtsPlugin.registerSchema(languageSchema);
  gtsPlugin.registerSchema(screenLabelsSchema);
  const handler = new mfe.MfeHandlerMF(FRONTX_MFE_ENTRY_MF, FRONTX_MFE_MANIFEST_MF, { provideManifest, errorsHandlingStrategy: new mfe.TransientRetryErrorsHandlingStrategy() });
  const app = react
    .createFrontX()
    .useAll(react.presets.full())
    .use(mfe.microfrontends({ typeSystem: gtsPlugin, mfeHandlers: [handler] }))
    .build();
  const registry = app.mfeRegistry;
  if (!registry) throw new Error('the microfrontends plugin built no registry');
  return { react, app, registry };
}

describe('a screen load that fails reaches the release recovery', () => {
  let registry: Awaited<ReturnType<typeof buildApp>>['registry'] | undefined;
  let requests: string[];

  beforeEach(() => {
    registry = undefined;
    requests = [];
    vi.resetModules();
    let bootFetches = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith('/generated-packages.json')) {
        // The first answer is the boot; every later one is the site as
        // released since, which names the screen under another route.
        bootFetches += 1;
        return new Response(bootFileText(bootFetches === 1 ? '/overview' : '/overview-renamed'));
      }
      if (url.includes('generated-menu-icons.json')) return new Response('[]');
      // The package's manifest, and anything else, is gone with the release.
      return new Response('', { status: 404 });
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    await registry?.unregisterDomain(SCREEN_DOMAIN);
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('puts the new-version card up when the boot file changed after the manifest fetch failed', async () => {
    const bootstrap = await import('./bootstrap');
    const recovery = await import('./releaseRecovery');
    recovery.releaseRecoveryConfig.mode = 'prompt';
    const built = await buildApp(bootstrap.provideManifest as never);
    registry = built.registry;
    const { MfeScreenContainer } = await import('./MfeScreenContainer');

    render(
      <built.react.FrontXProvider app={built.app}>
        <MfeScreenContainer />
      </built.react.FrontXProvider>,
    );

    expect(await screen.findByRole('heading', { level: 2, name: 'A new version is available' })).toBeTruthy();
    // The load did fail at the manifest step, and the recovery fetched the boot file a second time.
    await waitFor(() => expect(requests.filter((url) => url.endsWith('/mfe-manifest.json'))).not.toHaveLength(0));
    expect(requests.filter((url) => url.endsWith('/generated-packages.json'))).toHaveLength(2);
  });
});
