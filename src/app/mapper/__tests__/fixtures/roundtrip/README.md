# Markdown round-trip fixture corpus

This directory is the fixture corpus for `fixture-roundtrip.test.ts`. Each fixture is
run through the real production pipeline — `parseMarkdown` -> `importMarkdownToLexical`
-> `exportLexicalToMdast` -> `stringifyMarkdown` — with no edit applied, and the result
is asserted against either the original input or a companion expected-output file.

## Adding a fixture

Drop a `<name>.md` file anywhere under this directory (subdirectories are fine — they
just group tests in the report). No test code needs to change; the file is discovered
automatically the next time the suite runs.

- **No companion file**: the round-tripped output must be byte-identical to the input.
  Use this for constructs the pipeline currently handles faithfully.
- **`<name>.expected.md`**: when the round-tripped output legitimately differs from the
  input (a normalization the pipeline performs, or a documented current defect), add a
  sibling file with the same stem and an `.expected.md` extension containing the actual
  round-tripped output. The suite asserts against this file instead of the input.
- **`<name>.error.txt`**: if `roundTrip()` is expected to throw for a fixture, add a
  sibling `.error.txt` containing a substring of the expected error message. The suite
  asserts the promise rejects with a matching error instead of comparing output text.
- **`<name>.idempotence-exempt.txt`**: every fixture that round-trips *successfully* has
  its output (input-or-`.expected.md`, whichever applies) round-tripped a second time with
  no edits, and that second pass must be byte-identical to the first (see "Idempotence"
  below). Fixtures with an `.error.txt` sidecar are excluded by construction — they have
  no first-pass output to feed back, so the assertion does not apply to them. If a
  fixture's *first-pass* output is legitimately, pre-existingly non-idempotent for reasons
  unrelated to what the fixture is testing, add a sibling `.idempotence-exempt.txt`
  containing the reason; the suite skips the second-pass assertion for that fixture only.
  An exemption file that exists but is empty is a hard error — the reason is mandatory.
  This is not a general escape hatch — it exists for one documented case today (see the
  `902-list-item-double-hard-break*` section below).
- **`<name>.export-options.json`**: most fixtures exercise the pipeline's default export
  configuration. If a fixture needs a non-default `ExportOptions` value (e.g.
  `{"wikiLinkPromotion":"off"}`), add a sibling `.export-options.json` file containing the
  JSON object to pass as `roundTrip()`'s `exportOptions`. It's read by `discoverFixtures`
  and threaded through both the first-pass and second-pass (idempotence) round trips, so
  the non-default configuration applies consistently to a fixture's whole test. Absent, a
  fixture gets `{}` — today's default behavior. See the `951-no-wiki-link-promotion/`
  section below for the fixture group that uses this.

A file is only picked up as a fixture if it ends in `.md` and its name does not end in
`.expected.md`; `README.md` itself is excluded.

## The `known-defects/` directory

Fixtures under `known-defects/` reproduce round-trip fidelity losses that exist in the
pipeline today. They are asserted against `.expected.md` files that capture the
*current, defective* output — the suite is green today, and becomes the regression gate
the moment each defect is fixed (update the `.expected.md` to the fidelity-preserving
result and the fixture starts enforcing it).

- **`897-*`**: originally reproduced [#897](https://github.com/verveguy/liminis/issues/897)
  — block content (fenced code, tables, blockquotes, multiple paragraphs) inside list
  items was dropped and remaining paragraphs collapsed onto one line. Fixed — these now
  round-trip byte-identical to their input (no `.expected.md` sidecar), so they've become
  a permanent regression gate rather than a documented defect. Left under
  `known-defects/` rather than moved, since the directory just tracks where the fixture
  originated. Additional coverage for this fix (deeper nesting, first/last-child
  positioning, mixed block types, task-list items) lives directly under
  `fixtures/roundtrip/`.
- **`903-image-alt-bracket-pair`**: originally filed as `other-image-alt-bracket-escaping-
  corrupted` — an image's alt text containing a bracket pair (e.g. `alt [bracket] text`)
  was double-escaped by the bracket-preservation post-process step in `stringify.ts`,
  corrupting the image syntax further on a second round trip. Fixed by
  [#903](https://github.com/verveguy/liminis/issues/903) — image alt text with balanced
  bracket pairs now round-trips byte-identical to its input (no `.expected.md` sidecar).
  Renamed to the `903-*` convention and left under `known-defects/`, per the `897-*`
  precedent, since the directory just tracks where the fixture originated. Additional
  edge-case coverage for this fix (multiple pairs, leading/trailing placement, badge-
  pattern nesting, pre-escaped source normalization) lives directly under
  `fixtures/roundtrip/`.
- **`other-*`**: additional round-trip fidelity losses discovered while building this
  corpus, for constructs the spec (FR-009) requires coverage of but that aren't part of
  the #897/#898 issue bodies.
  `other-blockquote-list-content-lost` originally recorded a **list inside a blockquote
  dropped entirely** on round trip, found during #943's review: `> Steps to reproduce:`
  followed by a quoted bullet list serialized back as the lead-in paragraph alone. Fixed
  by [#18](https://github.com/verveguy/liminis-editor/issues/18) — `convertQuoteNode`
  now dispatches block-type `QuoteNode` children (lists, code blocks, etc.) through the
  same block dispatcher used elsewhere, instead of only converting inline content. This
  now round-trips byte-identical to its input (no `.expected.md` sidecar), so it's
  become a permanent regression gate rather than a documented defect. Left under
  `known-defects/` rather than moved, per the `897-*` precedent above.
  `other-nested-blockquote-paragraph-collapse` records a related but distinct defect: a
  nested blockquote sitting between two paragraph runs (`> Outer quote`, `> > Nested
  quote`, `> Back to outer`). #18's fix gives consecutive plain-paragraph children of a
  blockquote real `ParagraphNode`s, which resolves the concatenation-without-space
  symptom (`Outer quote` and `Back to outer` no longer run together), but the nested
  quote is still hoisted out into its own sibling `QuoteNode` rather than staying nested
  — `QuoteNode` can't represent quote-in-quote nesting, per the comment in
  `convertBlockquote`. This nested-blockquote-in-blockquote shape is explicitly out of
  scope for #18 (see its spec's Assumptions), so it remains a known defect; its
  `.expected.md` has been updated to the new (partially fixed) output.
  A genuinely unbalanced bracket in image alt text (`other-image-alt-unbalanced-bracket-
  corrupted`, e.g. `![unbalanced [ bracket](img.png)`) still corrupts on round trip — the
  #903 fix only unescapes *properly nested* bracket pairs within an image's alt-text
  span, so a lone unpaired `[` is deliberately left to the pre-existing (unchanged)
  behavior. Similarly, an alt-text span with an *equal count* of escaped `[`/`]` but out
  of nesting order (`other-image-alt-bracket-order-corrupted`, alt text `a]b[c`, sourced
  as `![a\]b\[c](img.png)`) also still corrupts on round trip: equal counts alone don't
  mean the brackets are balanced (the `]` here closes nothing), so naively unescaping it
  would leave a bare `]` mid-label and truncate the image early — a strictly worse
  failure than the pre-existing defect. The #903 fix checks nesting depth, not just
  counts, specifically to avoid producing that worse corruption; the span is left
  untouched and falls through to the same pre-existing (unchanged) bracket-preservation
  behavior as the unbalanced-single-bracket case above.
  A bracket pair in plain paragraph text outside any link/image (`other-plain-text-
  bracket-pair-escaped`) is a regression-guard fixture for the bracket-preservation
  regex's original, still-current, intended behavior (escaping a literal `[bracket]` pair
  to `\[bracket\]`), added because #903 changed the surrounding code and nothing in this
  corpus previously pinned that behavior down.
  These are not tracked by a specific issue yet; if one is filed, rename the fixture to
  match the `NNN-*` convention above.
  `other-wikilink-blockid-md-extension-stripped`: **fixed by
  [#227](https://github.com/liminisapp/liminis-editor/issues/227) and moved out of this
  directory** to `227-wikilink-file-targets/md-extension-block-id-stripped.md` (see that
  section below). It was discovered while adding block-scoped wiki-link support (#119):
  `[[notes.md#^01ABC]]` round-tripped through the full editor pipeline as
  `[[notes#^01ABC|notes.md]]`, because the link node's derived URL was the only record of
  the target and `convertLinkNode` stripped the `.md` and then emitted the mismatch as an
  alias. The node now records what the author wrote, and an unedited genuine wikilink is
  re-emitted from that record, so the fixture round-trips byte-identically and its
  `.expected.md` sidecar is gone.
- **`other-callout-first-line-inline-formatting-space-lost`**: discovered while adding
  feature coverage for `CalloutNode` ([#1](https://github.com/verveguy/liminis-editor/issues/1)).
  `convertBlockquote`'s callout detection in `mdastToLexical.ts` computed the callout's
  first line of body text as `firstText.value.slice(calloutMatch[0].length).trim()` —
  the trailing `.trim()` was meant to strip the newline between `[!WARNING]` and the body
  text, but when that body text was itself immediately followed by another inline node
  (e.g. `This has **bold**`), the same `.trim()` also ate the significant trailing space
  before that node, corrupting `This has **bold**` into `This has**bold**`. The bold/
  italic/code node itself and its content survived intact — only the one space was lost.
  Fixed by [#19](https://github.com/verveguy/liminis-editor/issues/19): `.trim()` →
  `.trimStart()`, which still strips the separating newline but leaves the trailing
  space — which belongs to the next inline sibling — untouched. This now round-trips
  byte-identical to its input (no `.expected.md` sidecar), so it's become a permanent
  regression gate rather than a documented defect. Left under `known-defects/` rather
  than moved, per the `897-*` precedent above. Additional coverage (all three affected
  callout kinds, plus italic/inline-code/strikethrough/link shapes, plus a formatted
  span with no preceding text) lives directly under `fixtures/roundtrip/` as the
  `19-callout-*` fixtures.
- **`other-toggle-nested-in-list-item`**: discovered while adding feature coverage for
  `ToggleContainerNode`/`ToggleTitleNode`/`ToggleContentNode` ([#1](https://github.com/verveguy/liminis-editor/issues/1)).
  `preprocessDetailsBlocks` in `mdastToLexical.ts` scans only the top-level
  `root.children` once, before the main per-node dispatch loop runs — no other code path
  recognizes a `<details>`/`<summary>` block. A `<details>` block nested inside a list
  item can therefore never construct a real `ToggleContainerNode` regardless of its
  content; it falls through to the generic `convertHtml` handling and becomes an opaque
  `HtmlNode` instead. The raw bytes still round-trip byte-identical (verbatim HTML
  pass-through), so this is not data corruption, but it does mean the toggle construct's
  "nested inside a list item" shape has no real structural coverage — this fixture
  documents that gap rather than silently omitting the shape.
- **`other-titled-link-wikilink-url`**: originally reproduced
  [#919](https://github.com/verveguy/liminis/issues/919) — a titled standard link whose
  URL is classified as a wiki-link by `isWikiLinkUrl` in `lexicalToMdast.ts` (relative
  `.md` paths, directory paths, and anchor-only URLs) was exported as a mdast `wikiLink`
  node instead of a `link` node. The `wikiLink` mdast type has no title concept, so the
  title was silently dropped even after [#904](https://github.com/verveguy/liminis/issues/904)
  fixed title round-tripping for standard `link` nodes. Fixed by guarding the wiki-link
  promotion in `convertLinkNode` on the link having no title (`isWikiLinkUrl(url) &&
  !linkNode.getTitle()`) — a title is a strong signal the author deliberately used
  standard markdown link syntax, which wiki-link syntax has no slot for. This now
  round-trips byte-identical to its input (no `.expected.md` sidecar), so it's become a
  permanent regression gate rather than a documented defect. Left under `known-defects/`
  rather than moved, per the `897-*` precedent above. Additional coverage (untitled
  variant proving the wiki-link promotion heuristic itself is unchanged, plus the other
  URL shapes `isWikiLinkUrl` classifies — anchor-suffixed `.md` path, bare anchor, and
  directory-style path — each with a title) lives directly under `fixtures/roundtrip/`.
- **`other-table-column-alignment-lost`, `other-table-single-column-aligned`**:
  originally reproduced [#907](https://github.com/verveguy/liminis/issues/907) — GFM
  table column alignment (`:---` left, `:---:` center, `---:` right) collapsed to a
  bare `-` for every column on export, regardless of the source delimiter row. Fixed —
  alignment is now carried on the Lexical `TableCellNode` via its existing (previously
  inert) `format` field on import and read back from the header row on export. Both
  fixtures now round-trip byte-identical to their input (no `.expected.md` sidecar),
  so they've become a permanent regression gate rather than a documented defect. Left
  under `known-defects/` rather than moved, since the directory just tracks where the
  fixture originated.
- **`other-definition-list-structure-lost`**: originally reproduced
  [#906](https://github.com/verveguy/liminis/issues/906) — definition lists were
  converted to a bold-term paragraph followed by plain paragraphs, losing the
  term/definition structure entirely. Fixed via dedicated `DefinitionListNode`/
  `DefinitionTermNode`/`DefinitionDescriptionNode` Lexical node types (see
  `mdastToLexical.ts`'s `defList` case and `lexicalToMdast.ts`'s
  `convertDefinitionListNode`) that round-trip cleanly to real `defList`/
  `defListTerm`/`defListDescription` mdast nodes — this now round-trips byte-identical
  to its input (no `.expected.md` sidecar), so it's become a permanent regression gate.
  Left under `known-defects/` rather than moved, mirroring the `897-*` precedent.
  Additional coverage (single-definition and multi-definition-with-inline-formatting
  cases) lives directly under `fixtures/roundtrip/` as `definition-list-single.md` and
  `definition-list-multi.md`.
- **`other-html-block-attributes-lost`, `other-inline-html-escaped`**: originally
  reproduced [#909](https://github.com/verveguy/liminis/issues/909) — block-level HTML
  (e.g. a `<div>` wrapping other markup) lost its tags and attributes entirely on
  import, and inline HTML (e.g. a `<span>`) survived as text but had its angle
  brackets escaped on export. Fixed via a new opaque `HtmlNode` decorator that carries
  raw HTML markup through the pipeline unmodified — these now round-trip
  byte-identical to their input (no `.expected.md` sidecar), so they've become a
  permanent regression gate rather than a documented defect. Left under
  `known-defects/` rather than moved, per the `897-*` precedent above. Additional
  coverage for this fix (a combined block+inline document, and a check that genuine
  literal `<`/`>` in prose still escapes) lives directly under `fixtures/roundtrip/`.
- **`other-strong-inline-math-not-wrapped`, `other-emphasis-footnote-not-wrapped`,
  `other-delete-inline-math-not-wrapped`**: discovered while fixing #898 review feedback
  that `convertStrong`/`convertEmphasis`/`convertDelete` in `mdastToLexical.ts` silently
  dropped `EquationNode`/`FootnoteNode`/`LineBreakNode` children (e.g. `**$x$**` or
  `_see note[^1]_` lost the math/footnote entirely). That data-loss bug was fixed first —
  these nodes were passed through unformatted rather than skipped — but a residual gap
  remained: only `TextNode` could carry Lexical's bold/italic/strikethrough format bits,
  so on export the equation/footnote node fell outside the mdast `strong`/`emphasis`/
  `delete` wrapper instead of staying nested inside it (`**$O(n)$ complexity**` round-tripped
  to `$O(n)$** complexity**`). Fixed by [#908](https://github.com/verveguy/liminis/issues/908):
  `EquationNode`/`FootnoteNode` now carry a format bitmask mirroring `TextNode`'s (see
  `getFormat`/`hasFormat`/`setFormat`/`toggleFormat` on both node classes), and
  `convertInlineChildren` in `lexicalToMdast.ts` merges a run of consecutive siblings
  sharing the same non-zero format into a single wrapper when the run contains a
  non-text member. `other-strong-inline-math-not-wrapped`,
  `other-delete-inline-math-not-wrapped` and `other-emphasis-footnote-not-wrapped` now all
  round-trip byte-identical (no `.expected.md` sidecar, so they're a permanent regression
  gate). `other-emphasis-footnote-not-wrapped` used to keep an `.expected.md` sidecar
  solely to capture an unrelated, pre-existing footnote-*definition* spacing
  normalization (`[^1]: A note.` → `[^1]:  A note.`); that defect is fixed by
  [#20](https://github.com/verveguy/liminis-editor/issues/20) — see "The `20-*` fixture
  set" below — so the sidecar is gone. Additional coverage for this fix (italic wrapping math, a bare math-only span, math at
  the end of a span, and a single span mixing text + math + footnote) lives directly
  under `fixtures/roundtrip/`: `emphasis-inline-math.md`, `strong-inline-math-only.md`,
  `strong-inline-math-trailing.md`, `strong-mixed-text-math-footnote.md`.

  A follow-up review pass on #908 caught a second, narrower gap in the same fix: a
  formatted run made up *entirely* of math/footnote nodes (no adjacent `TextNode`) had
  no way to recover the original `_`/`*` marker choice, since `--md-strong-marker`/
  `--md-emphasis-marker` were only ever read off `TextNode.style`. A bare `_$O(n)$_`
  (no surrounding text) round-tripped to `*$O(n)$*` — content and wrapping stayed
  correct, but the marker character silently flipped. Fixed by giving `EquationNode`/
  `FootnoteNode` their own `getStrongMarker`/`setStrongMarker`/`getEmphasisMarker`/
  `setEmphasisMarker` pair (set on import in `convertStrong`/`convertEmphasis`, read on
  export in `resolveMarkers`), mirroring the existing `TextNode` style-based
  mechanism. Covered by `emphasis-inline-math-only.md`, `emphasis-footnote-only.md`
  (footnote-definition case — used to carry the same pre-existing spacing sidecar as
  above, fixed by [#20](https://github.com/verveguy/liminis-editor/issues/20)), and
  `strong-inline-math-only-underscore.md`.

## The `122-block-anchor/` fixture group

[#122](https://github.com/verveguy/liminis-editor/issues/122) introduced block-anchor
badges (`^id` splitting out into a `blockAnchor` mdast node); [#124](https://github.com/verveguy/liminis-editor/issues/124)
widened the id shapes it accepts; [#127](https://github.com/verveguy/liminis-editor/issues/127)
widened it again to accept a symmetric emphasis wrapper. [#126](https://github.com/verveguy/liminis-editor/issues/126)
deleted the ULID-only carve-out (`Branch A`) that let a ULID badge anywhere on a line
regardless of position — the resolver (`verveguy/liminis`'s `fs.ts`) can only ever address
an anchor definition at end of line, so a mid-line ULID badge was a promise the system
could never keep. Three fixtures pre-dated that decision and asserted the mid-line shape;
this issue rewrote them rather than deleting them, since each also exercises adjacency/
multiplicity machinery unrelated to the ULID-position question:

- **`multiple-anchors.md`**: originally two ULIDs, each mid-line, one per line, in a
  single three-line paragraph — despite the filename, it never tested multiple ids on
  *one* line (that's `anchor-in-emphasis-strong.md`, below). "Multiple" means multiple
  per *paragraph*. Rewritten so each ULID sits at the end of its own line, still one per
  line, still within one paragraph, still with ordinary prose before/after/between —
  preserving the paragraph-level-multiplicity case while asserting a shape the resolver
  can actually address.
- **`anchor-after-wikilink.md`**: originally a ULID immediately after `[[notes]]` with
  zero preceding whitespace, testing the sibling-boundary text-node-splitting machinery
  when a block anchor follows a `wikiLink` node. Zero-whitespace adjacency can never
  satisfy the resolver's left-boundary rule at *any* line position — moving the ULID to
  line end alone would not have made it badge again. Rewritten with one space before the
  caret (`[[notes]] ^id`, now at line end), which keeps the wikiLink-adjacency scenario
  under test while satisfying the position rule. The true zero-space shape is not
  discarded: it is now an explicit "does not badge" unit test in `parse.test.ts`
  (`describe('block anchor badges (#122)')`), so the closed gap is documented rather than
  silently absorbed.
- **`anchor-in-emphasis-strong.md`**: originally two ULIDs on one line, each immediately
  after an `emphasis`/`strong` run with zero preceding whitespace — the one fixture in
  this group that genuinely tested two ids on a single line. Rewritten to two lines, one
  ULID per line, each preceded by one space after its `emphasis`/`strong` sibling and at
  line end, for the same reason as `anchor-after-wikilink.md` above. This still exercises
  both the emphasis-adjacency scenario and the two-anchors-in-one-paragraph case, just no
  longer on a single line (which was never load-bearing for either thing being tested).
  The zero-space variant is likewise preserved as an explicit non-badging unit test.

`checkbox-anchor.md` (the one fixture whose ULID was already at line end, matching real
authoring) and `checkbox-anchor-formatted.md` (an emphasis-wrapped anchor, #127's
territory) are unaffected by #126 and were not touched.

## The `19-*` fixture set

Fixed [#19](https://github.com/verveguy/liminis-editor/issues/19), the callout
first-line space-loss defect described under `known-defects/other-callout-first-line-
inline-formatting-space-lost` above. Eight fixtures, one shape per file:

- **`19-callout-note-bold.md`**, **`19-callout-tip-bold.md`**,
  **`19-callout-warning-bold.md`**: the original issue repro (`This has **bold** in
  it.`) in each of the three callout kinds this issue covers, confirming the fix is
  independent of which `[!TYPE]` marker precedes the body text.
- **`19-callout-italic.md`**, **`19-callout-inline-code.md`**,
  **`19-callout-strikethrough.md`**, **`19-callout-link.md`**: the same
  text-immediately-before-a-formatted-span shape in a `NOTE` callout, for each of the
  remaining inline-formatting constructs the issue's acceptance criteria name.
- **`19-callout-leading-formatted-span.md`** (`**bold** text.`, no preceding prose):
  the edge case where there is no preceding space to lose, confirming `.trimStart()`
  doesn't introduce a new defect in that shape.

All eight round-trip byte-identical to their input (no `.expected.md` sidecar).

## The `902-list-item-double-hard-break*` fixture set

Fixed [#902](https://github.com/verveguy/liminis/issues/902): the #897 fix's
paragraph-boundary marker (two bare, adjacent `LineBreakNode`s) was ambiguous with a
genuine double hard break occurring inside a single mdast paragraph (e.g. a line ending
in `\` immediately followed by a line that is only `\`), which got misread as the
marker and incorrectly split one paragraph into two. The marker is now a dedicated
`ListItemParagraphBreakNode` (`editor/nodes/ListItemParagraphBreakNode.ts`), structurally
distinct from `LineBreakNode` by construction, so no number of consecutive real hard
breaks can ever collide with it.

- **`902-list-item-double-hard-break`** (promoted from
  `known-defects/other-list-item-double-hard-break`, the original reproducing fixture):
  a list item paragraph with a trailing-backslash line immediately followed by a
  backslash-only line, then more text — the exact ambiguous shape #902 closes.
- **`902-list-item-double-hard-break/`**: additional edge-case coverage —
  `three-consecutive-paragraphs` (multiple paragraph-boundary markers in sequence),
  `double-break-adjacent-to-boundary` (a double hard break and a genuine
  paragraph-boundary marker next to each other in the same item), `triple-hard-breaks`
  (three consecutive breaks, not just two), `nested-list-double-break` (the ambiguity at
  a nested list's own item), and `task-list-double-break` (an unordered checklist item).

**A note on byte-identity**: fixtures containing a hard break authored with the
trailing-backslash notation carry an `.expected.md` sidecar rather than being
byte-identical to their input. This is *not* a residual #902 defect — it's a
pre-existing, orthogonal normalization in `stringify.ts`'s hard-break handling (from
`mdast-util-to-markdown`) that rewrites `\` + newline to two trailing spaces + newline
for *any* hard break, anywhere in the pipeline, independent of list items or this
marker. (It's also not optional: a genuinely empty line — no backslash, just the
continuation indent and trailing spaces — reads back as a blank line and terminates the
paragraph, so the backslash notation is the only way to author "two adjacent hard breaks
with literally nothing between them" in source markdown at all.) What #902 actually
guarantees — and what each `.expected.md` here asserts — is that the output stays a
*single* paragraph containing the right number of `break` nodes, never split into two.

**A note on idempotence**: the same trailing-spaces normalization means the *first-pass*
output above is not a stable fixed point either — the double-hard-break marker serializes
as a line containing only the two trailing spaces of a hard break, and CommonMark treats
a whitespace-only line as blank regardless of trailing spaces, so re-parsing that output
splits the paragraph on a second pass. [#943](https://github.com/verveguy/liminis/issues/943)
identified this as an instance of exactly the class of pre-existing, documented
normalization its own Out of Scope section excludes from the idempotence guarantee it
otherwise added to this suite (see "Idempotence" below) — so `902-list-item-double-hard-
break` and four of its five sibling fixtures (`double-break-adjacent-to-boundary`,
`nested-list-double-break`, `task-list-double-break`, `triple-hard-breaks`) each carry a
`.idempotence-exempt.txt` sidecar recording this. `three-consecutive-paragraphs` is
unaffected (no whitespace-only line results) and needs no exemption.

## Idempotence

Beyond matching its expected first-pass output, every fixture that round-trips
*successfully* has its output round-tripped a *second* time with no edits, and that second
pass must be byte-identical to the first — added by
[#943](https://github.com/verveguy/liminis/issues/943) (FR-003/SC-002) to catch drift that
only shows up once a document is already in its round-tripped, canonical form. This matters
most for `.expected.md` fixtures: matching the sidecar on the first pass says nothing about
whether that sidecar's own content is itself a stable fixed point. See the
`.idempotence-exempt.txt` sidecar convention above for the documented, out-of-scope
exceptions.

Two categories are outside the assertion rather than exempt from it. `.error.txt` fixtures
are excluded **by construction**: `roundTrip()` rejects on the first pass, so there is no
output to feed back — the test returns before reaching the second-pass block. (The corpus
has none today, but the harness supports them.) And note what the assertion does *not*
buy you: a fixed point is a guarantee about **stability**, not **fidelity**. A round trip
that silently drops content reaches a fixed point immediately and passes — see
`known-defects/other-blockquote-list-content-lost`, where a list inside a blockquote is
lost entirely yet the lossy output is perfectly stable. The first-pass `.expected.md`
comparison is what catches fidelity loss; the second pass only catches drift.

**Every exemption in this corpus**, in full (there are five, all one pre-existing cause):

| Fixture | Reason |
| - | - |
| `902-list-item-double-hard-break` | #902's double-hard-break marker serializes as a whitespace-only line, which CommonMark re-reads as blank, splitting the paragraph on the second pass. Carries the full written reason. |
| `902-list-item-double-hard-break/double-break-adjacent-to-boundary` | Same cause; cross-references the root sidecar. |
| `902-list-item-double-hard-break/nested-list-double-break` | Same cause; cross-references the root sidecar. |
| `902-list-item-double-hard-break/task-list-double-break` | Same cause; cross-references the root sidecar. |
| `902-list-item-double-hard-break/triple-hard-breaks` | Same cause; cross-references the root sidecar. |

Fixing that underlying hard-break normalization is out of scope for #943 and needs its
own issue. No other fixture in the corpus is exempt, including all 23 in
`known-defects/` — asserting a *defective* first-pass output does not stop that output
from being a stable fixed point, and in this corpus every one of them is.

## The `50-*` fixture set

Ported by [#943](https://github.com/verveguy/liminis/issues/943) from
[verveguy/zusammen#62](https://github.com/verveguy/zusammen/pull/62): the markdown
serializer was non-idempotent around lists. The concrete reported defect — a single blank
line between a preceding block and a following list was dropped to zero — came from a
custom `join` override in `stringify.ts` that forced zero blank lines whenever a paragraph
ending in `:` was immediately followed by a `list`/`table`/`code`/`math` node, regardless
of the source's actual blank-line count (which mdast doesn't represent at all — blank-line
count between flow siblings is discarded on parse). Fixed by excluding `list` from that
override's target types, so a colon-ending paragraph before a list now gets the same
one-blank-line promotion every other preceding-block type already got. `table`/`code`/
`math` keep the pre-existing zero-blank "label:" convention — unchanged and out of this
issue's scope.

A second, previously undiscovered defect was fixed alongside it: a post-process regex
(`result.replace(/\n{3,}/g, '\n\n')`) meant to collapse runs of 2+ blank lines between
sibling blocks turned out to have no legitimate job left for that purpose —
`mdast-util-to-markdown`'s own join logic already never emits 3+ consecutive newlines for
sibling flow blocks by construction — and its only real effect was corrupting intentional
multi-blank-line runs inside verbatim content (fenced code block bodies, frontmatter YAML
block-scalar values). Removed outright rather than made verbatim-span-aware.

- **`50-colon-paragraph-blank-line-before-list.md`,
  `50-colon-paragraph-blank-line-before-numbered-list.md`**: the reported defect, fixed —
  now byte-identical.
- **`50-colon-paragraph-no-blank-before-list.md`** + `.expected.md`: the tight-adjacency
  case (no source blank line) for a colon-ending paragraph — pins the accepted one-time
  canonicalization diff of gaining a blank line, consistent with every other
  preceding-block type.
- **`50-heading-blank-line-before-list.md`, `50-blockquote-blank-line-before-list.md`,
  `50-code-block-blank-line-before-list.md`, `50-table-blank-line-before-list.md`,
  `50-list-blank-line-before-list.md`**: every other preceding-block type before a list,
  each already stable and byte-identical before and after this fix.
- **`50-multiple-blank-lines-between-paragraphs.md`,
  `50-multiple-blank-lines-before-list.md`** (each with `.expected.md`): pin the 2+-blank-
  line-collapses-to-one canonicalization that the removed regex used to (incorrectly)
  implement, proving the library's own join logic provides the same guarantee without it.
- **`50-blank-lines-inside-fenced-code-block.md`,
  `50-blank-lines-inside-frontmatter-yaml.md`**: byte-identical regression fixtures for the
  verbatim-content corruption the removed regex caused.
- **`50-nested-list-blank-line-separation.md`** + `.expected.md`: a blank line before a
  nested list inside a list item canonicalizes to zero, not one — this is a distinct,
  pre-existing convention from the top-level fix (governed by `computeListSpread`'s
  tight/loose classification, not the `join` override), left unchanged and pinned here to
  document it explicitly rather than leave it as an implicit assumption.
- **`50-list-first-block-in-document.md`, `50-list-at-end-of-document.md`**: edge cases at
  the start/end of a document, both byte-identical.
- **`50-reference-readme.md`** + `.expected.md`: a synthetic, ~13.8 KB document exercising
  the representative corpus's constructs at realistic document scale, including the exact
  reported defect phrase. Ported from Zusammen with its prose adapted to Liminis's own
  architecture, but its construct inventory preserved position-for-position; its
  `.expected.md` is generated from *this* repository's pipeline rather than copied.
  Reaches a stable fixed point after one canonicalization pass; its only differences from
  the original bytes are blank-line canonicalization.

## The `943-*` fixtures

Four fixtures added by [#943](https://github.com/verveguy/liminis/issues/943) beyond the
ported `50-*` set. The first two pin the half of the `join` override that deliberately did
*not* change — the corpus had no regression guard for it on either side:

- **`943-colon-paragraph-blank-line-before-table.md`** + `.expected.md`
- **`943-colon-paragraph-blank-line-before-math.md`** + `.expected.md`

Each is a colon-ending paragraph, a blank line, and a table or block-math node. Both
still canonicalize the blank line away, confirming the "label:" convention survives for
`table`/`code`/`math` while `list` no longer participates in it.

The other two pin the **`lastChild?.type === 'text'` boundary** of the colon detection,
raised in review. The override only recognizes a colon when the paragraph's final inline
node is a plain `text` node, so a paragraph ending in `**Steps:**`, `` `config.yaml:` ``
or `_Notes:_` — visually colon-ending, but ending in a `strong`/`inlineCode`/`emphasis`
node — is not detected and falls through to the default join. Both fixtures are
byte-identical (no `.expected.md`):

- **`943-non-text-colon-paragraph-before-list.md`**: those three non-text-final shapes
  before bulleted and numbered lists. All get exactly one blank line — **the same as a
  plain-text colon does after this fix**. So for lists the text/non-text distinction is
  now unobservable: FR-001 did not introduce an edge-case divergence here, it *removed*
  the one that existed. This fixture is what stops it coming back.
- **`943-non-text-colon-paragraph-before-verbatim.md`**: the same non-text-final shapes
  before a fenced code block and a table, where the distinction *is* still observable —
  `**Fenced code:**` keeps its blank line while a plain `Fenced code:` loses it. That
  asymmetry is pre-existing, unchanged by this issue, and deliberately left alone (FR-001
  retains `table`/`code`/`math` behaviour); it is pinned here so the convention's actual
  scope is documented rather than assumed.

## The `227-wikilink-file-targets/` fixture group

Added by [#227](https://github.com/liminisapp/liminis-editor/issues/227). A genuine
`[[…]]` wikilink whose target ends in a file extension (`[[data.json]]`, `[[image.png]]`,
`[[folder/file.csv]]`) used to be rewritten on every save as an ordinary markdown link, or
as an autolink when the target started with a `prefix:`; a block id on such a target was
dropped; `![[image.png]]` was split into an escaped `\!` plus a link; and `[[Note.md]]`
became `[[Note|Note.md]]`. The cause was that `convertLinkNode` re-emitted wikilink syntax
only when the *derived* URL looked like a note (`isWikiLinkUrl`), while the URL was the
only record of what the author wrote.

The link node now carries the original text (`CustomLinkNode.getWikiSource()`), and an
untitled, *unedited* genuine wikilink is re-emitted from it regardless of URL shape. Every
fixture here is byte-identical to its input — none has an `.expected.md`:

- **`plain-json`, `plain-png`, `plain-pdf`, `plain-txt`, `folder-path`**: file-extension
  targets, including a folder path.
- **`alias`, `alias-equals-target`, `alias-empty`, `alias-formatted`**: alias present,
  alias identical to the target (`[[a|a]]` is not the same text as `[[a]]`), an empty
  alias, and an alias carrying format markers.
- **`block-id`, `block-id-alias`**: `#^blockId` on a non-markdown target.
- **`prefix-file`**: `[[work:a.json]]` (not an autolink).
- **`embed-file`, `embed-adjacent`, `embed-alone`**: `![[file.ext]]` with no block id, kept
  as text (it is not rendered as an embed). Recorded as `data._embed` on the parsed
  `wikiLink`; an explicitly escaped `\![[file]]` is a different input and is not covered
  here, because annotate mode's sentinel tokens defeat the stringifier's `\!` escape
  between the `!` and the link (see `wiki-link-source-record.test.ts` for the plain
  round trip).
- **`md-extension`, `md-extension-block-id`, `md-extension-alias-equals-target`,
  `md-extension-block-id-stripped`**: `.md`-suffixed targets. The last one is the former
  `known-defects/other-wikilink-blockid-md-extension-stripped` fixture, moved here with
  its `.expected.md` deleted.
- **`no-extension`, `dotted-names`**: forms that already round-tripped (`[[Note]]` must
  not gain `.md`; `a.b`, `v1.2 plan`, `work:wi-x`).
- **`list-item`, `table-cell`**: the same links inside other block structure.
- **`ordinary-markdown-link`, `ordinary-markdown-link-and-wikilink`**: an ordinary
  `[x](data.json)` stays a markdown link next to a genuine wikilink.
- **`off-mode-file-target`** (with an `.export-options.json` sidecar): under
  `wikiLinkPromotion: 'off'` a genuine wikilink is still re-emitted as written.

What this does **not** cover: once a link is *edited* in the editor (URL, text, formatting
or block id), its recorded text is stale. It is then rebuilt from the link's current state
but stays a wikilink and keeps the `!` of an embed; only a URL that moves outside the vault
(`https:`, `mailto:`, …) turns it into a markdown link (an embed becomes `![text](url)`).
That is exercised in `wiki-link-source-record.test.ts`, not here, because a fixture is
unedited by definition. A wikilink wrapped in emphasis (`*[[Note]]*`) is also treated as
edited — the wrapper changes the link's text format — and saves as `[[Note|*Note*]]`,
exactly as before this change.

## The `951-no-wiki-link-promotion/` fixture group

Added by [#951](https://github.com/verveguy/liminis/issues/951): `convertLinkNode` in
`lexicalToMdast.ts` promotes an untitled relative link (a `.md` path, a `.md` path with
an anchor, a bare `#anchor`, or a directory-style path — see `isWikiLinkUrl`) to
wiki-link syntax (`[[target]]` / `[[target|alias]]`) on export by default — the behavior
every other fixture in this corpus exercises. This group instead pins the opt-out
configuration (`{"wikiLinkPromotion":"off"}`, set via the `.export-options.json` sidecar
described above): each fixture round-trips as a standard markdown link, byte-identical to
its input, instead of being promoted.

- **`relative-md-link.md`** (`[notes](notes.md)`): the untitled relative `.md` link — the
  same URL shape as the corpus's pre-existing `relative-md-link-without-title.md`, which
  pins the *default* (promote) behavior for this shape via its own `.expected.md`. This
  fixture pins the opposite: with the option off, the same input stays a standard link.
- **`relative-md-link-anchor.md`** (`[note](./notes.md#section)`): a `.md` path with an
  anchor.
- **`bare-anchor.md`** (`[section](#section)`): a bare anchor-only link.
- **`directory-link.md`** (`[folder](./folder/)`): a directory-style (trailing-slash)
  link.
- **`genuine-wiki-link.md`** (`[[notes|note]]`) and **`genuine-wiki-link-bare.md`**
  (`[[notes]]`): the opt-out's other edge — a link that was already wiki-link syntax in
  the source, not an ordinary standard link this option is meant to stop promoting. These
  pin that `wikiLinkPromotion: 'off'` only suppresses promotion of an *ordinary* link; a
  genuine, author-written wiki-link still round-trips as one, since demoting it back to
  `[text](target)` would corrupt a document's existing links (the exact failure mode this
  option exists to prevent, just in the opposite direction). The two are distinguished by
  provenance tracked on the parsed link node (`CustomLinkNode.getWikiLinkOrigin()`), not
  by the URL, which is identical to `relative-md-link.md`'s either way. Since #227 an
  unedited genuine wikilink is additionally re-emitted from its recorded original text
  (see the `227-wikilink-file-targets/` group), independent of promotion mode.

Each is byte-identical to its input (no `.expected.md`) and, like every other
successfully round-tripping fixture in this corpus, gets its output round-tripped a
second time to confirm the opt-out configuration is idempotent too (see "Idempotence"
below) — the `.export-options.json` sidecar applies to both passes.

## The `973-*` fixture set

Added by [#973](https://github.com/verveguy/liminis/issues/973). A code-formatted Lexical
`TextNode` that *also* carried a bold/italic/strikethrough bit was treated as **pure**
inline code and pulled out of its enclosing wrapper, so `` **`code` more text** `` lost
its `**` on the first pass and drifted to `\*\*` on the second. A dozen-plus of this
repository's own ADRs contain that shape, so merely opening and saving one destroyed its
formatting, a bit more with each save.

**Interior-mixed, not standalone adjacency.** Every fixture here puts the code span
*inside* the wrapper. A separate `**bold**` merely sitting next to a separate `` `code` ``
span was never broken and is already stable, so a fixture of that shape would have no
regression value. The same distinction governs which documents
`issue-973-adr-idempotence.test.ts` selects.

Six of the eight fixtures are the shapes named by the spec's FR-006, all byte-identical to
their input (no `.expected.md`):

- **`973-strong-code-only.md`** (`` **`--flag`** ``): a wrapper whose entire content is
  code. Run length 1, so it bypasses all the run-merging machinery and is fixed by the
  `convertTextNode` change alone.
- **`973-strong-code-leading.md`**, **`973-strong-code-trailing.md`**: the code span at
  either end of the wrapper.
- **`973-strong-two-code-spans.md`** (`` **`--in` then `--out`** ``): two code spans under
  one wrapper, pinning that they stay two `inlineCode` nodes inside a *single* wrapper
  rather than splitting it apart.
- **`973-emphasis-code-leading.md`** (`*`), **`973-strong-underscore-code-leading.md`**
  (`__`): the marker-style guard. A run whose only styled member is code-formatted must
  keep its original marker, which is why `resolveMarkers` reads its
  `--md-strong-marker` / `--md-emphasis-marker` hints *above* the code branch, not after
  it. Without that, `__` normalizes to `*`.

Two more are not in FR-006 and are here deliberately:

- **`973-strong-emphasis-code.md`** + `.expected.md`: bold **and** italic **and** code on
  one node. This shape is *newly reachable* — before the fix the code short-circuit
  discarded both wrappers — so it is new behaviour and needs pinning. Its first pass
  canonicalizes the nesting order (`` **_`x`_** `` → `` _**`x`**_ ``), because both wrapper
  builders apply **bold innermost, then italic, then strikethrough outermost**; the second
  pass re-imports to the identical bitmask and is a fixed point. That one-time
  canonicalization is legitimate under ADR-076. The `.expected.md` content is recorded from
  actual output, not predicted.

  Do **not** align this nesting order with `formatAliasWithMarkers` in
  `lexicalToMdast.ts`, which is deliberately inverted and scoped to wiki-link aliases.

- **`973-literal-asterisks-near-code.md`**: a genuinely bare `\*\*` beside a code span.
  This one is green both before and after the fix, by design. The issue described the
  second-pass `**` → `\*\*` drift, and it would be easy to conclude the fix merely *hides*
  an escaping defect. It does not: `stringify.ts` applies no custom asterisk handling, and
  the drift was a consequence of a wrapper the mapper should never have emitted bare being
  made flush against a backtick. This fixture makes "a real literal `**` still escapes
  stably" a red-able assertion rather than an argument.

### The real-document companion suite

The fixtures above are minimal by construction. `issue-973-adr-idempotence.test.ts` is the
counterweight, asserting the same fixed point over 32 real, human-written ADRs full of
tables, definition lists, nested lists and raw HTML. 16 of them were red before the fix.

Those documents are **vendored** into `../real-documents/` as byte-identical copies, not
read live from `docs/project_notes/decisions/`. The first version of that test walked six
directories up into the application repository — the only test under `packages/editor/`
reading outside the package. When [#949](https://github.com/verveguy/liminis/issues/949)
extracts this package into `verveguy/liminis-editor`, a live read has two possible fates
and both are bad: the suite fails on day one in the new repo, or someone makes the missing
directory skip and the test goes permanently vacuous in the repo where the package actually
lives. Vendoring keeps the realistic-content property and lets the test travel with the
package.

Keep it a **sibling** of `fixtures/roundtrip/`, never inside it: the five auto-discovering
corpus suites all scan `fixtures/roundtrip` specifically, and 260 KB of ADRs would be
dragged into every one of their runs.

The suite asserts **second pass == first pass only** — never first pass == source bytes.
Real ADRs hit unrelated, already-accepted normalizations recorded in `known-defects/`, so
byte-identity with the source would fail for reasons that have nothing to do with #973.

### Three changes here that look removable and are not

The first two are Liminis-specific, with no counterpart in the reference implementation
([verveguy/zusammen#72](https://github.com/verveguy/zusammen/pull/72), which never merged).

**The `hasCodeMember` disjunct in `convertInlineUnit`'s formatted-run gate.** Zusammen's
gate merges any multi-member same-format run unconditionally; Liminis narrowed it to
`runTouchesMark` (#970/#977) so mark-free documents keep byte-identical output. That
narrowing means a mark-free `` **`code` more text** `` would otherwise fall through to the
per-node path and emit two adjacent `strong` nodes, which `mdast-util-to-markdown` will not
join — `` **`--flag`**** sets the mode** ``, a different corruption. Simplifying the gate
back toward Zusammen's shape reintroduces it; `973-strong-code-leading.md` is the guard.

**The `!getMergeableFormat(...)` guard in `mergeableRunBounds`.** That function reports the
delimiter run a boundary leaf sits in, which `hoistTargetAt` uses to place annotate-mode
sentinels. Its code branch is consulted *before* `getMergeableFormat`, so without the guard
a code+bold node's run is computed as a *code* run — no longer the run the emitter
produces. The symptom is not a malformed document but a **wrong recovered annotation
range**: an annotation on just `--flag` inside `` **the option `--flag`** `` has both
sentinels hoisted out to the whole wrapper, and a host's refresh pass then stores *that*
as the annotation's target, widening it on every pass.

Neither `annotated-serialize-corpus.test.ts` nor any other corpus suite catches this — both
of that suite's marking strategies mark either every leaf or the whole phrasing run, and
this needs a mark on a *single interior* code leaf with un-marked same-format siblings
beside it. `issue-973-annotate-code-in-wrapper.test.ts` exists for exactly that gap.

**The `!getMergeableFormat(...)` narrowing of `convertInlineUnit`'s *pure-inline-code* fast
path.** That path concatenates a mark-split code run into a single bare `inlineCode` via
`convertCodeRun`, which emits no wrapper — correct for pure code, and a re-run of #973 for
code that also carries a bold/italic bit. Without the narrowing, an annotation covering
part of a bolded code span serializes `` A **`hello world`** note. `` as
`` A `hello world` note. ``, dropping the `**`.

It only bites when the run has two or more members and one of them is marked, so it needs a
mark over *part* of a code span — the shape that leaves two adjacent same-format code
`TextNode`s. Marking whole leaves never produces it, which is why every other case in the
suite stays green with the guard reverted. The
`a mark splitting a code span inside a wrapper` cases in
`issue-973-annotate-code-in-wrapper.test.ts` are the guard; the pure-code case beside them
is the complement, green either way, proving the unchanged path stayed unchanged.

### A fourth subtlety: where the marker-hint read sits

`resolveMarkers` reads its `--md-strong-marker` / `--md-emphasis-marker` hints from every
non-empty text node in the run it's given, **regardless of that node's own code
formatting, but below the `text === ''` early-continue**. (Originally this was one
constraint on where the read sat inside `convertFormattedRun`'s single loop, which also
did code-buffering; the #16 nested-run fix split that loop into `resolveMarkers` and
`convertLeavesRaw`, so the marker read no longer shares a branch with the code check at
all — it simply never skips a code-formatted member.) Both halves of the original
constraint still hold:

- *Regardless of code formatting*, because a run whose every member is code-formatted
  would otherwise never contribute a hint, and `__` would normalize to `**` (FR-004).
- *Below the empty-text continue*, because the hints are captured with `??` — first
  non-null wins — so an **empty** format-carrying node preceding the run's real content
  would otherwise decide the marker for the whole wrapper. Lexical creates empty
  format-carrying `TextNode`s as caret placeholders when a format is toggled before
  anything is typed, and one can carry a stale marker style. Before #973 such nodes hit
  the `continue` first and had no influence; that is preserved.

`issue-973-empty-node-marker-hint.test.ts` pins both directions. Note it builds its states
with `parseEditorState` rather than `editor.update()`: Lexical's normalization strips an
empty `TextNode` during a live update, so an `update()`-built version of that test passes
whether or not the code is correct. That is also why the shape is reachable in production —
it is the path a persisted editor state takes on load.

### Not fixed here: strikethrough combined with inline code

The spec's edge-case list mentions code combined with strikethrough, and it is *not*
addressed, because it is unreachable from the export side. `convertDelete` in
`mdastToLexical.ts` calls `setFormat('strikethrough')`, which overwrites the whole bitmask
and erases the `code` bit on **import** — so no code+strikethrough node ever reaches the
mapper. The behaviour is stable (it loses formatting, but idempotently), fixing it would
change existing fixture output, and it is a genuinely separate defect. Tracked as
[#989](https://github.com/verveguy/liminis/issues/989); code+bold and code+italic work,
code+strikethrough does not, and the asymmetry is real rather than an oversight.

## The `17-*` fixture set

Added by [#17](https://github.com/verveguy/liminis-editor/issues/17). A backslash-escaped
`_` (and, less obviously, `[`/`]`) silently lost its backslash on a no-edit round trip,
while `\*` survived — an asymmetry, not a narrow underscore-only bug. `fromMarkdown`
(standard CommonMark parsing) discards escape provenance at parse time: `\_underscore` and
`_underscore` collapse to the identical mdast `text` value, so nothing downstream of
`parseMarkdown` can tell "the user escaped this" from "the library's own conservative
default would over-escape this." The two existing post-processes below (intraword-
underscore-unescape, added for #901; bracket-preservation, added for #921) strip *every*
instance blindly for exactly that reason.

The fix threads real provenance through the whole pipeline instead of re-deriving it
heuristically downstream:

1. **Capture** (`splitTextNodeEscapes` / `splitEscapedPunctuation` in `parse.ts`, run last
   in `parseMarkdown`, after `annotateEmphasisMarkers`): replay-decodes each `text` node's
   raw source span character-by-character — consuming a backslash plus one of CommonMark's
   escapable ASCII punctuation characters as a single decoded character, exactly as
   `fromMarkdown` itself does — and, whenever the replayed decode doesn't exactly reproduce
   `node.value` (an HTML entity or other untracked transform in the same span), bails out
   for that node rather than risk a wrong split. This mirrors `recordOffsetSpan`'s own
   width-mismatch bail-out in `mdastToLexical.ts` (see `offset-spans.test.ts`'s "spans whose
   raw width disagrees with the decoded text are dropped" — a missed protection reproduces
   today's pre-existing defect, but a wrong split would corrupt text. Because `fromMarkdown`
   merges a character reference and any literal text around it (including an escaped target
   character) into one `text` node, a character reference anywhere in that merged run
   suppresses protection for the whole run, not just its own span — a narrow,
   defect-shaped limitation rather than a new one.
   Otherwise, the node is split into siblings at every backslash-escaped instance of the
   seven characters this issue scopes (`* _ \` [ ] # \`): untouched runs stay plain `text`
   nodes, and each protected character becomes its own single-character `text` node carrying
   `data._forceEscape = true`.
2. **Carry** (`setForceEscape` / `convertText` in `mdastToLexical.ts`; read by
   `convertTextNode` and `convertFormattedRun` in `lexicalToMdast.ts`): a per-character
   `--md-force-escape:1` `TextNode` style hint, mirroring the established
   `--md-emphasis-marker` / `--md-strong-marker` precedent above rather than embedding
   anything in editable text content — it has zero footprint on live document state (no
   risk to cursor movement, selection, copy/paste, or spellcheck), unlike the rejected
   alternative of a Private-Use-Area marker character spliced directly into Lexical text.
   Both `convertTextNode` (the single-node export path) and `convertFormattedRun` (the
   merged-run path used when a node is inside emphasis/strong, or when a live annotation
   mark forces a run merge) read the hint — an escaped character inside emphasis/strong
   (e.g. `*text \_x\_*`) always takes the merged-run path even on a pure no-edit round trip,
   so skipping `convertFormattedRun` would leave that adjacency case unfixed.
3. **Restore** (`convertForceEscapeTextNodes` / the `escapedChar` handler / the final
   placeholder-restoration regex in `stringify.ts`): a pre-process converts every
   `{type: 'text', data: {_forceEscape: true}}` node into a dedicated `escapedChar` node,
   whose handler emits a transient, backslash-free placeholder (`\u{2BFF}`, module-local to
   `stringify.ts` and never exported) wrapping the character. It was the Private-Use-Area
   `\u{E004}` until mdast-util-to-markdown 2.1.3, which leaves `_` unescaped between two
   word characters: a private-use codepoint counts as one, a backslash does not, so the
   placeholder has to be a punctuation-class symbol (see the comment on
   `FORCE_ESCAPE_PLACEHOLDER`). Being backslash-free, the
   placeholder is provably invisible to the two existing blind-strip post-processes during
   their pass — **neither one needed to change**. After every other post-process has run, a
   final step replaces each `\u{2BFF}<char>\u{2BFF}` with `\<char>`, restoring exactly one
   backslash regardless of what the default handler did or didn't add underneath. The
   placeholder never touches Lexical or live document state — it exists only inside a
   single `stringifyMarkdown` call, on a mdast tree reconstructed fresh from Lexical at
   export time and discarded immediately after, mirroring `annotate-sentinels.ts`'s own
   scoping.

Two adjacent force-escaped characters in the source (e.g. `\*\*`) can arrive at
`convertForceEscapeTextNodes` already fused into one multi-character node: Lexical's own
reconciliation merges adjacent `TextNode`s that share identical format/style, and two
independent single-character force-escape nodes with the same `--md-force-escape:1` style
qualify. Since only single-character force-escaped nodes are ever produced upstream, every
character of a fused node was independently force-escaped, so the pre-process expands such
a node back into one `escapedChar` node per character rather than assuming length 1 —
`973-literal-asterisks-near-code.md` (a genuinely bare `\*\*` beside a code span, part of
the pre-existing `973-*` set above) is the regression guard for this.

An annotate-serialize sentinel token (see `annotate-sentinels.ts`) can also be spliced onto
a force-escaped node's text by `sentinelAugmentedText` in `lexicalToMdast.ts`, if that exact
`TextNode` instance happens to be a live annotation mark's boundary leaf — the value isn't
always pure escaped content. `convertForceEscapeTextNodes` uses the new
`splitOnSentinelTokens` helper (also in `annotate-sentinels.ts`) to split those parts out
first and leave them as plain, unescaped text, so a token's own characters never get
individually wrapped in escape placeholders. Without this, `annotated-serialize-corpus.test.ts`'s
#970 invariant — annotate mode must differ from a plain export by its sentinel tokens and
nothing else — breaks for any fixture containing a force-escaped character, because the
token's id characters would themselves come back out individually backslash-escaped.

`splitTextNodeEscapes` splitting a `text` node at escape boundaries also changes how
`recordOffsetSpan`'s width-mismatch bail-out behaves for text containing an escape: where
`a \* b` previously arrived as one `text` node (source width 6 vs. decoded length 5,
dropping the *whole* span), it now arrives as three sibling nodes — `a `, the escaped `*`,
` b` — each with its own source-offset span. Only the escaped character's own sub-span
still has a width/length mismatch and is dropped; the plain runs on either side now get
valid spans, an improvement over the previous whole-node drop. See
`offset-spans.test.ts`'s "drops only the escaped character's own span, not its surrounding
text" test.

Fixtures (all byte-identical to their input except where noted):

- **`17-underscore-and-asterisk-escape.md`**: the issue's own reproduction case, `\_` and
  `\*` together on one line (SC-001).
- **`17-escaped-backtick.md`**, **`17-escaped-bracket-pair.md`** (pairs `\[` with `\]` in
  one fixture — a lone `\]` is never reinterpreted by CommonMark regardless of escaping, so
  a standalone case wouldn't be "meaningful" per FR-001), **`17-escaped-leading-hash.md`**,
  **`17-escaped-literal-backslash.md`**: the remaining FR-004/SC-002 characters, one
  meaningful-context fixture each.
- **`17-escaped-backslash-then-underscore.md`** + `.expected.md`: the spec's `\\_` edge
  case — an escaped backslash immediately followed by a plain, non-escaped underscore. Only
  the backslash is force-escaped; the underscore is left to the pipeline's own existing,
  pre-#17 conservative default (intraword-unescape only fires when both flanking characters
  are alphanumeric, and a restored literal backslash isn't), so it stays escaped by
  `mdast-util-to-markdown`'s own default behaviour. That's not a new over-escape introduced
  by this fix — it's the same conservative policy `898-underscore-link.md` already accepts
  for other non-alphanumeric-flanked cases — so the first pass legitimately isn't
  byte-identical to input; the `.expected.md` records the actual (correct) output, and the
  second pass is still a fixed point (the now-literal `\_` in that output reads back as a
  genuine user escape next time).
- **`17-escaped-asterisk-adjacent-formatting.md`**: an escaped character beside inline code
  and a real emphasis span in the same paragraph, mirroring #973's adjacency conditions —
  must not regress either fix.

## The `callout/`, `toggle/`, `mermaid/`, and `c4/` fixture groups

Added by [#1](https://github.com/verveguy/liminis-editor/issues/1). Every fixture group
above is regression-shaped — named for the issue that produced it, added only after a
construct broke in front of a user. These four are the opposite: **feature-shaped**
coverage, organized by construct rather than by incident, for the four bespoke node
classes `editorNodes.ts` exports that had never had a single fixture exercising them —
`CalloutNode`, `ToggleContainerNode`/`ToggleTitleNode`/`ToggleContentNode`,
`MermaidNode`, and `C4Node`. `node-class-completeness.test.ts` (a sibling test file, not
part of this corpus) is the mechanism that keeps this from regressing back toward zero
coverage: it enumerates every class `editorNodes.ts` exports and fails, naming the
offending class, if any of them (outside its own documented exclusion list) has zero
fixtures anywhere in this directory constructing it.

Each group targets the same four shapes: a minimal instance, an instance nested inside a
list item (the one nesting context confirmed to round-trip correctly for all four — see
below), an instance with or adjacent to inline-formatted text, and an empty/degenerate
instance. Callout, mermaid, and c4 each have all four as `.md` fixtures in their own
directory; toggle has three — its nested-in-list-item shape is structurally unreachable
(see below) and is instead documented as a `known-defects/` fixture rather than a fourth
fixture in `toggle/`.

- **`callout/`**: `minimal.md`, `nested-in-list-item.md`, `inline-formatting.md`,
  `empty.md`. All four round-trip byte-identical. `inline-formatting.md` places its
  bold/italic/inline-code content in the callout's *second* paragraph rather than its
  first line; the first-line shape (bold/italic/inline-code/strikethrough/link
  immediately preceded by text) is covered separately by the `19-callout-*` fixtures —
  see `known-defects/other-callout-first-line-inline-formatting-space-lost` above.
- **`toggle/`**: `minimal.md`, `inline-formatting.md`, `empty.md`, each with an
  `.expected.md` sidecar — `convertToggleContainerNode`'s export
  (`lexicalToMdast.ts`) always emits a blank line before the closing `</details>` tag
  regardless of whether the source had one, and its content is normalized to a single
  synthesized empty paragraph when content is absent. Both are stable, one-time
  canonicalizations (confirmed by the idempotence assertion), not data loss.
  `nested-in-list-item` is *not* one of the four fixtures in this group — see
  `known-defects/other-toggle-nested-in-list-item` above; a `<details>` block nested in
  a list item can never construct a real `ToggleContainerNode`, so covering that shape
  as if it worked would misrepresent the construct's actual support.
- **`mermaid/`**: `minimal.md`, `nested-in-list-item.md`, `adjacent-inline-formatting.md`
  (a paragraph with bold/italic/inline-code immediately before the diagram — the
  diagram's own body is opaque source text, not markdown prose, so inline formatting
  isn't meaningful *inside* it), `empty.md` (with `.expected.md`: a fenced block whose
  body is a single blank line normalizes to zero lines between the fences, a stable
  canonicalization).
- **`c4/`**: same four shapes as `mermaid/`, same empty-body canonicalization.

**Why "nested inside a list item," not a blockquote, for all four.** `convertQuoteNode`
(export, `lexicalToMdast.ts`) only converts a `QuoteNode`'s *inline* children — it has no
block-level dispatch fallback. Nesting a callout, toggle, mermaid, or C4 diagram directly
inside a blockquote would silently drop it, the same mechanism already documented at
`known-defects/other-blockquote-list-content-lost` above. `convertListItemNode`, by
contrast, has a full block-dispatch fallback and round-trips all four constructs
correctly when nested in a list item — confirmed for callout, mermaid, and c4 above;
toggle is the one exception, for the separate root-level-only detection reason described
in its own known-defects entry.

## The `20-*` fixture set

Fixed [#20](https://github.com/verveguy/liminis-editor/issues/20): a footnote
definition's colon-to-body separator doubled on every round trip — `[^1]: The note.`
became `[^1]:  The note.` On import, `convertBlockNode`'s `footnoteDefinition` case
(`mdastToLexical.ts`) inserts the label and its separator as two nodes: a `FootnoteNode`
and a standalone single-space `TextNode`. When the definition's body starts with plain
text, Lexical's reconciliation merges that separator into the body's own `TextNode`
(`' '` + `'The note.'` → `' The note.'`) rather than leaving it as a distinct sibling, so
export's old identity check (`rest[0].getTextContent() === ' '`) no longer matched it —
the merged space survived into the exported content, and `mdast-util-gfm-footnote` then
added its own separator space on top. All five existing fixtures that carried this
defect's `.expected.md` sidecar (`footnotes.md`, `link-with-footnote-reference.md`,
`known-defects/other-emphasis-footnote-not-wrapped.md`, `emphasis-footnote-only.md`,
`strong-mixed-text-math-footnote.md`) had a definition body starting with plain text —
exactly the shape that triggers the merge.

Fixed in `convertFootnoteInlineChildren` (`lexicalToMdast.ts`) by operating on the mdast
output instead of trying to detect whether the separator survived as a distinct Lexical
node: after building a definition's inline content, strip exactly one leading space
character from the first text child (dropping the node if it becomes empty), which
handles the merged and unmerged cases identically. The removal is sentinel-aware — it
skips past any annotate-mode boundary token spliced into the same node before looking
for the space — so it doesn't perturb where those tokens land (the invariant
`annotated-serialize-corpus.test.ts` pins for #970).

- **`20-footnote-multiple-definitions.md`**: two numeric footnote definitions, both
  already at the document's true end. Byte-identical, fixed point.
- **`20-footnote-named-label.md`**: a named (`[^note]:`) definition alongside a numeric
  one, both at the document's true end. Byte-identical, fixed point.

A second, previously unconfirmed behaviour was reported alongside the spacing defect:
round-tripping a document that groups its footnote definitions under a heading
partway through the document (rather than at the very end) moves those definitions to
the end. This is now confirmed, not hypothetical, and traced to two pieces of existing,
intentional machinery working together rather than to any accidental interaction with
the spacing fix above:

- On import, `preprocessFootnoteDefinitions` (`mdastToLexical.ts`) unconditionally
  extracts *every* `footnoteDefinition` node from wherever it's found in the source tree
  and appends it at the absolute end of the document — already exercised by
  `footnote-collection.test.ts`'s blockquote- and list-nesting assertions.
- On export, `splitFootnoteSection` (`lexicalToMdast.ts`) only ever reconstructs a
  footnote section from the document's *trailing* contiguous run — it has no way to
  place a definition back in the middle of a document.

Together, any footnote definition that isn't already the very last content in the source
is unconditionally relocated to the end on round-trip. Rewriting both sides to preserve
a definition's original position would be a materially larger structural change, and the
issue explicitly frames relocation as "a defensible normalisation on its own" as long as
it isn't silent — so the fix here is to document and pin the behaviour, not prevent it:

- **`20-footnote-definition-relocation.md`** + `.expected.md`: a footnote reference, a
  `## Footnotes` heading, the definition, a `## More` heading, and trailing prose. Pins
  that the definition moves past both headings to the very end of the document (leaving
  `## Footnotes` with nothing beneath it — the exact edge case the issue calls out), that
  no synthesized `---` separator appears in the emitted markdown (the internal
  `HorizontalRuleNode` used to mark the footnote section in Lexical is stripped by
  `splitFootnoteSection` before export, per `footnote-collection.test.ts`'s "should not
  produce a thematicBreak in MDAST output"), that the relocated definition carries only a
  single space after its colon (the two defects don't compound), and that the relocated
  output is itself a stable fixed point on a second pass. The `.expected.md` content is
  generated from the actual pipeline output, not hand-predicted, per this corpus's own
  convention.

## The `60-*` fixture set

Fixed [#60](https://github.com/verveguy/liminis-editor/issues/60): `stringifyMarkdown`
rendered every GFM table delimiter-row cell down to `markdown-table`'s library-enforced
minimum — a bare `-`, or `:-`/`-:`/`:-:` with alignment colons — regardless of how the
source table was written. A table authored with the conventional three-hyphen delimiter
(`| --- | --- |`), the form GFM, `remark-stringify`, and Prettier all produce, was
rewritten to `| - | - |` on the first serialize, churning a table nobody actually
edited. `tablePipeAlign: false` (see `stringify.ts`'s `gfmToMarkdown()` call), the option
this codebase deliberately sets to avoid column-width padding, is also what forces this
dash-count minimum in `markdown-table` — there's no separate option for one without the
other. Fixed with `widenTableDelimiterDashes()`, a text-level post-process (the same
pattern already used elsewhere in `stringify.ts` for other `mdast-util` quirks) that
widens the library's exact single-dash form up to three hyphens. Rather than rewriting
every line that merely *looks* delimiter-shaped, it only ever considers the second line
of a contiguous run of pipe-led lines — the position a GFM delimiter row is always in —
so a body row whose cells' content happens to be a bare `-` (which renders identically to
a delimiter row) is never mistaken for one and rewritten. Lines inside fenced code blocks
or `$$...$$` math blocks are excluded from that run entirely, so a verbatim block that
happens to contain a line shaped like a delimiter row isn't touched either. Column
alignment itself was already correct (fixed for #907) and is untouched by this change.

- **`60-table-conventional-three-hyphen.md`**: a plain two-column table with no
  alignment, delimiter already at the conventional `---` width. Byte-identical, fixed
  point.
- **`60-table-width-padded-delimiter.md`** + `.expected.md`: a table authored with
  width-padded delimiters (`|-------|-----------|`) that also drop the pipe-padding
  spaces GFM conventionally uses. Canonicalizes to the standard single-space-padded,
  three-hyphen form — byte-exact preservation of arbitrary delimiter widths is a
  documented non-goal (see the issue's Assumptions), consistent with this corpus's
  general willingness to accept one-time canonicalization in exchange for a stable fixed
  point. The `.expected.md` content is generated from the actual pipeline output, not
  hand-predicted, per this corpus's own convention.
- **`60-table-all-alignment-kinds.md`**: all four alignment kinds (left, center, right,
  none) in one table, conventional three-hyphen delimiters with colons. Byte-identical,
  fixed point — a regression guard for the pre-existing, unrelated alignment-preservation
  behavior (#907) alongside the new dash-width fix.
- **`60-table-empty-cells.md`**: empty header-row and body-row cells. Byte-identical,
  fixed point.
- **`60-table-in-blockquote.md`**: a table nested inside a blockquote, where every line
  (including the delimiter row) carries a `> ` prefix. Byte-identical, fixed point —
  regression guard for a gap CodeRabbit caught in review: the delimiter-row matcher
  originally anchored on `[ \t]*\|` and never matched a blockquote-prefixed line, so
  tables inside blockquotes silently kept their un-widened single-dash delimiters. Fixed
  by allowing a leading run of `>` markers (with surrounding spaces/tabs) before the
  matcher's opening pipe.
- **`60-table-protected-regions.md`**: a delimiter-row-shaped line inside an inline code
  span, a `$$...$$` math block, and a fenced code block, all in the same document as a
  real table. Byte-identical, fixed point — regression guard (also from CodeRabbit
  review) confirming the verbatim-region skip logic leaves protected content's
  single-dash form untouched while still widening the real table.
- **`60-table-dash-only-body-cells.md`**: a table whose body row's cells are each
  literally just `-`, which renders identically to a delimiter row. Byte-identical, fixed
  point — regression guard for a data-corruption bug GitHub Copilot caught in review: the
  original shape-only matcher would widen *any* delimiter-shaped line anywhere in the
  output, including this body row, silently turning a user's `-` cell content into `---`.
  Fixed by restricting widening to the second line of each pipe-led run (the position a
  delimiter row is structurally guaranteed to be at), never a later row regardless of its
  shape.

The two `known-defects/other-table-*` fixtures and several incidentally-affected
fixtures elsewhere in this corpus (list-item block content, blank-line-before-list,
colon-paragraph joins) carried tables using the old single-dash form purely to match the
pre-fix defect; those were updated in place to the conventional three-hyphen form
alongside this fix. Their alignment-preservation-related `known-defects` classification
is unchanged — only their delimiter row's hyphen count moved.

## Diagnosing a failure

On mismatch, the test throws with a unified diff between expected and actual content
(see `formatUnifiedDiff` in `../../roundtrip-test-utils.ts`), localized to the changed
lines rather than dumping both full blobs.
