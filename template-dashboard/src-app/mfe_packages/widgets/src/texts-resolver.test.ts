import { describe, expect, it } from 'vitest';

import { DEFAULT_WIDGET_TEXTS, type WidgetTextsPart } from './states';
import { resolveTexts, textsOf } from './texts';

/*
 * The word resolver: which table a language reads, in which order, and what falls through. Every row of the
 * language table in the contract's section on reading the language is a case below. The languages are tested
 * through the words `resolveTexts` gives, never through the chain it builds.
 */

/** A table whose every entry names itself, so the winner is read off the word. */
const named = (...tags: string[]) => Object.fromEntries(tags.map((tag) => [tag, { empty: tag }]));

describe('the language a table is read by', () => {
  it.each([
    ['de-CH', 'de-CH'],
    ['de-ch', 'de-CH'],
    ['zh-Hant-TW', 'zh-Hant-TW'],
    ['zh-TW', 'zh-TW'],
    ['zh-HK', 'zh-HK'],
    ['zh-CN', 'zh-CN'],
    ['pt-BR', 'pt-BR'],
    ['iw', 'he'],
    ['tlh', 'tlh'],
  ])('%s reads the table of %s first', (locale, tag) => {
    expect(resolveTexts(locale, named(tag, 'en'), DEFAULT_WIDGET_TEXTS).empty).toBe(tag);
  });

  it.each([
    ['de-CH', ['de-CH', 'de-Latn', 'de']],
    ['zh-Hant-TW', ['zh-Hant-TW', 'zh-Hant', 'zh-TW']],
    ['zh-TW', ['zh-TW', 'zh-Hant']],
    ['zh-HK', ['zh-HK', 'zh-Hant']],
    ['zh-CN', ['zh-CN', 'zh-Hans', 'zh']],
    ['pt-BR', ['pt-BR', 'pt-Latn', 'pt']],
    ['en', ['en', 'en-Latn']],
    ['tlh-US', ['tlh-US', 'tlh']],
    ['de-Latn-CH', ['de-Latn-CH', 'de-Latn', 'de-CH', 'de']],
  ])('%s tries the tags of its chain %s in this order', (locale, chain) => {
    // The first tag of the chain the table carries wins, so every tail of the chain names the tag tried next.
    for (const at of chain.keys()) {
      expect(resolveTexts(locale, named(...chain.slice(at)), DEFAULT_WIDGET_TEXTS).empty).toBe(chain[at]);
    }
  });

  it('falls from de-CH over its script form to de', () => {
    expect(resolveTexts('de-CH', named('de'), DEFAULT_WIDGET_TEXTS).empty).toBe('de');
    expect(resolveTexts('de-CH', named('de-Latn'), DEFAULT_WIDGET_TEXTS).empty).toBe('de-Latn');
  });

  it.each([
    ['zh-Hant-TW', 'zh-Hant'],
    ['zh-TW', 'zh-Hant'],
    ['zh-HK', 'zh-Hant'],
  ])('%s falls to its script %s', (locale, tag) => {
    expect(resolveTexts(locale, named(tag), DEFAULT_WIDGET_TEXTS).empty).toBe(tag);
  });

  it.each([
    ['zh-Hant-TW'],
    ['zh-TW'],
    ['zh-HK'],
  ])('%s never falls to the bare language: a language in a script that is not its usual one does not read zh', (locale) => {
    expect(resolveTexts(locale, named('zh'), DEFAULT_WIDGET_TEXTS).empty).toBe(DEFAULT_WIDGET_TEXTS.empty);
  });

  it('falls from zh-CN over its script form to zh', () => {
    expect(resolveTexts('zh-CN', named('zh'), DEFAULT_WIDGET_TEXTS).empty).toBe('zh');
    expect(resolveTexts('zh-CN', named('zh-Hans'), DEFAULT_WIDGET_TEXTS).empty).toBe('zh-Hans');
  });

  it('falls from pt-BR over its script form to pt', () => {
    expect(resolveTexts('pt-BR', named('pt'), DEFAULT_WIDGET_TEXTS).empty).toBe('pt');
    expect(resolveTexts('pt-BR', named('pt-Latn'), DEFAULT_WIDGET_TEXTS).empty).toBe('pt-Latn');
  });

  it.each([
    ['pt_BR'],
    ['not a tag'],
    ['x-klingon'],
    [''],
  ])('%s is no language tag and reads English', (locale) => {
    expect(resolveTexts(locale, named('pt-BR', 'de'), DEFAULT_WIDGET_TEXTS).empty).toBe(DEFAULT_WIDGET_TEXTS.empty);
  });

  it('reads a language Intl has no data for, and English when no table has it', () => {
    expect(resolveTexts('german', named('german'), DEFAULT_WIDGET_TEXTS).empty).toBe('german');
    expect(resolveTexts('german', named('de'), DEFAULT_WIDGET_TEXTS).empty).toBe(DEFAULT_WIDGET_TEXTS.empty);
    expect(resolveTexts('tlh', named('tlh'), DEFAULT_WIDGET_TEXTS).empty).toBe('tlh');
  });

  it('reads a language Intl has no script data for by its bare language, and one in a named script not at all', () => {
    // Intl has no script data for tlh, so an unknown script and no script count as the same: tlh-US falls to tlh.
    // tlh-Latn names a script, and tlh has none, so tlh-Latn does not fall to tlh.
    expect(resolveTexts('tlh-US', named('tlh'), DEFAULT_WIDGET_TEXTS).empty).toBe('tlh');
    expect(resolveTexts('tlh-Latn', named('tlh'), DEFAULT_WIDGET_TEXTS).empty).toBe(DEFAULT_WIDGET_TEXTS.empty);
    expect(resolveTexts('tlh-Latn', named('tlh-Latn'), DEFAULT_WIDGET_TEXTS).empty).toBe('tlh-Latn');
  });

  it.each([
    ['zh-Hant-TW', 'zh-TW'],
    ['zh-Hans-CN', 'zh-CN'],
    ['de-Latn-CH', 'de-CH'],
    ['de-Latn-CH-1996', 'de-CH'],
    ['es-Latn-419', 'es-419'],
  ])('%s finds the table of %s, its language and region alone', (locale, tag) => {
    // A language that names its usual script reads the table of the tag without it, under the same check of the
    // script. The region is found behind the script too, so a variant after it hides no table.
    expect(resolveTexts(locale, named(tag), DEFAULT_WIDGET_TEXTS).empty).toBe(tag);
  });

  it.each([
    ['de-CH-1996', ['de-CH-1996', 'de-CH', 'de-Latn', 'de']],
  ])('%s tries the tags of its chain %s in this order', (locale, chain) => {
    // The region without the script stands before the likely script: de-CH-1996 reads de-CH, not de-Latn.
    for (const at of chain.keys()) {
      expect(resolveTexts(locale, named(...chain.slice(at)), DEFAULT_WIDGET_TEXTS).empty).toBe(chain[at]);
    }
  });

  it('takes no part of an extension for a region: es-u-419 reads the table of es, not of es-419', () => {
    expect(resolveTexts('es-u-419', named('es-419', 'es'), DEFAULT_WIDGET_TEXTS).empty).toBe('es');
  });

  it('reads a script that is not the usual one without falling to the bare language', () => {
    expect(resolveTexts('sr-Latn', named('sr-Latn', 'sr'), DEFAULT_WIDGET_TEXTS).empty).toBe('sr-Latn');
    expect(resolveTexts('sr-Latn', named('sr'), DEFAULT_WIDGET_TEXTS).empty).toBe(DEFAULT_WIDGET_TEXTS.empty);
    expect(resolveTexts('sr', named('sr'), DEFAULT_WIDGET_TEXTS).empty).toBe('sr');
  });
});

describe('the order of the tables, key by key', () => {
  const german: WidgetTextsPart = { empty: 'Leer', cannotBeShown: 'Kaputt' };

  it('takes each key from the nearest table that gives it', () => {
    const texts = resolveTexts('de-CH', { 'de-CH': german, de: { empty: 'Deutschland' } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.empty).toBe('Leer');
    expect(texts.cannotBeShown).toBe('Kaputt');
    expect(texts.showData).toBe(DEFAULT_WIDGET_TEXTS.showData);
  });

  it('falls back to a wider tag of the same table for the keys it misses', () => {
    const texts = resolveTexts('de-CH', { 'de-CH': { empty: 'Leer' }, de: german }, DEFAULT_WIDGET_TEXTS);
    expect(texts.empty).toBe('Leer');
    expect(texts.cannotBeShown).toBe('Kaputt');
  });

  it('takes a key the language has not from the product en words before the built-in English', () => {
    const texts = resolveTexts('de', { de: { empty: 'Leer' }, en: { cannotBeShown: 'Broken here' } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.empty).toBe('Leer');
    expect(texts.cannotBeShown).toBe('Broken here');
    expect(texts.showData).toBe(DEFAULT_WIDGET_TEXTS.showData);
  });

  it('reads the product en words for English, and the built-in only behind them', () => {
    const texts = resolveTexts('en', { en: { empty: 'Nothing here' } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.empty).toBe('Nothing here');
    expect(texts.cannotBeShown).toBe(DEFAULT_WIDGET_TEXTS.cannotBeShown);
  });

  it('takes an unknown key of a product table nowhere: only the built-in keys are read', () => {
    const texts = resolveTexts('de', { de: { noSuchKey: 'x' } as never }, DEFAULT_WIDGET_TEXTS);
    expect(Object.keys(texts).sort()).toEqual(Object.keys(DEFAULT_WIDGET_TEXTS).sort());
  });
});

describe('a word that does not serve', () => {
  it.each([
    ['a number', 42],
    ['null', null],
    ['an array', ['Leer']],
    ['an object', {}],
    ['a blank', '   '],
    ['an empty one', ''],
  ] as const)('gives %s nowhere and falls through', (_name, word) => {
    expect(resolveTexts('de', { de: { empty: word as never }, en: { empty: 'Englisch' } }, DEFAULT_WIDGET_TEXTS).empty).toBe('Englisch');
    expect(resolveTexts('de', { de: { empty: word as never } }, DEFAULT_WIDGET_TEXTS).empty).toBe(DEFAULT_WIDGET_TEXTS.empty);
  });

  it('gives a string where a function is wanted nowhere, and keeps the built-in wording', () => {
    const texts = resolveTexts('de', { de: { dataOf: 'Daten von' as never } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.dataOf('Laeufe')).toBe('Data of Laeufe');
  });

  it('lets a long word through: no limit on the length of a text', () => {
    const long = 'x'.repeat(400);
    expect(resolveTexts('de', { de: { empty: long } }, DEFAULT_WIDGET_TEXTS).empty).toBe(long);
    expect(resolveTexts('de', { de: { dataOf: () => long } }, DEFAULT_WIDGET_TEXTS).dataOf('Laeufe')).toBe(long);
  });

  it('falls to the next table when a function throws, for that call alone', () => {
    const boom = () => {
      throw new Error('no');
    };
    // The product's en words carry a text of their own, so the fall goes to them and not to the built-in English.
    const texts = resolveTexts('de', { de: { dataOf: boom }, en: { dataOf: (title: string) => `EN ${title}` } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.dataOf('Laeufe')).toBe('EN Laeufe');
    const only = resolveTexts('de', { de: { dataOf: boom } }, DEFAULT_WIDGET_TEXTS);
    expect(only.dataOf('Laeufe')).toBe('Data of Laeufe');
    expect(only.empty).toBe(DEFAULT_WIDGET_TEXTS.empty);
  });

  it('falls to the next table when a function answers with no string or an empty one', () => {
    const texts = resolveTexts('de', { de: { dataOf: () => undefined as never }, en: { dataOf: (title: string) => `EN ${title}` } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.dataOf('Laeufe')).toBe('EN Laeufe');
    for (const nothing of ['', '   ', 42, null]) {
      const perCall = resolveTexts('de', { de: { dataOf: () => nothing as never } }, DEFAULT_WIDGET_TEXTS);
      expect(perCall.dataOf('Laeufe')).toBe(`Data of Laeufe`);
    }
  });

  it('keeps a function that answers well', () => {
    const texts = resolveTexts('de', { de: { dataOf: (title: string) => `Daten von ${title}` } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.dataOf('Laeufe')).toBe('Daten von Laeufe');
  });
});

describe('the en table in one lookup', () => {
  it('calls a function of the en table once per lookup for English, and the built-in word comes', () => {
    let calls = 0;
    const table = { en: { dataOf: () => { calls += 1; return ''; } } };
    const texts = resolveTexts('en', table, DEFAULT_WIDGET_TEXTS);
    expect(texts.dataOf('Laeufe')).toBe('Data of Laeufe');
    expect(texts.dataOf('Laeufe')).toBe('Data of Laeufe');
    expect(calls).toBe(2);
  });

  it('calls a function of the en table once per lookup for en-GB too', () => {
    let calls = 0;
    const table = { en: { dataOf: () => { calls += 1; return ''; } } };
    const texts = resolveTexts('en-GB', table, DEFAULT_WIDGET_TEXTS);
    expect(texts.dataOf('Laeufe')).toBe('Data of Laeufe');
    expect(calls).toBe(1);
  });

  it('still reads the en table for another language, last before the built-in words', () => {
    expect(resolveTexts('de', { en: { empty: 'Nothing here' } }, DEFAULT_WIDGET_TEXTS).empty).toBe('Nothing here');
  });
});

describe('the rule for metric.points', () => {
  const points = (value: string) => `${value} PP`;

  it('gives points for both when one table names points and no pointsSpoken', () => {
    const texts = resolveTexts('de', { de: { metric: { points } } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.metric.points('2')).toBe('2 PP');
    expect(texts.metric.pointsSpoken('2')).toBe('2 PP');
  });

  it('keeps a pointsSpoken the same table gives', () => {
    const texts = resolveTexts('de', { de: { metric: { points, pointsSpoken: (value: string) => `${value} Prozentpunkte` } } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.metric.points('2')).toBe('2 PP');
    expect(texts.metric.pointsSpoken('2')).toBe('2 Prozentpunkte');
  });

  it('applies the rule per table before the merge: de names points only, en names pointsSpoken', () => {
    const texts = resolveTexts('de', { de: { metric: { points } }, en: { metric: { pointsSpoken: (value: string) => `${value} percentage points` } } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.metric.points('2')).toBe('2 PP');
    expect(texts.metric.pointsSpoken('2')).toBe('2 PP');
  });

  it('mixes keys across tables: de names points, and the built-in English keeps the keys it does not name', () => {
    const texts = resolveTexts('de', { de: { metric: { points } } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.metric.reference).toBe(DEFAULT_WIDGET_TEXTS.metric.reference);
  });

  it('does not apply the rule when the points word itself does not serve', () => {
    const texts = resolveTexts('de', { de: { metric: { points: '   ' as never } } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.metric.points('2')).toBe('2 pp');
    expect(texts.metric.pointsSpoken('2')).toBe('2 percentage points');
  });
});

describe('two keys that come to one tag', () => {
  it('lets the first count', () => {
    const texts = resolveTexts('pt-BR', { 'pt-br': { empty: 'primeira' }, 'pt-BR': { empty: 'segunda' } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.empty).toBe('primeira');
  });

  it('skips a key that is no tag', () => {
    const texts = resolveTexts('de', { de: { empty: 'Leer' }, pt_BR: { empty: 'x' }, 'not a tag': { empty: 'y' } }, DEFAULT_WIDGET_TEXTS);
    expect(texts.empty).toBe('Leer');
  });

  it('reads keys of the table the way it reads the language, so pt-br works', () => {
    expect(resolveTexts('pt-BR', { 'pt-br': { empty: 'primeira' } }, DEFAULT_WIDGET_TEXTS).empty).toBe('primeira');
    expect(resolveTexts('pt_BR', { 'pt-br': { empty: 'primeira' } }, DEFAULT_WIDGET_TEXTS).empty).toBe(DEFAULT_WIDGET_TEXTS.empty);
  });
});

describe('the identity of the resolved texts', () => {
  const table = { de: { empty: 'Leer' } };

  it('gives the same object for the same language and table, so a memo on it holds', () => {
    const first = resolveTexts('de', table, DEFAULT_WIDGET_TEXTS);
    const second = resolveTexts('de', table, DEFAULT_WIDGET_TEXTS);
    expect(second).toBe(first);
  });

  it('gives a new object for a new language or a new table', () => {
    const first = resolveTexts('de', table, DEFAULT_WIDGET_TEXTS);
    expect(resolveTexts('fr', table, DEFAULT_WIDGET_TEXTS)).not.toBe(first);
    expect(resolveTexts('de', { ...table }, DEFAULT_WIDGET_TEXTS)).not.toBe(first);
  });

  it('gives the same object with no table at all', () => {
    expect(resolveTexts('de', undefined, DEFAULT_WIDGET_TEXTS)).toBe(resolveTexts('de', undefined, DEFAULT_WIDGET_TEXTS));
  });

  it('keeps tables apart that carry the same words', () => {
    const other = { de: { empty: 'Leer' } };
    expect(resolveTexts('de', other, DEFAULT_WIDGET_TEXTS)).not.toBe(resolveTexts('de', table, DEFAULT_WIDGET_TEXTS));
  });
});

describe('textsOf, the own words of a custom widget', () => {
  it('reads its own table by the nearest tag, and its own English behind it', () => {
    const english = { breach: 'Breached' };
    expect(textsOf('de-CH', { de: { breach: 'Verletzt' } }, english).breach).toBe('Verletzt');
    expect(textsOf('de', { 'de-CH': { breach: 'Verletzt CH' } }, english).breach).toBe('Breached');
    expect(textsOf('en', { de: { breach: 'Verletzt' } }, english).breach).toBe('Breached');
    expect(textsOf('pt_BR', { de: { breach: 'Verletzt' } }, english).breach).toBe('Breached');
  });

  it('carries every key the author gives, and nothing of the built-in table', () => {
    const own = textsOf('de', { de: { breach: 'Verletzt', of: (share: string) => `${share} von` } }, { breach: 'Breached', of: (share: string) => `${share} of` });
    expect(own.breach).toBe('Verletzt');
    expect(own.of('2')).toBe('2 von');
    expect(Object.keys(own).sort()).toEqual(['breach', 'of']);
  });

  it('falls through a wrong kind, a blank and a throwing function to its own English', () => {
    const own = textsOf('de', { de: { breach: 42 as never, of: () => '' } }, { breach: 'Breached', of: (share: string) => `${share} of` });
    expect(own.breach).toBe('Breached');
    expect(own.of('2')).toBe('2 of');
  });

  it('keeps a group named metric of its own as its author wrote it: the rule for metric.points belongs to the catalog alone', () => {
    const english = { metric: { points: (value: string) => `${value} pts`, pointsSpoken: (value: string) => `${value} points` } };
    const own = textsOf('de', { de: { metric: { points: (value: string) => `${value} P` } } }, english);
    expect(own.metric.points('2')).toBe('2 P');
    expect(own.metric.pointsSpoken('2')).toBe('2 points');
  });

  it('infers its words from the English words alone, not from the table', () => {
    const english = { breach: 'Breached', of: (share: string) => `${share} of` };
    // Two languages whose entries carry different keys of the English words both type-check.
    const own = textsOf('de', { de: { breach: 'Verletzt' }, fr: { of: (share: string) => `${share} de` } }, english);
    // The result has every key of the English words.
    const every: typeof english = own;
    expect(every.breach).toBe('Verletzt');
    // Only the language's own chain is read: fr carries no breach, and for de the fr entry is not tried at all.
    expect(every.of('2')).toBe('2 of');
    // A key the English words do not have is refused, in a table and on the result.
    // @ts-expect-error a table key the English words do not have
    textsOf('de', { de: { breach: 'Verletzt', other: 'x' } }, english);
    // @ts-expect-error a result key the English words do not have
    own.other;
  });

  it('gives the same object for the same language and table', () => {
    const table = { de: { breach: 'Verletzt' } };
    const english = { breach: 'Breached' };
    expect(textsOf('de', table, english)).toBe(textsOf('de', table, english));
  });
});
