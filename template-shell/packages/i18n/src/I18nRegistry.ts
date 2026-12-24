/**
 * I18n Registry - Central translation management
 *
 * Implements namespace-based translation loading with:
 * - Lazy loading for screenset/screen translations
 * - RTL/LTR support
 * - Parameter interpolation
 *
 * SDK Layer: L1 (Zero @gears-frontx dependencies)
 */
// @cpt-flow:cpt-frontx-flow-i18n-infrastructure-language-activation:p1
// @cpt-flow:cpt-frontx-flow-i18n-infrastructure-screenset-registration:p1
// @cpt-flow:cpt-frontx-flow-i18n-infrastructure-screen-lazy-load:p1
// @cpt-flow:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1
// @cpt-algo:cpt-frontx-algo-i18n-infrastructure-language-file-map:p1
// @cpt-algo:cpt-frontx-algo-i18n-infrastructure-create-loader:p1
// @cpt-algo:cpt-frontx-algo-i18n-infrastructure-lazy-exclusion:p1
// @cpt-algo:cpt-frontx-algo-i18n-infrastructure-html-attrs:p1
// @cpt-algo:cpt-frontx-algo-i18n-infrastructure-path-traversal:p1
// @cpt-state:cpt-frontx-state-i18n-infrastructure-registry:p1
// @cpt-state:cpt-frontx-state-i18n-infrastructure-namespace-cache:p1
// @cpt-dod:cpt-frontx-dod-i18n-infrastructure-hybrid-namespace:p1
// @cpt-dod:cpt-frontx-dod-i18n-infrastructure-lazy-chunks:p1

import type {
  I18nRegistry as II18nRegistry,
  I18nConfig,
  TranslationDictionary,
  TranslationLoader,
  TranslationParams,
  TranslationMap,
  LanguageMetadata,
} from './types';

import {
  Language,
  TextDirection,
  I18N_NAMESPACE_SEPARATOR,
  I18N_PATH_SEPARATOR,
  I18N_DEFAULT_NAMESPACE,
  HTML_LANG_ATTRIBUTE,
  HTML_DIR_ATTRIBUTE,
} from './types';

import { SUPPORTED_LANGUAGES } from './languages';

// ============================================================================
// I18n Registry Implementation
// ============================================================================

/**
 * I18n Registry Implementation
 *
 * Central registry for managing translations across the application.
 * Supports lazy loading, namespace isolation, and RTL languages.
 */
export class I18nRegistryImpl implements II18nRegistry {
  /** Configuration */
  private config: I18nConfig;

  /** Current language */
  private currentLanguage: Language | null = null;

  /** Translation dictionaries: namespace -> language -> dictionary */
  private dictionaries: Map<string, Map<Language, TranslationDictionary>> = new Map();

  /** Translation loaders: namespace -> loader function */
  private loaders: Map<string, TranslationLoader> = new Map();

  /**
   * Dictionaries still loading: namespace -> language -> how many loads of
   * that pair are under way. While a namespace has a load of the current
   * language under way and no dictionary of that language yet, `t` keeps
   * answering with the language the namespace last showed instead of falling
   * through to the fallback.
   */
  private pendingLoads: Map<string, Map<Language, number>> = new Map();

  /**
   * The language each namespace last showed: namespace -> language. Written
   * in `setLanguage` alone, when the registry switches away from a language
   * whose dictionary the namespace has, so the namespace holds the words it
   * was showing until the dictionary for the new language arrives. Reading a
   * word writes nothing: an answer must not depend on the order of reads. A
   * failed load of the pair clears the memory instead, so nothing older
   * comes back.
   */
  private lastShownLanguages: Map<string, Language> = new Map();

  /** Subscribers for translation changes */
  private subscribers: Set<() => void> = new Set();

  /** Version counter for React re-rendering */
  private version: number = 0;

  // @cpt-begin:cpt-frontx-algo-i18n-infrastructure-language-file-map:p1:inst-1
  /** Language file mapping */
  static readonly LANGUAGE_FILE_MAP: Record<Language, string> = {
    [Language.English]: 'en.json',
    [Language.Spanish]: 'es.json',
    [Language.French]: 'fr.json',
    [Language.German]: 'de.json',
    [Language.Italian]: 'it.json',
    [Language.Portuguese]: 'pt.json',
    [Language.Dutch]: 'nl.json',
    [Language.Russian]: 'ru.json',
    [Language.Polish]: 'pl.json',
    [Language.Ukrainian]: 'uk.json',
    [Language.Czech]: 'cs.json',
    [Language.Arabic]: 'ar.json',
    [Language.Hebrew]: 'he.json',
    [Language.Persian]: 'fa.json',
    [Language.Urdu]: 'ur.json',
    [Language.Turkish]: 'tr.json',
    [Language.ChineseSimplified]: 'zh.json',
    [Language.ChineseTraditional]: 'zh-TW.json',
    [Language.Japanese]: 'ja.json',
    [Language.Korean]: 'ko.json',
    [Language.Vietnamese]: 'vi.json',
    [Language.Thai]: 'th.json',
    [Language.Indonesian]: 'id.json',
    [Language.Hindi]: 'hi.json',
    [Language.Bengali]: 'bn.json',
    [Language.Swedish]: 'sv.json',
    [Language.Danish]: 'da.json',
    [Language.Norwegian]: 'no.json',
    [Language.Finnish]: 'fi.json',
    [Language.Greek]: 'el.json',
    [Language.Romanian]: 'ro.json',
    [Language.Hungarian]: 'hu.json',
    [Language.Malay]: 'ms.json',
    [Language.Tagalog]: 'tl.json',
    [Language.Tamil]: 'ta.json',
    [Language.Swahili]: 'sw.json',
  };
  // @cpt-end:cpt-frontx-algo-i18n-infrastructure-language-file-map:p1:inst-1

  constructor(config: I18nConfig) {
    this.config = config;
  }

  // ============================================================================
  // Registration
  // ============================================================================

  // @cpt-begin:cpt-frontx-state-i18n-infrastructure-namespace-cache:p1:inst-1
  /**
   * Register translations for a namespace.
   */
  register(namespace: string, language: Language, translations: TranslationDictionary): void {
    if (!this.dictionaries.has(namespace)) {
      this.dictionaries.set(namespace, new Map());
    }
    this.dictionaries.get(namespace)!.set(language, translations);
    this.notifySubscribers();
  }
  // @cpt-end:cpt-frontx-state-i18n-infrastructure-namespace-cache:p1:inst-1

  /**
   * Subscribe to translation changes.
   * Returns an unsubscribe function.
   */
  subscribe(callback: () => void): () => void {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }

  /**
   * Notify all subscribers of a change.
   *
   * Each callback runs in its own try/catch: one subscriber that throws must
   * not take the notification, or the language change that follows it, down
   * with it. The error is logged and the rest are called, so `setLanguage`
   * goes on to load the dictionaries for the new language.
   */
  private notifySubscribers(): void {
    this.version++;
    this.subscribers.forEach((callback) => {
      try {
        callback();
      } catch (error) {
        console.error('I18nRegistry subscriber failed:', error);
      }
    });
  }

  /**
   * Get the current version number.
   * Used by React to detect changes.
   */
  getVersion(): number {
    return this.version;
  }

  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-screenset-registration:p1:inst-1
  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-screen-lazy-load:p1:inst-1
  /**
   * Register a translation loader for a namespace.
   */
  registerLoader(namespace: string, loader: TranslationLoader): void {
    this.loaders.set(namespace, loader);
  }
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-screenset-registration:p1:inst-1
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-screen-lazy-load:p1:inst-1

  /**
   * Check if namespace is registered.
   */
  hasNamespace(namespace: string): boolean {
    return this.dictionaries.has(namespace) || this.loaders.has(namespace);
  }

  /**
   * Get all registered namespaces.
   */
  getNamespaces(): string[] {
    const namespaces = new Set<string>();
    this.dictionaries.forEach((_, key) => namespaces.add(key));
    this.loaders.forEach((_, key) => namespaces.add(key));
    return Array.from(namespaces);
  }

  // ============================================================================
  // Translation
  // ============================================================================

  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1:inst-1
  /**
   * Translate a key.
   * Format: 'namespace:key.subkey' or just 'key' for default namespace
   */
  t(key: string, params?: TranslationParams): string {
    // Parse namespace and path
    const { namespace, path } = this.parseKey(key);

    // Get translation from dictionary
    const translation = this.getTranslation(namespace, path);

    // Return key if no translation found
    if (translation === undefined) {
      return key;
    }

    // Interpolate parameters
    return this.interpolate(translation, params);
  }
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1:inst-1

  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1:inst-2
  /**
   * Parse a translation key into namespace and path.
   */
  private parseKey(key: string): { namespace: string; path: string } {
    const separatorIndex = key.indexOf(I18N_NAMESPACE_SEPARATOR);

    if (separatorIndex === -1) {
      return {
        namespace: I18N_DEFAULT_NAMESPACE,
        path: key,
      };
    }

    return {
      namespace: key.slice(0, separatorIndex),
      path: key.slice(separatorIndex + 1),
    };
  }
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1:inst-2

  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1:inst-3
  /**
   * Get a translation from the dictionary.
   *
   * While the current language has no dictionary of its own for the namespace
   * and a load of that pair is under way, the language the namespace last
   * showed stands between the current language and the fallback, so the words
   * on screen keep their language until the dictionary arrives. Once the
   * dictionary is there, or the last load under way has failed, the order is
   * the current language, then the fallback.
   */
  private getTranslation(namespace: string, path: string): string | undefined {
    const language = this.currentLanguage ?? this.config.defaultLanguage;
    const fallback = this.config.fallbackLanguage;

    // Try current language first
    const translation = this.findTranslation(namespace, language, path);
    if (translation !== undefined) {
      return translation;
    }

    // While the current language has no dictionary of its own and its load is
    // under way, try the language this namespace last showed before the
    // fallback
    if (
      this.hasPendingLoad(namespace, language) &&
      !this.dictionaries.get(namespace)?.has(language)
    ) {
      const held = this.lastShownLanguages.get(namespace);
      if (held !== undefined && held !== language) {
        const heldTranslation = this.findTranslation(namespace, held, path);
        if (heldTranslation !== undefined) {
          return heldTranslation;
        }
      }
    }

    // Try fallback language
    if (language !== fallback) {
      const fallbackTranslation = this.findTranslation(namespace, fallback, path);
      if (fallbackTranslation !== undefined) {
        return fallbackTranslation;
      }
    }

    return undefined;
  }
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1:inst-3

  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1:inst-4
  // @cpt-begin:cpt-frontx-algo-i18n-infrastructure-path-traversal:p1:inst-1
  /**
   * Find a translation in the dictionary.
   */
  private findTranslation(
    namespace: string,
    language: Language,
    path: string
  ): string | undefined {
    const namespaceDicts = this.dictionaries.get(namespace);
    if (!namespaceDicts) {
      return undefined;
    }

    const dict = namespaceDicts.get(language);
    if (!dict) {
      return undefined;
    }

    // Navigate nested path
    const parts = path.split(I18N_PATH_SEPARATOR);
    let current: TranslationDictionary | string = dict;

    for (const part of parts) {
      if (typeof current !== 'object' || current === null) {
        return undefined;
      }
      current = current[part] as TranslationDictionary | string;
      if (current === undefined) {
        return undefined;
      }
    }

    return typeof current === 'string' ? current : undefined;
  }
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1:inst-4
  // @cpt-end:cpt-frontx-algo-i18n-infrastructure-path-traversal:p1:inst-1

  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1:inst-5
  /**
   * Interpolate parameters into a translation string.
   */
  private interpolate(text: string, params?: TranslationParams): string {
    if (!params) {
      return text;
    }

    return text.replace(/\{(\w+)\}/g, (match, key) => {
      const value = params[key];
      return value !== undefined ? String(value) : match;
    });
  }
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-key-resolution:p1:inst-5

  // ============================================================================
  // Language Management
  // ============================================================================

  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-language-activation:p1:inst-1
  // @cpt-begin:cpt-frontx-state-i18n-infrastructure-registry:p1:inst-1
  /**
   * Set current language and load translations.
   *
   * A real language change notifies the subscribers once, after the current
   * language and the document's lang and dir attributes are set, even when no
   * translations load for it: what reads the language (a header control, the
   * menu) re-renders with it and does not wait for the dictionaries. Setting
   * the language that is already current notifies nothing for the change; a
   * dictionary the load brings in still notifies through `register` as usual.
   * The language and the direction of the document change at once, the text
   * when the dictionary has loaded: the namespaces the load is about to fetch
   * count as loading before the notification, so `t` keeps answering with the
   * words the namespace was showing instead of falling to the fallback.
   */
  async setLanguage(language: Language): Promise<void> {
    const changed = this.currentLanguage !== language;
    const previous = this.currentLanguage;
    this.currentLanguage = language;

    // Update HTML attributes
    this.updateHtmlAttributes(language);

    // A switch away from a language leaves the namespace remembering it only
    // if its dictionary is there: the words it was showing stand in while the
    // next dictionary loads. A language whose load is still under way, or
    // whose load failed, has no dictionary to remember.
    if (previous !== null) {
      this.eagerNamespaces().forEach((namespace) => {
        if (this.dictionaries.get(namespace)?.has(previous)) {
          this.lastShownLanguages.set(namespace, previous);
        }
      });
    }

    // Mark every namespace the load below is about to fetch before the early
    // notification: a subscriber that reads `t` during it must see those
    // namespaces as loading. The list is computed once for both the taking
    // and the giving back of the counts, so the two always match: a loader a
    // subscriber registers during the notification joins the load itself and
    // carries its own count alone.
    const namespaces = this.eagerNamespaces();
    namespaces.forEach((namespace) => {
      this.beginPendingLoad(namespace, language);
    });

    if (changed) {
      this.notifySubscribers();
    }

    // The counts come back and the loads start in one synchronous step, so
    // nothing reads between the two. Every load then counts itself when it
    // starts, so a loader that throws before its first await settles inside
    // `loadLanguage` as the last load of its namespace and ends the hold with
    // a notification.
    namespaces.forEach((namespace) => {
      this.endPendingLoad(namespace, language);
    });
    const loading = this.loadLanguage(language);

    await loading;
  }
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-language-activation:p1:inst-1
  // @cpt-end:cpt-frontx-state-i18n-infrastructure-registry:p1:inst-1

  /**
   * Get current language.
   */
  getLanguage(): Language | null {
    return this.currentLanguage;
  }

  // @cpt-begin:cpt-frontx-algo-i18n-infrastructure-html-attrs:p1:inst-1
  /**
   * Update HTML lang and dir attributes.
   */
  private updateHtmlAttributes(language: Language): void {
    if (typeof document === 'undefined') {
      return; // Skip in SSR/Node.js environment
    }

    const htmlElement = document.documentElement;
    htmlElement.setAttribute(HTML_LANG_ATTRIBUTE, language);
    htmlElement.setAttribute(
      HTML_DIR_ATTRIBUTE,
      this.isRTL(language) ? TextDirection.RightToLeft : TextDirection.LeftToRight
    );
  }
  // @cpt-end:cpt-frontx-algo-i18n-infrastructure-html-attrs:p1:inst-1

  // ============================================================================
  // Language Metadata
  // ============================================================================

  /**
   * Get language metadata.
   */
  getLanguageMetadata(code?: Language): LanguageMetadata | undefined {
    const targetCode = code ?? this.currentLanguage;
    if (!targetCode) {
      return undefined;
    }
    return SUPPORTED_LANGUAGES.find((lang) => lang.code === targetCode);
  }

  /**
   * Get all supported languages.
   */
  getSupportedLanguages(): LanguageMetadata[] {
    return [...SUPPORTED_LANGUAGES];
  }

  /**
   * Check if a language is RTL.
   */
  isRTL(code?: Language): boolean {
    const targetCode = code ?? this.currentLanguage;
    if (!targetCode) {
      return false;
    }
    const metadata = this.getLanguageMetadata(targetCode);
    return metadata?.direction === TextDirection.RightToLeft;
  }

  // ============================================================================
  // Translation Loading
  // ============================================================================

  // @cpt-begin:cpt-frontx-algo-i18n-infrastructure-lazy-exclusion:p1:inst-1
  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-language-activation:p1:inst-2
  /**
   * Load translations for a language.
   * Excludes screen.* and screenset.* namespaces which are lazy-loaded:
   * - screen.* namespaces: loaded when screen mounts
   * - screenset.* namespaces: loaded when screenset is activated
   */
  async loadLanguage(language: Language): Promise<void> {
    const loadPromises: Promise<void>[] = [];

    this.eagerNamespaces().forEach((namespace) => {
      loadPromises.push(this.loadNamespace(namespace, language));
    });

    await Promise.all(loadPromises);
  }
  // @cpt-end:cpt-frontx-algo-i18n-infrastructure-lazy-exclusion:p1:inst-1
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-language-activation:p1:inst-2

  /**
   * The namespaces a language load fetches: every namespace with a loader,
   * except the screen and screenset ones that load on demand.
   */
  private eagerNamespaces(): string[] {
    const namespaces: string[] = [];
    this.loaders.forEach((_loader, namespace) => {
      if (namespace.startsWith('screen.') || namespace.startsWith('screenset.')) {
        return;
      }
      namespaces.push(namespace);
    });
    return namespaces;
  }

  /**
   * Count one more load of a namespace's dictionary for a language. Only
   * `loadNamespace` counts: once when its load starts, once when it settles,
   * so a count taken over a load that has not started yet always comes back.
   * Loads of the same pair may overlap; the hold ends only when the count of
   * the pair is gone.
   */
  private beginPendingLoad(namespace: string, language: Language): void {
    let byLanguage = this.pendingLoads.get(namespace);
    if (!byLanguage) {
      byLanguage = new Map();
      this.pendingLoads.set(namespace, byLanguage);
    }
    byLanguage.set(language, (byLanguage.get(language) ?? 0) + 1);
  }

  /**
   * Drop one load of a namespace's dictionary for a language. True when the
   * dropped load was the last one of that pair under way, false when the pair
   * was already clear or another load of it is still going.
   */
  private endPendingLoad(namespace: string, language: Language): boolean {
    const byLanguage = this.pendingLoads.get(namespace);
    const count = byLanguage?.get(language) ?? 0;
    if (count > 1 && byLanguage) {
      byLanguage.set(language, count - 1);
      return false;
    }
    if (count === 1 && byLanguage) {
      byLanguage.delete(language);
      if (byLanguage.size === 0) {
        this.pendingLoads.delete(namespace);
      }
      return true;
    }
    return false;
  }

  /**
   * Whether a load of this namespace's dictionary for this language is under
   * way. With no dictionary of the language in the namespace yet, `t` may
   * still hold the language the namespace last showed.
   */
  private hasPendingLoad(namespace: string, language: Language): boolean {
    return (this.pendingLoads.get(namespace)?.get(language) ?? 0) > 0;
  }

  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-screen-lazy-load:p1:inst-2
  /**
   * Load translations for a specific namespace.
   *
   * The load counts itself for the whole time it runs: one count when it
   * starts, one when it settles, whatever else starts or ends in between.
   */
  private async loadNamespace(namespace: string, language: Language): Promise<void> {
    const loader = this.loaders.get(namespace);
    if (!loader) {
      return;
    }

    this.beginPendingLoad(namespace, language);
    let failed = false;
    try {
      const translations = await loader(language);
      this.register(namespace, language, translations);
    } catch (error) {
      failed = true;
      console.warn(`Failed to load translations for ${namespace}/${language}:`, error);
    } finally {
      const wasLastLoad = this.endPendingLoad(namespace, language);
      // A failed load of the current language takes the remembered words off
      // the screen and tells the subscribers, so the fallback answers instead.
      // It does so only when there was something to take off: the namespace
      // remembered a language, no other load of the pair is under way, the
      // language is still current, and no dictionary of it has arrived all
      // the same. A failed load on the first start remembers nothing and
      // notifies no one; a failure while another load of the pair runs, or of
      // a language that is no longer current, changes nothing.
      if (
        failed &&
        wasLastLoad &&
        language === this.currentLanguage &&
        !this.dictionaries.get(namespace)?.has(language) &&
        this.lastShownLanguages.delete(namespace)
      ) {
        this.notifySubscribers();
      }
    }
  }
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-screen-lazy-load:p1:inst-2

  // @cpt-begin:cpt-frontx-flow-i18n-infrastructure-screenset-registration:p1:inst-2
  /**
   * Load translations for a specific screenset.
   */
  async loadScreensetTranslations(screensetId: string, language?: Language): Promise<void> {
    const targetLanguage = language ?? this.currentLanguage ?? this.config.defaultLanguage;
    const namespace = `screenset.${screensetId}`;

    await this.loadNamespace(namespace, targetLanguage);
  }
  // @cpt-end:cpt-frontx-flow-i18n-infrastructure-screenset-registration:p1:inst-2

  /**
   * Preload translations for multiple languages.
   */
  async preloadLanguages(languages: Language[]): Promise<void> {
    const loadPromises = languages.map((language) => this.loadLanguage(language));
    await Promise.all(loadPromises);
  }

  // ============================================================================
  // Static Helpers
  // ============================================================================

  /**
   * Create a translation loader from a translation map.
   *
   * @example
   * ```typescript
   * const loader = I18nRegistry.createLoader({
   *   [Language.English]: () => import('./i18n/en.json'),
   *   [Language.Spanish]: () => import('./i18n/es.json'),
   * });
   * ```
   */
  // @cpt-begin:cpt-frontx-algo-i18n-infrastructure-create-loader:p1:inst-1
  // @cpt-begin:cpt-frontx-dod-i18n-infrastructure-lazy-chunks:p1:inst-1
  static createLoader(translationMap: TranslationMap): TranslationLoader {
    return async (language: Language | string): Promise<TranslationDictionary> => {
      const importFn = translationMap[language as Language];
      if (!importFn) {
        throw new Error(`No translation found for language: ${language}`);
      }
      const module = await importFn();
      return module.default;
    };
  }
  // @cpt-end:cpt-frontx-algo-i18n-infrastructure-create-loader:p1:inst-1
  // @cpt-end:cpt-frontx-dod-i18n-infrastructure-lazy-chunks:p1:inst-1

  /**
   * Create a translation loader from a directory.
   * Maps Language enum values to file names automatically.
   *
   * @param basePath - Base path for translation files
   * @param importFn - Dynamic import function
   */
  static createLoaderFromDirectory(
    importFn: (filename: string) => Promise<{ default: TranslationDictionary }>
  ): TranslationLoader {
    return async (language: Language | string): Promise<TranslationDictionary> => {
      const filename = I18nRegistryImpl.LANGUAGE_FILE_MAP[language as Language];
      const module = await importFn(filename);
      return module.default;
    };
  }
}

// ============================================================================
// Singleton Instance
// ============================================================================

// @cpt-begin:cpt-frontx-state-i18n-infrastructure-registry:p1:inst-2
// @cpt-begin:cpt-frontx-dod-i18n-infrastructure-language-support:p1:inst-1
/**
 * Default i18n registry instance.
 * Use this instance throughout the application.
 */
export const i18nRegistry = new I18nRegistryImpl({
  defaultLanguage: Language.English,
  fallbackLanguage: Language.English,
});
// @cpt-end:cpt-frontx-state-i18n-infrastructure-registry:p1:inst-2
// @cpt-end:cpt-frontx-dod-i18n-infrastructure-language-support:p1:inst-1

/**
 * Create a new i18n registry with custom configuration.
 *
 * @param config - I18n configuration
 * @returns New I18nRegistry instance
 */
export function createI18nRegistry(config: I18nConfig): I18nRegistryImpl {
  return new I18nRegistryImpl(config);
}
