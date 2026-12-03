# DESIGN.md

`DESIGN.md` at the project root is the human entry point of this template:
what the app looks like, which rules bind it and where the detail lives. Any
agent can read it as a plain file, with or without this skill.

## Format

Two parts:

- **YAML front matter**, naming the kit's design tokens:
  - `name`, `version` (the kit version the names were taken from) and a
    `description` that says what it holds and how to check it;
  - token maps: `colors`, `typography` (one entry per kit type role with
    `fontFamily`, `fontSize`, `lineHeight`, `fontWeight`, `letterSpacing`),
    `rounded`, `spacing`, `motion`, `controls` (control heights, icon sizes,
    border widths, disabled opacity) and `elevation`. Every value is exactly
    one `var(--name)`, naming a custom property the kit theme declares; one
    name covers the light and the dark theme;
  - `components`: the kit components a screen most often pairs, each value
    exactly one reference such as `{colors.primary}` or `{typography.label}`,
    which resolves to a key in the token maps (or one `var(--name)`), never a
    literal.
- **Markdown body**, written by people: the guardrails, then Do's and
  Don'ts, Responsive, Iteration Guide and Known Gaps. Prose names tokens by
  reference (`{colors.primary}`) and describes their role, not their value.

The front matter holds names only. The values live in the installed kit
theme (`@gears-frontx/ui-kit/theme.css`) and in the product theme
(`references/theme.md`), so a product theme never needs a `DESIGN.md` edit.
The names change only when the kit adds, renames or drops a token.

## Read it before visual work

Read `DESIGN.md` before building, restyling or reviewing anything visual. It
names the UI base, the required qualities, the token vocabulary and what not
to do. When it and another source differ (the installed kit documentation,
this skill's rules), `sourcePrecedence` in `rules/design-contract.json` is
the order, within the scope `sourcePrecedenceScope` sets. For the value a
token has in this app, read the rendered app, not this file.

## Patterns in use

`DESIGN-PATTERNS.md` at the project root is the project's one record of the
control patterns it uses: which component, variant and composition does which
job. The project owns it; this template never ships it and a template upgrade
never replaces it. It is created with the first recorded pattern, so an absent
file means no patterns have been recorded yet, not that the app has no
conventions: inspect existing controls with the same job either way.

Read it before any design decision of a build, a proposal, a revision of a
proposal or a page adapted from another app, not merely before implementation.
Component choice in `references/components.md` says how a recorded pattern is
reused and what to do when patterns disagree.

One entry per job, with:

- the job: what the control selects and what changes after selection;
- the selection behavior: one or several values, optional or required;
- the component and its variant;
- the composition: the parts inside it, such as count badges, with their
  variant and size;
- the responsive behavior: what the control does on a narrow screen;
- the kit version it was checked on;
- a link to the code that implements it.

Record a pattern when it is implemented, after checking it: a required
selection cannot be emptied, the control has an accessible name, it works from
the keyboard, its text meets the size floor of `references/typography.md`, and
it holds on a narrow screen. A pattern that fails a check is not recorded. The
first use of a control is history, not authority. When reusing an entry,
verify that the linked code still matches it. Proposal records and handoffs
link the entry; they do not copy it.

## Check it

From the project root, with the kit installed:

```sh
node .frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design/scripts/check-design-md.mjs
```

It reads `DESIGN.md` in the current directory (or the file `--design <path>`
names) and the custom property names the installed kit theme declares (or the
file `--theme <path>` names), as `--name:` declarations or `@property --name`
registrations. It reads the installed kit's version from
`@gears-frontx/ui-kit/package.json` resolved from the current directory, or,
when that export is missing or `--theme` is given, from the nearest
`package.json` named `@gears-frontx/ui-kit` above the theme file;
`--kit-version <v>` gives it instead, and with `--theme` and no such
`package.json` it is required. It reports, one line each:

- a front matter `version` that is not the installed kit's version, naming
  both: update the names to that kit and set `version` to it;
- a token map value that is not exactly one `var(--name)`;
- a `components` value that is not exactly one `{group.key}` or one
  `var(--name)`;
- a `var()` in a token map or in a `components` value naming a property the
  theme does not declare;
- a `{group.key}` reference in `components` or in the body (with its line
  number) with no such map key;
- a kit property the token maps do not name.

In the body the `{group.key}` shape (a lowercase group `[a-z][a-z0-9-]*`, a
dot, key characters, no spaces) is reserved for token references on every
line, fenced code and inline code spans included: write `{colors.primary}`
only to name a token, and give an example that must show braces in another
notation.

Exit 0 is clean, 1 means findings, 2 means a usage or input error: a missing
file or a directory, front matter missing, unclosed or outside the supported
YAML subset, `name`, `version` or `description` missing or holding a map, any
other top-level key that is not a map or not a lowercase group name
(`[a-z][a-z0-9-]*`, the shape body references use), a key off the shape of its
group (a `typography` or `components` key that is not a map of scalars, a key
in any other token map that is not a scalar), a reserved key (`__proto__`,
`constructor`, `prototype`) at any level, a kit theme it cannot resolve, or a
kit version it cannot find (no kit `package.json`, or one with no `version`,
and no `--kit-version`). It never reads token values.

After a kit upgrade it reports the version first: add or drop the names it
reports and set `version` to the new kit version. CI runs it on the shipped
`DESIGN.md` in a shell composed with the kit version the shell pins, so a kit
bump fails until both are updated.

## Measure its contrast

The front matter holds names, so a pair's contrast exists only in the
rendered app. With the app running in dev (the preconditions of
`references/verify.md`), the render runner measures every `components` entry
that names both a `textColor` and a `backgroundColor`, in each theme:

```sh
npm run verify:ui --workspace=@gears-frontx/design-verify -- \
  --design-md DESIGN.md [--start-server "npm run dev:all"]
```

It resolves each reference to its custom property, paints one probe per pair
in the page with those properties (and the entry's type role), reads the
computed colours and computes the WCAG ratio. A pair below 4.5:1, or 3:1 for
large text (24 px, or 18.66 px at weight 700), is a COL-001 finding in the
state `DESIGN.md` of that theme; a property the theme leaves empty is a
`needsReview` entry; the state's `contrast` list holds every pair with both
colours and its ratio. Pair roles and thresholds are data in
`rules/render-check.json`. It measures text pairs only: the map pairs no
boundary with the colour next to it, so non-text contrast (3:1) stays with
the sweep's axe rules and the review. A pair below its threshold on kit
tokens goes to the kit owner: record it under Known Gaps with the kit version
it was measured on and the ratio exactly as this run prints it (cut to two
decimals, never rounded up), so the record and the next run agree.

## Review a change

After any change to the front matter:

- The check script exits 0.
- A new name sits in the map of its job and, when a screen often pairs it,
  in the `components` entry that uses it.
- The contrast run above reports no pair under its threshold in either theme
  other than those Known Gaps already lists.

## Change it with care

- `DESIGN.md` is owned by this template; a template upgrade replaces it. Put
  product-specific decisions in the product's own documents and link them,
  rather than editing the template's text.
- Keep the body short. It points to rules; it does not restate them.
