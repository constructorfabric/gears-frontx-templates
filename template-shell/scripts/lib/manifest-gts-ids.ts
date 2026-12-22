/**
 * The one reading of which manifest fields hold GTS ids, shared by the publish
 * step's id gate and `npm run new:screen`.
 */

/** One value of an id field, with the path of the field that holds it. */
export interface LocatedGtsId {
  field: string;
  /** As the JSON has it: `undefined` for a missing id, any other type for a malformed one. */
  id: unknown;
}

/**
 * Collect every GTS identifier a manifest carries, each paired with its
 * position. Reads both shapes: the source `mfe.json` (a top-level `exposes`
 * whose values are arrays of ids) and the enriched build manifest
 * (`manifest.exposes[*].entries`).
 *
 * The position travels with the id because the value alone does not say where
 * to edit: the same entry id is repeated in several fields, so reporting only
 * the string sends a reader looking through the whole file for it.
 *
 * The input is parsed JSON of any shape and never makes this throw. A malformed
 * id stays in the result as the value it is, and a collection that is no array
 * as `undefined`, so a caller that validates the ids still refuses them, and a
 * caller that only looks for ids passes over them. Not everything malformed is
 * in the result: an absent or `null` collection gives nothing, and neither does
 * an enriched expose that is a string, a number or a boolean, or an object
 * without `entries`. Whether those are required is the caller's rule.
 *
 * The `schemas` documents are deliberately left out. Their `$id` and
 * `x-gts-type-ref` and `x-gts-instance-ref` values are URI-prefixed and nested at arbitrary depth, and the
 * schema loader in @gears-frontx/gts-plugin already parses them on its own
 * terms; a second traversal here would be a second opinion about a document
 * the publish step otherwise copies through untouched.
 */
export function collectGtsIds(mfeJson: unknown): LocatedGtsId[] {
  const ids: LocatedGtsId[] = [];

  const add = (field: string, id: unknown): void => {
    ids.push({ field, id });
  };
  const forEachItem = (field: string, items: unknown, visit: (at: string, item: unknown) => void): void => {
    if (items === undefined || items === null) return;
    if (Array.isArray(items)) items.forEach((item, index) => visit(`${field}[${index}]`, item));
    else add(field, undefined);
  };
  const addEach = (field: string, values: unknown): void => forEachItem(field, values, add);

  const manifest = property(mfeJson, 'manifest');
  add('manifest.id', property(manifest, 'id'));
  const enrichedExposes = property(manifest, 'exposes');
  if (enrichedExposes === undefined) {
    Object.entries(property(mfeJson, 'exposes') ?? {}).forEach(([key, entryIds]) => {
      addEach(`exposes[${key}]`, entryIds);
    });
  } else {
    Object.entries(enrichedExposes ?? {}).forEach(([key, expose]) => {
      const at = `manifest.exposes[${key}]`;
      if (expose === null) add(at, undefined);
      else addEach(`${at}.entries`, property(expose, 'entries'));
    });
  }

  forEachItem('domains', property(mfeJson, 'domains'), (at, domain) => {
    add(`${at}.id`, property(domain, 'id'));
    for (const key of [
      'sharedProperties',
      'actions',
      'extensionsActions',
      'lifecycleStages',
      'extensionsLifecycleStages',
    ]) {
      addEach(`${at}.${key}`, property(domain, key));
    }
  });

  forEachItem('entries', property(mfeJson, 'entries'), (at, entry) => {
    add(`${at}.id`, property(entry, 'id'));
    for (const key of ['requiredProperties', 'optionalProperties', 'actions', 'domainActions']) {
      addEach(`${at}.${key}`, property(entry, key));
    }
  });

  forEachItem('extensions', property(mfeJson, 'extensions'), (at, extension) => {
    for (const key of ['id', 'domain', 'entry']) add(`${at}.${key}`, property(extension, key));
  });

  return ids;
}

/** A property of a parsed JSON value, `undefined` where the value has none. */
function property(value: unknown, key: string): unknown {
  return (value as Record<string, unknown> | null | undefined)?.[key];
}
