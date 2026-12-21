/**
 * The values a new screen package takes, per substitution kind.
 *
 * The scaffold says where a value goes; this module says what the value is.
 * Every value is derived from three inputs: the slug, the human title, and
 * the project identity (`vendor.package`) that GTS instance ids chain onto.
 */

import { randomBytes } from 'node:crypto';

import { Gts, type GtsIDSegment } from '@globaltypesystem/gts-ts';

/** The project identity the GTS instance ids chain onto. */
export interface ProjectIdentity {
  vendor: string;
  package: string;
}

export interface ScreenValues {
  /** `@gears-frontx/<slug>-mfe` */
  packageName: string;
  /** `--port <n>`, the spelling the scaffold's find carries a space in. */
  previewPort: string;
  /** `<vendor>.<package>.mfe.<snake>_manifest.v1` */
  gtsManifestInstance: string;
  /** `<vendor>.<package>.mfe.<snake>.v1` */
  gtsEntryInstance: string;
  /** `<vendor>.<package>.screens.<snake>.v1` */
  gtsExtensionInstance: string;
  /** `/<slug>` */
  route: string;
  menuLabel: string;
  htmlTitle: string;
  /** `<slug>/home` */
  sliceName: string;
  /** `<slug>-mfe-app` */
  appId: string;
  screenTitle: string;
}

/** The slug with `-` turned into `_`, the shape GTS id tokens and slice names use. */
export function slugToSnake(slug: string): string {
  return slug.split('-').join('_');
}

/**
 * The instance segment of a GTS id keeps exactly five dot-separated tokens.
 * `gts-id-conventions.md`, "Rule for new MFE packages in template-mfe", rule 2:
 * "Count the instance segment's tokens before writing it: five, every kind, no
 * exceptions - including the screen extension ID, whose instance segment is its
 * third `~`-separated segment."
 */
export function assertFiveInstanceTokens(instanceSegment: string, what: string): void {
  const tokens = instanceSegment.split('.');
  if (tokens.length !== 5 || tokens.some((token) => token === '')) {
    throw new Error(
      `The ${what} instance segment "${instanceSegment}" does not spend exactly five ` +
        `dot-separated tokens (vendor.package.namespace.type.vN).`
    );
  }
}

/** Values per substitution kind, all derived from the slug, title, port and identity. */
export function computeScreenValues(
  slug: string,
  title: string,
  port: number,
  identity: ProjectIdentity
): ScreenValues {
  const snake = slugToSnake(slug);
  const manifestInstance = `${identity.vendor}.${identity.package}.mfe.${snake}_manifest.v1`;
  const entryInstance = `${identity.vendor}.${identity.package}.mfe.${snake}.v1`;
  const extensionInstance = `${identity.vendor}.${identity.package}.screens.${snake}.v1`;
  assertFiveInstanceTokens(manifestInstance, 'manifest id');
  assertFiveInstanceTokens(entryInstance, 'entry id');
  assertFiveInstanceTokens(extensionInstance, 'extension id');
  return {
    packageName: `@gears-frontx/${slug}-mfe`,
    previewPort: `--port ${port}`,
    gtsManifestInstance: manifestInstance,
    gtsEntryInstance: entryInstance,
    gtsExtensionInstance: extensionInstance,
    route: `/${slug}`,
    menuLabel: title,
    htmlTitle: title,
    sliceName: `${slug}/home`,
    appId: `${slug}-mfe-app`,
    screenTitle: title,
  };
}

/** The literal value a substitution kind writes, or undefined for the keyed kinds. */
export function substitutionValue(kind: string, values: ScreenValues): string | undefined {
  switch (kind) {
    case 'package-name':
      return values.packageName;
    case 'preview-port':
      return values.previewPort;
    case 'gts-manifest-instance':
      return values.gtsManifestInstance;
    case 'gts-entry-instance':
      return values.gtsEntryInstance;
    case 'gts-extension-instance':
      return values.gtsExtensionInstance;
    case 'route':
      return values.route;
    case 'menu-label':
      return values.menuLabel;
    case 'html-title':
      return values.htmlTitle;
    case 'slice-name':
      return values.sliceName;
    case 'app-id':
      return values.appId;
    default:
      return undefined;
  }
}

/**
 * The three GTS instance ids a new screen introduces, for the conflict check
 * against the packages the project already has.
 */
export function gtsInstanceIds(values: ScreenValues): string[] {
  return [values.gtsManifestInstance, values.gtsEntryInstance, values.gtsExtensionInstance];
}

/**
 * The segment that names the instance in a GTS id: the last one of a chain. An
 * open reference (closing `~`) has it too. A type id on its own names no
 * instance, and neither does a wildcard pattern or a string GTS cannot parse.
 */
export function gtsInstanceSegment(id: string): GtsIDSegment | undefined {
  if (!Gts.isValidGtsID(id)) return undefined;
  const { segments } = Gts.parseGtsID(id);
  const last = segments.at(-1);
  return segments.length > 1 && !last?.isWildcard ? last : undefined;
}

/** The vendor token of an identity derived for a project with no own package yet. */
export function derivedVendorToken(): string {
  return `project_${randomBytes(6).toString('hex')}`;
}
