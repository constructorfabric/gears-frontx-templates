/**
 * The ports the e2e servers listen on, shared by the server, the Playwright
 * configuration, the browser specs and the boot check so a change is made in
 * one place. Fixture MFE ports are not here: each fixture's own `package.json`
 * (`preview --port`) decides its port.
 */

/** Shell, no CSP. */
export const SHELL_PORT = 4173;
/** Shell under a CSP that allows `blob:` script-src. */
export const SHELL_PORT_CSP_BLOB = 4174;
/** Shell under a nonce-based CSP with `'strict-dynamic'` and `blob:`. */
export const SHELL_PORT_CSP_STRICT = 4175;
