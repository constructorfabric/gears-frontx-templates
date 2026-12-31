---
status: accepted
version: 1
priority: p1
date: 2026-10-31
decision-makers: template-dashboard architecture maintainers
description: "Decision record for the dashboard template's extension domain, action, ids and lifecycle: one widgets domain the dashboard root owns, the single render_widget action the root sends to a widget, one extension per running cell and open larger view with deterministic UUIDv5 extension ids, and an in-container larger-view overlay."
---

# ADR-0007: Extension domain, action and the larger view

**ID**: `cpt-frontx-dashboard-adr-extension-domain-taxonomy`

<!-- toc -->

- [Context and Problem Statement](#context-and-problem-statement)
- [Decision Drivers](#decision-drivers)
- [Considered Options](#considered-options)
- [Decision Outcome](#decision-outcome)
  - [Consequences](#consequences)
  - [Confirmation](#confirmation)
- [Pros and Cons of the Options](#pros-and-cons-of-the-options)
  - [One widgets domain with a single render_widget action](#one-widgets-domain-with-a-single-render_widget-action)
  - [A separate domain per widget place](#a-separate-domain-per-widget-place)
  - [The larger view as a host modal extension](#the-larger-view-as-a-host-modal-extension)
- [More Information](#more-information)
- [Traceability](#traceability)

<!-- /toc -->

## Context and Problem Statement

A dashboard shows widgets in cells, and a cell may define a larger view: a second widget instance shown in an overlay. Widgets are FrontX MFE instances, and FrontX isolates each instance. Which domain does the dashboard root own, which action do widgets render, how are extensions generated and identified, and where does the larger view appear?

Assumptions: FrontX retains per-extension state by id; a nested registry survives an unmount.

## Decision Drivers

Drivers in priority order:

* A widget renders one action, including its own empty state, and nothing more; the dashboard root owns the cell frame (title, loader, cannot-be-shown state, the buttons of the host's actions and the larger-view button).
* The larger view is an overlay inside the dashboard root's own container, not a host modal. The template owns its accessibility.
* FrontX keeps per-extension state by id, so a return reuses a free extension id and cells do not share one.
* FrontX requires a generated extension id to be a GTS instance id of an extension type.
* Every listed action has a handler; if the domain is rejected, the dashboard can't be shown.
* The domain shares theme, language, overlay container and widget texts, published by the root; [ADR-0006](0006-theme-distribution-v1.md) covers theme and language.

## Considered Options

* One `widgets` domain with a single `render_widget` action
* A separate domain per widget place (cell vs larger view)
* The larger view as a host modal extension

## Decision Outcome

Chosen option: "One `widgets` domain with a single `render_widget` action", because one domain with one action to the widget is the smallest contract, the same widget code serves a cell and the larger view, and the larger view stays inside the root's own container so the template owns it.

**The `widgets` domain.** The dashboard root registers the `widgets` domain in its own registry, which it builds when it is created, over its own isolated type store; the product passes no registry (the concrete registry-construction call is an implementation detail of the runtime FEATURE, `cpt-frontx-dashboard-algo-dashboard-runtime-register-domain`). Several roots on one page each have their own registry, so dashboards open at the same time each show only their own content. A child cannot register into an ancestor's registry, but FrontX advertises a nested registry's domains and extensions upward. The registry and its registrations survive an unmount.

The domain declaration fields (the concrete FrontX domain-declaration call is an implementation detail of the runtime FEATURE, `cpt-frontx-dashboard-algo-dashboard-runtime-register-domain`):

* `sharedProperties`: theme, language, overlay container and widget texts;
* `actions`: [`mount_ext`, `unmount_ext`, `pick_mark`], the lifecycle actions and `pick_mark`, which carries a mark pick from a widget to the host under `drill_down: "host"`;
* `extensionsActions`: [`render_widget`];
* `extensionsTypeId`: the `widgets` extension type `gts.frontx.mfes.ext.extension.v1~frontx.dashboard.mfe.widget_ext.v1~`;
* `defaultActionTimeout`: 30000 ms;
* `lifecycleStages`: [] and `extensionsLifecycleStages`: [];
* no `route`.

**The `render_widget` action.** The widget contract is one action to the widget, `render_widget {render, role, title?, value_format?, empty_text?, data?}`. The widget renders it, including its own empty state, and nothing more. The dashboard root owns the cell frame: title, loader, cannot-be-shown state, the buttons of the host's actions and the larger-view button. The payload carries the widget instance's `render` object, the role the widget plays in its cell (`cell` or `larger_view`, always sent) and, for a data widget, its `value_format`, its `empty_text` (the text of its empty state, set by the dashboard author) and the stamped data instance; all are validated before it is sent, the widget instance against its own type and the data against its data type. The widget gets no widget id and no binding; it gets the widget's title, when it is not blank, only to name itself for assistive technology, while the root draws the title in the cell frame. Sending only these keeps every widget independent of the binding and of the widget base's other fields.

**Containers.** The root attaches the domain's one root element (the concrete mounter call is an implementation detail of the runtime FEATURE, `cpt-frontx-dashboard-algo-dashboard-runtime-register-domain`). The domain's container hooks create each extension's container and append it under that root. Cell placement and the larger-view overlay are done by the hooks and CSS on those containers, never by mounting into arbitrary elements.

**Generated extensions and their ids.** The root gives each running cell and each open larger view its own generated extension in `widgets`, then mounts it with `mount_ext` (`history: "none"`). So an event of one cell cannot reach another. The extension id is built from the widget id, the role (`cell` or `larger_view`), the entry id and an extension number ([id rule](../features/feature-widget-contract/FEATURE.md#generated-extension-instance)). The number tells apart cells of one widget that run at the same time. FrontX requires it to be a GTS instance id of an extension type. The role keeps a cell extension and a larger-view extension of the same widget apart. The entry id gives a new id when a different entry wins, so FrontX never reuses one id for different code. A return to the same dashboard reuses the ids. Everything that may differ while the widget id stays the same (render, the binding, data) reaches the widget in `render_widget`, never in the extension declaration.

**Larger view.** The cell frame shows the button only when the cell has `larger_view`. A click opens the overlay inside the dashboard root's own container, then the root runs the cell flow for the `larger_view` widget in the same extension domain, with its own extension and binding. The cell and its larger view are independent snapshots for the own and static forms; a shared-form larger view shows the same held response as its cell. The overlay is accessible: a close button with an accessible name, focus kept inside, and closing on Escape or a click outside. It closes on a page refresh. Every `mount_ext` and `unmount_ext` the root sends carries `history: "none"`; FrontX treats a missing intent as `push`, which would drop the host's captured initial route.

**Lifecycle.** On leaving, the root unmounts every extension and keeps the registrations. When another dashboard id begins to load, it unregisters the generated extensions of the dashboard left behind; the new dashboard loads meanwhile, and no cell waits for that: a cell takes the lowest extension number that is free ([rule](../features/feature-dashboard-runtime/FEATURE.md#widgets-domain-and-generated-extensions)). The fallback of a `mount_ext` or `render_widget` chain unmounts the extension of the cell that sent it. An unmount the root did not start ends a live cell with one report to the host. A pick goes to the dashboard of the cell that sent it. Results that arrive late are dropped for any extension that has been unmounted; the root never sends to an unmounted extension.

### Consequences

* Good, because one domain and one action to the widget is the smallest contract, so the widget author's surface is small.
* Good, because the same widget code serves a cell and the larger view, so the two cannot drift apart.
* Good, because the larger view stays inside the root's own container, so the template owns its accessibility and no host modal is required.
* Good, because a return reuses a free extension number and its loaded code.
* Good, because `history: "none"` keeps the host's captured route when the larger view opens.
* Bad, because the root builds its own registry, which is one more step at start.
* Bad, because the root cannot see inside an isolated widget. Mitigation: the widget's `render_widget` handler resolves as soon as it accepts the payload, before drawing, within the domain's `defaultActionTimeout` (30000 ms). If the action chain ends in its fallback or times out, or an `unmount_ext` the root did not send arrives, the cell shows the cannot-be-shown state and the root logs a diagnostic. A widget that fails while drawing shows its own cannot-be-shown state; this is a widget obligation.
* Bad, because one limit remains: a widget that crashes after it accepted the payload and shows nothing leaves its cell blank. The root cannot observe this, so nothing is logged. The decision makers accept it: only a broken widget release causes it, it affects only that widget's cells, and the fix is a widget release. PRD §6.3 lists it as a product limitation.

### Confirmation

* A test registers the `widgets` domain and confirms it declares the shared properties, the lifecycle actions, `render_widget`, the `widgets` extension type, and no route.
* A test confirms the domain is rejected without its `render_widget` handler.
* A test confirms a widget entry lacking `render_widget` is rejected at admission.
* A test mounts a dashboard and confirms one extension is generated per running cell and per open larger view, with ids that follow the [id rule](../features/feature-widget-contract/FEATURE.md#generated-extension-instance), and that a return reuses the same ids.
* A test loads the same dashboard twice with another dashboard in between. It confirms the generated ids are equal for the same widget, role and entry, that a cell which starts while the extension of an earlier one is still being unregistered takes the next number without waiting, and that no collision diagnostic is logged.
* A test shows one widget in two dashboards at once. Each cell has its own extension, container and payload, and its pick goes to its dashboard.
* A test opens a larger view and confirms the overlay appears inside the root's container, the close button and Escape and a click outside close it, focus stays inside while open, and it closes on a page refresh.
* A test confirms every `mount_ext` and `unmount_ext` carries `history: "none"`.
* A test confirms a late result for an extension that has been unmounted is dropped and never sent.
* A test confirms that a widget whose `render_widget` handler never resolves, whose action chain ends in its fallback, or that unmounts itself, gets the cannot-be-shown state and one diagnostic.

## Pros and Cons of the Options

### One widgets domain with a single render_widget action

The dashboard root owns one `widgets` domain, generates one extension per running cell and per open larger view, and sends one `render_widget` action. The larger view is an overlay in the root's container.

* Good, because one domain and one action to the widget is the smallest contract.
* Good, because the larger view stays inside the root's container, so the template owns it and no host modal is required.
* Good, because a return reuses a free extension number and its loaded code.
* Bad, because the root builds its own registry.

### A separate domain per widget place

A `cells` domain for cell widgets and a `larger_view` domain for larger-view widgets.

* Good, because the two places are named separately.
* Bad, because two domains double the contract for no gain: the same widget code and the same action serve both.
* Bad, because the larger view would need its own registry, as a child cannot register into an ancestor's.

### The larger view as a host modal extension

The larger view is a static extension of a host modal domain, mounted outside the dashboard root.

* Good, because the host's modal chrome is reused.
* Bad, because the template would not own the larger view's accessibility, and the template depends on a host modal feature it cannot guarantee (it is hosting-agnostic).
* Bad, because a child cannot register into an ancestor's registry, so the root could not register the larger-view extension without a separate registry and a separate static extension.

## More Information

* Changed 2026-12-01, gears-frontx-templates#133: the cell frame the root owns now includes the buttons of the host's actions, on a cell and on its larger view; the decision as first accepted named only the title, the loader, the cannot-be-shown state and the larger-view button.
* **Review trigger**: revisit if FrontX changes per-extension state retention or the `mount_ext`/`unmount_ext` intent handling.
* **Scope**: this decision covers the `widgets` domain, the `render_widget` action, generated extension ids and lifecycle, and the in-container larger view. It does not cover the widget catalog ([ADR-0009](0009-subject-agnostic-widget-catalog-v1.md)), the widget type → entry trait ([ADR-0008](0008-widget-type-and-mfe-realization-v1.md)), the binding runner ([ADR-0011](0011-widget-data-binding-v1.md)), or the GTS conventions ([ADR-0003](0003-shared-data-types-and-schemas-v1.md)).
* **Checklist applicability**: ARCH applicable; PERF applicable (free extension numbers bound repeated visits); SEC N/A; REL applicable (per-cell failure, late results dropped); DATA N/A; INT applicable (the `widgets` domain contract); OPS N/A; MAINT applicable; TEST applicable; COMPL N/A; UX applicable (the larger-view accessibility, owned by the template); BIZ N/A.
* Related: FrontX ADR-0008 (a child cannot register into an ancestor's registry), FrontX ADR-0011 (per-instance isolation).

## Traceability

- **PRD**: [PRD.md](../PRD.md)
- **DESIGN**: [DESIGN.md](../DESIGN.md)

This decision directly addresses the following requirements or design elements:

* `cpt-frontx-dashboard-fr-larger-view` — the larger view is an overlay inside the root's own container, accessible, and closable on Escape, a click outside, or a page refresh.
* `cpt-frontx-dashboard-fr-isolation` — each widget is a generated FrontX extension in the `widgets` domain.
* `cpt-frontx-dashboard-fr-states` - the root owns the cell frame (title, loader, cannot-be-shown state, the buttons of the host's actions, the larger-view button); the widget owns its empty state.
* `cpt-frontx-dashboard-interface-contract` — the `widgets` domain and the `render_widget` action are part of the published contract.
