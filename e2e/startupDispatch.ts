import type { Page } from '@playwright/test';

/** A startup extension and the entry module its manifest declares. */
export interface StartupEntry {
  id: string;
  domain: string;
  url: string;
}

/**
 * Resolves the startup extensions on the given routes, and each one's entry
 * module (the `module` of the `exposes` record of its manifest that
 * names its entry, resolved against the manifest's publicPath), from the shell's
 * aggregate manifest.
 */
export async function resolveStartupEntries(page: Page, routes: readonly string[]): Promise<StartupEntry[]> {
  return page.evaluate(async (routes) => {
    const base = new URL('.', document.baseURI);
    const aggregate = (await (await fetch(new URL('generated-mfe-manifests.json', base))).json()) as Array<{
      manifest: { metaData: { publicPath: string }; exposes?: Record<string, { entries: string[]; module: string }> };
      entries?: Array<{ id: string }>;
      extensions?: Array<{ id: string; domain: string; route?: string; entry?: string }>;
    }>;
    return routes.map((route) => {
      for (const config of aggregate) {
        const found = (config.extensions ?? []).find((e) => e.route === route);
        if (found === undefined) continue;
        const expose = Object.values(config.manifest.exposes ?? {}).find((e) => e.entries.includes(found.entry ?? ''));
        const file = expose?.module;
        if (file === undefined) throw new Error(`extension ${found.id} declares no entry module`);
        return {
          id: found.id,
          domain: found.domain,
          url: new URL(file, config.manifest.metaData.publicPath).href,
        };
      }
      throw new Error(`no startup extension on route ${route}`);
    });
  }, routes);
}

/**
 * Dispatches one `load_ext` per startup extension through the shell's own
 * registry in a single turn, so every load is in flight at once, none
 * waiting for another. (A mount requested at registration finds no root
 * attached, and an exclusive domain admits at most two queued mounts, so
 * the dispatch is a load, which no domain gates.)
 */
export async function dispatchStartupLoads(page: Page, startup: readonly StartupEntry[]): Promise<void> {
  await page.evaluate(async (startup) => {
    const LOAD_EXT = 'gts.frontx.mfes.comm.action.v1~frontx.mfes.ext.load_ext.v1~';
    // The shell's registry, read from the React tree the way a component reads it.
    type Fiber = { memoizedProps?: any; child?: Fiber; sibling?: Fiber };
    const root = document.getElementById('root') as any;
    const key = Object.keys(root).find((k) => k.startsWith('__reactContainer$'));
    if (!key) throw new Error('no React container on #root');
    let registry: any;
    const stack: Fiber[] = [root[key]];
    while (stack.length > 0 && registry === undefined) {
      const fiber = stack.pop()!;
      const props = fiber.memoizedProps;
      registry = props?.app?.mfeRegistry ?? props?.value?.mfeRegistry ?? props?.value?.app?.mfeRegistry;
      if (fiber.sibling) stack.push(fiber.sibling);
      if (fiber.child) stack.push(fiber.child);
    }
    if (!registry) throw new Error('the shell registry was not found in the React tree');
    for (const { id, domain } of startup) {
      void registry.executeActionsChain({
        action: { type: LOAD_EXT, target: domain, payload: { subject: id } },
      });
    }
  }, startup);
}
