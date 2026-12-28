# Verify

Turn "unverified" into "observed". Two checks, both in
`src-app/verify_packages/design-verify/` (`@gears-frontx/design-verify`): the
static check reads the screen's source with no browser; the browser check
reads what the runtime design-defect checker sees in the rendered app. Both
observe and do not fix: hand findings back to the build
(`references/generate.md`). Both are advisory by default (findings never
fail the run) and both honour the waiver file ("Waivers"). When a person
asks for a gate, set one up as "Gate a build" below describes.

## Static check

From the project root, on the screen's own source:

```
npm run verify:static --workspace=@gears-frontx/design-verify -- \
  --src src-app/mfe_packages/<package> [--src <dir or file>...]
```

- It reads `*.module.css`, `*.tsx` and `*.ts` under `--src` (tests and
  stories excluded) and reports each finding with its gate,
  `file:line:column`, what it found and the fix:
  - SYS-002: a literal colour, spacing, radius, font size, shadow, duration
    or easing where `DESIGN.md` names a kit token of that kind, in a CSS
    Module or an inline `style`; values inside `var()` and `0` pass, a colour
    in a local custom property or a CSS Modules `@value name: value` does
    not (the import form `@value a from '...'` is skipped); `color-mix()` is
    checked by each
    colour it mixes. A relative colour is derived from a token when its
    origin is a `var()`, a relative colour that is itself derived, or an
    allowed keyword such as `currentColor`, AND every colour channel except
    alpha reads an origin channel keyword or a `var()`, alone or inside
    `calc()`. A colour channel of only literal numbers makes it a literal
    finding. Alpha may be a literal or `alpha`; `alpha` is not a colour
    channel keyword. These pass: `oklch(from var(--p) l c var(--h))`,
    `rgb(from var(--p) var(--r) var(--g) var(--b))`,
    `oklch(from var(--p) l c calc(h + 30))`, `rgb(from var(--p) r g b / 50%)`.
    These are findings: `rgb(from var(--x) 255 0 0)`,
    `rgb(from var(--x) 255 0 0 / alpha)`, `hwb(from var(--p) 0 0% 0% / alpha)`;
  - SYS-002 also reports the shell's own transition tokens
    (`--transition-fast`, `--transition-base`, `--transition-slow`,
    `--transition-slower`, `--transition-easing`, the names live in
    `rules/static-check.json`): a `var(--transition-*)` in a CSS value or in
    a script style - behind another `var()`'s fallback, in a custom
    property's value and in the string value of a style-object property, an
    inline `style={{ ... }}` included - and a declaration of one of the names
    in a screen's own file. They are the shell themes' chrome, not for
    screens: use the kit's `--duration-*` and `--ease-*` tokens. Files under
    `src-app/app/` are the shell's own and are exempt from this rule only;
    every other rule still reads them;
  - SYS-001: a native element or role the kit ships a component for, and an
    `<a>` with `onClick` and no link target.
- What counts and what to use instead is data: `rules/static-check.json`.
- It writes `design-verify-report/static-findings.json`. `--baseline`,
  `--fail-on-findings` and the exit codes work as in the browser runner
  ("Gate a build"); a source file that does not parse is exit 2, and so is
  a `--src` that selects no file. One limit of the CSS read: css-tree reads
  a nested rule only when its selector starts with `&`, so valid nested CSS
  without `&` (`.a { .b { color: red } }`) is a parse error at the selector,
  with one hint that says the place and the form that is read (`; if this is
  a nested rule, start its selector with &, as in "& .b"`); write the nested
  selector with `&`. A `@value` that is no CSS value is a parse error too,
  except a media condition with no colour and no `var()`
  (`@value small: (max-width: 599px);`), which is passed over, also when it
  ends after `and`; one with an unclosed bracket or in outer brackets
  (`((width > 1px) and (color))`) stays an error.
  It follows symbolic links.
  It lists as `SKIPPED`: an entry that cannot be read (a broken link, no access) unless
  an exclude glob covers it, since what it points to is unknown; a link
  cycle or a directory it cannot list, unless excluded; a file the globs
  select that is not a regular file; and a second path to a file already
  read. Only an exclude glob ending in `/**` (`**/dist/**`) excludes a
  directory. Directories named `node_modules` or `.git` are never entered
  and never listed.
- It sees source, not composition: a clean static check is not a rendered
  pass. Run it first, fix what it reports, then run the browser check.

## Browser preconditions

1. The assembled project runs in dev mode (`import.meta.env.DEV`); the shell
   loads the checker only there, and production builds drop it.
2. A way to observe: the package's runner
   (`npm run verify:ui --workspace=@gears-frontx/design-verify -- --help`),
   which drives a headless Chrome over CDP and needs a Chrome or Chromium
   executable, or a running one through `--cdp-url`. Fallback: a way to read
   the app's console (for example a DevTools connection). No other
   browser-automation framework or home-made driver script.

When a precondition fails, report `environment unavailable` with the missing
piece and how to supply it, and return: that report is a complete result.
Never simulate findings. Never wait open-endedly or start a dev server as an
unbounded foreground command: after two settle-and-read attempts with no
output, the environment is unavailable. `--start-server "npm run dev:all"`
is the sanctioned way to bring a server up (bounded waits, stopped at the
end); it runs the command from the directory npm was invoked in, so run the
runner from the project root or pass `--server-cwd <project root>`.

Beside another project that holds the shell's ports (5173 and the screen
preview ports), give this run its own: `FRONTX_VERIFY_HOST_PORT` moves the
host (pass the same port in `--url`), and `FRONTX_VERIFY_MOVE_PREVIEW_PORTS=1`
lets `dev:all` start each taken screen preview on a free port:

```
FRONTX_VERIFY_HOST_PORT=5791 FRONTX_VERIFY_MOVE_PREVIEW_PORTS=1 \
  npm run verify:ui --workspace=@gears-frontx/design-verify -- \
  --url http://localhost:5791/ --start-server "npm run dev:all" --menu "Login,Tasks"
```

The runner keeps the output of a healthy `--start-server` start out of its
log, so this run does not show the moved ports. `dev:all` prints them when
it is run on its own with the same two variables. A failed start shows them
only when they are among the last 40 lines of the server command's output
that the runner prints; the build output after them usually pushes them out.

One refusal reads the other way: with `--start-server` given and the address
already answering, the run stops at once (exit 2, "this run did not start
that server"), because it cannot tell this project's app from another
project's on the same port. Ask the person whose server it is. When it is
their own `dev:all` for this project, re-run without `--start-server` and
with `--url` pointed at it: without the flag the run measures the running
server on purpose. Otherwise give this run its own host with
`FRONTX_VERIFY_HOST_PORT`, and the preview ports as above.

Runner exit code 2 is the `environment unavailable` report: relay its message.
The one exit 2 that is not a relay-and-stop is the `--start-server` refusal
above, when the address already answers: it carries its own remedy. The
same exit code fires when a screenshot asked for with `--screenshots` could
not be captured or written (listed as `SCREENSHOT <route> <theme> <width>px`):
that screen is not verified until the capture succeeds. The runner waits for
each page it opens to be committed by the browser (the reply to a navigation
only says the navigation started, and chrome-headless-shell loses the next
command's reply when it is sent during the commit); "the browser did not open
the page within N ms" is such an exit 2, and it names a browser that never
brought the page up, not a broken app.

The shell logs the checker's status in dev; trust the lines:

- `[verify-packages] none installed`, followed by "no dev-time verification
  will run": the missing piece; the remedy is
  `frontx add` for this template, then `npm install` (not `npm ci`: the
  shell's lockfile predates the package). Name it; do not run it.
- `[verify-packages] ... failed to load: ...`: a blocking environment
  finding with the logged cause.
- `[design-defects] clean: no objective design defects detected`, or
  `[design-defects]` finding or `needs review` lines: the checker runs.

## Run the browser check

One runner call sweeps every screen, theme and width and writes
`design-verify-report/findings.json`. The default widths are 1440, 768 and
390 CSS px (APP-005) and the 320 CSS px floor (LAY-002); the default themes
are light and dark:

```
npm run verify:ui --workspace=@gears-frontx/design-verify -- \
  --menu "Login,Tasks" [--design-md DESIGN.md] [--start-server "npm run dev:all"]
```

- Navigation flag: reach each screen by its menu label (`--menu "A,B"`, the
  user's path) or by its composed address (`--routes "/?screen=orders"`).
  Never pass the bare route value (`/orders`) or an address that names no
  registered screen: the shell leaves the content area empty and the runner
  reports an environment failure (exit 2). A label is matched first against
  the shell's own menu items (the `menu-item-` test ids, on the element the
  click target sits in), and only on a page that carries no match there - a
  project without this shell - against the first `li`, `button` or `a` with
  that text, whose `menu-item-` ancestor counts as the shell's item: on a
  page of the shell, a label that names no menu item is an environment
  failure, never a measurement of whatever screen is already open.
- A page the app never started is never measured: when the shell's boot
  fallback overlay (the "This page could not be loaded." screen of
  `template-shell/index.html`) is on the page, the state is an environment
  failure that quotes its text, and the app's own console error is printed
  next to it. A page that carries the shell's markup but has drawn no screen
  container yet is waited for like any other: a slow start or sign-in is
  given the whole wait, and a container that arrives in time is judged by the
  normal rules. One that never draws the container is a failure at the
  deadline of the wait: it belongs to this shell, and a page of this shell is
  never read as a project without one. Only `--no-shell` changes that: pass
  it when this project's pages have no screen container on purpose (the
  project removed the shell's screen container by design), and an address
  without a screen name is measured as it is once the wait has sat out the
  grace (5 s, at most the wait's deadline). The flag silences nothing else:
  a visible boot fallback and a screen's own failure mark still fail and are
  named first, and a page that has the shell's screen container - the read
  that saw it, or an earlier read of the same page load - fails at once
  (exit 2) with the message that `--no-shell` does not apply to that page
  and has to be dropped.
- A page without the shell says which page it is by its path alone. When a
  route other than `/` went on to another path (`/settings` to `/sign-in`), the
  state is an environment failure (exit 2) that names the path that opened; to
  measure that page, name it in `--routes` by its path under `--url`. A `/` at the end, the query
  and the fragment make no difference.
- A page load whose wait ends at the deadline is not repeated in the run: the
  other widths of its route and theme are recorded as `not measured: the page
  load for this route and theme failed: ...`, with the console lines of that
  load. So a page that only needed longer for its first load (a cold dev
  server), or that opens only at another width (with `--screenshots` the
  picture leaves the page at the width of the failed state), is not measured
  at the other widths of this run. The exit code is 2 either way: run again.
- What the runner prints and stores carries no login or token of its own
  inputs, as `new URL()` reads them: `--url` and `--cdp-url` show without
  query and fragment, and one that holds a login, cannot be read or does not
  start with `http://` or `https://` (`localhost:5173`) stops the run with
  exit 2, its value not printed. So does a `--url` with a `?` or `#` unless
  `--menu` is given: a route is written behind it, and the browser would open
  another page. Put the query into `--routes` (`/?token=x&screen=orders`).
  A `//user:password@` inside the path of an address is
  cut like a login, in a route's label and in the error of a failed navigation.
  A login behind an odd run of three or more slashes (`///`, `/////`) stays
  (`///user:password@host/x` in a route, in text from outside, in the path of
  an address), except in an address attribute of a selector, where `new URL()`
  reads it as the login of the whole address
  (`https:///user:password@host/x`). Behind two, four or six slashes it is cut.
  A route is known by its label: the path without a login, `?screen=<name>`
  when the query names a screen, and ` [xxxxxxxx]` when anything was cut
  (`/?screen=orders&token=x` is `/?screen=orders [7f72dc2b]`). The mark is the
  first 8 hex digits of the SHA256 hash of the exact text that was cut, so two
  routes that differ only there keep two labels, whatever the order of
  `--routes`. It holds no value, but a short guessable value can be confirmed
  against it. A route written with a backslash (`/\user:password@host/x`), or
  with a dot segment that, once resolved, puts the login behind a `//`
  (`//./user:password@host/x`, `//x/../user:password@host/y`), shows the login
  in its label; the error of a failed navigation cuts it. Text from outside
  keeps `https://./user:password@host/x` as well. Two routes whose logins are
  split differently between the same hosts (`//a@h//b@h` and `//a@b@h//h`)
  share one label. A `--menu` name is no route and stays as it is.
  `findings.json` says `"routeForm": "label"`. A `--baseline` without that
  field holds its routes as they were given and they are labelled once, when
  it is read; a menu run keeps the names of an old report that shares one with
  its `--menu`. Any other `routeForm` stops the run with exit 2.
- Text from outside (console lines, page and browser errors, server output,
  the start command) loses, in each line, the logins of its addresses and
  everything from its first query or fragment to the end of the line, and
  shows `[cut]` there: `GET /api/find?name="x y" failed` is
  `GET /api/find[cut]`. The price: the words behind the address and the stack
  position on that line are lost, and a value with a raw line break is cut
  only up to the break. A list of entries without its `?` goes from its first
  entry (`see a=1&b=2` is `see [cut]`); a lone `name=value` is an ordinary word
  and stays, and so does a bare list whose later entries have no `=`
  (`token=x&flag`). The navigation uses every address as given, and the
  cause of a failed screen is found in the lines as the page printed them.
  The value of a sweep that returns something other than a list is stored and
  printed whole. The error of the runner's own sweep call (`sweep threw: ...`)
  is cut like any text from outside, not as a selector, so
  `a[href="reset?abc"]` quoted in it stays. Of the server's last output only
  the end is kept. A `[design-defects]` line cut at its start may have lost its
  tag, and only then is it cut like any text from outside, its selector
  included. The text of a boot fallback is stored and printed as the page shows
  it, an address in it included.
- Two more forms are not cut. A login with a double quote inside it stays whole
  in text from outside (`http://user:pa"ss@host/x`). A value behind a `;` in
  the path of an address (`/app;jsessionid=SECRET`) stays in text from outside,
  in the label of a route (`--routes "/a;jsessionid=SECRET"`), so in
  `findings.json` and in the name of the screenshot file, and in `--url`, which
  is printed whole.
- The selector of a finding (`target`) can quote an attribute of the page.
  Each quoted value in it loses the logins of its addresses and what follows
  the address, and a value that lost anything ends in a mark like the one of a
  route's label (`form[action="/f?token=x"]` is
  `form[action="/f [23af5e1e]"]`). This mark is not of the exact text: it is of
  the cut text with its generated ids replaced and its pieces kept apart. Two
  elements whose cut text still differs then stay two findings, but the same
  login cut at another place between the same hosts gives the same mark
  (`[data-x="//a@h //h"]` and `[data-x="//h //a@h"]`). An address attribute (a
  name with `href`, `src`, `url` or `uri` in it, or `action`, `formaction`,
  `poster`, `cite`, `data`) is cut from its first `?` or `#`; any other
  attribute is cut like text from outside. `$=` in such an attribute holds only
  the end of an address, without its `//`, so there what stands before the last
  `@` ahead of the first `/` goes as a login, the start of an ordinary name
  included (`a[href$="me@h.co"]` shows `h.co` and the mark), but not in a
  `mailto:` address, a name that starts with its `@` and a picture for a dense
  screen (`logo@2x.png`). From `https://TOKEN:x@h/` the selector keeps only
  `TOKEN/`, in which nothing tells the login from a path, so it stays. A
  selector whose quote never closes shows nothing behind that quote but the
  mark. A `--baseline` is read the same way, so a report with whole selectors
  still compares. The page's own `[design-defects]` lines are shown the same way
  wherever the runner stores or prints them, and are then cut like any text from
  outside. Three things stay: a whole value that is a bare `#` or `#` and a plain name
  (`a[href="#"]`, `a[href$="#main"]`), even where the page's address had more
  before it; ids, classes and attribute names; and a value with no address in
  it (`[data-token="abc"]`).
- Themes: the runner stores each theme id where the shell restores it at boot
  (`localStorage` key `frontx:theme`, a raw id; `--theme-key` for an app
  that reads another key; Studio's key is refused there) and in FrontX
  Studio's own key (`frontx:studio:theme`), because a dev build with Studio
  applies Studio's stored theme over the shell's after mount. Storage only
  seeds the theme and never confirms it: a key the app does not read still
  holds what the runner wrote. The confirmation comes from the app: the shell
  stamps the registry id of the applied theme as `data-theme-id` on `<html>`
  at boot and on every later apply, next to the `data-theme` appearance (see
  "Theme id stamp" below when the app lacks it). Every state, the `DESIGN.md` contrast
  states included, is measured only when `data-theme-id` equals the requested
  id. A sweep reads it before and after, so a theme that changes and comes
  back in between is not seen. Another id (an id the app has not registered: `--themes drakula` boots
  `default`; a `--theme-key` the app never reads) is an environment failure
  for that state (the run exits 2), naming the requested theme, the
  `data-theme-id` and `data-theme` the page shows and the stored id, never a
  clean state. A page with no `data-theme-id` cannot confirm its theme and
  fails the same way, with a message that the app must stamp it. A state
  that failed for any other reason still names the theme its page was in
  (`appliedTheme`), read the way the sweep reads it, while the page can say
  it; a page that cannot be read for it leaves the field out, and the
  state's own error is all it says.
- Checks the sweep could not decide sit in each state's `needsReview` list;
  a state with any is not clean.
- `--design-md DESIGN.md` also measures the text contrast of the `DESIGN.md`
  pairs in each theme, as a state named `DESIGN.md`
  (`references/design-md.md`, "Measure its contrast"). Token contrast does
  not depend on the width, so that state is keyed by theme alone (the width
  it was probed at is `probedWidth`), and a baseline from a run with other
  `--widths` still matches it.
- A screen counts as shown when it holds at least one visible item that
  stands outside every `aria-busy="true"` element of the screen: text, an
  empty element with a box of its own, an element with a box that draws by
  itself (svg, canvas, img and the like, or a shadow host) or paints a
  computed `background-image`, or text of a `::before` or `::after`. A
  background or a shadow host around a busy part is the placeholder's own
  surface and does not count; a background colour alone never does. One rule
  decides that any of these, a dialog included, is drawn: its computed
  `visibility` is `visible` and its `display` is not `none`, for a pseudo
  element beside the visibility of its element. A visible child in a hidden
  element counts, the alternative text of a `content` value (`"" / "alt"`)
  does not, and opacity is not read, so a screen that fades in is there.
  Nothing inside style, link, script, template or meta is an item, and an
  element with children never counts by its own box alone. The screen is
  loading while it holds visible items and every one of them sits inside busy
  elements, and empty when it holds none; both wait, and at the deadline they
  fail with different words that name the screen. When the screen itself holds no
  visible item outside a busy element, its content is asked in the page's
  dialogs too: a `[role="dialog"]`, `[role="alertdialog"]` or open `dialog`
  in the document, its shadow root included, outside the screen container,
  the boot fallback and the shell's own modal layer. One visible item outside
  a busy element in such a dialog shows the screen; only busy items in the
  screen and its dialogs leave it loading. The screen must also hold while it
  is measured: after the sweep, and after the
  `DESIGN.md` contrast probe, the runner reads the page once more, and a
  screen that no longer shows makes the measurement an environment failure
  of that width with the page's cause - the sweep's findings are not stored
  and the next width loads the page again. A screen that shows its loading
  placeholder again after the sweep is swept once more; one that loses the
  screen a second time is a failure that says the screen did not stay open
  while it was measured. A theme whose probe page broke is probed by its
  next page, and a theme with no page left to probe it is named in the
  report as one whose probe did not hold - never a silent pass. The rule has
  limits a person should know: a placeholder without `aria-busy="true"`
  counts as shown; an empty element that has a box of its own counts as
  shown; a screen under `content-visibility: hidden` or
  `hidden="until-found"` counts as shown; a screen that draws nothing itself
  and only opens the shell's modal extension reads as showing nothing, and so
  does one whose only content is a pseudo element of a `display: contents`
  element; a
  placeholder that comes and goes entirely while the sweep runs is not seen;
  a busy part inside a screen that shows anything else does not stop
  the check; a screen that stays wholly busy for good fails as an
  environment failure naming that screen, never clean; the address counts as
  the shell's own word on which screen is mounted, so an app that rewrites it
  through `history`, or runs without the shell's router, can show another
  screen under it unseen, and while the app itself goes from one screen to the
  next the address can name the new one with the old one still mounted; on a
  page without the shell the route `/` may go on to any page, which is measured
  under the name `/`.
- One refused browser command (the browser answers a command with
  "Inspected target navigated or closed" because the page navigated or
  closed while it was addressed) costs the one state it hit, not the run:
  the state is an environment failure named by the page when the page can
  still say what happened and by the command's own error when it cannot,
  the states measured before it stay in the report, and the next state
  loads its page again and is measured. A theme whose probe command was
  refused is given back to the next page of that theme, like a probe whose
  page broke. A connection the browser dropped (a closed socket, a command
  that is never answered) cannot be measured around: the state it hit is an
  environment failure that says the connection to the browser was lost, the
  states behind it are not made up, and the run still writes
  `findings.json` and the summary, and exits 2.
- The runner does not switch data states. States behind user actions or
  mocks (`references/state-completeness.md`) need the manual protocol; name
  them unverified if neither path reached them.
- The checker skips the FrontX Studio dev panel, so every finding belongs to
  the app. Never explain a finding away as the dev panel; a locator you
  cannot place is investigated.

Manual protocol (no Chrome, or states reached by hand):

1. Open the screen and let it settle: MFEs mount asynchronously, so wait for
   the first `[design-defects]` line.
2. Read the automatic sweep: every line starts with `[design-defects]`; a
   clean run prints exactly one line.
3. In each reachable state (theme, width, data state) re-run with
   `window.__frontxDesignDefects()` and read its return or the new lines. If
   the function is missing or throws despite a clean load line, that is a
   blocking environment finding.
4. Exercise the widths on purpose, including 320 CSS px. The horizontal
   scroll rule measures the document and every box the main landmark's
   content scrolls in; the FrontX shell scrolls the screen in its own
   container, so the finding names that container. A box holding only a
   table or grid is that grid's own scroll and is not measured.

### Theme id stamp

The render check requires the app to stamp the applied theme's registry id
as `data-theme-id` on `<html>`. A project seeded from an earlier shell may
not do it, and then every state fails as an environment failure. Add it
once, next to the code that applies the boot theme, and call it right after
that apply:

```ts
import type { ThemeRegistry } from '@gears-frontx/react';

export function stampAppliedThemeId(registry: ThemeRegistry): void {
  const stamp = () => {
    const current = registry.getCurrent();
    if (current) document.documentElement.setAttribute('data-theme-id', current.id);
    else document.documentElement.removeAttribute('data-theme-id');
  };
  stamp();
  registry.subscribe(stamp);
}
```

Every later apply (Studio, a screen action, `app.actions.changeTheme`) goes
through the registry, so the subscription keeps the attribute current. It
does not depend on a UI framework.

## Phases

- First pass and closing pass: every width, both themes, populated and empty
  data.
- Fix loop: re-run only the render state where the finding was seen (its
  width, theme, data state) and judge only that finding; note other findings
  for the closing pass.
- Closing pass: save the first pass's `findings.json` under another name (the
  runner overwrites it), then run with `--baseline <that file>` and
  `--screenshots`; the summary splits findings into new, resolved and carried
  over.

Screenshots stay off until the closing pass, and their files are not read
back during the fix loop. The checker measures only what it can measure; it
does not judge hierarchy, density, component choice or overall quality, so a
clean sweep is not yet a correct screen. On the closing pass look at the
PNGs once (every screen, both themes, at least the widest width and 320 CSS
px) against `rules/review-rubric.json` and report what you see as visual
findings with gate id, screen, theme and width. A defect finding and a visual
finding are different kinds; neither replaces the other. Outside the closing
pass, `--screenshots` is only for a person who asks for images.

## Checker rule to gate

The runner writes `gate` on every finding and `needsReview` entry: the gate
`rules/render-check.json` gives its rule id (that file's `note` per row says
how to read the rule), with the `level` and `waiver` `rules/quality-gates.json`
gives the gate. An `axe-incomplete/*` entry is never a finding: list it as
its gate unverified, never count its state clean, and check the painted
colours by hand. A rule id with no row (any other `axe/*` rule included, such
as `axe/heading-order`, `axe/tabindex` or `axe/scrollable-region-focusable`)
reports gate `unmapped`: keep its id, the checker's own severity and the
closest gate in your note; never fold it into A11Y-001, never invent a gate.

Worked trace: console line `[design-defects] page-horizontal-scroll: the
page's scroll container scrolls horizontally (900px content in 273px box) ...
div.flex-1.overflow-auto` becomes `LAY-002 (blocker, never) ·
page-horizontal-scroll at 320 CSS px · evidence: that line · location:
div.flex-1.overflow-auto (the shell's screen container)`.

Two objective checks measure what axe's text rule cannot see; both report
under the `[design-defects]` prefix with the gates `rules/render-check.json`
gives them:

- `control-surface-contrast` (COL-001): a filled accent control (a button or
  a `[role=button]` that paints a background) whose painted surface stands
  out from the screen's own surface - the background of the screen root the
  sweep resolves - by at least 1.5:1, and that then misses WCAG 1.4.11's 3:1
  against the surface under it, translucent surfaces composited over what is
  behind them, while no border the control draws reaches 3:1 either. What it
  does not cover, deliberately: neutral controls whose surface sits at the
  screen's own colours (the kit's outline and secondary buttons), and form
  fields - input, select, textarea, and the kit's field triggers, whose
  boundary is a page-wide convention - none of which 1.4.11's accent case
  names; their text is judged by `axe/color-contrast` and their boundaries
  by the review. A control with a transparent surface (a ghost or link
  button) is judged by its text, which `axe/color-contrast` covers.
- `adjacent-sections-no-gap` (LAY-004, the runtime half of the spacing gate;
  the review rubric holds the rest of it): sibling sections or regions -
  grouped under the element that lays them out, a screen's shadow host
  included - and
  direct children of the screen root painting distinct surfaces whose boxes
  touch with less than 1 px between their painted edges. Two sections
  sharing one background, their content separated by their own padding, are
  one surface and not a finding; a visible border on the pair's shared edge
  is the divider the remedy names and not a finding either; a surface whose
  colour cannot be parsed (a `color-mix` the browser reports as `oklab()`)
  is unmeasurable and skips the pair instead of reading as transparent.

The checker walks open shadow roots. An axe locator inside one names each
shadow host and then the element, joined by `>>>` (`my-widget >>> p`). That
is for reading, not CSS: query each part through the previous host's
`shadowRoot` (`document.querySelector('my-widget').shadowRoot.querySelector('p')`).
Attribute the finding to the owning surface.

## Waivers

One file at the project root, `design-waivers.json`, is the one record of
every accepted deviation from a `with-reason` gate, for named screens: the
gates the checks report and the gates only the review judges (such as
LAY-001 or STA-002). Both checks read it (or the file `--waivers <path>`
names), and so does the review (`references/review.md`):

```json
{"waivers": [
  {"gate": "SYS-001",
   "screen": {"route": "/?screen=orders", "menu": "Orders", "source": "src-app/mfe_packages/orders/**"},
   "reason": "The kit has no tree grid; kit gap recorded in the handoff.",
   "until": "2026-12-31"}
]}
```

- `gate`: a gate whose `waiver` is `with-reason`. A `never` or `finish`
  gate, a gate not in the registry, an unknown key, an empty `reason` or an
  `until` that is not `YYYY-MM-DD` stops the run with exit 2.
- `screen`: at least one of `route` (an exact `--routes` entry), `menu` (an
  exact `--menu` label) and `source` (a glob on the path from the project
  root). The static check matches `source`. The render runner matches
  `route` in a `--routes` run and `menu` in a `--menu` run, so an entry with
  both matches in either; give `source` too to waive one screen in both
  checks. `route` may hold the route as it was given or the printed label
  (see the navigation flag above); a bare address that no route of the run
  carries (`/both` where the run asked for `/both?view=a`) names no state.
- `until` (optional): the last day the entry holds. After it the entry waives
  nothing and the report lists it as expired.
- A covered finding moves to `waived` with the entry's index and reason; it
  never gates and never enters the baseline comparison.
- Each check knows the gates it can report (`rules/static-check.json`,
  `rules/render-check.json`) and lists every other entry once:
  - `RECORDED`: a gate this check never reports. The entry stays: another
    check or the review uses it.
  - `not applicable to this run`: a gate this check reports, but the run
    never exercised the screen: the screen has no key this run matches, or
    no file the static check read matches `source`, or no measured state of
    the render run has that `route` or `menu`. The line says what would
    exercise it, for example `needs --menu`, `needs --routes /orders` or
    `needs a file matching src/billing/** under --src`. Not a reason to
    remove the entry.
  - `EXPIRED`: past `until`. A `RECORDED` or `not applicable` line of an
    entry past `until` ends with `expired after <until>`.
  - `UNUSED`: a gate this check reports, a screen the run exercised, and no
    finding matched. Remove it or correct its screen, since the deviation it
    names is gone or the screen is wrong.
- Add an entry only when the person accepts the deviation and gives the
  reason, never to make a check pass. The review writes no file: a review
  that ends in an accepted deviation returns the proposed entry in the form
  above, and the one who builds the change writes it into the file
  (`references/review.md`).

## Gate a build

Only when a person asks for a gate, and only in the place they name (a CI
step or a script): add the static check, the browser sweep from "Run the
browser check", or both, with `--fail-on-findings`. Nothing else in this
skill fails a build, and no gate is added unasked.

```
npm run verify:static --workspace=@gears-frontx/design-verify -- \
  --src src-app/mfe_packages/<package> \
  --fail-on-findings [--baseline design-verify-static-baseline.json]
npm run verify:ui --workspace=@gears-frontx/design-verify -- \
  --menu "Login,Tasks" --start-server "npm run dev:all" \
  --fail-on-findings [--baseline design-verify-baseline.json]
```

- Exit 0: nothing gates. Exit 1: a finding gates; with `--baseline` only a
  finding the baseline lacks (a new one, or more of one) gates, and the
  findings it already had stay advisory. A finding on an id from React's
  `useId` stays the same one from run to run, but as a rule not when the app
  sets an `identifierPrefix`. Exit 2: environment unavailable, an
  input the run cannot honour (a bad flag, an unreadable baseline, a waiver
  file with an error, a source file that does not parse), or a screenshot
  asked for and not written; the gate fails on it too, since an unchecked
  state is not a pass.
- `needsReview` entries never gate; they stay unverified in the report.
  Waived findings never gate either ("Waivers").
- Run it from the project root: relative `--out`, `--baseline`,
  `--waivers` and `--server-cwd` paths resolve there (`$INIT_CWD`, which npm
  sets to the directory it was invoked in).
- The baseline is the report of an earlier run of the same check
  (`findings.json` or `static-findings.json`), kept where the person says;
  it changes only when they accept its findings.
- The browser gate needs what a manual run needs: the dev server and a
  Chrome or Chromium executable on the CI machine. The static gate needs only
  the installed project.

## Report

In the finding shape of `rules/quality-gates.json`:

- confirmed findings first; evidence is the verbatim `[design-defects]` line,
  the raw `window.__frontxDesignDefects()` entry or the static check's
  finding with its `file:line:column`, never a paraphrase;
- waived findings with the quoted reason, and unused or expired waivers;
- the states and widths that came back clean; a clean claim quotes the
  `[design-defects] clean:` line;
- the closing visual review: its findings, or that it found none, naming the
  screens, themes and widths whose PNGs were reviewed; without it the
  verification is not complete;
- states not reached, as unverified, and every `axe-incomplete` entry with
  its state and reason;
- whether the automatic sweep and at least one on-demand re-run both ran.

A completion claim needs the closing full pass; a fix-loop re-run verifies
only its own finding. Results hold only for the render state observed in
this run: a later session re-runs before claiming clean.
