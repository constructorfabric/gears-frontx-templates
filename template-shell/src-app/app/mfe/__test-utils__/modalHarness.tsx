/**
 * The shared harness of the four modal suites (`modalDomain.test.tsx`,
 * `modalDomainDeepLink.test.tsx`, `modalSignIn.test.tsx`,
 * `modalSignInDeepLink.test.tsx`): the manifest and boot file builders, the
 * inline Module Federation handler and the app it builds, the container
 * render, the detach settle, the auth provider stub, and the teardown that
 * hands the routed routes back. One copy keeps the four files from drifting
 * apart.
 *
 * The dynamic `import()` calls stay inside the helper functions on purpose: a
 * case calls `vi.resetModules()` first, and only an import made after that
 * reset sees the fresh module graph the case means to test.
 */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';
import type { AuthProvider, AuthSession, FrontXApp, FrontXPlugin } from '@gears-frontx/react';
import type { ChildMfeBridge, MfeEntryLifecycle, MfeEntryMF } from '@gears-frontx/react/mfe';
import { POPUP_DOMAIN, releaseRoutedDomains, SCREEN_DOMAIN } from './releaseRoutedDomains';
import { exposedModuleOf } from './exposedModule';

// The domain ids live with the release helper, so the modal and default-screen
// suites name the same two domains. Re-exported here because the modal suites
// import them from this harness.
export { POPUP_DOMAIN, SCREEN_DOMAIN };

const THEME = 'gts.frontx.mfes.comm.shared_property.v1~frontx.mfes.comm.theme.v1~';
const LANGUAGE = 'gts.frontx.mfes.comm.shared_property.v1~frontx.mfes.comm.language.v1~';

/** The entry id the demo and modal manifests name, for the prefix and entry name. */
function entryId(name: string, prefix: string): string {
  return `gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~frontx.${prefix}.mfe.${name}.v1`;
}

/** The modal extension type the modal container (`modalDomain.ts`) registers. */
const MODAL_TYPE = 'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.popup.v1~';

/** The modal extension id the demo and modal manifests declare, for the modal name. */
export function extensionId(name: string): string {
  return `${MODAL_TYPE}frontx.modal.modals.${name}.v1`;
}

/** The address a package record names its manifest at, for the MFE prefix: relative to the boot file. */
function manifestUrlOf(prefix: string): string {
  return `mfe/${prefix}/mfe-manifest.json`;
}

/** The label dictionaries a package record lists, for the MFE prefix. */
function labelDictionariesOf(prefix: string) {
  return [{ language: 'en', url: `mfe/${prefix}/labels/en.json` }];
}

/**
 * A `fetch` implementation that answers the boot file with `records`; any
 * other address (a manifest, the menu icons file, a label dictionary) is not
 * served. The suites that use it replace the handler's `load()`, so none of
 * them fetches a manifest; `served`, when given, collects every URL asked
 * for, so a suite can assert which requests the boot made.
 */
export function serveBootFile(
  records: readonly { manifestUrl: string }[],
  served?: string[],
): (input: RequestInfo | URL) => Promise<Response> {
  return (input) => {
    const url = String(input);
    served?.push(url);
    if (url.endsWith('/generated-packages.json')) return Promise.resolve(new Response(JSON.stringify(records)));
    return Promise.resolve(new Response('', { status: 404 }));
  };
}

/** One cancelable modal at full size, one the user cannot close, at medium. */
const modals = [
  { name: 'terms', label: 'Terms of use', size: 'full', cancelable: true },
  { name: 'locked', label: 'Session locked', size: 'medium', cancelable: false },
] as const;

/** The boot file the modal suites' cases load: one package record with two modal extensions, terms and locked. */
export function makeModalBootFile() {
  return [
    {
      manifestUrl: manifestUrlOf('modal'),
      labelDictionaries: labelDictionariesOf('modal'),
      entries: modals.map(({ name }) => ({
        id: entryId(name, 'modal'),
        requiredProperties: [THEME, LANGUAGE],
        actions: [],
        domainActions: [],
      })),
      extensions: modals.map(({ name, label, size, cancelable }) => ({
        id: extensionId(name),
        domain: POPUP_DOMAIN,
        entry: entryId(name, 'modal'),
        route: `/${name}`,
        presentation: { label, size, cancelable },
      })),
    },
  ];
}

/**
 * The boot file the sign-in suites' cases load: the one modal extension the
 * sign-in flow mounts, declared under the id `app/auth/signIn.ts` names, which
 * the caller passes.
 */
export function makeSignInBootFile(signInExtensionId: string) {
  return [
    {
      manifestUrl: manifestUrlOf('demo'),
      labelDictionaries: labelDictionariesOf('demo'),
      entries: [
        {
          id: entryId('signin', 'demo'),
          requiredProperties: [THEME, LANGUAGE],
          actions: [],
          domainActions: [],
        },
      ],
      extensions: [
        {
          id: signInExtensionId,
          domain: POPUP_DOMAIN,
          entry: entryId('signin', 'demo'),
          route: '/sign-in',
          presentation: { label: 'Sign in', size: 'full', cancelable: false },
        },
      ],
    },
  ];
}

/**
 * The auth provider the sign-in cases sign in through: the same shape the dev
 * provider has, kept in a local variable so a case decides the session.
 */
export function stubAuthProvider() {
  const state: { session: AuthSession | null } = { session: null };
  const provider: AuthProvider = {
    async getSession() {
      return state.session;
    },
    async checkAuth() {
      return state.session
        ? { authenticated: true, session: state.session }
        : { authenticated: false };
    },
    async logout() {
      state.session = null;
      return { type: 'none' as const };
    },
    async login() {
      state.session = { kind: 'bearer', token: 'sign-in-e2e' };
      return { type: 'none' as const };
    },
  };
  return { provider, state };
}

/**
 * The auth plugin of the case's app and the app it was built into. The plugin
 * holds the page-wide auth realm, which outlives the module reset between
 * cases, so the teardown releases it: otherwise the next case's provider
 * would replace this one instead of starting a realm of its own.
 */
let heldAuth: { plugin: FrontXPlugin; app: FrontXApp } | undefined;

/**
 * Builds one app per case, the way `main.tsx` does in development: the
 * application schemas go on the type system first, the shell's layout plugin
 * follows the preset, the auth config rides on the builder rather than the
 * preset (the exported `Presets` type declares `full` without arguments, and
 * `auth()` is the same plugin `full({ auth })` would append), and the
 * microfrontends plugin builds the registry with the real router. The modal and screen domains are the container's to register,
 * so they are not here. `options.failSignInLoad` makes the sign-in entry's
 * load reject, the deterministic mount failure the reload guard's cases drive
 * the chain's fallback with. `options.joinAuth` builds the app with `auth()`
 * alone, joining the provider another app of the realm passed.
 */
export async function buildApp(options?: {
  provider?: AuthProvider;
  joinAuth?: boolean;
  failSignInLoad?: () => boolean;
}) {
  const react = await import('@gears-frontx/react');
  const mfe = await import('@gears-frontx/react/mfe');
  const { layout } = await import('@/app/layout/state');
  const { gtsPlugin } = await import('@gears-frontx/gts-plugin');
  const { themeSchema, languageCodeSchema, languageSchema, screenLabelsSchema, FRONTX_MFE_ENTRY_MF, FRONTX_MFE_MANIFEST_MF } =
    await import('../../../../src/index');
  gtsPlugin.registerSchema(themeSchema);
  gtsPlugin.registerSchema(languageCodeSchema);
  gtsPlugin.registerSchema(languageSchema);
  gtsPlugin.registerSchema(screenLabelsSchema);

  /** The real Module Federation handler, except that a load answers a lifecycle that renders the entry's own name. */
  class InlineMfeHandler extends mfe.MfeHandlerMF {
    override load(entry: MfeEntryMF): Promise<MfeEntryLifecycle<ChildMfeBridge>> {
      if (options?.failSignInLoad?.() && exposedModuleOf(entry.id) === './signin') {
        return Promise.reject(new Error('the sign-in remote failed to load'));
      }
      return Promise.resolve({
        mount: (container: Element | ShadowRoot) => {
          const modal = document.createElement('p');
          modal.textContent = `modal ${exposedModuleOf(entry.id)}`;
          container.appendChild(modal);
        },
        unmount: (container: Element | ShadowRoot) => {
          container.replaceChildren();
        },
      });
    }
  }

  let authPlugin: FrontXPlugin | undefined;
  if (options?.provider) authPlugin = react.auth({ provider: options.provider });
  else if (options?.joinAuth) authPlugin = react.auth();
  const app = react
    .createFrontX()
    .useAll(react.presets.full())
    .use(layout())
    .use(authPlugin ? [authPlugin] : [])
    .use(
      mfe.microfrontends({
        typeSystem: gtsPlugin,
        mfeHandlers: [new InlineMfeHandler(FRONTX_MFE_ENTRY_MF, FRONTX_MFE_MANIFEST_MF, { errorsHandlingStrategy: new mfe.TransientRetryErrorsHandlingStrategy() })],
      }),
    )
    .build();
  if (authPlugin) heldAuth = { plugin: authPlugin, app };
  const registry = app.mfeRegistry;
  if (!registry) throw new Error('the microfrontends plugin built no registry');
  return { react, app, registry };
}

/** Renders the container, and waits until its dialog layer is on the page. */
export async function renderContainer(
  react: Awaited<ReturnType<typeof buildApp>>['react'],
  app: Awaited<ReturnType<typeof buildApp>>['app'],
) {
  const { MfeScreenContainer } = await import('../MfeScreenContainer');
  const { container } = render(
    <react.FrontXProvider app={app}>
      <MfeScreenContainer />
    </react.FrontXProvider>,
  );
  await waitFor(() => expect(document.querySelector('[data-modal-layer]')).not.toBeNull());
  return { container };
}

/** The text every mounted modal rendered, read through the shadow roots the host mounts into. */
export function mountedModalText(root: ParentNode): string[] {
  return [...root.querySelectorAll('*')].flatMap((element) =>
    element.shadowRoot ? [...element.shadowRoot.querySelectorAll('p')].map((p) => p.textContent ?? '') : [],
  );
}

/**
 * Lets the slots' detach settle before the routes are handed back: a routed
 * route is released only through its domain's unregistration, and the
 * unregistration that follows a real detach must not race a detach still in
 * flight.
 */
export async function settleDetach(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

/**
 * The teardown the four suites share. Lets the slots' detach settle, hands the
 * popup and screen routes back (the container registers both routed domains,
 * and the routed-route registry is a realm slot the module reset cannot clear,
 * so the next case or file must find both free), unmounts what the case
 * rendered, restores the mocks, and resets the address to a plain page load.
 * `releaseRoutedDomains` releases both routes even when one of them rejects.
 * A release that rejects still fails the case, but the restoration below runs
 * in a `finally`, so the next case does not inherit the failed one's tree,
 * spies or address on top of the teardown error.
 */
export async function teardownModalSuite(
  registry: Awaited<ReturnType<typeof buildApp>>['registry'] | undefined,
): Promise<void> {
  try {
    await settleDetach();
    if (registry) await releaseRoutedDomains(registry);
  } finally {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
    heldAuth?.plugin.onDestroy?.(heldAuth.app);
    heldAuth = undefined;
  }
}
