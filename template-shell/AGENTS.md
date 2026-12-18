# For coding agents

This is a FrontX application: a host shell (`src-app/app/`) that mounts screens from microfrontend packages (`src-app/mfe_packages/<name>/`). A screen is a package of its own. Read this file first, then the documents the task needs.

## Run it

- `npm install`
- `npm run dev:all` builds the packages, starts the host and one preview server per screen package, and prints the host address.

A fresh project has no screens yet: the menu says so. That is the starting state, not an error. The packages already under `src-app/mfe_packages/` (`_blank-mfe`, `demo-mfe` and the fixtures) are the template's examples: they are left out of the running application, and `_blank-mfe` is the scaffold a new screen is copied from.

## Add a screen

A project made by the standard start has no screen yet, so the first step for any task that needs a page is this command. To add a screen, run from the project root:

```bash
npm run new:screen -- <slug> "<Title>"
```

Choose the slug (lowercase, hyphens) and the title from the person's task. The command prints the package folder and the file to edit. Then implement the task in that package and restart `npm run dev:all`. To check the result, open the host address `npm run dev:all` prints (with one screen it opens at once; otherwise choose the screen in the menu or open the printed `/?screen=<slug>` address) and check that the browser console shows no errors.

If the project has no `src-app/mfe_packages/_blank-mfe/` directory, the microfrontend template is not applied yet. Apply it once (the `frontx` command comes from `npm install -g @gears-frontx/cli`; `main` is the current templates: when the project was created from another ref, use that ref here too):

- `frontx install github:constructorfabric/gears-frontx-templates//template-mfe@main`
- `frontx add @gears-frontx/frontx-template-mfe .`
- `npm install`

Then run the command above. Read `.frontx/ai/@gears-frontx/frontx-template-mfe/skills/add-mfe-package/SKILL.md` for how to build the screen's content.

## Components

The UI kit `@gears-frontx/ui-kit` is the component source; its inventory is `node_modules/@gears-frontx/ui-kit/llms.txt`. Where the kit has a component for a pattern, use it. Where the kit has none (a video or audio player, a canvas, a map, a chart of an unusual kind), build that part inside the screen from native elements, styled only with the kit's tokens, and name it in the plan as a kit gap.

## Files and media

A file the person picks stays in the browser unless the task names a backend: read it with the File API, list it in a kit table, show a video or audio file with a native `<video>` or `<audio>` element and `URL.createObjectURL` (revoke the address on unmount). Mock only JSON endpoints in the screen's mock map; a mock cannot hold a file body.

## Sign-in

A project has no sign-in until it asks for one. Add it only when the requested result needs people to sign in. How: `.frontx/ai/@gears-frontx/frontx-template-shell/guidelines/sign-in.md`, section "Turning sign-in on".

## Done means

- The screen opens from the menu and does what was asked.
- The browser console shows no errors.
- `npm run type-check`, `npm run test:unit` and `npm run arch:deps` pass.

## More

- `.frontx/ai/@gears-frontx/frontx-template-shell/guidelines/` - the package contract, navigation, sign-in.
- `.frontx/ai/@gears-frontx/frontx-template-mfe/` - the skill, its workflows, id conventions, an API quick reference.
- `README.md` and `QUICK_START.md` - the project layout and every script.
