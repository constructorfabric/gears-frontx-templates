/**
 * The GTS identifier gate of the package publish step.
 */

import { join } from 'node:path';

import { Gts } from '@globaltypesystem/gts-ts';

import { collectGtsIds } from '../lib/manifest-gts-ids.js';
import type { RawEnrichedMfeJson } from './types.js';

/**
 * Refuse a package whose enriched manifest carries an identifier GTS cannot
 * parse.
 *
 * Without this gate every command stays green: an id one dot-token short of
 * the grammar compiles, type-checks, builds and lands in the package list, and
 * the only thing that rejects it is the host's bootstrap, which reports it as
 * a console error and leaves an empty navigation menu behind. Nothing then
 * names the file to edit, so the cost of the typo is a runtime hunt rather
 * than a failed build.
 *
 * The check runs through the same parser the runtime registry parses ids
 * with, so this gate cannot come to disagree with the runtime about what a
 * valid id is: a grammar restated here would start rejecting ids GTS accepts
 * the first time the id grammar moves.
 *
 * Validating here does not widen anyone's ownership of id syntax
 * (ADR 0005 keeps that in GTS): the plugin exposes no id-syntax surface to
 * call instead, this step is the last point that sees every package's
 * ids at once, and it is a build script rather than runtime, so the
 * confinement holds.
 *
 * Every invalid id in the package is reported together. Stopping at the first
 * would turn a manifest that carries several into one rebuild per typo.
 */
export function assertGtsIdsAreValid(
  mfeJson: RawEnrichedMfeJson,
  pkgPath: string,
  packageDir: string,
  mfeManifestPath: string,
): void {
  // `entries` and `extensions` are present: `assertRequiredCollectionsArePresent`
  // has already refused a manifest missing either, which the collector would
  // read as nothing to check. A value that is no string goes to the parser too.
  // The parser does not report it: it reads `value.includes` first and throws a
  // TypeError, so a missing or malformed id stops the publish step here, but
  // without the message below that names the field.
  const invalid = collectGtsIds(mfeJson)
    .map(({ field, id }) => ({ field, id, result: Gts.validateGtsID(id as string) }))
    .filter(({ result }) => !result.ok);

  if (invalid.length === 0) {
    return;
  }

  const detail = invalid
    .map(({ field, id, result }) => `  - ${field}: "${id}"\n      ${result.error}`)
    .join('\n');

  throw new Error(
    `[${packageDir}] ${invalid.length} invalid GTS identifier(s) in ${mfeManifestPath}:\n` +
      `${detail}\n` +
      `An id chains at least two '~'-delimited segments. The first carries the ` +
      `'gts.' prefix ahead of its five dot-tokens ` +
      `(gts.vendor.package.namespace.type.vN), every later segment carries the ` +
      `five alone, and any segment may end in a minor version. For example: ` +
      `gts.frontx.mfes.ext.extension.v1~my_org.my_app.screens.home.v1\n` +
      `Fix the ids in ${join(pkgPath, 'mfe.json')} and rebuild the package.`
  );
}
