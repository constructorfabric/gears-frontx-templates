import { act, render, renderHook, waitFor } from '@testing-library/react';
import {
  type ChildMfeBridge,
  type SharedProperty,
} from '@gears-frontx/react/mfe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLayoutEffect, useRef } from 'react';
import { useScreenTranslations } from './useScreenTranslations';
import { useHostDirection } from './useHostDirection';
import { FRONTX_SHARED_PROPERTY_LANGUAGE } from '../shellContract';

afterEach(() => {
  vi.restoreAllMocks();
});

type LanguageProperty = SharedProperty;

function makeBridge(language: unknown): ChildMfeBridge {
  return {
    extDomainId: 'test-domain',
    extensionId: 'test-instance',
    getProperty: vi.fn(() => ({
      id: FRONTX_SHARED_PROPERTY_LANGUAGE,
      value: language,
    })),
    subscribeToProperty: vi.fn(() => vi.fn()),
    executeActionsChain: vi.fn().mockReturnValue(undefined),
    registerActionHandler: vi.fn(),
  };
}

/*
 * Renders the hook while recording `loading` of every render into `renderLog`,
 * so a case can assert that no render ever showed the loading branch, not just
 * that the final one did not.
 */
function renderRecordingHook(
  languageModules: Parameters<typeof useScreenTranslations>[0],
  bridge: ChildMfeBridge,
  renderLog: boolean[]
) {
  return renderHook(() => {
    const state = useScreenTranslations(languageModules, bridge);
    renderLog.push(state.loading);
    return state;
  });
}

describe('useScreenTranslations', () => {
  it('loads the translation module for the current bridge language', async () => {
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const languageModules = { './i18n/en.json': enImporter };

    const { result } = renderHook(() =>
      useScreenTranslations(languageModules, makeBridge('en')),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.t('greeting')).toBe('Hello');
  });

  it('falls back to en when the host sends a non-string language', async () => {
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const languageModules = { './i18n/en.json': enImporter };
    const bridge = makeBridge({ code: 'ar' });

    const { result } = renderHook(() => useScreenTranslations(languageModules, bridge));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.t('greeting')).toBe('Hello');
    expect(result.current.language).toBe('en');
  });

  it('returns the key itself when a translation key is missing', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const languageModules = {
      './i18n/en.json': async () => ({ default: { greeting: 'Hello' } }),
    };

    const { result } = renderHook(() =>
      useScreenTranslations(languageModules, makeBridge('en')),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.t('missing_key')).toBe('missing_key');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Missing translation key');
    expect(warnSpy.mock.calls[0]?.[0]).toContain('missing_key');
  });

  it('serves en without a warning when an en-only screen is asked for another language', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const languageModules = { './i18n/en.json': enImporter };

    const { result } = renderHook(() =>
      useScreenTranslations(languageModules, makeBridge('fr')),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    // Shipping only en is the normal state for a new screen: the fallback is
    // the designed behaviour, so it warns nothing. A failed import still
    // prints its error, which a different case covers.
    expect(warnSpy).not.toHaveBeenCalled();
    expect(enImporter).toHaveBeenCalledTimes(1);
    expect(result.current.t('greeting')).toBe('Hello');
  });

  it('warns once per missing language when a screen ships more than one', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const deImporter = vi.fn(async () => ({ default: { greeting: 'Hallo' } }));
    // Two files: the screen has made a language choice, so a request for a
    // language it does not carry is worth reporting.
    const languageModules = {
      './i18n/en.json': enImporter,
      './i18n/de.json': deImporter,
    };
    let subscriptionCallback: ((property: LanguageProperty) => void) | undefined;
    const bridge: ChildMfeBridge = {
      extDomainId: 'test-domain',
      extensionId: 'test-instance',
      getProperty: vi.fn(() => ({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'fr',
      })),
      subscribeToProperty: vi.fn(
        (_propertyName: string, callback: (property: LanguageProperty) => void) => {
          subscriptionCallback = callback;
          return vi.fn();
        },
      ),
      executeActionsChain: vi.fn().mockReturnValue(undefined),
      registerActionHandler: vi.fn(),
    };

    const { result } = renderHook(() => useScreenTranslations(languageModules, bridge));
    await waitFor(() => expect(result.current.t('greeting')).toBe('Hello'));

    await act(async () => {
      subscriptionCallback?.({ id: FRONTX_SHARED_PROPERTY_LANGUAGE, value: 'es' });
    });
    await waitFor(() => expect(result.current.t('greeting')).toBe('Hello'));

    // A repeat request for a language already reported must not warn again.
    await act(async () => {
      subscriptionCallback?.({ id: FRONTX_SHARED_PROPERTY_LANGUAGE, value: 'fr' });
    });
    await waitFor(() => expect(result.current.t('greeting')).toBe('Hello'));

    // One warning per missing language, however many requests repeat it.
    const fallbackWarnings = warnSpy.mock.calls
      .map((call) => String(call[0]))
      .filter((message) => message.includes('No translation module found'));
    expect(fallbackWarnings).toHaveLength(2);
    expect(fallbackWarnings[0]).toContain('fr');
    expect(fallbackWarnings[1]).toContain('es');
    // The German file is untouched by requests for languages the screen does
    // not carry, and English is imported once for both fallbacks.
    expect(deImporter).not.toHaveBeenCalled();
    expect(enImporter).toHaveBeenCalledTimes(1);
  });

  it('reports the language the request resolves to before a dictionary is on screen', async () => {
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const languageModules = { './i18n/en.json': enImporter };

    const { result } = renderHook(() =>
      useScreenTranslations(languageModules, makeBridge('fr')),
    );

    // No dictionary is on screen yet and French has no file, so the language
    // on screen is the one the request resolves to: en.
    expect(result.current.language).toBe('en');
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.language).toBe('en');
    expect(result.current.t('greeting')).toBe('Hello');
  });

  it('reports the requested language while its own dictionary loads', async () => {
    const arImporter = vi.fn(async () => ({ default: { greeting: 'Marhaba' } }));
    const languageModules = { './i18n/ar.json': arImporter };

    const { result } = renderHook(() =>
      useScreenTranslations(languageModules, makeBridge('ar')),
    );

    // Arabic has a file of its own, so the request resolves to it even while
    // the cold first frame is up.
    expect(result.current.language).toBe('ar');
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.language).toBe('ar');
  });

  it('reports English when the cold load of the requested language fails', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const arImporter = vi.fn(async () => {
      throw new Error('chunk load failed');
    });
    const languageModules = {
      './i18n/en.json': enImporter,
      './i18n/ar.json': arImporter,
    };
    const bridge = makeBridge('ar');

    const { result } = renderHook(() => useScreenTranslations(languageModules, bridge));

    await waitFor(() => expect(result.current.loading).toBe(false));

    // Nothing was ever shown: the language on screen is the fallback, so the
    // direction does not turn for words that never came.
    expect(result.current.language).toBe('en');
    expect(arImporter).toHaveBeenCalledTimes(1);
    expect(enImporter).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    expect(result.current.t('greeting')).toBe('greeting');
  });

  it('keeps the language still shown while a switch loads and lands it with the dictionary', async () => {
    let resolveArabic: (module: { default: Record<string, string> }) => void = () => {};
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const arImporter = vi.fn(
      () =>
        new Promise<{ default: Record<string, string> }>((resolve) => {
          resolveArabic = resolve;
        })
    );
    const languageModules = {
      './i18n/en.json': enImporter,
      './i18n/ar.json': arImporter,
    };
    let subscriptionCallback: ((property: LanguageProperty) => void) | undefined;
    const bridge: ChildMfeBridge = {
      extDomainId: 'test-domain',
      extensionId: 'test-instance',
      getProperty: vi.fn(() => ({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'en',
      })),
      subscribeToProperty: vi.fn(
        (_propertyName: string, callback: (property: LanguageProperty) => void) => {
          subscriptionCallback = callback;
          return vi.fn();
        },
      ),
      executeActionsChain: vi.fn().mockReturnValue(undefined),
      registerActionHandler: vi.fn(),
    };

    const { result } = renderHook(() => useScreenTranslations(languageModules, bridge));
    await waitFor(() => expect(result.current.t('greeting')).toBe('Hello'));
    expect(result.current.language).toBe('en');

    await act(async () => {
      subscriptionCallback?.({ id: FRONTX_SHARED_PROPERTY_LANGUAGE, value: 'ar' });
    });

    // The Arabic import is still in flight: the English words and their
    // language stay on screen.
    expect(result.current.language).toBe('en');
    expect(result.current.t('greeting')).toBe('Hello');

    await act(async () => {
      resolveArabic({ default: { greeting: 'Marhaba' } });
    });

    await waitFor(() => expect(result.current.t('greeting')).toBe('Marhaba'));
    // The language arrives in the same state update as the dictionary: no
    // render shows Arabic words with a non-Arabic language or the reverse.
    expect(result.current.language).toBe('ar');
  });

  it('keeps the language still shown when a switch fails to load', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let rejectArabic: (error: Error) => void = () => {};
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const arImporter = vi.fn(
      () =>
        new Promise<{ default: Record<string, string> }>((_resolve, reject) => {
          rejectArabic = reject;
        })
    );
    const languageModules = {
      './i18n/en.json': enImporter,
      './i18n/ar.json': arImporter,
    };
    let subscriptionCallback: ((property: LanguageProperty) => void) | undefined;
    const bridge: ChildMfeBridge = {
      extDomainId: 'test-domain',
      extensionId: 'test-instance',
      getProperty: vi.fn(() => ({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'en',
      })),
      subscribeToProperty: vi.fn(
        (_propertyName: string, callback: (property: LanguageProperty) => void) => {
          subscriptionCallback = callback;
          return vi.fn();
        },
      ),
      executeActionsChain: vi.fn().mockReturnValue(undefined),
      registerActionHandler: vi.fn(),
    };

    const { result } = renderHook(() => useScreenTranslations(languageModules, bridge));
    await waitFor(() => expect(result.current.t('greeting')).toBe('Hello'));

    await act(async () => {
      subscriptionCallback?.({ id: FRONTX_SHARED_PROPERTY_LANGUAGE, value: 'ar' });
      rejectArabic(new Error('chunk load failed'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // The failure path ran: the Arabic import was made and its rejection was
    // reported, so the still-shown English words come from the failure branch
    // and not from a load that never ended.
    expect(arImporter).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to load translations for ar'),
      expect.any(Error),
    );
    expect(result.current.t('greeting')).toBe('Hello');
    expect(result.current.loading).toBe(false);
    expect(result.current.language).toBe('en');
  });

  it('reports the language on screen on a cache hit', async () => {
    const arImporter = vi.fn(async () => ({ default: { greeting: 'Marhaba' } }));
    const languageModules = { './i18n/ar.json': arImporter };

    const cold = renderHook(() => useScreenTranslations(languageModules, makeBridge('ar')));
    await waitFor(() => expect(cold.result.current.loading).toBe(false));
    cold.unmount();

    const warm = renderHook(() => useScreenTranslations(languageModules, makeBridge('ar')));

    expect(warm.result.current.loading).toBe(false);
    expect(warm.result.current.language).toBe('ar');
    expect(warm.result.current.t('greeting')).toBe('Marhaba');
    warm.unmount();
  });

  it('reloads translations when the bridge language changes', async () => {
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const frImporter = vi.fn(async () => ({ default: { greeting: 'Bonjour' } }));
    const languageModules = {
      './i18n/en.json': enImporter,
      './i18n/fr.json': frImporter,
    };
    let subscriptionCallback: ((property: LanguageProperty) => void) | undefined;
    const bridge: ChildMfeBridge = {
      extDomainId: 'test-domain',
      extensionId: 'test-instance',
      getProperty: vi.fn(() => ({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'en',
      })),
      subscribeToProperty: vi.fn(
        (_propertyName: string, callback: (property: LanguageProperty) => void) => {
          subscriptionCallback = callback;
          return vi.fn();
        },
      ),
      executeActionsChain: vi.fn().mockReturnValue(undefined),
      registerActionHandler: vi.fn(),
    };

    const { result } = renderHook(() =>
      useScreenTranslations(languageModules, bridge),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.t('greeting')).toBe('Hello');
    });

    await act(async () => {
      subscriptionCallback?.({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'fr',
      });
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.t('greeting')).toBe('Bonjour');
    });

    expect(enImporter).toHaveBeenCalledTimes(1);
    expect(frImporter).toHaveBeenCalledTimes(1);

    // Repeating the same language should not trigger another import.
    await act(async () => {
      subscriptionCallback?.({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'fr',
      });
    });

    await waitFor(() => {
      expect(frImporter).toHaveBeenCalledTimes(1);
    });
  });

  it('unsubscribes from bridge language updates on unmount', async () => {
    const unsubscribe = vi.fn();
    const bridge: ChildMfeBridge = {
      extDomainId: 'test-domain',
      extensionId: 'test-instance',
      getProperty: vi.fn(() => ({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'en',
      })),
      subscribeToProperty: vi.fn(() => unsubscribe),
      executeActionsChain: vi.fn().mockReturnValue(undefined),
      registerActionHandler: vi.fn(),
    };
    const languageModules = {
      './i18n/en.json': async () => ({ default: { greeting: 'Hello' } }),
    };

    const { unmount } = renderHook(() =>
      useScreenTranslations(languageModules, bridge),
    );

    await waitFor(() => {
      expect(bridge.subscribeToProperty).toHaveBeenCalledTimes(1);
    });

    unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  /*
   * The module-level cache is keyed by the importer map object, so a fresh
   * map object per case is a cold cache and reusing one across mounts is a
   * warm one; the cache needs no reset helper between cases.
   */
  it('serves a cached language on the first render of a repeat mount', async () => {
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const languageModules = { './i18n/en.json': enImporter };

    const coldLog: boolean[] = [];
    const cold = renderRecordingHook(languageModules, makeBridge('en'), coldLog);
    await waitFor(() => expect(cold.result.current.loading).toBe(false));
    cold.unmount();

    const warmLog: boolean[] = [];
    const warm = renderRecordingHook(languageModules, makeBridge('en'), warmLog);

    // The repeat mount's FIRST render already carries the real text with
    // `loading` false: no loading branch ran, and the module imported once.
    expect(warm.result.current.loading).toBe(false);
    expect(warm.result.current.t('greeting')).toBe('Hello');
    expect(warmLog.every((loading) => loading === false)).toBe(true);
    expect(enImporter).toHaveBeenCalledTimes(1);
    warm.unmount();
  });

  it('shows no loading frame in any render while a language switch loads', async () => {
    let resolveFrench: (module: { default: Record<string, string> }) => void = () => {};
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const frImporter = vi.fn(
      () =>
        new Promise<{ default: Record<string, string> }>((resolve) => {
          resolveFrench = resolve;
        })
    );
    const languageModules = {
      './i18n/en.json': enImporter,
      './i18n/fr.json': frImporter,
    };
    let subscriptionCallback: ((property: LanguageProperty) => void) | undefined;
    const bridge: ChildMfeBridge = {
      extDomainId: 'test-domain',
      extensionId: 'test-instance',
      getProperty: vi.fn(() => ({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'en',
      })),
      subscribeToProperty: vi.fn(
        (_propertyName: string, callback: (property: LanguageProperty) => void) => {
          subscriptionCallback = callback;
          return vi.fn();
        },
      ),
      executeActionsChain: vi.fn().mockReturnValue(undefined),
      registerActionHandler: vi.fn(),
    };

    const renderLog: boolean[] = [];
    const { result } = renderRecordingHook(languageModules, bridge, renderLog);
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.t('greeting')).toBe('Hello');
    });

    // From here on the hook holds a dictionary, so no render of any later
    // load may report `loading` again: the English words stay until the
    // French ones land.
    renderLog.length = 0;

    await act(async () => {
      subscriptionCallback?.({ id: FRONTX_SHARED_PROPERTY_LANGUAGE, value: 'fr' });
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.t('greeting')).toBe('Hello');

    await act(async () => {
      resolveFrench({ default: { greeting: 'Bonjour' } });
    });

    await waitFor(() => expect(result.current.t('greeting')).toBe('Bonjour'));
    expect(renderLog.length).toBeGreaterThan(0);
    expect(renderLog.every((loading) => loading === false)).toBe(true);
    expect(frImporter).toHaveBeenCalledTimes(1);
  });

  it('keeps the latest language when an earlier switch settles after it', async () => {
    let resolveGerman: (module: { default: Record<string, string> }) => void = () => {};
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const deImporter = vi.fn(
      () =>
        new Promise<{ default: Record<string, string> }>((resolve) => {
          resolveGerman = resolve;
        })
    );
    const frImporter = vi.fn(async () => ({ default: { greeting: 'Bonjour' } }));
    const languageModules = {
      './i18n/en.json': enImporter,
      './i18n/de.json': deImporter,
      './i18n/fr.json': frImporter,
    };
    let subscriptionCallback: ((property: LanguageProperty) => void) | undefined;
    const bridge: ChildMfeBridge = {
      extDomainId: 'test-domain',
      extensionId: 'test-instance',
      getProperty: vi.fn(() => ({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'en',
      })),
      subscribeToProperty: vi.fn(
        (_propertyName: string, callback: (property: LanguageProperty) => void) => {
          subscriptionCallback = callback;
          return vi.fn();
        },
      ),
      executeActionsChain: vi.fn().mockReturnValue(undefined),
      registerActionHandler: vi.fn(),
    };

    const { result } = renderHook(() => useScreenTranslations(languageModules, bridge));
    await waitFor(() => expect(result.current.t('greeting')).toBe('Hello'));

    // German starts first and hangs; French starts later and lands first.
    await act(async () => {
      subscriptionCallback?.({ id: FRONTX_SHARED_PROPERTY_LANGUAGE, value: 'de' });
    });
    await act(async () => {
      subscriptionCallback?.({ id: FRONTX_SHARED_PROPERTY_LANGUAGE, value: 'fr' });
    });

    await waitFor(() => expect(result.current.t('greeting')).toBe('Bonjour'));

    // German settling last must not overwrite the French dictionary. The
    // macrotask flush drains the whole promise chain (importer, then, then)
    // before the assertion, so a stale setState that still fires cannot hide
    // behind an undrained microtask queue.
    await act(async () => {
      resolveGerman({ default: { greeting: 'Hallo' } });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.t('greeting')).toBe('Bonjour');
    expect(deImporter).toHaveBeenCalledTimes(1);
  });

  it('retries a language whose import failed on the next mount', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let attempts = 0;
    const enImporter = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('chunk load failed');
      }
      return { default: { greeting: 'Hello' } };
    });
    const languageModules = { './i18n/en.json': enImporter };
    const bridge = makeBridge('en');

    const failed = renderHook(() => useScreenTranslations(languageModules, bridge));
    await waitFor(() => expect(failed.result.current.loading).toBe(false));
    // The mount that saw the failure still gets a working hook: an empty
    // dictionary, whose misses fall back to the key.
    expect(failed.result.current.t('greeting')).toBe('greeting');
    failed.unmount();

    // The failure is not cached: a later mount retries the import and serves
    // the dictionary it brings.
    const retried = renderHook(() => useScreenTranslations(languageModules, bridge));
    await waitFor(() => expect(retried.result.current.t('greeting')).toBe('Hello'));
    expect(retried.result.current.loading).toBe(false);
    expect(enImporter).toHaveBeenCalledTimes(2);
    retried.unmount();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('ends the load with an empty dictionary when no module exists, not even en', async () => {
    const languageModules = {};
    const bridge = makeBridge('de');

    const { result } = renderHook(() => useScreenTranslations(languageModules, bridge));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.t('greeting')).toBe('greeting');
  });

  /*
   * An unsupported language aliases no cache entry: it resolves to the en
   * entry on each request. The en import fails here, so every key the
   * language may have pointed at must be evicted with the failure - a stale
   * alias would serve an empty dictionary with `loading` false forever and
   * never retry.
   */
  it('retries the en fallback for an unsupported language after a failed import', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let attempts = 0;
    const enImporter = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('chunk load failed');
      }
      return { default: { greeting: 'Hello' } };
    });
    // No './i18n/fr.json': French can only ever resolve to the en entry.
    const languageModules = { './i18n/en.json': enImporter };
    const bridge = makeBridge('fr');

    const failed = renderHook(() => useScreenTranslations(languageModules, bridge));
    await waitFor(() => expect(failed.result.current.loading).toBe(false));
    // The mount that saw the failure still gets a working hook: an empty
    // dictionary, whose misses fall back to the key.
    expect(failed.result.current.t('greeting')).toBe('greeting');
    failed.unmount();

    // The failure was not cached under French either: the later mount retries
    // the en import and serves the dictionary it brings.
    const retried = renderHook(() => useScreenTranslations(languageModules, bridge));
    await waitFor(() => expect(retried.result.current.t('greeting')).toBe('Hello'));
    expect(retried.result.current.loading).toBe(false);
    expect(enImporter).toHaveBeenCalledTimes(2);
    retried.unmount();
    expect(errorSpy).toHaveBeenCalled();
  });

  /*
   * A failed switch may not wipe the screen: the dictionary already shown is
   * the only words the user has, so it stays, with no loading frame, until a
   * later import for some language actually lands.
   */
  it('keeps the words on screen when a language switch fails to load', async () => {
    let rejectGerman: (error: Error) => void = () => {};
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const deImporter = vi.fn(
      () =>
        new Promise<{ default: Record<string, string> }>((_resolve, reject) => {
          rejectGerman = reject;
        })
    );
    let subscriptionCallback: ((property: LanguageProperty) => void) | undefined;
    const bridge: ChildMfeBridge = {
      extDomainId: 'test-domain',
      extensionId: 'test-instance',
      getProperty: vi.fn(() => ({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'en',
      })),
      subscribeToProperty: vi.fn(
        (_propertyName: string, callback: (property: LanguageProperty) => void) => {
          subscriptionCallback = callback;
          return vi.fn();
        },
      ),
      executeActionsChain: vi.fn().mockReturnValue(undefined),
      registerActionHandler: vi.fn(),
    };
    const languageModules = {
      './i18n/en.json': enImporter,
      './i18n/de.json': deImporter,
    };

    const renderLog: boolean[] = [];
    const { result } = renderRecordingHook(languageModules, bridge, renderLog);
    await waitFor(() => expect(result.current.t('greeting')).toBe('Hello'));
    renderLog.length = 0;

    await act(async () => {
      subscriptionCallback?.({ id: FRONTX_SHARED_PROPERTY_LANGUAGE, value: 'de' });
    });
    await act(async () => {
      rejectGerman(new Error('chunk load failed'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // The English words are still on screen and no render ever showed the
    // loading branch: the failure ended the load, it did not wipe it.
    expect(result.current.t('greeting')).toBe('Hello');
    expect(result.current.loading).toBe(false);
    expect(renderLog.length).toBeGreaterThan(0);
    expect(renderLog.every((loading) => loading === false)).toBe(true);
  });
});

/*
 * The direction cases run the two hooks together the way a screen wires them:
 * the direction hook takes the language the translations hook reports. Each
 * commit logs the words and the host direction its layout phase saw, and the
 * probe's own layout effect runs after the direction hook's, so a logged
 * direction is the one that commit paints.
 */
const commitLog: Array<{ word: string; dir: string }> = [];

function DirectionScreenProbe({
  languageModules,
  bridge,
}: {
  languageModules: Parameters<typeof useScreenTranslations>[0];
  bridge: ChildMfeBridge;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { t, language } = useScreenTranslations(languageModules, bridge);
  useHostDirection(containerRef, language);
  useLayoutEffect(() => {
    const rootNode = containerRef.current?.getRootNode();
    const dir = rootNode && 'host' in rootNode ? (rootNode.host as HTMLElement).dir : '';
    commitLog.push({ word: t('greeting'), dir });
  });
  return <div ref={containerRef}>{t('greeting')}</div>;
}

const shadowHosts: HTMLElement[] = [];

function shadowMountNode() {
  const host = document.createElement('div');
  const shadowRoot = host.attachShadow({ mode: 'open' });
  const mountNode = document.createElement('div');
  shadowRoot.appendChild(mountNode);
  document.body.appendChild(host);
  shadowHosts.push(host);
  return { host, mountNode };
}

afterEach(() => {
  commitLog.length = 0;
  for (const host of shadowHosts.splice(0)) {
    host.remove();
  }
});

describe('a screen whose direction follows the language on screen', () => {
  it('stays ltr when an en-only screen is asked for arabic', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const languageModules = {
      './i18n/en.json': async () => ({ default: { greeting: 'Hello' } }),
    };
    const { host, mountNode } = shadowMountNode();

    render(<DirectionScreenProbe languageModules={languageModules} bridge={makeBridge('ar')} />, {
      container: mountNode,
    });

    await waitFor(() => expect(commitLog[commitLog.length - 1]?.word).toBe('Hello'));

    expect(host.dir).toBe('ltr');
  });

  it('turns rtl when the arabic dictionary is on screen, on the commit that brings the words', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let resolveArabic: (module: { default: Record<string, string> }) => void = () => {};
    const enImporter = vi.fn(async () => ({ default: { greeting: 'Hello' } }));
    const arImporter = vi.fn(
      () =>
        new Promise<{ default: Record<string, string> }>((resolve) => {
          resolveArabic = resolve;
        })
    );
    const languageModules = {
      './i18n/en.json': enImporter,
      './i18n/ar.json': arImporter,
    };
    let subscriptionCallback: ((property: LanguageProperty) => void) | undefined;
    const bridge: ChildMfeBridge = {
      extDomainId: 'test-domain',
      extensionId: 'test-instance',
      getProperty: vi.fn(() => ({
        id: FRONTX_SHARED_PROPERTY_LANGUAGE,
        value: 'en',
      })),
      subscribeToProperty: vi.fn(
        (_propertyName: string, callback: (property: LanguageProperty) => void) => {
          subscriptionCallback = callback;
          return vi.fn();
        },
      ),
      executeActionsChain: vi.fn().mockReturnValue(undefined),
      registerActionHandler: vi.fn(),
    };
    const { host, mountNode } = shadowMountNode();

    render(<DirectionScreenProbe languageModules={languageModules} bridge={bridge} />, {
      container: mountNode,
    });
    await waitFor(() => expect(commitLog[commitLog.length - 1]?.word).toBe('Hello'));
    expect(host.dir).toBe('ltr');
    commitLog.length = 0;

    await act(async () => {
      subscriptionCallback?.({ id: FRONTX_SHARED_PROPERTY_LANGUAGE, value: 'ar' });
    });

    // The Arabic import is still in flight: the English words stay, and with
    // them the left-to-right direction.
    expect(host.dir).toBe('ltr');

    await act(async () => {
      resolveArabic({ default: { greeting: 'Marhaba' } });
    });

    await waitFor(() => expect(host.dir).toBe('rtl'));

    // The commit that brought the Arabic words is the one that brought rtl,
    // and no commit painted English words with the Arabic direction.
    const arabicCommit = commitLog.find((entry) => entry.word === 'Marhaba');
    expect(arabicCommit).toBeDefined();
    expect(arabicCommit?.dir).toBe('rtl');
    expect(commitLog.some((entry) => entry.word === 'Hello' && entry.dir === 'rtl')).toBe(false);
  });
});
