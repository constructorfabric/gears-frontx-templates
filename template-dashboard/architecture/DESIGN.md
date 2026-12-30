---
status: accepted
version: 1
date: 2026-10-31
description: "Technical design for the dashboard template: a declarative, backend-agnostic dashboard whose dashboard root renders dashboards from one JSON, runs each widget's binding — sending a request for the own and shared forms against the product's same-origin API, evaluating static bindings with no request — and mounts widgets as FrontX MFEs at runtime. Layered by audience: dashboard author, widget author, template maintainer."
---

# Technical Design — Dashboard Template

- [ ] `p3` - **ID**: `cpt-frontx-dashboard-design-dashboard-template`

<!-- toc -->

- [1. Architecture Overview](#1-architecture-overview)
  - [1.1 Architectural Vision](#11-architectural-vision)
  - [1.2 Architecture Drivers](#12-architecture-drivers)
  - [1.3 Architecture Layers](#13-architecture-layers)
- [2. Principles & Constraints](#2-principles--constraints)
  - [2.1 Design Principles](#21-design-principles)
  - [2.2 Constraints](#22-constraints)
- [3. Technical Architecture](#3-technical-architecture)
  - [3.1 Domain Model](#31-domain-model)
  - [3.2 Component Model](#32-component-model)
  - [3.3 API Contracts](#33-api-contracts)
  - [3.4 Internal Dependencies](#34-internal-dependencies)
  - [3.5 External Dependencies](#35-external-dependencies)
  - [3.6 Interactions & Sequences](#36-interactions--sequences)
  - [3.7 Database schemas & tables](#37-database-schemas--tables)
- [4. Additional context](#4-additional-context)
  - [4.1 Budgets and NFR Realization](#41-budgets-and-nfr-realization)
  - [4.2 Operations, security and performance dispositions](#42-operations-security-and-performance-dispositions)
  - [4.3 Test approach](#43-test-approach)
  - [4.4 Open items](#44-open-items)
- [5. By Audience](#5-by-audience)
  - [5.1 Dashboard Author](#51-dashboard-author)
  - [5.2 Widget Author](#52-widget-author)
  - [5.3 Template Maintainer](#53-template-maintainer)
- [6. Worked Example](#6-worked-example)
  - [6.1 Types the example relies on](#61-types-the-example-relies-on)
  - [6.2 The dashboard instance](#62-the-dashboard-instance)
  - [6.3 What happens](#63-what-happens)
- [7. Traceability](#7-traceability)

<!-- /toc -->

## 1. Architecture Overview

### 1.1 Architectural Vision

`template-dashboard` is a declarative, backend-agnostic dashboard template. A **dashboard author** writes one JSON per dashboard. A **widget author** adds or fixes a widget type at runtime, without a product redeploy. A **dashboard viewer** reads a dashboard whose widgets map data through a binding the author wrote. The product writes no data code: the dashboard root runs each widget's binding against the product's same-origin API.

The dashboard root renders a dashboard from its JSON, owns the `widgets` domain, generates one FrontX extension per cell (and per larger view), runs each binding, stamps and validates the result and each widget's `render`, and sends `render_widget {render, role, title?, value_format?, empty_text?, data?}` to the widget. Widgets are passive renderers: they render `render_widget`, including their own empty state, and make no requests. The template is hosting-agnostic: a product copies it into a single-page application or into a host that runs a screen, and it depends on FrontX packages only.

### 1.2 Architecture Drivers

**ADRs**: `cpt-frontx-dashboard-adr-frontend-framework`, `cpt-frontx-dashboard-adr-dashboard-layout-grid`, `cpt-frontx-dashboard-adr-shared-data-types-and-schemas`, `cpt-frontx-dashboard-adr-extension-domain-taxonomy`, `cpt-frontx-dashboard-adr-widget-type-and-mfe-realization`, `cpt-frontx-dashboard-adr-widget-data-binding`, `cpt-frontx-dashboard-adr-template-packages-and-host-contract`, `cpt-frontx-dashboard-adr-charting-library`, `cpt-frontx-dashboard-adr-data-grid-library`, `cpt-frontx-dashboard-adr-theme-distribution`, `cpt-frontx-dashboard-adr-subject-agnostic-widget-catalog`.

#### Functional Drivers

| Requirement | Design Response |
|-------------|------------------|
| `cpt-frontx-dashboard-fr-dashboard-root` | The root renders a dashboard from its JSON, owns the `widgets` domain, and generates one extension per cell/larger view. |
| `cpt-frontx-dashboard-fr-runtime-source` | Types and instances come from a served GTS file in v1; the bundle bases are registered first. |
| `cpt-frontx-dashboard-fr-per-cell-failure` | Each embedded widget, stamped render and stamped data instance is registered on its own; a failure is attributed to its cell or larger view. |
| `cpt-frontx-dashboard-fr-no-product-data-code` | The root runs each binding (own, shared, or static); own and shared send requests against the product's same-origin API, static evaluates with no request. |
| `cpt-frontx-dashboard-fr-shared-data` | A shared request is sent once per dashboard load and per built request; every dependent widget shapes its part with its own transform. Variables the host gives (a period switch) build the requests that name them and re-run only the dependent cells. |
| `cpt-frontx-dashboard-fr-static-data` | A static binding builds the widget's data from the dashboard JSON alone, with no request. |
| `cpt-frontx-dashboard-fr-add-fix-widget` | A widget type points to its entry through the `entry` trait; a product changes the entry in that template bundle's `mfe.json` in its copy of the template, with its part rebuilt, or in a bundle of its own with the template bundle off the widget list. |
| `cpt-frontx-dashboard-fr-grid-sort-page` | The grid sorts and pages client-side over the rows the transform delivered. The transform output is capped at 500 rows in total; an over-cap result fails data validation and is never truncated. Data that holds only the first rows of a larger result names the full row count, and the grid then says that it shows only part of the result. The page size is a render choice up to 500. |
| `cpt-frontx-dashboard-fr-larger-view` | The larger view is an overlay inside the root's own container, or in the element the host passes as `overlayContainer` (§3.3). |
| `cpt-frontx-dashboard-fr-theme` | The root publishes the host theme/language; a switch restyles only. |
| `cpt-frontx-dashboard-fr-safe-mappings` | The transform sees only its declared variables (`response` and/or `params`); the root caps the response size. |
| `cpt-frontx-dashboard-fr-states` | The root shows the loading and cannot-be-shown states per cell and at the dashboard level; a cell goes from loading to shown or cannot-be-shown. The widget renders one action and owns its empty state. |
| `cpt-frontx-dashboard-fr-widget-catalog` | The widget catalog ships 15 subject-agnostic types, each a GTS type and an entry, with a data type for the 14 data widget types (ADR-0009). |
| `cpt-frontx-dashboard-fr-markdown-safety` | The `markdown_card` renders CommonMark with HTML as text; links are active only for `http`, `https`, `mailto` and relative targets, and images load only from same-origin paths (ADR-0009). |
| `cpt-frontx-dashboard-fr-accessibility` | Widgets and the root's controls are keyboard-operable and usable with a screen reader: each control exposes its name, role and state, the loading, empty and cannot-be-shown states can be told apart, and charts and the heatmap offer a text alternative of their values. The larger-view overlay takes focus, keeps it inside, and returns it to its button. No widget conveys meaning by colour alone (§4.2 Accessibility, §5.2 Widget Author). |
| `cpt-frontx-dashboard-fr-isolation` | Each widget instance runs in its own isolated code (FrontX ADR-0011 (upstream)). |
| `cpt-frontx-dashboard-fr-dashboard-as-json` | A dashboard is one JSON of title, cells, and widget instances; the catalog documents each type (§5.1 Dashboard Author). |
| `cpt-frontx-dashboard-fr-same-origin-data` | Requests go to same-origin absolute paths with `GET` or `POST` only; the root rejects any other target. |
| `cpt-frontx-dashboard-fr-author-guides` | §5 By Audience outlines both author guides, the topics both must cover, and where they ship. |

#### NFR Allocation

| NFR ID | NFR Summary | Allocated To | Design Response | Verification |
|--------|-------------|--------------|-----------------|-------------|
| `cpt-frontx-dashboard-nfr-initial-render` | Under 3 s p95 | Binding runner, extension mount, evaluation | Parallel cells, deterministic ids reuse extensions, CEL parse/check before run | Measured on the reference dashboard |
| `cpt-frontx-dashboard-nfr-large-table` | No pause > 100 ms on a capped page | Grid widget | The grid pages client-side, with no pager while every row fits the smallest page size, and the ui-kit DataGrid renders one page at a time (ADR-0005) | Scrolling a capped page |
| `cpt-frontx-dashboard-nfr-bundle-budget` | Root < 500 KB, widget < 100 KB gzipped | Package split, shared deps | Shared deps fetched once by contentHash (ADR-0010) | Cold-load transfer measurement |
| `cpt-frontx-dashboard-nfr-visual-quality` | One look, both themes | ui-kit tokens per scope | Every widget styles itself with kit tokens (ADR-0006) | Design review in both scopes |
| `cpt-frontx-dashboard-nfr-no-persistence` | No browser storage, no server | Dashboard root, widgets | No storage use anywhere | Package inspection |
| `cpt-frontx-dashboard-nfr-accessibility` | Keyboard-operable, screen-reader usable, no colour-only meaning, both themes | widgets, cell frame, larger-view overlay | Kit table semantics with `aria-sort`, keyboard-operable controls, name, role and state on every control, text alternatives for charts and the heatmap, icon+label redundancy (§4.2 Accessibility) | Keyboard-only walkthrough and screen-reader walkthrough of the reference dashboard and its states variant (§4.1) in both themes |

### 1.3 Architecture Layers

```mermaid
flowchart TD
    H[Host application] --> R[Dashboard root]
    R --> W[widgets domain]
    W --> C1[Cell widget extension]
    W --> C2[Cell widget extension]
    W --> LV[Larger-view widget extension]
    R --> B[Binding runner]
    B --> API[Product API same-origin]
    R --> F[Served GTS file v1 / registry next]
```

- [ ] `p3` - **ID**: `cpt-frontx-dashboard-tech-dashboard-stack`

| Layer | Responsibility | Technology |
|-------|---------------|------------|
| Dashboard root | Render dashboard, own `widgets` domain, run bindings, cell frame, larger-view overlay | FrontX, TypeScript |
| Widget catalog | 15 widget types, each a GTS type + data type + entry | FrontX MFEs, ui-kit chart (Recharts), ui-kit DataGrid, markdown-it |
| Binding runner | Request answered by the host (§3.3), CEL transform, stamp, validate | `@marcbachmann/cel-js` behind an internal interface |
| GTS source | Served JSON file of types and instances (v1); registry (next) | GTS v0.17, FrontX gts-plugin |

## 2. Principles & Constraints

### 2.1 Design Principles

When two principles conflict, the one earlier in this order wins: render-only root and passive widgets, per-instance isolation, and open bases with closed leaves last.

#### Render-only root, passive widgets

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-principle-render-only`

The dashboard root renders what the dashboard JSON declares and runs the bindings; widgets render `render_widget` and make no requests. The root owns the cell frame (title, the optional description, a line under the title or a badge beside the cell's actions as the layout's `description_display` says, loader, cannot-be-shown state, the retry button of a cell whose data request failed, the host's actions, larger-view button); the widget owns its empty state. A cell with `frame: false` has no card or header, only the loader, the cannot-be-shown state with its retry button, and the widget, for a section heading or paragraph from a `markdown_card`.

**ADRs**: `cpt-frontx-dashboard-adr-extension-domain-taxonomy`, `cpt-frontx-dashboard-adr-widget-data-binding`.

#### Per-instance isolation

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-principle-per-instance-isolation`

Each widget instance runs in its own isolated code; widgets cannot couple through shared module state (FrontX ADR-0011 (upstream)). Isolation is per instance, not a sandbox.

**ADRs**: `cpt-frontx-dashboard-adr-frontend-framework`.

#### Open bases, closed leaves

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-principle-open-bases-closed-leaves`

The widget base, `data_widget` and the widget-data base are abstract and open; every concrete type closes itself with `unevaluatedProperties: false`.

**ADRs**: `cpt-frontx-dashboard-adr-shared-data-types-and-schemas`.

### 2.2 Constraints

#### Size-class grid

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-constraint-size-class-grid`

Layout is ui-kit Grids with the kit's default config, one per run of framed cells. A cell names a size class (`small`, `medium`, `large`) and a height class (`low`, one row track, or `high`, two row tracks and the gap between them) and, optionally, `frame: false` to draw its widget with no card; it holds no position. A frameless cell (size `large`, no height) breaks the cells into groups: each run of framed cells is its own Grid, and the frameless cell is a full-width block between them as tall as its content, spaced from them by the Grid's own gap. The Grid picks each span from the size class at the width of the dashboard area, so the layout adapts from a narrow panel to a wide screen with no horizontal overflow. The row track is the kit config's `rowHeight`. The root checks unique widget ids; a failed check is a dashboard-level failure. Cells are read and reached by keyboard in the order of `cells`. The layout also takes `description_display` (`line`, the default, or `badge`: how the frame of every framed cell draws its widget's description, a line under the title or a badge beside the cell's actions) and `card_size` (`sm`, the default, or `default`: the kit Card size of every framed cell, which sets its title size and spacing).

**ADRs**: `cpt-frontx-dashboard-adr-dashboard-layout-grid`.

#### Same-origin data, GET or POST only

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-constraint-same-origin-data`

Requests go to same-origin absolute paths with `GET` or `POST` only; the root rejects any other target before sending. Sign-in is out of scope.

The same-origin check works on the resolved URL, not on the path text:

- The `path` must have a single leading `/` that is not followed by `/` or `\`, and no control characters (the request type's `path` pattern).
- The root resolves the `path` against the page origin. It sends the request only when the resolved URL has the page's origin.
- With `fetchHost`, the request does not follow a redirect: a redirect answer, to any address, is a failed request (§3.5), so the cell fails. A redirect would carry the query, with the host's values, to the address it names.

So `//other.example/x`, `/\other.example`, an absolute URL such as `https://other.example/x`, and any method other than `GET` or `POST` are rejected before sending.

**ADRs**: `cpt-frontx-dashboard-adr-widget-data-binding`.

#### Hosting-agnostic, FrontX-only deps

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-constraint-hosting-agnostic`

The template depends on FrontX packages only, never on a host or shell template. The host supplies a container, a dashboard id, and the theme and language values. The host interface in §3.3 gives the technical form for each hosting form.

**ADRs**: `cpt-frontx-dashboard-adr-template-packages-and-host-contract`.

#### Permissive licences only

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-constraint-permissive-licences`

Every third-party runtime library of the template, transitive ones included, uses a permissive licence: Apache-2.0, MIT, ISC, BSD-2-Clause, BSD-3-Clause or 0BSD, or an `AND` of them such as `MIT AND ISC AND BSD-3-Clause`. A package-wide licence check is to enforce this, covering the CEL library too. It is not built yet; until it is, review enforces the rule (§4.4 item 5). A library under any other licence can't be added. Named exceptions, which review re-checks on every version bump: `argparse` (PSF-2.0, under markdown-it; only its command-line tool imports it, so it ships in no bundle) and `valid-url` (no `license` field; its LICENSE file is the MIT text; a runtime dependency of `json-schema-library`, so it ships with the type store).

**ADRs**: `cpt-frontx-dashboard-adr-template-packages-and-host-contract`, `cpt-frontx-dashboard-adr-widget-data-binding`.

#### One GTS package

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-constraint-one-gts-package`

All template types live under one GTS package `dashboard`.

**ADRs**: `cpt-frontx-dashboard-adr-shared-data-types-and-schemas`.

#### One root per registry

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-constraint-one-root-per-registry`

The `widgets` domain id is fixed, so two dashboard roots in one registry would collide. Each `DashboardRoot` builds its own registry, over its own isolated type store, when it is created; there is no registry option, so two roots never share one. Dashboards open at the same time each show only their own content, on one page as well as in separately loaded screens. The PRD's requirement that dashboards open at the same time each show only their own content (`cpt-frontx-dashboard-fr-dashboard-root`) is met that way.

**ADRs**: `cpt-frontx-dashboard-adr-extension-domain-taxonomy`, `cpt-frontx-dashboard-adr-template-packages-and-host-contract`.

## 3. Technical Architecture

### 3.1 Domain Model

```mermaid
classDiagram
    direction LR
    class Dashboard {
      id: dashboard type ~ uuid
      title
      requests?: name → Request
      layout.cells[]
    }
    class Cell {
      size, height?, frame?
      widget: Widget
      larger_view?: Widget
    }
    class Widget {
      <<abstract type>>
      id: widget type chain ~ uuid
      title?
      render
      trait entry
    }
    class DataWidget {
      <<abstract type>>
      data: Binding
      empty_text?
      trait data_type
    }
    class Request {
      method: GET | POST
      path
      body?
    }
    class Binding {
      <<oneOf>>
    }
    class OwnBinding {
      request: Request
      transform: CEL(response)
    }
    class SharedBinding {
      source: request name
      params?
      transform: CEL(response, params)
    }
    class StaticBinding {
      params?
      transform: CEL(params)
    }
    class WidgetData {
      <<abstract type>>
      id: data type ~ uuid
    }
    Dashboard "1" *-- "0..many" Request : requests
    Dashboard "1" *-- "many" Cell
    Cell *-- "1..2" Widget
    Widget <|-- DataWidget
    DataWidget *-- "1" Binding
    Binding <|-- OwnBinding
    Binding <|-- SharedBinding
    Binding <|-- StaticBinding
    OwnBinding *-- "1" Request
    SharedBinding ..> Request : source names
    Widget ..> MfeEntry : trait entry
    DataWidget ..> WidgetData : trait data_type
    Binding ..> WidgetData : stamped transform output validated against
```

| Element | GTS form | Source |
|---|---|---|
| Dashboard | Type `…dashboard.dashboard.v1~`; instances `…~<uuid>`. Layout and cells are plain closed objects, no GTS types of their own. | Type: the root's bundle. Instances: the GTS file. |
| Dashboard `requests` | An optional object on the dashboard instance: a name maps to a request. Plain data, not GTS instances. | The dashboard author. |
| Request type | `gts.frontx.dashboard.widget.request.v1~`: `method`, `path`, `body?`. Referenced by every `requests` value and by an own binding's `request`; never registered as an instance. | The root's bundle. |
| Render base | `gts.frontx.dashboard.widget.render.v1~`: the base type of a widget's `render`, an object, open. A grouping type on purpose: it declares only the optional stamped `id` and no render field, so every widget type's render type derives from it and the `render_widget` payload names one type for every render. Not strict by itself: each widget type closes `render`. Referenced by the widget base and the `render_widget` payload; registered instances of it are the stamped renders of widget types that declare `render` inline. | The root's bundle. |
| Render type | A closed type derived from the render base, one per widget type, e.g. `…widget.render.v1~frontx.dashboard.widget.pie_chart_render.v1~`. The widget type's `render` refers to it by `$ref`; a catalog widget type always does. By GTS polymorphism a render instance belongs by its id to its render type and is checked strictly against it: the pinned gts-ts (0.11.2) checks an embedded `render` only against the render base, so the root stamps `render.id` with the render type and registers the render. A product's own widget type may instead narrow and close `render` inline, but then the path through the action has no strict check (the stamp uses the render base, and only the widget's own registration checks `render`), so a derived render type of its own is recommended. Registered instances of it are the stamped renders of its widgets. | The GTS file. |
| Stamped render | `<render type>~<UUIDv5(namespace, widget id \| role \| render)>`: a widget's `render` with the `id` the root stamps, one per widget and role, registered against its exact render type (the render base for a widget type that declares `render` inline) before anything mounts. | The root, at run time. |
| `value_format` type | `gts.frontx.dashboard.widget.value_format.v1~`: `value_type` (`number`, `percent`, `duration`, `currency`), `unit?` and `compound?` (duration only), `currency?` (currency only, ISO 4217), `decimals?` or `max_decimals?` (not both, and neither with `compound` true), `unit_label?` (number only), closed. Referenced by `data_widget` and the `render_widget` payload; never registered as an instance. | The root's bundle. |
| Tones type | `gts.frontx.dashboard.widget.tones.v1~`: a status value (1 to 64 characters) to a tone, one of `neutral`, `success`, `warning`, `danger`, `info`, closed; a status with no tone draws `neutral`. Referenced by the `ranked_list_card` render's `status_tones` and the `grid` render's badge column `tones`; never registered as an instance. | The root's bundle. |
| Widget base | Abstract `…widget.widget.v1~`: `id`, `title?`, `description?` (a line under the title, or a badge beside the cell's actions with the layout's `description_display` `badge`), `render` (of the render base). Trait schema `entry`. | The root's bundle. |
| Data widget | Abstract `…widget.widget.v1~…widget.data_widget.v1~`. Required `data` (the binding), optional `value_format` (of the value_format type), optional `empty_text` (1 to 160 characters, the text of the widget's empty state), trait schema `data_type`. | The root's bundle. |
| Widget type | A closed derived type, e.g. `…data_widget.v1~…widget.pie_chart.v1~`. Closes `render` with its own render type by `$ref`, which the root reads as the widget's render type, sets traits. | The GTS file. |
| Widget instance | Embedded in a cell, id `<widget type>~<uuid>`. Registered on its own. | The dashboard author. |
| Binding | A `oneOf` of three closed forms (own, shared, static), each with `unevaluatedProperties: false`. A closed sub-schema of `data_widget`, not a GTS type. | The root's bundle. |
| Widget data type | Abstract `…widget_data.widget_data.v1~` plus one closed derived type per widget type. | Base: bundle. Derived: GTS file. |
| MFE entry | A plain FrontX instance of `…mfe.entry.v1~…mfe.entry_mf.v1~`, no derived type, no extra field. | Authored in the `mfe.json` of its widget bundle (`widgets/bundles/<widget_type>/mfe.json`) and completed by the FrontX manifest pipeline when the bundle is built. Carried at runtime by the served GTS file: the catalog's 15 entries and any entry a product adds or changes. |
| Widget extension | Generated per cell/larger view, an instance of the `widgets` domain's extension type `gts.frontx.mfes.ext.extension.v1~frontx.dashboard.mfe.widget_ext.v1~`. That type is the domain's `extensionsTypeId` and fixes `domain`. | Generated by the root. |

**Where entries and manifests travel.** One rule holds for every entry. Each widget type ships as its own widget bundle, a Module Federation remote with one manifest and one entry (§3.3 Widget bundles). The bundle's `mfe.json` is the authoring input for that manifest and entry, and its `schemas` declare the bundle's widget, render and data types; the FrontX manifest pipeline completes it when the bundle is built, and the build writes the completed pair, with those types, as the bundle's part of the served file (`widget.gts.json`). The types travel in each bundle's part, declared in its `mfe.json`; the served GTS file carries them with the manifest and entry of every bundle, the entry and manifest of any widget a product adds or changes (§5.2), and the dashboards. The root registers them from the served file. A product points a catalog widget type at another entry by changing the type's `entry` trait in the `schemas` of a bundle's `mfe.json`: in that bundle's own `mfe.json` in its copy of the template, with that bundle's part rebuilt, or in a bundle of its own, with the template's bundle for the type off its widget list and the product's `schemas` carrying the re-pointed widget type with the catalog render and data types unchanged, since a part may not replace a type another part brought. The first is a change in the product's copy of the template; the second needs no template change.

**Schema locations.** Full schemas live in the FEATURE docs under `template-dashboard/architecture/features/`: `feature-widget-contract` holds the base, action, extension, domain, and shared-property schemas, and `feature-widget-catalog` holds the widget, render and data type schemas. The served GTS file's name and envelope are tracked as an open item in §4.4.

The bundle also carries the render base, the value_format type, the request type, the `render_widget` action type `gts.frontx.mfes.comm.action.v1~frontx.dashboard.mfe.render_widget.v1~`, the `widgets` domain instance `gts.frontx.mfes.ext.domain.v1~frontx.dashboard.mfe.widgets.v1` and its extension type. The domain shares the FrontX theme and language properties, `gts.frontx.mfes.comm.shared_property.v1~frontx.mfes.comm.theme.v1~` and `…~frontx.mfes.comm.language.v1~`; the template refers to their ids, and because FrontX does not define their types yet, the root registers a minimal schema for each (a non-empty string `value`) only when the type store has none, so a host without a FrontX shell can register the domain and the entries. It shares two template properties of its own beside them: the overlay container `gts.frontx.mfes.comm.shared_property.v1~frontx.dashboard.mfe.overlay_container.v1~`, and the widget texts `gts.frontx.mfes.comm.shared_property.v1~frontx.dashboard.mfe.widget_texts.v1~`, the product's words for the widgets by language tag, which the root publishes as a holder the store does not walk (the table carries the product's functions, which a walk and a copy would break); the root publishes its own checked copy, frozen at every depth together with the holder, so a widget bundle cannot write into the table and change the words of another widget of the root, and the object the product gave stays open. Both have an open `value`, and no entry requires either.

**GTS rules.** GTS v0.17; 2020-12 dialect; `$id` of `gts://<type id>`; derived types use `allOf` with `$ref`. Combined anonymous ids with lowercase UUIDs; no separate `type` field; embedded instances carry no `$schema`; no GTS ids as object keys; every id starts at `v1` and is frozen from the first non-alpha release; an incompatible change after the freeze ships as a new version. Embedded `id` fields use literal base operands, never `/$id` (it resolves to the type being validated). Open bases (`x-gts-abstract: true`, and the open render base), closed leaves (`unevaluatedProperties: false`); a widget type closes `render` with its own render type, derived from the render base, as it names its own data type. Traits: `entry` on the widget base, by `x-gts-instance-ref`, `data_type` on `data_widget` (`x-gts-type-ref`); neither trait schema is closed; values in `x-gts-traits` on the concrete type; the spec combines along the chain, merges root to leaf (RFC 7396), fills defaults; FrontX exposes no traits API, so the root resolves effective traits in its own code. `default` documents a default and fills nothing; the widget applies its `render` defaults itself. The data-widget binding is a `oneOf` of three closed forms (own, shared, static). The dashboard has an optional `requests` object for named shared requests. Embedded instances are not validated against their own type by the spec or gts-ts, so the root registers each embedded widget instance, each stamped render instance and each stamped data instance on its own. Bundle-schema guard: a served type whose id equals a bundle base is rejected before anything registers (dashboard-level failure). FrontX state, as pinned (gts-plugin 0.6.1, which pins gts-ts 0.11.2): the GTS v0.17 reference keywords are in place, and FrontX's own schemas use them (`x-gts-instance-ref`, `x-gts-type-ref`); type definitions for the theme and language shared properties, which FrontX refers to by id but does not define, are still a FrontX prerequisite. gts-plugin validates with reference lookup on, which the bundle schema tests show: a widget instance whose type's `entry` names an unregistered entry is rejected at its own registration, and a dashboard is rejected at the `id` of an embedded widget that is not registered (`/layout/cells/N/widget/id`), a path the layout checks do not count as a cell failure. So the root registers each embedded widget before the dashboard, and registers a stand-in in place of each widget that fails its own registration; §3.6 step 4 states the order and ADR-0003 the reasons. The theme and language shared-property types, which FrontX refers to by id but does not define, are registered by the root where the type store has none, so a host without a FrontX shell can register the `widgets` domain and the widget entries. Each dashboard root keeps its own type store (an isolated gts-plugin copy), so the bundle, served and stamped registrations of one root never meet a host's or another root's.

**UUIDv5 namespace constant.** The template uses one fixed UUIDv5 namespace constant, `b3f7a1c2-4d6e-4f8a-9c1b-3e5d7f9a2b04`, the template's own, for extension ids, stamped data ids and stamped render ids. The name parts are joined with `|`, in UTF-8, with ids in lowercase: an extension id is `UUIDv5(namespace, widget id | role | entry id)`, a stamped data id is `UUIDv5(namespace, widget id | role)` and a stamped render id is `UUIDv5(namespace, widget id | role | render)`, each after its type. Ids are never persisted.

**API stability classification.** This design uses one stability vocabulary with three classes:

| Classification | Contracts | Policy |
|---|---|---|
| Experimental (stable from the first non-alpha release) | the `gts.frontx.dashboard.*` types, including the widget types, the render types, the data types, the render base, the value_format type, the request type, the `render_widget` action type, the `widgets` domain and its extension type; the identifiers of the entries | `v1` from the start; changes during alpha are listed in the release notes; frozen from the first non-alpha release; incompatible changes then ship as a new version |
| Internal | the id derivation of generated extensions, the GTS file loader, the diagnostics | may change in any release; coordinated inside the owning package |
| Product-supplied implementation | the product's `DashboardHost`; the entry changes in that bundle's `mfe.json` in the product's copy of the template, or in a bundle of its own | added without changing the template's engine; during alpha, changes are listed in the release notes, and from the first non-alpha release breaking changes are controlled and announced |

**Versions after the freeze.** In GTS a new version is a new type id, such as `…pie_chart.v2~`. It is registered next to the old one, and both stay usable:

- **Coexistence.** The served file may hold several versions of a widget type or data type at once. Each widget instance names its version in its own id, so dashboards that use `v1` and `v2` render side by side.
- **Unknown version.** A widget instance whose type is not registered fails its own registration, so only its cell or larger view fails. A dashboard whose dashboard type is not registered fails at dashboard level.
- **The root's own types.** Each root release supports the versions of the bundle types it ships: the bases, the binding, the render base, the value_format type, the request type, `render_widget`, the `widgets` domain and its extension type. An entry that declares another version of `render_widget` is not admitted, so its cell fails.
- **Migration.** Existing dashboards keep their `v1` ids until their author changes them. A product takes a new template release by merging it into its copy (ADR-0010). The new types come with the bundles' `mfe.json` and their parts; the product keeps the old bundles' parts on its list while a dashboard uses the old types. The release notes list every new version.

### 3.2 Component Model

**Packages.** The template has two code packages (ADR-0010). Their names match other things, so this design always says which one it means: the `dashboard` package or the `dashboard` GTS package, and the `widgets` package or the `widgets` domain.

| Code package | Contents | Release unit |
|---|---|---|
| the `dashboard` package | The bundle GTS types; the dashboard root with its binding runner, cell frame, larger-view overlay and trait helper; the served GTS file | Ships inside the product's build |
| the `widgets` package | The code of the 15 widget MFEs and one widget bundle per type (`bundles/<widget_type>`: its `mfe.json` and the lifecycle it exposes), built by `build-bundles.mjs` into one Module Federation remote per type with its part of the served file | One release unit for the code; each widget bundle deploys and rolls back on its own |

The dependency runs one way: the `widgets` package imports only identifiers from the `dashboard` package, and the root reaches widgets only at run time.

The **trait helper** belongs to the root. Its input is a widget type id (a type chain). Its output is the effective traits: the trait values merged root to leaf, with defaults filled. Its algorithm is `cpt-frontx-dashboard-algo-widget-contract-effective-traits` in the widget contract FEATURE.

**Wiring.** The root gets each collaborator from one place. Tests replace only the parts named as test seams.

| Collaborator | Default | Test seam |
|---|---|---|
| Container, dashboard id, theme and language | The host, through the host interface (§3.3) | The test supplies them |
| Registry | The registry the root builds when it is created; every root has its own | Each test file creates a new root, which builds a new registry (§4.3) |
| Type system | The isolated FrontX gts-plugin copy the root creates for its registry | Each test file gets a new type store (§4.3) |
| Requests | The `DashboardHost` the product passes to the root (§3.3): `fetchHost` over the product's same-origin API, or the product's own answers | The test stub API (§4.3) |
| Served GTS file and MFE builds | Served by the product (§3.5) | Served by the test stub API |
| Request timeout (30000 ms) and response-size cap (1 MiB) | Named constants of the binding runner | Tests read them and never change them; timeout tests use a fake clock |
| CEL library | The pinned library behind the runner's internal interface | Golden tests run through the same interface |

#### Dashboard root

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-component-dashboard-root`

##### Why this component exists

It renders a dashboard from its JSON and owns the runtime: the `widgets` domain, the binding runner, the cell frame, the larger-view overlay, and failure attribution.

##### Responsibility scope

Register the bundle; register the `widgets` domain; load the served GTS file; register the dashboard instance and each embedded widget instance on its own; run the layout checks; for each cell, generate an extension, mount it, run the binding, stamp and register the result, send `render_widget`; own the larger-view overlay and its accessibility; publish theme and language; publish the product's widget texts, the `widgetTexts` option of the root and every `publishWidgetTexts()` call on it; drop late results for unmounted extensions.

##### Responsibility boundaries

It does not author dashboards, does not sign in, does not carry credentials, and does not call third parties. Widgets make no requests.

##### Related components (by ID)

- `cpt-frontx-dashboard-component-binding-runner` — owns.
- `cpt-frontx-dashboard-component-widget-catalog` — renders types from.

#### Binding runner

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-component-binding-runner`

##### Why this component exists

The product writes no data code; the runner turns a binding into validated widget data.

##### Responsibility scope

Run each binding by its form. Own: send the request and evaluate the transform on `response`; shared: start the shared request if not running, evaluate the transform on `response` and `params` when it answers; static: evaluate the transform on `params` at once, with no loader. Hand every request to the host (§3.3 Host interface), which answers it; `fetchHost` sends it over the page's own origin. Build each request that names variables from the values the host gives (ADR-0011, Variables from the host): `GET` keys go into the query, `POST` keys into the body, before the same-origin check. Send each shared request once per dashboard load and per built request (method, built path, built body), hold the response until teardown, and run every dependent transform on it. When the host changes a variable's value, re-run only the cells and open larger views whose own or shared request names it, keeping their extensions mounted; each run holds a token, and an answer for an older value is dropped. Enforce the same-origin check (§2.2) and GET/POST, with a timeout of 30000 ms; cap the response size at 1 MiB (§3.5); stamp the result with `<data type>~<UUIDv5(namespace, widget id | role)>` and register it, which validates it. Wrap the CEL library behind a small internal interface (parse, check, evaluate, convert to JSON).

##### Responsibility boundaries

It does not render, does not mount extensions, and does not expose the host, network, or shared state to the transform.

##### Related components (by ID)

- `cpt-frontx-dashboard-component-dashboard-root` — called by.

#### Widget catalog

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-component-widget-catalog`

##### Why this component exists

The 15 widget types and their entries, with data types for the 14 data widget types, shipped ready to use.

##### Responsibility scope

The template's own widget types, data types, and MFE entries; the catalog widgets' libraries (the ui-kit chart component with Recharts, the ui-kit DataGrid, markdown-it); chart colours from ui-kit tokens; the grid's table semantics with `aria-sort`; markdown safety.

##### Responsibility boundaries

It does not run bindings, does not own the cell frame, and does not define new types at runtime.

##### Related components (by ID)

- `cpt-frontx-dashboard-component-dashboard-root` — rendered by.

### 3.3 API Contracts

The template exposes one public surface, the dashboard and widget contract (`cpt-frontx-dashboard-interface-contract`), and two actions: `render_widget`, from the root to a widget, and `pick_mark`, from a widget to the host. The root also sends itself an internal `chain_failed` fallback to name a chain that failed, which is not part of the public contract. The binding is the data contract a dashboard author writes; the `render_widget` action is the runtime contract between the root and a widget. The template also requires one interface from the host: the host interface below.

#### Binding

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-interface-binding`

**Direction**: written by a dashboard author, run by the dashboard root.

**Protocol/Format**: JSON, part of the dashboard instance. The `data_widget` schema in the widget contract FEATURE (`cpt-frontx-dashboard-dod-widget-contract-data-widget`) is the normative definition of the binding. The dashboard type in the dashboard model FEATURE defines the `requests` object. On any difference, those schemas govern; ADR-0011 records the rationale. In short, a data widget's `data` has one of three forms:

- **own:** `{request, transform}` — the transform's single variable is `response`, the parsed JSON body.
- **shared:** `{source, params?, transform}` — `source` names a request in the dashboard's `requests` object; the transform's variables are `response` (the shared response) and `params`.
- **static:** `{params?, transform}` — the transform's single variable is `params`; no request is sent.

Binding `params` is the transform's input values; it is unrelated to the widget's `render` field.

JSON numbers arrive as CEL `double`, and a missing field is an error unless the transform tests it with `has()`.

The transform's result goes back to JSON by the CEL JSON mapping: an `int` or a `uint` becomes a number, a timestamp its RFC 3339 text at millisecond precision (a finer fraction is cut), a duration its seconds text: the seconds with the fraction, the fraction's trailing zeros stripped (`90s`, `1.5s`), bytes their base64 text. An integer that a JSON number cannot hold exactly (beyond ±9007199254740991) and a value with no JSON form (a type such as `int`) fail the transform, so the cell shows its cannot-be-shown state; no integer is rounded or dropped.

**Variables a transform can see.** The runner wraps `@marcbachmann/cel-js`, pinned, behind a small internal interface (parse, check, evaluate, convert to JSON). It uses `homogeneousAggregateLiterals: false` and `unlistedVariablesAreDyn: true`. `env.check()` and its caret errors give authors feedback before anything runs. The runner enforces the declared variables at evaluation:

- The evaluation context holds only the form's variables: `response`, `params`, or both. Nothing else from the root, the host, the network or shared state is in it.
- `unlistedVariablesAreDyn: true` only lets `check()` type an unknown name as dynamic; it never gives that name a value. So an undeclared identifier fails evaluation with an unknown-variable error, and the cell shows its cannot-be-shown state.
- A golden test confirms that a transform using an undeclared identifier fails before any data reaches the widget.

#### render_widget action

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-interface-render-widget`

**Direction**: sent by the dashboard root to a widget extension.

**Protocol/Format**: one FrontX action, `render_widget {render, role, title?, value_format?, empty_text?, data?}`. The widget renders it, including its own empty state, and nothing more. The payload carries the stamped render instance (the widget instance's `render` with the `id` the root stamps, which the widget receives and ignores), the role the widget plays in its cell (`cell` or `larger_view`, always sent) and, for a data widget, its `value_format`, its `empty_text` as written in the served file, and the stamped data instance; all are validated before it is sent, the widget instance against its own type, the render against the widget type's render type and the data against its data type. The action schema itself types `render` as the render base (an object whose `id` names a registered render instance; that it is the widget type's own render type rests on the root's registration) and `value_format` as the closed value_format type. The widget gets no widget id and no binding; it gets the title only to name itself for assistive technology (the root still draws the title in the cell frame). The root sends it once `mount_ext` has finished and the data is valid; a `markdown_card` cell gets `render_widget {render, role, title?}` at once, with no loader.

#### Host interface

- [ ] `p2` - **ID**: `cpt-frontx-dashboard-interface-host`

- **Contracts**: `cpt-frontx-dashboard-contract-host`
- **Direction**: required from the host application, used by the dashboard root.
- **Stability**: experimental, under the same policy as the `gts.frontx.dashboard.*` types (§3.1).

The host gives the root four inputs: a container, a dashboard id, a theme value and a language value. The form depends on the hosting form. Everything after start is the same in both forms.

| | MFE (screen extension) | Single-page application |
|---|---|---|
| **Root** | The FrontX MFE entry of a screen extension that the host registers in its screen domain. | Code copied into the application: a `DashboardRoot` object the application creates, once per dashboard area, refreshes with `refresh()` when the definitions change and releases with `dispose()`, gives the widgets their words with the optional `widgetTexts` option and `publishWidgetTexts()` (below), and the React component `<Dashboard root dashboardId theme language />`, with the optional `variables`, the variable values the host owns, the optional `overlayContainer`, the element the larger-view overlay mounts in, the optional `onFailure`, which the dashboard calls with a report of each failure the viewer sees, and the optional `cellActions`, the host's own actions on a cell and its larger view (all below). |
| **Start** | FrontX mounts the screen extension. The entry's `mount` gets the container that the screen domain's mount strategy creates. | The application's code starts the root with a container element of its own. |
| **Dashboard id** | Comes from the screen extension's route. | Passed by the application, for example from its route. |
| **Theme and language** | The screen domain's FrontX theme and language shared properties. The root reads them through its bridge on mount and on each change. | Passed by the application on start and on each change. |
| **Change of dashboard id** | A route change gives the root a new id. The root starts a new load, which supersedes any load in progress. | The application passes the new id, with the same result. |
| **Change of theme or language** | The root republishes the new value on the `widgets` domain (§3.6 step 3). | The same. |
| **Stop** | FrontX unmounts the screen extension. The root runs teardown (§3.6 step 7) and keeps its own registry. | The application stops the root when the dashboard area leaves the page. The root runs teardown (§3.6 step 7) and keeps its own registry. |
| **Registry** | The registry the root builds when it is created. | The same: the root builds its own registry in both forms, and the application passes no registry. |

**Variables from the host.** The host owns the variables; a dashboard declares none. The host passes `variables`, a record of name to a string, a finite number or a boolean, and draws its own control outside the dashboard; the root draws none. A request that names a variable the host does not give, whose value is of another kind, or whose value cannot be read (a getter or a Proxy that throws), fails its cell with a developer-log line that names the variable and not the value; the other cells show. The default host quotes a request path without its query in its failures, so no failure line carries a value. A change of a value re-runs only the cells whose request names it; a new object with the same values re-runs nothing.

**Overlay container from the host.** In the single-page form the larger-view overlay mounts inside the root's own container unless the host passes `overlayContainer`, an element the overlay mounts in instead. A host whose page content sits in its own stacking context under a fixed part of its page, such as a sidebar, passes `document.body`, so that part does not cover the overlay. Outside the root's container the overlay takes its kit theme scope and `lang` from that element and its ancestors, so the host keeps them there. The root shares the same element with the widgets through the `widgets` domain's overlay container property, the way it shares the theme and the language, in a holder the type store does not walk (an element a page framework rendered leads the store's walk into the framework's whole tree), and each widget opens its own kit overlays there, in a shadow root of their own whose stylesheets follow the widget's own while the widget is mounted, with its theme scope and its language (widget contract FEATURE, shared properties). The copies do not hold the rules a script adds to a `<style>` or `<link>` sheet with `insertRule`, a later change of the widget root's `adoptedStyleSheets` list does not reach the layer, and a sheet moved to another place among the others keeps its old place there. With several views on one root the widgets of all of them use the element published last among the views still shown, and each view's own larger view uses its own.

**Failure reports to the host.** `<Dashboard>` takes the optional `onFailure`, a `<Dashboard>` prop like the other per-view inputs, not a `DashboardRoot` option: the root runs a cell only for a view, and the outcome of a dashboard load reaches only the view. The view calls it once each time a cell or an open larger view turns cannot-be-shown, and once each time a load of the dashboard fails or the loaded dashboard fails a layout check, after that state is on screen and never during a render. The report (`FailureReport`) is `{scope: 'cell', kind, dashboardId, widgetId, widgetType, role, source?, retryable, message}` or `{scope: 'dashboard', kind, dashboardId, message}`. The kind is the step that failed, carried by the failure where the root raises it: for a cell `definition` (the widget's own registration, its traits, data type or render type, or its render), `mount` (the generated extension, or `mount_ext` and its timeout, a widget bundle that does not load included), `request` (a data request that left the root and failed, the only kind that offers a retry), `request_refused` (a request the root refused to build or send), `transform`, `data` (a result that is not an object, carries a GTS identity field or fails its data type), `render_widget`, or `unknown` (a defect of the root); for a dashboard `start` (the registry rejected the `widgets` domain), `file`, `dashboard` (no dashboard of that id, one that fails its type, or one that fails a layout check) or `unknown`. Every field but `message` carries no answer data; those fields are ids and names from the served file, not escaped. `message` is the console line after `[dashboard] `, escaped, on one line: the root puts no variable value in its own words, but the line quotes the host's own error text, CEL error text, the type store's validation text and a widget bundle's own error text (cut to its first two lines), any of which can carry answer data, so it is for the host's own logs or to scrub before a third-party tracker. A root disposed before or during a load or a cell's run reports nothing: that is the host's own teardown. A widget's own cannot-be-shown state, which the root cannot see, and a failed `refresh`, whose outcome its caller gets, are not reported. A call that throws, or returns a promise that rejects, writes one console line and changes nothing else, and the view reads the newest function on each call, so a new function on every render re-runs no cell.

**Widget texts from the host.** The root takes the optional `widgetTexts` table when it is created, and `publishWidgetTexts(table)` publishes a table at any time, in place of the one before; `{}` takes the replacements away. The root checks the table and publishes its own frozen copy on the `widgets` domain, and holds it until the next publication or `dispose()`; every widget of the root resolves its words from it (§3.6 step 3, §3.7). A root without a table publishes none, and every widget speaks the words it ships.

**Actions from the host.** `<Dashboard>` takes the optional `cellActions(target)`, a `<Dashboard>` prop like `onFailure` and for the same reasons, which returns a list of plain action objects `{id, label, icon?, onSelect}` (`CellAction`) for one framed cell or one open larger view; the target is `{dashboardId, widgetId, role, state}` (`CellActionTarget`), where `widgetId` is the cell's `widget` or its `larger_view` and `state` is `loading`, `shown` or `cannot-be-shown` (a widget still laid out under its loader is `loading`), so the host decides per state whether an action shows. The frame draws the list itself, as ghost kit buttons, so the header keeps one look, one focus order and one naming rule: before the larger-view button in the cell header (after a description badge), and under the title in the open larger view's header. An action with an `icon` shows the icon only and its `label` is its accessible name; a text action shows its `label`, cut with an ellipsis in a header too narrow for it. Every action shows its `label` as a kit tooltip on hover and on keyboard focus, opened where the larger view opens, and the frame's own larger-view button has the same tooltip. The view asks on each render of a framed cell, and of a larger view only while it is open; a frameless cell has no header and asks nothing. The function should have no side effects. The list and each item's fields are read once inside a guard and only those copies are checked and drawn: a value that is not a list, or a list that cannot be read, draws nothing, and an item that cannot be read, without a string `id`, with an `id` already in the list, without a non-blank `label`, without an `onSelect` function or with an `icon` that is neither an icon (a non-empty string, a number, an element or a non-empty list of those) nor no icon (a boolean, null, undefined or an empty string) is skipped; each cell or larger view writes one console line for its problems, and again only when they change. A `cellActions` that throws writes one such line, and its slot draws no host action. An `onSelect` that throws, or returns a promise that rejects, writes one console line each time it runs, and the buttons stay. An icon whose component throws as it renders writes one console line of the dashboard and its slot draws no host action until its list of ids changes; React also reports that error through the host root's `onCaughtError`, whose default writes the raw error to the console in development and in production, so a host that wants the dashboard's line alone sets its own `onCaughtError` on its root. Every other cell keeps working, and an open larger view stays open. In a narrow header the badge gives way first, then the buttons wrap, and in a card narrower than about 18 rem the actions take a row of their own under the title (frame FEATURE).

The host and the product also provide what the rest of the design needs: the answers to the root's requests (below), the served GTS file and the widget bundles its entries name (§3.5), and one root per registry (§2.2). The exact route shape that carries the dashboard id in the MFE form is open (§4.4).

**Requests the host answers.** The root never reaches the network on its own. It sends the host two kinds of request through a `DashboardHost` object the product passes when it creates the root:

- the dashboard request, `loadFile`: answer with the served GTS file, or with the file in parts (a list: the base file first, then one part per widget bundle);
- the data request, `request({method, path, body?})`: answer with the parsed JSON body for that request of a binding. The root has already built it from the host's variable values: the host gets no `variables` field.

The root checks the method and the same-origin path (§2.2) before it hands a request over, and waits at most 30000 ms for any answer; a rejection or a late answer is a failed request (§3.5). The template ships two implementations. `fetchHost({fileUrl})` is the template's plain implementation over `fetch`: the served file from the `fileUrl` the product passes, and every data request over the page's own origin with every check of §3.5 (the same-origin path, status, redirect, JSON, the 1 MiB cap); the served file gets the status and JSON checks only, with no same-origin or redirect check and no size cap (§3.5 Served GTS file). `createMockHost()` (the package's `mock` subpath, which the package root does not re-export, so a product bundle carries no fixtures) answers from fixtures after a delay, so the template runs with no backend. A product whose API needs its own client, headers or session answers the requests with its own code; the dashboards and widgets do not change.

**Widget bundles.** The host app does not contain the widgets. Each widget type is its own Module Federation remote, built the way the FrontX MFE template builds its MFEs (the `vitePluginMfeGts` build plugin of `@gears-frontx/vite-plugin-mfe-gts`, which owns Module Federation and the FrontX manifest pipeline): one bundle per widget type, so a single type is built, published, fixed and rolled back without touching the others. The root's registry loads every widget entry with the FrontX MF handler of `@gears-frontx/mfes`: the manifest the entry names (a registered manifest, by id) gives the bundle's address (`metaData.publicPath`) and its shared units (the manifest's `units`, each with its `contentHash`, named by its `lists`), and each generated extension gets its own evaluation of the bundle and of its shared dependencies, so per-instance isolation (§2.1) holds for module state as well. The FrontX MF handler caches loads for the page's life by the key it is given; the root passes the generated extension id scoped to the root, so two roots that show the same widget instance get separate evaluations, and a root that shows a widget again reuses its own. The bundle carries its own CSS and the kit tokens, which go into the widget's shadow root; the widget does not depend on the host page's styles. A bundle that fails to load, answers 404 or throws while it evaluates fails only the cells of that entry, at mount.

A product adds a widget type, or ships a fix of one, by publishing its bundle and listing the bundle's part in the served file; the host app is not rebuilt or redeployed, and the change shows on the next page load. The template keeps the parts apart from the rest of the served file: the build writes `dist/<widget_type>/widget.gts.json` for each bundle and `dist/widgets.json`, the served widget list of the part addresses. `loadWidgetParts(listUrl)` reads a served widget list and its parts in the browser; `fetchHost({ fileUrl, widgetList })` and `createMockHost({ widgetList })` answer `loadFile` with the served file followed by those parts, so the dev host loads every widget over the network from the list it serves. The root registers the base file, then each part on its own (§3.6 step 4). A part that cannot be read, or does not answer within 10000 ms of its own, is left out, and so is a part the registry rejects or that clashes with what the base file or an earlier part brought (§3.6 step 4): only the cells whose widget type, a type it extends, its render type or its data type came only with that part, or whose widget type names an entry it failed to bring, fail, and its dashboards never load. A product that serves one joined file (`composeServedFile` joins parts) keeps working, and one rejected item of that file fails every dashboard in it.

React and react-dom are shared dependencies of every bundle, and recharts of the bundles that draw with it (`metric_card`, `cartesian_chart`, `pie_chart`): a bundle delivers them as shared units through its entry's fetch list (each shared package's runtime dependencies with it), and the FrontX MF handler fetches a unit once for every bundle whose manifest declares the same `contentHash`, which it trusts as the sharing key. The kit is not shared: each bundle carries the kit components it uses, with the CSS their module imports bring, which the build lists for the widget's shadow root. `WIDGET_ENTRIES` and `IN_BUNDLE_PARTS` (the `testing` export of the `widgets` package) are a test path only: they let the root mount the catalog widgets from the product's bundle in jsdom, where no bundle server exists, with the widgets' CSS left outside their shadow roots.

### 3.4 Internal Dependencies

| Dependency Module | Interface Used | Purpose |
|---|---|---|
| FrontX | FrontX packages (pinned) | MFE packaging, domains, actions, shared properties, gts-plugin |
| `@gears-frontx/ui-kit` | Shared dependency | Tokens and components, light/dark scopes |
| `@marcbachmann/cel-js` | Internal interface (parse/check/eval/toJSON) | The transform language |
| Recharts (pinned to the version ui-kit pins) | Shared dependency | `cartesian_chart` and `pie_chart`, composed inside the ui-kit chart component (ADR-0004) |
| lucide-react (ISC, pinned to the version ui-kit pins) | Shared dependency | Icons in the cell frame, the chart actions and the grid |
| ui-kit `DataGrid` | Part of `@gears-frontx/ui-kit` | The grid widget type and the chart data view (ADR-0005) |
| markdown-it (MIT) | Shared dependency | `markdown_card`: CommonMark, raw HTML off, link validation hook (ADR-0009) |
| GTS v0.17 | gts-ts via FrontX gts-plugin | Types, validation, registration (ADR-0003) |

Dependency rules: no circular build-time dependencies — the `widgets` package imports only identifiers from the `dashboard` package, and the root reaches widgets only at run time; only the binding runner talks to the product API; widgets never make requests; no host or shell template dependency.

### 3.5 External Dependencies

#### Product API

| Dependency Module | Interface Used | Purpose |
|---|---|---|
| Product API | Same-origin HTTP, `GET`/`POST` | Answers the requests a binding makes |

The product owns authentication, authorization, errors and access for every request. The template carries no credentials. Requests go to same-origin absolute paths only; the root rejects any other target before sending (§2.2).

**Request form.** A `GET` carries its query string in `path`. A `POST` sends its `body` as JSON. The root adds no credentials or headers of its own; the product's host adds what its API needs.

**Success and failure.** A request succeeds when it answers with a 2xx status from the page's origin and a body that is valid JSON of at most 1 MiB (1,048,576 bytes, decoded). Any of these is a failed request:

- a network error;
- no complete answer within 30000 ms, counted from sending the request to the last byte of the body;
- a status outside 2xx, including 401 and 403;
- a redirect answer, which the request does not follow, or an answer from another origin;
- a body that is not valid JSON, including an empty body;
- a body over 1 MiB, counted after decoding.

A failed request fails its cell; a failed shared request fails every dependent cell. There is no automatic retry and no circuit breaker; a retry the viewer starts from the cell's retry button is allowed. The product's API owns errors, throttling and access.

The root keeps no cache of its own; a host that answers from a cache decides that itself. Named shared requests are the root's way to share one answer between cells; with variables, the root holds one answer per built shared request, so going back to a value seen before sends nothing for a shared request.

#### Served GTS file

This realizes the PRD's runtime-loaded JSON contract (`cpt-frontx-dashboard-contract-runtime-loaded-json`).

| Dependency Module | Interface Used | Purpose |
|---|---|---|
| Served GTS file | A JSON file of GTS types and instances, the host's answer to the root's dashboard request (§3.3) | The only runtime source of widget types, data types, entries, manifests and dashboards in v1; a type registry replaces it in the next version |

- **Location.** The template ships the file in the `dashboard` package and the product serves it. The root never learns a location: it sends the dashboard request, `loadFile`, and the host answers with the file, or with the file followed by the parts of the served widget list (§3.3). With `fetchHost` the file comes from the `fileUrl` the product passes, and the parts from the addresses of the `widgetList` it passes; when the file at `fileUrl` is already a list of files, the parts follow its last one.
- **Fetch rules.** The root fetches the file once per root and keeps it for every dashboard it loads; a fetch that failed is tried again on the next load. With `fetchHost` it is one `GET` of `fileUrl`, with the same 30000 ms timeout as a binding request and no retry. The root adds no credentials or headers of its own. Of the checks of §3.5 the file gets the 2xx status and the valid-JSON ones; there is no same-origin or redirect check and no size cap: the file is trusted, product-controlled input, and its location and size are the product's concern. The served widget list and its parts follow the same rules, and each part has a timeout of its own (10000 ms).
- **Caching.** The template adds no cache of its own; HTTP caching follows the headers the product's server sends. A return to the dashboard already loaded reuses what is registered and does not fetch the file again. A type id that is already registered keeps its first content, so a changed type shows on the next page load.
- **Selecting the dashboard.** The root looks for the dashboard instance whose `id` equals the requested dashboard id. No match is a dashboard-level failure, with a diagnostic naming the id.
- **Failure.** A fetch that fails or times out, a type of the base file whose id equals a bundle base, or any registry rejection of a type, manifest or entry of the base file (the whole file when it is served joined) is a dashboard-level failure: the dashboard can't be shown. A widget part with a type id that equals a bundle base, or that the registry rejects, is left out with one diagnostic, and only the cells whose widget type, a type it extends, its render type or its data type came only with that part, or whose widget type names an entry it failed to bring, fail (§3.6 step 4).
- **Who can read it.** In v1 the file reaches every viewer who can load the application. Dashboard visibility is the product's job: it serves a per-viewer file, or keeps restricted dashboards out of the file.

#### Widget bundles

| Dependency Module | Interface Used | Purpose |
|---|---|---|
| Widget bundles | Module Federation remotes loaded by the FrontX MF handler from the `publicPath` of each manifest in the served file (§3.3 Widget bundles) | The code of every widget type, catalog or product |

- **Origin.** A bundle loads only from an allowed origin: the page's own origin by default. A product that serves bundles from another origin, such as a CDN, lists that origin in `bundleOrigins` when it creates the root (a base address in the list counts as its origin); that server must then allow the page origin to read its files cross-origin (the `Access-Control-Allow-Origin` header for the product's origin) for the chunks and the shared modules, which the handler reads with `fetch`, for every `widget.gts.json` part, and for `widgets.json` when it is served from the CDN: with `WIDGET_BUNDLE_BASE` on the CDN the build writes the absolute CDN address of every part into `widgets.json`, and `loadWidgetParts` reads each address with a cross-origin `fetch`. A part that cannot be read is left out, so the cells of its widget types fail; a `widgets.json` that cannot be read fails the served file and the dashboard. The stylesheets are added as `link` elements and need no CORS. An entry whose manifest points elsewhere fails its cells at mount, with a diagnostic naming the address. The served widget list and the parts are trusted, product-served input like the served file, and follow its fetch rules.
- **Trust.** A bundle is product code that runs in the page: it is trusted as much as the server that serves it. The template adds no integrity check of its own; a product that needs one serves the bundles from its own origin. The origin check covers the addresses a bundle names; the FrontX MF handler follows HTTP redirects when it fetches, so a redirect from an allowed server to another one is not seen. Checking the final address belongs in the FrontX MF handler.
- **Caching.** The template adds no cache of its own. A built bundle names its chunks and shared modules by content hash, so they can be cached for long; the served widget list and the parts change with each publication: these are served so that a page load revalidates them.
- **Failure.** A bundle that does not answer, answers outside 2xx or throws while it evaluates fails only the cells of its entry. The root gives a whole mount, the bundle load and the FrontX MF handler's own retries included, at most 30000 ms before it fails the cell.

#### Host application

| Dependency Module | Interface Used | Purpose |
|---|---|---|
| Host application | The host interface (`cpt-frontx-dashboard-interface-host`, §3.3) | Supplies the container, the dashboard id, and the theme and language values; starts and stops the root |

The template depends on no host or shell template; it names what it needs from the host by role (`cpt-frontx-dashboard-constraint-hosting-agnostic`).

### 3.6 Interactions & Sequences

#### Runtime flow

**ID**: `cpt-frontx-dashboard-seq-runtime-flow`

**Use cases**: `cpt-frontx-dashboard-usecase-view-dashboard`. **Actors**: `cpt-frontx-dashboard-actor-dashboard-viewer`, `cpt-frontx-dashboard-actor-host-application`, `cpt-frontx-dashboard-actor-consuming-backend`.

The runtime FEATURE holds the step-level flows and algorithms: open a dashboard (`cpt-frontx-dashboard-flow-dashboard-runtime-open`), open a larger view (`cpt-frontx-dashboard-flow-dashboard-runtime-larger-view`), switch theme (`cpt-frontx-dashboard-flow-dashboard-runtime-theme`), leave a dashboard (`cpt-frontx-dashboard-flow-dashboard-runtime-leave`), refresh the definitions (`cpt-frontx-dashboard-flow-dashboard-runtime-refresh`), dispose of the root (`cpt-frontx-dashboard-flow-dashboard-runtime-dispose`), and the algorithms they call. This section states who talks to whom, which failure has which scope, and what stays after teardown.

1. **Start.** The host starts the root through the host interface (§3.3) with a container, a dashboard id, and the theme and language values. The root registers its bundle schemas.
2. **Registry and domain.** The root registers the `widgets` domain in its own registry, which it builds when it is created, with the FrontX MFE handler for `entry_mf` entries (`cpt-frontx-dashboard-algo-dashboard-runtime-register-domain`):
   - The application passes no registry: every root builds its own, over its own isolated type store, so several roots on one page each have their own registry and type store.
   - A child cannot register into an ancestor's registry, but FrontX advertises a nested registry's domains and extensions upward.
   - The registry and its registrations survive an unmount.

   The domain uses FrontX's concurrent mount strategy and the declaration of the `widgets` domain instance in the widget contract FEATURE. Every listed action has a handler. If the domain is rejected, the dashboard can't be shown. The domain's container hooks create each extension's container under the domain's one root element. Those hooks and CSS on the containers place the cells and the larger-view overlay; the root never mounts into arbitrary elements.
3. **Theme and language.** The root publishes them as the domain's shared properties on every mount, before any cell mounts, and republishes on change. Widgets read them on mount. A theme change never re-runs a binding or remounts anything (`cpt-frontx-dashboard-algo-dashboard-runtime-publish-theme`). On the same domain the root also publishes the product's widget texts, when the product gave a table (`widgetTexts`) or published one with `publishWidgetTexts()`: a publication replaces the whole table, and every widget resolves its words from the new one, key by key, with no request and no new payload.
4. **Load.** The root loads the served GTS file (§3.5; the type registry in the next version; `cpt-frontx-dashboard-algo-dashboard-runtime-load-file`):
   - It fetches the file. If a type id of the base file equals a bundle base, it rejects the whole file and registers nothing.
   - It registers the file's types, manifests and entries, and keeps its own index. One of the base file's type, manifest, entry or dashboard ids that comes twice with other content rejects the whole file before anything registers; the same content twice, keys in any order, registers. A file served in parts registers the base file first, then each widget part on its own, in list order. The root first checks a part whole, against the store and against what the base file and the registered parts brought, with the records the store holds before the file (the stand-in manifest and entry, and the plugin's lifecycle stages) counted as brought: a part with a type id that equals a bundle base, a type id the store already holds with other content (the store keeps the first definition, so two parts that bring the same data type alike both register, and the later one that brings it otherwise is left out), a manifest, entry or other instance id already brought with other content (the same content is accepted), a dashboard id already served with other content (the same content is accepted here too), or one of its own type, manifest, entry or dashboard ids twice with other content (the same content twice, keys in any order, registers), is left out with one diagnostic naming the part and the reason, and nothing of it registers. A part that passes registers its types, then its manifests and entries; a part with a type, manifest or entry the registry rejects is left out the same way. The type store cannot take back what such a part registered before the failing item: those types and instances stay in the store, so a later part that brings one of those types otherwise is left out too. The root records the manifest and entry ids and the type ids of a left-out part, never an id the base file or a registered part already brought (a later part that registers such an id clears it), and fails a cell by its widget type, a type it extends, its entry, its render type or its data type with that part's line. A part's dashboards join the file's dashboards only when the whole part registered; a left-out part's dashboards never load. A part whose types depend on a part left out registers only when what it needs did register before the failure; otherwise the registry rejects it too.
   - It looks up the dashboard instance whose `id` equals the requested id. It registers each embedded widget instance (`widget` and `larger_view`) on its own first: under reference lookup the dashboard names each embedded widget by its `id`, so that widget has to be registered before the dashboard is. A widget that fails its own registration (its type is not registered, its type's `entry` or `data_type` is dangling, its type's `entry` came with a part left out, its widget type, a type it extends, its render type or its data type came only with a part left out, or its `render` breaks its type) is a failure of its cell or larger view only. In its place the root registers a stand-in: an instance of the bundle's open stand-in type with every field of the failed widget except its `id`. Before any of this, the root reads each embedded widget once, as a JSON copy, and every later step, the cell run included, works on the copy: a widget that throws while it is read (a property getter from an in-code host) fails its cell or larger view with `the widget cannot be read`, and its slot gets a minimal stand-in with an empty render. Last, it registers the dashboard instance with each failed widget replaced by its stand-in, which validates the dashboard; embedded widgets are checked only against the open widget base, so an embedded widget that breaks the base, such as one with no `id`, still fails the dashboard.
   - It runs the layout checks. It collects the shared request names that any cell or larger view references, and marks each cell whose `source` is unknown as failed. A shared request is sent only when at least one cell or larger view names it in `source`.

   **Dashboard-level failures:** the file can't be fetched or times out; a type id of the base file equals a bundle base; one of the base file's type, manifest, entry or dashboard ids comes twice with other content; the registry rejects a type, manifest or entry of the base file; no dashboard in the file matches the requested id; the dashboard instance fails validation, including an embedded widget that breaks the open widget base; a layout check fails. Each shows "This dashboard cannot be shown" and writes a diagnostic, and in the single-page form the view hands the host's `onFailure` a report with the kind of the step that failed (§3.3). One rejected item in the base file, or in a file served joined, fails every dashboard in it; a rejected widget part fails only the cells whose widget type, a type it extends, its render type or its data type came only with that part, or whose widget type names an entry it failed to bring. A widget instance that fails its own registration against the type its `id` names fails only its cell, or only the larger view for a `larger_view` instance (`cpt-frontx-dashboard-algo-dashboard-model-failure-attribution`). A load superseded by a new dashboard id is discarded; the root checks for this after each step that waits.
5. **Each cell, in parallel.** (`cpt-frontx-dashboard-flow-dashboard-runtime-open`, `cpt-frontx-dashboard-algo-dashboard-runtime-run-binding`.)
   - **Traits.** The root resolves the widget type's effective traits with the trait helper (§3.2): it needs the `entry` id for the generated extension and the `data_type` id for stamping. It reads the render type from the `$ref` of the widget type's `render`, the nearest declared along the type chain, at the top level of the type's schema and in its direct `allOf` members, where the one `$ref` decides whatever the order and two different ones fail the cell (the render base when `render` is declared only inline). A `$ref` to a type that is neither the render base nor derived from it (its id does not start with the render base id) is no render type. A trait, a `data_type` or a render type schema it cannot resolve, or a render type that is no render type, fails this cell only, before anything mounts, with a reason that names the type. The root then stamps the widget's `render` with `<render type>~<UUIDv5(namespace, widget id | role | render)>` and registers it. Top-level render fields named `id`, `$id`, `gtsId`, `gtsIid`, `gtsOid`, `gtsI`, `gts_id`, `gts_oid`, `gts_iid` and `$schema` are reserved: the type store reads them as an instance's identity or as a schema marker, so the root refuses a render that carries one. Every other top-level name, `type`, `schema` and `gtsType` among them, reaches the render type, which judges it like any other field. A `render` that carries a reserved field, that throws while the root reads or copies it, or that its render type rejects fails this cell only, before anything mounts; under reference lookup, step 4 has already turned a dangling reference into a failure of this cell.
   - **Mount.** The root registers the cell's generated extension in the `widgets` domain, with the id of §3.1 (a reload reuses it), and mounts it with `mount_ext`. Its container is placed into the cell. Before it counts the cell as a holder of the id, the root waits until the registry finished everything the root began for that id, whichever dashboard of the root began it: the registration another cell began, whether that cell is still there or left meanwhile, and the unregister of a release or a prune. Each writer adds its work to the record of the id, and the look repeats after every turn, so work that joins during the wait is waited for too; an id nothing is busy with waits for nothing. The wait carries one deadline of 30000 ms from the first look; past it the cell shows "This widget cannot be shown" with a diagnostic that earlier work on this extension did not finish. While the cell waits the frame shows a loader, for the own and shared forms and for a static cell too, and that loader stays from the wait until the widget is placed, through the registration and the mount; otherwise the frame shows a loader for the own and shared forms only.
   - **Data.** The root runs the binding by form (§3.3), stamps the result, and registers it, which validates it.
   - **Render.** The root sends `render_widget {render, role, title?, value_format?, empty_text?, data}` once the mount has finished and the data is valid. A `markdown_card` cell has no binding and gets `render_widget {render, role, title?}` at once, with no loader, unless it waited for its extension id: then the loader stays from the wait until the widget is placed. An entry's `mount` resolves only after it has registered its handlers, a FrontX obligation on every entry. The widget's handler resolves as soon as it accepts the payload, before drawing, within the domain's default action timeout of 30000 ms. Starting an action chain returns nothing to wait on, so each `mount_ext` and `render_widget` chain the root sends for a cell carries a fallback that names that chain, and the root learns the outcome from the chain's success or fallback step and acts for the cell that sent it alone; the `unmount_ext` chain has no fallback.
   - **Cell-scope failures:** a dangling trait reference, a failed request (§3.5), a CEL error, a data validation error, a widget instance that fails its own registration against the type its `id` names, a rejected extension registration, a failed mount, a wait for a busy extension id that passed its 30000 ms deadline, or a `render_widget` chain that ends in fallback or times out. Each shows "This widget cannot be shown" in the cell and writes a diagnostic, and in the single-page form the view hands the host's `onFailure` a report with the kind of the step that failed (§3.3). A failed shared request does this in every dependent cell, and the diagnostic names the request. The other cells are unaffected.
   - **Drawing failures.** A widget that fails while drawing shows its own cannot-be-shown state in its area (a widget obligation, §5.2).
   - **Known limit.** A widget that crashes after it has accepted the payload, without showing anything, leaves its cell blank under the cell's title. The root cannot see inside the isolated widget, so it writes no diagnostic. This is an accepted limitation.
6. **Larger view.** The cell frame shows the button only when the cell has `larger_view`. A click opens the overlay inside the root's own container, or in the host's `overlayContainer` (§3.3), then runs step 5 for the `larger_view` widget in the same extension domain, with its own binding (`cpt-frontx-dashboard-flow-dashboard-runtime-larger-view`). Own form: as for a cell. Shared form: evaluate the transform on the held response and the binding's `params`. Static: as for a cell. With the own and static forms the cell and its larger view are independent snapshots; with the shared form both show the same held response. A failure in the larger view fails only the larger view. Closing the overlay unmounts that extension.
7. **Teardown.** (`cpt-frontx-dashboard-flow-dashboard-runtime-leave`.)
   - **On leaving,** the root unmounts every extension, including an open larger view. It drops any result for an extension no longer mounted and never sends to an unmounted extension. It drops the held shared responses.
   - **When another dashboard id begins to load,** the root unregisters the generated extensions of the dashboard it left, except those another running cell or dashboard of the root holds; the new dashboard loads meanwhile, and only a cell that takes a listed id waits until its unregister ended. Each listed id is unregistered on its own, and one whose mount is still in flight is unregistered once that mount ended, within the 30000 ms mount timeout, so its widget unmounts. A load superseded by a new dashboard id discards its shared responses as well.
   - **Refresh.** `refresh()` reads the served file again; each shown `Dashboard` follows the root's `version` through `subscribe` and loads its dashboard again. A dashboard whose definition is unchanged keeps its cells; a changed one runs its cells again: a cell whose generated extension is already registered mounts the code it loaded, which is not loaded again, and a cell with a new generated extension (a new widget, or a widget whose type changed) loads its own copy of the code, even when another cell already loaded that type. The base file registers first on a type store of its own, and a base type defined otherwise than the root's store holds it fails the refresh, since the store keeps the first definition. The whole answer is then dry-run on a type store of its own, before anything reaches the root's store: the refresh is refused when a widget part is left out for one of its types, one that equals a bundle base or one the store holds with other content, whatever else is wrong with the part, and either a type of that clash which a served file held before the run is not brought as held by the answer, or a manifest, entry or dashboard of that part, which the root serves now, would be missing or different (the problem names the type and the part). A type the store holds of its own, a bundle base or one the root or the store registered, needs no part of the answer to bring it, so a clash over one refuses by what the part names alone, and a type an instance brought with its own `$schema` counts like one of a part's types list. A clash over a type that only this answer brings refuses nothing: the root keeps the content that registers first, and a part that brings another one is left out with its dashboards and cells, one shown before included. A new root may show such a cell: it holds none of the types for which this root leaves a part out, so another content of the new type may register first there. Parts are not matched between two answers, so their place and their manifest ids do not matter, and their order changes the verdict only where it decides which of two contents of one id registers; a widget part left out for any other reason does not fail the refresh. A failed refresh keeps the definitions read before drawn. The last of two calls wins.
   - **Dispose.** `dispose()` aborts every request in flight, ends every mount, placement and busy-id wait, unregisters every generated extension, all at once, disposes of the registry and drops the root's listeners, loads and definitions. Later calls refuse with a defined result; a second call returns the first call's promise. The widget code stays in the FrontX MF handler's page-wide module cache until a page reload.
   - **What stays registered.** The served file's types, manifests and entries, the dashboard and widget instances, and the stamped data instances stay registered for the life of the root: the root's type store is its own isolated gts-plugin copy, and FrontX's type store has no call that removes a registered type or instance. Stamped data ids are deterministic, one per widget and role, so the next load of a dashboard replaces their content. The total is bounded by the widgets in the served file. A page reload clears it all, and nothing is persisted. §3.7 lists every runtime holding.

**States and wordings** (default English, localized): "Loading dashboard", "This dashboard cannot be shown", "Loading", "This widget cannot be shown". The widget owns "No data to show". Both states a widget draws itself take their words from the product's widget texts for the host language, with the built-in English behind them. A widget's own cannot-be-shown state uses the cell's default text, "This widget cannot be shown": static, with no error text. Loaders are announced as a status. Empty but valid data shows the widget's empty state, never the cannot-be-shown state.

**Empty text from the dashboard.** A data widget instance may carry `empty_text`, 1 to 160 characters, which the root copies into the payload; the widget shows it in its empty state in place of "No data to show", as written (it does not follow the host language, like a cell title), and its own text when the `empty_text` holds nothing visible (only spaces or invisible characters). A larger view shows its own instance's `empty_text`, never the cell's. A `markdown_card` has no empty state and takes none. A `metric_card` whose render sets `null_value` `dash` shows a null `value` as a hyphen headline with its caption, sparkline and link instead of the empty state; the hyphen is named for assistive technology by the same text.

#### Open a dashboard

**ID**: `cpt-frontx-dashboard-seq-open-dashboard`

**Use cases**: `cpt-frontx-dashboard-usecase-view-dashboard`. **Actors**: `cpt-frontx-dashboard-actor-dashboard-viewer`, `cpt-frontx-dashboard-actor-host-application`.

```mermaid
sequenceDiagram
    actor V as Viewer
    participant R as Dashboard root
    participant F as Served GTS file
    participant W as widgets domain
    participant API as Product API
    V->>R: open dashboard id
    R->>F: fetch + register types/entries
    R->>W: register dashboard + each widget
    opt shared requests exist
        par each shared request (once)
            R->>API: send request
            API-->>R: response (held)
        end
    end
    par each cell
        R->>W: register + mount_ext extension
        alt own binding
            R->>API: send request
            API-->>R: response
            R->>R: CEL(response) + stamp + register
        else shared binding
            R->>R: CEL(response, params) + stamp + register
        else static binding
            R->>R: CEL(params) + stamp + register
        end
        R->>W: render_widget {render, role, title?, value_format?, empty_text?, data?}
    end
```

#### Open a larger view

**ID**: `cpt-frontx-dashboard-seq-open-larger-view`

**Use cases**: `cpt-frontx-dashboard-usecase-view-dashboard`. **Actors**: `cpt-frontx-dashboard-actor-dashboard-viewer`.

The viewer clicks the cell's larger-view button; the root opens the overlay in its own container, or in the host's `overlayContainer` (§3.3), runs the cell flow for the `larger_view` widget with its own binding (own form: as for a cell; shared form: evaluate the transform on the held response and the binding's `params`; static: as for a cell), and closes with a close button, on Escape, a click outside, or a page refresh.

### 3.7 Database schemas & tables

- [ ] `p3` - **ID**: `cpt-frontx-dashboard-db-none`

The template has no database. It is a read-only frontend that persists nothing: no browser storage, no server (`cpt-frontx-dashboard-nfr-no-persistence`). Dashboards and widget data come from the served GTS file and the product's API; the template owns no data store.

**Runtime holdings.** The root holds these in memory only. A page reload clears every one of them.

| Holding | Content | Writer | Lifetime | Bound |
|---|---|---|---|---|
| FrontX type store (the root's isolated copy) | Bundle types; the served file's types, manifests and entries; dashboard and widget instances | The root, through the registry | The life of the root (no removal call in FrontX); a refresh re-registers the served file, adding new types and replacing instances | The bundle and the served file, and the types each refresh adds |
| FrontX type store (the root's isolated copy) | Stamped data instances | The binding runner | The life of the root; the next load of a dashboard replaces their content | One per widget and role in the served file |
| Registry | The `widgets` domain and the generated extensions | The root | The domain: the life of the registry, which `dispose()` ends. Generated extensions: until a view switches from their dashboard to another dashboard id and no other running cell or dashboard of the root holds them (a view that unmounts keeps them for a return), a load of the shown dashboard names them in none of its cells (a refresh removed the widget or changed its type) and no other dashboard of the root holds them, or the root is disposed | One extension per cell and per larger view of each dashboard of the root that holds its extensions: the loaded dashboard, and every dashboard a view left by unmounting rather than by a switch to another dashboard id; an extension two such dashboards name counts once |
| The root's own index | What the root registered from the served file, and the generated extensions by widget id | The root | The life of the root | The served file |
| Held shared responses | The parsed body of each built shared request | The binding runner | Until teardown, supersession or a refresh that changed the dashboard | One per named request of the loaded dashboard and per combination of the host's values of the variables it names, each at most 1 MiB |
| Published widget texts | The product's words for the widgets by language tag, checked key by key, frozen at every depth, in the holder the domain hands out | The root, when it is made with `widgetTexts` and on every `publishWidgetTexts()` call | Until the next publication or `dispose()` | One table, the languages the product gave |
| Variable values | The values the host passes through `variables` | The host; the `Dashboard` component reads them | Until the host changes them | One string, finite number or boolean per variable the host gives |

Nothing is written to browser storage or sent to a server.

## 4. Additional context

### 4.1 Budgets and NFR Realization

Provisional budgets (confirmed by measurement):

- Initial render under 3 s p95, including evaluation of every widget.
- Dashboard root under 500 KB gzipped, CEL library included.
- Each widget entry under 100 KB, own code only.
- No pause longer than 100 ms on a capped grid page.

Counting rule: transferred gzipped bytes on a cold load of the reference dashboard. The root with the shared dependencies it fetches; each widget entry with its own code only; each shared dependency once in the page total (source text fetched once when every template widget publishes the same `contentHash`, FrontX ADR-0034/0035). Each widget instance still evaluates its own copy (FrontX ADR-0011 (upstream)), so evaluation cost counts against the initial-render budget.

**Measured widget bundles (2026-11-14, `build-bundles.mjs`: every bundle but `activity_feed` in one pass, `activity_feed` in a separate run later that day).** Own code, each bundle's lifecycle JS and CSS gzipped, KB = 1024: `cartesian_chart` 90 KB, `grid` 89 KB, `pie_chart` 85 KB, `radar_chart` 85 KB, `waterfall_chart` 85 KB (the Recharts stacked bars, with the connectors and value labels the widget lays over them), `heatmap` 83 KB, `funnel_chart` 82 KB (most of it the data view's DataGrid; no recharts), `treemap_chart` 82 KB (its own squarified layout over HTML tiles; no recharts), `markdown_card` 49 KB, `activity_feed` 17 KB (its own list, paging button and time formatters; no recharts), `metric_card` 16 KB, `ranked_list_card` 14 KB, `progress_list_card` 12 KB, `radial_progress` 12 KB, `summary_card` 10 KB: every entry is under its 100 KB budget. Shared modules, fetched once per page: `react-dom/client` 91 KB, `react`, `react/jsx-runtime` and `react-dom` 8 KB together, `recharts` 258 KB (only for `cartesian_chart`, `pie_chart`, `radar_chart`, `waterfall_chart` and `metric_card`). The FrontX manifest pipeline publishes the shared modules unminified; recharts is the largest single item of a cold load. The initial-render and root measurements stay open (§4.4).

**Reference dashboard.** One dashboard whose layout holds one widget of each of the 15 widget types, and in which every cell defines a larger-view widget. The grid's data has 500 rows, the cap: it spans many pages at the smaller page sizes and fills one page at the page size of 500. The chart widgets are sized to the largest expected charts. The other widget types have bounded data sizes, an assumption of every budget below. It is used for the initial-render measurement, the bundle measurement, the large-grid check and the accessibility walkthrough.

**States variant.** For the screen-reader walkthrough of the states, the test stub API also serves a variant of the reference dashboard and a second dashboard id. In the variant, one data widget gets valid empty data, so it shows its empty state; one cell's own request fails, so the root shows that cell's cannot-be-shown state; and the grid's `render` repeats a column `key`, so the grid's own check fails and the widget shows its own cannot-be-shown state. The second dashboard id fails its type, so the root shows the dashboard's cannot-be-shown state. The screen-reader walkthrough runs on these as well as on the reference dashboard.

**Test stub API.** All measurements use a test stub API that names no backend. It returns the reference dashboard and its types, and answers every binding from fixtures in memory. It answers every request after a fixed delay of 250 ms. The product's backend time is excluded from the initial-render budget; in production, the product's answer time adds to the measured time.

**Budget method.** The initial-render budget is p95 under 3 s from the moment the viewer opens the dashboard address to the moment every data widget presents its data. The served GTS file, the dashboard load, every binding, and the evaluation of every MFE and shared package are included. The measured window starts when the dashboard address opens and ends when the last data widget shows its data. The table fixes the remaining conditions.

| Condition | Value |
|---|---|
| Reference device | Business laptop with 4 physical CPU cores and 16 GB of memory, latest stable Chromium-based browser, no CPU throttling |
| Network profile | Browser network emulation of 100 Mbit/s downstream, 20 Mbit/s upstream and 20 ms round-trip time, applied to the template's files |
| Test stub API response time | The test stub API answers every request after a fixed delay of 250 ms |
| Load state | Template bundle files are already downloaded before the run; loading and evaluating each entry, the GTS file, the dashboard load and every binding are inside the measured window |
| Sample size | At least 30 runs per measurement; p95 is computed over those runs |

**Large grids.** A grid's transform output is capped at 500 rows in total (`maxItems` in the grid data type, ADR-0009). An over-cap result fails data validation, so the cell shows its cannot-be-shown state; rows are never truncated. A product with a larger result can send its first rows and the full row count in `total_rows`. The grid then shows a note before the table, such as "Loaded 500 of 650 rows", and its search box says that it searches only the loaded rows. The page size is a render choice up to 500. The `grid` widget pages client-side, and the ui-kit DataGrid renders the rows of one page; a page of 500 rows puts 500 rows in the DOM. The pager shows only while the delivered rows do not fit the smallest page size; rows that fit it are shown on one page with no pager (PRD). Under the reference conditions, scrolling through a 500-row page of the reference grid, shown in its cell, is checked against `cpt-frontx-dashboard-nfr-large-table`: the view never stops responding for longer than 100 ms (provisional). The 500-row bound applies to the grid only.

### 4.2 Operations, security and performance dispositions

**Operations.** The template is source code with no service of its own.

- **Residency:** not applicable because the template stores no data and runs no service. Its requests go only to the product's same-origin API; the product owns that API, its backend and their residency.
- **Resources:** not applicable because the template provisions no server, storage or network resource. The browser lays out and presents data; the product's API and backend compute every value. Dashboard size and data size are the product's concern. Download cost is bounded by the bundle budget, and evaluation cost by the initial-render budget.
- **Observability:** not applicable because the template runs no service and has no availability target. It writes diagnostics, including every cannot-be-shown cause, to the browser console, and `<Dashboard>` hands the host a report of each cell or dashboard failure the viewer sees through `onFailure` (§3.3); the product owns monitoring, telemetry and alerting, and scrubs the report's `message` before it leaves the product.
- **Secrets:** not applicable because the template holds no secret and no backend configuration. The product's API owns the session and any credential, inside the product's code.
- **Cost:** not applicable because the template provisions no infrastructure. Its only costs are client-side download, memory and rendering. The bundle budget bounds download and the initial-render budget bounds evaluation and first rendering; memory has no budget (see Performance). Serving dashboards and data is a cost of the product.
- **Rollback:** the template holds no state to recover, so rollback has two paths and no data step.
  - *Template source:* a product rolls back by shipping its previous build, and opening a dashboard again restores the view.
  - *Runtime widget release* (MFE build, entry, manifest, types in the served file): the product restores the previous types, entry and manifest in its served file, or redeploys the previous MFE build. The change shows on the next page load, with no product redeploy.
- **Environment promotion:** the template provisions no environment and no infrastructure.
  - *Template source:* it ships as source inside the product's build, which the product promotes.
  - *Runtime widget release:* the product promotes the MFE build and its copy of the served file through its own environments, in the publish order of §5.2: the MFE build first, then the served file.
  - *Feature flags, canary, blue/green and health checks:* not applicable to the template; a product that wants them applies them to its served file and MFE builds with its own tooling.
- **Event architecture:** not applicable because the template neither publishes nor consumes events. It uses FrontX actions and shared properties.
- **Interface versioning:** covered by the API stability classification in §3.1. The template defines no backend interface.

**Security.** The template is browser code that presents what the product's API returns. It has no sign-in or session flow.

- **Trust boundaries:** the browser, where the dashboard root and the widget extensions run inside the host application; the product's API, which is the only path to a backend; the host application, which owns the session; and the served GTS file, which decides which widget code loads into the page. The template adds no boundary of its own.
- **Untrusted inputs:** the dashboard id from the address, and responses from the product's API with the widget data a transform builds from them. Responses are contained by the response-size cap (1 MiB), by transforms that see only their declared variables, and by data validation. None of these bounds evaluation time (see Reliability). The dashboard id only selects a dashboard.
- **Trusted inputs:** the dashboard JSON, including a generated one, and the served file are product-controlled and trusted; the product validates a generated dashboard before serving it, and the root still validates every dashboard and widget against its types.
- **Trusted executable inputs:** the served file names MFE entries and manifests, and FrontX runs that entry code in the page with full page privileges. Isolation is per instance, not a sandbox. So the served file and every entry it names are fully trusted, product-controlled code. The template adds no origin rule and no integrity check for entry code: the product decides where it serves MFE builds from, and its page policy, such as its content security policy, limits which origins may supply code. The no-request and same-origin rules are obligations on widget code, checked by review (§5.2).
- **Authorization:** the product's API and backend authorize every request. The template makes no access decision. In v1 the served GTS file reaches every viewer who can load the application, so it is not an access control: dashboard visibility is the product's job. The product serves a per-viewer file, or keeps restricted dashboards out of the file. Every viewer who may see a dashboard must be able to get its widgets' data. An identifier is not an authorization: holding a dashboard id or a widget id grants no access.
- **Output safety:** `markdown_card` renders CommonMark and shows embedded HTML as plain text, never rendered. Grid cells show values as text, badges, bars or small lines drawn by the widget, never markup from the data. Card links and grid link values go through one shared link rule: a link only for `https`, `http`, `mailto` and a path from the site root (not `//host`), a link to another origin opened in a new tab with no opener, any other link in the same tab; any other target shows its text as plain text.
- **Supply chain:** third-party runtime libraries are limited to those listed in §3.4 under `cpt-frontx-dashboard-constraint-permissive-licences` and pass the package-wide licence check once it is built; until then review checks them (§4.4 item 5). Every runtime dependency is pinned to an exact published version: the FrontX packages, `@gears-frontx/ui-kit`, the CEL library, Recharts, lucide-react, and the CommonMark renderer. The template runs no dependency vulnerability scan of its own; a product scans its copy with its own pipeline.
- **Not applicable**, each for the reason given:
  - Authentication and session management, including multi-factor authentication, federated sign-in and session renewal: the template has no such flow; the host application and the product's API own the session.
  - Service-to-service authentication and credential storage: the template runs no service and holds no credential.
  - Roles and a permission matrix: the template makes no access decision.
  - Encryption at rest, key management and secure disposal: the template stores nothing.
  - Encryption in transit, network segmentation, firewall rules and a CORS policy: the template hands its requests to the host, and `fetchHost` sends them only to the product's same-origin API; that transport, its encryption and its policies belong to the product.
  - Data classification, personal data handling and masking: the template shows delivered data unchanged, and the product's API decides what it delivers.
  - Audit logging, log retention, security monitoring and incident response: the template runs no service and writes only diagnostics to the browser console.

**Performance.** Parallel cells; deterministic ids reuse extensions; CEL parse/check before run; one grid page rendered at a time; chart colours as kit custom properties, so a theme change rebuilds nothing.

**Memory.** Memory has no budget, because dashboard size and data size are the product's concern. The main cost is per-instance isolation: each widget instance evaluates its own copy of its libraries (FrontX ADR-0011 (upstream)). The root holds the held shared responses (each at most 1 MiB) until teardown, and the type store holds the registrations listed in §3.7 until a page reload.

**Reliability.** Per-cell failure isolation; a request that never answers times out at 30000 ms; failed requests are not retried; late results for unmounted extensions are dropped.

- **Transform evaluation has no time limit.** Transforms are parsed and checked before any run, but evaluation runs synchronously in the root and nothing stops it; the 30000 ms timeout covers only the request. A slow transform, such as a comprehension over a large response, blocks the root and every cell. This is an accepted risk. It is bounded only indirectly: by the 1 MiB response cap, and by dashboard authors, who are trusted. No Worker is in scope.
- **CEL library maintenance.** The CEL library has a single maintainer. The mitigation is the pinned version behind the runner's internal interface, so the library can be swapped in one module.
- **The base served file is one release unit.** Any registry rejection of a type, manifest or entry of the base file, or of a file served joined, fails every dashboard in it at dashboard level, including dashboards that do not use the rejected item. This is accepted. The control is that the product validates the file against the registered types before publishing it. A widget part of a file served in parts is left out on its own instead (§3.6 step 4): only the cells whose widget type, a type it extends, its render type or its data type came only with that part, or whose widget type names an entry it failed to bring, fail, and its dashboards never load.

**Accessibility.** Every control follows the host accessibility policy. The larger-view button, the host's action buttons (§3.3; an icon-only one, like the larger-view button, shows its accessible name as a tooltip on hover and on keyboard focus), the larger-view overlay's close button, the button of a description badge that cuts its text (with the layout's `description_display` `badge`), the grid's sort headers, pager and page-size choice, and a chart's data-view button are keyboard-operable. The grid exposes the kit table semantics, with `aria-sort` on the sorted header and a named pager whenever its rows do not fit the smallest page size. No widget conveys meaning by colour alone: grid row colours carry an icon with an accessible name, and chart series are labelled or differ in another visible way. Cells are read and reached by keyboard in the order of `cells`, which the ui-kit Grid keeps at every width (ADR-0002). Every control exposes its accessible name, role and state. The loaders are announced as a status. The dashboard's cannot-be-shown state, the cell's cannot-be-shown state (the same default words whether the root or the widget draws it; a product's `texts` change the root's copy, and the widget's copy follows the product's widget texts) and the widget's empty state are exposed as text; their three wordings differ from one another and from the loaders, so a screen reader can tell them apart. Charts and the heatmap offer an accessible name (the cell's title, which the root sends in the payload; without one, the widget's own default name "Chart" from the product's widget texts, with the built-in English behind them) and a text alternative of their values. The larger-view overlay is a dialog: focus moves into it on open, stays inside it while it is open, and returns to the larger-view button on close (`cpt-frontx-dashboard-flow-dashboard-runtime-larger-view`). The badge button opens the whole description in a popover by a click, a tap, Enter or Space; the popover is a dialog named by the cell's title (or the frame text `description` in a cell without one), Escape or a click outside closes it, and focus returns to the badge button. The accessibility check method is a keyboard-only walkthrough and a screen-reader walkthrough of the reference dashboard, in both themes: they open and close every larger view and, with the reference dashboard's layout set to `description_display` `badge`, the popover of a cut description badge, and sort, page and change the page size of every grid; the screen-reader walkthrough also checks every control's name, role and state, the loading states, the empty and cannot-be-shown states on the states variant of §4.1, and the text alternatives.

**Compliance/privacy:** not applicable because the template persists nothing, calls no third party, and adds no processing of personal data beyond showing what the product's API delivers. The product owns data classification and privacy.

**Licences:** only permissive licences (Apache-2.0, MIT, ISC, BSD-2-Clause, BSD-3-Clause or 0BSD, or an `AND` of them) are used, with the named exceptions of §2.2 (`cpt-frontx-dashboard-constraint-permissive-licences`).

**Usability, scalability, and deployment topology:** not applicable — read-only, host-embedded frontend; exclusions per PRD §6.2.

**Technical debt:** tracked as open items in §4.4; no separate debt register. **Documentation:** author guides (§5) and feature docs; no runbook (no service). **Data governance:** not applicable — the template owns no data store (§3.7).

### 4.3 Test approach

The template adds no test infrastructure of its own; it uses the test tooling of the repository that holds the template, and a product's copy uses the product's tooling. Every test that needs data uses a test stub API that names no backend.

**Test environments.**

| Test category | Environment |
|---|---|
| Unit and component tests: the binding runner and its CEL wrapper, the same-origin check, the layout checks, the trait helper, each catalog widget's rendering, the cell frame | A simulated DOM |
| Plugin conformance tests | No DOM: the FrontX gts-plugin directly |
| FrontX integration tests and end-to-end tests | A real browser (latest stable Chromium-based), once per hosting form: the root as a screen extension in an MFE host, and the root copied into a single-page application |
| Measurements and the accessibility walkthrough | The reference conditions of §4.1 |

In the browser tests, the test stub API serves the served GTS file, the MFE builds of the widget entries, and every binding response from the page's origin.

**Test stub API.** In a simulated DOM, the stub is the `DashboardHost` the test passes to the root (`createMockHost`, the package's `mock` subpath). In a real browser, it is an HTTP server on the page's origin, so redirects, statuses and body sizes are real. Besides fixtures answered after a fixed delay, it can inject, per path:

- no answer (the request times out);
- a delay per path, including a slow shared response;
- an error status (4xx, 5xx);
- a redirect, to the same origin or to another origin;
- an empty, malformed or non-JSON body;
- a body just under and just over 1 MiB.

**Fixtures.** Besides the reference dashboard of §4.1 and its states variant, negative fixture families cover:

- layout: a cell with a `size` or `height` outside its values, a cell with a position field, repeated widget ids across `widget` and `larger_view`;
- the dashboard: an unknown dashboard id, a dashboard that fails its type, an embedded widget with no `id` (dashboard-level), an unknown `source`;
- the served file: a served type whose id equals a bundle base, a rejected type, manifest or entry; in a file served in parts, a widget part with a rejected type, manifest or entry, a data type that two parts bring alike or otherwise (with its keys in another order too), a manifest or entry id that two parts bring alike or otherwise, a part that brings a dashboard the base file serves, a dashboard in a part left out, and a later healthy part after a part left out;
- widgets: a dangling `entry` or `data_type`, a widget instance that fails its own type (cell-level), an entry without `render_widget`;
- data: a transform output that fails its data type, an over-cap grid, a transform that uses an undeclared identifier, a CEL error;
- requests: the same-origin rejection cases below.

**Test isolation.** The type store and the registry keep state for the life of the root (§3.7). So each test file starts with a new root, which builds a new isolated gts-plugin copy and a new registry, and the type store starts empty; a test of the type system alone constructs the isolated copy itself. A test that reuses a registry on purpose, such as repeated loads or id reuse, says so.


- **Plugin conformance tests:** references are resolved on registration (a widget instance whose `entry` names an unregistered entry is rejected, and so is a dashboard whose embedded widget is not registered); combined anonymous ids (a type chain followed by a UUID) validate; for a type, the first registration of an id wins (register a type, register different content under the same id, confirm the first stays); for an instance, re-registering an id replaces its content (last write wins), which stamped data relies on; per-instance registration validates an embedded widget instance against its own type, while the dashboard's own validation checks it only against the open widget base; the reference keywords `x-gts-type-ref` and `x-gts-instance-ref` reject an id of the wrong kind (for example a type id as an `entry` trait).
- **FrontX integration tests:** domain registration with its `mount_ext`, `unmount_ext` and `render_widget` handlers; admission of widget entries (an entry lacking `render_widget` is rejected at admission); deterministic ids across repeated loads; a `render_widget` chain that ends in fallback or times out makes the cell cannot-be-shown; unregistration of generated extensions on a different dashboard; handlers that resolve on acceptance with a slow response; a served type whose id equals a bundle base is rejected before anything registers (dashboard-level failure); both cannot-show levels (dashboard and cell); opening and closing the larger view; nothing registered into a host's registry.
- **Same-origin tests:** `/a?b=1` is accepted; `//other.example/x`, `/\other.example`, `https://other.example/x`, a path with a control character, and a method other than `GET` or `POST` are rejected before sending; a redirect answer fails the cell, and its line quotes the path without its query.
- **End-to-end test data:** the reference dashboard of §4.1 and the negative fixture families above.

### 4.4 Open items

1. **Served GTS file name and location.** The envelope is fixed: one JSON object `{"types": [...], "instances": [...]}`, the types first, then the manifests, entries and dashboards; the template ships its base served file as `dashboard/served/catalog.gts.json`, with empty `types` and `instances`. The root does not learn the location: the host's dashboard request answers with the file. A conventional file name for products that serve it as a static file is open. Owner: template architect.
2. **Budget figures.** The provisional figures of §4.1, including the initial-render budget, the bundle figures, the reference dashboard and the large-grid figure: each is a measurement task under the conditions and counting rule of §4.1.
3. **Host entry form.** The route shape that carries the dashboard id in the MFE form (§3.3 Host interface). The single-page form is `DashboardRoot` and `<Dashboard>`. Owner: template architect.
4. **Groups by topic.** A dashboard's framed cells sit in ui-kit Grids ([ADR-0002](ADR/0002-dashboard-layout-grid-v1.md)), one Grid per run of framed cells between frameless cells. Named groups by topic, beyond that break, are not part of this slice. Owner: template architect.
5. **Package-wide licence check.** The check that enforces `cpt-frontx-dashboard-constraint-permissive-licences` over the whole runtime dependency tree is not built yet. Until it is, review checks the licence of every runtime library a change adds, transitive ones included. Owner: template maintainer.

## 5. By Audience

**Both author guides.** The template ships a dashboard-author guide and a widget-author guide as Markdown in the template copy: the dashboard-author guide with the `dashboard` package, the widget-author guide with the `widgets` package. Besides their own topics below, both guides state:

- the product owns dashboard size and data size;
- every viewer who may see a dashboard must be able to get its widgets' data;
- the product's API owns errors and access;
- what the host must provide (§3.3 Host interface);
- the documented limitations: the limitations of PRD §6.3, and the DESIGN limits: transform evaluation has no time bound (§4.2 Reliability), one rejected item fails every dashboard in the base served file, or in a file served joined (§3.6 step 4), and one root per registry: every `DashboardRoot` brings its own registry and type store, and two roots in one registry would collide (`cpt-frontx-dashboard-constraint-one-root-per-registry`).

A walkthrough with someone who did not build the template verifies each guide.

**Adopting the template.** The product developer (`cpt-frontx-dashboard-actor-product-developer`) adopts the template in a product (`cpt-frontx-dashboard-usecase-adopt-template`) by following the shipped guides: copy the template, give the root its `DashboardHost` (§3.3 Host interface), place the dashboard root with what the host must provide, serve the product's copy of the GTS file (§3.5), and, where the product needs its own widget, point a template widget type to that widget's entry by setting the type's `entry` trait in that template bundle's `mfe.json` in the product's copy of the template, with its part rebuilt, or in a bundle of its own with the template bundle off the widget list. The widget contract FEATURE owns this procedure in the widget-author guide (`cpt-frontx-dashboard-dod-widget-contract-guide`).

### 5.1 Dashboard Author

This guide serves `cpt-frontx-dashboard-usecase-author-dashboard`. Write a dashboard instance: a title, an ordered list of cells, each with a size class and a height class of the ui-kit Grid, and in each cell a widget instance with `render` and, for data widgets, a binding (own, shared or static). The widget catalog documents each type's `render` schema and data shape. That is the whole surface. A product that generates dashboards validates them against the registered types and the layout checks before serving them. The template treats generated and hand-written dashboards the same.

### 5.2 Widget Author

1. Define the widget type: derive from `data_widget` (or the widget base for a type with no data); write a closed `render` schema (a data widget inherits `value_format` from `data_widget`); set the traits `entry` and `data_type`.
2. Define its data type: derive a closed type from the widget-data base.
3. Build a FrontX MFE entry: a plain `entry_mf` instance. The widget author writes `id`, `requiredProperties` (theme and language), `actions` [`render_widget`] and `domainActions` []; the bundle's manifest binds the entry through `exposes`. Its `mount` resolves only after it has registered its `render_widget` handler. The entry renders `render` and `data` (including its own empty state), makes no requests, shows its own cannot-be-shown state in its area when drawing fails (static, with the same text as the cell placeholder and no error text), maps the host theme id to the ui-kit light or dark scope (unknown gives light), styles with ui-kit tokens only, formats numbers and dates for the host language, shows text never markup, never cuts content off, never conveys meaning by colour alone, and is keyboard-operable. It exposes each of its controls' name, role and state, exposes its empty and cannot-be-shown states as text, and offers a text alternative of any values it shows only as graphics, such as a chart or the heatmap.
4. Build the entry as its own widget bundle against the template's pinned dependency set, as `widgets/bundles/<widget_type>` shows (`build-bundles.mjs` with `WIDGET_BUNDLES_DIR` for a bundle outside the template); keep react and react-dom shared, and recharts too for a bundle that draws with it (`WIDGET_CHART_BUNDLES`, a comma list of such bundles outside the catalog).
5. Publish: deploy the bundle, then add the types, the entry and the manifest to the served GTS file (v1) or the type registry (next): the build writes them as the bundle's part, which joins the served file through the served widget list. For the template's own 15 entries, each bundle's `mfe.json` is the authoring input; the FrontX manifest pipeline completes it, and the root registers them from the served file (§3.1). Existing dashboards can use a new type at once; a fix shows on the next page load. A fix keeps the `render` and data schemas compatible; an incompatible change ships as a new type version (§3.1). Rollback restores the previous types, entry and manifest in the served file, or redeploys the previous MFE build (§4.2).

### 5.3 Template Maintainer

- The dashboard root: registry, `widgets` domain, extension type and admission; generated ids and lifecycle; the binding runner (the host's data request, the CEL evaluator, stamping and validation); the cell frame and the larger-view overlay; failure attribution and diagnostics.
- The widget catalog: the template's own widget types, data types and MFE entries.
- Dependencies: FrontX packages pinned to exact versions, moved only after the template validates against a new release. Permissive licences only (Apache-2.0, MIT, ISC, BSD-2-Clause, BSD-3-Clause or 0BSD, or an `AND` of them), including the CEL library, with the named exceptions of §2.2; the package-wide check is not built yet, so review checks every runtime library a change adds (§4.4 item 5).
- Library choices for the catalog widgets only: the ui-kit chart component with Recharts, its colours kit chart tokens of the active scope; the ui-kit DataGrid, answered from memory, with the kit's `aria-sort` on the sorted header and grid links active only for `http`, `https` and same-site relative targets; markdown-it for `markdown_card` (CommonMark; HTML as text, links active only for `http`, `https`, `mailto` and relative targets and opened with no opener, images only from same-origin paths).
- Nothing is persisted. No browser storage, no server. The grid keeps its page, page size and sort in memory only.

## 6. Worked Example

> The following is a worked example. The template is backend-agnostic; normative text describes shapes only. The endpoint `/my-service/activity` is an example product endpoint.

The goal is "Repository activity": a donut of open PRs per repository and a line of commits per day. Both come from one shared request. A third widget has static data, with no request.

The product endpoint `GET /my-service/activity` returns:

```json
{
  "prs_by_repo": [ { "repo": "repo-a", "open": 12 }, { "repo": "repo-b", "open": 5 } ],
  "commits_by_day": [ { "day": "2026-10-29", "count": 14 }, { "day": "2026-10-30", "count": 9 } ]
}
```

### 6.1 Types the example relies on

The example uses these types, each specified in full in its FEATURE:

- the dashboard type, with `requests` and the layout ([dashboard model](features/feature-dashboard-model/FEATURE.md));
- the widget base, the render base, `data_widget` with the binding and `value_format`, the value_format type, the request type and the widget-data base ([widget contract](features/feature-widget-contract/FEATURE.md));
- the `pie_chart` and `cartesian_chart` widget types, their render types `pie_chart_render` and `cartesian_chart_render`, and their data types ([widget catalog](features/feature-widget-catalog/FEATURE.md)).

The donut is a `pie_chart` whose `render.radius` has two items; the static pie has no `radius`, so it draws a full pie. The line is a `cartesian_chart` whose one series is drawn as a line.

### 6.2 The dashboard instance

```json
{
  "id": "gts.frontx.dashboard.dashboard.dashboard.v1~7f3c2a10-5b8e-4d21-9c6f-2e4a8b1d0c35",
  "title": "Repository activity",
  "requests": {
    "activity": { "method": "GET", "path": "/my-service/activity" }
  },
  "layout": {
    "cells": [
      {
        "size": "small", "height": "high",
        "widget": {
          "id": "gts.frontx.dashboard.widget.widget.v1~frontx.dashboard.widget.data_widget.v1~frontx.dashboard.widget.pie_chart.v1~0c9e4b72-3d1a-4f6e-8b25-91a7c4e0d6f3",
          "title": "Open PRs by repository",
          "render": { "radius": ["50%", "70%"], "legend_position": "right" },
          "data": {
            "source": "activity",
            "transform": "{'slices': response.prs_by_repo.map(r, {'label': r.repo, 'value': r.open})}"
          }
        }
      },
      {
        "size": "medium", "height": "high",
        "widget": {
          "id": "gts.frontx.dashboard.widget.widget.v1~frontx.dashboard.widget.data_widget.v1~frontx.dashboard.widget.cartesian_chart.v1~5a2d8e14-9f07-4c3b-a6d1-2e8f0b7c4a59",
          "title": "Commits per day",
          "render": {
            "series": [{ "name": "Commits", "type": "line", "y_axis": "primary" }],
            "x_axis": { "type": "category" },
            "y_axis": { "type": "value", "label": "Commits" },
            "legend_position": "bottom"
          },
          "data": {
            "source": "activity",
            "transform": "{'series': [{'name': 'Commits', 'points': response.commits_by_day.map(p, {'x': p.day, 'y': p.count})}]}"
          }
        }
      },
      {
        "size": "small",
        "widget": {
          "id": "gts.frontx.dashboard.widget.widget.v1~frontx.dashboard.widget.data_widget.v1~frontx.dashboard.widget.pie_chart.v1~9b1f6c3e-2a47-4d8e-b5c0-7e3a1d9f4b62",
          "title": "Review capacity",
          "render": { "legend_position": "bottom" },
          "data": {
            "params": { "split": [ { "label": "repo-a", "value": 3.0 }, { "label": "repo-b", "value": 1.0 } ] },
            "transform": "{'slices': params.split}"
          }
        }
      }
    ]
  }
}
```

### 6.3 What happens

1. Before a widget mounts, the root stamps its `render` with the widget type's render type (`pie_chart_render` for both pies, `cartesian_chart_render` for the line) and registers it, which checks it strictly against that closed type; a render that fails it fails only its cell.
2. The root sees `activity` referenced twice and sends `GET /my-service/activity` once.
3. The static pie gets its data at once: `{"slices": [{"label": "repo-a", "value": 3.0}, {"label": "repo-b", "value": 1.0}]}`, stamped and validated like any other data.
4. When `activity` answers, the root runs the donut's transform and the line's transform on the same response, stamps and validates each, and sends each `render_widget`.
5. If `activity` fails, both the donut and the line show "This widget cannot be shown"; the static pie is unaffected.

JSON numbers arrive as CEL `double`, so `r.open` and `p.count` need no conversion here.

**What the author wrote: one JSON. What the product wrote: nothing.**

## 7. Traceability

- **PRD**: [PRD.md](./PRD.md)
- **ADRs**: [ADR/](./ADR/)
- **Features**: [features/](./features/)

This design realizes the following ADRs: `cpt-frontx-dashboard-adr-frontend-framework` (ADR-0001), `cpt-frontx-dashboard-adr-dashboard-layout-grid` (ADR-0002), `cpt-frontx-dashboard-adr-shared-data-types-and-schemas` (ADR-0003), `cpt-frontx-dashboard-adr-charting-library` (ADR-0004), `cpt-frontx-dashboard-adr-data-grid-library` (ADR-0005), `cpt-frontx-dashboard-adr-theme-distribution` (ADR-0006), `cpt-frontx-dashboard-adr-extension-domain-taxonomy` (ADR-0007), `cpt-frontx-dashboard-adr-widget-type-and-mfe-realization` (ADR-0008), `cpt-frontx-dashboard-adr-subject-agnostic-widget-catalog` (ADR-0009), `cpt-frontx-dashboard-adr-template-packages-and-host-contract` (ADR-0010), `cpt-frontx-dashboard-adr-widget-data-binding` (ADR-0011).
