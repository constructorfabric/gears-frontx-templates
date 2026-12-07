import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Fragment, createElement } from 'react';
import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { usePortalContainer } from '@gears-frontx/ui-kit';
import { FRONTX_SHARED_PROPERTY_THEME } from '../shellContract';
import type { ChildMfeBridge } from '@gears-frontx/react/mfe';
import { KitThemedLifecycle } from './KitThemedLifecycle';

const superMountSpy = vi.fn();

vi.mock('@gears-frontx/react/mfe', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gears-frontx/react/mfe')>();
  const { render } = await import('@testing-library/react');
  return {
    ...actual,
    ThemeAwareReactLifecycle: class ThemeAwareReactLifecycle {
      mount(
        container: Element | ShadowRoot,
        bridge: ChildMfeBridge,
        mountContext?: unknown
      ): void {
        superMountSpy(container, bridge, mountContext);
        /*
         * The real base class renders the screen during super.mount(): it
         * builds the renderContent() tree inside that call and commits it. The
         * mock does the same, so the screen is rendered with whatever the
         * lifecycle had recorded when super.mount() ran, and the portal probe
         * below answers for the screen at mount time exactly as it does under
         * the real base class.
         */
        render(
          createElement(
            Fragment,
            null,
            (this as unknown as { renderContent: (b: ChildMfeBridge) => ReactNode }).renderContent(
              bridge
            )
          )
        );
      }

      async unmount(_container: Element | ShadowRoot): Promise<void> {}
    },
  };
});

/*
 * What usePortalContainer answered inside the rendered screen, one entry per
 * render. The lifecycle's provider is expected to hand the mount container to
 * the screens, and this list is what the tests below assert on, so no test
 * needs to inspect the provider itself.
 */
const recordedPortalContainers: Array<unknown> = [];

function PortalContainerProbe(): null {
  recordedPortalContainers.push(usePortalContainer());
  return null;
}

/** KitThemedLifecycle is abstract; this stands in as its smallest concrete subclass. */
class TestKitThemedLifecycle extends KitThemedLifecycle {
  protected renderScreen(): ReactNode {
    return createElement(PortalContainerProbe);
  }
}

type TestApp = ConstructorParameters<typeof TestKitThemedLifecycle>[0];
const testApp = { id: 'kit-lifecycle-test-app' } as unknown as TestApp;

type ThemeListener = (property: { id: string; value: unknown }) => void;

/*
 * A plain bridge fake for the host-scope theme tests. The shared
 * createMfeBridgeFixture keeps delivering to a listener after its unsubscribe
 * runs, which would make "no updates after unmount" unfalsifiable; this one
 * detaches for real. Only the theme property is modelled, which is all these
 * tests read.
 */
function createThemeBridgeFake(initialTheme: unknown) {
  const themeListeners = new Set<ThemeListener>();
  let theme = initialTheme;
  return {
    bridge: {
      extDomainId: 'demo-domain',
      extensionId: 'kit-lifecycle-instance',
      getProperty: (propertyName: string) =>
        propertyName === FRONTX_SHARED_PROPERTY_THEME && theme !== undefined
          ? { id: propertyName, value: theme }
          : undefined,
      subscribeToProperty: (_propertyName: string, listener: ThemeListener) => {
        themeListeners.add(listener);
        return () => {
          themeListeners.delete(listener);
        };
      },
    } as unknown as ChildMfeBridge,
    setTheme: (value: unknown) => {
      theme = value;
      for (const listener of themeListeners) {
        listener({ id: FRONTX_SHARED_PROPERTY_THEME, value });
      }
    },
  };
}

describe('KitThemedLifecycle', () => {
  /*
   * Containers this suite mounted, with the instance that mounted them: the
   * subclasses are exported as module singletons, so one instance handles
   * every mount. afterEach unmounts every recorded container, so no theme
   * subscription survives a test.
   */
  const mountedEntries: Array<{
    lifecycle: TestKitThemedLifecycle;
    container: Element | ShadowRoot;
  }> = [];

  beforeEach(() => {
    superMountSpy.mockClear();
    recordedPortalContainers.length = 0;
  });

  afterEach(async () => {
    for (const { lifecycle, container } of mountedEntries.splice(0)) {
      await lifecycle.unmount(container);
    }
  });

  /*
   * The shadow host carries no data-theme of its own unless the lifecycle puts
   * one there. Left featureless, it matches the kit's rewritten
   * prefers-color-scheme dark block and paints dark on an OS set to dark while
   * the shell is light; the scope below is what ties it to the shell theme.
   */
  it('puts the light kit scope on the shadow host when the bridge starts light', () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
    const { bridge } = createThemeBridgeFake('light');

    lifecycle.mount(shadowRoot, bridge);
    mountedEntries.push({ lifecycle, container: shadowRoot });

    expect(shadowRoot.host.getAttribute('data-theme')).toBe('light');
    expect(superMountSpy).toHaveBeenCalledWith(shadowRoot, bridge, undefined);
  });

  it('puts the dark kit scope on the shadow host for a dark host theme', () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
    const { bridge } = createThemeBridgeFake('dark');

    lifecycle.mount(shadowRoot, bridge);
    mountedEntries.push({ lifecycle, container: shadowRoot });

    expect(shadowRoot.host.getAttribute('data-theme')).toBe('dark');
  });

  it('re-stamps the host on theme changes and stops after unmount', async () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
    const { bridge, setTheme } = createThemeBridgeFake('light');

    lifecycle.mount(shadowRoot, bridge);
    mountedEntries.push({ lifecycle, container: shadowRoot });

    setTheme('dracula');
    expect(shadowRoot.host.getAttribute('data-theme')).toBe('dark');

    await lifecycle.unmount(shadowRoot);

    setTheme('light');
    expect(shadowRoot.host.getAttribute('data-theme')).toBe('dark');
  });

  it('leaves one listener active when the same container mounts twice before unmount', () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
    const { bridge, setTheme } = createThemeBridgeFake('light');

    lifecycle.mount(shadowRoot, bridge);
    lifecycle.mount(shadowRoot, bridge);
    mountedEntries.push({ lifecycle, container: shadowRoot });

    const setAttributeSpy = vi.spyOn(shadowRoot.host, 'setAttribute');
    setTheme('dracula');
    expect(setAttributeSpy).toHaveBeenCalledTimes(1);
    expect(shadowRoot.host.getAttribute('data-theme')).toBe('dark');
  });

  /*
   * Mounting B while A is still mounted cancels A's subscription, because the
   * base class serves one container per instance: the theme change then
   * reaches only B's host, and A keeps the scope its own mount left.
   */
  it('updates the latest mounted host only after a second container mounts without an unmount', () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const shadowRootA = document.createElement('div').attachShadow({ mode: 'open' });
    const shadowRootB = document.createElement('div').attachShadow({ mode: 'open' });
    const { bridge, setTheme } = createThemeBridgeFake('light');

    lifecycle.mount(shadowRootA, bridge);
    lifecycle.mount(shadowRootB, bridge);
    mountedEntries.push(
      { lifecycle, container: shadowRootA },
      { lifecycle, container: shadowRootB }
    );

    setTheme('dracula');

    expect(shadowRootB.host.getAttribute('data-theme')).toBe('dark');
    expect(shadowRootA.host.getAttribute('data-theme')).toBe('light');
  });

  it('falls back to the light kit scope while the theme property is missing', () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
    const { bridge } = createThemeBridgeFake(undefined);

    lifecycle.mount(shadowRoot, bridge);
    mountedEntries.push({ lifecycle, container: shadowRoot });

    expect(shadowRoot.host.getAttribute('data-theme')).toBe('light');
  });

  it('ignores a non-string theme value and keeps the fallback scope', () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
    const { bridge, setTheme } = createThemeBridgeFake({ mode: 'dark' });

    lifecycle.mount(shadowRoot, bridge);
    mountedEntries.push({ lifecycle, container: shadowRoot });

    expect(shadowRoot.host.getAttribute('data-theme')).toBe('light');

    setTheme({ mode: 'light' });
    expect(shadowRoot.host.getAttribute('data-theme')).toBe('light');

    setTheme('dark');
    expect(shadowRoot.host.getAttribute('data-theme')).toBe('dark');
  });

  it('stamps the kit scope on a plain element container that is not a shadow root', () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const container = document.createElement('div');
    const { bridge } = createThemeBridgeFake('dark');

    lifecycle.mount(container, bridge);
    mountedEntries.push({ lifecycle, container });

    expect(container.getAttribute('data-theme')).toBe('dark');
  });

  /*
   * The mocked base class renders the screen during mount, the same way the
   * real one does, so the tests below only mount and then read what the probe
   * recorded while super.mount() was running: the container the screen saw at
   * that moment.
   */
  it('hands the shadow root it mounted into to the screen as the kit portal container', () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
    const { bridge } = createThemeBridgeFake('light');

    lifecycle.mount(shadowRoot, bridge);
    mountedEntries.push({ lifecycle, container: shadowRoot });

    expect(recordedPortalContainers).toEqual([shadowRoot]);
  });

  it('hands a plain element container to the screen as the kit portal container', () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const container = document.createElement('div');
    const { bridge } = createThemeBridgeFake('dark');

    lifecycle.mount(container, bridge);
    mountedEntries.push({ lifecycle, container });

    expect(recordedPortalContainers).toEqual([container]);
  });

  /*
   * unmount() clears the recorded container, so a screen rendered after the
   * unmount observes no portal container and the kit's own default applies.
   * Without that reset, this hand render would still see the container of the
   * unmounted mount above.
   */
  it('leaves the screen without a portal container after its mount was unmounted', async () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const shadowRoot = document.createElement('div').attachShadow({ mode: 'open' });
    const { bridge } = createThemeBridgeFake('light');

    lifecycle.mount(shadowRoot, bridge);
    mountedEntries.push({ lifecycle, container: shadowRoot });
    expect(recordedPortalContainers).toEqual([shadowRoot]);

    await lifecycle.unmount(shadowRoot);

    const renderContent = Reflect.get(lifecycle, 'renderContent') as (
      bridge: ChildMfeBridge
    ) => ReactNode;
    recordedPortalContainers.length = 0;
    render(createElement(Fragment, null, renderContent.call(lifecycle, bridge)));

    // No provider above the probe means the kit's own default applies.
    expect(recordedPortalContainers).toEqual([undefined]);
  });

  /*
   * A remount into a different container hands the new container to the
   * screen: the second mount records B, not the container of the first mount.
   */
  it('hands the new container to the screen when it remounts after an unmount', async () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const shadowRootA = document.createElement('div').attachShadow({ mode: 'open' });
    const shadowRootB = document.createElement('div').attachShadow({ mode: 'open' });
    const { bridge } = createThemeBridgeFake('light');

    lifecycle.mount(shadowRootA, bridge);
    mountedEntries.push({ lifecycle, container: shadowRootA });
    await lifecycle.unmount(shadowRootA);
    lifecycle.mount(shadowRootB, bridge);
    mountedEntries.push({ lifecycle, container: shadowRootB });

    expect(recordedPortalContainers).toEqual([shadowRootA, shadowRootB]);
  });

  /*
   * No mount has happened here, so nothing rendered the screen yet and this
   * one case still renders renderContent() by hand: it pins the provider-less
   * branch of renderContent, the one a screen hits before any container is
   * recorded, where the kit's own default applies.
   */
  it('leaves the screen without a portal container while nothing is mounted', () => {
    const lifecycle = new TestKitThemedLifecycle(testApp);
    const { bridge } = createThemeBridgeFake('light');

    const renderContent = Reflect.get(lifecycle, 'renderContent') as (
      bridge: ChildMfeBridge
    ) => ReactNode;
    render(createElement(Fragment, null, renderContent.call(lifecycle, bridge)));

    // No provider above the probe means the kit's own default applies.
    expect(recordedPortalContainers).toEqual([undefined]);
  });
});
