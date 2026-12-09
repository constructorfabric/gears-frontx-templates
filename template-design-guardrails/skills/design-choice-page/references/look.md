# The look file

`look.json` lies beside `proposal.html` in the revision folder and holds what the page was drawn from: the app's own values, the drawing kit classes its parts carry, and the app's logo. `scripts/check-proposal.mjs` reads it on every check and fails a page that disagrees with it; when the folder holds none, the check reads `survey.json`, the name records made before the look file kept. The project's own survey tool writes the look file when the project has one; when there is none, fill it by hand as "Filling it by hand" below shows. Without any look file the frame and the drawing kit draw in the browser's system colours (`Canvas`, `CanvasText`, `Highlight`, `HighlightText`), so the page still reads; the frame-look and app-look blocks below fill in the app's own values when the look file gives them.

## The keys

Four keys the check reads:

- `look`: the drawing kit's `--d-*` values by property name without the leading dashes, as the look file records them: `"bg": "#f1f5f9"` stands for `--d-bg: #f1f5f9;`, `"nav-bg"` for `--d-nav-bg`. Which properties exist and what each draws is in `references/drawing-kit.md`; the frame of the page reads a subset of the same values into its own block ("The frame colours" below).
- `variants`: the classes the page's app window (`window`), its navigation (`nav`), its phone header (`phone`) and its brand (`brand`) carry, as `templates/draw/blocks.html` defines them.
- `brandDefs`: the app's logo as one `<svg class="brand-defs">` holding `<symbol id="brand-mark">`, pasted once right after `<body>`, or `null` when there is none to inline. A `<use>` in it points only at an id defined in that same `svg.brand-defs`, at most 16 of them.
- `brandMark`: the mark the page's brands carry; the shapes it may take are under "The brandMark shapes" below.

Two optional helpers the page is assembled from (the check reads neither: without them the page is assembled by hand from `look`, `variants` and "Filling it by hand"):

- `appLookCss`: the app-look rule the page's `app-look` style block carries: exactly `.d-app { --d-<name>: <value>; ... }`, built from `look` - each property name with the `--d-` prefix and the value copied as it is, one per line or side by side - or `.d-app {}` when `look` holds no values. By hand: write the rule after `look` is filled, copying each name and value across. Example: with `"look": { "bg": "#f1f5f9", "line": "#e2e8f0" }`, `"appLookCss": ".d-app { --d-bg: #f1f5f9; --d-line: #e2e8f0; }"`.
- `brandHtml`: the markup of the app's mark as every drawn brand pastes it, inside its `d-brand` element (`references/drawing-kit.md`, "The brand mark"): the app's own SVG logo when `brandDefs` holds it, `<span class="d-logo"><svg aria-hidden="true"><use href="#brand-mark"/></svg></span>Example App` with the app's name after the mark; the initials variant when there is no logo to inline, `<span class="d-mark">TH</span>Team Hub`; empty `""` when the app has no mark at all. By hand: take the markup from the app's logo component (or write the initials variant), and paste the same string into every drawn brand.

Extra keys of the look file (`screens`, `lookFrom` and the rest) are allowed and are not checked. `lookFrom`, the map of source notes, is the record's evidence of where each value was read; the check does not verify it.

## The frame colours

The frame of the page owns no palette of its own. Its colours are variables whose defaults are the browser's system colours, so the page still draws when the look file gives nothing. When `look` holds the frame keys (`bg`, `surface`, `subtle`, `text`, `muted`, `line`, `accent`, `accent-text`, `ok`, `ok-soft`, `warn`, `warn-soft`, `info`, `info-soft`, `danger`, `danger-soft` - the same values the drawings read), the page carries one `frame-look` style block, right after the frame block, that fills the frame's variables from those values. The block is generated, never written by hand: `scripts/check-proposal.mjs` builds it from the look record by its group table and fails a page whose block differs from that build; the finding for a missing or a differing block prints the block the record generates, so it is copied from the finding, never composed.

The frame shows the nearest sRGB colour of the app's value: the checker turns every look value into an sRGB colour by the CSS Color 4 formulas and clips each channel into the sRGB gamut, so a value from a wider space (an `oklch()`, a `color(display-p3 ...)` past the sRGB gamut) is written as its clipped-in colour, not gamut mapped. In plain words: the block holds the computed colour, as an opaque `#rrggbb` in lower case, one per frame variable, never the look file's own text. A value the checker cannot turn into one opaque colour - a translucent one (any alpha below 1 or 100%), a `color-mix()`, a `var()`, `currentColor`, `transparent`, a system keyword - sends its whole group to the browser's system colours: the frame draws that group with `Canvas`, `CanvasText` and friends, and the block leaves the group's variables out.

The groups, each taken whole or left whole: base (`bg`, `text`), secondary surfaces (`surface`, `subtle`), secondary text (`muted`, `line`), one group per status pair (`ok` and `ok-soft`, `warn` and `warn-soft`, `info` and `info-soft`, `danger` and `danger-soft`), and the action pair (`accent`, `accent-text`). A group the record does not fill whole, or whose values resolve to no opaque colour, is left out whole: the frame keeps its system default there and nothing is recorded. A group whose colour pairs fall under 4.5:1 contrast is left out whole too, and the record says so in `frameFallback`, a list naming the group, its lowest failing ratio and why. Every pair is scored on exactly the colour the block writes - the computed `#rrggbb`, never the record's text. The pairs, group by group: `text` on `bg`; `text` on `surface` and `text` on `subtle`; `muted` on `bg`, and `muted` on `surface` and `muted` on `subtle` when the surfaces are in; `ok` on `ok-soft`; `warn` on `warn-soft`; `info` on `info-soft` and `text` on `info-soft` (the info background carries the base text too); `danger` on `danger-soft`; `accent-text` on `accent`. A group left out with a group it is read against is recorded with a `null` ratio: every group is read against the base pair, so a failing base takes the surfaces, the secondary text, the status pairs and the action pair with it. `scripts/check-proposal.mjs` recomputes the list from the same values and refuses a record whose `frameFallback` disagrees with it.

A `surface` or a `subtle` whose computed colour is the background's colour (read on the computed colours, so another notation of the same colour is equal too) is written as the frame's own derived surface: a step of the text colour mixed into the background, 4% for `--raise` and 8% for `--raise-2`, written as the `#rrggbb` that step computes to. The block always carries the colour the frame paints there, so the surface still sets itself off from the background. The picked card's cue does not lean on its fill for the same reason: it keeps its accent border and carries a 2px inset accent ring, which shows whatever the fill reads.

`colorScheme`, optional, at the top level of the record: `light` or `dark`, the one mode of the app's theme the values were captured in. It becomes the block's first line, `color-scheme: light;` or `color-scheme: dark;`, which sets the system colours a left-out group falls back to.

The colours are a snapshot, taken when the page is drawn. A later change of the app's theme does not reach the page: the page needs a redraw, with the look file read again.

## The brandMark shapes

`brandMark` is one of four shapes, and the check refuses any other `kind`:

- `null`: no logo; the drawing uses initials.
- `{"kind": "svg", "svg": "<svg ...>"}`: the app's logo as one cleaned inline `<svg>`, the same text `brandDefs` holds when the page defines it once. As the worked examples carry it, the shape also names `file` (where the mark was read from) and `why`.
- `{"kind": "raster", "src": "data:image/png;base64,..."}`: a small raster image as a `data:` URI, `png`, `jpeg`, `gif` or `webp`, of at most 16384 decoded bytes; the drawing embeds it in each brand as an `img`. A relative or external `src` (a file path, an `http` address) is not a supported raster. `file` and `why` come with it as above.
- `{"kind": "initials", "file": null, "why": "..."}`: the drawing uses initials; `file` names where the mark was looked for, or is `null` when there was none to name, and `why` says why it is not drawn, as the worked examples carry it (`"why": "no logo in the app's layout and chrome: drawn as initials"`).

## Filling it by hand

When the project has no survey tool of its own, read the app yourself and write the keys:

1. The values of `look`: read the CSS custom properties of `:root` and of the theme scopes (`[data-theme]` and its like), the theme file, and the component library's theme, and map each token to the `--d-*` property it plays; `references/drawing-kit.md` lists every property and what it draws. A desktop size is drawn by the scale rule. Add a source note per value: a `lookFrom` map beside `look`, one source per property name (`"bg": "the app's global stylesheet --background"`).
2. The classes of `variants`: read the app window and its navigation from the layout component, what the header becomes on a phone, and the brand: the logo, or the brand of the app's initials.
3. `brandDefs`, `brandMark` and `brandHtml`: the app's logo component. When it is a clean inline SVG, `brandDefs` holds it once and `brandHtml` refers to it; when it is a small raster image (at most 16384 decoded bytes), `brandMark` carries it as a `data:` `src` and `brandHtml` the `img`; when it is neither, `brandDefs` stays `null`, `brandMark` is `null` or an `initials` mark with the reason ("The brandMark shapes" above), and `brandHtml` carries the initials variant, or `""` when the app has no mark.
4. `appLookCss`: the rule built from the `look` you wrote in step 1, as "The keys" above shows.
5. What else to read, by hand when there is no tool: the navigation, the screens and the addresses their links carry, read from the navigation's own links and the router (when the app has no router, plain page files are the form its links take), the kit components each screen uses, the data each screen reads (services, mocks, API calls), and the project's design rules from its DESIGN files.

In the page's `app-look` block, a value that differs from `look.json` carries its reason beside it, `/* why: ... */` of three words or more, naming where it was read (`references/drawing-kit.md`).
