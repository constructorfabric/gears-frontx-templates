# The look file

`look.json` lies beside `proposal.html` in the revision folder and holds what the page was drawn from: the app's own values, the drawing kit classes its parts carry, and the app's logo. `scripts/check-proposal.mjs` reads it on every check and fails a page that disagrees with it; when the folder holds none, the check reads `survey.json`, the name records made before the look file kept. The project's own survey tool writes the look file when the project has one; when there is none, fill it by hand as "Filling it by hand" below shows. Without any look file the page draws in the drawing kit's light defaults of `templates/draw/draw.css`.

## The keys

Four keys the check reads:

- `look`: the drawing kit's `--d-*` values by property name without the leading dashes, as the look file records them: `"bg": "#f1f5f9"` stands for `--d-bg: #f1f5f9;`, `"nav-bg"` for `--d-nav-bg`. Which properties exist and what each draws is in `references/drawing-kit.md`.
- `variants`: the classes the page's app window (`window`), its navigation (`nav`), its phone header (`phone`) and its brand (`brand`) carry, as `templates/draw/blocks.html` defines them.
- `brandDefs`: the app's logo as one `<svg class="brand-defs">` holding `<symbol id="brand-mark">`, pasted once right after `<body>`, or `null` when there is none to inline. A `<use>` in it points only at an id defined in that same `svg.brand-defs`, at most 16 of them.
- `brandMark`: the mark the page's brands carry; the shapes it may take are under "The brandMark shapes" below.

Two optional helpers the page is assembled from (the check reads neither: without them the page is assembled by hand from `look`, `variants` and "Filling it by hand"):

- `appLookCss`: the app-look rule the page's `app-look` style block carries: exactly `.d-app { --d-<name>: <value>; ... }`, built from `look` - each property name with the `--d-` prefix and the value copied as it is, one per line or side by side - or `.d-app {}` when `look` holds no values. By hand: write the rule after `look` is filled, copying each name and value across. Example: with `"look": { "bg": "#f1f5f9", "line": "#e2e8f0" }`, `"appLookCss": ".d-app { --d-bg: #f1f5f9; --d-line: #e2e8f0; }"`.
- `brandHtml`: the markup of the app's mark as every drawn brand pastes it, inside its `d-brand` element (`references/drawing-kit.md`, "The brand mark"): the app's own SVG logo when `brandDefs` holds it, `<span class="d-logo"><svg aria-hidden="true"><use href="#brand-mark"/></svg></span>Example App` with the app's name after the mark; the initials variant when there is no logo to inline, `<span class="d-mark">TH</span>Team Hub`; empty `""` when the app has no mark at all. By hand: take the markup from the app's logo component (or write the initials variant), and paste the same string into every drawn brand.

Extra keys of the look file (`screens`, `lookFrom` and the rest) are allowed and are not checked. `lookFrom`, the map of source notes, is the record's evidence of where each value was read; the check does not verify it.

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
