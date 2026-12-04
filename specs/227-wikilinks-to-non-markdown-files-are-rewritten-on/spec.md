# Feature Specification: Wikilinks to non-markdown files survive a save unchanged

**Feature Branch**: `fabrik/issue-227`
**Created**: 2026-12-04
**Status**: Specified
**Input**: User description: "## Problem

A genuine `[[…]]` wikilink whose target ends in a known file extension does not survive a full editor round trip (import → Lexical → export). It is silently rewritten on every save. In two cases data is lost.

Measured on `main` (2026-12-04), through `roundTrip()` in `src/app/mapper/__tests__/roundtrip-test-utils.ts`, input `Text <link> end.\n`:

| Source | Saved as |
|---|---|
| `[[Note]]`, `[[work:wi-x]]`, `[[a.b]]`, `[[v1.2 plan]]` | unchanged ✅ |
| `[[data.json]]` | `[data.json](data.json)` |
| `[[image.png]]`, `[[report.pdf]]`, `[[notes.txt]]`, `[[folder/file.csv]]` | the same: an ordinary markdown link |
| `[[data.json\|My data]]` | `[My data](data.json)` |
| `[[data.json#^b1]]` | `[data.json](data.json)`, **block id lost** |
| `[[work:a.json]]` | `<work:a.json>`, an autolink, because `work:` reads as a scheme |
| `![[image.png]]` | `\![image.png](image.png)`, **embed destroyed** (an escaped literal `!` plus a link) |
| `[[Note.md]]` | `[[Note\|Note.md]]` (documented in the fixture README as `other-wikilink-blockid-md-extension-stripped`, untracked until now) |

The round-trip corpus has no fixtures for wikilinks to non-`.md` targets, which is why the byte-identical round-trip tests haven't caught this.

## Cause

- **Import:** `wikiTargetToUrl` / `wikiLinkTargetToUrl` (`src/utils/file-types.ts`) leave a target with a known file type as-is. They only append `.md` to an extension-less one, so `[[data.json]]` → URL `data.json`.
- **Export:** `convertLinkNode` (`src/app/mapper/lexicalToMdast.ts`) re-emits a wikilink only when `isWikiLinkUrl(url)` holds, meaning the URL contains `.md` or is an anchor or directory. This is required **even for a link that was genuine wikilink syntax on import** (`getWikiLinkOrigin()`, the `isGenuineWikiLink` flag). A non-`.md` URL fails, so the link is exported as a standard markdown link (or an autolink).
- **`.md` targets:** the URL is the only record of the target, so export can't tell `[[notes.md]]` from `[[notes]]`. It strips the extension, then emits the original text as an alias.
- **`![[image.png]]`:** with no `#^blockId` this is not a transclusion, so it imports as text `!` plus a wikilink. The wikilink then exports as a markdown link, and the `!` is escaped to keep it from forming an image.

## Fix direction

The node already records that it came from `[[…]]` syntax (`getWikiLinkOrigin()`). Make that the source of truth:
- Record the **original wikilink target text** on the link node at import. Include any `.md` suffix, the alias and whether one was present, and the block id. Keep it in Lexical JSON and clone/import/export as the existing origin flag is.
- On export, a genuine wikilink is always re-emitted as `[[original-target(#^blockId)(|alias)]]`. It no longer depends on `isWikiLinkUrl`. Navigation can keep using the derived URL.
- If the user edits the link's URL or text in the editor, fall back to today's derivation. Decide and document this, e.g. "an edited link is re-derived".
- `![[file.ext]]` (an embed with no block id): make it survive byte-identically. The minimum is to stop splitting it into an escaped `!` plus a markdown link. Rendering it as an embed is out of scope.

## Acceptance criteria

- Every row in the table above round-trips byte-identically. Add fixtures under `src/app/mapper/__tests__/fixtures/roundtrip/<N>-wikilink-file-targets/`, including the alias, block id, folder path, `prefix:file.ext`, `![[image.png]]` and `[[Note.md]]` / `[[notes.md#^01ABC]]` cases.
- Move the `other-wikilink-blockid-md-extension-stripped` fixture from \"known defect\" (`.expected.md`) to an ordinary byte-identical fixture, and update the README entry.
- Link navigation (`OPEN_LINK` URL for `[[data.json]]` → `data.json`, for `[[Note]]` → `Note.md`) is unchanged. `WikiLinkExistencePlugin` and the inline reference chips (#223) still resolve the same targets.
- Ordinary markdown links (`[x](data.json)`) and `wikiLinkPromotion: 'off'` behaviour are unchanged. The existing corpus passes with no `.expected.md` changes except the one above.
- Older saved Lexical state without the new field still loads and exports as today.
- CHANGELOG entry under `## Unreleased` (Fixed).

## Out of scope

- Rendering `![[image.png]]` as an image or file embed."

## Background

The editor opens a markdown note, converts it to its internal rich-text model, and writes markdown back on save. A `[[…]]` wikilink that points at a non-markdown file (`[[data.json]]`, `[[image.png]]`, `[[folder/file.csv]]`) does not come back as written. It is rewritten as an ordinary markdown link, or as an autolink when the target starts with a `prefix:`. This happens on every save, with no user action, so a user who only opens and saves a note gets a changed file. It is also noisy in version control.

Two of the rewrites lose data:

- The block id is dropped from `[[data.json#^b1]]`.
- The embed `![[image.png]]` becomes an escaped `!` followed by a link, so it is no longer an embed.

A third case, `[[Note.md]]`, is rewritten to `[[Note|Note.md]]`. It was already known, as the fixture `other-wikilink-blockid-md-extension-stripped`, but nothing tracked it as a defect.

Measured behaviour on `main` (2026-12-04), for the input `Text <link> end.\n`:

| Source | Saved as today |
|---|---|
| `[[Note]]`, `[[work:wi-x]]`, `[[a.b]]`, `[[v1.2 plan]]` | unchanged (already correct) |
| `[[data.json]]` | `[data.json](data.json)` |
| `[[image.png]]`, `[[report.pdf]]`, `[[notes.txt]]`, `[[folder/file.csv]]` | an ordinary markdown link |
| `[[data.json\|My data]]` | `[My data](data.json)` |
| `[[data.json#^b1]]` | `[data.json](data.json)`, **block id lost** |
| `[[work:a.json]]` | `<work:a.json>` (autolink) |
| `![[image.png]]` | `\![image.png](image.png)`, **embed destroyed** |
| `[[Note.md]]` | `[[Note\|Note.md]]` |

The cause, as reported in the issue: the editor keeps only a derived link address and a flag saying the link came from wikilink syntax. When saving, it re-emits wikilink syntax only if the derived address looks like a markdown note, an anchor or a directory. The derived address does not record what the author actually wrote. It cannot tell `[[notes.md]]` from `[[notes]]`, and it cannot carry an alias or block id for non-markdown targets. The round-trip test corpus has no fixtures for these targets, so the byte-identical round-trip tests never caught it.

The direction the reporter proposes is to treat "this came from a wikilink, and this is exactly what was written" as the source of truth on save. Navigation keeps using the derived address.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Wikilinks to non-markdown files are saved exactly as written (Priority: P1)

A note author has links such as `[[data.json]]`, `[[report.pdf]]`, `[[folder/file.csv]]` and `[[data.json|My data]]`. They open the note, make no change to those links, and save. The saved text of each link is identical to what they wrote.

**Why this priority**: This is the core defect. It is a silent rewrite on every save, and it affects every wikilink to a file with a known extension.

**Independent Test**: Run each non-markdown wikilink form through the full round trip (markdown in, editor model, markdown out). The output must be byte-identical to the input.

**Acceptance Scenarios**:

1. **Given** a note containing `Text [[data.json]] end.`, **When** it is opened and saved unchanged, **Then** the saved text is `Text [[data.json]] end.`
2. **Given** `[[image.png]]`, `[[report.pdf]]`, `[[notes.txt]]` or `[[folder/file.csv]]`, **When** round-tripped, **Then** each is unchanged.
3. **Given** `[[data.json|My data]]`, **When** round-tripped, **Then** the alias is preserved and the link is not converted to `[My data](data.json)`.
4. **Given** `[[work:a.json]]`, **When** round-tripped, **Then** the output is `[[work:a.json]]`, not `<work:a.json>`.

---

### User Story 2 - Block ids and `.md` extensions are not lost or invented (Priority: P1)

An author writes `[[data.json#^b1]]`, `[[Note.md]]` or `[[notes.md#^01ABC]]`. Saving does not drop the block id. It does not strip a `.md` suffix, and it does not add an alias to compensate.

**Why this priority**: The block id is real data loss. The `.md` case is a known defect that currently has no tracking beyond a README note. Both share a root cause with User Story 1.

**Independent Test**: Round-trip each form and compare byte for byte. Also run the existing `other-wikilink-blockid-md-extension-stripped` fixture as an ordinary byte-identical fixture.

**Acceptance Scenarios**:

1. **Given** `[[data.json#^b1]]`, **When** round-tripped, **Then** the saved text is `[[data.json#^b1]]`.
2. **Given** `[[Note.md]]`, **When** round-tripped, **Then** the saved text is `[[Note.md]]`, not `[[Note|Note.md]]`.
3. **Given** `[[notes.md#^01ABC]]`, **When** round-tripped, **Then** the saved text is unchanged.
4. **Given** `[[Note]]` (no extension), **When** round-tripped, **Then** it stays `[[Note]]` and does not gain `.md`.

---

### User Story 3 - `![[file.ext]]` is not destroyed (Priority: P1)

An author has `![[image.png]]`, an embed-style reference with no block id. Saving does not split it into an escaped `!` and a markdown link. The text round-trips byte-identically. It does not need to render as an image.

**Why this priority**: This is the other data-loss case. The embed marker is silently replaced by escaped literal text.

**Independent Test**: Round-trip `Text ![[image.png]] end.` and compare byte for byte.

**Acceptance Scenarios**:

1. **Given** `![[image.png]]`, **When** round-tripped, **Then** the saved text is `![[image.png]]` and contains no `\!` and no `[image.png](image.png)`.
2. **Given** an existing transclusion with a block id (for example `![[Note#^id]]`), **When** round-tripped, **Then** behaviour is unchanged from today.

---

### User Story 4 - Navigation and link resolution are unaffected (Priority: P2)

A user clicking `[[data.json]]` or `[[Note]]` is taken to the same place as before. Existence checks and inline reference chips resolve the same targets.

**Why this priority**: The fix changes what is stored for saving. It must not change how links are followed.

**Independent Test**: Compare the open-link request for `[[data.json]]` (address `data.json`) and `[[Note]]` (address `Note.md`) before and after. Run the existing existence-check and reference-chip tests unchanged.

**Acceptance Scenarios**:

1. **Given** `[[data.json]]`, **When** the link is activated, **Then** the open-link address is `data.json`.
2. **Given** `[[Note]]`, **When** the link is activated, **Then** the open-link address is `Note.md`.
3. **Given** wikilinks of every form above, **When** the existence check and inline reference chips (#223) resolve them, **Then** they resolve the same targets as before.

---

### User Story 5 - Edited links and old saved state keep today's behaviour (Priority: P2)

If the user edits a wikilink's address or text in the editor, the link is re-derived from what they entered, as it is today. A document stored by an earlier version of the editor, without the new original-text record, still loads and saves exactly as it does today.

**Why this priority**: These are the compatibility boundaries. The fix must not regress edited links or break existing stored documents.

**Independent Test**: (a) Import `[[data.json]]`, change its target or display text programmatically, export, and check that the output reflects the edit. (b) Load a saved editor state that lacks the new field and compare its export with today's.

**Acceptance Scenarios**:

1. **Given** a wikilink imported from `[[Note]]`, **When** the user changes its address or text, **Then** the saved result is derived from the edited link, not the original text.
2. **Given** a stored editor state with no original-text record, **When** it is loaded and saved, **Then** the output is identical to what the current editor produces.
3. **Given** an ordinary markdown link `[x](data.json)`, **When** round-tripped, **Then** it stays `[x](data.json)`.
4. **Given** `wikiLinkPromotion: 'off'`, **When** a document is round-tripped, **Then** behaviour is unchanged.

---

### Edge Cases

- Alias present versus absent: `[[data.json]]` and `[[data.json|data.json]]` are different text and must each round-trip as written.
- A target containing a folder path (`folder/file.csv`) and one containing spaces or dots in the name (`v1.2 plan`, `a.b`).
- A target with a `prefix:` that reads like a scheme (`work:a.json`, `work:wi-x`).
- A block id on a non-markdown target (`data.json#^b1`) and on a `.md` target (`notes.md#^01ABC`).
- `![[image.png]]` adjacent to other text or other links in the same paragraph.
- An alias that contains characters needing escaping, such as `|` or `]`. The original text is reproduced exactly as written.
- A link that is cloned, copied or pasted within the editor keeps its original text. When it is pasted from another source, it is treated as a link without original text.
- A wikilink inside other inline formatting (emphasis, list item, table cell) behaves the same as in a plain paragraph.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: When a link that came from `[[…]]` syntax is not edited, saving writes back the exact original target text, including any `.md` suffix, any `#^blockId`, and the alias if one was written. Whether an alias was present is also preserved.
- **FR-002**: The wikilink forms in the table in the Background round-trip byte-identically through the full editor round trip. The forms are `[[data.json]]`, `[[image.png]]`, `[[report.pdf]]`, `[[notes.txt]]`, `[[folder/file.csv]]`, `[[data.json|My data]]`, `[[data.json#^b1]]`, `[[work:a.json]]` and `[[Note.md]]`. The forms that already round-trip stay unchanged: `[[Note]]`, `[[work:wi-x]]`, `[[a.b]]` and `[[v1.2 plan]]`.
- **FR-003**: `[[notes.md#^01ABC]]` round-trips byte-identically.
- **FR-004**: `![[file.ext]]` with no block id round-trips byte-identically. It is not exported as an escaped `!` plus a markdown link. It need not render as an embed.
- **FR-005**: Whether a genuine wikilink is re-emitted as `[[…]]` does not depend on the shape of its derived link address.
- **FR-006**: If the user changes the link's address or text in the editor, the link is saved from the edited link, using today's derivation, and the original text is not reused.
- **FR-007**: The open-link address is unchanged. `[[data.json]]` opens `data.json` and `[[Note]]` opens `Note.md`.
- **FR-008**: The wikilink existence check and the inline reference chips (#223) resolve the same targets as before for every wikilink form.
- **FR-009**: Ordinary markdown links (for example `[x](data.json)`) and behaviour under `wikiLinkPromotion: 'off'` are unchanged.
- **FR-010**: The original-text record is stored in the editor's saved state. It survives serialization and deserialization, and a duplicated link keeps it.
- **FR-011**: A saved editor state without the original-text record loads and exports exactly as it does today.
- **FR-012**: New round-trip fixtures under `src/app/mapper/__tests__/fixtures/roundtrip/<N>-wikilink-file-targets/` cover the plain, alias, block id, folder path, `prefix:file.ext`, `![[image.png]]`, `[[Note.md]]` and `[[notes.md#^01ABC]]` cases.
- **FR-013**: The fixture `other-wikilink-blockid-md-extension-stripped` moves from "known defect" (`.expected.md`) to an ordinary byte-identical fixture, and its README entry is updated.
- **FR-014**: The rest of the existing round-trip corpus passes with no change to any `.expected.md`.
- **FR-015**: `CHANGELOG.md` gains an entry under `## Unreleased`, in the Fixed section. The package version is not bumped.

### Key Entities *(if applicable)*

- **Genuine wikilink**: A link that was written as `[[…]]` in the source markdown, as opposed to a markdown link or autolink.
- **Original wikilink text**: Exactly what the author wrote between the brackets. It covers the target (with any `.md` suffix), the block id, and the alias, including whether an alias was present.
- **Derived link address**: The address used for navigation and existence checks, computed from the target (for example `Note` → `Note.md`). It is not what is saved for an unedited genuine wikilink.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every wikilink form listed in FR-002 and FR-003 round-trips byte-identically. The corpus has an automated fixture for each.
- **SC-002**: `![[image.png]]` round-trips byte-identically, with zero escaped `!` and zero generated markdown links in the output.
- **SC-003**: Opening and saving an unedited note that contains these links produces zero textual change to them.
- **SC-004**: The full existing round-trip corpus passes, with exactly one `.expected.md` change (the `other-wikilink-blockid-md-extension-stripped` fixture becomes byte-identical).
- **SC-005**: The existing tests for open-link addresses, link existence and inline reference chips pass without modification.
- **SC-006**: A saved editor state created before this change loads and exports identically to current behaviour.

## Assumptions

- An "edited" link means the user changed its address or its visible text in the editor. In that case, the link is re-derived with today's rules (FR-006). This is the decision the issue asks to be documented, and it is expected to be recorded as an ADR in `docs/decisions/` named for this issue number. The re-derived output is not guaranteed to match the original text.
- `![[file.ext]]` without a block id only needs to survive as text. Rendering it as an image or file embed is out of scope.
- A link pasted from outside the editor, or created through the editor's link UI, has no original-text record and follows today's derivation.
- Release as a patch change under `## Unreleased`, following the repository's `0.x` rule that additive fixes do not take the minor slot.
- Unknown or unrecognised extensions are treated the same as known ones, because the original text is preserved regardless of extension. Behaviour for extension-less targets (`[[Note]]`) is unchanged.

## Out of Scope *(optional)*

- Rendering `![[image.png]]` as an image or file embed.
- Changing how wikilink targets are resolved or navigated, including the derived address rules.
- Normalising or "tidying" wikilinks on save. Preservation is the goal.
- Changes to ordinary markdown link handling or to `wikiLinkPromotion` modes.

## Source References *(optional)*

- Issue #227 (liminisapp/liminis-editor)
- Round-trip harness: `src/app/mapper/__tests__/roundtrip-test-utils.ts`
- Related: #223 (inline reference chips); the fixture README entry for `other-wikilink-blockid-md-extension-stripped`
- Prior ADRs on wikilink handling and `CLAUDE.md` rules for ADRs (`adr-<issue>-<slug>.md`, amend rather than rewrite)
