/**
 * The style gate around a slot the shell mounts fragments into: the gate
 * element keeps what the slot holds hidden until every stylesheet of the
 * mounted fragment is applied (`mfeStyleWatch.ts` decides, and writes the
 * gate's mark itself). While the stylesheets travel the frame shows a
 * small loader; when one fails, or is still on its way after the bound, it
 * shows the shell's error card, whose Retry loads the page again. After the
 * bound the error card is shown; a stylesheet that still loads later opens
 * the screen and the card goes. A failed one keeps the card. The
 * fragment is never shown without its styles.
 *
 * The state below drives only the loader and the card. The gate is hidden by
 * its CSS from the first commit, before the watch starts, so it is closed
 * before anything can be mounted inside it. While it is closed its content
 * is not made `inert`: it stays focusable, so focus set during mount
 * survives the reveal, and the watch takes the pointer away instead. What
 * that costs the visitor, the package contract writes down in plain words.
 *
 * When the screen gate fails, the element that wraps the error card carries
 * the page mark of a failed screen (`data-frontx-screen-load-*`, stage
 * `styles`): a check run outside the page reads it from the settled
 * document. It goes when a late stylesheet opens the screen, with the card.
 */

import { useCallback, useState, type ComponentType, type ReactNode } from 'react';
import { useShellWord } from '@/app/i18n/useShellWord';
import type { LoadFailedProps } from './loadFailedText';
import { SCREEN_LOAD_STAGE_MESSAGE } from './screenLoadStage';
import { watchMfeStyles, type MfeStylesState } from './mfeStyleWatch';
import { reloadPage } from './pageReload';
import styles from './MfeStyleGate.module.css';

/** The loader's words, from the shell namespace, with the plain English word until it loads. */
const LOADING_KEY = 'shell:fragment.loading';
const LOADING_TEXT = 'Loading';

/**
 * The address of a failed sheet for the console: without its query and hash,
 * which a sheet server may hold a token in.
 */
function sheetAddress(address: string): string {
  const cut = address.search(/[?#]/);
  return cut === -1 ? address : address.slice(0, cut);
}

export interface MfeStyleGateProps {
  /** The slot: an `ExtensionDomainSlot`. */
  children: ReactNode;
  /** The error card shown in the slot's place when a stylesheet does not arrive. */
  LoadFailed: ComponentType<LoadFailedProps>;
  /** `screen` fills the scroller; `modal` takes the room the slot took in the modal panel. */
  variant: 'screen' | 'modal';
}

export function MfeStyleGate({ children, LoadFailed, variant }: MfeStyleGateProps) {
  const [state, setState] = useState<MfeStylesState>('empty');
  const loadingLabel = useShellWord(LOADING_KEY, LOADING_TEXT);

  // A ref callback, not an effect: the watch starts in the commit that puts
  // the gate into the document, before a fragment can be mounted into the
  // slot inside it, and its cleanup stops the watch with the gate closed.
  // The watch reports a state change once, so the console line below runs
  // once per failure: the screen gate logs the cause, the sheet addresses
  // when the watch holds them (each without its query and hash, which may
  // carry a secret), nothing when it knows none. The modal gate logs none:
  // a modal's styles are decoration, the shell's own screen failure is the
  // cause to log.
  const gateRef = useCallback((gate: HTMLDivElement | null) => {
    if (gate === null) return undefined;
    return watchMfeStyles(gate, {
      onState: (next, failedSheetAddresses) => {
        setState(next);
        if (next === 'failed' && variant === 'screen') {
          console.error('[MFE Bootstrap] Failed to load the styles of a screen', ...failedSheetAddresses.map(sheetAddress));
        }
      },
    });
  }, [variant]);

  const frameClassName = [
    styles.frame,
    variant === 'modal' ? styles.frameModal : styles.frameScreen,
    state === 'failed' ? styles.frameFailed : '',
  ]
    .filter(Boolean)
    .join(' ');

  // The page mark of a failed screen, on the element that wraps the error
  // card, for the screen gate only (the modal gate writes none): a check run
  // outside the page reads it from the settled document. The stage is fixed,
  // no extension id is known here, and the text carries no cause - an error
  // may hold an address with a secret or application data, so it never goes
  // into the page. The wrapper exists only while the state is failed, so the
  // mark goes when a late stylesheet opens the screen.
  const failedMark =
    variant === 'screen' && state === 'failed'
      ? {
          'data-frontx-screen-load-failed': '',
          'data-frontx-screen-load-stage': 'styles' as const,
          'data-frontx-screen-load-message': SCREEN_LOAD_STAGE_MESSAGE.styles,
        }
      : undefined;

  return (
    <div className={frameClassName}>
      {state === 'failed' ? (
        <div className={styles.failed} {...failedMark}>
          <LoadFailed onRetry={reloadPage} reason="styles" />
        </div>
      ) : null}
      <div ref={gateRef} className={styles.gate} data-mfe-style-gate="">
        {children}
      </div>
      {state === 'pending' ? (
        <div className={styles.loader} role="status">
          <span className={styles.spinner} aria-hidden="true" />
          <span className={styles.label}>{loadingLabel}</span>
        </div>
      ) : null}
    </div>
  );
}
