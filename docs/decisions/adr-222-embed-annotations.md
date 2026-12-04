# ADR-222: Annotations on Transcluded Blocks Anchor on the Embed Reference

**Date:** 2026-12-04
**Status:** Accepted
**Supersedes:** none
**Amends:** ADR-219 (annotation kinds are now offered on transclusions; see the dated block there), ADR-077 (the capture and placement machinery is no longer text-node-only; see the dated block there)
**Issue:** #222 (verveguy/liminis-editor)

## Context

ADR-219 made the editor context menu open on a block transclusion
(`![[file#^id]]`, ADR-119) but deliberately offered no annotation kinds there,
because the annotation machinery could not place an annotation on an embed:

- capture reads the native text selection, and an embed is an inline
  `DecoratorNode` that no text selection covers, so dispatching the existing
  command would capture a stale selection elsewhere in the document;
- reload placement maps an offset range onto the mapper's `OffsetSpan`s, which
  only record `TextNode`s, so an embed annotation would have been captured and
  then silently lost its marker.

This record closes that gap: every configured `contextMenu` kind is offered on a
transclusion in every state, and the resulting annotation belongs to the embed in
the **host** document, survives save and reload, and never refers to text inside
the source document.

## Decision

1. **The anchor is the existing `AnchorFields` shape; nothing is widened.**
   For an embed annotation `targetText` is the exact raw reference as it appears
   in the host markdown (`![[notes#^abc]]`, including any `|alias`);
   `prefixContext`, `suffixContext`, `blockType` and `occurrenceIndex` are
   captured the usual way, so two identical references in one document are
   distinguished by `occurrenceIndex` (FR-005). `ANCHOR_SCHEMA`, `Anchor` and
   `AnchorFields` are unchanged, host-side `resolveAnchors` works unmodified, and
   anchors persisted before this change validate and place exactly as before.

   There is **no discriminator field**. "Embed annotation" means that
   `targetText` is exactly one embed reference. A new optional field such as
   `targetKind?: 'embed'` was rejected: a consumer on the previous zod schema
   would silently strip the unknown key on parse and lose the discriminator on a
   round trip. Widening the closed `blockType` enum was rejected harder, since an
   older consumer would *reject* the whole anchor — the same reasoning ADR-219
   used to keep `TransclusionBlockType` separate.

2. **Capture: an optional `nodeKey` on the existing command.**
   `OPEN_ANNOTATION_COMPOSER_COMMAND` takes `{ kind: string; nodeKey?: string }`.
   With a `nodeKey` the `AnnotationPlugin` handler reads no native selection,
   takes `rect` from the embed's element, wraps the `TransclusionNode` in a
   `MarkNode`, and then follows the unchanged read-back path (microtask →
   `readAnchorFields` → `retainMarkOnCreate` → `onCreateAnnotation`). Without it
   the text path is unchanged. A sibling command was rejected: the optional field
   is back-compatible for a public command, and one handler is one thing to keep
   correct. The key must name a live `TransclusionNode`, otherwise the handler
   logs a warning and declines.

3. **The marker is the existing `MarkNode`, wrapped around the embed.**
   That reuses marker styling, activation, scroll-to, rects, removal, the overlap
   resolver and the sentinel-based anchor read-back (`isHoistableConstruct`
   already contained `TransclusionNode`). A second annotation on the same embed
   adds its id to the same mark.

4. **Placement matches by ordinal, not by offset.**
   `OffsetSpan` gains optional `kind: 'embed'` and `ordinal`, recorded for every
   `wikiEmbed` and numbered in source order after the sort. `$resolveAnchorPlacement`
   first locates `targetText` as before. If the located range is exactly one of
   the embed references that `findEmbedReferences` (the parser's own recognition
   rules, with code spans masked) finds in the markdown, it takes the embed
   branch: the reference's ordinal selects the span, and the span's node must be a
   `TransclusionNode`. Ordinals are used because the parser's `position` offsets
   are in normalised coordinates (wiki-link pipe escaping shifts them), so an
   aliased embed's span cannot be compared with a raw-markdown range, and fixing
   that generally would change text placement. If the number of references and the
   number of embed spans disagree the placement **declines** — never mis-places.
   `pointAtMarkdownOffset` ignores embed spans, so text placement is unchanged.
   Embed keys, like absolute text offsets, survive earlier placements' text splits,
   so the two-phase batching holds for mixed batches.

5. **An embed directly under a list item stays inline on export.**
   `convertListItemNode` used to send it to the block dispatcher, which has no
   phrasing slot for the mark's sentinel token, so capture on `- ![[f#^id]]`
   returned `anchor: null`. It now keeps the embed inline, like a block anchor,
   and `hoistedTokenReachesOutput` allows it. Unannotated output is unchanged
   (pinned by tests and the round-trip corpora).

6. **Menu.** On a transclusion every configured `contextMenu` kind except
   `correction` is offered, in all four states, after "Chat about this…" and
   `correction`, in the same group and before the divider and host items;
   choosing one dispatches `{ kind, nodeKey }`. The menu now opens on an
   unresolved, circular or depth-exceeded embed when such a kind is configured.

7. **`correction` is unchanged.** It stays on the legacy panel only: resolved
   state only (the panel needs the block's text), no command dispatched, shown
   once. ADR-077 gives it no durable anchor and no marker, and a host kind
   literally named `correction` would otherwise run the generic flow and the
   legacy panel from one click (the ADR-077 caveat).

8. **Marker rendering.** `AnnotationMarkerPlugin` adds `annotation-mark-embed` to
   a mark whose only child is a `.editor-transclusion`. The embed paints an
   opaque background of its own, so the look is an outline (solid for
   `highlight`, dashed for `squiggle`) rather than a background, with active and
   dark-theme variants. A click that starts on a link or button inside the embed
   (the `↗` badge, a nested link) keeps its own behaviour and does not activate
   the annotation.

## What this costs

- **Embed annotations are implicit in the anchor.** A host that does not know
  about embeds sees an ordinary anchor over a markdown string and will not crash,
  but cannot tell it from a text annotation whose text happens to equal an embed
  reference. In practice a text range cannot be exactly an embed reference.
- **Host-side fuzzy re-attachment can pick the wrong embed.** `resolveAnchors`
  (host-run) scores similarity, and a reference whose block id changes by a
  character can score above `REATTACH_THRESHOLD` and `re-attach` to a *different*
  embed. This package's own placement is exact-string, so it never guesses, but it
  cannot prevent the host's resolver from handing it a different target text.
- **`correction` is not available on unresolved, circular or depth-exceeded
  embeds.** It needs the block's text. "Every configured kind in every state"
  therefore excludes `correction`, which is the one kind that has never taken the
  generic path.
- **Cut-and-paste or native drag of an annotated embed drops its marker** until
  the next load, because `MarkNodePastePlugin` unwraps marks on paste. A Lexical
  node move keeps it.
- **Placement declines in odd documents.** If the embed references the parser
  recognised and the references found in the markdown differ in number (for
  example an embed in a construct mdast does not parse as an embed), embed
  annotations in that document get no marker rather than a wrong one.
- **A text annotation whose range starts in the run directly before an embed is
  still not placed correctly.** That is existing behaviour: the mapper drops the
  span of a text node that ends in the `!` of an embed because its trimmed value
  no longer matches its position width. It affects text annotations, not embed
  ones, and is left as it was.
- **One existing test changed.** "does not offer other annotation kinds on a
  transclusion" pinned the ADR-219 restriction and was replaced; no other
  existing test was modified.
- **Public surface.** The command payload gains an optional field and
  `OffsetSpan` (not exported from the package barrel) gains two optional fields.
  `ANCHOR_SCHEMA`, `Anchor` and `AnchorFields` are unchanged. This is additive and
  releases as a patch under `## Unreleased`.
- Annotations on text *inside* the transcluded block, keyboard-invoked menus,
  dismissal on scroll and dynamic host items remain out of scope, as in ADR-219.

## References

- Issue #222; ADR-219 (transclusion context menu), ADR-077 (annotation kinds and
  the `correction` caveat), ADR-119 (block transclusion), ADR-075 (curated export
  surface)
