# Feature Specification: Context menu on transcluded blocks

**Feature Branch**: `fabrik/issue-219`
**Created**: 2026-12-02
**Status**: Specified
**Input**: User description: "Right-clicking transcluded elements does not get the same context menu as the rest of the editor content. It should."

## Background

The editor has a right-click selection context menu (`SelectionContextMenuPlugin`) carrying "Chat about this…" and the host-configured annotation affordances (Comment…, Correction…, Ask in current chat…). It does not appear when right-clicking inside a block transclusion (`![[file#^id]]`, #119).

Cause: `handleContextMenu` returns early unless `$getSelection()` is a non-collapsed `RangeSelection` with non-blank text. `TransclusionNode` is an inline `DecoratorNode`: its rendered content (the live source block) is not part of the Lexical text model, so a selection or click inside it never produces a qualifying `RangeSelection`. The handler returns without calling `preventDefault()`, so the user gets the browser/Electron default menu (or nothing).

The immediate driver is a host-app need for a "Turn into work item" action on transcluded task blocks (tracked in a linked liminis-notes issue). The editor package must provide the extension point and stay unaware of work items.

Related: `annotationAffordances` today is static `{ kind, label }` data, so target-conditional items need a new mechanism. Choosing it is a design decision for the Plan stage. An annotation anchored on a transclusion has to anchor on the embed node in the host document, not on text inside the source document.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Open the editor context menu on a transclusion (Priority: P1)

A user right-clicks anywhere on a rendered transclusion and gets the same editor context menu they get on selected text, instead of the browser default menu or nothing.

**Why this priority**: This is the reported defect. Every other story depends on the menu opening.

**Independent Test**: Render a document containing a resolved `![[file#^id]]`, right-click its rendered content, and check that the editor context menu appears at the click position and the native menu is suppressed.

**Acceptance Scenarios**:

1. **Given** a document with a resolved transclusion, **When** the user right-clicks on its rendered text, **Then** the editor context menu opens at the pointer and the native menu does not.
2. **Given** a transclusion in each state (resolved, unresolved, circular, depth-exceeded), **When** the user right-clicks it, **Then** the menu opens in every state.
3. **Given** a transclusion whose content contains a nested wiki link or the source badge (↗), **When** the user right-clicks that link or badge, **Then** the menu still opens. Left-click link navigation is unchanged.
4. **Given** the editor is read-only, **When** the user right-clicks a transclusion, **Then** the menu opens with the items that make sense read-only, as it does for text selections today.

---

### User Story 2 - Host receives a transclusion target descriptor (Priority: P1)

The host app is told that the menu was opened on a transclusion, and which one, so it can act on it.

**Why this priority**: Hosts cannot do anything useful with a transclusion menu without knowing the target. It is the foundation for Story 3.

**Independent Test**: Right-click a transclusion and check that the host callback receives a target descriptor with the node's identity (`kind: 'transclusion'`, `file`, `blockId`, `nodeKey`, and `resolvedText` when resolved). Then right-click ordinary selected text and check that the existing text-selection event is unchanged.

**Acceptance Scenarios**:

1. **Given** a resolved transclusion, **When** the menu opens on it, **Then** the host receives `{ kind: 'transclusion', file, blockId, nodeKey, resolvedText }` along with the click position.
2. **Given** an unresolved, circular or depth-exceeded transclusion, **When** the menu opens on it, **Then** the target has the same identity fields and no resolved text (omitted, or an empty value).
3. **Given** the user right-clicks ordinary selected text, **When** the menu opens, **Then** the host receives the existing text-selection event exactly as before.

---

### User Story 3 - Host-registered items scoped to transclusion targets (Priority: P1)

A host registers context-menu items that appear only on transclusion targets, optionally only when the resolved block is of a particular type (for example a task-list item). This lets the app offer "Turn into work item" without the package knowing what a work item is.

**Why this priority**: This is the extension point the host needs. Without it the menu opening is of little use to the downstream consumer.

**Independent Test**: Register an item scoped to transclusion targets and another scoped to a block type. Check that the first appears on every transclusion, the second only on matching blocks, and neither appears on ordinary text selections.

**Acceptance Scenarios**:

1. **Given** a host item scoped to transclusion targets, **When** the user right-clicks a transclusion, **Then** the item is shown, and choosing it invokes the host with the full target descriptor.
2. **Given** a host item scoped to a block type (e.g. task-list item), **When** the user right-clicks a transclusion of a block of a different type, **Then** the item is not shown.
3. **Given** a host item scoped to a block type, **When** the user right-clicks a transclusion whose resolved block matches, **Then** the item is shown.
4. **Given** a host item scoped to transclusion targets, **When** the user right-clicks ordinary selected text, **Then** the item is not shown.
5. **Given** a transclusion that is unresolved, so its block type is unknown, **When** the menu opens, **Then** block-type-scoped items are not shown.

---

### User Story 4 - Existing selection-based items behave sensibly on a transclusion (Priority: P2)

"Chat about this…" and the configured annotation kinds are either offered with a well-defined meaning on a transclusion target, or omitted where they cannot anchor.

**Why this priority**: The menu must not show items that silently do nothing or anchor wrongly. It is secondary to the menu opening and the extension point.

**Independent Test**: Right-click a resolved transclusion and check which built-in items appear and what they act on. Repeat on an unresolved transclusion.

**Acceptance Scenarios**:

1. **Given** a resolved transclusion, **When** the menu opens, **Then** "Chat about this…" is offered and is invoked with the transcluded text as the selected text.
2. **Given** a resolved transclusion, **When** the user picks a configured annotation kind, **Then** the annotation is anchored on the embed node in the host document, not on text in the source document.
3. **Given** an unresolved, circular or depth-exceeded transclusion, **When** the menu opens, **Then** "Chat about this…" is omitted because there is no text to pass. Annotation kinds remain offered, anchored on the embed node.
4. **Given** the `correction` kind, **When** it is chosen on a transclusion, **Then** the legacy inline correction panel opens with the transcluded text as the original text, consistent with how it works for text selections.

---

### Edge Cases

- **No items to show**: if the host supplies no applicable items for a transclusion target (no host callback, no affordances, no transclusion-scoped items), the editor does not suppress the native menu.
- **Selection plus transclusion**: if a text selection exists elsewhere and the user right-clicks a transclusion, the transclusion target wins and the earlier selection text is not carried into the menu.
- **Selection spanning a transclusion**: if the selection spans text plus a transclusion and the click lands in the text, existing text-selection behavior is unchanged.
- **Nested transclusions**: a transclusion inside transcluded content resolves to the outermost embed node in the host document, since only that node exists in the host's Lexical model. The target describes that node.
- **Click on the ↗ badge or a nested link**: opens the menu, per Story 1.
- **Stale target**: if the transcluded source block changes while the menu is open, the descriptor reflects the content at the moment the menu opened.
- **Menu dismissal**: dismissal on outside click, Escape and scroll matches the existing selection menu.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A right-click (contextmenu event) anywhere within a rendered transclusion, including its content, its source badge, and any link nested inside it, MUST open the editor context menu at the pointer position and suppress the native menu.
- **FR-002**: The menu MUST open for transclusions in all four states: resolved, unresolved, circular, depth-exceeded.
- **FR-003**: When the menu opens on a transclusion, the host MUST receive a target descriptor carrying `kind: 'transclusion'`, `file`, `blockId`, `nodeKey`, and `resolvedText` (present when the transclusion is resolved, absent otherwise), plus the click position.
- **FR-004**: The existing text-selection context-menu behavior and its host event MUST remain unchanged for non-transclusion targets, and the existing public event shape MUST stay backward compatible for current hosts.
- **FR-005**: A host MUST be able to register context-menu items that apply only to transclusion targets.
- **FR-006**: A host MUST be able to restrict a registered item to particular block types of the resolved transcluded block (for example task-list items). Block-type-restricted items MUST NOT appear when the block type is unknown (unresolved, circular, depth-exceeded).
- **FR-007**: Host-registered items MUST NOT appear on ordinary text-selection targets unless the host scopes them to apply there.
- **FR-008**: Choosing a host-registered item MUST invoke the host with the full target descriptor (FR-003).
- **FR-009**: On a resolved transclusion target, "Chat about this…" MUST be offered and MUST pass the transcluded text as the selected text. On an unresolved, circular or depth-exceeded target it MUST be omitted.
- **FR-010**: Configured annotation kinds surfaced in the context menu MUST be offered on transclusion targets in every state, and the resulting annotation MUST anchor on the embed node in the host document, never on text inside the source document.
- **FR-011**: The `correction` kind, when chosen on a resolved transclusion, MUST open the legacy correction panel with the transcluded text.
- **FR-012**: If a transclusion target would show no items and the host has no menu callback, the editor MUST NOT call `preventDefault()` and the native menu MUST remain available.
- **FR-013**: The editor package MUST contain no work-item concepts. The block-type scoping and target descriptor MUST be generic.
- **FR-014**: The new public surface (target descriptor type, item registration shape, block-type scoping) MUST be documented in the editor API documentation and covered by tests. The addition is additive, so it ships as a patch under the repository's `0.x` release rules.
- **FR-015**: An ADR MUST record the design choice (predicate on the affordance versus host callback returning items per target), including what the choice costs or closes off.

### Key Entities *(if applicable)*

- **Transclusion target**: the descriptor of a right-clicked transclusion: `kind`, `file`, `blockId`, `nodeKey`, optional `resolvedText`, and enough information about the resolved block's type to support block-type scoping.
- **Context-menu item (host-registered)**: a labelled host action with a scope (all transclusion targets, or specific block types) and a handler that receives the target.
- **Annotation affordance**: the existing static `{ kind, label }` entry for an annotation kind, which must now also work when the target is a transclusion.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Right-clicking any rendered transclusion, in every state, opens the editor context menu in 100% of cases covered by tests, and the native menu is suppressed.
- **SC-002**: A host can add a "Turn into work item"-style item visible only on transclusions of task-list blocks using only the package's public API and no work-item code in the package.
- **SC-003**: Existing hosts that supply no new configuration see no behavior change: all existing selection-menu tests pass unmodified.
- **SC-004**: An annotation created from a transclusion remains attached to that transclusion after save and reload of the host document, and none is attached to the source document.
- **SC-005**: The host callback receives the full target descriptor, including a correct `nodeKey`, for 100% of transclusion menu invocations in tests.

## Assumptions

- Block-type scoping needs the resolved block's type to be known at menu time. If that information is not currently exposed by the transclusion resolution path, exposing it is in scope as read-only metadata. It is not a change to how transclusions resolve or render.
- "Chat about this…" passes the plain-text content of the resolved block (the same text the user sees), not markdown source.
- When the click lands in a transclusion, the transclusion target takes precedence over any existing text selection.
- Annotation anchoring on an embed node is assumed to be feasible within the existing annotation model. Research should confirm this. If it is not, the minimum fallback is to omit annotation kinds on transclusion targets, and that change would be recorded in the ADR.
- The menu does not suppress the native menu when it has nothing to show.
- Item ordering: built-in items first, then host-registered transclusion items, separated by a divider.
- The choice between a predicate on the affordance and a host callback that returns items per target is left to the Plan stage (FR-015).

## Out of Scope *(optional)*

- Editing transcluded content in place.
- Any work-item knowledge, UI or creation logic in the editor package. That lives in the host app.
- Changing how transclusions resolve or render.
- Context menus for other decorator nodes (diagrams, images, etc.), except where the same code path covers them for free.
- Keyboard-invoked context menu (Menu key, Shift+F10) on transclusions. A follow-up issue may cover it if the existing text menu does not already support it.

## Source References *(optional)*

- Issue #119 / ADR-119: block transclusion (`![[file#^id]]`)
- Issue #192 / ADR-192: transclusion source-badge affordance
- ADR-077: contextMenu-surfaced annotation kinds
- `docs/editor-api.md`: public editor API documentation
