/**
 * The stage of loading a screen that failed, and the one fixed text of each.
 *
 * The shell writes the stage and its text on the page as attributes
 * (`data-frontx-screen-load-stage`, `data-frontx-screen-load-message`,
 * `data-frontx-screen-load-failed`): a check run outside the page reads them
 * from the settled document and can tell that a screen failed and at which
 * stage. The text is fixed per stage and carries no cause: the error itself
 * may hold an address with a secret or application data, so it never goes
 * into the page - it goes to the console (`screenDomain.ts`,
 * `MfeStyleGate.tsx`).
 */

/** Where loading a screen failed: starting the shell's screens, mounting one, or loading its stylesheets. */
export type ScreenLoadStage = 'bootstrap' | 'mount' | 'styles';

/** The fixed text of each stage, written to the page and never extended with a cause. */
export const SCREEN_LOAD_STAGE_MESSAGE: Record<ScreenLoadStage, string> = {
  bootstrap: 'the shell could not start its screens',
  mount: 'the screen could not be loaded',
  styles: "the screen's stylesheets did not load",
};
