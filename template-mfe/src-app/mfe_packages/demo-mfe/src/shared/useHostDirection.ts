/**
 * useHostDirection Hook
 *
 * Keeps the Shadow DOM host's text direction (`dir`) in sync with the language
 * on screen:
 *
 * 1. An effect keyed by `language` (rather than logic inside a bridge
 *    subscription callback) also covers the initial language, which never
 *    fires a callback.
 * 2. The `dir` write runs in a layout effect, so it lands before the browser
 *    paints the commit that changed the language: no frame is painted with
 *    new words and the old direction.
 * 3. Outside a Shadow DOM the hook is a no-op.
 *
 * `_blank-mfe` carries a copy of this module at the same path, for the same
 * reason as its copy of `kitThemeScope`: an MFE package never imports from a
 * sibling MFE package.
 *
 * Usage in screen component:
 * ```tsx
 * const containerRef = useRef<HTMLDivElement>(null);
 * const { t, language } = useScreenTranslations(languageModules, bridge);
 * useHostDirection(containerRef, language);
 * ```
 */

import { useLayoutEffect, type RefObject } from 'react';

const RTL_LANGUAGES: readonly string[] = ['ar', 'he', 'fa', 'ur'];

/**
 * Whether a language is written right-to-left. Only the primary subtag
 * decides, so a region-tagged code such as `ar-EG` reads as Arabic.
 */
function isRtlLanguage(language: string): boolean {
  return RTL_LANGUAGES.includes(language.split('-')[0].toLowerCase());
}

/**
 * Hook syncing the Shadow DOM host element's `dir` attribute to the language
 * on screen, the one `useScreenTranslations` reports.
 *
 * @param containerRef - Ref to any element rendered inside the MFE's shadow root
 * @param language - Language code of the dictionary on screen (e.g. 'en', 'ar', 'ar-EG')
 */
export function useHostDirection(
  containerRef: RefObject<HTMLElement | null>,
  language: string
): void {
  useLayoutEffect(() => {
    const rootNode = containerRef.current?.getRootNode();
    if (rootNode && 'host' in rootNode) {
      // The `in` check narrows Node only to Node & Record<'host', unknown>,
      // so the cast to HTMLElement is forced.
      (rootNode.host as HTMLElement).dir = isRtlLanguage(language) ? 'rtl' : 'ltr';
    }
  }, [containerRef, language]);
}
