import { intlLocaleOf, languageTagOf, type PartOf, type WidgetTexts, type WidgetTextsByLanguage } from '@gears-frontx/frontx-dashboard-root/contract';

/*
 * The word resolver: one whole `WidgetTexts` object per language and table, so a memo on a widget's words holds
 * between draws. For every key on its own, the nearest table that gives a usable word wins: the product's table
 * by the nearest language tag, then the product's own `en` words, then the built-in English. A word of the wrong
 * kind, or an empty one, falls through; a function that throws, or answers with no string or an empty one, falls
 * to the next table for that call.
 */

type Table = Readonly<Record<string, unknown>>;

/** The script a tag means, written or likely: `zh-TW` is Hant, `de-CH` is Latn; undefined for a tag Intl has no data for. */
const scriptOf = (tag: string): string | undefined => {
  try {
    return new Intl.Locale(tag).maximize().script ?? undefined;
  } catch {
    return undefined;
  }
};

/**
 * The tags to try for one language, nearest first: the tag, then each tag cut from its end, then its language and
 * region alone (`zh-Hant-TW` also tries `zh-TW`; a tag with a variant tries no tag with the variant, so
 * `ca-Latn-ES-valencia` tries `ca-ES` and not `ca-ES-valencia`), then the tag's likely script when no cut names that
 * script, and the bare language when no cut names it. A language read in a script that is not its usual one does not fall
 * to the bare language: `zh-TW` tries `zh-Hant` and never `zh`. A language Intl has no script data for compares
 * with its cuts as unknown, so `tlh-US` falls to `tlh`, while `tlh-Latn` names a script and does not.
 */
function chainOf(tag: string): string[] {
  const parts = tag.replace(/-[a-z0-9]-.*$/i, '').split('-');
  const script = scriptOf(tag);
  const cuts = parts.map((_, at) => parts.slice(0, parts.length - at).join('-'));
  // The region is a part of its own after the language, two letters or three digits, and the script is never one:
  // `de-Latn-CH-1996` finds `de-CH`, and the extension is cut off above, so none of its parts can be taken for one.
  const regionPart = parts.slice(1).find((part) => /^(?:[a-z]{2}|[0-9]{3})$/i.test(part));
  const region = regionPart === undefined ? undefined : `${parts[0]}-${regionPart}`;
  const likely = script !== undefined && !cuts.some((one) => one.split('-')[1] === script) ? [`${parts[0]}-${script}`] : [];
  return [...new Set([tag, ...cuts.slice(0, -1), ...(region ? [region] : []), ...likely, parts[0]])].filter((one) => one === tag || scriptOf(one) === script);
}

const isGroup = (value: unknown): value is Table => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A table's words by canonical tag. The first of two keys that come to one tag counts, and a key that is no tag is
 * skipped. Nothing is written about either here: every widget of a page resolves the same table.
 */
function byTag(table: Table | undefined): Map<string, unknown> {
  const found = new Map<string, unknown>();
  if (table === undefined) return found;
  for (const [key, words] of Object.entries(table)) {
    const tag = languageTagOf(key);
    if (tag !== undefined && !found.has(tag)) found.set(tag, words);
  }
  return found;
}

/** A word a table gives, or undefined to fall through: only a value of the default's own kind, never blank. */
function wordOf(given: unknown, fallback: unknown): unknown {
  if (typeof fallback === 'string') return typeof given === 'string' && given.trim() !== '' ? given : undefined;
  if (typeof fallback === 'function') {
    if (typeof given !== 'function') return undefined;
    // A function answers while a widget draws: a throw, a blank or a non-string gives the next table's words for that call.
    return (...args: unknown[]) => {
      let answer: unknown;
      try {
        answer = (given as (...inner: unknown[]) => unknown)(...args);
      } catch {
        answer = undefined;
      }
      return typeof answer === 'string' && answer.trim() !== '' ? answer : (fallback as (...inner: unknown[]) => string)(...args);
    };
  }
  return undefined;
}

/** The words of one key, nearest table first, over the default's kind. */
function merge(layers: readonly unknown[], fallback: Table): Table {
  return Object.fromEntries(
    Object.entries(fallback).map(([key, base]) => {
      const given = layers.map((layer) => (isGroup(layer) && Object.hasOwn(layer, key) ? layer[key] : undefined));
      if (!isGroup(base)) {
        // Farthest first, so a function that answers with nothing falls to the next table for that call, not straight to the built-in.
        return [key, given.reduceRight((below: unknown, one) => wordOf(one, below) ?? below, base)];
      }
      return [key, merge(given, base)];
    }),
  );
}

/**
 * One rule on the catalog's words, before the merge: `metric.points` without `pointsSpoken` in one table gives its
 * `points` for both, so the shown and the spoken form of a change never mix languages. It belongs to the catalog's
 * words alone, so a custom widget's own group named `metric` keeps the words its author gave it.
 */
function ruledCatalog(table: WidgetTextsByLanguage | undefined): Table | undefined {
  if (table === undefined) return undefined;
  return Object.fromEntries(
    Object.entries(table).map(([tag, words]) => {
      if (!isGroup(words)) return [tag, words];
      const metric = words.metric;
      if (!isGroup(metric) || !Object.hasOwn(metric, 'points') || Object.hasOwn(metric, 'pointsSpoken')) return [tag, words];
      return [tag, { ...words, metric: { ...metric, pointsSpoken: metric.points } }];
    }),
  );
}

/** One resolved object per language and pair of tables, so a memo on the words holds between draws. Weak on the tables, and bounded in the languages kept per pair. */
const NO_TABLE: object = {};
const LANGUAGES_KEPT = 8;
const cache = new WeakMap<object, WeakMap<object, Map<string, unknown>>>();

function cached<T extends object>(locale: string, table: object | undefined, english: T, build: () => T): T {
  let perEnglish = cache.get(table ?? NO_TABLE);
  if (perEnglish === undefined) {
    perEnglish = new WeakMap();
    cache.set(table ?? NO_TABLE, perEnglish);
  }
  let perLocale = perEnglish.get(english);
  if (perLocale === undefined) {
    perLocale = new Map();
    perEnglish.set(english, perLocale);
  }
  const kept = perLocale.get(locale);
  if (kept !== undefined) return kept as T;
  const oldest = perLocale.keys().next().value;
  if (perLocale.size >= LANGUAGES_KEPT && oldest !== undefined) perLocale.delete(oldest);
  const built = build();
  perLocale.set(locale, built);
  return built;
}

function resolve<T extends object>(locale: string, table: Table | undefined, english: T): T {
  const words = byTag(table);
  const chain = chainOf(intlLocaleOf(locale));
  // A set, because the chain of an English tag holds `en` already: a table read twice would call a function of it that
  // throws or answers with nothing twice in one lookup.
  const layers = [...new Set([...chain, 'en'])].map((tag) => words.get(tag)).filter((one) => one !== undefined);
  return merge(layers, english as Table) as T;
}

/**
 * The texts of a catalog widget: the product's table for the nearest language tag it has, then the product's own
 * `en` words, then the built-in English. The same language and table give the same object, so a memo on it holds;
 * a table drawn anew each render gets a new object with it.
 */
export function resolveTexts(locale: string, table: WidgetTextsByLanguage | undefined, english: WidgetTexts): WidgetTexts {
  return cached(locale, table, english, () => resolve(locale, ruledCatalog(table), english));
}

/**
 * The own words of a custom widget: the same resolver over the words its author ships by language, with the
 * author's English behind them. `textsOf('de-CH', { de: { breach: 'Verletzt' } }, { breach: 'Breached' })` gives
 * `{ breach: 'Verletzt' }`. `T` is inferred from the English words alone, so a table may carry any part of them,
 * key by key, and no key the English words do not have.
 */
export function textsOf<T extends object>(locale: string, table: Readonly<Record<string, PartOf<NoInfer<T>>>> | undefined, english: T): T {
  return cached(locale, table, english, () => resolve(locale, table as Table | undefined, english));
}
