/**
 * Argument parsing for `npm run new:screen`.
 *
 * The command takes a screen slug and a human title, plus one optional flag.
 * It never asks a question: an agent runs it non-interactively, so every
 * wrong or missing argument is refused up front with a reason and the usage
 * line, before the file system is touched at all.
 */

/** The shape a slug must have: lowercase kebab tokens, no leading digit. */
export const SCREEN_SLUG_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** The one usage line every argument refusal prints under its reason. */
export const USAGE_LINE = 'Usage: npm run new:screen -- <slug> "<Title>" [--no-install]';

const MAX_SLUG_LENGTH = 40;
const MAX_TITLE_LENGTH = 60;

/** Names the copy-from scaffold and the shared library already own. */
const RESERVED_SLUGS = new Set(['blank', 'shared']);

/** The suffix every MFE package directory carries; a slug never spells it. */
const PACKAGE_DIRECTORY_SUFFIX = '-mfe';

export interface NewScreenArguments {
  slug: string;
  title: string;
  /** Whether to run `npm install` after creating the package. */
  install: boolean;
}

export type ParsedArguments =
  | { ok: true; arguments: NewScreenArguments }
  | { ok: false; reason: string };

/** The flag that skips the `npm install` step. */
const NO_INSTALL_FLAG = '--no-install';

/** Why a slug and title pair is unusable, or undefined when both are fine. */
export function invalidArgumentsReason(input: { slug: string; title: string }): string | undefined {
  return slugProblemReason(input.slug) ?? titleProblemReason(input.title);
}

/**
 * Parses the arguments after the script name. A bare `--` is skipped: npm
 * forwards everything after the first `--` verbatim, so the documented
 * spelling `npm run new:screen -- files "Files" -- --no-install` reaches the
 * script with a second `--` in the list.
 */
export function parseArguments(argv: readonly string[]): ParsedArguments {
  const positional: string[] = [];
  let install = true;

  for (const argument of argv) {
    if (argument === '--') continue;
    if (argument === NO_INSTALL_FLAG) {
      install = false;
      continue;
    }
    if (argument.startsWith('--')) {
      return {
        ok: false,
        reason: `Unknown option "${argument}". The only option is ${NO_INSTALL_FLAG}.`,
      };
    }
    positional.push(argument);
  }

  const slug = positional[0];
  if (slug === undefined) {
    return { ok: false, reason: 'Missing the screen slug.' };
  }
  const slugProblem = slugProblemReason(slug);
  if (slugProblem !== undefined) {
    return { ok: false, reason: slugProblem };
  }

  const rawTitle = positional[1];
  if (rawTitle === undefined) {
    return { ok: false, reason: 'Missing the screen title (a quoted human-readable name).' };
  }
  const titleProblem = titleProblemReason(rawTitle);
  if (titleProblem !== undefined) {
    return { ok: false, reason: titleProblem };
  }
  if (positional.length > 2) {
    return {
      ok: false,
      reason: `Unexpected argument "${positional[2]}". Quote the title if it contains spaces.`,
    };
  }

  // The title is stored trimmed: the surrounding spaces of a shell-quoted
  // argument are not part of the screen's name, and the checks above already
  // judge the trimmed form.
  return { ok: true, arguments: { slug, title: rawTitle.trim(), install } };
}

/** Why the slug is unusable, or undefined when it is fine. */
function slugProblemReason(slug: string): string | undefined {
  if (!SCREEN_SLUG_PATTERN.test(slug)) {
    return (
      `The slug "${slug}" is not a lowercase kebab-case name ` +
      `(letters and digits, hyphen-separated, starting with a letter).`
    );
  }
  if (slug.length > MAX_SLUG_LENGTH) {
    return `The slug "${slug}" is longer than ${MAX_SLUG_LENGTH} characters.`;
  }
  if (slug.endsWith(PACKAGE_DIRECTORY_SUFFIX)) {
    return (
      `The slug "${slug}" must not end with "${PACKAGE_DIRECTORY_SUFFIX}": ` +
      `the command adds that suffix itself.`
    );
  }
  if (RESERVED_SLUGS.has(slug)) {
    return `The slug "${slug}" is reserved by the template.`;
  }
  return undefined;
}

/** Why the title is unusable, or undefined when it is fine. */
function titleProblemReason(rawTitle: string): string | undefined {
  const title = rawTitle.trim();
  if (title === '') {
    return 'The screen title is empty.';
  }
  if (title.length > MAX_TITLE_LENGTH) {
    return `The screen title is longer than ${MAX_TITLE_LENGTH} characters.`;
  }
  if (/\r|\n/.test(rawTitle)) {
    return 'The screen title must not contain a line break.';
  }
  return undefined;
}
