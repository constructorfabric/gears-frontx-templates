# style-gate-focus-mfe

A test-only microfrontend for `e2e/style-gate-focus.spec.ts`: browser evidence
for the shell's style gate keeping focus and hiding top-layer content while it
is closed (finding 1 of the style-gate triage, part 2). It is not a template
example and no shell build scans it; the spec serves `emitted/` from its own
origin, adds the package's record to `generated-packages.json` and answers the
record's `manifestUrl` with the package's served manifest through request
interception, the way `compat-older-producer.spec.ts` answers the blank
package's `manifestUrl`.

Four entries over one shared `assets/probe-*.css` stylesheet (the request the
spec holds to keep a gate closed):

- `./focus-effect`, screen `/gate-effect`: an input focused by a `useEffect`
  during the mount commit, a button with an activation counter, and a
  descendant declaring its own `pointer-events: auto` with a counter of its own.
- `./focus-autofocus`, screen `/gate-autofocus`: the same content with a React
  `autoFocus` input instead of the effect focus.
- `./toplayer`, screen `/gate-toplayer`: a native `<dialog>` opened with
  `showModal()` and a `popover="manual"` element opened at mount, both pinned
  over the shell's header band, so a screenshot of that band answers whether
  they paint.
- `./popup`, popup domain, medium and cancelable: a field focused at mount and
  a second control Tab must never reach while the modal's gate is closed.

`emitted/` is a real build of `src/` with the repo's producer
(`@gears-frontx/vite-plugin-mfe-gts` from `template-mfe/packages`, the
toolchain of the other `template-mfe` fixtures), committed the way
`old-producer-blank-mfe` is. The spec reads `emitted/mfe-manifest.json`, the
producer's enriched manifest: the expose records name each module's entries
and its stylesheet. To rebuild it: copy `src/`, `mfe.json` and the blank
scaffold's `index.html` into a scratch package under `template-mfe/` named
`style-gate-focus-mfe` that declares `react` and `react-dom` 19.2.4, with a `vite.config.ts` that passes the four exposes
above to `vitePluginMfeGts`, run `vite build` there with template-mfe's vite,
replace `emitted/` with its `dist/`, and copy `emitted/assets/recheck-probe.css`
from the old `emitted/` back into the new one.

One file in `emitted/` is not built from `src/`: `assets/recheck-probe.css`,
a small hand-written stylesheet the spec appends to a revealed fragment's
shadow root (cases (b) and (d)) to close its gate again. No entry imports it,
so a rebuild drops it and the spec's request for it would fail.
