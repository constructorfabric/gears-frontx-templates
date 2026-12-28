/**
 * @vitest-environment jsdom
 */

import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createI18nRegistry, I18nRegistryImpl } from './I18nRegistry';
import type { TranslationDictionary } from './types';
import { Language, TextDirection } from './types';

/**
 * Lets the loader promises started by a `setLanguage` call settle before the
 * next assertion, so the reads a test records come in a fixed order.
 */
const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * A registry whose English and French load at once, while each German load
 * waits in `german` for the test to settle it. `reads` holds the word every
 * notification saw.
 */
const createWithGatedGerman = () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  onTestFinished(() => warnSpy.mockRestore());
  const registry = createI18nRegistry({
    defaultLanguage: Language.English,
    fallbackLanguage: Language.English,
  });
  const german: { arrive: () => void; fail: () => void }[] = [];
  const reads: string[] = [];
  registry.subscribe(() => {
    reads.push(registry.t('common:greeting'));
  });
  registry.registerLoader('common', async (language: Language | string) => {
    if (language === Language.German) {
      return new Promise<TranslationDictionary>((resolve, reject) => {
        german.push({
          arrive: () => resolve({ greeting: 'Hallo' }),
          fail: () => reject(new Error('german dictionary is down')),
        });
      });
    }
    return { greeting: language === Language.French ? 'Bonjour' : 'Hello' };
  });
  return { registry, german, reads };
};

/**
 * German twice, with English and French between: the first German load is
 * still open when the second one starts, and French is held on screen.
 */
const returnToGermanWithFirstLoadOpen = async () => {
  const setup = createWithGatedGerman();
  await setup.registry.setLanguage(Language.English);
  void setup.registry.setLanguage(Language.German);
  await settle();
  await setup.registry.setLanguage(Language.English);
  await setup.registry.setLanguage(Language.French);
  void setup.registry.setLanguage(Language.German);
  await settle();
  expect(setup.german).toHaveLength(2);
  expect(setup.registry.t('common:greeting')).toBe('Bonjour');
  setup.reads.length = 0;
  return setup;
};

describe(I18nRegistryImpl, () => {
  it('translates with interpolation, fallback language, and RTL document attributes', async () => {
    expect.assertions(3);

    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });

    registry.register('common', Language.English, {
      greeting: 'Hello {name}',
    });

    await registry.setLanguage(Language.Arabic);

    expect(registry.t('common:greeting', { name: 'Ada' })).toBe('Hello Ada');
    expect(document.documentElement.getAttribute('lang')).toBe(Language.Arabic);
    expect(document.documentElement.getAttribute('dir')).toBe('rtl');
  });

  it('loads shared namespaces eagerly but keeps screen and screenset namespaces lazy', async () => {
    expect.assertions(6);

    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const commonLoader = vi.fn(async () => ({
      title: 'Shared title',
    }));
    const screensetLoader = vi.fn(async () => ({
      title: 'Screenset title',
    }));
    const screenLoader = vi.fn(async () => ({
      title: 'Screen title',
    }));

    registry.registerLoader('common', commonLoader);
    registry.registerLoader('screenset.demo', screensetLoader);
    registry.registerLoader('screen.demo.home', screenLoader);

    await registry.setLanguage(Language.English);

    expect(commonLoader).toHaveBeenCalledWith(Language.English);
    expect(screensetLoader).not.toHaveBeenCalled();
    expect(screenLoader).not.toHaveBeenCalled();
    expect(registry.t('common:title')).toBe('Shared title');

    await registry.loadScreensetTranslations('demo');

    expect(screensetLoader).toHaveBeenCalledWith(Language.English);
    expect(registry.t('screenset.demo:title')).toBe('Screenset title');
  });

  it('provides loader helpers for explicit maps and directory-style imports', async () => {
    expect.assertions(3);

    const englishModule = { default: { title: 'Hello' } };
    const arabicModule = { default: { title: 'marhaba' } };
    const explicitLoader = I18nRegistryImpl.createLoader({
      [Language.English]: async () => englishModule,
      [Language.Spanish]: async () => ({ default: { title: 'Hola' } }),
      [Language.French]: async () => ({ default: { title: 'Bonjour' } }),
      [Language.German]: async () => ({ default: { title: 'Hallo' } }),
      [Language.Italian]: async () => ({ default: { title: 'Ciao' } }),
      [Language.Portuguese]: async () => ({ default: { title: 'Ola' } }),
      [Language.Dutch]: async () => ({ default: { title: 'Hallo' } }),
      [Language.Russian]: async () => ({ default: { title: 'Privet' } }),
      [Language.Polish]: async () => ({ default: { title: 'Czesc' } }),
      [Language.Ukrainian]: async () => ({ default: { title: 'Pryvit' } }),
      [Language.Czech]: async () => ({ default: { title: 'Ahoj' } }),
      [Language.Arabic]: async () => arabicModule,
      [Language.Hebrew]: async () => ({ default: { title: 'Shalom' } }),
      [Language.Persian]: async () => ({ default: { title: 'Salaam' } }),
      [Language.Urdu]: async () => ({ default: { title: 'Assalam' } }),
      [Language.Turkish]: async () => ({ default: { title: 'Merhaba' } }),
      [Language.ChineseSimplified]: async () => ({ default: { title: 'Ni Hao' } }),
      [Language.ChineseTraditional]: async () => ({ default: { title: 'Nei Hou' } }),
      [Language.Japanese]: async () => ({ default: { title: 'Konnichiwa' } }),
      [Language.Korean]: async () => ({ default: { title: 'Annyeong' } }),
      [Language.Vietnamese]: async () => ({ default: { title: 'Xin chao' } }),
      [Language.Thai]: async () => ({ default: { title: 'Sawasdee' } }),
      [Language.Indonesian]: async () => ({ default: { title: 'Halo' } }),
      [Language.Hindi]: async () => ({ default: { title: 'Namaste' } }),
      [Language.Bengali]: async () => ({ default: { title: 'Nomoskar' } }),
      [Language.Swedish]: async () => ({ default: { title: 'Hej' } }),
      [Language.Danish]: async () => ({ default: { title: 'Hej' } }),
      [Language.Norwegian]: async () => ({ default: { title: 'Hei' } }),
      [Language.Finnish]: async () => ({ default: { title: 'Hei' } }),
      [Language.Greek]: async () => ({ default: { title: 'Yassas' } }),
      [Language.Romanian]: async () => ({ default: { title: 'Salut' } }),
      [Language.Hungarian]: async () => ({ default: { title: 'Szia' } }),
      [Language.Malay]: async () => ({ default: { title: 'Hai' } }),
      [Language.Tagalog]: async () => ({ default: { title: 'Kamusta' } }),
      [Language.Tamil]: async () => ({ default: { title: 'Vanakkam' } }),
      [Language.Swahili]: async () => ({ default: { title: 'Hujambo' } }),
    });
    const importFromDirectory = vi.fn(async (filename: string) => {
      if (filename === 'ar.json') {
        return arabicModule;
      }
      return englishModule;
    });
    const directoryLoader = I18nRegistryImpl.createLoaderFromDirectory(importFromDirectory);

    await expect(explicitLoader(Language.English)).resolves.toEqual(englishModule.default);
    await expect(directoryLoader(Language.Arabic)).resolves.toEqual(arabicModule.default);
    expect(importFromDirectory).toHaveBeenCalledWith('ar.json');
  });

  it('notifies subscribers and increments version when translations change', () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const subscriber = vi.fn();
    const unsubscribe = registry.subscribe(subscriber);

    expect(registry.getVersion()).toBe(0);

    registry.register('common', Language.English, {
      title: 'Hello',
    });

    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(registry.getVersion()).toBe(1);
    unsubscribe();

    registry.register('common', Language.Spanish, {
      title: 'Hola',
    });

    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(registry.getVersion()).toBe(2);
  });

  it('returns original keys when translations are missing', () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });

    registry.register('common', Language.English, {
      nested: {
        title: 'Hello',
      },
    });

    expect(registry.t('common:missing')).toBe('common:missing');
    expect(registry.t('common:nested')).toBe('common:nested');
    expect(registry.t('missing')).toBe('missing');
  });

  it('exposes namespace registration and language metadata through the public API', () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });

    registry.register('common', Language.English, {
      title: 'Hello',
    });
    registry.registerLoader('screenset.demo', vi.fn(async () => ({ title: 'Demo' })));

    expect(registry.hasNamespace('common')).toBe(true);
    expect(registry.hasNamespace('screenset.demo')).toBe(true);
    expect(registry.getNamespaces()).toEqual(expect.arrayContaining(['common', 'screenset.demo']));
    expect(registry.getLanguageMetadata()).toBeUndefined();
    expect(registry.getLanguageMetadata(Language.Arabic)).toMatchObject({
      code: Language.Arabic,
      direction: TextDirection.RightToLeft,
    });

    const supportedLanguages = registry.getSupportedLanguages();
    supportedLanguages.pop();

    expect(registry.getSupportedLanguages().length).toBeGreaterThan(supportedLanguages.length);
  });

  it('loads empty dictionaries from loaders without resolving missing keys', async () => {
    expect.assertions(4);

    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const emptyLoader = vi.fn(async () => ({}));

    registry.registerLoader('common', emptyLoader);

    await registry.setLanguage(Language.English);

    expect(emptyLoader).toHaveBeenCalledWith(Language.English);
    expect(registry.hasNamespace('common')).toBe(true);
    expect(registry.getNamespaces()).toContain('common');
    expect(registry.t('common:title')).toBe('common:title');
  });

  it('notifies subscribers once for a language change with no translations to load, after the language and the document attributes are set', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const seenAtNotification: Array<{ language: Language | null; lang: string | null }> = [];
    registry.subscribe(() => {
      seenAtNotification.push({
        language: registry.getLanguage(),
        lang: document.documentElement.getAttribute('lang'),
      });
    });

    await registry.setLanguage(Language.French);

    expect(seenAtNotification).toEqual([{ language: Language.French, lang: Language.French }]);
  });

  it('calls the remaining subscribers when one throws, and still loads the dictionaries', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    // The spy leaves with this case, passed or failed: a later case whose
    // subscriber throws would otherwise lose its only diagnostic to the mock.
    onTestFinished(() => errorSpy.mockRestore());
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    registry.subscribe(() => {
      throw new Error('subscriber is down');
    });
    const after = vi.fn();
    registry.subscribe(after);
    registry.registerLoader('common', vi.fn(async () => ({ title: 'Bonjour' })));

    await expect(registry.setLanguage(Language.French)).resolves.toBeUndefined();

    // The subscriber after the throwing one still heard the change, and the
    // load went on: the dictionary for the new language is served.
    expect(after).toHaveBeenCalledTimes(2);
    expect(registry.t('common:title')).toBe('Bonjour');
    expect(errorSpy).toHaveBeenCalledWith('I18nRegistry subscriber failed:', expect.any(Error));
  });

  it('notifies nothing when the language is set to the one already current', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const subscriber = vi.fn();
    registry.subscribe(subscriber);

    await registry.setLanguage(Language.French);
    expect(subscriber).toHaveBeenCalledTimes(1);

    await registry.setLanguage(Language.French);

    expect(subscriber).toHaveBeenCalledTimes(1);
  });

  it('keeps the last shown language while the new dictionary loads, then moves to the new language', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    let releaseFrench: () => void = () => {};
    const frenchSettled = new Promise<void>((resolve) => {
      releaseFrench = resolve;
    });
    const reads: string[] = [];
    registry.subscribe(() => {
      reads.push(registry.t('common:greeting'));
    });
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string) => {
        if (language === Language.French) {
          await frenchSettled;
          return { greeting: 'Bonjour' };
        }
        return { greeting: 'Hallo' };
      })
    );

    await registry.setLanguage(Language.German);
    expect(reads).toEqual(['common:greeting', 'Hallo']);

    // Switch with the French load still under way: the early notification and
    // every read before the dictionary arrives must keep showing German.
    const switching = registry.setLanguage(Language.French);
    await Promise.resolve();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo']);

    releaseFrench();
    await switching;
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo', 'Bonjour']);
  });

  it('keeps the older held language across quick switches until the last one arrives, and a late load of a dropped language changes nothing', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const gates = new Map<Language | string, () => void>();
    const gate = (language: Language | string) => {
      return new Promise<void>((resolve) => {
        gates.set(language, resolve);
      });
    };
    const reads: string[] = [];
    registry.subscribe(() => {
      reads.push(registry.t('common:greeting'));
    });
    const words: Partial<Record<Language | string, string>> = {
      [Language.German]: 'Hallo',
      [Language.French]: 'Bonjour',
      [Language.Spanish]: 'Hola',
    };
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string) => {
        if (language !== Language.German) {
          await gate(language);
        }
        return { greeting: words[language] ?? 'missing' };
      })
    );

    await registry.setLanguage(Language.German);
    expect(reads).toEqual(['common:greeting', 'Hallo']);

    // German, French, Spanish quickly: German stays until Spanish arrives.
    void registry.setLanguage(Language.French);
    await Promise.resolve();
    void registry.setLanguage(Language.Spanish);
    await Promise.resolve();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo', 'Hallo']);

    // The late French dictionary changes nothing on screen.
    gates.get(Language.French)?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo', 'Hallo', 'Hallo']);

    gates.get(Language.Spanish)?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(reads).toEqual([
      'common:greeting',
      'Hallo',
      'Hallo',
      'Hallo',
      'Hallo',
      'Hola',
    ]);
  });

  it('ends the hold with a notification when the current language load fails, and the fallback shows instead of the older language', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warnSpy.mockRestore());
    let failFrench: () => void = () => {};
    const frenchFailed = new Promise<void>((resolve) => {
      failFrench = resolve;
    });
    const reads: string[] = [];
    registry.register('common', Language.English, { greeting: 'Hello' });
    registry.subscribe(() => {
      reads.push(registry.t('common:greeting'));
    });
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string) => {
        if (language === Language.French) {
          await frenchFailed;
          throw new Error('french dictionary is down');
        }
        return { greeting: 'Hallo' };
      })
    );

    await registry.setLanguage(Language.German);
    expect(reads).toEqual(['Hello', 'Hallo']);

    const switching = registry.setLanguage(Language.French);
    await Promise.resolve();
    expect(reads).toEqual(['Hello', 'Hallo', 'Hallo']);

    failFrench();
    await switching;

    // The hold is over: the fallback answers, and the older language never
    // comes back.
    expect(reads).toEqual(['Hello', 'Hallo', 'Hallo', 'Hello']);
    expect(registry.t('common:greeting')).toBe('Hello');
  });

  it('ends the hold when a loader throws before its first await, and the fallback shows instead of the older language', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warnSpy.mockRestore());
    const reads: string[] = [];
    registry.register('common', Language.English, { greeting: 'Hello' });
    registry.subscribe(() => {
      reads.push(registry.t('common:greeting'));
    });
    registry.registerLoader(
      'common',
      // Not an async function: the throw below happens before the first
      // await, inside the `loadLanguage` call.
      vi.fn((language: Language | string): Promise<TranslationDictionary> => {
        if (language === Language.German) {
          return Promise.resolve({ greeting: 'Hallo' });
        }
        throw new Error('french dictionary is down');
      })
    );

    await registry.setLanguage(Language.German);
    expect(reads).toEqual(['Hello', 'Hallo']);

    await registry.setLanguage(Language.French);
    await settle();

    // The hold is over: the fallback answers, and the older language never
    // comes back.
    expect(reads).toEqual(['Hello', 'Hallo', 'Hallo', 'Hello']);
    expect(registry.t('common:greeting')).toBe('Hello');
  });

  it('keeps the load counts balanced when a subscriber registers a namespace during the notification', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warnSpy.mockRestore());
    const reads: string[] = [];
    let registeredExtra = false;
    registry.register('common', Language.English, { greeting: 'Hello' });
    registry.subscribe(() => {
      reads.push(registry.t('common:greeting'));
      if (!registeredExtra) {
        registeredExtra = true;
        registry.registerLoader('extra', async () => ({ title: 'Extra' }));
      }
    });
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string) => {
        if (language === Language.German) {
          return { greeting: 'Hallo' };
        }
        return { greeting: 'Bonjour' };
      })
    );

    await registry.setLanguage(Language.German);
    await registry.setLanguage(Language.French);
    await settle();

    // The namespace registered during the notification loads with the change
    // and carries its own count: no count sticks, no hold is left behind, and
    // the new language answers for both namespaces.
    expect(reads[reads.length - 1]).toBe('Bonjour');
    expect(registry.t('common:greeting')).toBe('Bonjour');
    expect(registry.t('extra:title')).toBe('Extra');
  });

  it('changes nothing on screen when a load fails for a language that is no longer current', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warnSpy.mockRestore());
    const gates = new Map<Language | string, () => void>();
    const gate = (language: Language | string) => {
      return new Promise<void>((resolve) => {
        gates.set(language, resolve);
      });
    };
    const reads: string[] = [];
    registry.subscribe(() => {
      reads.push(registry.t('common:greeting'));
    });
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string) => {
        if (language === Language.German) {
          return { greeting: 'Hallo' };
        }
        await gate(language);
        if (language === Language.French) {
          throw new Error('french dictionary is down');
        }
        return { greeting: 'Hola' };
      })
    );

    await registry.setLanguage(Language.German);
    expect(reads).toEqual(['common:greeting', 'Hallo']);

    void registry.setLanguage(Language.French);
    await settle();
    void registry.setLanguage(Language.Spanish);
    await settle();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo', 'Hallo']);

    // The French failure lands while Spanish is current: no notification, no
    // read, the held German word stays until the Spanish dictionary arrives.
    gates.get(Language.French)?.();
    await settle();
    await settle();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo', 'Hallo']);

    gates.get(Language.Spanish)?.();
    await settle();
    await settle();
    expect(reads).toEqual([
      'common:greeting',
      'Hallo',
      'Hallo',
      'Hallo',
      'Hola',
    ]);
  });

  it('holds each namespace on its own, so a ready namespace moves before the others', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    let releaseFrenchB: () => void = () => {};
    const frenchBSettled = new Promise<void>((resolve) => {
      releaseFrenchB = resolve;
    });
    const readsA: string[] = [];
    const readsB: string[] = [];
    registry.subscribe(() => {
      readsA.push(registry.t('a:greeting'));
      readsB.push(registry.t('b:greeting'));
    });
    registry.registerLoader(
      'a',
      vi.fn(async (language: Language | string) => {
        if (language === Language.French) {
          return { greeting: 'Bonjour a' };
        }
        return { greeting: 'Hallo a' };
      })
    );
    registry.registerLoader(
      'b',
      vi.fn(async (language: Language | string) => {
        if (language === Language.French) {
          await frenchBSettled;
          return { greeting: 'Bonjour b' };
        }
        return { greeting: 'Hallo b' };
      })
    );

    await registry.setLanguage(Language.German);
    expect(readsA).toEqual(['a:greeting', 'Hallo a', 'Hallo a']);
    expect(readsB).toEqual(['b:greeting', 'b:greeting', 'Hallo b']);

    void registry.setLanguage(Language.French);
    await settle();

    // Namespace a has settled on its own: it answers French while b still
    // holds German.
    expect(readsA).toEqual([
      'a:greeting',
      'Hallo a',
      'Hallo a',
      'Hallo a',
      'Bonjour a',
    ]);
    expect(readsB).toEqual([
      'b:greeting',
      'b:greeting',
      'Hallo b',
      'Hallo b',
      'Hallo b',
    ]);

    releaseFrenchB();
    await settle();
    await settle();
    expect(readsB).toEqual([
      'b:greeting',
      'b:greeting',
      'Hallo b',
      'Hallo b',
      'Hallo b',
      'Bonjour b',
    ]);
  });

  it('holds nothing for a namespace the registry does not load itself', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const reads: string[] = [];
    const screenLoader = vi.fn(async (language: Language | string) => {
      return { greeting: `screen ${String(language)}` };
    });
    registry.registerLoader(
      'common',
      vi.fn(async () => ({ greeting: 'unused' }))
    );
    registry.registerLoader('screen.demo.home', screenLoader);
    registry.register('plain', Language.English, { greeting: 'Hello plain' });
    registry.register('plain', Language.German, { greeting: 'Hallo plain' });
    registry.register('screen.demo.home', Language.English, {
      greeting: 'Hello screen',
    });
    registry.register('screen.demo.home', Language.German, {
      greeting: 'Hallo screen',
    });
    registry.subscribe(() => {
      reads.push(registry.t('plain:greeting'));
      reads.push(registry.t('screen.demo.home:greeting'));
    });

    await registry.setLanguage(Language.German);
    expect(reads).toEqual([
      'Hallo plain',
      'Hallo screen',
      'Hallo plain',
      'Hallo screen',
    ]);

    // Neither namespace has a load of the current language under way, so both
    // follow today's order: current, then fallback. The German words do not
    // come back, and the screen namespace's own load is not started.
    void registry.setLanguage(Language.French);
    await settle();
    await settle();
    expect(reads).toEqual([
      'Hallo plain',
      'Hallo screen',
      'Hallo plain',
      'Hallo screen',
      'Hello plain',
      'Hello screen',
      'Hello plain',
      'Hello screen',
    ]);
    expect(screenLoader).not.toHaveBeenCalled();
  });

  it('answers the fallback, never the older language, for a key the new dictionary lacks once it has loaded', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    registry.register('common', Language.English, {
      greeting: 'Hello',
      onlyFallback: 'English fallback',
      both: 'English both',
    });
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string) => {
        if (language === Language.French) {
          return { greeting: 'Bonjour', both: 'English both' } as const;
        }
        return { greeting: 'Hallo', both: 'German both' } as const;
      })
    );

    await registry.setLanguage(Language.German);
    expect(registry.t('common:greeting')).toBe('Hallo');
    expect(registry.t('common:onlyFallback')).toBe('English fallback');

    await registry.setLanguage(Language.French);

    // The French dictionary has loaded: a key it lacks reads the fallback,
    // not the German words that were on screen a moment ago. The missing key
    // is read first, before any French answer has replaced the remembered
    // language, so the fallback cannot be reached by accident of ordering.
    expect(registry.t('common:both')).toBe('English both');
    expect(registry.t('common:onlyFallback')).toBe('English fallback');
    expect(registry.t('common:greeting')).toBe('Bonjour');
  });

  it('shows the new language at once when its dictionary was already there, and still falls back for a missing key', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const reads: string[] = [];
    registry.register('common', Language.English, {
      greeting: 'Hello',
      onlyFallback: 'English fallback',
      both: 'English both',
    });
    registry.register('common', Language.French, { greeting: 'Bonjour' });
    registry.subscribe(() => {
      reads.push(registry.t('common:greeting'));
      reads.push(registry.t('common:onlyFallback'));
    });
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string) => {
        if (language === Language.French) {
          return { greeting: 'Bonjour', both: 'English both' } as const;
        }
        return { greeting: 'Hallo', both: 'German both' } as const;
      })
    );

    await registry.setLanguage(Language.German);
    expect(reads).toEqual([
      'Hello',
      'English fallback',
      'Hallo',
      'English fallback',
    ]);

    // The French dictionary is already there: the first read after the switch
    // already answers French, and the key French lacks reads the fallback,
    // never German.
    void registry.setLanguage(Language.French);
    await settle();
    await settle();
    expect(reads).toEqual([
      'Hello',
      'English fallback',
      'Hallo',
      'English fallback',
      'Bonjour',
      'English fallback',
      'Bonjour',
      'English fallback',
    ]);
    expect(registry.t('common:both')).toBe('English both');
  });

  it('answers as today on the first start, before any language was set', () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    registry.register('common', Language.English, { greeting: 'Hello' });
    registry.register('common', Language.German, { greeting: 'Hallo' });

    // No language was ever set: the default language and the fallback answer,
    // and the German dictionary alone is never consulted.
    expect(registry.t('common:greeting')).toBe('Hello');
    expect(registry.t('common:missing')).toBe('common:missing');
  });

  it('keeps the hold across two overlapping loads of one dictionary and ends it only when a dictionary arrives or the last load fails', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warnSpy.mockRestore());
    let failFirstFrench: () => void = () => {};
    const firstFrenchFailed = new Promise<void>((resolve) => {
      failFirstFrench = resolve;
    });
    let releaseSecondFrench: () => void = () => {};
    const secondFrenchSettled = new Promise<void>((resolve) => {
      releaseSecondFrench = resolve;
    });
    let frenchCalls = 0;
    const reads: string[] = [];
    registry.subscribe(() => {
      reads.push(registry.t('common:greeting'));
    });
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string) => {
        if (language === Language.French) {
          frenchCalls += 1;
          if (frenchCalls === 1) {
            await firstFrenchFailed;
            throw new Error('first french load failed');
          }
          await secondFrenchSettled;
          return { greeting: 'Bonjour' };
        }
        return { greeting: 'Hallo' };
      })
    );

    await registry.setLanguage(Language.German);
    expect(reads).toEqual(['common:greeting', 'Hallo']);

    // The same language again while its first load is still under way: the
    // second load starts, and the early notification fires only once for the
    // real change.
    void registry.setLanguage(Language.French);
    await settle();
    void registry.setLanguage(Language.French);
    await settle();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo']);
    expect(frenchCalls).toBe(2);

    // The first load fails while the second is still under way: no
    // notification, the held German word stays.
    failFirstFrench();
    await settle();
    await settle();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo']);

    // The second load brings the dictionary: the hold ends and French shows.
    releaseSecondFrench();
    await settle();
    await settle();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo', 'Bonjour']);
    expect(registry.t('common:greeting')).toBe('Bonjour');
  });

  it('answers the fallback, not the older language, for a key the arrived dictionary lacks while another load of it is still under way', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const frenchGates: Array<() => void> = [];
    registry.register('common', Language.English, {
      onlyFallback: 'English fallback',
    });
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string): Promise<TranslationDictionary> => {
        if (language === Language.French) {
          await new Promise<void>((resolve) => {
            frenchGates.push(resolve);
          });
          return { greeting: 'Bonjour' };
        }
        return { greeting: 'Hallo', onlyFallback: 'Deutsches Wort' };
      })
    );

    await registry.setLanguage(Language.German);

    // Two French starts, two loads; the first one settles before the second.
    void registry.setLanguage(Language.French);
    await settle();
    void registry.setLanguage(Language.French);
    await settle();
    expect(frenchGates.length).toBe(2);

    frenchGates[0]();
    await settle();
    await settle();

    // The first French dictionary has arrived, so the namespace has the
    // dictionary of the current language: the key French lacks reads the
    // fallback, never the German words, while the second load is under way.
    expect(registry.t('common:onlyFallback')).toBe('English fallback');

    frenchGates[1]();
    await settle();
    await settle();
    expect(registry.t('common:onlyFallback')).toBe('English fallback');
    expect(registry.t('common:greeting')).toBe('Bonjour');
  });

  it('keeps the hold while the setLanguage load is under way when an outside load of the same dictionary fails first', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warnSpy.mockRestore());
    let releaseFirstFrench: () => void = () => {};
    const firstFrenchSettled = new Promise<void>((resolve) => {
      releaseFirstFrench = resolve;
    });
    let failOutsideFrench: () => void = () => {};
    const outsideFrenchFailed = new Promise<void>((resolve) => {
      failOutsideFrench = resolve;
    });
    let frenchCalls = 0;
    const reads: string[] = [];
    registry.subscribe(() => {
      reads.push(registry.t('common:greeting'));
    });
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string) => {
        if (language === Language.French) {
          frenchCalls += 1;
          if (frenchCalls === 1) {
            await firstFrenchSettled;
            return { greeting: 'Bonjour' };
          }
          await outsideFrenchFailed;
          throw new Error('outside french load failed');
        }
        return { greeting: 'Hallo' };
      })
    );

    await registry.setLanguage(Language.German);
    expect(reads).toEqual(['common:greeting', 'Hallo']);

    const switching = registry.setLanguage(Language.French);
    await settle();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo']);

    // A load started outside `setLanguage` while the switch load is under
    // way: its failure must not end the hold that the switch load keeps, and
    // it must not announce anything.
    const outside = registry.loadLanguage(Language.French);
    failOutsideFrench();
    await outside;
    await settle();
    await settle();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo']);
    expect(registry.t('common:greeting')).toBe('Hallo');

    releaseFirstFrench();
    await switching;
    await settle();
    await settle();
    expect(reads).toEqual(['common:greeting', 'Hallo', 'Hallo', 'Bonjour']);
  });

  it('notifies once, for the change alone, when a failed load ends the first start', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warnSpy.mockRestore());
    let failFrench: () => void = () => {};
    const frenchFailed = new Promise<void>((resolve) => {
      failFrench = resolve;
    });
    const subscriber = vi.fn();
    registry.subscribe(subscriber);
    registry.registerLoader(
      'common',
      vi.fn(async () => {
        await frenchFailed;
        throw new Error('french dictionary is down');
      })
    );

    const switching = registry.setLanguage(Language.French);
    await settle();
    expect(subscriber).toHaveBeenCalledTimes(1);

    failFrench();
    await switching;
    await settle();

    // The namespace remembers no language on the first start, so the failure
    // has nothing to take off the screen and notifies no one; only the change
    // itself was announced.
    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(registry.t('common:greeting')).toBe('common:greeting');
  });

  it('answers the same words for two keys in both read orders while a second load of the arrived dictionary runs', async () => {
    const makeRegistry = () => {
      const registry = createI18nRegistry({
        defaultLanguage: Language.English,
        fallbackLanguage: Language.English,
      });
      const frenchGates: Array<() => void> = [];
      registry.register('common', Language.English, {
        onlyFallback: 'English fallback',
      });
      registry.registerLoader(
        'common',
        vi.fn(async (language: Language | string): Promise<TranslationDictionary> => {
          if (language === Language.French) {
            await new Promise<void>((resolve) => {
              frenchGates.push(resolve);
            });
            return { greeting: 'Bonjour' };
          }
          return { greeting: 'Hallo', onlyFallback: 'Deutsches Wort' };
        })
      );
      return { registry, frenchGates };
    };

    const first = makeRegistry();
    const second = makeRegistry();
    for (const { registry } of [first, second]) {
      void registry.setLanguage(Language.German);
    }
    await settle();
    for (const { registry } of [first, second]) {
      void registry.setLanguage(Language.French);
    }
    await settle();
    for (const { registry } of [first, second]) {
      void registry.setLanguage(Language.French);
    }
    await settle();

    // The first French dictionary arrives in both registries; the second load
    // of it is still under way in both.
    first.frenchGates[0]();
    second.frenchGates[0]();
    await settle();
    await settle();

    // Reading a word changes no state: both orders must answer alike, the
    // arrived French dictionary for the key it has, the fallback for the key
    // it lacks.
    const firstOrder = [
      first.registry.t('common:greeting'),
      first.registry.t('common:onlyFallback'),
    ];
    const secondOrder = [
      second.registry.t('common:onlyFallback'),
      second.registry.t('common:greeting'),
    ];
    expect(firstOrder).toEqual(['Bonjour', 'English fallback']);
    expect(secondOrder).toEqual(['English fallback', 'Bonjour']);
  });

  it('changes nothing on screen when another language is loaded outside a language change', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    let releaseGerman: () => void = () => {};
    const germanSettled = new Promise<void>((resolve) => {
      releaseGerman = resolve;
    });
    let notifications = 0;
    const reads: string[] = [];
    registry.register('common', Language.French, { greeting: 'Bonjour' });
    registry.subscribe(() => {
      notifications += 1;
      reads.push(registry.t('common:greeting'));
    });
    registry.registerLoader(
      'common',
      vi.fn(async (language: Language | string) => {
        if (language === Language.German) {
          await germanSettled;
        }
        return { greeting: language === Language.German ? 'Hallo' : 'Bonjour' };
      })
    );

    await registry.setLanguage(Language.French);
    const afterSet = notifications;
    expect(reads).toEqual(['Bonjour', 'Bonjour']);

    // A preload of another language runs to its end: the French words stay on
    // screen, and nothing notifies while the foreign load is under way.
    const preloading = registry.preloadLanguages([Language.German]);
    await settle();
    await settle();
    expect(notifications).toBe(afterSet);
    expect(registry.t('common:greeting')).toBe('Bonjour');

    // The German dictionary lands: only `register` announces it, as usual,
    // and the read it triggers still answers French.
    releaseGerman();
    await preloading;
    await settle();
    expect(notifications).toBe(afterSet + 1);
    expect(reads).toEqual(['Bonjour', 'Bonjour', 'Bonjour']);
    expect(registry.t('common:greeting')).toBe('Bonjour');
  });

  it('still notifies through register when the language change loads a dictionary', async () => {
    const registry = createI18nRegistry({
      defaultLanguage: Language.English,
      fallbackLanguage: Language.English,
    });
    const subscriber = vi.fn();
    registry.subscribe(subscriber);
    const wordsAtNotification: string[] = [];
    registry.subscribe(() => {
      wordsAtNotification.push(registry.t('common:title'));
    });
    registry.registerLoader('common', vi.fn(async () => ({ title: 'Bonjour' })));

    await registry.setLanguage(Language.French);

    // One notification for the change, one for the dictionary that arrived
    // through `register`: the new words are there only at the second.
    expect(subscriber).toHaveBeenCalledTimes(2);
    expect(wordsAtNotification).toEqual(['common:title', 'Bonjour']);
  });

  it('ends the hold when the current load fails, though a load from an earlier stay in the language is open, and shows what that one brings', async () => {
    const { registry, german, reads } = await returnToGermanWithFirstLoadOpen();

    german[1].fail();
    await settle();
    expect(registry.t('common:greeting')).toBe('Hello');
    expect(reads).toEqual(['Hello']);

    german[0].arrive();
    await settle();
    expect(registry.t('common:greeting')).toBe('Hallo');
    expect(reads).toEqual(['Hello', 'Hallo']);
  });

  it('keeps the older words when the same language is chosen again and that load fails while the first is only slow', async () => {
    const { registry, german } = createWithGatedGerman();
    await registry.setLanguage(Language.French);
    void registry.setLanguage(Language.German);
    void registry.setLanguage(Language.German);

    german[1].fail();
    await settle();
    expect(registry.t('common:greeting')).toBe('Bonjour');

    german[0].arrive();
    await settle();
    expect(registry.t('common:greeting')).toBe('Hallo');
  });

  it('keeps the hold when a load from an earlier stay in the language fails while the current one is under way', async () => {
    const { registry, german, reads } = await returnToGermanWithFirstLoadOpen();

    german[0].fail();
    await settle();
    expect(registry.t('common:greeting')).toBe('Bonjour');
    expect(reads).toEqual([]);

    german[1].arrive();
    await settle();
    expect(registry.t('common:greeting')).toBe('Hallo');
    expect(reads).toEqual(['Hallo']);
  });

  it('leaves no count behind when a subscriber changes the language during the notification of a change', async () => {
    const { registry, german, reads } = createWithGatedGerman();
    await registry.setLanguage(Language.English);

    // The subscriber answers the change to German with French, so the first
    // German load starts under French and never settles.
    const unsubscribe = registry.subscribe(() => {
      if (registry.getLanguage() === Language.German) {
        void registry.setLanguage(Language.French);
      }
    });
    void registry.setLanguage(Language.German);
    await settle();
    unsubscribe();
    expect(registry.t('common:greeting')).toBe('Bonjour');

    void registry.setLanguage(Language.German);
    await settle();
    expect(german).toHaveLength(2);
    expect(registry.t('common:greeting')).toBe('Bonjour');
    reads.length = 0;

    german[1].fail();
    await settle();
    expect(registry.t('common:greeting')).toBe('Hello');
    expect(reads).toEqual(['Hello']);
  });

  it('keeps the hold until both loads fail when a subscriber switches away and back during the notification', async () => {
    const { registry, german, reads } = createWithGatedGerman();
    await registry.setLanguage(Language.English);
    await registry.setLanguage(Language.French);

    // The subscriber leaves German and returns to it once, so two German
    // loads run in the same stay: its own and the one of the outer change.
    let switched = false;
    registry.subscribe(() => {
      if (!switched && registry.getLanguage() === Language.German) {
        switched = true;
        void registry.setLanguage(Language.French);
        void registry.setLanguage(Language.German);
      }
    });
    void registry.setLanguage(Language.German);
    await settle();
    expect(german).toHaveLength(2);
    expect(registry.t('common:greeting')).toBe('Bonjour');
    reads.length = 0;

    german[0].fail();
    await settle();
    expect(registry.t('common:greeting')).toBe('Bonjour');
    expect(reads).toEqual([]);

    german[1].fail();
    await settle();
    expect(registry.t('common:greeting')).toBe('Hello');
    expect(reads).toEqual(['Hello']);
  });
});
