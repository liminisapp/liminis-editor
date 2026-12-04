# ADR-223: Host-Registered Inline Reference Chips for `[[prefix:id]]` Wikilinks

**Date:** 2026-12-04
**Status:** Accepted
**Supersedes:** none
**Amends:** ADR-192 (transcluded wikilinks may now render as chips; see the dated block there)
**Issue:** #223 (verveguy/liminis-editor)

## Context

A host embedding the editor wants to reference its own entities from a note,
written `[[work:wi-x]]`. Until now every wikilink was a link to a note: the
reference rendered as a link to a note literally named `work:wi-x`, the
existence check flagged it as broken, and a click went through the file-open
flow. Issue #223 implements the community request recorded in #220.

The package must stay host-agnostic (ADR-075): it may not learn about work
items, assignees or statuses. The stored form must stay an ordinary wikilink so
documents round-trip byte for byte and degrade gracefully in any tool that does
not know the prefix.

## Decision

1. **Registration goes through the host seam.** `EditorHostServices` gains
   `inlineReferences?: readonly InlineReferenceRegistration[]`:

   ```ts
   interface InlineReferenceResolution {
     state: 'resolved' | 'unresolved'
     label?: string   // ignored when unresolved; the chip shows the id
     status?: string  // opaque to the package
   }
   interface InlineReferenceRegistration {
     prefix: string
     resolve(id): InlineReferenceResolution | Promise<InlineReferenceResolution>
     subscribe?(id, onChange): () => void
     onClick(id): void
   }
   ```

   Absent (the default) means the feature is off, like every other optional
   member. `prefix`, `label` and `status` are opaque strings.

2. **The registry is read by identity.** `resolveHostServices` passes the array
   through and the index is memoized on its identity. A host changes the
   registry by passing a new `services` object. Mutating the array in place is
   unsupported. Duplicate prefixes: the first wins, with a warning. A prefix that
   is empty or contains `:` or whitespace can never match and is ignored with a
   warning. Matching is exact and case-sensitive on the text before the first
   `:` of the target.

3. **The chip is a presentation layer over the existing anchor; the node model
   is untouched.** A registered reference stays a `CustomLinkNode` in Lexical
   state, so the mapper, the serializer and the round-trip do not change. The
   decision "is this a chip?" is made at render time from the current registry,
   by `InlineReferencePlugin`, which writes attributes and a class onto the
   existing `<a data-wiki-link>` (`data-inline-ref`, `data-ref-id`,
   `data-ref-state`, `data-ref-label`, `data-ref-status`, `role="button"`,
   `contenteditable="false"`, `aria-label`). CSS hides the anchor's own text
   with `font-size: 0` and draws the chip from the data attributes. The
   resolved label is therefore never written into the Lexical text child, which
   removes the main data-loss hazard: `convertLinkNode` decides whether an alias
   exists by comparing that text with the target.

   Rejected alternatives:
   - *A portal or overlay on the anchor.* Lexical's reconciler removes DOM
     children it does not manage inside the root.
   - *A different node type chosen at import time.* The mapper is synchronous,
     headless and registry-independent, and a runtime registry change must not
     alter the document, which is the Lexical state.
   - *Static DOM from `createDOM`.* It cannot subscribe or hold state, and it
     cannot see the host context.

4. **The raw id is derived from the URL form with the serializer's own inverse
   rules**, not from a new node field: `.md#` becomes `#`, a trailing `.md` is
   stripped, anything else is unchanged. The id a chip shows is therefore the
   id that would be saved, and `clone`, JSON and DOM export stay untouched.

5. **One predicate, four consumers.** `matchInlineReference` (in
   `inline-reference.ts`) is shared by the chip plugin, `LinkClickPlugin`,
   `WikiLinkExistencePlugin` and the transclusion chip, so they cannot
   disagree. A target is a reference only if its prefix is registered and its id
   is non-empty with no whitespace (`work: spaced` stays an ordinary wikilink),
   contains no `#`, does not end in `/`, does not start with `//`, and the link
   is not block-scoped (`#^`). Consumers call the predicate rather than read an
   attribute the chip plugin wrote, which avoids an ordering race with the
   existence plugin's 300 ms debounce.

6. **Lifecycle.** `observeInlineReference` emits `loading` immediately, calls
   `resolve` (sync or async) and `subscribe`, and returns a `dispose`. A sync
   throw or a rejection becomes `unresolved` (the chip shows the id) with a
   warning; a never-resolving promise stays `loading`. A value pushed by the
   subscription wins over a later initial-resolve result. After `dispose`
   nothing is reported and the host unsubscribe has been called once. One
   subscription per chip; there is no cross-chip sharing.

7. **Click.** A plain click calls `onClick(id)` in editable and read-only mode
   alike, and nothing else happens: no file navigation, no file creation.
   `LinkClickPlugin` returns early for a matching anchor. A chip is
   `contenteditable="false"` and atomic: Backspace or Delete next to it removes
   the whole link node. The chip is also keyboard-operable: it carries
   `role="button"` and `tabindex="0"`, and Enter or Space on a *focused* chip
   calls `onClick(id)` too (Cmd, Ctrl and Alt excluded), so the host handler can
   fire without a mouse event. Because `tabindex` would otherwise let a mouse
   press move DOM focus onto the anchor, away from the editable root, the
   plugin cancels `mousedown` on a chip; keyboard focus (Tab) is unaffected, and
   typing after a click keeps working.

8. **Existence check.** `WikiLinkExistencePlugin` skips registered references
   and only those, removes any stale `editor-link-broken` class from them, and
   clears its cache when the registry changes, so registering a prefix un-flags
   links and removing it re-checks them.

9. **Transclusion.** Transcluded blocks are rendered by a bespoke renderer
   outside Lexical, so they get their own chip: `TransclusionWikiLink` in
   `nodes/InlineReferenceChip.tsx`, a real React component (a `span`, not an
   anchor) that reads the registry through `useEditorHost`. It is imported only
   from `transclusion-render.tsx`, behind `TransclusionNode`'s dynamic import,
   so a document without transclusions loads none of it. A guard test in
   `nodes-subpath.test.ts` pins that boundary, because the existing graph walk
   only follows static imports. Unregistered targets render the same
   live link as before (ADR-192).

10. **Alias.** `[[work:wi-x|Alias]]` keeps its alias on save; the chip ignores
    it and shows the host label (or the id while loading or unresolved).

11. **`extractBlockPlainText` is unchanged.** A chip in a transclusion
    contributes alias-or-raw-target to the "Chat about this…" text, not the
    resolved label, which is async, host-owned and unavailable in that pure
    function.

## What this costs

- **A registered prefix shadows notes literally named `<prefix>:…`.** While
  `work` is registered, `[[work:something]]` cannot navigate to a note named
  `work:something`, and is never existence-checked. Removing the registration
  restores the old behaviour. This is the capability the decision removes.
- **Chip text is not editable in place.** The chip is atomic. To change a
  reference the user deletes the chip and writes a new one. There is no
  authoring UX (autocomplete, picker); that is out of scope.
- **Chip text lives in CSS pseudo-elements in the main editor**, so it is not
  selectable or copyable there; copying the chip copies the underlying
  wikilink text. Inside a transclusion the chip text is real DOM text.
- **A plain click is host-only.** The caret cannot be placed on a chip by
  mouse, and the Cmd/Ctrl-click file-open flow does not apply to chips.
- **Ids with `#`, a trailing `/`, a leading `//`, or whitespace, and
  block-scoped (`#^`) links, are not references.** They cannot be derived
  reliably from the URL form, or are ambiguous with note-link syntax.
- **`.md` ambiguity.** `[[work:a.md]]` and `[[work:a]]` both produce the URL
  `work:a.md`, so the id `a.md` is indistinguishable from `a`. The serializer
  already had this ambiguity.
- **Extension-like ids are not round-trip safe.** `[[work:a.json]]` is turned
  into an autolink `<work:a.json>` on save by the existing mapper, because
  `isWikiLinkUrl` only recognises `.md`. This is existing behaviour for any
  `[[x:y.json]]`-shaped link and is not changed here; it is deliberately kept
  out of the `220-inline-reference` fixtures. Hosts should avoid ids with a
  recognised file extension. Dotted ids such as `wi-1.2` round-trip.
- **Labels are not in transclusion plain text** (decision 11).
- **Hosts must memoize the `services` object.** The memo keys on identity, so a
  host that builds `services` inline on every render re-resolves and
  re-subscribes every chip on every render.
- **A transient `loading` frame for synchronous resolvers.** The chip shows the
  id (muted) first, then the resolved label. The width can change when the
  label differs from the id, so the "no layout shift" requirement is met only
  to the extent that the id and label are similar in width; it could not be
  measured in the unit-test environment.
- **Not verified in a real browser.** The chip relies on `contenteditable="false"`
  plus `font-size: 0` text inside an editable block. Caret movement, selection
  across a chip and IME input there are Lexical's and the browser's call and
  were verified only in happy-dom. Backspace/Delete are handled explicitly as
  the fallback. A manual pass in the examples app is still advisable.
- **Anchor re-creation.** If Lexical rebuilds an anchor, the chip attributes are
  re-applied on the next update listener tick; a repaint in between could show
  the underlying text for one frame.

## Tokenizer

No tokenizer change was needed. Both the upstream micromark extension and the
vendored mdast utility default the alias divider to `:`, but the editor passes
`|` at parse and stringify time, so `[[work:wi-x]]` keeps `work:wi-x` as its
target with no alias. This is pinned by tests, including one showing that the
vendored serializer's *default* would write `[[work:wi-x|Alias]]` as
`[[work:wi-x:Alias]]`, so the explicit option at each call site must stay.

## References

- ADR-075 — the host seam; the package must not learn host concepts
- ADR-119 — block transclusion and its lazy boundary
- ADR-122 — block-anchor badge (inline badge that preserves round-trip identity)
- ADR-192 — transcluded wikilinks are live links (amended by this ADR)
- ADR-219 — the preceding host extension point, used as the template here
- Issue #223 (this ADR); requester's record #220
