import { WIDGET_TEXT_KINDS } from '@gears-frontx/frontx-dashboard-root/contract';
import { describe, expect, it } from 'vitest';

import { DEFAULT_WIDGET_TEXTS } from './states';

/** Every leaf of the built-in English, as `path kind` by the value's own kind. */
const leavesOf = (table: unknown, path: string): string[] => {
  if (typeof table === 'string' || typeof table === 'function') return [`${path} ${typeof table}`];
  return Object.entries(table as Record<string, unknown>).flatMap(([key, value]) => leavesOf(value, path ? `${path}.${key}` : key));
};

/** Every leaf of the kinds table, as `path kind` by the kind it names: its leaves are the literals `string` and `function`. */
const kindsOf = (table: unknown, path: string): string[] => {
  if (table === 'string' || table === 'function') return [`${path} ${table}`];
  return Object.entries(table as Record<string, unknown>).flatMap(([key, value]) => kindsOf(value, path ? `${path}.${key}` : key));
};

/*
 * The kinds table in the contract (`WIDGET_TEXT_KINDS`) is what the root checks a publication against: it holds
 * only if the built-in English has exactly the keys and kinds the contract's `WidgetTexts` declares, key by key.
 */
describe('DEFAULT_WIDGET_TEXTS against the kinds table', () => {
  it('has exactly the keys and kinds of WidgetTexts, key by key', () => {
    expect(leavesOf(DEFAULT_WIDGET_TEXTS, '').sort()).toEqual(kindsOf(WIDGET_TEXT_KINDS, '').sort());
  });
});
