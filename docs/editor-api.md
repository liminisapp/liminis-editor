# `<Editor>` and the host seam

## `<Editor>`

```tsx
import { Editor } from '@liminis/editor'
```

The editor takes markdown in and hands markdown back. Lexical state is an
implementation detail you never have to touch.

### Content

| Prop | Type | Notes |
|---|---|---|
| `initialContent` | `string` | Markdown text. **Required.** |
| `onChange` | `(markdown: string) => void` | Fires on edit with the serialized markdown. **Required.** |
| `contentVersion` | `number` | Bump to force a re-import of `initialContent`. Without it, changing `initialContent` alone does not reload the document — that is deliberate, so a controlled `onChange` loop does not fight the user's cursor. |
| `editable` | `boolean` | Default `true`. `false` renders read-only. A `toolbar`-surfaced annotation create affordance (see the Annotations section of the package README) remains reachable via selection either way; formatting controls do not render when read-only. |
| `filePath` | `string` | The path of the file being edited. Drives file-type-specific UI (e.g. `.mdc`). |

### Cursor and selection

| Prop | Type | Notes |
|---|---|---|
| `cursorToRestoreRef` | `RefObject<CursorState \| null>` | A ref, not a value — it is read inside effects, not during render, so restoring a cursor never triggers a render pass. |
| `onCursorChange` | `(cursor: CursorState) => void` | Fires as the caret moves. Pair with `cursorToRestoreRef` to persist cursor position across document switches. |
| `onSelectionContextMenu` | `(event: SelectionContextMenuEvent) => void` | Fires when the user chooses "Chat about this…" from the context menu opened over a text selection — or over a resolved block transclusion, in which case `selectedText` is the transcluded block's plain text. Event shape: `{ position, selectedText }`. |
| `transclusionContextMenuItems` | `TransclusionContextMenuItem[]` | Items added to the context menu when the user right-clicks a block transclusion (`![[file#^id]]`). Never shown on text selections. See [Context menu on transclusions](#context-menu-on-transclusions). |
| `onTransclusionContextMenu` | `(event: TransclusionContextMenuEvent) => void` | Fires when the context menu opens on a transclusion, with `{ position, target }`. |

#### Context menu on transclusions

A transclusion is a decorator node, so no text selection ever covers its rendered
content. Right-clicking anywhere on one — its content, the `↗` source badge, or a
link inside it, in any of its states (resolved, unresolved, circular,
depth-exceeded), editable or read-only — opens the editor context menu at the
pointer. The transclusion wins over any text selection elsewhere in the document.

The editor describes what was clicked with a `TransclusionTarget`:

```ts
interface TransclusionTarget {
  kind: 'transclusion'
  file: string
  blockId: string
  nodeKey: string              // Lexical key of the embed node in the host document
  resolvedText?: string        // plain text of the resolved block; absent unless resolved
  blockType?: TransclusionBlockType // absent unless resolved
}

type TransclusionBlockType =
  | 'paragraph' | 'heading' | 'list-item' | 'task-item'
  | 'code' | 'blockquote' | 'table' | 'other'

interface TransclusionContextMenuItem {
  id: string
  label: string
  blockTypes?: TransclusionBlockType[] // omit = every transclusion
  onSelect: (target: TransclusionTarget) => void
}
```

- `blockType` comes from the first block of the resolved markdown. A list whose
  first item has a checkbox is `task-item`. An item with `blockTypes` is **never**
  shown when the block type is unknown (unresolved, circular, depth-exceeded, or
  not yet resolved).
- Menu order: built-in items, a divider, then your items.
- Built-in items on a transclusion, in order: **Chat about this…** (when
  `onSelectionContextMenu` is set and the block is resolved with text); the
  `correction` kind's entry (when configured and resolved; it opens the legacy
  correction panel with the transcluded text and creates no annotation); then
  every other configured `contextMenu` annotation kind, **in every state**
  (resolved, unresolved, circular, depth-exceeded). Choosing one creates an
  annotation anchored on the embed in the host document, through your
  `onCreateAnnotation` — see [Embed annotations](annotations.md#embed-annotations).
  A text selection elsewhere in the document is ignored. `correction` is offered
  only on resolved transclusions and never twice.
- The command behind this, `OPEN_ANNOTATION_COMPOSER_COMMAND`, takes
  `{ kind: string; nodeKey?: string }`. `nodeKey` is optional and additive: with
  it the command targets that transclusion node instead of the text selection.
- If nothing would be shown, the editor does not suppress the native menu.
- `target` reflects the state the transclusion last rendered, which can be up to
  300 ms behind an edit to the source block. A right-click before the first
  resolve completes sees an unresolved-shaped target.

### Assets and links

| Prop | Type | Notes |
|---|---|---|
| `assetBaseUri` | `string` | Base URI images resolve against. |
| `documentDirUri` | `string` | URI of the directory containing the document, for relative-path resolution. |
| `imagePathResolution` | `ImagePathResolution` | How relative image paths are interpreted. |
| `resolveLocalAsset` | `(relativePath: string) => Promise<string \| null>` | Resolve a workspace-relative path to a data URL. Return `null` for "not found" — the editor renders a broken-image placeholder rather than throwing. |

### Corrections

| Prop | Type | Notes |
|---|---|---|
| `onSubstitutionDetected` | `(oldTerm: string, newTerm: string) => void` | Fires after a debounce when a single-word substitution is detected. |
| `sweepRef` | `MutableRefObject<SweepFn \| null>` | Populated with a sweep function while the ambient-correction plugin is active. |

### Annotations

All optional; supplying `annotationKinds` is what turns the mechanism on. See
[`annotations.md`](./annotations.md).

| Prop | Type | Notes |
|---|---|---|
| `annotationKinds` | `AnnotationKindConfigs` | Per-kind configuration. Omit it and no annotation module is loaded. |
| `annotations` | `Annotation[]` | Host-supplied annotations to render markers for, already resolved. |
| `activeAnnotationId` | `string \| null` | Which annotation is active, for marker styling. |
| `scrollToAnnotation` | `{ id: string; nonce: number } \| null` | Host-driven scroll signal. Bump `nonce` to re-scroll to the same id. |
| `onCreateAnnotation` | `(event: AnnotationCreateEvent) => void` | Fires when a user creates one via a kind's create affordance. |
| `onActivateAnnotation` | `(id: string) => void` | Fires when a marker is activated. Your app opens its own panel. |
| `annotationEditorHandleRef` | `MutableRefObject<AnnotationEditorHandle \| null>` | Imperative handle for the mounted editor's live marks: `removeMarksForAnnotation`, `collectLiveAnchorSnapshots`, and `getMarkRects(annotationIds?)` — current on-screen `DOMRect[]` per annotation id (one rect per constituent mark, omitted ids means "every live annotation"), for a host positioning UI against annotated text. |
| `annotationLogger` | `{ warn(message, ...args): void }` | Injected, so the package never imports a host logger. |

## Document outline

A live, navigable "on this page" heading list (issue #69) — `<Editor>` owns
the Lexical document and its heading DOM, so the package derives entries and
implements scroll-to-heading; you decide whether, where, and how the outline
is shown.

```tsx
import { useState } from 'react'
import { Editor, DocumentOutline, createDocumentOutlineHandle } from '@liminis/editor'

function MyEditorWithOutline() {
  // Create once per editor instance — the same object connects the two
  // components. A second editor on the same page needs its own handle.
  const [outlineHandle] = useState(() => createDocumentOutlineHandle())

  return (
    <div style={{ display: 'flex' }}>
      <Editor
        initialContent={markdown}
        onChange={setMarkdown}
        documentOutlineHandle={outlineHandle}
      />
      <aside>
        <DocumentOutline handle={outlineHandle} />
      </aside>
    </div>
  )
}
```

| Prop | Type | Notes |
|---|---|---|
| `<Editor>`'s `documentOutlineHandle` | `DocumentOutlineHandle` | Connects this editor instance to a `<DocumentOutline>`. Omit it and no outline plugin mounts at all — an outline-less consumer pays nothing for it. |
| `<DocumentOutline>`'s `handle` | `DocumentOutlineHandle` | The same object passed to `<Editor>`. |
| `<DocumentOutline>`'s `className` | `string` | Additional class on the outer `<nav>`, for your own placement/layout. |
| `<DocumentOutline>`'s `onEntrySelect` | `(entry: OutlineEntry) => void` | Optional. Fires with the clicked entry in addition to `handle.scrollToHeading`. Mainly useful on the markdown-derived path (below), where `scrollToHeading` no-ops. |

`createDocumentOutlineHandle()` returns the shared controller: a React
external store (`subscribe`/`getSnapshot`, so `<DocumentOutline>` re-renders
live as the reader scrolls and the document changes) plus an imperative
`scrollToHeading(index)`. You never call its methods directly — `<Editor>`
feeds it, `<DocumentOutline>` reads it.

- Entries are H1–H5 headings in document order, indented by level, with
  inline formatting (including inline code) reduced to plain text. Identity
  is by position, not text, so duplicate headings are handled correctly.
- The active entry — the heading at the top of the viewport — is tracked as
  the reader scrolls and kept visible within the outline itself.
- `<DocumentOutline>` renders nothing when the document has no headings.
- Visibility, placement, width-gating, and any collapse/persistence are
  entirely up to you — `<DocumentOutline>` imposes no layout policy.

Most consumers embed this package via `<App>`, not `<Editor>` directly —
`<App>` forwards `documentOutlineHandle` straight through to its inner
`<Editor>`, so the same handle wires up an outline there too:

```tsx
import { useState } from 'react'
import { App, DocumentOutline, createDocumentOutlineHandle } from '@liminis/editor'

function MyAppWithOutline() {
  const [markdown, setMarkdown] = useState('# Introduction')
  const [outlineHandle] = useState(() => createDocumentOutlineHandle())

  return (
    <div style={{ display: 'flex' }}>
      <App
        content={markdown}
        onChange={setMarkdown}
        documentOutlineHandle={outlineHandle}
      />
      <aside>
        <DocumentOutline handle={outlineHandle} />
      </aside>
    </div>
  )
}
```

### Raw-mode / markdown-derived entries (issue #84)

The Lexical path above requires a mounted `<Editor>`. A host with a raw
markdown mode — no `<Editor>`, no Lexical tree — can still drive the same
`<DocumentOutline>` component by feeding the handle from markdown text
directly, via `handle.publishFromMarkdown` and `handle.setActiveLine`:

```tsx
import { useEffect, useState } from 'react'
import { DocumentOutline, createDocumentOutlineHandle } from '@liminis/editor'

function MyRawModeWithOutline({ markdown }: { markdown: string }) {
  const [outlineHandle] = useState(() => createDocumentOutlineHandle())

  // Re-derive entries whenever the raw markdown text changes.
  useEffect(() => {
    outlineHandle.publishFromMarkdown(markdown)
  }, [outlineHandle, markdown])

  return (
    <div style={{ display: 'flex' }}>
      <MyRawMarkdownEditor
        markdown={markdown}
        // Tell the outline which source line is at the top of your own
        // (non-Lexical) editor's viewport as the reader scrolls, so it can
        // resolve and highlight the active entry (FR-006).
        onFirstVisibleLineChange={(line) => outlineHandle.setActiveLine(line)}
      />
      <aside>
        <DocumentOutline
          handle={outlineHandle}
          // `handle.scrollToHeading` no-ops on this path (no Lexical editor
          // to scroll) — use `entry.line` against your own editor instead.
          onEntrySelect={(entry) => myRawEditorRef.current?.scrollToLine(entry.line)}
        />
      </aside>
    </div>
  )
}
```

- `handle.publishFromMarkdown(markdown)` parses the markdown, derives H1–H5
  entries using the same detection and text-extraction rules as the Lexical
  path (order, nesting, inline formatting including inline code reduced to
  plain text), and publishes them. Call it whenever your raw markdown text
  changes.
- Each markdown-derived entry additionally carries a 1-based `line` —
  matching mdast's `position.start.line` — since a raw-mode host has no
  Lexical tree to scroll instead. `<DocumentOutline>`'s own click handling
  calls `handle.scrollToHeading(entry.index)`, which is a no-op on this path
  since there's no Lexical editor to scroll; pass `onEntrySelect` to receive
  the clicked entry and scroll your own editor via `entry.line`, as shown
  above.
- `handle.setActiveLine(line)` resolves which entry's heading line the
  supplied line falls within or after (and before the next heading's line),
  and publishes it as the active entry — the raw-mode equivalent of the
  Lexical path's scroll-spy. Computing which line is "at the top" as the
  reader scrolls is your responsibility, same as it is for a raw-mode host's
  own scroll tracking; pass `null` before the first scroll for "no active
  entry yet."
- One handle is fed by exactly one path at a time — the Lexical path (via
  `<Editor documentOutlineHandle>`/`OutlinePlugin`) and the markdown path
  (via `publishFromMarkdown`/`setActiveLine`) are independent and not
  reconciled. Don't mount `<Editor documentOutlineHandle={outlineHandle}>`
  and call `publishFromMarkdown` on the same handle at once.
- `deriveOutlineFromMarkdown(markdown)` and
  `resolveActiveOutlineIndex(entries, line)` are also exported standalone,
  for a host that wants the pure derivation without going through the
  handle at all.

## The host seam

The package boundary is drawn at **persistence**: text ranges, marks, rendering
and in-document UX are the package's; storage, lifecycle, identity and
higher-level panels are yours. Everything the package needs from you crosses
that seam through `EditorHostServices`.

Every member is optional and has a safe default, so `<Editor>` works with no
provider at all. Wrap it when you want to supply real services:

```tsx
import { EditorHostProvider, Editor } from '@liminis/editor'

<EditorHostProvider services={{ logger, bridge, resolveWikiLinks, notifyError }}>
  <Editor initialContent={md} onChange={setMd} />
</EditorHostProvider>
```

### `EditorHostServices`

| Member | Type | Purpose |
|---|---|---|
| `bridge` | `EditorHostBridge` | The channel to your environment. Two methods only: `postMessage(message)` and `addMessageHandler(handler)` returning an unsubscribe. Every higher-level helper (`requestInit`, `applyTextEdits`, `writeAsset`, `openLink`) is built on `postMessage` inside the package, so every host adapter emits byte-identical payloads. Defaults to a no-op bridge. |
| `logger` | `(namespace: string) => EditorLogger` | Namespaced logger factory. `EditorLogger` is `{ debug, info, warn, error }`, structurally compatible with most app loggers. |
| `resolveWikiLinks` | `(targets: string[]) => Promise<Record<string, string \| null>>` | Map wiki-link targets to existing paths; `null` for unresolved. Drives the "this page does not exist yet" styling. |
| `resolveTransclusion` | `(file: string, blockId: string) => Promise<string \| null>` | Resolve a workspace-global block reference (`file#^blockId`, #119) to that block's current markdown content. Backs both live transclusion (`![[file#^id]]`) and existence styling for block-scoped links (`[[file#^id]]`). `null` for unresolved (unknown file or unknown block id — the parser does not distinguish the two; a resolver that cares to can). Absent, a transclusion renders a clearly marked "unresolved" placeholder rather than throwing. The editor derives a block type and plain text from the returned markdown for the transclusion context menu; the resolver contract is unchanged. |
| `inlineReferences` | `readonly InlineReferenceRegistration[]` | Register inline reference types: a wikilink `[[prefix:id]]` whose prefix you registered renders as a live chip instead of a link to a note, and clicking it calls you. Absent (the default), every wikilink is an ordinary note link. See [Inline reference chips](#inline-reference-chips). |
| `onScrollToAnchor` | `(cb: (anchor: string) => void) => () => void` | Subscribe to host-driven scroll requests. Returns an unsubscribe. |
| `notifyError` | `(message: string, description?: string) => void` | Surface a user-visible error. Defaults to a console warning. |
| `corrections` | `CorrectionHostServices` | Persistence and knowledge-graph services backing the correction feature: `readCorrections`, `writeCorrections`, `suggestEntities`, `suggestPassages`, `applyCorrections`. The in-editor correction UI is package-side; the file and the graph are yours. |

Read the resolved set inside your own components with `useEditorHost()`.
`resolveHostServices()` applies the defaults if you need them directly.

### Inline reference chips

Your notes can refer to entities that live in your application rather than in
the workspace. Written as an ordinary wikilink, `[[item:42]]`, the editor would
treat it as a link to a note named `item:42`, flag it as broken, and try to open
a file when it is clicked. Register the prefix and it becomes a live chip
instead. The document is not changed: the stored form stays `[[item:42]]`, so
it round-trips byte for byte and still reads sensibly in any tool that does not
know your prefix. The package attaches no meaning to the prefix, the id, the
label or the status.

```tsx
import type { EditorHostServices } from '@liminis/editor'

const services: EditorHostServices = {
  inlineReferences: [
    {
      prefix: 'item',
      resolve: async (id) => {
        const item = await lookup(id)
        return item
          ? { state: 'resolved', label: item.title, status: item.state }
          : { state: 'unresolved' }
      },
      // Optional: push updates for one id. Return an unsubscribe function.
      subscribe: (id, onChange) => store.watch(id, (item) => onChange(toResolution(item))),
      onClick: (id) => openItem(id),
    },
  ],
}
```

`InlineReferenceRegistration` and `InlineReferenceResolution` are exported from
the package root.

| Member | Notes |
|---|---|
| `prefix` | The text before the first `:` of the wikilink target. Exact and case-sensitive. Must be non-empty and contain no `:` or whitespace; an invalid prefix is ignored with a warning. If two registrations share a prefix, the first wins (with a warning). |
| `resolve(id)` | Returns `{ state, label?, status? }`, synchronously or as a promise. `label` is ignored when `state` is `'unresolved'`. |
| `subscribe(id, onChange)` | Optional. Called once per chip; each call to `onChange` updates that chip. Return an unsubscribe function: it is called when the chip is removed from the document, when the editor unmounts, and when you replace the registry. |
| `onClick(id)` | Called on a plain click, in editable and read-only mode alike, and also when a keyboard user focuses the chip (it is a tab stop) and presses Enter or Space, so it can fire without a mouse event. |

**States.** A chip is *loading* until `resolve` settles (the id is shown, muted),
*resolved* (the label, plus the status as a pill when given), or *unresolved*
(a dashed, error-styled chip that still shows the id). A resolver that throws or
rejects is treated as unresolved and logs a warning; one that never settles
leaves the chip loading. None of these ever change the document. A value pushed
through `subscribe` wins over a slower initial `resolve`.

**Clicking.** A click calls `onClick(id)` and nothing else — no file
navigation, no open-link message, no file creation. The chip is an atomic
token: Backspace or Delete next to it removes the whole link.

**What is and is not a reference.** `[[prefix:id]]` is a reference only when the
id is non-empty, contains no whitespace (`[[prefix: id]]` stays an ordinary
wikilink), contains no `#`, does not end in `/`, and the link is not a
block-scoped link (`#^`). An alias, `[[prefix:id|Alias]]`, is preserved on save
and ignored for display: the chip shows your label. A trailing block id after
the link, `[[prefix:id]] ^01M00VDX…`, round-trips unchanged. Avoid ids that end in
a recognised file extension (`.json`, `.png`, …): the existing serializer
writes such links back as autolinks.

**Changing the registry at runtime.** The registry is read by identity: pass a
new `services` object to change it, and memoize that object so it keeps the same
identity between renders — one built inline on every render re-resolves and
re-subscribes every chip every render. Adding a prefix turns existing matching
wikilinks into chips; removing one turns them back into ordinary wikilinks (and
the broken-link check applies to them again); replacing a registration
re-resolves and re-subscribes. Subscriptions for the old registry are released.
The document is never modified by any of this.

**Registered prefixes shadow notes.** While `item` is registered, a note
literally named `item:something` cannot be reached by `[[item:something]]`.

**Transclusions.** A block transclusion (`![[file#^id]]`) whose content contains
a registered reference shows the same chip, with the same live updates and click
behaviour.

### The message contract

`@liminis/editor/contract` exports the `HostToUIMessage` / `UIToHostMessage`
shapes and nothing else. It exists so a boundary that must not pull renderer
code into its bundle — an Electron preload script is the canonical case — can
name the message types.

```ts
import type { HostToUIMessage, UIToHostMessage } from '@liminis/editor/contract'
```

Use `import type`. A value import from this entry pulls in `zod`, which is
exactly what the entry exists to avoid.
