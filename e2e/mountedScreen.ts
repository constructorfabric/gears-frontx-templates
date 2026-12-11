import type { Page } from '@playwright/test';

/**
 * Waits until the screen `extensionId` is mounted: the host's
 * `[data-mfe-screen-container]` holds the element stamped with that
 * extension id, and the MFE rendered into it or into its shadow root.
 *
 * Waiting on the expected id, not on any mounted screen, keeps a sample
 * from ending when a different screen (such as the one the shell mounts
 * at boot) finishes first. The sheet the shell's style watch puts into a
 * shadow root while the gate is closed (`style[data-mfe-style-gate-sheet]`)
 * is not the MFE's and does not count as rendered content.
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
          const rendered = Array.from(root.children).some((c) => !c.matches('style[data-mfe-style-gate-sheet]'));
          if (rendered) return true;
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
          if (!Array.from(root.children).some((c) => !c.matches('style[data-mfe-style-gate-sheet]'))) continue;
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

/**
 * Waits until the mounted screen `extensionId` has settled its stylesheets:
 * every `link[rel="stylesheet"]` in its host's shadow root (or the host
 * itself without one) holds its sheet and every sheet that sheet imports, at
 * any depth (the browser attaches a sheet before its imports arrive; a sheet
 * of another origin, whose rules cannot be read, counts as complete). A
 * screen that renders content and carries no stylesheet link has nothing to
 * wait for and settles at once. The condition reads only the
 * fragment's own links, never the style gate, so it is the same on a tree
 * with the gate and on one without it (the merge base); the measurement
 * specs use it as the one settle point before a timer starts or the next
 * screen is clicked, so neither tree starts a sample while the previous
 * screen's stylesheets are still travelling.
 */
export async function waitForSettledStylesheets(page: Page, extensionId: string, timeout = 30_000) {
  try {
    await page.waitForFunction(
      (id) => {
        const hosts = document.querySelectorAll('[data-mfe-screen-container] [data-extension-id]');
        for (const h of hosts) {
          const el = h as HTMLElement;
          if (el.dataset.extensionId !== id) continue;
          const root = el.shadowRoot ?? el;
          if (!Array.from(root.children).some((c) => !c.matches('style[data-mfe-style-gate-sheet]'))) continue;
          const complete = (sheet: CSSStyleSheet | null): boolean => {
            if (sheet === null) return false;
            let rules: CSSRuleList;
            try {
              rules = sheet.cssRules;
            } catch {
              return true;
            }
            for (const rule of Array.from(rules)) {
              if (!(rule instanceof CSSImportRule)) {
                if (rule instanceof CSSLayerStatementRule) continue;
                break;
              }
              if (!complete(rule.styleSheet)) return false;
            }
            return true;
          };
          const links = Array.from(root.querySelectorAll('link[rel="stylesheet"]')) as HTMLLinkElement[];
          if (links.every((link) => complete(link.sheet))) return true;
        }
        return false;
      },
      extensionId,
      { timeout },
    );
  } catch (error) {
    throw new Error(`screen "${extensionId}" did not settle its stylesheets within ${timeout} ms`, { cause: error });
  }
}
