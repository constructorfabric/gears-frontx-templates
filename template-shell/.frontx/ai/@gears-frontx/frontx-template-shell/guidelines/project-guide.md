# Guideline: Working in a Project Built on This Shell

Read this guideline before the others in this bundle, when you start work in a
project built from this template. It says what the application is, how to run
it, where a screen comes from and what done means, and names the guideline that
holds the detail for each part. Every path below is relative to the project
root.

## The application

This is a FrontX application: a host shell (`src-app/app/`) that mounts screens
from microfrontend packages (`src-app/mfe_packages/<name>/`). A screen is a
package of its own.

## Run it

- `npm install`
- `npm run dev:all` builds the packages, starts the host and one preview server
  per screen package, and prints the host address.

A fresh project has no screens yet: the menu says so. That is the starting
state, not an error. The packages the microfrontend template puts under
`src-app/mfe_packages/` (`_blank-mfe`, `demo-mfe` and the fixtures) are that
template's examples: they are left out of the running application, and
`_blank-mfe` is the scaffold a new screen is copied from.

## Add a screen

A project made by the standard start has no screen yet, so any task that needs
a page starts by adding one. The microfrontend template,
`@gears-frontx/frontx-template-mfe`, provides what a screen is made from: the
scaffold `src-app/mfe_packages/_blank-mfe/` and the skill that builds a screen
on it, `.frontx/ai/@gears-frontx/frontx-template-mfe/skills/add-mfe-package/SKILL.md`.
That skill creates the package with `npm run new:screen -- <slug> "<Title>"`
and then says how to build the screen's content.

Take the request for a screen to the installed FrontX skills: the
`frontx-ecosystem` skill routes it to `frontx-project-scaffolding`, which offers
the screen to the installed templates first and then hands it to the
`add-mfe-package` skill. When the project has no
`src-app/mfe_packages/_blank-mfe/` directory, the microfrontend template is not
applied yet, and `frontx-project-scaffolding` is what applies it. Take it from
the ref the shell came from: the `sourceSpec` of the shell's record in
`.frontx/provenance.json` names it. If the skill does not find the template,
install it from that ref with the commands in the section "Add a microfrontend"
of `QUICK_START.md`, putting that ref in place of `main`. Do not copy a package
by hand.

The FrontX skills are installed in a project that has a `.frontx/base/`
directory. When it is missing, run `frontx init` in the project root first (the
`frontx` command comes from `npm install -g @gears-frontx/cli`).

To check the result, open the host address `npm run dev:all` prints (with one
screen it opens at once; otherwise choose the screen in the menu or open the
printed `/?screen=<slug>` address) and check that the browser console shows no
errors.

## Components

The UI kit `@gears-frontx/ui-kit` is the component source; its inventory is
`node_modules/@gears-frontx/ui-kit/llms.txt`. Where the kit has a component for
a pattern, use it. Where the kit has none (a video or audio player, a canvas, a
map, a chart of an unusual kind), build that part inside the screen from native
elements, styled only with the kit's tokens, and name it in the plan as a kit
gap.

## Files and media

A file the person picks stays in the browser unless the task names a backend:
read it with the File API, list it in a kit table, show a video or audio file
with a native `<video>` or `<audio>` element and `URL.createObjectURL` (revoke
the address on unmount). Mock only JSON endpoints in the screen's mock map; a
mock cannot hold a file body.

## Sign-in

A project has no sign-in until it asks for one. Add it only when the requested
result needs people to sign in, as the section "Turning sign-in on" of
`.frontx/ai/@gears-frontx/frontx-template-shell/guidelines/sign-in.md` says.

## Done means

- The screen opens from the menu and does what was asked.
- The browser console shows no errors.
- `npm run type-check`, `npm run test:unit` and `npm run arch:deps` pass.

## More

The guidelines of this bundle, in
`.frontx/ai/@gears-frontx/frontx-template-shell/guidelines/`:

- `mfe-package-contract.md` - the shape every package under
  `src-app/mfe_packages/` must have for the shell to build and list it.
- `navigation-composition.md` - how the menu is derived from the registered
  screens.
- `sign-in.md` - sign-in as an extension of the shell's modal domain.
- `verification-walk-axes.md` - what a browser verification walk visits in this
  shell: its screens and its themes.

Elsewhere in the project:

- `.frontx/ai/@gears-frontx/frontx-template-mfe/` - the add-a-screen skill, its
  workflows, id conventions and an API quick reference, once the microfrontend
  template is applied.
- `README.md` and `QUICK_START.md` - the project layout and every script.
