# Guideline: Sign-in Is a Modal, Not a Screen

Sign-in is not a screen and not a menu item. A screen is an item of the
navigation menu: it is listed beside the others, and a signed-in user could
open it at any time, which is not what a sign-in form is for. Sign-in is an
extension of the shell's modal extension domain, and a request for it is
answered by that extension, never by a new screen. This guideline is a
code-verified snapshot of the flow. If the files named below change, this file
must be updated to match.

Authoritative files:

- `src-app/app/mfe/modalDomain.ts` - the modal extension domain, its `sign_in`
  handler and the dialog layer the container renders
- `src-app/app/auth/signIn.ts` - the sign-in extension id, the action timeout
  and the actions chain
- `src-app/app/auth/signInTriggers.ts` - the two triggers that send the chain
- `src-app/app/auth/devMockAuthProvider.ts` - the development provider
- `src/gts/schemas/extension_modal.v1.json` - the derived modal extension type
- `src-app/app/mfe/gts/frontx.screensets/schemas/chrome/sign_in.v1.json` - the
  `sign_in` action type
- `src-app/app/mfe/gts/frontx.screensets/schemas/chrome/refresh_page.v1.json` -
  the `refresh_page` action type
- `src-app/app/mfe/pageReload.ts` - the reload the last action calls
- `src-app/app/mfe/automaticReload.ts` - the guard that bounds the chain's
  `refresh_page` repeats

## The domain and the presentation

The shell implements the template's popup domain (`popupDomain` from
`src/gts`, route `popup`) as its modal extension
domain. `modalDomain.ts` registers it with `OptionalMountStrategy`, so
`mount_ext` opens one modal and displaces the one before it, and `unmount_ext`
closes it. The domain pins a derived extension
type, `extension_modal.v1.json`, that adds two presentation properties, both
required: `size`, `full` or `medium`, and `cancelable`, whether the user can
close the modal from the UI (Escape, the close button).

The sign-in extension declares `size` `full` and `cancelable` `false`. It
covers the viewport, and only the host unmounts it, never the person in front
of it. A project's sign-in extension keeps those two values.

No domain id is invented for this. The extension's `domain` names the popup
domain, `gts.frontx.mfes.ext.domain.v1~frontx.screensets.layout.popup.v1`, and
its `id` is built on the modal extension type, the same way a screen
extension's id is built on the screen one.

## The chain the shell sends

One chain, built by `buildSignInChain()` in `src-app/app/auth/signIn.ts`:

```text
action: mount_ext   target popup, subject SIGN_IN_EXTENSION_ID
next:
  action: sign_in   target popup, timeout 300000
  next:     refresh_page   target screen
  fallback: refresh_page   target screen
fallback:
  refresh_page   target screen
```

`mount_ext` opens the sign-in extension in the modal domain. `sign_in` holds
the chain until a session that is not the rejected one exists and then
unmounts the extension. It carries no payload at all, so no credential
travels in an action. `refresh_page` reloads the page, so every request that
ran without a session runs again; it is the last step and the fallback of
every step. One guard bounds it (`src-app/app/mfe/automaticReload.ts`): one
automatic reload is allowed per 10 second window, a repeat inside it is
skipped with a console error and the page is left as it is, and a `sign_in`
clears the stamp when the session it reaches is not the rejected one, so the
success reload always happens.

`sign_in` declares its own timeout, `SIGN_IN_ACTION_TIMEOUT_MS`, five minutes.
It spans a person typing credentials, well past the popup domain's 30 second
default, and it stays finite so a sign-in that is abandoned cannot pend
forever.

The shell sends the chain on two triggers, both in
`src-app/app/auth/signInTriggers.ts`:

- at start, once the MFE bootstrap has settled and the modal slot has
  attached its root (`modalSlotAttached`), when `app.auth.checkAuth()` reports
  no session; with a session, a page-load address that names the sign-in entry
  has it removed instead (`buildSignInUnmountChain`, `replace`), with no
  reload;
- on a 401, through the provider's `onTransportError` hook, which the shell
  wraps rather than replaces, so a provider that reports its own transport
  errors keeps doing so. A 401 from an origin outside the app's own and both
  origin lists does not reach the trigger: the framework transport sets
  `credentialed: false` on the event for such an origin, by the same origin
  check that keeps such a 401 from starting a refresh, and the trigger
  returns at once, with no `checkAuth()` and no session snapshot. The flag
  checks the origin only, not the session: a 401 from an origin listed for
  the other session kind still reaches the trigger, which confirms it like any
  other 401: on a host with an auth runtime it reads what the refresh flight
  resolved, and asks `checkAuth()` only when no flight ran or the flight
  rejected; on a host without one it is confirmed at once. An event without the
  flag counts as credentialed.

One page-lifetime guard keeps it to one chain per page, and the reload resets
it. A bootstrap that fails inside a send burns the guard instead of releasing
it, because `bootstrapOnce` never resets a failed bootstrap, so a released
guard could only buy one more pass through the same rejection
(`sendSignInChainOnce`). The start-up path never sets the guard when its own
bootstrap fails, so a later 401 can still try, and that send burns the guard
in turn. When the reload guard above skips a reload, the chain guard stays up
for the rest of the page's life, so the failed chain is not sent again on the
same page either. The template wires both triggers only where it has an auth
config. A build without a provider wires no trigger, but it still sends the
unmount chain that removes a sign-in entry the page-load address named
(`removeSignInEntryAtPageLoad`).

## Signing out

On an app with an auth runtime the header's user block is the trigger of a
user menu (the kit's dropdown menu; a plain `details` disclosure in the
variants without the UI kit, which closes on Escape, on a pointer down outside
it and when focus moves to an element outside it, as the kit menu does) with
one item, "Sign out". The item calls `app.auth.logout()` exactly once, in the
click's own turn, so a provider that replaces the current one after the click
does not receive the call, and a logout that fails is not repeated. When the
logout resolves, the header reloads the page through the `pageReload` seam.
That reload is the user's, not a step of the sign-in chain: it does not go
through `refresh_page`, so the automatic reload guard cannot refuse it. The
start-up check of the reloaded page finds no session and opens the sign-in
modal, and its user fetch requests no header user (see below). A logout that
resolves to a `redirect` transition is not reloaded over: a redirect provider
navigates itself.

A sign-out that fails (`logout()` rejects or throws) reloads nothing and opens
no modal; the header warns on the console (`[Header] the sign-out failed`).
The runtime announces `auth/loggedOut` when `app.auth.logout()` finishes,
resolved or rejected, and `bootstrapEffects.ts` answers every `auth/loggedOut`,
whoever announced it (the header, code that calls `app.auth.logout()`, a
provider's report), by clearing the header user and asking for it again: the
fetch's session check brings the name back when the session survived, and
when the provider says signed out it returns before any current-user request
and the header stays empty.

Code that calls `app.auth.logout()` itself gets no reload and no modal on the
same page: the header user is cleared as above, and the sign-in modal opens at
the next 401 the 401 trigger confirms or at the next page load, through the
two triggers above.

A user fetch is bound to the session it started in: every `auth/loggedOut`
and `auth/loggedIn` starts a new one, and a fetch that lands after either
puts neither its user nor its profile language in the header, nor ends the
header's loading state, which belongs to the newer fetch. Both events clear
the header user and ask for it again, so an account that signs in without a
reload (a provider report, another tab, an account switch) has the previous
user dropped at once and its own name filled in by that fetch. While signed
out, the header also takes no user from a screen's `app/user/loaded`. A page
that loads without a session announces nothing; its user fetch's session
check (`checkAuth()` says signed out) counts as signed out instead, so it
fetches no header user, since the mock API answers the current-user request
whether a session exists or not, and takes none from `app/user/loaded`
either. The reload after a sign-in fetches the user again. An app built
without `auth()` shows no user block in its header: nobody is signed in.

## Who performs the sign-in

The shell does not. One app of the page passes the provider with
`auth({ provider })`, the shell in this template, and that plugin publishes
the session runtime into the `frontx:auth:realm` slot on `globalThis`; the
sign-in MFE joins it with `auth()`, no provider. Any app could pass the
provider instead: the plugin does not know which app is the shell, the
`AuthEvents` reach the eventBus of every app that holds the runtime, and the
provider lives until the last of them is destroyed. A join with no provider
in the page fails in the join's `onRegister`, before any side effect: the
builder resets only its build state, so that framework copy may build again
once a provider exists, and `init-signin.ts` catches the error, so the
sign-in MFE shows its error line.

A provider passed while another is in use replaces it for every app of the
page, the shell included. Credentials and the policy that authorises them
belong to one provider: the new provider brings its own `frontxApi` and
binder, every app's REST transport is bound again for it alone, and the old
provider retires at once with its settings. Every app's bus hears
`auth/sessionCheck` at the swap and then `auth/loggedIn` (the new
provider has a session) or `auth/loggedOut` (it has none, or its read
failed); the old provider's session checks are cancelled and its reports go
nowhere; it is destroyed at the swap. An old binding of the default
transport attaches no credentials and retries nothing, a request already
running included, so it never retries a 401 with the old provider's session
and never sends the new provider's credentials under the old origin lists. A
custom binder has this only from its own `destroy()`: it must stop its
pending work there, since the framework cannot stop a binder's own hooks. A
call on the old provider that ends after the swap rejects (an access check
resolves to deny). The old provider object passed again is refused while the
realm record exists, that is while any app holds the runtime: after the last
app leaves, the record and its list of replaced providers are gone. The
provider in use passed again joins it. A new provider passed from a callback
of a replacement still running (an `auth/sessionCheck` listener, the
provider's `subscribe`, a binder) is refused as well; that app builds once
the replacement has returned. A build from a callback of the first
provider's publish (its binder or its `subscribe`) is refused too: a provider
the same way, a join as a join with no provider in the page. The sign-in triggers wrap the provider the shell passed
(`wireSignInTriggers`), so a provider another app passes later carries no
401 trigger until that app wires its own. A second `auth({ provider })`
inside one app is not a replacement: `use()` throws.

So exactly one app of the page passes the provider, the shell in this
template, and every other app, the sign-in MFE included, joins with
`auth()`. An MFE that copies the shell's `auth({ provider })` does not get
a session of its own: it takes over the credential routing of every app,
the shell's included. A development build (`process.env.NODE_ENV` is
`development`, as under the Vite dev server) logs a `console.warn` at every
replacement that names the replaced and the new provider and their origin
lists (never a session or a token); a production build logs nothing. An MFE
that needs the page's session writes `auth()`, never a copy of the shell's
config.

The modal then signs in through
`app.auth.login` and sends no credentials to the shell. The shell only sees
the session appear, which is what ends the `sign_in` action. The
`auth/loggedIn` announcement is the wake-up, not the answer: the tracker
emits it for more than a finished sign-in (a refresh that resolves the
rejected session after signed out, and a refresh that rejects while signed
in, which clears for an unknown identity as a cache-scope signal), so
`sign_in` follows each announcement with one fresh read of the session and
keeps waiting until a session that is neither missing nor the rejected one
answers. The read is raced against the action's bound, so no read can close
the modal after the bound has won, and a read that fails after an
announcement counts as no session: the wait goes on for the next announcement
or the bound, instead of failing the action. The failure spends the
announcement: a real sign-in usually announces once, so the modal can then
hold until the bound, and the bound's running out leaves the chain to its
fallback reload. A session whose snapshot differs from the rejected one ends
the wait at once, whatever its shape. A session that still matches the
rejected snapshot is held to the comparison: a bearer session and a cookie
session that carries a CSRF token are compared by that one credential, so a
snapshot of either shape that still matches is the rejected session and the
wait goes on. The session check is the fallback for the remaining shapes - a
cookie session without a CSRF token, with or without an expiry, and a custom
session - because for those an equal snapshot does not prove the same
session: each announcement is followed by one `app.auth.checkAuth()`, raced
against the bound like the read, and the wait ends only when it answers
authenticated; a rejected check counts as not signed in and the wait goes
on. A project's sign-in extension inherits whichever of these shapes its
session takes.

The provider decides how the sign-in happens, and there are two kinds. A
provider like the development one completes the sign-in inside `login()`
itself, with no navigation. An OIDC provider's `login()` may leave the page
on its own, or return `{ type: 'redirect', redirectUrl }`
(`AuthTransitionRedirect` in `@gears-frontx/auth`). Nothing in the template
follows a redirect result, so the extension has to: with such a provider the
sign-in extension is a "Sign in" button that calls `app.auth.login()` and
navigates to `redirectUrl` when that is the answer. The chain reaches
`sign_in` before that click: it starts as soon as the extension is mounted,
and the navigation abandons the running wait. `refresh_page` never runs on
the departing page. The return needs no template code: the provider comes
back to the address it left, which still carries `?popup=sign-in` (the
chain's `mount_ext` wrote the popup entry there), and the start-up check
removes that entry once a session exists (`checkSessionAtStart` in
`signInTriggers.ts` sends the unmount chain); with no session, it sends the
sign-in chain again. The entry is removed when the check sends no chain
either: a check that rejects, or a host wired without an auth runtime (only a
wiring without the auth plugin reaches that branch). A bootstrap that fails
is the one start that keeps the entry: the session check does not run, the
start only warns, and the removal is skipped because the domains the unmount
chain names may not exist, so the unmount could not be delivered. A
production build wires no trigger at all, and its removal happens without
one: `wireDevSignInTriggers` (`devAuth.ts`) reads the page-load address
before the first render and calls `removeSignInEntryAtPageLoad`
(`signInTriggers.ts`), which sends the same unmount chain once the bootstrap
has settled and the modal slot has attached. Nothing sets the once-guard on
these paths, so a later 401 still opens sign-in.

A provider whose sign-in service cannot be reached is not signed out:
`checkAuth()` should reject in that case. The trigger sends nothing for a
check that rejects - it warns the same way at start (`checkSessionAtStart`)
and after a 401 (`confirmSessionGone`) - so a failed start never opens a
modal whose button would send the user to the service that is down. A failed
start also removes the entry the page-load address named: the router mounts
that entry's modal, and the start-up check unmounts it once the modal slot
has attached, so it does not stay. A signed-out answer from `checkAuth()` is
what opens the modal, and the trigger asks for it after 401s as well as at
start (when no refresh flight ran, when the flight left no result to read, or
when the provider carries no refresh at all - without one nothing on the
transport could recover the request, but the 401 still says nothing about the
session by itself), so `checkAuth()` has to be safe to call repeatedly. The
same holds for `refresh()`: when the sign-in service cannot be reached it
should reject, not resolve `null`. After a 401, a refresh flight that
resolves `null` is the answer and opens the modal without asking
`checkAuth()`, while a flight that rejects leaves no answer and the trigger
asks `checkAuth()` instead (`confirmSessionGone`). On a host without a
refresh the same confirmation asks `checkAuth()` once per confirmation: a 401
that lands while a confirmation is running is dropped whole, and so is any
401 after the chain went out; only a host without an auth runtime confirms at
once, with nothing to ask.

## Turning sign-in on

A project has no sign-in until it asks for one. A fresh project starts with no
auth plugin, no sign-in trigger and no sign-in screen, and nothing in it waits
for a session. Leave it that way unless the result the person asked for needs
people to sign in: a login screen, per-user data, a protected area, a backend
that answers 401. A dashboard, a form, a file page or any other screen that
works the same for everyone needs no sign-in.

To turn it on in development, both of these are needed:

1. The sign-in extension. `SIGN_IN_EXTENSION_ID` in `src-app/app/auth/signIn.ts`
   names an extension of the shell's modal domain. The template ships one only
   inside the example package `demo-mfe` (`src/screens/signin/`), and example
   packages are not part of a project by default. Add the project's own sign-in
   extension to one of its packages, working from that example, and point
   `SIGN_IN_EXTENSION_ID` and `SIGN_IN_ROUTE_NAME` at it.
2. The switch. Put `VITE_FRONTX_AUTH=1` into `.env.local` in the project root
   (or start with `VITE_FRONTX_AUTH=1 npm run dev:all`). Only the value `1`
   turns it on.

With the switch on and no sign-in extension, the page reloads once and prints
`[automaticReload] the sign-in chain failed`: the chain had nowhere to open
the sign-in. Most often this means step 1 is missing; otherwise the package
that holds the sign-in extension did not load (check its preview server and
the Network tab).

To look at the shipped example flow without writing anything, in a project
that has the microfrontend template applied, start with both example packages
and the switch:
`FRONTX_INCLUDE_TEMPLATE_EXAMPLES=1 VITE_FRONTX_AUTH=1 npm run dev:all`.

## The development provider

`src-app/app/auth/devMockAuthProvider.ts` is development only, like mock
mode. `src-app/app/auth/devAuth.ts` holds it behind `import.meta.env.DEV` and
the `VITE_FRONTX_AUTH=1` switch together with the plugin list and the trigger
wiring, and both entries call that one module, so a production build carries
no provider and no auth plugin, and it wires no trigger; the one thing it
still does there is remove a sign-in entry the page-load address named
(`removeSignInEntryAtPageLoad`), since the modal that entry mounts has no
`sign_in` behind it to close it. It accepts any non-empty credentials and
keeps a bearer session in `sessionStorage`, enough to walk the flow without a
backend. A project replaces it with its own `AuthProvider` in that module and
drops that condition there, which is what also turns the triggers on in a
production build: they are wired whenever an auth config exists.

The mock REST plugin answers 200 to every request its mock map matches, and a
request no key matches passes through to the network, so in development, with
the switch on, the signed-out start is the one way the flow is reached. A 401
in a project with its own backend is the other.

## Known gap: the Back button

The browser Back button closes the sign-in modal. The runtime writes an open
modal's occupancy into the address, so a history step that leaves it sends the
`unmount_ext` the router resolves through the domain, and nothing tells the
screen or the shell that sent the chain. With a session the chain goes on and
reloads. Without one, the requests that failed stay failed until `sign_in`
times out and the fallback reloads the page, which starts the flow again and
reopens the modal. This corner case is accepted for now: no project fix is
expected, and none is needed for the flow itself to work.

## Files a project edits

- `src-app/app/auth/signIn.ts`: `SIGN_IN_EXTENSION_ID` becomes the id of the
  project's own sign-in extension, `SIGN_IN_ROUTE_NAME` becomes the route that
  extension's manifest declares (without the leading slash), and
  `SIGN_IN_ACTION_TIMEOUT_MS` changes when a sign-in legitimately takes longer
  than five minutes.
- the auth config: in `src-app/app/auth/devAuth.ts`, `createDevMockAuthProvider()`
  is replaced by the project's own `AuthProvider`, and the condition on that
  line (`import.meta.env.DEV` and the `VITE_FRONTX_AUTH` switch) goes with it,
  so a production build carries the provider and wires the triggers too. A
  project whose provider keeps a cookie session adds `frontxApi` (the cookie
  origins and the CSRF header name) to that same config object.

`auth(authConfig)` reads that one config: it builds the shell's own REST
transport from it and publishes the same `frontxApi` (and a custom
`transport` binder, when the config has one) for every `auth()` join, so a
project edits the config in one place and every app's requests carry the same
credentials. A provider that replaces it brings its own config, and every
app's transport is bound again with that one.

Refreshes are the provider's to dedupe. The realm does not dedupe them: each
app's transport calls the `refresh()` of the provider it is bound for, the
provider in use, and the dedup that exists is per
transport plugin instance, so the concurrent 401 refreshes of one app share
one flight while two microfrontends that 401 at the same moment reach the
provider's `refresh()` twice. A provider that keeps one token request in
flight and queues the rest makes that one request per page.

The origin lists are those of the provider in use, the `frontxApi` of the
`auth({ provider })` that passed it, and they are the lists for every app,
joined MFEs included, because a join takes no options (`auth()` with no
provider). At a replacement the new provider's lists take over for every
app, and no request under the old lists carries the new provider's
credentials. The published `frontxApi` config is forwarded whole to
every joined MFE, so the cookie origins, the CSRF header and the bearer
origins published beside the runtime are what every MFE's requests carry. Credentials
go only to the app's own origin and to the listed ones
(`AuthRestPlugin.onRequest`): a cookie session's `withCredentials` and CSRF
header to `allowedCookieOrigins`, a bearer session's `Authorization` header
to `allowedBearerOrigins`, the retry after a 401 refresh included. A request
to an origin in neither list, and not the app's own, goes without them, and
its 401 starts no refresh and does not reach the sign-in trigger. A request
to an origin listed only for the other session kind goes without them too,
but its 401 may start a refresh, since the session's kind can change with it,
and it still reaches the trigger, which confirms it like any other 401 (it
reads what the refresh flight resolved, and asks `checkAuth()` only when no
flight ran or the flight rejected); the bearer retry still keeps the token
from an origin outside `allowedBearerOrigins`. A project whose API is on
another origin lists it in the `frontxApi` of `auth({ provider, frontxApi })`,
the one place it is written.

Everything else in this flow is the shell's and stays unedited.
