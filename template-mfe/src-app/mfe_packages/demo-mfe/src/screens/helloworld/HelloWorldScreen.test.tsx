import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TextDirection } from '@gears-frontx/react';
import { createMfeBridgeFixture } from '@frontx-test-utils/createMfeBridgeFixture';
import { mockShadowHost } from '@frontx-test-utils/mockShadowHost';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEMO_ACTION_REFRESH_PROFILE,
  PROFILE_EXTENSION_ID,
  THEME_EXTENSION_ID,
  WIDGETS_HOST_EXTENSION_ID,
  WIDGETS_DOMAIN_ID,
  WIDGET_ALPHA_EXTENSION_ID,
  WIDGET_PING_ACTION_TYPE,
} from '../../shared/extension-ids';
import {
  FRONTX_SCREEN_DOMAIN,
  FRONTX_SHARED_PROPERTY_LANGUAGE,
  FRONTX_SHARED_PROPERTY_THEME,
} from '../../shellContract';
import { FRONTX_ACTION_MOUNT_EXT } from '@gears-frontx/gts-plugin';

/*
 * The screen module pays its whole Vite transform on first import, and the
 * sibling screen test files cold-start that transform at the same time.
 * Imported here, at file scope, the cost lands in the import phase, outside
 * the per-test budget; a first import inside the first test blows that budget
 * on a cold transform cache, and every later test then finds the previous
 * screen still mounted. The setup helpers re-import the same module registry
 * entry, so they get this instance without paying for it again.
 */
await import('./HelloWorldScreen');

const { useScreenTranslationsMock } = vi.hoisted(() => ({
  useScreenTranslationsMock: vi.fn(),
}));

vi.mock('../../shared/useScreenTranslations', () => ({
  useScreenTranslations: useScreenTranslationsMock,
}));

async function setupHelloWorldScreen() {
  const { HelloWorldScreen } = await import('./HelloWorldScreen');
  const executeActionsChain = vi.fn().mockReturnValue(undefined);
  const expectedTheme = 'custom-theme';
  const expectedLanguage = 'pl';
  const bridgeFixture = createMfeBridgeFixture({
    extDomainId: 'demo-domain',
    extensionId: 'hello-world',
    executeActionsChain,
    initialProperties: {
      [FRONTX_SHARED_PROPERTY_THEME]: expectedTheme,
      [FRONTX_SHARED_PROPERTY_LANGUAGE]: expectedLanguage,
    },
  });

  // Raised before the render, so the screen's mount effect has a host to write
  // its direction on. Attached afterwards, that first pass reaches no host at
  // all and the initial LTR direction is asserted by nothing.
  const { host } = mockShadowHost(HTMLDivElement);
  const { container, rerender, unmount } = render(
    <HelloWorldScreen bridge={bridgeFixture.bridge} />
  );
  const rootElement = container.firstChild as HTMLElement | null;

  await screen.findByRole('heading', { level: 1 });

  return {
    HelloWorldScreen,
    bridgeFixture,
    executeActionsChain,
    expectedLanguage,
    expectedTheme,
    host,
    rerender,
    rootElement,
    unmount,
  };
}

describe('HelloWorldScreen', () => {
  beforeEach(() => {
    // The fixture asks for `pl`, the screen ships a `pl` dictionary, so the
    // real hook would report `pl` as the language on screen.
    useScreenTranslationsMock.mockReturnValue({ t: (key: string) => key, loading: false, language: 'pl' });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('renders bridge data and initial shared properties', async () => {
    const { expectedLanguage, expectedTheme, host, rootElement } = await setupHelloWorldScreen();

    // The direction lands on the shadow host, not on the screen root, and `pl`
    // resolves to the left-to-right default.
    expect(host.dir).toBe(TextDirection.LeftToRight);
    expect(rootElement?.getAttribute('dir')).toBeNull();
    expect(screen.getByText('demo-domain')).toBeTruthy();
    expect(screen.getByText('hello-world')).toBeTruthy();
    expect(screen.getByText(expectedTheme)).toBeTruthy();
    expect(screen.getByText(expectedLanguage)).toBeTruthy();
  });

  it('subscribes to theme and language bridge properties', async () => {
    const { bridgeFixture } = await setupHelloWorldScreen();

    await waitFor(() => {
      expect(bridgeFixture.subscribeToProperty).toHaveBeenCalledWith(FRONTX_SHARED_PROPERTY_THEME, expect.any(Function));
      expect(bridgeFixture.subscribeToProperty).toHaveBeenCalledWith(FRONTX_SHARED_PROPERTY_LANGUAGE, expect.any(Function));
    });
  });

  it('turns the host direction with the dictionary on screen', async () => {
    const { host, bridgeFixture } = await setupHelloWorldScreen();

    expect(host.dir).toBe(TextDirection.LeftToRight);

    await act(async () => {
      // The dictionary for the requested language lands as one state change:
      // the hook reports the language on screen, and the direction follows it
      // rather than the request alone.
      useScreenTranslationsMock.mockReturnValue({ t: (key: string) => key, loading: false, language: 'ar' });
      bridgeFixture.setProperty(FRONTX_SHARED_PROPERTY_LANGUAGE, 'ar');
    });

    await waitFor(() => {
      expect(host.getAttribute('dir')).toBe(TextDirection.RightToLeft);
      expect(screen.getByText('ar')).toBeTruthy();
    });
  });

  it('keeps the host direction left-to-right while the dictionary on screen stays English', async () => {
    const { host, bridgeFixture } = await setupHelloWorldScreen();

    expect(host.dir).toBe(TextDirection.LeftToRight);

    await act(async () => {
      // The host has asked for `ar` but the import for it is still in flight:
      // the hook keeps reporting the dictionary already on screen, and the
      // direction holds until that dictionary is actually replaced.
      useScreenTranslationsMock.mockReturnValue({ t: (key: string) => key, loading: false, language: 'en' });
      bridgeFixture.setProperty(FRONTX_SHARED_PROPERTY_LANGUAGE, 'ar');
    });

    await waitFor(() => {
      // The shown language value follows the host request even while the
      // dictionary on screen is still the English one.
      expect(screen.getByText('ar')).toBeTruthy();
    });
    expect(host.getAttribute('dir')).toBe(TextDirection.LeftToRight);
  });

  it('dispatches the theme navigation action', async () => {
    const { executeActionsChain } = await setupHelloWorldScreen();
    const user = userEvent.setup();
    const goToThemeButton = screen.getByRole('button', { name: 'go_to_theme' });

    await user.click(goToThemeButton);

    await waitFor(() => {
      expect(executeActionsChain).toHaveBeenCalledTimes(1);
      expect(executeActionsChain).toHaveBeenCalledWith({
        action: {
          type: FRONTX_ACTION_MOUNT_EXT,
          target: FRONTX_SCREEN_DOMAIN,
          payload: { subject: THEME_EXTENSION_ID },
        },
      });
    });
  });

  it('dispatches the profile mount and refresh action chain', async () => {
    const { executeActionsChain } = await setupHelloWorldScreen();
    const user = userEvent.setup();
    const openProfileButton = screen.getByRole('button', { name: 'open_profile_refresh' });

    await user.click(openProfileButton);

    await waitFor(() => {
      expect(executeActionsChain).toHaveBeenCalledTimes(1);
      expect(executeActionsChain).toHaveBeenCalledWith({
        action: {
          type: FRONTX_ACTION_MOUNT_EXT,
          target: FRONTX_SCREEN_DOMAIN,
          payload: { subject: PROFILE_EXTENSION_ID },
        },
        next: {
          action: {
            type: DEMO_ACTION_REFRESH_PROFILE,
            target: PROFILE_EXTENSION_ID,
          },
        },
      });
    });
  });

  it('dispatches the nested Widgets Host mount, widget-a mount, and ping action chain', async () => {
    const { executeActionsChain } = await setupHelloWorldScreen();
    const user = userEvent.setup();
    const mountWidgetsHostButton = screen.getByRole('button', { name: 'mount_widgets_host_and_ping' });

    await user.click(mountWidgetsHostButton);

    await waitFor(() => {
      expect(executeActionsChain).toHaveBeenCalledTimes(1);
      expect(executeActionsChain).toHaveBeenCalledWith({
        action: {
          type: FRONTX_ACTION_MOUNT_EXT,
          target: FRONTX_SCREEN_DOMAIN,
          payload: { subject: WIDGETS_HOST_EXTENSION_ID },
        },
        next: {
          action: {
            type: FRONTX_ACTION_MOUNT_EXT,
            target: WIDGETS_DOMAIN_ID,
            payload: { subject: WIDGET_ALPHA_EXTENSION_ID },
          },
          next: {
            action: {
              type: WIDGET_PING_ACTION_TYPE,
              target: WIDGET_ALPHA_EXTENSION_ID,
              payload: {},
            },
          },
        },
      });
    });
  });

  it('unsubscribes from bridge properties on unmount', async () => {
    const { unmount, bridgeFixture } = await setupHelloWorldScreen();

    unmount();

    for (const { unsubscribe } of bridgeFixture.unsubscriptions) {
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    }
  });
});
