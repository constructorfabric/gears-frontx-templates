/**
 * Which fields of a manifest hold GTS ids. `collectGtsIds()` is the reading the
 * publish step's id gate and `npm run new:screen` share;
 * `collectInstanceReferences()` adds, for the conflict scan of `new:screen`
 * only, the fields outside it that refer to an instance.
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
 * The `schemas` documents are deliberately left out. Their `$id` is
 * URI-prefixed, their references are nested at arbitrary depth, and the schema
 * loader in @gears-frontx/gts-plugin already parses them on its own terms; a
 * traversal here would be a second opinion about a document the publish step
 * otherwise copies through untouched.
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

/**
 * The values of the manifest fields that refer to an instance and that
 * `collectGtsIds()` does not read: for every lifecycle hook of a domain or an
 * extension its `stage`, and the `target` and `payload.subject` of each action
 * in its chain, through every `next` and `fallback`; in `schemas`, every
 * `x-gts-instance-ref`, which can name one instance (an own action type that
 * fixes its target). Fields that refer to a type (`extensionsTypeId`, the
 * `type` of an action) are left out. So are the other fields of a payload:
 * only the schema of its action says what they hold.
 *
 * The input is parsed JSON of any shape and never makes this throw. Chains and
 * schemas are walked with a list of what is left, not by recursion: JSON sets no
 * limit to their depth, the call stack does.
 */
export function collectInstanceReferences(mfeJson: unknown): string[] {
  const references: unknown[] = [];

  const chains: unknown[] = [];
  for (const owner of [...items(property(mfeJson, 'domains')), ...items(property(mfeJson, 'extensions'))]) {
    for (const hook of items(property(owner, 'lifecycle'))) {
      references.push(property(hook, 'stage'));
      chains.push(property(hook, 'actions_chain'));
    }
  }
  while (chains.length > 0) {
    const chain = chains.pop();
    if (typeof chain !== 'object' || chain === null) continue;
    const action = property(chain, 'action');
    references.push(property(action, 'target'), property(property(action, 'payload'), 'subject'));
    chains.push(property(chain, 'next'), property(chain, 'fallback'));
  }

  const schemaNodes: unknown[] = [property(mfeJson, 'schemas')];
  while (schemaNodes.length > 0) {
    const node = schemaNodes.pop();
    if (typeof node !== 'object' || node === null) continue;
    references.push(property(node, 'x-gts-instance-ref'));
    for (const child of Object.values(node)) schemaNodes.push(child);
  }

  return references.filter((reference) => typeof reference === 'string');
}

/** The items of a parsed JSON array, none for any other value. */
function items(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** A property of a parsed JSON value, `undefined` where the value has none. */
function property(value: unknown, key: string): unknown {
  return (value as Record<string, unknown> | null | undefined)?.[key];
}
