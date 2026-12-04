# Feature Specification: Offer annotation kinds on transcluded blocks, anchored on the embed node

**Feature Branch**: `fabrik/issue-222`
**Created**: 2026-12-04
**Status**: Specified
**Input**: User description: "## Goal

When the context menu opens on a block transclusion (`![[file#^id]]`), offer the configured `contextMenu`-surfaced annotation kinds (ADR-077), as on selected text. The resulting annotation must anchor on the **embed node in the host document**. It must never anchor on text inside the source document, and it must survive save and reload.

This is the follow-up to #219 (PR #221), which deliberately left this unmet: FR-010 and SC-004 of `specs/219-selection-context-menu-does-not-open-on/spec.md`. ADR-219 records why.

## Background

Since #219, right-clicking a transclusion opens the editor menu with:
- \"Chat about this…\"
- `correction` (legacy panel only, no annotation dispatched)
- host-registered `transclusionContextMenuItems`

Every other annotation kind is omitted, because the current machinery can't place an annotation on an embed:
- Capture is selection-based. `OPEN_ANNOTATION_COMPOSER_COMMAND` → `AnnotationPlugin` reads the current `RangeSelection`. A transclusion is an inline `DecoratorNode`, so there is no selection covering it, and dispatching would capture a stale selection elsewhere in the document.
- Placement on reload (`pointAtMarkdownOffset` over the mapper's `OffsetSpan`s) only records `TextNode`s. An annotation anchored on an embed would be captured but never re-placed, and would silently lose its marker after reload.

## Scope

1. **Capture without a text selection.** Extend the command payload, or add a sibling command, so a kind can be created against a target node (the transclusion's `nodeKey`) instead of the current selection. The existing text path must be unchanged.
2. **Anchoring on the embed.** Define how an embed-anchored annotation is represented in `AnchorFields`. For example, the markdown span of the `![[file#^id]]` reference itself in the host document. Decide whether `ANCHOR_SCHEMA` needs widening; it is a zod enum consumed by other repositories, so weigh the compatibility cost and record it.
3. **Placement.** Teach the mapper's `OffsetSpan` output and the reload placement to map an offset range onto a decorator node, so the marker re-places after save and reload.
4. **Marker rendering.** Show that a transclusion is annotated, for example a highlight or outline on the embed's wrapper. Activating the annotation (`activeAnnotationId`, scroll-to) should work as it does for text.
5. **Menu.** On a transclusion target, offer every configured `contextMenu` kind, in every state (resolved, unresolved, circular, depth-exceeded). Remove the ADR-219 restriction.
6. **`correction`.** Decide whether it moves onto the generic path for transclusions or keeps opening only the legacy panel. Keep the ADR-077 caveat about a host kind literally named `correction` in mind.

## Acceptance criteria

- On a transclusion in each of the four states, every configured `contextMenu` kind is offered, and choosing one creates an annotation through the host's `onCreateAnnotation`.
- The annotation's anchor refers to the embed in the host document. Nothing is attached to the source document (SC-004).
- After save and reload of the host document, the annotation re-places on the same embed and its marker is visible. Activating it scrolls to the embed.
- Annotations on ordinary text behave exactly as before. The existing annotation and selection-menu tests pass unmodified.
- Editing the host document around the embed (text inserted before it, the embed moved) keeps the annotation attached, in the same way text anchors behave.
- Docs: amend ADR-219 and ADR-077, update `docs/annotations.md` and `docs/editor-api.md`, and add a CHANGELOG entry. If `ANCHOR_SCHEMA` or other public types change, say so for consumers.

## Out of scope

- Annotations anchored on text *inside* the transcluded block.
- Keyboard-invoked context menus (Menu key, Shift+F10), and dismissing the menu on scroll (both noted in ADR-219).
- Dynamic or async host items (`when(target)` predicates).

## Depends on

#219 / PR #221 (transclusion target detection, the registry and `TransclusionTarget`)."

## Background

Annotations (ADR-077) are created from selected text: the selection context menu offers each configured `contextMenu`-surfaced kind, and choosing one captures the current text selection, hands an anchor to the host's `onCreateAnnotation`, and later re-places a marker from that anchor when the document is reloaded.

Block transclusions (`![[file#^id]]`, ADR-119) are embedded blocks of another document's content. Since #219 (PR #221, merged 2026-12-04) right-clicking one opens the editor menu with "Chat about this…", the legacy `correction` panel and any host `transclusionContextMenuItems`. #219 deliberately did **not** offer the other annotation kinds (its FR-010 / SC-004, recorded in ADR-219 "What this costs"), because:

- Capture is selection-based, and an embed is an inline non-text node that no text selection covers; dispatching the existing compose command from a transclusion would capture a stale selection elsewhere in the document.
- Reload placement only knows how to re-place markers on text. An annotation anchored on an embed would be created but come back without a marker after the document is reloaded.

The result is that users can annotate a paragraph of prose but not a transcluded block, which is a visible gap in a document that mixes both. This issue closes that gap: an annotation on a transclusion belongs to the **embed in the host document** (the reference itself, not the source document's text) and must behave like a text annotation across save, reload and surrounding edits.

Note on dependencies: #219 is merged to `main`; a worktree branched before that merge will not contain its code (transclusion target detection, registry, `TransclusionTarget`), so work must start from a branch that includes it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Annotate a transcluded block from the context menu (Priority: P1)

A user right-clicks a transcluded block in a document and picks one of the configured annotation kinds (e.g. a comment kind). The host's `onCreateAnnotation` is called with an annotation whose anchor identifies the embed in the host document, and the user sees the transclusion marked as annotated.

**Why this priority**: This is the feature. Without it nothing else is observable.

**Independent Test**: Render the editor with a configured `contextMenu` kind and `onCreateAnnotation`, with a resolved transclusion in the document. Right-click it, choose the kind, and assert the host callback receives an anchor referring to the embed's reference in the host document, with no reference to the source document's text, and that the embed shows an annotated marker.

**Acceptance Scenarios**:

1. **Given** a resolved transclusion and one or more `contextMenu` kinds configured, **When** the user right-clicks the transclusion, **Then** the menu lists every such kind (alongside the existing "Chat about this…" and host items).
2. **Given** the menu is open on a transclusion, **When** the user chooses a kind, **Then** the editor runs the same compose/create flow used for text and the host's `onCreateAnnotation` is invoked with an anchor for that embed.
3. **Given** the document contains a text selection elsewhere, **When** the user right-clicks a transclusion and chooses a kind, **Then** the annotation is created on the transclusion and the stale selection is ignored.
4. **Given** the transclusion's source block contains text, **When** the annotation is created, **Then** nothing in the anchor or in the source document refers to text inside the transcluded block.

---

### User Story 2 - The annotation survives save and reload (Priority: P1)

After the host document is saved and reopened, an embed-anchored annotation is placed back on the same embed and its marker is visible; activating the annotation from the host's list scrolls to the embed.

**Why this priority**: An annotation that silently loses its marker after reload is the failure #219 avoided by omission; shipping capture without placement would be worse than not shipping.

**Independent Test**: Create an embed annotation, serialise the document to markdown, load it in a fresh editor with the stored annotation, and assert the marker appears on the same embed; set `activeAnnotationId` and assert the embed is scrolled into view and shown as active.

**Acceptance Scenarios**:

1. **Given** a stored annotation anchored on an embed, **When** the document loads, **Then** the marker is shown on that embed.
2. **Given** the same, **When** the host sets `activeAnnotationId` to it, **Then** the embed is scrolled into view and visibly active, as for text annotations.
3. **Given** a document with the same embed reference appearing more than once, **When** the annotation was created on the second occurrence, **Then** after reload it re-places on the second occurrence.

---

### User Story 3 - The annotation stays attached while the document is edited (Priority: P2)

Editing around an annotated embed (typing before it, moving it) keeps the annotation attached, as text anchors behave.

**Why this priority**: Required by the acceptance criteria and expected of any anchor, but it builds on stories 1 and 2.

**Independent Test**: Create an embed annotation, insert text before the embed, and move the embed; assert the marker remains on the embed and that the anchor re-resolves to the same embed after each edit.

**Acceptance Scenarios**:

1. **Given** an annotated embed, **When** text is inserted before it, **Then** the annotation remains on the embed.
2. **Given** an annotated embed, **When** the embed is moved elsewhere in the document, **Then** the annotation moves with it.
3. **Given** an annotated embed, **When** the embed is deleted, **Then** the annotation is treated like a text annotation whose target is gone (orphaned/unresolved by the existing rules), not left on a different node.

---

### User Story 3b - Kinds are offered in every transclusion state (Priority: P1)

The menu offers the annotation kinds on a transclusion whether it is resolved, unresolved, circular or depth-exceeded.

**Why this priority**: The anchor is the embed reference, which exists in every state; the ADR-219 restriction existed only because of missing machinery, and an annotation must be possible on a broken embed (e.g. "this link is wrong").

**Independent Test**: For each of the four states, right-click the embed and assert every configured `contextMenu` kind is listed and choosing one calls `onCreateAnnotation`.

**Acceptance Scenarios**:

1. **Given** a transclusion in each of the four states, **When** the user right-clicks it, **Then** every configured `contextMenu` kind is offered and choosing one creates an annotation.

---

### User Story 4 - Text annotations are unchanged (Priority: P1)

Annotations on ordinary text, the selection context menu, and the legacy `correction` flow behave exactly as before.

**Why this priority**: This is a change to shared capture and placement machinery used by every existing annotation.

**Independent Test**: The existing annotation and selection-menu test suites pass unmodified.

**Acceptance Scenarios**:

1. **Given** a text selection, **When** the user opens the menu and creates an annotation, **Then** the anchor, marker, reload placement and callbacks are identical to before this change.
2. **Given** anchors persisted before this change, **When** they are loaded, **Then** they are accepted and placed exactly as before.

---

### Edge Cases

- A transclusion nested inside another transcluded block: the target is the outermost embed in the host document (as in #219); the annotation anchors there.
- The same `![[file#^id]]` reference appears several times in a document: each occurrence is distinguishable.
- An embed directly adjacent to text or another embed, or alone in its block: placement must not attach the marker to a neighbouring text node, and a text annotation must not be mistaken for an embed annotation or vice versa.
- Overlapping annotations (see spec 970): an embed may carry several annotations (different kinds, or a text annotation spanning the embed); markers must remain distinguishable and activation must pick the right one.
- The embed's reference is edited so the target file/block changes: the anchor follows the same rules as a text anchor whose text changed (re-resolution may fail, yielding an unresolved outcome rather than a mis-attachment).
- A right-click on a transclusion while a text selection exists: the transclusion wins (as in #219) and the selection is ignored for capture.
- Host registers no `onCreateAnnotation`: behaviour for text kinds is unchanged, and the same applies to embeds.
- A host kind literally named `correction` (ADR-077 caveat): behaves as ADR-077 already specifies; it must not double-appear in the menu.
- A host that does not recognise embed anchors (older consumer, other repository) receives them without a crash.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: On a block transclusion, the context menu MUST offer every configured `contextMenu`-surfaced annotation kind, in each of the states resolved, unresolved, circular and depth-exceeded.
- **FR-002**: Choosing a kind from the menu on a transclusion MUST create an annotation through the same compose/create flow and host `onCreateAnnotation` callback used for text annotations.
- **FR-003**: Creating an annotation from a transclusion MUST capture the transclusion that was right-clicked, never the current text selection, and MUST NOT fail or mis-attach when a text selection exists elsewhere or when none exists.
- **FR-004**: The anchor for an embed annotation MUST identify the embed's reference in the host document. It MUST NOT contain, depend on, or attach anything to text inside the source document.
- **FR-005**: Embed anchors MUST distinguish multiple occurrences of an identical reference in one document.
- **FR-006**: When a document is loaded or re-resolved, an embed annotation MUST be placed on the same embed, and its marker MUST be visible, as text annotations are today.
- **FR-007**: The editor MUST show that a transclusion is annotated (for example a highlight or outline on the embed's wrapper), with marker styling consistent with the configured kind's marker style, and MUST support multiple annotations on one embed.
- **FR-008**: Setting `activeAnnotationId` to an embed annotation MUST scroll the embed into view and show it as active, as for text annotations; selecting the marker MUST activate the annotation as for text.
- **FR-009**: Editing the host document around an annotated embed (inserting text before it, moving it) MUST keep the annotation attached to that embed, matching how text anchors behave under the same edits.
- **FR-010**: Annotations on ordinary text, the text-selection capture path, the selection context menu, and previously persisted anchors MUST behave exactly as before; the existing annotation and selection-menu tests MUST pass unmodified.
- **FR-011**: The ADR-219 restriction (annotation kinds omitted on transclusion targets) MUST be removed; existing built-in and host items ("Chat about this…", `transclusionContextMenuItems`, `onTransclusionContextMenu`) MUST keep their behaviour and ordering.
- **FR-012**: The `correction` kind on a transclusion MUST keep its current behaviour (opening only the legacy correction panel with the block's text, resolved state only, no annotation dispatched) and MUST NOT be offered twice.
- **FR-013**: The change MUST be backward compatible for consumers of the public anchor types and schema: anchors produced before this change MUST still validate, and any change to `ANCHOR_SCHEMA`, `AnchorFields`, the compose command payload or other public types MUST be recorded for consumers, including the compatibility cost of widening a schema consumed by other repositories.
- **FR-014**: Documentation MUST be updated: ADR-219 and ADR-077 amended with dated amendment blocks (not rewritten), `docs/annotations.md` and `docs/editor-api.md` updated, and a CHANGELOG entry added under `## Unreleased`.

### Key Entities *(if applicable)*

- **Embed annotation**: An annotation whose target is a block transclusion node in the host document rather than a run of text. Anchored on the embed's reference (`![[file#^id]]`) in the host markdown.
- **Anchor / `AnchorFields`**: The durable, content-relative description of an annotation's target, persisted by the host; today text-only.
- **Transclusion target**: The #219 notion of the right-clicked embed (node key, file, block id, resolved state, block type).
- **Marker**: The visual indication that a target is annotated, today applied to text ranges; needs an embed form.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a transclusion in each of the four states (resolved, unresolved, circular, depth-exceeded), 100% of configured `contextMenu` kinds are offered and choosing one results in exactly one `onCreateAnnotation` call.
- **SC-002**: For every embed annotation created, the anchor refers only to the host document's embed reference; zero annotations or anchor fields refer to text inside, or attach anything to, the source document (satisfies the unmet SC-004 of #219).
- **SC-003**: After serialising and reloading the host document, 100% of embed annotations re-place on the same embed with a visible marker, including when the same reference occurs multiple times.
- **SC-004**: After text is inserted before an annotated embed, or the embed is moved, the annotation remains on that embed in 100% of tested cases.
- **SC-005**: The existing annotation and selection-menu test suites pass without modification, and anchors persisted before this change load and place identically.
- **SC-006**: Setting `activeAnnotationId` to an embed annotation scrolls the embed into view and marks it active.

## Assumptions

- #219 / PR #221 is merged and its machinery (`TransclusionTarget`, the transclusion registry, target detection) is the foundation; the working branch must include it.
- The anchor for an embed is the host-document markdown span of the embed reference, as the issue suggests; the exact representation, whether `ANCHOR_SCHEMA` is widened or the anchor is expressed within the existing shape, and the capture mechanism (extended payload vs. sibling command) are decisions for Research/Plan, subject to FR-013.
- Release impact follows CLAUDE.md: an additive, backward-compatible change is released as a patch under `## Unreleased` and does not bump an already-unreleased version; if a public type must change incompatibly, that is called out for consumers and the release slot is reconsidered.
- `correction` stays on the legacy-panel-only path for transclusions (ADR-077 gives it no durable anchor and no marker), which preserves #219's shipped behaviour and avoids a visible regression; a host kind literally named `correction` keeps ADR-077's existing semantics.
- Marker visuals may be chosen by the implementer (highlight, outline, etc.) provided they follow the configured marker style and are visible in every transclusion state.
- Embed annotations in states where the source cannot be resolved are still valid: the anchor concerns the reference in the host, not the source content.
- Orphaned anchors (embed deleted or reference changed) follow the existing text-anchor resolution outcomes.

## Out of Scope *(optional)*

- Annotations anchored on text inside the transcluded block.
- Keyboard-invoked context menus (Menu key, Shift+F10), and dismissing the menu on scroll (both noted in ADR-219).
- Dynamic or async host items (`when(target)` predicates).
- Moving `correction` onto the generic annotation path for transclusions.

## Source References *(optional)*

- `specs/219-selection-context-menu-does-not-open-on/spec.md` (FR-010, SC-004) and `docs/decisions/adr-219-transclusion-context-menu.md` ("What this costs"), on `main`
- `docs/decisions/adr-077.md` (annotation kinds, `correction` caveat), `docs/decisions/adr-119-block-transclusion.md`
- `docs/annotations.md`, `docs/editor-api.md`
- PR #221 (merged 2026-12-04)
