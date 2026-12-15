# Changelog

All notable changes to `@liminis/editor` are documented here. This project
follows [Semantic Versioning](https://semver.org/).

## 0.9.0 — 2026-12-15

### Added

- **The editor context menu now opens on block transclusions
  (`![[file#^id]]`).** Right-clicking a transclusion — its content, the `↗`
  badge, or a nested link, in any state, editable or read-only — previously
  gave the native menu. It now offers "Chat about this…" (with the transcluded
  text) and the `correction` entry. New optional props
  `transclusionContextMenuItems` and `onTransclusionContextMenu` let a host add
  items, optionally scoped by `TransclusionBlockType`, and learn which
  transclusion was targeted (`TransclusionTarget`). Hosts that pass neither see
  no change to text-selection menus. Annotation kinds other than `correction`
  are not offered on transclusions. See ADR-219.
- **Annotations can now be created on block transclusions.** Every configured
  `contextMenu` annotation kind is offered when the context menu opens on a
  transclusion, in all four states (resolved, unresolved, circular,
  depth-exceeded), and choosing one calls `onCreateAnnotation` with an anchor on
  the embed's reference in the host document (`targetText` is the raw
  `![[file#^id]]`; nothing from the source document). The marker re-places on the
  same embed after save and reload, shows as an outline around the embed, and
  works with `activeAnnotationId` and `scrollToAnnotation`. The ADR-219
  restriction is lifted; `correction` is unchanged (legacy panel, resolved only).
  The same fix keeps `- ![[file#^id]]` list items annotatable. See ADR-222 and
  `docs/annotations.md#embed-annotations`.

  **For consumers — nothing breaking.** `ANCHOR_SCHEMA`, `Anchor` and
  `AnchorFields` are **unchanged**, and anchors persisted before this change load
  and place as before; an embed annotation is an ordinary anchor whose
  `targetText` is exactly one embed reference, so older consumers parse it
  without loss. `OPEN_ANNOTATION_COMPOSER_COMMAND`'s payload gains an optional
  `nodeKey` (additive). Hosts using fuzzy `resolveAnchors` re-attachment should
  know a changed block id can re-attach to a different embed; the editor's own
  placement is exact-string. Cut-and-paste of an annotated embed drops its marker
  until reload.

- **Hosts can register inline reference types: `[[prefix:id]]` wikilinks
  render as live chips.** A new optional `EditorHostServices.inlineReferences`
  member takes `{ prefix, resolve, subscribe?, onClick }` registrations. A
  wikilink whose target is `<registered-prefix>:<id>` renders as an inline chip
  showing the host-resolved label and optional status (with loading and
  unresolved states, and live updates from `subscribe`), also inside block
  transclusions. Clicking it calls the host's `onClick(id)` — no file
  navigation — and the existence check no longer flags it. The stored form is
  still an ordinary wikilink, so documents round-trip byte for byte. New public
  types: `InlineReferenceRegistration`, `InlineReferenceResolution`. A host that
  registers nothing sees no change. While a prefix is registered it shadows a
  note literally named `prefix:…`. See ADR-223 and "Inline reference chips" in
  `docs/editor-api.md`.

### Fixed

- **Wikilinks to files are no longer rewritten on save.** A `[[…]]` link whose
  target has a file extension (`[[data.json]]`, `[[image.png]]`,
  `[[folder/file.csv]]`, `[[data.json|My data]]`) was saved as an ordinary
  markdown link — or as an autolink for `[[work:a.json]]` — every time the note
  was opened and saved. `[[data.json#^b1]]` also lost its block id,
  `![[image.png]]` became an escaped `\!` plus a link, and `[[Note.md]]` became
  `[[Note|Note.md]]`. An unedited wikilink is now saved exactly as written:
  target, `.md` suffix, block id, and alias (including `[[a|a]]` and `[[a|]]`).
  Navigation, existence checks and inline reference chips are unchanged. A link
  you edit in the editor (its address, text, formatting or block id) stays a
  wikilink and is saved from its current state, so it can differ from its
  original spelling; an embed keeps its `!` through any edit. Only a URL changed
  to an outside address (`https:`, `mailto:`, …) turns it into a markdown link
  (`![text](url)` for an embed). See ADR-227. Saved editor state gains an optional `wikiSource` field on link
  nodes; state without it loads and saves as before.
- **`./markdown` consumers:** `parseMarkdown` now sets `data._aliasWritten` on a
  `wikiLink` that had an alias, and `data._embed` on a `![[file]]` with no
  block id (previously a text `!` plus a link). `stringifyMarkdown` honours
  both, so `[[a|a]]` and `![[file]]` round-trip byte for byte. The vendored
  `wikiLinkToMarkdown` is unchanged.

## 0.8.1 — 2026-11-19

### Internal

- **Dev-only: the linter is now Oxlint (type-aware) and the package builds on
  TypeScript 7.** ESLint and `typescript-eslint` are replaced by Oxlint with
  `oxlint-tsgolint`, and `typescript` moves from `^6.0.3` to `^7.0.2`, which
  `typescript-eslint` could not support. **There is no consumer-facing change:**
  `typescript` is a devDependency, so the peer ranges are unchanged, and the
  emitted `.d.ts` files were checked against a TypeScript 6 consumer. The
  ADR-075 `window.api` guard is kept as a small Oxlint plugin. See ADR-209.

## 0.8.0 — 2026-11-18

### Breaking

- **Lexical 0.53.** The twelve Lexical peer ranges move from `^0.52.0` to
  `^0.53.0`, in step with the version this package is now built and tested
  against (ADR-92's single-caret policy). **This is breaking:** the two ranges
  do not overlap, so a consumer on Lexical 0.52 must upgrade its whole Lexical
  family to 0.53 before taking this release. For code that uses Lexical
  directly, 0.53 removes the extensions deprecated in 0.52 and the unchecked
  type arguments on node traversal (`getChildren<T>()`, `getParent<T>()`,
  `$getNodeByKey<T>()` and the rest), which now have to be narrowed with a
  node guard. See Lexical's release notes for the full list. The editor itself
  needed one change: the correction panel's replace-all walk now narrows with
  `$isElementNode` instead of a cast that 0.53 rejects. Behaviour is
  unchanged.

### Added

- **Add elements and relationships from a C4 diagram.** In layout-edit mode the
  C4 node now passes `onEdit` to `@liminis/diagrams`' interactive renderer. An
  added element or relationship inserts exactly the line `applyC4Edit` returns,
  and the reported positions replace the node's manual layout in the same
  editor update, so one undo reverts both. An edit `applyC4Edit` rejects changes
  nothing. Additive; see ADR-194.
- **Hand-editing C4 source no longer clears manual positions.** The layout used
  to be discarded whenever the set of element ids changed. It is now merged when
  the edit is committed: positions of elements that still exist are kept and
  those of removed (or renamed) elements are dropped. A source that does not
  parse drops nothing.
- **One context menu in C4 layout mode.** Right-clicking (or long-pressing) the
  diagram in layout mode used to open two overlapping menus: the diagram's
  add-element menu and the editor's. The C4 node now uses the
  `onContextMenu` hook of `@liminis/diagrams` 0.2.1 and shows a single menu:
  the diagram's add-element and boundary items as their own groups, above the
  editor's items. Over a node the menu holds the editor's items only. Outside
  layout mode, and for Mermaid and images, the menu is unchanged.

- **Transclusions navigate to their source.** Every `![[file#^id]]`
  transclusion now ends in a small "↗" badge. Clicking it (read-only) or
  Cmd/Ctrl-clicking it (editable) emits the same block-scoped
  `OPEN_LINK { url, blockId }` that a `[[file#^id]]` link does, so a host that
  already handles block-scoped links needs no change. The badge also appears on
  unresolved, circular and depth-exceeded transclusions, where it opens the
  referenced file. Wiki links inside transcluded content are now clickable too
  and open their own target. Additive; see ADR-192.

### Fixed

- **The C4 node no longer jumps when you drop a node after dragging it past the
  diagram's edge.** Since `@liminis/diagrams` 0.2.0 the frame grows live during
  the drag; on release the diagram used to shift by the growth (by half of it on
  the right, because the node centres its diagram). The dropped node now stays
  where you dropped it, and nothing is clipped **at any point during the
  drag** (#206). A node dragged past the top used to end up mostly hidden under
  the text above the diagram, and past the left edge the drawing spilled out of
  its container. All four edges now behave alike: the diagram opens in the drag
  direction, other nodes stay put on screen, and past the left or right edge it
  stays centred and shrinks to fit. There is no longer any compensation at
  release and no leftover offset after an out-and-back drag. Requires
  `@liminis/diagrams` ^0.2.2 (`holdOrigin={false}` and `onOriginShift`); the
  editor scrolls its scroller (or the document) by the reported shift each
  frame. Where there is no scroll range the diagram shifts rather than hiding
  content. Additive; see ADR-203.

### Changed

- **`@liminis/diagrams` ^0.2.2** (was ^0.1.6). 0.2.0 adds structural
  editing (`onEdit`, `applyC4Edit`), used for adding elements and relationships
  above; 0.2.1 adds the `onContextMenu` hook, used for the single context menu;
  0.2.2 adds the `holdOrigin` opt-out and `onOriginShift` callback (#206). While
  dragging in layout-edit mode the canvas now grows as you drag past an edge,
  instead of only on release. Its `@dagrejs/dagre` floor rises to ^3.1.3.
- **Runtime dependency refresh.** `lucide-react` ^1.70.0,
  `mdast-util-definition-list` ^2.0.1, `mdast-util-from-markdown` ^2.1.0,
  `mermaid` ^12.3.0, `micromark-extension-definition-list` ^2.0.2, `zod`
  ^4.6.7 and `zustand` ^5.1.0, with the lockfile deduplicated so it resolves a
  single `micromark-util-types`. No public API change. `mdast-util-to-markdown`
  stays pinned at exactly 2.1.2 (#157).

## 0.7.0 — 2026-10-05

### Breaking

- **Lexical 0.52** (#152). The twelve Lexical peer ranges move from
  `^0.49.0` to `^0.52.0`, in step with the version this package is now built
  and tested against (ADR-92's single-caret policy). **This is breaking:** the
  two ranges do not overlap, so a consumer on Lexical 0.49, 0.50 or 0.51 must
  upgrade its whole Lexical family to 0.52 before taking this release. Lexical
  0.50–0.52 carry their own breaking changes for code that uses Lexical
  directly; the ones that touch an editor host are `SELECTION_CHANGE_COMMAND`
  now running before DOM reconciliation (0.52), ESM-only packages (0.51), and
  the removal of `LexicalNode.getCommonAncestor` (0.52). See Lexical's release
  notes for the full list. The upgrade also handles one behaviour change
  inside the editor: from 0.50,
  copying annotated text carried its annotation mark into the clipboard, so a
  paste would have created a second mark for the same annotation. Pasted
  content is stripped of marks, so it behaves as it did in 0.6.0.
- **Mermaid 12** (#136), which raises the browser floor: mermaid 12 targets
  ES2024 and Safari 17.4+, so a consumer that must support older browsers
  cannot take this release. `mermaid` moves from `^11.14.0` to `^12.0.0`.
  Diagrams look exactly as they did: mermaid 12 changed its default layout
  (dagre → ELK) and look (classic → `neo`), and the editor now pins
  `layout: 'dagre'` and `look: 'classic'` so existing documents do not
  re-lay out or restyle. Mermaid 12 also declares Node 22.12+ in its
  `engines`.

### Fixed

- **`mdast-util-to-markdown` is pinned to exactly `2.1.2`** (was `^2.1.2`).
  2.1.3 and 2.2.0 interact badly with how this package serialises preserved
  escapes (#17): an underscore typed next to a preserved escape was written out
  unescaped, so text such as `a \_b c_\ d` — with both backslashes preserved
  from the source — saved as `a \\_b c_\\ d` and re-opened as *emphasis*.
  `0.6.0` declared a caret range, so a fresh install of it today resolves 2.2.0
  and is affected. The rationale and the condition for lifting the pin are in
  `package.json`'s `//mdast-util-to-markdown` note; #157 tracks the last
  blocker.

### Changed

- **Runtime dependency floors raised** to the versions CI now tests against:
  `lucide-react` `^1.49.0`, `yaml` `^2.9.1`, `zod` `^4.6.5`. All minor or
  patch releases; nothing in this package's API changes.
- **`@liminis/diagrams` `^0.1.6`** (was `^0.1.5`). 0.1.6 only repoints its
  package metadata at the `liminisapp` organization; no API or rendering
  change.

## 0.6.0 — 2026-09-11

### Added

- **Block anchors render as badges** (#122, #124, #126, #127). Writing `^id`
  at the end of a line marks that block with an anchor, and the editor now
  renders it as a badge rather than raw text. This is the definition site for
  the block-scoped links and transclusion added in 0.5.0 — `[[file#^id]]`
  and `![[file#^id]]` address exactly these anchors.

  **The id is an opaque token.** ULIDs, raw-decimal snowflakes, NanoIDs
  (including `_` and `-`), UUID-shaped ids, base62 and short alphanumeric
  ids (`^a1b2c3`) all badge. There is no length or charset rule to satisfy.

  **Position is what disambiguates**, not the id's shape: the caret must
  start a token (line start, or preceded by whitespace) and the id must run
  to the end of the line. Ordinary prose is therefore left alone — `2^10`,
  `10^100`, `mc^2` and `a ^ b` are never badged, whether mid-line or at a
  line's end. A caret inside inline code, a fenced block or MathJax is
  likewise untouched, by construction rather than by special-casing.

  **An anchor may be wrapped in emphasis** — `**^id**`, `__^id__`, `*^id*`
  and `_^id_` all badge the id without the wrapper characters, matching what
  the reference resolver accepts. The wrapper must be symmetric.

  Anchors are recognised at a definition site only. A reference written
  mid-sentence (`![[file#^id]]`) is a wiki-link and has always resolved
  independently of position — unchanged here.

### Requires

- **A host resolver that matches.** For `![[file#^id]]` to resolve an anchor
  this editor badges, the embedding application must supply a
  `resolveTransclusion()` whose anchor rule agrees with the editor's. The
  Liminis app's resolver was widened in step (verveguy/liminis#1114); other
  hosts should match `/(?:^|\s)(?:(\*\*|__|\*|_)\^([^\s\]#*]+?)\1|\^([^\s\]#*]+))\s*$/`.
  The two rules are pinned against a shared case table
  (`src/markdown/__tests__/blockAnchorCases.ts`) so they cannot drift
  silently. A host on an older resolver will show badges it cannot resolve.

### Known limitations

- A bare number alone at the end of a line preceded by whitespace (`^100`),
  or wrapped in emphasis (`*^2*`), is badged. This is accepted rather than
  filtered: any minimum-length rule that excluded it would also exclude
  legitimate short ids such as `^a1b2c3`. Real mathematics is written in
  MathJax (`$x^2$`) and is excluded structurally.
- Asymmetric wrappers (`**^id_`) and non-emphasis wrappers (`~~…~~`,
  backticks, parentheses) are not recognised as anchors.

## 0.5.0 — 2026-09-09

### Added

- **Block-scoped wiki-links and transclusion** (#119). `[[file#^id]]` links
  to one specific block inside a file (Obsidian-style block-reference
  syntax) rather than the file as a whole; `![[file#^id]]` transcludes it —
  renders that block's live, current content inline at the reference site,
  reflecting source changes on next render. Backed by one new optional host
  service, `resolveTransclusion(file, blockId) => Promise<string | null>`
  (see `docs/editor-api.md`); with none injected, or one that can't resolve
  a reference, `![[file#^id]]` renders a clearly marked "unresolved"
  placeholder rather than throwing. A transclusion cycle is detected and
  rendered as a "circular transclusion" indicator rather than hanging;
  nesting is bounded to a depth of 8. Existing file-only `[[target]]` /
  `[[target|alias]]` wiki-links are unaffected — this is purely additive.
  See the README's "Block-scoped links and transclusion" section and
  `docs/decisions/adr-119-block-transclusion.md`.

## 0.4.1 — 2026-08-26

### Changed

- **`@liminis/diagrams` moves to `^0.1.5`.** The range was `^0.1.1` while the
  lockfile pinned `0.1.1`, so nothing actually resolved the newer builds. Two
  of the four releases in between affect this package's consumers:
  - `0.1.2` makes `renderC4DiagramToSVG` byte-identical across macOS and
    Linux. The same input and version previously produced different bytes per
    platform, and this package re-exports that function from
    `@liminis/diagrams/server`, so the inconsistency was passed straight
    through.
  - `0.1.3` fixes diagrams rendering clipped — an auto-layout viewBox that did
    not contain the diagram when an element outside a `System_Boundary`
    related to one inside it — and adds zoom.

  `0.1.4` and `0.1.5` add `/playground` and `/remark` subpaths, which this
  package does not use. (#116)

  No API change. The documentation site added since `0.4.0` lives in `site/`
  and is not part of the published tarball.

## 0.4.0 — 2026-08-23

### Breaking changes

- **`--vscode-*`, `--checkbox-border` and `--editor-brand` (26 names) stop
  being an override surface.** Every `--liminis-editor-*` name now carries
  its own real value directly, and every internal consumption site reads
  `--liminis-editor-*` only — the package no longer reads a legacy name
  anywhere. **Setting** a legacy name no longer themes the editor; **reading**
  one still works (each is declared as a one-line shim,
  `<legacy-name>: var(--liminis-editor-x);`, so `getComputedStyle` still
  returns a real value for a legacy name, e.g. for Zusammen's
  `--vscode-errorForeground`/`--vscode-focus-border` reads). Migrate any host
  still *setting* a legacy name to the corresponding `--liminis-editor-*`
  name instead. This was verified empirically (`getComputedStyle` in a
  running Electron shell), not assumed — see ADR-98's "Verified, not
  assumed" section for the CSS-cascade mechanics and why a shim can only
  ever preserve reads, not writes, without reintroducing the legacy
  dependence this change removes.
- **`--slashmd-*` (61 names) is gone entirely**, with no shim — verified
  zero hits across both `verveguy/zusammen` and `verveguy/liminis`. The
  ADR-092 defined-token baseline is updated to match.
- **`--liminis-editor-primary`/`-100` no longer forward to liminis-app's
  `--color-primary`/`-100`** (a token this package never defined, so the
  forward baked a meaningless literal, `#3b82f6`, whenever liminis-app
  hadn't set it — a defect, not a deliberate default). They now resolve to
  a value this package actually owns, derived from its own brand color
  (`--editor-brand`). Anything relying on the old `#3b82f6`-derived default,
  rather than overriding it, will see a visible color change.
- **`C4Component.tsx`'s six style expressions no longer read `--color-*`
  at all** — #98's one deliberate, documented exception (checking
  liminis-app's own Tailwind `--color-primary`/`-100`/`--color-muted-100`/
  `--color-muted-foreground` first, falling back to this package's own
  `--liminis-editor-*` default) is removed. Measured against both known
  consumers' current `main`, the two arms resolved identically in
  liminis-app and the fallback was otherwise dead — it changed no
  observable outcome anywhere it was deployed, while permanently coupling
  this package to a host-specific Tailwind namespace it does not define or
  control. Every internal consumption site under `src/` now reads
  `--liminis-editor-*` only, with no exception. A host that wants to
  override the C4 diagram colours sets `--liminis-editor-primary` and its
  siblings, unchanged by this issue. See ADR-98's amendment. (#101)

### Added

- **Every `--liminis-editor-*` name carries a real value directly** —
  including the 23 that previously baked a literal because their alias
  target was never defined by this package. See `README.md`'s "Theming: CSS
  custom properties" and ADR-98, superseding ADR-93. (#98)

### Changed

- **C4 diagram parsing, layout, and rendering now come from the published
  `@liminis/diagrams` package instead of a local copy.** `src/app/editor/c4/`
  is gone; `C4Component.tsx`, `C4Node.tsx`, `mdastToLexical.ts`, `index.ts`
  and `headless.ts` now import from `@liminis/diagrams/core`,
  `@liminis/diagrams/react`, and `@liminis/diagrams/server`. This is an
  internal source-of-implementation change only — `index.ts`'s and
  `headless.ts`'s exported names are unchanged, and no C4 parsing, layout,
  or rendering behavior changes. (#100)

## 0.3.0 — 2026-08-21

### Added

- **The package now *defines* `--liminis-editor-*` names, not only
  *consumes* them.** Every one of the 59 renamed (`0.2.0`) tokens gets a
  real `:root`/`.dark` declaration that aliases its previous
  (`--vscode-*`/`--slashmd-*`/`--color-*`/`--checkbox-*`) name via `var()`,
  so a host can read the new vocabulary directly — e.g.
  `getComputedStyle(el).getPropertyValue('--liminis-editor-foreground')` —
  and get a real, resolved value, unblocking
  [verveguy/zusammen#129](https://github.com/verveguy/zusammen/issues/129).
  A host that still only overrides a legacy name is unaffected: the alias
  resolves through that name's own `.dark`/`@media print` overrides at the
  point of use, so nothing changes for hosts (like `liminis-app`) that
  supply only `--color-primary`/`--color-muted-foreground` or any other
  legacy name. See `README.md`'s "Theming: CSS custom properties" and
  ADR-93. (#93)

### Changed

- **Three consumption sites' rendered color changes slightly**, as an
  accepted side effect of the above: `--vscode-errorForeground` and
  `--vscode-toolbar-hoverBackground` each had a real inconsistency between
  their own consumption sites' literal fallback values (pre-existing, not
  introduced by this change). Giving each token a single real default
  necessarily picks one value, unifying `.block-delete-button:hover
  .block-delete-icon` and `.search-close-button:hover` from `#f44336` to
  `#f14c4c` (matching `.editor-link-broken`'s existing color), and
  `.drag-handle:hover .drag-handle-icon` from `rgba(128, 128, 128, 0.1)` to
  `rgba(128, 128, 128, 0.15)` (matching the toolbar buttons' existing hover
  background). See ADR-93 for the full rationale. (#93)

### Breaking changes

- **The Lexical peer range moves from `^0.44.0` to `^0.49.0`** for `lexical`
  and all eleven `@lexical/*` packages (`code`, `code-prism`, `link`, `list`,
  `mark`, `markdown`, `react`, `rich-text`, `selection`, `table`, `utils`).
  These ranges do not overlap: a host still on Lexical 0.44.0–0.48.x will now
  see an unmet-peer-dependency warning on install, and must upgrade its
  Lexical family to 0.49.0 to install this version. The bump was verified by
  running the full suite, typecheck, lint, and build against 0.49.0 — no
  consumer-visible editor behavior changed; every check passed unmodified,
  with no source changes required. This is a deliberately narrow single-caret
  bump rather than a wide band spanning 0.44–0.49, since Lexical's `0.x`
  versioning permits every minor to break and a wide range would claim
  compatibility with four untested minors. See
  `docs/decisions/adr-92-lexical-peer-range-policy.md` and the `//peerDependencies`
  / `//lexicalPeerPolicy` notes in `package.json`. (#92)

### Fixed

- **A content reload no longer steals focus.** `CursorRestorePlugin` ended
  its restore with an unconditional `rootElement.focus()`, so any bump of
  `contentVersion` pulled the caret into the editor. A reload is not always
  the user's doing: when an agent writes the file that is open, the host
  bumps `contentVersion` too, and the editor grabbed focus out of whatever
  the user was typing in beside it — silently redirecting keystrokes into
  the document mid-sentence, repeatedly, for as long as the agent kept
  writing. The caret is now restored only when the editor already had
  focus; an unfocused editor is left entirely alone, selection included, so
  reconciliation cannot move focus as a side effect. This is the same rule
  `autoFocus` applies at mount — the editor never takes focus unasked — now
  covered on the reload path, which previously had no tests.

## 0.2.2 — 2026-08-19

### Added

- **`DocumentOutlineHandle` gains a markdown-derived entry source.** Issue
  #69's extraction dropped raw-mode support: an outline was only possible
  where a Lexical `<Editor>` is mounted. `handle.publishFromMarkdown(markdown)`
  now derives H1–H5 entries from markdown text alone — no Lexical editor, no
  DOM — using the same detection and text-extraction rules as the existing
  Lexical path, and `handle.setActiveLine(line)` resolves and highlights the
  active entry from a supplied source line, the raw-mode equivalent of the
  Lexical path's scroll-spy. Each markdown-derived entry carries a 1-based
  `line` (mdast's `position.start.line`), which a raw-mode host can scroll
  its own (non-Lexical) editor by. `deriveOutlineFromMarkdown` and
  `resolveActiveOutlineIndex` are also exported standalone. `<DocumentOutline>`
  gains an optional `onEntrySelect` prop, fired with the clicked entry
  alongside `handle.scrollToHeading` — needed on the markdown-derived path,
  where `scrollToHeading` no-ops with no Lexical editor to scroll. The
  existing Lexical/WYSIWYG path (`OutlinePlugin`, `<Editor
  documentOutlineHandle>`) is unchanged. See `docs/editor-api.md`'s "Raw-mode
  / markdown-derived entries" section. (#84)

## 0.2.1 — 2026-08-19

### Added

- **`<App>` now forwards `documentOutlineHandle` to its inner `<Editor>`.**
  Issue #69 added `documentOutlineHandle` to `EditorProps` but not to
  `AppProps`, so `<App>` consumers — most consumers, since `<App>` rather
  than `<Editor>` is what's typically embedded — had no way to reach the
  document outline. Pass `documentOutlineHandle` to `<App>` the same way you
  would to `<Editor>`; see `docs/editor-api.md`'s Document Outline section
  for the `<App>` example. (#80)

## 0.2.0 — 2026-08-19

Two breaking changes share this release, held together deliberately so
`liminis-app` and Zusammen absorb one breaking upgrade instead of two
consecutive ones.

### Breaking changes

- **The Tailwind requirement is dropped.** The four sites that previously
  depended on a host having Tailwind v4 configured with an `@source`
  directive now ship as semantic classes in `styles.css`
  (`.editor-loading`, `.editor-error-banner`, `.editor-app-root`,
  `.editor-container`). Hosts no longer need Tailwind installed, configured,
  or scanning this package's sources at all. See ADR-086. (#49)

- **The theming vocabulary is renamed off `--vscode-*`, `--slashmd-*`,
  `--color-*` and `--checkbox-*` to a single package-owned prefix,
  `--liminis-editor-*`.** All 59 CSS custom properties consumed by `src/` —
  previously split across those four inconsistent prefixes (`--slashmd-*`
  30, `--vscode-*` 24, `--color-*` 4, `--checkbox-*` 1) — are now documented
  and consumed under a single `--liminis-editor-*` prefix. See ADR-087.
  (#51)

  **This is not a silent break.** Every renamed property resolves through a
  fallback chain — `--liminis-editor-x` first, then that property's specific
  previous name, then its existing default — so a host that still only
  supplies `--vscode-*`/`--slashmd-*`/`--color-*`/`--checkbox-*` overrides
  keeps theming exactly as before. Nothing loses its theme on upgrade.

  **The old names are deprecated as of this release and will be removed in
  a future major version.** There is no forced migration deadline attached
  to `0.2.0` itself, but hosts relying on the old names should plan to
  migrate to `--liminis-editor-*` before that removal ships. See
  `README.md`'s "Migrating from the old names" section for the full
  previous-name -> new-name mapping.

  Neither known consumer has migrated, and both keep working — which is the
  fallback layer doing exactly the job it exists for. Measured rather than
  assumed, at the time of writing:

  - `liminis-app` supplies two of the four `--color-*` properties this
    package consumes: `--color-primary` (itself aliased to `var(--primary)`)
    and `--color-muted-foreground`. Those overrides continue to apply through
    the fallback chain.
  - Zusammen supplies 19 `--vscode-*` overrides in
    `app/src/renderer/index.css`, and is still on `^0.1.1`. It picks this
    release up when it upgrades, with its theming intact.

  [verveguy/zusammen#125](https://github.com/verveguy/zusammen/issues/125) was
  filed to port the rename into a vendored copy of this package's source. It
  is closed as completed, but no code changed: that vendored copy no longer
  exists, because Zusammen now installs from the registry.

### Added

- **`AnnotationEditorHandle` gains `getMarkRects(annotationIds?)`, which is a
  breaking change for any code that implements, constructs, or type-checks
  against `AnnotationEditorHandle`.** As a required interface member,
  TypeScript rejects any hand-built object satisfying the interface — a test
  double, an alternative host, a wrapper — that doesn't supply it, e.g.
  `TS2741: Property 'getMarkRects' is missing`. This is a compile-time break
  only: it does not change behavior for code that merely calls methods on a
  handle instance the package itself supplies, for example via
  `annotationEditorHandleRef`. **The fix is one line:** add a `getMarkRects`
  implementation to any hand-built object satisfying `AnnotationEditorHandle`.

  `getMarkRects` exposes current on-screen geometry for existing annotation
  marks — a host can now look up where an already-created annotation is
  rendered, not just the one-shot rect delivered at creation time. Returns a
  `Map<string, DOMRect[]>` keyed by annotation id, one `DOMRect` per
  constituent `MarkNode` (a multi-block annotation spans several), computed
  fresh from `getBoundingClientRect()` on every call. Omitting `annotationIds`
  returns geometry for every annotation with a currently live mark; an id
  with no live mark is simply absent, never an error. (#73)
