import { useShellWord } from '@/app/i18n/useShellWord';

/**
 * What failed: `load` (the default) when the screen itself could not be
 * loaded, `styles` when it was loaded but its stylesheets were not, so the
 * style gate keeps it hidden.
 */
export type LoadFailedReason = 'load' | 'styles';

export interface LoadFailedProps {
  onRetry: () => void;
  reason?: LoadFailedReason;
}

/** The words of the error state in the shell namespace (`shell:loadFailed.*`). */
const LOAD_FAILED_KEYS = {
  title: 'shell:loadFailed.title',
  description: 'shell:loadFailed.description',
  retry: 'shell:loadFailed.retry',
} as const;

/** The words of the style gate's error state (`shell:stylesFailed.*`); Retry is shared. */
const STYLES_FAILED_KEYS = {
  title: 'shell:stylesFailed.title',
  description: 'shell:stylesFailed.description',
} as const;

export interface LoadFailedText {
  title: string;
  description: string;
  retry: string;
}

/**
 * The plain-English words of the error state, kept on purpose: the shell
 * namespace loads its dictionary asynchronously (registered in
 * `app/i18n/shellTranslations.ts`), so a render that outruns that load would
 * otherwise draw the raw translation keys. The load-failed state is exactly
 * what a user sees when the loading machinery itself has failed, so it may
 * never show a key; `useLoadFailedText` serves these words until the
 * translations arrive and the hook re-renders with them.
 */
export const LOAD_FAILED_TEXT = {
  title: 'This screen could not be loaded',
  description: 'Check the connection and try again.',
  retry: 'Retry',
} as const;

/**
 * The style gate's error words in plain English, kept for the same reason:
 * they name what is known (the styles did not load), not a cause the shell
 * cannot see.
 */
export const STYLES_FAILED_TEXT = {
  title: 'This screen could not be shown',
  description: 'Its styles could not be loaded.',
} as const;

/**
 * The error state's words in the current language for `reason`, with the
 * English constants above as the fallback for the window before the shell
 * namespace has loaded (the registry echoes the key back when a dictionary
 * misses), served through the shared shell word hook.
 */
export function useLoadFailedText(reason: LoadFailedReason = 'load'): LoadFailedText {
  const [keys, text] =
    reason === 'styles' ? [STYLES_FAILED_KEYS, STYLES_FAILED_TEXT] : [LOAD_FAILED_KEYS, LOAD_FAILED_TEXT];
  return {
    title: useShellWord(keys.title, text.title),
    description: useShellWord(keys.description, text.description),
    retry: useShellWord(LOAD_FAILED_KEYS.retry, LOAD_FAILED_TEXT.retry),
  };
}

/** The words of the release recovery's card in the shell namespace (`shell:releaseRecovery.*`). */
const NEW_VERSION_KEYS = {
  title: 'shell:releaseRecovery.title',
  reload: 'shell:releaseRecovery.reload',
} as const;

export interface NewVersionText {
  title: string;
  reload: string;
}

/**
 * The release recovery's card words, kept on purpose like
 * `LOAD_FAILED_TEXT` above: the card is exactly what a visitor sees when the
 * loading machinery has failed against a released site, so it may never show
 * a translation key (`useNewVersionText` serves these words until the shell
 * namespace has loaded).
 */
export const NEW_VERSION_TEXT = {
  title: 'A new version is available',
  reload: 'Reload',
} as const;

/**
 * The release recovery's card words in the current language, with the
 * English constants above as the fallback, served through the shared shell
 * word hook.
 */
export function useNewVersionText(): NewVersionText {
  return {
    title: useShellWord(NEW_VERSION_KEYS.title, NEW_VERSION_TEXT.title),
    reload: useShellWord(NEW_VERSION_KEYS.reload, NEW_VERSION_TEXT.reload),
  };
}
