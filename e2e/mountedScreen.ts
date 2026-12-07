import type { Page } from '@playwright/test';

/**
 * Waits until the screen `extensionId` is mounted: the host's
 * `[data-mfe-screen-container]` holds the element stamped with that
 * extension id, and the MFE rendered into it or into its shadow root.
 *
 * Waiting on the expected id, not on any mounted screen, keeps a sample
 * from ending when a different screen (such as the one the shell mounts
 * at boot) finishes first.
 */
export async function waitForMountedScreen(page: Page, extensionId: string, timeout = 30_000) {
  try {
    await page.waitForFunction(
      (id) => {
        const hosts = document.querySelectorAll('[data-mfe-screen-container] [data-extension-id]');
        for (const h of hosts) {
          const el = h as HTMLElement;
          if (el.dataset.extensionId !== id) continue;
          const root = el.shadowRoot ?? el;
          if (root.childElementCount > 0) return true;
        }
        return false;
      },
      extensionId,
      { timeout },
    );
  } catch (error) {
    throw new Error(`screen "${extensionId}" did not mount within ${timeout} ms`, { cause: error });
  }
}

/**
 * Waits until the screen `extensionId` is revealed: the host is mounted (as
 * `waitForMountedScreen` decides) AND its own nearest
 * `[data-mfe-style-gate]` reports `data-mfe-styles="applied"`, so the
 * fragment's stylesheets are in and the gate is open. Mount alone resolves
 * earlier: the shadow root receives children before the gate opens, so a
 * wait on mount alone cannot see a slowdown the gate introduces.
 */
export async function waitForRevealedScreen(
  page: Page,
  extensionId: string,
  opts: { timeout?: number } = {},
) {
  const timeout = opts.timeout ?? 30_000;
  try {
    await page.waitForFunction(
      (id) => {
        const hosts = document.querySelectorAll('[data-mfe-screen-container] [data-extension-id]');
        for (const h of hosts) {
          const el = h as HTMLElement;
          if (el.dataset.extensionId !== id) continue;
          const root = el.shadowRoot ?? el;
          if (root.childElementCount === 0) continue;
          const gate = el.closest('[data-mfe-style-gate]');
          if (gate?.getAttribute('data-mfe-styles') === 'applied') return true;
        }
        return false;
      },
      extensionId,
      { timeout },
    );
  } catch (error) {
    throw new Error(`screen "${extensionId}" did not reveal within ${timeout} ms`, { cause: error });
  }
}

/**
 * Whether the served shell renders the style gate at all. The merge base
 * predates the gate, and the measurement specs run the same spec files
 * against both trees; a tree without a `[data-mfe-style-gate]` element
 * cannot measure a reveal, so the specs skip the reveal wait there and
 * record the reveal as not measured.
 */
export async function hasStyleGate(page: Page): Promise<boolean> {
  return page.evaluate(() => document.querySelector('[data-mfe-style-gate]') !== null);
}
