import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import styles from './MfeScreenContainer.module.css';
import gateStyles from './MfeStyleGate.module.css';

const mockBootstrapMFE = vi.fn();
const mockUseFrontX = vi.fn();
// The release recovery seam (`releaseRecovery.ts`), replaced wholesale: the
// cases below decide what the check resolves, and the module's own suite
// covers the fetch, the latch and the navigation behind it.
const mockCheckRelease = vi.hoisted(() => vi.fn());
const mockScreenTargetUrl = vi.hoisted(() => vi.fn());
// The effect's cleanup supersedes the pending check for the failure it
// belongs to (`releaseRecovery.ts`); the cases above only watch that it is
// asked with the address the check was started with.
const mockCancelReleaseCheck = vi.hoisted(() => vi.fn());
const mockScreenDomain = { id: 'screen-domain' };
const FRONTX_SCREEN_DOMAIN = 'screen-domain';
// The popup domain the shell implements is the framework's own declaration
// (`@gears-frontx/react` is only partially mocked below), so its id is the
// real one and names the popup slot's test id through the mock.
const POPUP_DOMAIN_ID = 'gts.frontx.mfes.ext.domain.v1~frontx.screensets.layout.popup.v1';
const SCREEN_SLOT_TEST_ID = 'extension-domain-slot-screen-domain';
const POPUP_SLOT_TEST_ID = `extension-domain-slot-${POPUP_DOMAIN_ID}`;
// The unmount action type id the layer's close button and Escape send.
const FRONTX_ACTION_UNMOUNT_EXT_ID = 'gts.frontx.mfes.comm.action.v1~frontx.mfes.ext.unmount_ext.v1~';

// The style gate's error card reloads the page through this seam
// (`pageReload.ts`); jsdom implements no navigation.
const mockReloadPage = vi.hoisted(() => vi.fn());
vi.mock('./pageReload', () => ({
  reloadPage: () => mockReloadPage(),
}));

vi.mock('./bootstrap', () => ({
  bootstrapMFE: (...args: never[]) => mockBootstrapMFE(...args),
}));

// The release recovery seam (`releaseRecovery.ts`): the check's functions are
// replaced so the cases below decide what the check resolves, while the
// module's own suite covers the fetch, the latch and the navigation behind
// them; the navigation helper keeps its real rule, so the card's control is
// tested against the same document rule the automatic reload follows.
vi.mock('./releaseRecovery', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  checkReleaseAfterLoadFailure: (...args: unknown[]) => mockCheckRelease(...args),
  screenTargetUrl: (...args: unknown[]) => mockScreenTargetUrl(...args),
  cancelReleaseCheck: (...args: unknown[]) => mockCancelReleaseCheck(...args),
}));

vi.mock('@gears-frontx/react', async (importOriginal) => ({
  ...(await importOriginal<Record<string, never>>()),
  useFrontX: () => mockUseFrontX(),
  // The error state's words come from the shell namespace through
  // `useTranslation`; the stub echoes the key, which is the state the
  // component treats as "translations not loaded yet" and answers with its
  // plain-English fallback, so the assertions below stay on those words.
  useTranslation: () => ({
    t: (key: string) => key,
    language: 'en',
    setLanguage: () => {},
    isRTL: false,
  }),
}));

vi.mock('../../../src/index', async (importOriginal) => ({
  ...(await importOriginal<Record<string, never>>()),
  FRONTX_SCREEN_DOMAIN,
  screenDomain: mockScreenDomain,
}));

vi.mock('@gears-frontx/react/mfe', async (importOriginal) => ({
  ...(await importOriginal<Record<string, never>>()),
  // `ExtensionDomainSlot` itself owns starting/stopping a routed domain's
  // observer (ADR 0036, "URL ownership") — its own suite covers that; this fake
  // only stands in for the DOM root this container renders around. One slot
  // per domain is rendered (the screen domain's, and the popup domain's inside
  // the modal layer), so the test id names the domain.
  ExtensionDomainSlot: ({
    registry,
    domainId,
    className,
  }: {
    registry: { mfeRegistry: Record<string, never> } | null;
    domainId: string;
    className?: string;
  }) => (
    <div
      data-testid={`extension-domain-slot-${domainId}`}
      data-registry-present={registry ? 'yes' : 'no'}
      data-domain-id={domainId}
      data-class-name={className}
    />
  ),
}));

describe('MfeScreenContainer', () => {
  let app: { mfeRegistry: Record<string, unknown> };
  let bootstrap: { resolve: () => void; reject: (error: Error) => void };

  beforeEach(() => {
    // The bootstrap promise this component reuses across a real remount
    // (C8) is hoisted to the SUT module's own scope — resetting the module
    // registry before each test is what gives every test a fresh one,
    // instead of leaking the previous test's (already-settled) promise into
    // this one via the dynamic `import('./MfeScreenContainer')` below.
    vi.resetModules();
    // `getExtensionsForDomain` is on the mock because the container asks the
    // registry for the default screen once the bootstrap has settled; an empty
    // answer selects nothing, which is what these tests mean by "no screens".
    app = { mfeRegistry: { getExtensionsForDomain: () => [] } };
    mockUseFrontX.mockReturnValue(app);
    mockBootstrapMFE.mockReset();
    // The release check answers "the list is unchanged" unless a case says
    // otherwise, which leaves today's error state untouched.
    mockScreenTargetUrl.mockReset();
    mockScreenTargetUrl.mockReturnValue(undefined);
    mockCheckRelease.mockReset();
    mockCheckRelease.mockResolvedValue('unchanged');
    // Bootstrap settles only when a test says so, inside `act`.
    bootstrap = {
      resolve: () => {},
      reject: () => {},
    };
    mockBootstrapMFE.mockImplementation(
      () =>
        new Promise<void>((resolve, reject) => {
          bootstrap.resolve = resolve;
          bootstrap.reject = reject;
        }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function settleBootstrap(): Promise<void> {
    await act(async () => {
      bootstrap.resolve();
    });
  }

  it('renders nothing while bootstrap is pending', async () => {
    const { MfeScreenContainer } = await import('./MfeScreenContainer');

    render(<MfeScreenContainer />);

    expect(screen.queryByTestId(SCREEN_SLOT_TEST_ID)).toBeNull();
  });

  it('bootstraps the MFE runtime once across re-renders, with the domains it implements', async () => {
    const { MfeScreenContainer } = await import('./MfeScreenContainer');
    const { registerScreenDomain } = await import('./screenDomain');
    const { registerModalDomain } = await import('./modalDomain');

    const { rerender } = render(<MfeScreenContainer />);
    rerender(<MfeScreenContainer />);
    rerender(<MfeScreenContainer />);

    expect(mockBootstrapMFE).toHaveBeenCalledTimes(1);
    expect(mockBootstrapMFE).toHaveBeenCalledWith(app, [registerScreenDomain, registerModalDomain]);
  });

  it('renders the screen-domain ExtensionDomainSlot after bootstrap succeeds', async () => {
    const { MfeScreenContainer } = await import('./MfeScreenContainer');

    render(<MfeScreenContainer />);
    await settleBootstrap();

    const slot = screen.getByTestId(SCREEN_SLOT_TEST_ID);
    expect(slot.dataset.domainId).toBe(mockScreenDomain.id);
    expect(slot.dataset.registryPresent).toBe('yes');
    expect(slot.dataset.className).toBe(styles.slot);
  });

  it('reuses the settled bootstrap across a real remount rather than re-invoking it (C8)', async () => {
    const { MfeScreenContainer } = await import('./MfeScreenContainer');

    // A real remount — unmount, then a LATER, distinct `render()` — not
    // `rerender`, which reuses the same component instance and would pass
    // even with the old per-instance `useRef` guard this test targets.
    const first = render(<MfeScreenContainer />);
    await settleBootstrap();
    expect(screen.getByTestId(SCREEN_SLOT_TEST_ID)).not.toBeNull();
    first.unmount();

    await act(async () => {
      render(<MfeScreenContainer />);
    });

    expect(screen.getByTestId(SCREEN_SLOT_TEST_ID)).not.toBeNull();
    expect(mockBootstrapMFE).toHaveBeenCalledTimes(1);
  });

  it('logs the error and shows the error state when bootstrap rejects (the boot file unreachable)', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { MfeScreenContainer } = await import('./MfeScreenContainer');
    render(<MfeScreenContainer />);
    await act(async () => {
      bootstrap.reject(new Error('boom'));
    });

    expect(errorSpy).toHaveBeenCalledWith('[MFE Bootstrap] Failed to bootstrap MFE:', expect.any(Error));
    expect(screen.queryByTestId(SCREEN_SLOT_TEST_ID)).toBeNull();
    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('This screen could not be loaded');
    expect(within(alert).getByRole('button', { name: 'Retry' })).not.toBeNull();
  });

  it('reloads the page on Retry after a failed bootstrap, which is not safe to repeat in the same page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    const realLocation = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
    try {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      render(<MfeScreenContainer />);
      await act(async () => {
        bootstrap.reject(new Error('boom'));
      });
      act(() => screenLoadFailure.report('ext.orders', 'push'));

      expect(screen.getAllByRole('alert')).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

      expect(reload).toHaveBeenCalledTimes(1);
      expect(mockBootstrapMFE).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    }
  });

  describe('the style gate around the slots', () => {
    // The fake slot above is a plain div, so a fragment is mounted the way the
    // runtime does it: a host built with its shadow root and stylesheet links
    // while detached, then put into the slot. jsdom loads no stylesheet; the
    // cases fire `load` and `error` on the links themselves.
    function mountFragment(slot: HTMLElement, hrefs: string[]): HTMLLinkElement[] {
      const host = document.createElement('div');
      host.setAttribute('data-extension-id', 'fragment');
      const root = host.attachShadow({ mode: 'open' });
      const links = hrefs.map((href) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        root.appendChild(link);
        return link;
      });
      root.appendChild(document.createElement('main'));
      slot.appendChild(host);
      return links;
    }

    const gateOf = (slot: HTMLElement): HTMLElement | null => slot.closest('[data-mfe-style-gate]');

    // A stylesheet that arrives: the browser attaches the link's sheet, then
    // fires `load`; the watch counts a `load` only while the link holds it.
    function fireLoad(link: HTMLLinkElement): void {
      const sheet = { href: link.href, cssRules: [] } as unknown as CSSStyleSheet;
      Object.defineProperty(link, 'sheet', { configurable: true, get: () => sheet });
      link.dispatchEvent(new Event('load'));
    }

    beforeEach(() => {
      mockReloadPage.mockReset();
    });

    it('wraps the screen slot in a gate that stays closed while nothing is mounted', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      await act(async () => {});

      const gate = gateOf(screen.getByTestId(SCREEN_SLOT_TEST_ID));
      expect(gate).not.toBeNull();
      expect(gate?.hasAttribute('data-mfe-styles')).toBe(false);
      // The closed gate is never `inert`: what it holds stays focusable.
      expect(gate?.hasAttribute('inert')).toBe(false);
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('wraps the modal slot in a gate of its own that stays closed while nothing is mounted', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      await act(async () => {});

      const popupSlot = screen.getByTestId(POPUP_SLOT_TEST_ID);
      const gate = gateOf(popupSlot);
      expect(gate).not.toBeNull();
      expect(gate).not.toBe(gateOf(screen.getByTestId(SCREEN_SLOT_TEST_ID)));
      expect(gate?.closest('[data-modal-layer]')).not.toBeNull();
      expect(gate?.hasAttribute('data-mfe-styles')).toBe(false);
      expect(gate?.hasAttribute('inert')).toBe(false);
    });

    it('keeps a mounted screen hidden behind a loader until its stylesheets load, then shows it', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      const slot = screen.getByTestId(SCREEN_SLOT_TEST_ID);

      let links: HTMLLinkElement[] = [];
      await act(async () => {
        links = mountFragment(slot, ['/assets/screen.css']);
      });

      const gate = gateOf(slot);
      expect(gate?.hasAttribute('data-mfe-styles')).toBe(false);
      expect(gate?.hasAttribute('inert')).toBe(false);
      // The watch marks the host it discovered while the gate is closed: the
      // closed-gate CSS reads the mark to take the pointer away.
      const host = slot.querySelector('[data-extension-id]');
      expect(host?.hasAttribute('data-mfe-style-gate-host')).toBe(true);
      expect(screen.getByRole('status').textContent).toBe('Loading');

      await act(async () => {
        fireLoad(links[0]);
      });

      expect(gate?.getAttribute('data-mfe-styles')).toBe('applied');
      expect(gate?.hasAttribute('inert')).toBe(false);
      expect(host?.hasAttribute('data-mfe-style-gate-host')).toBe(false);
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('marks the frame failed and renders the error card in place of a screen whose stylesheet fails, and its Retry reloads the page', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      const slot = screen.getByTestId(SCREEN_SLOT_TEST_ID);

      let links: HTMLLinkElement[] = [];
      await act(async () => {
        links = mountFragment(slot, ['/assets/missing.css']);
      });
      await act(async () => {
        links[0].dispatchEvent(new Event('error'));
      });

      // The gate reads `failed`, not merely without `applied`: the failure is
      // in the DOM at once, before React's state lands.
      expect(gateOf(slot)?.getAttribute('data-mfe-styles')).toBe('failed');
      // The frame carries the failed class, the class whose rule takes the
      // gate out of layout; that layout is measured in the browser e2e case.
      expect(gateOf(slot)?.parentElement?.className).toContain(gateStyles.frameFailed);
      const alert = screen.getByRole('alert');
      // The card says what is known, that the styles did not load, and
      // points at no cause the shell cannot see.
      expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('This screen could not be shown');
      expect(within(alert).getByText('Its styles could not be loaded.')).toBeTruthy();
      expect(within(alert).queryByText(/connection/i)).toBeNull();

      fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
      expect(mockReloadPage).toHaveBeenCalledTimes(1);
    });

    it('marks the failed card of a screen gate, and the mark goes when a late stylesheet opens the screen', async () => {
      vi.useFakeTimers();
      try {
        const { MfeScreenContainer } = await import('./MfeScreenContainer');
        render(<MfeScreenContainer />);
        await settleBootstrap();
        const slot = screen.getByTestId(SCREEN_SLOT_TEST_ID);

        let links: HTMLLinkElement[] = [];
        await act(async () => {
          links = mountFragment(slot, ['/assets/slow.css?token=secret#frag']);
        });
        // The bound passes without the sheet: the gate fails.
        await act(async () => {
          vi.advanceTimersByTime(10_000);
        });

        const wrapper = screen.getByRole('alert').parentElement as HTMLElement;
        expect(wrapper.getAttribute('data-frontx-screen-load-failed')).toBe('');
        expect(wrapper.getAttribute('data-frontx-screen-load-stage')).toBe('styles');
        expect(wrapper.getAttribute('data-frontx-screen-load-message')).toBe(
          "the screen's stylesheets did not load",
        );
        // The sheet's address may hold a secret: the mark and the card, the
        // two things the shell writes on the page, name the failure without
        // the address it came from. `outerHTML` is no check here: it holds no
        // shadow tree, where the address lives.
        for (const name of wrapper
          .getAttributeNames()
          .filter((attributeName) => attributeName.startsWith('data-frontx-screen-load-'))) {
          expect(wrapper.getAttribute(name)).not.toContain('token=secret');
        }
        const card = screen.getByRole('alert');
        expect(card.textContent).not.toContain('token=secret');
        for (const name of card.getAttributeNames()) {
          expect(card.getAttribute(name)).not.toContain('token=secret');
        }

        // A stylesheet that still loads later opens the screen: the card and
        // its mark go with the failure.
        await act(async () => {
          fireLoad(links[0]);
        });

        expect(screen.queryByRole('alert')).toBeNull();
        expect(document.querySelector('[data-frontx-screen-load-stage]')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('logs the cause of a failed screen gate once, with the sheet addresses without their query and hash', async () => {
      vi.useFakeTimers();
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const { MfeScreenContainer } = await import('./MfeScreenContainer');
        render(<MfeScreenContainer />);
        await settleBootstrap();
        const slot = screen.getByTestId(SCREEN_SLOT_TEST_ID);

        await act(async () => {
          mountFragment(slot, ['/assets/missing.css?token=secret#frag']);
        });
        // The bound passes without the sheet: the gate fails, and the bound
        // names the sheet that never arrived.
        await act(async () => {
          vi.advanceTimersByTime(10_000);
        });

        expect(errorSpy).toHaveBeenCalledTimes(1);
        const [cause, ...addresses] = errorSpy.mock.calls[0];
        expect(cause).toBe('[MFE Bootstrap] Failed to load the styles of a screen');
        expect(addresses).toHaveLength(1);
        expect(String(addresses[0])).toContain('/assets/missing.css');
        // The address may hold a secret: the log names the sheet without its
        // query and hash.
        expect(String(addresses[0])).not.toContain('token=secret');
        expect(String(addresses[0])).not.toContain('frag');

        // The failure stands: no second line while nothing changes.
        await act(async () => {
          vi.advanceTimersByTime(10_000);
        });
        expect(errorSpy).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('logs a failed screen gate without addresses when the watch knows none', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      const slot = screen.getByTestId(SCREEN_SLOT_TEST_ID);

      // A style element whose import failed: the watch knows that an import
      // did not arrive, and no address of it.
      let style: HTMLStyleElement;
      await act(async () => {
        const host = document.createElement('div');
        const root = host.attachShadow({ mode: 'open' });
        style = document.createElement('style');
        style.textContent = '@import url("/assets/x.css");';
        root.appendChild(style);
        slot.appendChild(host);
      });
      await act(async () => {
        style!.dispatchEvent(new Event('error'));
      });

      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith('[MFE Bootstrap] Failed to load the styles of a screen');
    });

    it('names only the sheet that failed while another is still on its way', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      const slot = screen.getByTestId(SCREEN_SLOT_TEST_ID);
      let links: HTMLLinkElement[] = [];
      await act(async () => {
        links = mountFragment(slot, ['/assets/missing.css', '/assets/slow.css']);
      });
      await act(async () => {
        links[0].dispatchEvent(new Event('error'));
      });

      // One line, and one address: the sheet whose error was seen. The
      // failure is reported once and names only the sheets the watch knows
      // then; the bound has not passed here, so the one still on its way is
      // not named.
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        '[MFE Bootstrap] Failed to load the styles of a screen',
        expect.stringMatching(/\/assets\/missing\.css$/),
      );
    });

    it('the modal gate logs nothing and writes no page mark when its stylesheets fail', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const MODAL_ID =
        'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.popup.v1~frontx.example.modals.terms.v1';
      app.mfeRegistry = {
        getExtensionsForDomain: (domainId: string) =>
          domainId === POPUP_DOMAIN_ID
            ? [{ id: MODAL_ID, presentation: { label: 'Terms of use', size: 'medium', cancelable: false } }]
            : [],
        executeActionsChain: vi.fn(),
      } as never;
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { modalState } = await import('./modalDomain');
      render(<MfeScreenContainer />);
      await settleBootstrap();

      const popupSlot = screen.getByTestId(POPUP_SLOT_TEST_ID);
      let links: HTMLLinkElement[] = [];
      await act(async () => {
        links = mountFragment(popupSlot, ['/assets/missing.css']);
        modalState.set(MODAL_ID);
      });
      await act(async () => {
        links[0].dispatchEvent(new Event('error'));
      });
      const wrapper = within(screen.getByRole('dialog')).getByRole('alert').parentElement as HTMLElement;

      // A modal's styles are decoration: the gate fails into the error card
      // without a console line, and the page mark of a failed screen stays
      // the screen gate's alone.
      expect(errorSpy).not.toHaveBeenCalled();
      expect(wrapper.hasAttribute('data-frontx-screen-load-failed')).toBe(false);
      expect(wrapper.hasAttribute('data-frontx-screen-load-stage')).toBe(false);
      expect(wrapper.hasAttribute('data-frontx-screen-load-message')).toBe(false);
    });

    it('keeps a mounted modal hidden while its stylesheets travel, and the panel still takes focus', async () => {
      const MODAL_ID =
        'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.popup.v1~frontx.example.modals.terms.v1';
      app.mfeRegistry = {
        getExtensionsForDomain: (domainId: string) =>
          domainId === POPUP_DOMAIN_ID
            ? [{ id: MODAL_ID, presentation: { label: 'Terms of use', size: 'medium', cancelable: false } }]
            : [],
        executeActionsChain: vi.fn(),
      } as never;
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { modalState } = await import('./modalDomain');
      render(<MfeScreenContainer />);
      await settleBootstrap();

      const popupSlot = screen.getByTestId(POPUP_SLOT_TEST_ID);
      let links: HTMLLinkElement[] = [];
      await act(async () => {
        links = mountFragment(popupSlot, ['/assets/modal.css']);
        modalState.set(MODAL_ID);
      });

      const dialog = screen.getByRole('dialog');
      expect(gateOf(popupSlot)?.hasAttribute('data-mfe-styles')).toBe(false);
      expect(within(dialog).getByRole('status')).not.toBeNull();
      // No ancestor of the dialog is made `inert`: the closed gate is not,
      // and the panel keeps taking focus.
      expect(dialog.closest('[inert]')).toBeNull();
      expect(dialog.contains(document.activeElement)).toBe(true);

      await act(async () => {
        fireLoad(links[0]);
      });
      expect(gateOf(popupSlot)?.getAttribute('data-mfe-styles')).toBe('applied');
    });
  });

  describe('a screen that failed to load', () => {
    it('shows the error state once a screen failure is reported', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      render(<MfeScreenContainer />);
      await settleBootstrap();

      act(() => screenLoadFailure.report('ext.orders', 'push'));
      // The failure's release check answers (unchanged here), and only then
      // does the card render.
      await act(async () => {});

      const alert = screen.getByRole('alert');
      expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('This screen could not be loaded');
      expect(within(alert).getByRole('button', { name: 'Retry' })).not.toBeNull();
    });

    it.each(['push', 'replace', 'none'] as const)(
      'mounts the screen again on Retry with the failed action history intent (%s)',
      async (history) => {
        const executeActionsChain = vi.fn();
        app.mfeRegistry = { getExtensionsForDomain: () => [], executeActionsChain } as never;
        const { MfeScreenContainer } = await import('./MfeScreenContainer');
        const { screenLoadFailure } = await import('./screenLoadFailure');
        render(<MfeScreenContainer />);
        await settleBootstrap();
        act(() => screenLoadFailure.report('ext.orders', history));
        // The failure's release check answers (unchanged here), and only then
        // does the card with the Retry control render.
        await act(async () => {});

        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

        expect(executeActionsChain).toHaveBeenCalledWith({
          action: {
            type: 'gts.frontx.mfes.comm.action.v1~frontx.mfes.ext.mount_ext.v1~',
            target: FRONTX_SCREEN_DOMAIN,
            payload: { subject: 'ext.orders', history },
          },
        });
        expect(screen.queryByRole('alert')).toBeNull();
      },
    );

    it('drops the error state when a history step leaves the failed navigation', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      act(() => screenLoadFailure.report('ext.orders', 'push'));
      // The failure's release check answers (unchanged here), and only then
      // does the card render; the history step must drop it again.
      await act(async () => {});
      expect(screen.getByRole('alert')).not.toBeNull();

      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });

      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('starts the new visit before a popstate listener added earlier mounts the new address', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      let visitSeenByRouter: number | undefined;
      // Stands in for the router, which subscribes in the bubble phase; added
      // first, so only the phase decides the order.
      const router = () => {
        visitSeenByRouter = screenLoadFailure.visit();
      };
      window.addEventListener('popstate', router);
      try {
        render(<MfeScreenContainer />);
        await settleBootstrap();
        const before = screenLoadFailure.visit();

        act(() => {
          window.dispatchEvent(new PopStateEvent('popstate'));
        });

        expect(visitSeenByRouter).toBe(before + 1);
      } finally {
        window.removeEventListener('popstate', router);
      }
    });

    it('renders the error state the app passes in', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      const Custom = ({ onRetry }: { onRetry: () => void }) => (
        <button type="button" onClick={onRetry}>
          custom error state
        </button>
      );
      render(<MfeScreenContainer LoadFailed={Custom} />);
      await settleBootstrap();

      act(() => screenLoadFailure.report('ext.orders', 'push'));
      // The failure's release check answers (unchanged here), and only then
      // does the card render.
      await act(async () => {});

      expect(screen.getByRole('button', { name: 'custom error state' })).not.toBeNull();
      // The wrapper is what carries the load-failure gutter (the errorState
      // rule in MfeScreenContainer.module.css): the custom content has to sit
      // directly inside it, or the state loses its padding with this suite
      // still green (jsdom runs no cascade, so only the structure pins it).
      const errorButton = screen.getByRole('button', { name: 'custom error state' });
      expect(errorButton.parentElement?.className).toBe(styles.errorState);
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  describe('the page mark of a failed screen', () => {
    /** The three attributes of one element, read the way a check outside the page reads them. */
    function markOf(element: Element | null): { failed: string | null; stage: string | null; message: string | null } {
      return {
        failed: element?.getAttribute('data-frontx-screen-load-failed') ?? null,
        stage: element?.getAttribute('data-frontx-screen-load-stage') ?? null,
        message: element?.getAttribute('data-frontx-screen-load-message') ?? null,
      };
    }

    const containerMark = () => markOf(document.querySelector('[data-mfe-screen-container]'));
    const emptyMark = { failed: null, stage: null, message: null };

    it('marks the container from the moment a mount failure is reported, before the release check answers', async () => {
      // The check never answers: the card waits for it, the mark does not.
      mockCheckRelease.mockImplementation(() => new Promise<'unchanged' | 'reloading' | 'new-version'>(() => {}));
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      render(<MfeScreenContainer />);
      await settleBootstrap();

      act(() => screenLoadFailure.report('ext.orders', 'push'));
      await act(async () => {});

      expect(screen.queryByRole('alert')).toBeNull();
      expect(containerMark()).toEqual({
        failed: 'ext.orders',
        stage: 'mount',
        message: 'the screen could not be loaded',
      });
    });

    it('clears the mark when Retry is pressed', async () => {
      const executeActionsChain = vi.fn();
      app.mfeRegistry = { getExtensionsForDomain: () => [], executeActionsChain } as never;
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      act(() => screenLoadFailure.report('ext.orders', 'push'));
      await act(async () => {});
      expect(containerMark().stage).toBe('mount');

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await act(async () => {});

      expect(executeActionsChain).toHaveBeenCalledTimes(1);
      expect(containerMark()).toEqual(emptyMark);
    });

    it('leaves no attribute after leaving the failed screen for another', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      act(() => screenLoadFailure.report('ext.orders', 'push'));
      await act(async () => {});
      expect(containerMark().stage).toBe('mount');

      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });

      expect(containerMark()).toEqual(emptyMark);
    });

    it('marks a failed bootstrap with an empty id, and the error text stays out of the page', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      render(<MfeScreenContainer />);
      await act(async () => {
        bootstrap.reject(new Error('boot file at https://host.example/boot.json?token=secret unreachable'));
      });

      expect(containerMark()).toEqual({
        failed: '',
        stage: 'bootstrap',
        message: 'the shell could not start its screens',
      });
      // A failed bootstrap wins over a mount failure: its mark and its card
      // stay up whatever the screen domain reports afterwards.
      const { screenLoadFailure } = await import('./screenLoadFailure');
      act(() => screenLoadFailure.report('ext.orders', 'push'));
      expect(containerMark().stage).toBe('bootstrap');
      // The error may name an address with a secret: nothing of it reaches the
      // document, only the fixed text of the stage.
      expect(document.documentElement.outerHTML).not.toContain('token=secret');
      expect(document.documentElement.outerHTML).not.toContain('unreachable');
    });
  });

  describe('the release recovery of a failed screen', () => {
    /** The address `screenTargetUrl` builds for the failed extension, as the module's own suite covers it. */
    const TARGET_URL = 'https://site.example/app/?screen=orders';

    /** Renders the settled container and reports one failed screen mount. */
    async function renderWithFailedScreen(): Promise<void> {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      act(() => screenLoadFailure.report('ext.orders', 'push'));
      // The check's outcome lands on the render through a promise.
      await act(async () => {});
    }

    /** Renders the settled container, reports one failed screen mount, and holds the check's answer. */
    async function renderWithPendingCheck(): Promise<{
      answer: (outcome: 'unchanged' | 'reloading' | 'new-version') => void;
      reportFailure: (extensionId: string) => void;
    }> {
      let answer!: (outcome: 'unchanged' | 'reloading' | 'new-version') => void;
      mockCheckRelease.mockImplementation(
        () =>
          new Promise<'unchanged' | 'reloading' | 'new-version'>((resolve) => {
            answer = resolve;
          }),
      );
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      act(() => screenLoadFailure.report('ext.orders', 'push'));
      return { answer, reportFailure: (extensionId: string) => act(() => screenLoadFailure.report(extensionId, 'push')) };
    }

    it('renders no card at all while the check for this failure has not answered', async () => {
      const { answer } = await renderWithPendingCheck();

      // Neither card is in the document: a card shown before the answer would
      // only be replaced by the answer's own card.
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();

      await act(async () => {
        answer('unchanged');
      });
      expect(screen.getByRole('alert')).not.toBeNull();
      expect(screen.getByRole('button', { name: 'Retry' })).not.toBeNull();
    });

    it('shows the new-version card once the pending check answers new-version', async () => {
      const { answer } = await renderWithPendingCheck();

      await act(async () => {
        answer('new-version');
      });

      const alert = screen.getByRole('alert');
      expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('A new version is available');
      expect(within(alert).getByRole('button', { name: 'Reload' })).not.toBeNull();
    });

    it('asks the release check once, with the address built from the failed extension', async () => {
      mockScreenTargetUrl.mockReturnValue(TARGET_URL);
      await renderWithFailedScreen();

      expect(mockScreenTargetUrl).toHaveBeenCalledWith('ext.orders');
      expect(mockCheckRelease).toHaveBeenCalledTimes(1);
      expect(mockCheckRelease).toHaveBeenCalledWith({ targetUrl: TARGET_URL });
    });

    it('keeps today\'s card when the check says the list is unchanged', async () => {
      mockCheckRelease.mockResolvedValue('unchanged');
      await renderWithFailedScreen();

      const alert = screen.getByRole('alert');
      expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('This screen could not be loaded');
      expect(within(alert).getByRole('button', { name: 'Retry' })).not.toBeNull();
    });

    it('shows no card while the page reloads itself for the new release', async () => {
      mockCheckRelease.mockResolvedValue('reloading');
      await renderWithFailedScreen();

      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('puts the new-version card up when the reload does not happen within the grace', async () => {
      vi.useFakeTimers();
      const assign = vi.fn();
      const realLocation = window.location;
      Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, assign } });
      try {
        mockScreenTargetUrl.mockReturnValue(TARGET_URL);
        mockCheckRelease.mockResolvedValue('reloading');
        const { MfeScreenContainer } = await import('./MfeScreenContainer');
        const { screenLoadFailure } = await import('./screenLoadFailure');
        render(<MfeScreenContainer />);
        await settleBootstrap();
        act(() => screenLoadFailure.report('ext.orders', 'push'));
        await act(async () => {});
        expect(screen.queryByRole('alert')).toBeNull();

        // Inside the grace the visit still sees no card: the navigation is
        // expected to take the page away.
        act(() => {
          vi.advanceTimersByTime(2999);
        });
        expect(screen.queryByRole('alert')).toBeNull();

        // The navigation did not happen (a cancelled beforeunload prompt, a
        // blocked navigation): the card comes back, and its Reload control
        // targets the address the check was started with.
        act(() => {
          vi.advanceTimersByTime(1);
        });
        const alert = screen.getByRole('alert');
        expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('A new version is available');
        expect(within(alert).queryByRole('button', { name: 'Retry' })).toBeNull();
        fireEvent.click(within(alert).getByRole('button', { name: 'Reload' }));
        expect(assign).toHaveBeenCalledTimes(1);
        expect(assign).toHaveBeenCalledWith(TARGET_URL);
      } finally {
        Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
        vi.useRealTimers();
      }
    });

    it('leaves nothing from an older failure when a new failure comes before the grace ends', async () => {
      vi.useFakeTimers();
      try {
        mockScreenTargetUrl.mockReturnValue(TARGET_URL);
        mockCheckRelease.mockResolvedValueOnce('reloading').mockResolvedValueOnce('unchanged');
        const { MfeScreenContainer } = await import('./MfeScreenContainer');
        const { screenLoadFailure } = await import('./screenLoadFailure');
        render(<MfeScreenContainer />);
        await settleBootstrap();
        act(() => screenLoadFailure.report('ext.orders', 'push'));
        await act(async () => {});
        act(() => {
          vi.advanceTimersByTime(1000);
        });

        // Another screen fails: the old failure's grace must not put its
        // new-version card up over the new one.
        act(() => screenLoadFailure.report('ext.billing', 'push'));
        await act(async () => {});
        act(() => {
          vi.advanceTimersByTime(3000);
        });

        expect(screen.queryByText('A new version is available')).toBeNull();
        expect(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' })).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('leaves nothing behind when the container unmounts inside the grace', async () => {
      vi.useFakeTimers();
      try {
        mockScreenTargetUrl.mockReturnValue(TARGET_URL);
        mockCheckRelease.mockResolvedValue('reloading');
        const { MfeScreenContainer } = await import('./MfeScreenContainer');
        const { screenLoadFailure } = await import('./screenLoadFailure');
        const view = render(<MfeScreenContainer />);
        await settleBootstrap();
        act(() => screenLoadFailure.report('ext.orders', 'push'));
        await act(async () => {});
        act(() => {
          vi.advanceTimersByTime(1000);
        });

        view.unmount();
        act(() => {
          vi.advanceTimersByTime(3000);
        });

        expect(screen.queryByRole('alert')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('offers the new version and a Reload control when the check says a new version is available', async () => {
      mockScreenTargetUrl.mockReturnValue(TARGET_URL);
      mockCheckRelease.mockResolvedValue('new-version');
      const assign = vi.fn();
      const realLocation = window.location;
      Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, assign } });
      try {
        await renderWithFailedScreen();

        const alert = screen.getByRole('alert');
        expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('A new version is available');
        expect(within(alert).queryByRole('button', { name: 'Retry' })).toBeNull();
        // The control fetches the requested screen's address and reads and
        // writes no latch (`releaseRecovery.ts`).
        fireEvent.click(within(alert).getByRole('button', { name: 'Reload' }));
        expect(assign).toHaveBeenCalledTimes(1);
        expect(assign).toHaveBeenCalledWith(TARGET_URL);
      } finally {
        Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
      }
    });

    it('loads a document when the card\'s Reload targets the current address with a fragment', async () => {
      // No screen address can be derived, so the card's target falls back to
      // the live address - which a failed mount can leave carrying a fragment.
      const liveAddress = `${TARGET_URL}#section`;
      mockScreenTargetUrl.mockReturnValue(liveAddress);
      mockCheckRelease.mockResolvedValue('new-version');
      const reload = vi.fn();
      const assign = vi.fn();
      const realLocation = window.location;
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...realLocation, href: TARGET_URL, reload, assign },
      });
      try {
        await renderWithFailedScreen();

        fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Reload' }));

        // An assign onto the current address apart from its fragment only
        // moves the fragment: no document is fetched, and the tab would sit
        // on the old release with the card still up. The document reloads.
        expect(reload).toHaveBeenCalledTimes(1);
        expect(assign).not.toHaveBeenCalled();
      } finally {
        Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
      }
    });

    it('renders the new-version card the app passes in, not the plain one', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      const Custom = ({ onReload }: { onReload: () => void }) => (
        <button type="button" onClick={onReload}>
          custom new-version control
        </button>
      );
      mockCheckRelease.mockResolvedValue('new-version');
      render(<MfeScreenContainer NewVersion={Custom} />);
      await settleBootstrap();

      act(() => screenLoadFailure.report('ext.orders', 'push'));
      await act(async () => {});

      expect(screen.getByRole('button', { name: 'custom new-version control' })).not.toBeNull();
      // The plain card's words are nowhere: the app's card replaced them.
      expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    });

    it('shows the failure card for a later failure whose check found no new release', async () => {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { screenLoadFailure } = await import('./screenLoadFailure');
      mockCheckRelease.mockResolvedValueOnce('new-version').mockResolvedValueOnce('unchanged');
      render(<MfeScreenContainer />);
      await settleBootstrap();

      act(() => screenLoadFailure.report('ext.orders', 'push'));
      await act(async () => {});
      expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('A new version is available');

      // Another screen fails, and this time the list has not changed: the
      // earlier answer belongs to the earlier failure and must not carry over.
      act(() => screenLoadFailure.report('ext.billing', 'push'));
      await act(async () => {});
      expect(screen.getByRole('button', { name: 'Retry' })).not.toBeNull();
      expect(screen.queryByText('A new version is available')).toBeNull();
    });
  });

  describe('the modal layer', () => {
    // jsdom lays nothing out: every element has no client rects, and it has no
    // checkVisibility(). The layer's Tab wrap asks whether a control is
    // rendered, so this block gives jsdom a checkVisibility() that answers from
    // the computed styles of the element and its ancestors, through shadow
    // hosts, the way a browser does for display and visibility.
    const ownCheckVisibility = Object.getOwnPropertyDescriptor(Element.prototype, 'checkVisibility');
    const isRendered = (element: Element): boolean => {
      if (getComputedStyle(element).visibility === 'hidden') return false;
      for (let node: Element | null = element; node; ) {
        if (getComputedStyle(node).display === 'none') return false;
        const root = node.getRootNode();
        node = node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
      }
      return true;
    };
    beforeAll(() => {
      Element.prototype.checkVisibility = function checkVisibility(this: Element) {
        return isRendered(this);
      };
    });
    afterAll(() => {
      if (ownCheckVisibility) Object.defineProperty(Element.prototype, 'checkVisibility', ownCheckVisibility);
      else delete (Element.prototype as Partial<Element>).checkVisibility;
    });

    // A modal extension as the registry hands it out (no `route`): the
    // derived modal type requires `label`, `size` and `cancelable`.
    const MODAL_EXTENSION_ID =
      'gts.frontx.mfes.ext.extension.v1~frontx.screensets.layout.popup.v1~frontx.example.modals.terms.v1';

    function stubRegistry(modalExtension?: {
      id: string;
      presentation: { label: string; size: string; cancelable: boolean };
    }) {
      const executeActionsChain = vi.fn();
      app.mfeRegistry = {
        // The default-screen selection asks for the screen domain and must
        // find nothing; the modal layer asks for the popup domain.
        getExtensionsForDomain: (domainId: string) =>
          domainId === POPUP_DOMAIN_ID && modalExtension ? [modalExtension] : [],
        executeActionsChain,
      } as never;
      return executeActionsChain;
    }

    async function renderSettledLayer() {
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { modalState } = await import('./modalDomain');
      render(<MfeScreenContainer />);
      await settleBootstrap();
      return { modalState };
    }

    it('renders the popup-domain slot in a closed layer after bootstrap succeeds', async () => {
      stubRegistry();
      await renderSettledLayer();

      const popupSlot = screen.getByTestId(POPUP_SLOT_TEST_ID);
      expect(popupSlot.dataset.domainId).toBe(POPUP_DOMAIN_ID);
      expect(popupSlot.dataset.className).toBe(styles.modalSlot);

      const layer = document.querySelector('[data-modal-layer]');
      expect(layer).not.toBeNull();
      expect(layer?.getAttribute('data-modal-open')).toBe('false');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('presents a mounted modal as a dialog the presentation describes', async () => {
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Terms of use', size: 'full', cancelable: true },
      });
      const { modalState } = await renderSettledLayer();

      act(() => modalState.set(MODAL_EXTENSION_ID));

      const dialog = screen.getByRole('dialog');
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(dialog.getAttribute('aria-label')).toBe('Terms of use');
      // size "full": the layer carries the covers-the-viewport presentation.
      expect(dialog.className).toContain(styles.modalFull);
      expect(within(dialog).getByTestId(POPUP_SLOT_TEST_ID)).not.toBeNull();
    });

    it('closes the layer again when the modal unmounts', async () => {
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Terms of use', size: 'full', cancelable: true },
      });
      const { modalState } = await renderSettledLayer();

      act(() => modalState.set(MODAL_EXTENSION_ID));
      act(() => modalState.set(undefined));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.querySelector('[data-modal-layer]')?.getAttribute('data-modal-open')).toBe('false');
    });

    it('a cancelable modal closes from the UI: the close button and Escape send unmount_ext for it', async () => {
      const executeActionsChain = stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Terms of use', size: 'full', cancelable: true },
      });
      const { modalState } = await renderSettledLayer();
      act(() => modalState.set(MODAL_EXTENSION_ID));

      fireEvent.click(screen.getByRole('button', { name: 'Close' }));

      expect(executeActionsChain).toHaveBeenCalledTimes(1);
      expect(executeActionsChain).toHaveBeenCalledWith({
        action: {
          type: FRONTX_ACTION_UNMOUNT_EXT_ID,
          target: POPUP_DOMAIN_ID,
          payload: { subject: MODAL_EXTENSION_ID },
        },
      });

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(executeActionsChain).toHaveBeenCalledTimes(2);
      expect(executeActionsChain).toHaveBeenLastCalledWith({
        action: {
          type: FRONTX_ACTION_UNMOUNT_EXT_ID,
          target: POPUP_DOMAIN_ID,
          payload: { subject: MODAL_EXTENSION_ID },
        },
      });
    });

    it('Tab and Shift+Tab wrap between the first and last controls, across the modal shadow root', async () => {
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Terms of use', size: 'medium', cancelable: true },
      });
      const { modalState } = await renderSettledLayer();
      act(() => modalState.set(MODAL_EXTENSION_ID));

      // The modal renders into a shadow root inside the slot, as the runtime
      // mounts an extension; the close button is the layer's own first control.
      const host = document.createElement('div');
      screen.getByTestId(POPUP_SLOT_TEST_ID).appendChild(host);
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = '<input name="user" /><button type="submit">Sign in</button>';
      // The slot's style gate opens in a mutation observer callback, a
      // microtask after the fragment is mounted, before the browser paints
      // and so before any key can be pressed; let it run.
      await act(async () => {});
      const submit = shadow.querySelector('button') as HTMLButtonElement;
      const close = screen.getByRole('button', { name: 'Close' });

      // Tab past the last control (inside the shadow root) goes to the first.
      submit.focus();
      expect(shadow.activeElement).toBe(submit);
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(close);

      // Shift+Tab from the first control goes to the last, inside the shadow root.
      expect(fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })).toBe(false);
      expect(document.activeElement).toBe(host);
      expect(shadow.activeElement).toBe(submit);

      // Between the two the browser moves focus on its own.
      (shadow.querySelector('input') as HTMLInputElement).focus();
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(true);
    });

    it('the Tab wrap counts only real tab stops: hidden inputs and CSS-hidden controls are skipped', async () => {
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Terms of use', size: 'medium', cancelable: true },
      });
      const { modalState } = await renderSettledLayer();
      act(() => modalState.set(MODAL_EXTENSION_ID));

      // The form ends with controls Tab never stops at: a hidden input, a
      // CSS-hidden one, one under a display:none wrapper, an invisible one and
      // a disabled one. The submit button is the last real tab stop.
      const host = document.createElement('div');
      screen.getByTestId(POPUP_SLOT_TEST_ID).appendChild(host);
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML =
        '<input name="user" /><button type="submit">Sign in</button>' +
        '<input type="hidden" name="csrf" value="t" />' +
        '<input name="trap" style="display: none" />' +
        '<div style="display: none"><input name="nested" /></div>' +
        '<input name="ghost" style="visibility: hidden" />' +
        '<input name="off" disabled />';
      // The slot's style gate opens in a mutation observer callback, a
      // microtask after the fragment is mounted, before the browser paints
      // and so before any key can be pressed; let it run.
      await act(async () => {});
      const submit = shadow.querySelector('button') as HTMLButtonElement;
      const close = screen.getByRole('button', { name: 'Close' });

      // Tab from the submit button wraps to the first control.
      submit.focus();
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(close);

      // Shift+Tab from the first control lands on the submit button, not on
      // the hidden input after it.
      expect(fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })).toBe(false);
      expect(shadow.activeElement).toBe(submit);
    });

    it('while the modal style gate is closed, Tab and Shift+Tab move between the panel and the close button, never into the hidden content', async () => {
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Terms of use', size: 'medium', cancelable: true },
      });
      const { modalState } = await renderSettledLayer();
      act(() => modalState.set(MODAL_EXTENSION_ID));

      // What a mounted fragment whose stylesheets are still on their way
      // leaves in the slot: focusable content the closed gate hides. No shadow
      // root, so the gate has no host to read and stays closed.
      const slot = screen.getByTestId(POPUP_SLOT_TEST_ID);
      slot.innerHTML = '<input name="hidden-field" /><button type="button">Hidden action</button>';
      await act(async () => {});

      const gate = document.querySelector('[data-mfe-style-gate]');
      expect(gate).not.toBeNull();
      // Closed: the watch has written no applied mark on it.
      expect(gate?.hasAttribute('data-mfe-styles')).toBe(false);
      // The content is not hidden the way the walk above usually skips it:
      // rendered, not disabled, no negative tabindex. Only the closed gate
      // hides it.
      const hiddenField = slot.querySelector('input') as HTMLInputElement;
      const hiddenAction = slot.querySelector('button') as HTMLButtonElement;
      expect(hiddenField.checkVisibility()).toBe(true);
      expect(hiddenField.tabIndex).toBe(0);

      const panel = screen.getByRole('dialog').querySelector(
        'div[tabindex="-1"]',
      ) as HTMLDivElement;
      const close = screen.getByRole('button', { name: 'Close' });

      // The panel holds focus when the modal opens.
      panel.focus();
      expect(document.activeElement).toBe(panel);

      // Tab from the panel goes to the close button, not into the gate.
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(close);

      // Tab from the close button wraps back to the panel.
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(panel);

      // Shift+Tab from the panel goes to the close button.
      expect(fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })).toBe(false);
      expect(document.activeElement).toBe(close);

      // Shift+Tab from the close button wraps back to the panel.
      expect(fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })).toBe(false);
      expect(document.activeElement).toBe(panel);

      // Focus preserved inside the closed gate (a fragment's own focus that
      // survived the close) leaves it on Tab: to the panel, never to the
      // hidden action after it, and the native default is prevented.
      hiddenField.focus();
      expect(document.activeElement).toBe(hiddenField);
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(panel);
      expect(document.activeElement).not.toBe(hiddenAction);

      // And Shift+Tab from the hidden field steps back to the close button.
      hiddenField.focus();
      expect(fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })).toBe(false);
      expect(document.activeElement).toBe(close);
      expect(document.activeElement).not.toBe(hiddenAction);
    });

    it('a non-cancelable modal with a closed gate keeps Tab on the panel', async () => {
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Session locked', size: 'medium', cancelable: false },
      });
      const { modalState } = await renderSettledLayer();
      act(() => modalState.set(MODAL_EXTENSION_ID));

      const slot = screen.getByTestId(POPUP_SLOT_TEST_ID);
      slot.innerHTML = '<input name="hidden-field" />';
      await act(async () => {});
      expect(document.querySelector('[data-mfe-style-gate]')?.hasAttribute('data-mfe-styles')).toBe(
        false,
      );

      const panel = screen.getByRole('dialog').querySelector(
        'div[tabindex="-1"]',
      ) as HTMLDivElement;
      panel.focus();
      // No close button: the panel is the only allowed control, and Tab from
      // it is prevented instead of moving into the hidden content or out of
      // the layer.
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(panel);

      // Tab from the hidden content comes back to the panel too.
      const hiddenField = slot.querySelector('input') as HTMLInputElement;
      hiddenField.focus();
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(panel);
    });

    // A fragment whose one stylesheet fails: the gate stays closed and the
    // error card with its Retry is shown beside it, outside the gate.
    async function failModalStylesheet(): Promise<HTMLInputElement> {
      const slot = screen.getByTestId(POPUP_SLOT_TEST_ID);
      const host = document.createElement('div');
      host.setAttribute('data-extension-id', 'fragment');
      const root = host.attachShadow({ mode: 'open' });
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/assets/missing.css';
      root.appendChild(link);
      const hiddenField = document.createElement('input');
      root.appendChild(hiddenField);
      await act(async () => {
        slot.appendChild(host);
      });
      await act(async () => {
        link.dispatchEvent(new Event('error'));
      });
      expect(document.querySelector('[data-mfe-style-gate]')?.hasAttribute('data-mfe-styles')).toBe(
        false,
      );
      return hiddenField;
    }

    it('a cancelable modal whose stylesheet failed reaches Retry by Tab, never the hidden content', async () => {
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Terms of use', size: 'medium', cancelable: true },
      });
      const { modalState } = await renderSettledLayer();
      act(() => modalState.set(MODAL_EXTENSION_ID));
      const hiddenField = await failModalStylesheet();

      const dialog = screen.getByRole('dialog');
      const panel = dialog.querySelector('div[tabindex="-1"]') as HTMLDivElement;
      const close = screen.getByRole('button', { name: 'Close' });
      const retry = within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' });

      panel.focus();
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(close);
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(retry);
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(panel);

      expect(fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })).toBe(false);
      expect(document.activeElement).toBe(retry);

      // Focus left inside the closed gate leaves it for the allowed controls.
      hiddenField.focus();
      expect(fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })).toBe(false);
      expect(document.activeElement).toBe(retry);
    });

    it('a non-cancelable modal whose stylesheet failed moves Tab between the panel and Retry', async () => {
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Session locked', size: 'medium', cancelable: false },
      });
      const { modalState } = await renderSettledLayer();
      act(() => modalState.set(MODAL_EXTENSION_ID));
      await failModalStylesheet();

      const panel = screen.getByRole('dialog').querySelector('div[tabindex="-1"]') as HTMLDivElement;
      const retry = within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' });

      panel.focus();
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(retry);
      expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
      expect(document.activeElement).toBe(panel);
      expect(fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })).toBe(false);
      expect(document.activeElement).toBe(retry);
    });

    it('focus that leaves the layer while the gate is closed returns to the panel', async () => {
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Terms of use', size: 'medium', cancelable: true },
      });
      const { modalState } = await renderSettledLayer();
      act(() => modalState.set(MODAL_EXTENSION_ID));

      const slot = screen.getByTestId(POPUP_SLOT_TEST_ID);
      slot.innerHTML = '<input name="hidden-field" />';
      await act(async () => {});

      const panel = screen.getByRole('dialog').querySelector('div[tabindex="-1"]') as HTMLDivElement;
      const hiddenField = slot.querySelector('input') as HTMLInputElement;
      hiddenField.focus();
      // Focus that stays inside the layer is left where it is.
      fireEvent.focusIn(hiddenField);
      expect(document.activeElement).toBe(hiddenField);

      // The closed gate changes no focus handling, only Tab: focus that
      // leaves the layer is brought back to the panel.
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      outside.focus();
      expect(document.activeElement).toBe(panel);
      outside.remove();
    });

    it('the fallback without checkVisibility still skips a trailing visibility:hidden control', async () => {
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Terms of use', size: 'medium', cancelable: true },
      });
      const { modalState } = await renderSettledLayer();
      act(() => modalState.set(MODAL_EXTENSION_ID));

      // The submit button is the last real tab stop; the invisible input after
      // it is not one.
      const host = document.createElement('div');
      screen.getByTestId(POPUP_SLOT_TEST_ID).appendChild(host);
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML =
        '<input name="user" /><button type="submit">Sign in</button>' +
        '<input name="ghost" style="visibility: hidden" />';
      // The slot's style gate opens in a mutation observer callback, a
      // microtask after the fragment is mounted, before the browser paints
      // and so before any key can be pressed; let it run.
      await act(async () => {});
      const submit = shadow.querySelector('button') as HTMLButtonElement;
      const close = screen.getByRole('button', { name: 'Close' });

      // This browser has no checkVisibility(), and jsdom lays nothing out, so
      // every element reports one client rect the way a laid-out one would.
      const ownCheckVisibility = Object.getOwnPropertyDescriptor(Element.prototype, 'checkVisibility');
      const rects = vi
        .spyOn(Element.prototype, 'getClientRects')
        .mockImplementation(() => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList);
      delete (Element.prototype as Partial<Element>).checkVisibility;
      try {
        // Tab from the submit button wraps to the first control instead of
        // stopping at the invisible input.
        submit.focus();
        expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(false);
        expect(document.activeElement).toBe(close);
      } finally {
        rects.mockRestore();
        if (ownCheckVisibility) Object.defineProperty(Element.prototype, 'checkVisibility', ownCheckVisibility);
      }
    });

    it('a non-cancelable modal has no close button and ignores Escape', async () => {
      const executeActionsChain = stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Session locked', size: 'medium', cancelable: false },
      });
      const { modalState } = await renderSettledLayer();
      act(() => modalState.set(MODAL_EXTENSION_ID));

      const dialog = screen.getByRole('dialog');
      expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
      // size "medium": the layer carries the centred-panel presentation.
      expect(dialog.className).toContain(styles.modalMedium);

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(executeActionsChain).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog')).not.toBeNull();
    });

    it('a modal mounts outside the content the narrow menu makes inert', async () => {
      // Layout marks its content column inert while the narrow menu overlays
      // it (layout/Layout.tsx), and the container renders inside that column.
      // A 401 while the menu is open painted the modal on top, but an inert
      // ancestor keeps it out of the accessibility tree, and taps went
      // through to the menu. The layer renders through a portal into
      // document.body, outside the inert subtree.
      stubRegistry({
        id: MODAL_EXTENSION_ID,
        presentation: { label: 'Sign in', size: 'full', cancelable: false },
      });
      const { MfeScreenContainer } = await import('./MfeScreenContainer');
      const { modalState } = await import('./modalDomain');
      // The state the narrow menu leaves the layout's content in: the whole
      // subtree the container renders into is inert.
      const inert = document.createElement('div');
      inert.setAttribute('inert', '');
      document.body.appendChild(inert);
      try {
        render(<MfeScreenContainer />, { container: inert, baseElement: document.body });
        await settleBootstrap();
        // What a 401 does to the popup domain: the sign-in modal mounts.
        act(() => modalState.set(MODAL_EXTENSION_ID));

        const dialog = screen.getByRole('dialog', { name: 'Sign in' });
        // Not inside any [inert] ancestor: the layer left the inert subtree,
        // and lives inside the body the portal renders into.
        expect(dialog.closest('[inert]')).toBeNull();
        expect(document.body.contains(dialog)).toBe(true);
        // The panel takes focus on mount, so the portal carried the focus
        // handling over. jsdom applies no inert focus rules, so this pins
        // that the layer is focused, not that inert would stop one inside
        // the subtree.
        expect(dialog.contains(document.activeElement)).toBe(true);
      } finally {
        cleanup();
        inert.remove();
      }
    });
  });
});
