# ADR-227: A Genuine Wikilink Is Saved From the Text the Author Wrote, Not Re-Derived From Its URL

**Date:** 2026-12-04
**Status:** Accepted
**Supersedes:** none
**Amends:** ADR-119 (FR-013: `![[file]]` with no block id; see the dated block there)
**Issue:** #227 (verveguy/liminis-editor)

## Context

On import a wikilink becomes a `CustomLinkNode` whose URL is *derived* from the
target (`Note` → `Note.md`, `data.json` stays `data.json`), plus a boolean
saying it came from `[[…]]` syntax. On export `convertLinkNode` rebuilt the
`[[…]]` text from that URL and the rendered text, and re-emitted wikilink
syntax only when the URL looked like a note (`isWikiLinkUrl`: a `.md`, an
anchor, a directory). The URL was the only record of the target, so:

- `[[data.json]]`, `[[image.png]]`, `[[folder/file.csv]]` and
  `[[data.json|My data]]` were saved as ordinary markdown links, and
  `[[work:a.json]]` as the autolink `<work:a.json>`;
- the block id of `[[data.json#^b1]]` was dropped;
- `[[Note.md]]` could not be told from `[[Note]]`, so it became
  `[[Note|Note.md]]`;
- `![[image.png]]` was parsed as text `!` plus a link (ADR-119 FR-013), and the
  stringifier escaped the `!`, destroying the embed marker.

Every one of these is a rewrite of the user's file with no user action.

## Decision

1. **The link node records what was written.** `CustomLinkNode` gains an optional
   `__wikiSource` (`wikiSource` in Lexical JSON, omitted when absent): the raw
   target including any `.md`, the `#^blockId`, the alias and *whether one was
   written*, and the embed marker. It sits alongside, not instead of, the
   derived `__url`, `__blockId` and `__wikiAliasState`, which navigation, the
   existence check and the inline reference chips (ADR-223) keep reading.
2. **Export re-emits an unedited genuine wikilink from the record.** It no longer
   consults `isWikiLinkUrl` and does not depend on `wikiLinkPromotion` (as for
   every genuine wikilink, #951). A link with a title skips the record, since
   wikilink syntax has no title slot.
3. **An edited link stays a wikilink.** The record also holds a snapshot of the
   derived state it was recorded with — URL, text, a signature of the text
   formatting (blind to how runs are split, so an annotation `MarkNode` is
   transparent), and block id. At export, any difference means the user changed
   the link, so the record is not replayed verbatim; the wikilink is rebuilt
   from the link's current state instead. Typing inside a link changes only the
   child `TextNode`, which a setter on the link would never see, hence
   compare-at-export rather than clearing a flag. The rebuild rules:
   - **Target:** `source.target` if the URL is unchanged; otherwise derived from
     the new URL, with a `.md` suffix kept only if the written target had one.
     `isWikiLinkUrl` does not gate this.
   - **Alias:** if text and formatting are unchanged (only the URL or block id
     moved) the written alias, or its absence, is kept — `[[data.json]]`
     re-pointed at `other.json` is `[[other.json]]`. Otherwise the current text
     is the alias when it differs from the target or is formatted.
   - **Block id:** the node's current block id.
   - **Embed marker:** `source.embed` is always emitted as `!`; no edit removes it.
   - **Outside URL:** only a URL pointing outside the vault (`scheme://`,
     `mailto:`, `tel:`, … — not a `prefix:id` reference) falls back to a
     markdown link; an embed becomes `![text](url)`, so it still embeds.
4. **The parse layer stops erasing two facts.** The vendored
   `mdast-util-wiki-link` sets `data._aliasWritten` when an alias token was
   present (it overwrote `alias` with the target, so `[[a]]` and `[[a|a]]` were
   identical). `resolveWikiEmbeds` sets `data._embed` on a `![[file]]` with no
   block id instead of restoring a text `!`. `stringifyMarkdown` honours both.
5. **A link created any other way has no record** (pasted HTML, the toolbar,
   `$createCustomLinkNode`) and follows today's derivation, as does saved state
   from before this change.

## Consequences

**Good:** opening and saving a note no longer changes its wikilinks; the block
id and the embed marker are no longer lost; the `.md` suffix is no longer
stripped and compensated with an alias; the former known defect
`other-wikilink-blockid-md-extension-stripped` is now an ordinary fixture.

**Bad / accepted:**

- **An edited link need not round-trip to its original spelling.** Changing its
  text, formatting or address rebuilds it from its current state, so a link
  edited and then restored by hand may save with a different but equivalent
  spelling (an alias where none was written, or the reverse).
- **An edited wikilink is rebuilt, not replayed, so an unrecognised URL shape is
  guessed.** A URL changed to something extension-less (`foo`) saves as `[[foo]]`,
  which re-imports with `.md` appended.
- **A wikilink wrapped in outer emphasis (`*[[Note]]*`) counts as edited.** The
  wrapper changes the link's text format, so the result is the alias form
  (`[[Note|*Note*]]`), exactly as before this change. Detecting "format added by
  an enclosing wrapper, not by the user" was judged not worth the complexity; the
  cost is that this case is still not byte-identical.
- **An alias-less link cannot take annotation sentinels.** The recorded alias slot
  is the only place annotate mode can put them; inventing an alias would change
  bytes outside the bracketed span. This is the same known gap as before.
- **`![[file]]` renders as an ordinary link, without its `!`**, in the editor.
  Only the saved text is preserved; rendering it as an embed is out of scope.
- **One more persisted Lexical field and two more mdast `data` fields**
  (`_aliasWritten`, `_embed`) become part of the contract for `./markdown`
  consumers. Both are optional and additive.
- **`parse → stringify` changes for `[[a|a]]`.** It used to normalise to `[[a]]`;
  it now keeps its alias. This is intended.
- **The vendored `to-markdown.ts` is not updated.** The editor does not use it,
  but a `./markdown` consumer serialising with `wikiLinkToMarkdown` keeps the old
  alias limitation and has no `!` support for a block-id-less embed.
- **Vendored-file divergence count goes from five to six.**

## Alternatives considered

- **Store the raw `[[…]]` string.** Simpler, but opaque: export would have to
  re-parse it and could not feed the annotate-mode alias slot. A structured record
  maps onto the existing mdast `data` shape and reuses the stringify path.
- **Clear the record from a setter or node transform when the link is edited.**
  Misses typing, which changes only the child text node.
- **Retype a block-id-less `![[file]]` to `wikiEmbed`.** `wikiEmbed` is documented
  as always carrying a block id and the mapper treats one without as malformed
  (ADR-119); a flag on `wikiLink` touches no `wikiEmbed` consumer.
- **Recover alias presence in `parse.ts` before `fromMarkdown`.** Needs offset
  bookkeeping across the pipe-escape and empty-alias pre-passes; one assignment in
  the vendored file is smaller.
