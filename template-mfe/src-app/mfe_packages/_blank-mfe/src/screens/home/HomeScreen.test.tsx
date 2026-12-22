// The step "Build the screen's UI" of the add-mfe-package skill lists which cases here go with the screen and which must keep passing.
import { act, render, screen } from '@testing-library/react';
import { createMfeBridgeFixture } from '@frontx-test-utils/createMfeBridgeFixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { useScreenTranslationsMock } = vi.hoisted(() => ({
  useScreenTranslationsMock: vi.fn(),
}));

vi.mock('../../shared/useScreenTranslations', () => ({
  useScreenTranslations: useScreenTranslationsMock,
}));

import { HomeScreen } from './HomeScreen';
import { FRONTX_SHARED_PROPERTY_THEME } from '../../shellContract';

// Neutral fixture values - test-controlled, not tied to any template placeholder.
const TEST_THEME = 'smoke-theme';
const TEST_DOMAIN_ID = 'smoke-domain';
const TEST_INSTANCE_ID = 'smoke-instance';

// What the mock dictionary answers, so the assertions read the rendered text
// rather than the keys passed to t().
const TRANSLATIONS: Record<string, string> = {
  title: 'Home',
  empty_state: 'This screen has no content yet.',
};

const translationsMockValue = {
  t: (key: string) => TRANSLATIONS[key] ?? key,
  loading: false,
  language: 'en',
};

// The screen takes the direction language from the translations hook, so a
// case that needs another language on screen swaps the whole mock value.
const translationsWithLanguage = (language: string) => ({ ...translationsMockValue, language });

describe('HomeScreen', () => {
  beforeEach(() => {
    useScreenTranslationsMock.mockReturnValue(translationsMockValue);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders the translated title and the empty state text', () => {
    const { bridge } = createMfeBridgeFixture({
      extDomainId: TEST_DOMAIN_ID,
      extensionId: TEST_INSTANCE_ID,
      initialProperties: {
        [FRONTX_SHARED_PROPERTY_THEME]: TEST_THEME,
      },
    });

    render(<HomeScreen bridge={bridge} />);

    // Addressed through the testids the scaffold publishes as its verification
    // API rather than by text alone, which also pins which value reaches which
    // slot.
    expect(screen.getByTestId('screen-root')).toBeTruthy();
    expect(screen.getByTestId('screen-title').textContent).toBe(TRANSLATIONS.title);
    expect(screen.getByTestId('screen-empty-state').textContent).toBe(TRANSLATIONS.empty_state);
  });

  it('announces a busy region instead of content before translations are ready', () => {
    useScreenTranslationsMock.mockReturnValue({ t: (key: string) => key, loading: true, language: 'en' });

    const { bridge } = createMfeBridgeFixture({
      extDomainId: TEST_DOMAIN_ID,
      extensionId: TEST_INSTANCE_ID,
      initialProperties: {
        [FRONTX_SHARED_PROPERTY_THEME]: TEST_THEME,
      },
    });

    render(<HomeScreen bridge={bridge} />);

    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByTestId('screen-title')).toBeNull();

    // `screen-root` is on both branches on purpose, so a run has one node to
    // wait for; `screen-loading` beside it is what says which branch rendered.
    expect(screen.getByTestId('screen-root')).toBeTruthy();
    expect(screen.getByTestId('screen-loading')).toBeTruthy();
  });

  /*
   * The cold first frame may show the placeholder, but its root is the screen
   * root, which the screen's CSS Module holds at the host's height: the area
   * below the header must not collapse to the skeleton and grow once the
   * dictionary lands. The suite ships the module's real CSS (`css: true`), so
   * the computed style pins the declaration through the same cascade a browser
   * runs. Parameterised over this package's screens so the next screen joins
   * the list instead of silently skipping the pin.
   */
  it.each([['HomeScreen', HomeScreen] as const])(
    '%s keeps the cold loading frame as tall as the screen slot',
    (_name, Screen) => {
      useScreenTranslationsMock.mockReturnValue({ t: (key: string) => key, loading: true, language: 'en' });

      const { bridge } = createMfeBridgeFixture({
        extDomainId: TEST_DOMAIN_ID,
        extensionId: TEST_INSTANCE_ID,
        initialProperties: {
          [FRONTX_SHARED_PROPERTY_THEME]: TEST_THEME,
        },
      });

      const { unmount } = render(<Screen bridge={bridge} />);

      expect(getComputedStyle(screen.getByTestId('screen-root')).minHeight).toBe('100%');
      unmount();
    }
  );

  // Every dark palette the host registers has to reach the kit's dark scope:
  // the screen paints its own surface from those tokens, so a miss puts a light
  // surface on dark host chrome. An unrecognised identifier falls back to the
  // light scope rather than to no scope, which would inherit whatever
  // prefers-color-scheme resolved on the shadow host.
  it('scopes the screen to the kit dark tokens for every dark host theme and to light otherwise', () => {
    const bridgeFixture = createMfeBridgeFixture({
      extDomainId: TEST_DOMAIN_ID,
      extensionId: TEST_INSTANCE_ID,
      initialProperties: {
        [FRONTX_SHARED_PROPERTY_THEME]: TEST_THEME,
      },
    });

    const { container } = render(<HomeScreen bridge={bridgeFixture.bridge} />);

    // TEST_THEME is an identifier the host never registers.
    expect(container.firstElementChild?.getAttribute('data-testid')).toBe('screen-root');
    expect(container.firstElementChild?.getAttribute('data-theme')).toBe('light');

    for (const darkTheme of ['dark', 'dracula', 'dracula-large']) {
      act(() => {
        bridgeFixture.setProperty(FRONTX_SHARED_PROPERTY_THEME, darkTheme);
      });

      expect(container.firstElementChild?.getAttribute('data-theme')).toBe('dark');
    }

    for (const lightTheme of ['default', 'light']) {
      act(() => {
        bridgeFixture.setProperty(FRONTX_SHARED_PROPERTY_THEME, lightTheme);
      });

      expect(container.firstElementChild?.getAttribute('data-theme')).toBe('light');
    }
  });

  it('re-reads current properties when the host swaps the bridge instance', () => {
    const first = createMfeBridgeFixture({
      extDomainId: TEST_DOMAIN_ID,
      extensionId: TEST_INSTANCE_ID,
      initialProperties: {
        [FRONTX_SHARED_PROPERTY_THEME]: 'light',
      },
    });
    const second = createMfeBridgeFixture({
      extDomainId: TEST_DOMAIN_ID,
      extensionId: TEST_INSTANCE_ID,
      initialProperties: {
        [FRONTX_SHARED_PROPERTY_THEME]: 'dark',
      },
    });
    const host = document.createElement('div');
    const shadowRoot = host.attachShadow({ mode: 'open' });
    const mountNode = document.createElement('div');
    shadowRoot.appendChild(mountNode);
    document.body.appendChild(host);

    useScreenTranslationsMock.mockReturnValue(translationsWithLanguage('en'));
    const { rerender } = render(<HomeScreen bridge={first.bridge} />, {
      container: mountNode,
    });

    // The screen root carries the theme scope the first bridge handed over.
    expect(mountNode.firstElementChild?.getAttribute('data-testid')).toBe('screen-root');
    expect(mountNode.firstElementChild?.getAttribute('data-theme')).toBe('light');
    expect(host.dir).toBe('ltr');

    useScreenTranslationsMock.mockReturnValue(translationsWithLanguage('ar'));
    rerender(<HomeScreen bridge={second.bridge} />);

    // The new bridge's current values are re-read during render - its
    // subscriptions only deliver future changes and never fire here.
    expect(mountNode.firstElementChild?.getAttribute('data-theme')).toBe('dark');
    expect(host.dir).toBe('rtl');

    // The old bridge's subscription was torn down and re-registered on the
    // new instance; the screen holds no language subscription of its own.
    expect(first.unsubscriptions).toHaveLength(1);
    for (const { unsubscribe } of first.unsubscriptions) {
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    }
    expect(second.subscribeToProperty).toHaveBeenCalledTimes(1);

    host.remove();
  });

  it('reacts to bridge property updates and unsubscribes on unmount', () => {
    const bridgeFixture = createMfeBridgeFixture({
      extDomainId: TEST_DOMAIN_ID,
      extensionId: TEST_INSTANCE_ID,
      initialProperties: {
        [FRONTX_SHARED_PROPERTY_THEME]: 'light',
      },
    });
    const host = document.createElement('div');
    const shadowRoot = host.attachShadow({ mode: 'open' });
    const mountNode = document.createElement('div');
    shadowRoot.appendChild(mountNode);
    document.body.appendChild(host);

    useScreenTranslationsMock.mockReturnValue(translationsWithLanguage('en'));
    const { rerender, unmount } = render(<HomeScreen bridge={bridgeFixture.bridge} />, {
      container: mountNode,
    });

    expect(mountNode.firstElementChild?.getAttribute('data-theme')).toBe('light');
    expect(host.dir).toBe('ltr');

    act(() => {
      bridgeFixture.setProperty(FRONTX_SHARED_PROPERTY_THEME, 'dark');
    });

    expect(mountNode.firstElementChild?.getAttribute('data-theme')).toBe('dark');

    // The direction follows the language the translations hook reports, so a
    // change of language is a new hook value, not a bridge property here.
    useScreenTranslationsMock.mockReturnValue(translationsWithLanguage('ar'));
    rerender(<HomeScreen bridge={bridgeFixture.bridge} />);

    expect(host.dir).toBe('rtl');

    useScreenTranslationsMock.mockReturnValue(translationsWithLanguage('en'));
    rerender(<HomeScreen bridge={bridgeFixture.bridge} />);

    expect(host.dir).toBe('ltr');

    unmount();

    expect(bridgeFixture.unsubscriptions).toHaveLength(1);
    for (const { unsubscribe } of bridgeFixture.unsubscriptions) {
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    }

    host.remove();
  });

  it('takes the host direction language from the translations hook', () => {
    const bridgeFixture = createMfeBridgeFixture({
      extDomainId: TEST_DOMAIN_ID,
      extensionId: TEST_INSTANCE_ID,
      initialProperties: {
        [FRONTX_SHARED_PROPERTY_THEME]: TEST_THEME,
      },
    });
    const host = document.createElement('div');
    const shadowRoot = host.attachShadow({ mode: 'open' });
    const mountNode = document.createElement('div');
    shadowRoot.appendChild(mountNode);
    document.body.appendChild(host);

    useScreenTranslationsMock.mockReturnValue(translationsWithLanguage('ar-EG'));
    const { rerender } = render(<HomeScreen bridge={bridgeFixture.bridge} />, {
      container: mountNode,
    });

    expect(mountNode.firstElementChild?.getAttribute('data-testid')).toBe('screen-root');
    expect(host.dir).toBe('rtl');

    useScreenTranslationsMock.mockReturnValue(translationsWithLanguage('zh-TW'));
    rerender(<HomeScreen bridge={bridgeFixture.bridge} />);

    expect(host.dir).toBe('ltr');

    host.remove();
  });
});
