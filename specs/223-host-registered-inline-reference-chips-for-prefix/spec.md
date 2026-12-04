# Feature Specification: Host-registered inline reference chips for `[[prefix:id]]` wikilinks

**Feature Branch**: `fabrik/issue-223`
**Created**: 2026-12-04
**Status**: Specified
**Input**: User description: "Host-registered inline reference chips for `[[prefix:id]]` wikilinks (implements #220). Implements #220, the community request from Liminis Notes, parent shadoworg/liminis-notes#1471. #220 is the requester's record. This issue is the working spec. Goal: Add a generic extension that hosts register. A wikilink whose target is `<registered-prefix>:<id>` renders as a live inline chip, showing a host-resolved label and optional status. Clicking it calls the host. The package must not learn about work items or any other host concept (ADR-075)."

## Background

A host application embedding the editor (Liminis Notes) wants to reference its own entities, such as work items, from inside a note, written as `[[work:wi-x]]`. Today the editor treats every wikilink as a link to a note: `[[work:wi-x]]` is rendered as a link to a note literally named `work:wi-x`, is flagged as broken by the existence check, and clicking it follows the file-navigation flow.

The goal is a generic extension point. A host registers one or more prefixes. A wikilink whose target is `<registered-prefix>:<id>` renders as a live inline chip showing a host-resolved label and optional status, and clicking it is handed to the host. The stored representation stays an ordinary wikilink, so documents remain portable, round-trip byte-for-byte, and degrade gracefully in any tool that does not know the prefix. The package must stay host-agnostic: it must never learn about work items, assignees, statuses or any other host concept (ADR-075).

Verified against `main` on 2026-12-04:

- Every wikilink is currently mapped to the same link node type, with an optional trailing block ID carried over.
- The wikilink existence check currently examines every wikilink target, which is why `[[work:wi-x]]` is styled as broken.
- Tokenizer: both the upstream wikilink micromark extension and the vendored mdast utility default the alias divider to `:`. The editor already overrides it to `|` at both parse and stringify time, so `[[work:wi-x]]` keeps `work:wi-x` as its target with no alias, and `-` is not special. No tokenizer change is expected to be needed. The vendored serializer still falls back to `:` if called without options, so a regression test must guard against a future options slip silently turning the prefix into an alias.
- Transcluded blocks are rendered separately from the main editor tree, so they need their own chip support, while preserving the lazy-loading boundary that transclusion code already respects.

This issue implements #220 (the requester's record, numbered requirements 1–9 there); this body is the working spec.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Registered reference renders as a live chip (Priority: P1)

A host registers the prefix `work`. A note containing `[[work:wi-x]]` shows an inline chip with the host-provided label (and status, if any) instead of a link to a note named `work:wi-x`.

**Why this priority**: This is the core value: without it, nothing else in the feature is observable.

**Independent Test**: Register a prefix with a resolver returning a label and status, load a document containing `[[work:wi-x]]`, and assert a chip with that label and status is displayed and the existence check does not flag it.

**Acceptance Scenarios**:

1. **Given** a registered prefix `work` whose resolver returns `{label: "Fix login", status: "In progress", state: "resolved"}` for `wi-x`, **When** a document containing `[[work:wi-x]]` is displayed, **Then** an inline chip showing "Fix login" and "In progress" is rendered.
2. **Given** the same chip is displayed, **When** the host's subscription callback for `wi-x` fires with a new label or status, **Then** the chip updates without any edit to the document.
3. **Given** a resolver that returns asynchronously, **When** the document is displayed, **Then** the chip shows a neutral loading state first and then the resolved result, without moving the caret or shifting surrounding layout.

---

### User Story 2 - Click goes to the host, not to a file (Priority: P1)

Clicking a chip calls the host's click handler with the id. The editor performs no file navigation, no file-open flow and no file creation.

**Why this priority**: This is what makes the chip a host reference rather than a note link.

**Independent Test**: Click a chip and assert the host click handler is called once with the id, and that no link-open or file-creation path is invoked.

**Acceptance Scenarios**:

1. **Given** a displayed chip for `[[work:wi-x]]`, **When** the user clicks it, **Then** the host's click handler is called with `wi-x` and nothing else happens in the editor.

---

### User Story 3 - Unresolved references are visible and non-destructive (Priority: P1)

An id the host cannot resolve renders as a visibly unresolved chip that still shows the id text. The document is never altered.

**Why this priority**: Host data can be missing, deleted or not yet loaded; the editor must stay truthful and never rewrite content.

**Independent Test**: Use a resolver returning `state: 'unresolved'`; assert the chip is visually distinct, shows the raw id, and that saving the document yields identical text.

**Acceptance Scenarios**:

1. **Given** a resolver that reports `unresolved` for `wi-gone`, **When** `[[work:wi-gone]]` is displayed, **Then** a visibly unresolved chip showing `wi-gone` is rendered.
2. **Given** that chip, **When** the document is saved, **Then** the output is byte-identical to the input.

---

### User Story 4 - Round-trip fidelity and unchanged behaviour for everything else (Priority: P1)

Loading and saving a document containing registered references produces zero diff, and wikilinks whose prefix is not registered behave exactly as they do today.

**Why this priority**: The stored representation is the contract with every other tool that reads the notes; a lossy round-trip would corrupt user data.

**Independent Test**: Run the round-trip corpus over the new fixtures and the existing ones; run mapper and existence-check tests for registered, unregistered and spaced targets.

**Acceptance Scenarios**:

1. **Given** documents containing a bare reference, a reference followed by a block ID (`[[work:wi-…]] ^01M00VDXABCDEFGHJKMNPQRSTV`), a reference in a list item, an unresolved id, and `[[work: spaced]]`, **When** each is loaded and saved, **Then** the output is byte-identical.
2. **Given** a note literally named `work:something` and no `work` prefix registered, **When** its wikilink is displayed, clicked or existence-checked, **Then** behaviour is exactly as before this feature.
3. **Given** the `work` prefix is registered, **When** `[[work: spaced]]` (a space after the colon) is displayed, **Then** it remains an ordinary wikilink.
4. **Given** the markdown parser and serializer, **When** `[[work:wi-x]]` is parsed and re-serialized, **Then** its target is `work:wi-x` with no alias in both directions.

---

### User Story 5 - Chips inside transcluded blocks (Priority: P2)

A transcluded block that contains a registered reference shows the chip too.

**Why this priority**: Transclusions are a first-class way content appears in notes; a raw `[[work:wi-x]]` inside one would be inconsistent. It is a separate rendering path and lower priority than the core flow.

**Independent Test**: Render a transclusion whose source block contains `[[work:wi-x]]` and assert a chip appears, without regressing transclusion lazy loading.

**Acceptance Scenarios**:

1. **Given** a registered prefix and a transcluded block containing `[[work:wi-x]]`, **When** the transclusion is displayed, **Then** it contains a chip equivalent to the one in the main editor, including live updates and click-to-host.
2. **Given** a document with no transclusions, **When** it loads, **Then** transclusion-only code is not loaded eagerly (existing lazy-loading boundary preserved).

---

### Edge Cases

- **Alias form** `[[work:wi-x|Alias]]`: the alias is always preserved in saved output; display behaviour is defined in Assumptions.
- **Registry changes at runtime** (host passes new services, a prefix is added or removed): chips already in the document reflect the new registry; defined in Assumptions.
- **Unregistered prefix**: ordinary wikilink behaviour, including the existence check and navigation.
- **Spaced target** `[[work: spaced]]`: stays an ordinary wikilink even when `work` is registered.
- **Block-ID suffix** after a reference round-trips unchanged.
- **Subscription lifecycle**: a chip that is removed from the document or unmounted must release its subscription.
- **Resolver errors or never-resolving promises**: must not crash the editor or alter the document; chip falls back to a non-destructive state showing the id.
- **Host provides no registrations** (default): behaviour is identical to today.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The editor host-services contract MUST allow a host to register zero or more inline reference types, each with a prefix, a resolver (synchronous or asynchronous) returning a label, optional status and a `resolved`/`unresolved` state, an optional per-id subscription for live updates returning an unsubscribe function, and a click handler. A safe default (no registrations) MUST be provided. The exact shape is a Plan-stage decision and MUST be recorded in an ADR.
- **FR-002**: A wikilink whose target is `<registered-prefix>:<id>` MUST render as an inline chip showing the host-resolved label and, when provided, the status.
- **FR-003**: A chip MUST update when the host's subscription callback fires, without any edit to the document.
- **FR-004**: When resolution is asynchronous, the chip MUST show a neutral loading state, then the result, without shifting layout in a way that moves the caret.
- **FR-005**: An id that resolves as `unresolved` MUST render as a visibly unresolved chip that still shows the id text. Document content MUST NOT be altered.
- **FR-006**: Clicking a chip MUST call the host's click handler with the id and MUST NOT trigger file navigation, the link-open file flow, or file creation.
- **FR-007**: Loading and saving documents containing registered references MUST be byte-identical, including a trailing block-ID suffix. Fixtures MUST be added to the round-trip corpus under a new `220-…` directory covering: a bare reference; a reference followed by a block ID (26-character Crockford ULID); a reference in a list item; an unresolved id; `[[work: spaced]]` (stays an ordinary wikilink); and an alias form `[[work:wi-x|Alias]]`.
- **FR-008**: Tests MUST pin that `[[work:wi-x]]` parses to target `work:wi-x` with no alias and serializes back unchanged, in both directions. The tokenizer MUST NOT be changed unless a test proves it necessary, and any change MUST NOT alter how existing wikilinks parse.
- **FR-009**: Wikilinks whose prefix is not registered MUST behave exactly as today, including the existence check and navigation. The existence check MUST skip registered references and only those.
- **FR-010**: A transcluded block containing a registered reference MUST show the chip, with the same live-update and click behaviour, while preserving the existing lazy-loading boundary for transclusion code.
- **FR-011**: The new service and chip types MUST be exported from the package's public surface and documented in the editor API documentation.
- **FR-012**: The package MUST NOT contain any work-item, assignee, status-semantics or other host-specific concept; prefix and status are opaque to it.
- **FR-013**: Behaviour when the registry changes at runtime MUST be defined and tested (see Assumptions): added or removed prefixes and replaced services take effect on chips already in the document, with no change to document content.
- **FR-014**: Subscriptions MUST be released when a chip is removed or unmounted or when the registry changes, and resolver failures MUST NOT crash the editor.
- **FR-015**: Release artefacts MUST include an ADR recording the registration shape and chip representation decision (including any capability the decision removes, per repository convention) and a CHANGELOG entry under `## Unreleased`; the change is additive public API.

### Key Entities *(if applicable)*

- **Inline reference registration**: A host-supplied entry consisting of a prefix, a resolver, optional subscription, and a click handler.
- **Reference chip**: The inline presentation of a wikilink whose prefix is registered; has loading, resolved (label, optional status) and unresolved (id text) states.
- **Reference target**: The wikilink target text `<prefix>:<id>`, optionally followed by a block ID; always stored as an ordinary wikilink.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every round-trip fixture (including all new `220-…` fixtures and all pre-existing ones) loads and saves with zero diff.
- **SC-002**: Tests cover registered, unregistered and spaced targets in both parse and serialize directions, including the pinning test for `work:wi-x` with no alias.
- **SC-003**: Chip tests cover resolved, unresolved, loading, subscription-driven update, and click → host handler with no navigation.
- **SC-004**: The existence check does not flag registered references, while unregistered `prefix:id` notes are still checked.
- **SC-005**: A chip renders inside a transcluded block, and documents without transclusions do not load transclusion code eagerly.
- **SC-006**: `typecheck`, `lint`, `test`, `verify:package` and `build:examples` all pass.
- **SC-007**: A host with no registrations sees no behavioural change anywhere in the editor.
- **SC-008**: The editor API documentation, a new ADR and a CHANGELOG `## Unreleased` entry are present.

## Assumptions

- **Alias display**: for `[[work:wi-x|Alias]]`, the alias is preserved verbatim on save and ignored for display; the chip shows the host-resolved label (or the id when unresolved or loading). The alias is thereby retained for tools that don't know the prefix. A fixture covers this.
- **Registry changes at runtime**: chips derive their state from the current registry. Adding a prefix turns existing matching wikilinks into chips; removing one reverts them to ordinary wikilinks (and the existence check applies again); replacing services re-resolves and re-subscribes. The document is never modified by any of this.
- **Matching**: prefix matching is exact on the text before the first `:` in the target; a target with whitespace after the colon (`work: spaced`) is not a reference.
- **Release**: per the repository's 0.x convention this is additive public API; the issue states it as a minor release, and CHANGELOG entries go under `## Unreleased` without guessing a version number.
- **Where the extension lives**: registration goes through the existing host-services mechanism, with a safe default, rather than a new configuration channel.
- **Style**: the chip's visual design follows existing editor styling conventions; precise design is a Plan/Implement decision.

## Out of Scope *(optional)*

- Any work-item, assignee or status semantics inside the package.
- The transclusion context menu (#219, done) and annotation kinds on transclusions (#222).
- Posting the release version back to #220; this is done at release time, not in this pipeline.
- Authoring UX for inserting references (autocomplete or picker); this spec covers rendering and click handling only.

## Source References *(optional)*

- #220 — the requester's record (numbered requirements 1–9); parent shadoworg/liminis-notes#1471
- ADR-075 — the package must not learn host concepts
- Mapper wikilink case, wikilink existence check, markdown parse/stringify options, transclusion render and registry modules (for Research and Plan to examine)
- Round-trip fixture corpus under the mapper tests
