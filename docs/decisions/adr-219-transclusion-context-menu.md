# ADR-219: Context Menu on Transcluded Blocks

**Date:** 2026-12-02
**Status:** Accepted
**Supersedes:** none
**Amends:** ADR-077 (contextMenu kinds are not offered on transclusion targets; see the dated block there)
**Issue:** #219 (verveguy/liminis-editor)

## Context

The selection context menu (`SelectionContextMenuPlugin`) opened only for a
non-collapsed Lexical `RangeSelection` with non-blank text. A block transclusion
(`![[file#^id]]`, ADR-119) is an inline `DecoratorNode`: its rendered block is
React content outside the Lexical text model, so a right-click on it never
produced such a selection and the user got the native menu. A host app needs
a "Turn into work item" action on transcluded task blocks, and the editor must
provide the extension point while staying unaware of work items.

## Decision

1. **A second target kind.** The handler first looks for
   `closest('.editor-transclusion')` and resolves the embed with
   `$getNearestNodeFromDOMNode`. Only the outermost embed is a Lexical node, so
   nested transclusions resolve to it. The transclusion target wins over any
   text selection. The badge and nested links bubble to the same span, so they
   need no special handling. The text-selection path and the existing
   `onSelectionContextMenu` / `SelectionContextMenuEvent` are unchanged.

2. **Declarative host items, not a callback.** A host passes
   `transclusionContextMenuItems: { id, label, blockTypes?, onSelect(target) }[]`
   and an optional `onTransclusionContextMenu({ position, target })` fired when
   the menu opens. The alternative, `getContextMenuItems(target) => items`, was
   rejected: it runs host code on every right-click, may be async or slow, and
   hides the item set from the editor, whereas `preventDefault()` has to be
   decided synchronously and only when something will render (FR-012).
   Static items make that check trivial.

3. **Block-type scoping through a new vocabulary.** `TransclusionBlockType` is
   `paragraph | heading | list-item | task-item | code | blockquote | table | other`,
   derived from the first child of the resolved markdown's mdast root (a list's
   first item decides `task-item` vs `list-item`). It is deliberately separate
   from `annotations/block-structure.ts`'s `BlockType`, so `ANCHOR_SCHEMA`, a zod
   enum consumed by other repositories, is not widened. A scoped item is never
   shown when the type is unknown.

4. **A registry for resolved data.** Resolved text and block type exist only
   inside `TransclusionComponent`, and a fresh `resolveTransclusion` call is async.
   The component therefore publishes its committed state into a per-editor
   `WeakMap` keyed by node key (`transclusion-registry.ts`), and the plugin reads
   it synchronously. `resolveTransclusion`'s `string | null` contract, and how
   transclusions resolve and render, are untouched; the resolved render state
   gains read-only `plainText` and `blockType`.

5. **Built-in items on a transclusion.**
   - "Chat about this…" when `onSelectionContextMenu` is set and the block is
     resolved with non-blank text; it passes the plain text as `selectedText`.
   - The `correction` kind, when configured and resolved, opens the legacy panel
     with that text. It does **not** dispatch `OPEN_ANNOTATION_COMPOSER_COMMAND`:
     there is no selection to capture, and `AnnotationPlugin` would read a stale
     one elsewhere in the document.
   - Layout: built-ins, a divider, host items. No items means no `preventDefault()`.

6. **Plain text comes from the mdast, not the DOM.** That keeps the `↗` badge, the
   checkbox and the bullet out of the text. Link nodes contribute their label,
   list items and blocks are joined by newlines.

## What this costs

- **Annotation kinds are not offered on transclusions (FR-010, SC-004 not met).**
  The spec's fallback applies. Embed-anchored annotations are not feasible within
  the current machinery: placement on reload (`pointAtMarkdownOffset` over
  `OffsetSpan`s) only records `TextNode`s, so an annotation anchored on an embed
  would capture but never re-place, silently markerless after reload. Doing it
  properly means extending the command payload, `AnnotationPlugin`'s
  selection-based capture, the mapper's `OffsetSpan` output and `AnchorFields`.
  A follow-up issue is needed. Only `correction`'s legacy panel is available.
- **Scoping is by block type only.** A host cannot scope by `file`, by text, or
  dynamically, and cannot return items asynchronously. A synchronous
  `when(target)` predicate is a possible later addition.
- **`TransclusionBlockType` is public surface** that has to grow with the
  renderer's block shapes; anything unrecognised is `other`.
- **Stale snapshots.** The registry holds what the component last committed,
  which can be up to 300 ms behind an edit (the re-resolve debounce). A
  right-click before the first resolve completes finds no snapshot and is treated
  like an unresolved target: identity only, no Chat, no scoped items.
- **Nested embed text is omitted.** A block that is only a nested embed has empty
  plain text, so it gets no "Chat about this…".
- **No scroll dismissal.** The spec mentions it, but the existing menu only
  closes on outside mousedown and Escape; matching it means not adding scroll
  handling.
- **Not verified in a real browser.** jsdom/happy-dom fire `contextmenu` on the
  decorator DOM directly; Electron's native right-click selection behaviour on
  `contenteditable=false` content is untested. A manual check in the host app is
  advisable.
- Keyboard-invoked context menus (Menu key, Shift+F10) are not covered.

## References

- Issue #219; ADR-119 (block transclusion), ADR-192 (source badge), ADR-077
  (contextMenu-surfaced annotation kinds), ADR-075 (curated export surface)

> **Amended 2026-12-04 — annotation kinds are now offered on transclusions
> ("What this costs", first bullet, no longer holds).** #222 (ADR-222) extended
> the command payload with an optional `nodeKey`, taught the mapper's
> `OffsetSpan` output and reload placement to map a reference onto a
> `TransclusionNode`, and anchors the annotation on the embed's reference in the
> host document with no change to `ANCHOR_SCHEMA`. Every configured `contextMenu`
> kind is now offered in all four states (resolved, unresolved, circular,
> depth-exceeded). Decision 5's `correction` behaviour stands unchanged: legacy
> panel only, resolved only, no command dispatched. The reasons for not
> dispatching are still the ones above, plus the ADR-077 double-fire caveat.
