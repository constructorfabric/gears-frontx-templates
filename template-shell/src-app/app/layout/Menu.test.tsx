import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { eventBus } from '@gears-frontx/react';
import type { ScreenExtension } from '../../../src/index';
import { Menu } from './Menu';
import { screenState } from '@/app/mfe/screenState';
import { menuLabels } from '@/app/mfe/menuLabels';

const mockUseFrontX = vi.fn();
const mockBootstrapSettled = vi.fn();
let mockMenuState: { collapsed: boolean } | undefined;

vi.mock('@/app/mfe/bootstrapOnce', () => ({
  bootstrapSettled: () => mockBootstrapSettled(),
}));

vi.mock('@gears-frontx/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gears-frontx/react')>()),
  useAppSelector: () => mockMenuState,
  useFrontX: () => mockUseFrontX(),
  // The menu's toggle words go through the shell word hook, which reads the
  // registry through `useTranslation`; without the provider this test does
  // not mount, the stub echoes the key verbatim, and the hook answers the
  // miss with the toggle's English fallback words.
  useTranslation: () => ({
    t: (key: string) => key,
    language: 'en',
    setLanguage: () => {},
    isRTL: false,
  }),
}));

const screenExtension = (
  id: string,
  route: string,
  order: number,
  label: string = id
): ScreenExtension => ({
  id,
  domain: 'screen-domain',
  entry: `${id}.entry`,
  route,
  presentation: { label, order },
});

/**
 * An extension the registry accepts and the menu cannot render: `presentation`
 * is asserted by a cast rather than validated anywhere on the registration
 * path, so this shape reaches the menu in a real boot.
 */
const withoutPresentation = (id: string) => ({ id, domain: 'screen-domain', entry: `${id}.entry` });

// Shaped like a real registry id - dots, tildes and all - so the test id
// assertion below stands as evidence that the id goes in verbatim rather than
// through a slug step that would flatten exactly this punctuation.
const tasks = screenExtension(
  'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.screen.v1~frontx.demo.screens.tasks.v1',
  '/tasks',
  20,
  'Tasks'
);

describe('Menu', () => {
  let language = 'en';
  let registryListeners: Set<() => void>;
  let app: {
    mfeRegistry: {
      getExtensionsForDomain: ReturnType<typeof vi.fn>;
      executeActionsChain: ReturnType<typeof vi.fn>;
    };
    i18nRegistry: {
      getLanguage: () => string;
      subscribe: (listener: () => void) => () => void;
      t: (key: string) => string;
    };
  };

  beforeEach(() => {
    registryListeners = new Set();
    app = {
      mfeRegistry: {
        getExtensionsForDomain: vi.fn().mockReturnValue([tasks]),
        executeActionsChain: vi.fn().mockReturnValue(undefined),
      },
      i18nRegistry: {
        getLanguage: () => language,
        subscribe: (listener) => {
          registryListeners.add(listener);
          return () => { registryListeners.delete(listener); };
        },
        // The menu's labels load against the language this registry reports;
        // its toggle words come from the stubbed hook. Nothing here loads a
        // dictionary, so the words echo their keys, the way a registry with
        // nothing registered answers.
        t: (key: string) => key,
      },
    };
    language = 'en';
    mockMenuState = undefined;
    vi.spyOn(menuLabels, 'load').mockResolvedValue(new Map());
    mockUseFrontX.mockReturnValue(app);
    screenState.set(undefined);
    mockBootstrapSettled.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const emptyState = () => screen.queryByText(/No screens yet/);

  /** Renders and lets the bootstrap promise the menu awaits settle. */
  const renderSettled = async () => {
    await act(async () => {
      render(<Menu />);
    });
  };

  it('mounts the screen a menu item names when that item is clicked through its test id', async () => {
    await renderSettled();

    // Driven through the test id an unattended browser run addresses this item
    // by, spelled out rather than built with `menuItemTestId`: the point is to
    // hold the published derivation - the `menu-item-` prefix and the
    // extension id verbatim after it - which a shared helper on both sides
    // would let drift unnoticed.
    await userEvent.click(screen.getByTestId(`menu-item-${tasks.id}`));

    expect(app.mfeRegistry.executeActionsChain).toHaveBeenCalledTimes(1);
    const chain = app.mfeRegistry.executeActionsChain.mock.calls[0][0] as {
      action: { payload: { subject: string } };
    };
    expect(chain.action.payload.subject).toBe(tasks.id);
  });

  it('highlights the screen that is mounted, and follows it when another replaces it', async () => {
    const other = screenExtension('ext.other', '/other', 10, 'Other');
    app.mfeRegistry.getExtensionsForDomain.mockReturnValue([other, tasks]);
    await renderSettled();

    const active = (id: string) => screen.getByTestId(`menu-item-${id}`).getAttribute('data-active');
    expect(active(tasks.id)).toBe('false');
    expect(active(other.id)).toBe('false');

    await act(async () => {
      screenState.set(tasks.id);
    });
    expect(active(tasks.id)).toBe('true');
    expect(active(other.id)).toBe('false');

    await act(async () => {
      screenState.set(other.id);
    });
    expect(active(tasks.id)).toBe('false');
    expect(active(other.id)).toBe('true');
  });

  it('marks only the mounted screen as the current page', async () => {
    const inbox = screenExtension(`${tasks.id}.inbox`, '/inbox', 30, 'Inbox');
    app.mfeRegistry.getExtensionsForDomain.mockReturnValue([tasks, inbox]);
    await renderSettled();

    await act(async () => {
      screenState.set(inbox.id);
    });

    expect(screen.getByTestId(`menu-item-${inbox.id}`).getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId(`menu-item-${tasks.id}`).hasAttribute('aria-current')).toBe(false);
  });

  it('stays blank until bootstrap has settled, then lists the registered screens', async () => {
    let finishBootstrap!: () => void;
    mockBootstrapSettled.mockReturnValue(new Promise<void>((resolve) => (finishBootstrap = resolve)));

    await renderSettled();
    expect(emptyState()).toBeNull();
    expect(screen.queryByText(tasks.presentation.label)).toBeNull();

    await act(async () => {
      finishBootstrap();
    });

    expect(screen.getByText(tasks.presentation.label)).toBeTruthy();
    expect(emptyState()).toBeNull();
  });

  it('stays blank, with no empty state, while nothing starts the bootstrap (a shell without a screen container)', async () => {
    mockBootstrapSettled.mockReturnValue(new Promise<void>(() => {}));

    await renderSettled();

    expect(screen.queryByTestId(/^menu-item-/)).toBeNull();
    expect(emptyState()).toBeNull();
    expect(app.mfeRegistry.getExtensionsForDomain).not.toHaveBeenCalled();
  });

  it('shows the empty state when bootstrap settles with nothing registered', async () => {
    app.mfeRegistry.getExtensionsForDomain.mockReturnValue([]);

    await renderSettled();

    expect(emptyState()).not.toBeNull();
    // The hint names the command that creates a screen package and keeps the
    // sentence for a project the MFE template has not been applied to yet.
    expect(screen.getByText(/npm run new:screen/)).toBeTruthy();
    expect(screen.getByText(/microfrontend template first/)).toBeTruthy();
    expect(screen.queryByText(/_blank-mfe/)).toBeNull();
    // The commands are found in a file every seeded project carries: the
    // shell's QUICK_START.md, not a root rules file the shell does not write.
    expect(screen.getByText('QUICK_START.md')).toBeTruthy();
    expect(screen.queryByText(/AGENTS\.md/)).toBeNull();
  });

  it('shows the empty state when bootstrap fails', async () => {
    mockBootstrapSettled.mockRejectedValue(new Error('manifests unavailable'));

    await renderSettled();

    expect(emptyState()).not.toBeNull();
    expect(app.mfeRegistry.getExtensionsForDomain).not.toHaveBeenCalled();
  });

  it('shows the empty state when the app carries no MFE registry at all', async () => {
    // `mfeRegistry` is optional on the app: a project without the
    // microfrontends plugin has no screens coming.
    mockUseFrontX.mockReturnValue({ ...app, mfeRegistry: undefined });

    await renderSettled();

    expect(emptyState()).not.toBeNull();
  });

  it('renders presentation labels without an i18n registry', async () => {
    mockUseFrontX.mockReturnValue({ ...app, i18nRegistry: undefined });

    await renderSettled();

    expect(screen.getByText('Tasks')).toBeTruthy();
  });

  it('still lists the well-formed screens when a sibling extension carries no presentation metadata', async () => {
    // `presentation` is asserted by a cast and checked nowhere on the path from
    // the manifest to `registry.registerExtension`; one such sibling must cost
    // only itself. Paired with a well-formed extension because a one-element
    // sort never calls the comparator that would dereference it.
    app.mfeRegistry.getExtensionsForDomain.mockReturnValue([tasks, withoutPresentation('broken')]);

    await renderSettled();

    expect(screen.getByText(tasks.presentation.label)).toBeTruthy();
    expect(emptyState()).toBeNull();
  });

  it('shows the empty state when every registered extension lacks presentation metadata', async () => {
    app.mfeRegistry.getExtensionsForDomain.mockReturnValue([
      withoutPresentation('broken-one'),
      withoutPresentation('broken-two'),
    ]);

    await renderSettled();

    expect(emptyState()).not.toBeNull();
  });

  it('loads labels on a language event without translation loaders and hides stale labels while loading', async () => {
    mockMenuState = { collapsed: true };
    let resolveFrench!: (labels: Map<string, string>) => void;
    vi.mocked(menuLabels.load).mockImplementation((code) => code === 'en'
      ? Promise.resolve(new Map([[tasks.id, 'Translated tasks']]))
      : new Promise((resolve) => { resolveFrench = resolve; }));
    await renderSettled();
    expect(screen.getByText('Translated tasks')).toBeTruthy();
    expect(screen.getByTestId(`menu-item-${tasks.id}`).getAttribute('title')).toBe('Translated tasks');

    await act(async () => {
      language = 'fr';
      eventBus.emit('i18n/language/changed', { language: 'fr' });
    });
    expect(menuLabels.load).toHaveBeenCalledWith('fr');
    expect(screen.getByText('Tasks')).toBeTruthy();
    expect(screen.getByTestId(`menu-item-${tasks.id}`).getAttribute('title')).toBe('Tasks');

    await act(async () => { resolveFrench(new Map([[tasks.id, 'Taches']])); });
    expect(screen.getByText('Taches')).toBeTruthy();
  });

  it('reloads labels after a direct registry language change and translation notification', async () => {
    vi.mocked(menuLabels.load).mockImplementation(async (code) => new Map([
      [tasks.id, code === 'fr' ? 'Taches' : 'Translated tasks'],
    ]));
    await renderSettled();
    expect(screen.getByText('Translated tasks')).toBeTruthy();

    await act(async () => {
      language = 'fr';
      registryListeners.forEach((listener) => listener());
    });

    expect(menuLabels.load).toHaveBeenCalledWith('fr');
    expect(screen.getByText('Taches')).toBeTruthy();
  });

  it('shows cached labels during the render that switches back to a loaded language', async () => {
    vi.spyOn(menuLabels, 'peek').mockImplementation((code) => code === 'en'
      ? new Map([[tasks.id, 'English tasks']])
      : new Map([[tasks.id, 'Taches']]));
    vi.mocked(menuLabels.load).mockImplementation(async (code) => new Map([
      [tasks.id, code === 'en' ? 'English tasks' : 'Taches'],
    ]));
    await renderSettled();

    await act(async () => {
      language = 'fr';
      registryListeners.forEach((listener) => listener());
    });
    expect(screen.getByText('Taches')).toBeTruthy();

    act(() => {
      language = 'en';
      registryListeners.forEach((listener) => listener());
    });
    expect(screen.getByText('English tasks')).toBeTruthy();
    expect(screen.queryByText('Tasks')).toBeNull();
  });

  it('renders the FrontX mark in the sidebar header as a 30 by 30 decorative image', async () => {
    await renderSettled();

    // The header button carries the accessible name, so the mark itself is
    // decorative and its alt text is empty.
    const logo = screen.getByAltText('');
    expect(logo.tagName).toBe('IMG');
    expect(logo.getAttribute('src')).toMatch(/frontx-mark\.svg$/);
    expect(logo.getAttribute('width')).toBe('30');
    expect(logo.getAttribute('height')).toBe('30');
  });

  it('keeps the current language when an earlier dictionary finishes late', async () => {
    let resolveEnglish!: (labels: Map<string, string>) => void;
    let resolveFrench!: (labels: Map<string, string>) => void;
    let resolveSecondEnglish!: (labels: Map<string, string>) => void;
    let englishLoads = 0;
    vi.mocked(menuLabels.load).mockImplementation((code) => {
      if (code === 'fr') return new Promise((resolve) => { resolveFrench = resolve; });
      if (englishLoads++ === 0) return new Promise((resolve) => { resolveEnglish = resolve; });
      return new Promise((resolve) => { resolveSecondEnglish = resolve; });
    });

    await renderSettled();
    expect(menuLabels.load).toHaveBeenCalledWith('en');

    await act(async () => {
      language = 'fr';
      eventBus.emit('i18n/language/changed', { language: 'fr' });
    });
    await act(async () => { resolveFrench(new Map()); });
    expect(screen.getByText('Tasks')).toBeTruthy();

    await act(async () => { resolveEnglish(new Map([[tasks.id, 'English tasks']])); });
    expect(screen.getByText('Tasks')).toBeTruthy();

    await act(async () => {
      language = 'en';
      eventBus.emit('i18n/language/changed', { language: 'en' });
    });
    expect(screen.getByText('Tasks')).toBeTruthy();

    await act(async () => { resolveSecondEnglish(new Map([[tasks.id, 'English tasks v2']])); });
    expect(screen.getByText('English tasks v2')).toBeTruthy();
  });
});
