/**
 * Context menu on block transclusions (#219, ADR-219).
 *
 * A transclusion is an inline `DecoratorNode`: its rendered block is React
 * content, not part of the Lexical text model, so no text selection ever
 * covers it. These tests mount the real `TransclusionNode` with a host
 * resolver, wait for the component to publish its snapshot, then fire
 * `contextmenu` on the rendered DOM.
 */
import { describe, expect, it, afterEach, vi, type Mock } from 'vitest'
import { render, act, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { useEffect } from 'react'
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  type LexicalEditor,
} from 'lexical'
import { SelectionContextMenuPlugin } from '../SelectionContextMenuPlugin'
import { OPEN_ANNOTATION_COMPOSER_COMMAND } from '../annotationCommands'
import { $createTransclusionNode } from '../nodes/TransclusionNode'
import { getTransclusionSnapshot, setTransclusionSnapshot } from '../nodes/transclusion-registry'
import { useCorrectionStore } from '../../../stores/correctionStore'
import { EditorHostProvider } from '../../../host/context'
import { editorNodes } from '../../mapper/__tests__/roundtrip-test-utils'
import type { SelectionContextMenuEvent } from '../SelectionContextMenuPlugin'
import type { TransclusionContextMenuEvent, TransclusionContextMenuItem } from '../transclusion-target'

afterEach(() => {
  cleanup()
  useCorrectionStore.getState().close()
})

interface Harness {
  editor: { current: LexicalEditor | null }
  nodeKey: { current: string }
}

function Seed({ harness, withSelection }: { harness: Harness; withSelection: boolean }) {
  const [editor] = useLexicalComposerContext()
  harness.editor.current = editor
  useEffect(() => {
    editor.update(
      () => {
        const root = $getRoot()
        root.clear()
        const paragraph = $createParagraphNode()
        const text = $createTextNode('The quick brown fox')
        const embed = $createTransclusionNode('notes.md', '01ABC')
        paragraph.append(text, embed)
        root.append(paragraph)
        harness.nodeKey.current = embed.getKey()
        if (withSelection) {
          const selection = $createRangeSelection()
          selection.anchor.set(text.getKey(), 4, 'text')
          selection.focus.set(text.getKey(), 9, 'text')
          $setSelection(selection)
        }
      },
      { discrete: true },
    )
  }, [editor, harness, withSelection])
  return null
}

function CommandRecorder({ seen }: { seen: string[] }) {
  const [editor] = useLexicalComposerContext()
  useEffect(
    () =>
      editor.registerCommand(
        OPEN_ANNOTATION_COMPOSER_COMMAND,
        ({ kind }) => {
          seen.push(kind)
          return true
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
    [editor, seen],
  )
  return null
}

/** Records the full command payload (kind and optional nodeKey), not only the kind. */
function PayloadRecorder({ seen }: { seen: { kind: string; nodeKey?: string }[] }) {
  const [editor] = useLexicalComposerContext()
  useEffect(
    () =>
      editor.registerCommand(
        OPEN_ANNOTATION_COMPOSER_COMMAND,
        (payload) => {
          seen.push(payload)
          return true
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
    [editor, seen],
  )
  return null
}

interface MountOptions {
  raw?: string | null
  resolver?: boolean
  editable?: boolean
  withSelection?: boolean
  items?: TransclusionContextMenuItem[]
  onSelectionContextMenu?: Mock<(event: SelectionContextMenuEvent) => void> | null
  onTransclusionContextMenu?: Mock<(event: TransclusionContextMenuEvent) => void>
  affordances?: { kind: string; label: string }[]
  extra?: React.ReactNode
}

async function mount(opts: MountOptions = {}) {
  const {
    raw = '- [ ] Draft the boundary doc',
    resolver = true,
    editable = true,
    withSelection = false,
    items,
    onTransclusionContextMenu,
    affordances = [],
    extra,
  } = opts
  const onSelectionContextMenu =
    opts.onSelectionContextMenu === undefined ? vi.fn<(event: SelectionContextMenuEvent) => void>() : (opts.onSelectionContextMenu ?? undefined)
  const harness: Harness = { editor: { current: null }, nodeKey: { current: '' } }
  const services = resolver ? { resolveTransclusion: async () => raw } : undefined

  const utils = render(
    <EditorHostProvider services={services}>
      <LexicalComposer
        initialConfig={{
          namespace: 'transclusion-context-menu-test',
          nodes: editorNodes,
          editable,
          onError: (error: Error) => {
            throw error
          },
        }}
      >
        <RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} />
        <Seed harness={harness} withSelection={withSelection} />
        {extra}
        <SelectionContextMenuPlugin
          onSelectionContextMenu={onSelectionContextMenu}
          annotationAffordances={affordances}
          transclusionContextMenuItems={items}
          onTransclusionContextMenu={onTransclusionContextMenu}
        />
      </LexicalComposer>
    </EditorHostProvider>,
  )

  // Wait for the decorator to render and publish a non-loading state. The
  // snapshot is published in an effect, so it can land after the DOM does, and
  // the menu's built-in items do not appear without it.
  await waitFor(() => {
    const wrapper = utils.container.querySelector('.editor-transclusion')
    expect(wrapper).not.toBeNull()
    expect(wrapper!.querySelector('.editor-transclusion-loading')).toBeNull()
    expect(wrapper!.querySelector('.editor-transclusion-wrap')).not.toBeNull()
    expect(getTransclusionSnapshot(harness.editor.current!, harness.nodeKey.current)).toBeDefined()
  })

  const wrapper = utils.container.querySelector<HTMLElement>('.editor-transclusion')!
  const rightClick = (el: Element): boolean => {
    let notPrevented = true
    act(() => {
      notPrevented = fireEvent.contextMenu(el, { clientX: 10, clientY: 20 })
    })
    return !notPrevented // true when the editor suppressed the native menu
  }
  return { ...utils, harness, wrapper, rightClick, onSelectionContextMenu }
}

const hostItem = (over: Partial<TransclusionContextMenuItem> = {}): TransclusionContextMenuItem => ({
  id: 'work-item',
  label: 'Turn into work item',
  onSelect: vi.fn(),
  ...over,
})

describe('transclusion context menu — opening (FR-001, FR-002)', () => {
  it('opens at the pointer and suppresses the native menu on a resolved transclusion', async () => {
    const { wrapper, rightClick, getByText } = await mount()
    expect(rightClick(wrapper.querySelector('.editor-transclusion-content')!)).toBe(true)
    expect(getByText('Chat about this…')).not.toBeNull()
    const menu = getByText('Chat about this…').parentElement!
    expect(menu.style.left).toBe('10px')
    expect(menu.style.top).toBe('20px')
  })

  it('opens when the badge is right-clicked', async () => {
    const { wrapper, rightClick, queryByText } = await mount()
    expect(rightClick(wrapper.querySelector('.editor-transclusion-source')!)).toBe(true)
    expect(queryByText('Chat about this…')).not.toBeNull()
  })

  it('opens when a nested link is right-clicked', async () => {
    const { wrapper, rightClick, queryByText } = await mount({ raw: 'see [[other]] for more' })
    expect(rightClick(wrapper.querySelector('a.editor-link:not(.editor-transclusion-source)')!)).toBe(true)
    expect(queryByText('Chat about this…')).not.toBeNull()
  })

  it('opens on an unresolved transclusion when a host item applies', async () => {
    const { wrapper, rightClick, queryByText } = await mount({ raw: null, items: [hostItem()] })
    expect(rightClick(wrapper)).toBe(true)
    expect(queryByText('Turn into work item')).not.toBeNull()
  })

  it.each(['circular', 'depth-exceeded'] as const)('opens on a %s transclusion', async (kind) => {
    const { wrapper, rightClick, harness, queryByText } = await mount({ items: [hostItem()] })
    act(() => {
      setTransclusionSnapshot(harness.editor.current!, harness.nodeKey.current, { kind })
    })
    expect(rightClick(wrapper)).toBe(true)
    expect(queryByText('Turn into work item')).not.toBeNull()
    expect(queryByText('Chat about this…')).toBeNull()
  })

  it('opens in a read-only editor', async () => {
    const { wrapper, rightClick, queryByText } = await mount({ editable: false })
    expect(rightClick(wrapper)).toBe(true)
    expect(queryByText('Chat about this…')).not.toBeNull()
  })
})

describe('transclusion context menu — target descriptor (FR-003, FR-008)', () => {
  it('reports the resolved target with node identity and position on open', async () => {
    const onTransclusionContextMenu = vi.fn<(event: TransclusionContextMenuEvent) => void>()
    const { wrapper, rightClick, harness } = await mount({ onTransclusionContextMenu })
    rightClick(wrapper)
    expect(onTransclusionContextMenu).toHaveBeenCalledTimes(1)
    expect(onTransclusionContextMenu).toHaveBeenCalledWith({
      position: { x: 10, y: 20 },
      target: {
        kind: 'transclusion',
        file: 'notes.md',
        blockId: '01ABC',
        nodeKey: harness.nodeKey.current,
        resolvedText: 'Draft the boundary doc',
        blockType: 'task-item',
      },
    })
  })

  it('omits resolvedText and blockType when unresolved', async () => {
    const onTransclusionContextMenu = vi.fn<(event: TransclusionContextMenuEvent) => void>()
    const { wrapper, rightClick, harness } = await mount({
      raw: null,
      items: [hostItem()],
      onTransclusionContextMenu,
    })
    rightClick(wrapper)
    expect(onTransclusionContextMenu.mock.calls[0][0].target).toEqual({
      kind: 'transclusion',
      file: 'notes.md',
      blockId: '01ABC',
      nodeKey: harness.nodeKey.current,
    })
  })

  it('does not fire the transclusion callback for a text selection', async () => {
    const onTransclusionContextMenu = vi.fn<(event: TransclusionContextMenuEvent) => void>()
    const { harness, container, queryByText } = await mount({ withSelection: true, onTransclusionContextMenu })
    expect(harness.editor.current).not.toBeNull()
    const root = container.querySelector('[contenteditable="true"]')!
    act(() => {
      fireEvent.contextMenu(root, { clientX: 1, clientY: 2 })
    })
    expect(onTransclusionContextMenu).not.toHaveBeenCalled()
    expect(queryByText('Chat about this…')).not.toBeNull()
  })

  it('invokes a chosen host item with the full target', async () => {
    const item = hostItem()
    const { wrapper, rightClick, getByText, harness } = await mount({ items: [item] })
    rightClick(wrapper)
    act(() => {
      fireEvent.click(getByText('Turn into work item'))
    })
    expect(item.onSelect).toHaveBeenCalledWith({
      kind: 'transclusion',
      file: 'notes.md',
      blockId: '01ABC',
      nodeKey: harness.nodeKey.current,
      resolvedText: 'Draft the boundary doc',
      blockType: 'task-item',
    })
  })
})

describe('transclusion context menu — scoped host items (FR-005..FR-007)', () => {
  it('shows an unscoped item on every transclusion, and a matching scoped item', async () => {
    const { wrapper, rightClick, queryByText } = await mount({
      items: [hostItem({ id: 'a', label: 'Always' }), hostItem({ id: 'b', label: 'Tasks', blockTypes: ['task-item'] })],
    })
    rightClick(wrapper)
    expect(queryByText('Always')).not.toBeNull()
    expect(queryByText('Tasks')).not.toBeNull()
  })

  it('hides a scoped item on a block of a different type', async () => {
    const { wrapper, rightClick, queryByText } = await mount({
      raw: 'Just a paragraph',
      items: [hostItem({ id: 'a', label: 'Always' }), hostItem({ id: 'b', label: 'Tasks', blockTypes: ['task-item'] })],
    })
    rightClick(wrapper)
    expect(queryByText('Always')).not.toBeNull()
    expect(queryByText('Tasks')).toBeNull()
  })

  it('hides a scoped item when the block type is unknown (unresolved)', async () => {
    const { wrapper, rightClick, queryByText } = await mount({
      raw: null,
      items: [hostItem({ id: 'b', label: 'Tasks', blockTypes: ['task-item'] })],
    })
    // Nothing applies, so the editor leaves the native menu alone.
    expect(rightClick(wrapper)).toBe(false)
    expect(queryByText('Tasks')).toBeNull()
  })

  it('does not show host transclusion items on a text selection', async () => {
    const { container, queryByText } = await mount({ withSelection: true, items: [hostItem()] })
    const root = container.querySelector('[contenteditable="true"]')!
    act(() => {
      fireEvent.contextMenu(root, { clientX: 1, clientY: 2 })
    })
    expect(queryByText('Chat about this…')).not.toBeNull()
    expect(queryByText('Turn into work item')).toBeNull()
  })

  it('separates built-in items from host items with a divider', async () => {
    const { wrapper, rightClick, container } = await mount({ items: [hostItem()] })
    rightClick(wrapper)
    expect(container.ownerDocument.querySelectorAll('hr')).toHaveLength(1)
  })
})

describe('transclusion context menu — built-in items (FR-009..FR-012)', () => {
  it('passes the transcluded plain text to "Chat about this…"', async () => {
    const { wrapper, rightClick, getByText, onSelectionContextMenu } = await mount()
    rightClick(wrapper)
    act(() => {
      fireEvent.click(getByText('Chat about this…'))
    })
    expect(onSelectionContextMenu).toHaveBeenCalledWith({
      position: { x: 10, y: 20 },
      selectedText: 'Draft the boundary doc',
    })
  })

  it('omits "Chat about this…" when the host has no chat callback', async () => {
    const { wrapper, rightClick, queryByText } = await mount({ onSelectionContextMenu: null, items: [hostItem()] })
    rightClick(wrapper)
    expect(queryByText('Chat about this…')).toBeNull()
    expect(queryByText('Turn into work item')).not.toBeNull()
  })

  it('opens the legacy correction panel with the transcluded text, without dispatching the annotation command', async () => {
    const seen: string[] = []
    const { wrapper, rightClick, getByText } = await mount({
      affordances: [{ kind: 'correction', label: 'Correction…' }],
      extra: <CommandRecorder seen={seen} />,
    })
    rightClick(wrapper)
    act(() => {
      fireEvent.click(getByText('Correction…'))
    })
    const state = useCorrectionStore.getState()
    expect(state.isOpen).toBe(true)
    expect(state.selectedText).toBe('Draft the boundary doc')
    expect(seen).toEqual([])
  })

  // Replaces "does not offer other annotation kinds on a transclusion", which
  // pinned the ADR-219 restriction that #222 lifted.
  it('offers other annotation kinds on a transclusion alongside correction', async () => {
    const { wrapper, rightClick, queryByText } = await mount({
      affordances: [
        { kind: 'correction', label: 'Correction…' },
        { kind: 'comment', label: 'Comment…' },
      ],
    })
    rightClick(wrapper)
    expect(queryByText('Correction…')).not.toBeNull()
    expect(queryByText('Comment…')).not.toBeNull()
  })

  it('offers neither correction nor chat on an unresolved target', async () => {
    const { wrapper, rightClick, queryByText } = await mount({
      raw: null,
      affordances: [{ kind: 'correction', label: 'Correction…' }],
      items: [hostItem()],
    })
    rightClick(wrapper)
    expect(queryByText('Correction…')).toBeNull()
    expect(queryByText('Chat about this…')).toBeNull()
  })

  it('leaves the native menu alone when there is nothing to show', async () => {
    const onTransclusionContextMenu = vi.fn<(event: TransclusionContextMenuEvent) => void>()
    const { wrapper, rightClick, queryByText } = await mount({
      onSelectionContextMenu: null,
      onTransclusionContextMenu,
    })
    expect(rightClick(wrapper)).toBe(false)
    expect(queryByText('Chat about this…')).toBeNull()
    expect(onTransclusionContextMenu).not.toHaveBeenCalled()
  })

  it('lets the transclusion win over a text selection elsewhere', async () => {
    const onSelectionContextMenu = vi.fn<(event: SelectionContextMenuEvent) => void>()
    const { wrapper, rightClick, getByText } = await mount({ withSelection: true, onSelectionContextMenu })
    rightClick(wrapper)
    act(() => {
      fireEvent.click(getByText('Chat about this…'))
    })
    expect(onSelectionContextMenu).toHaveBeenCalledWith({
      position: { x: 10, y: 20 },
      selectedText: 'Draft the boundary doc',
    })
  })

  it('dismisses on Escape', async () => {
    const { wrapper, rightClick, queryByText } = await mount()
    rightClick(wrapper)
    expect(queryByText('Chat about this…')).not.toBeNull()
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' })
    })
    expect(queryByText('Chat about this…')).toBeNull()
  })
})

describe('transclusion context menu — annotation kinds on an embed (#222)', () => {
  const KINDS = [
    { kind: 'comment', label: 'Comment…' },
    { kind: 'flag', label: 'Flag…' },
  ]
  type Payload = { kind: string; nodeKey?: string }

  it.each(['resolved', 'unresolved', 'circular', 'depth-exceeded'] as const)(
    'offers every configured kind on a %s transclusion, and each dispatches once with the embed key',
    async (state) => {
      const seen: Payload[] = []
      const { wrapper, rightClick, getByText, queryByText, harness } = await mount({
        raw: state === 'unresolved' ? null : undefined,
        affordances: KINDS,
        extra: <PayloadRecorder seen={seen} />,
      })
      if (state === 'circular' || state === 'depth-exceeded') {
        act(() => {
          setTransclusionSnapshot(harness.editor.current!, harness.nodeKey.current, { kind: state })
        })
      }
      expect(rightClick(wrapper)).toBe(true)
      for (const { label } of KINDS) expect(queryByText(label)).not.toBeNull()

      act(() => {
        fireEvent.click(getByText('Flag…'))
      })
      expect(seen).toEqual([{ kind: 'flag', nodeKey: harness.nodeKey.current }])
    },
  )

  it('opens the menu on an unresolved embed with no host items when a kind is configured', async () => {
    const { wrapper, rightClick, queryByText } = await mount({ raw: null, affordances: KINDS })
    expect(rightClick(wrapper)).toBe(true)
    expect(queryByText('Comment…')).not.toBeNull()
    expect(queryByText('Chat about this…')).toBeNull()
  })

  it('still leaves the native menu alone on an unresolved embed when only correction is configured', async () => {
    const { wrapper, rightClick } = await mount({ raw: null, affordances: [{ kind: 'correction', label: 'Correction…' }] })
    expect(rightClick(wrapper)).toBe(false)
  })

  it('ignores a text selection elsewhere: the dispatched payload targets the embed', async () => {
    const seen: Payload[] = []
    const { wrapper, rightClick, getByText, harness } = await mount({
      withSelection: true,
      affordances: KINDS,
      extra: <PayloadRecorder seen={seen} />,
    })
    rightClick(wrapper)
    act(() => {
      fireEvent.click(getByText('Comment…'))
    })
    expect(seen).toHaveLength(1)
    expect(seen[0].nodeKey).toBe(harness.nodeKey.current)
  })

  it('shows correction once and dispatches no command for it, in the resolved state only', async () => {
    const seen: Payload[] = []
    const { wrapper, rightClick, getAllByText, getByText } = await mount({
      affordances: [{ kind: 'correction', label: 'Correction…' }, ...KINDS],
      extra: <PayloadRecorder seen={seen} />,
    })
    rightClick(wrapper)
    expect(getAllByText('Correction…')).toHaveLength(1)
    act(() => {
      fireEvent.click(getByText('Correction…'))
    })
    expect(seen).toEqual([])
    expect(useCorrectionStore.getState().isOpen).toBe(true)
  })

  it('hides correction on a non-resolved embed but still offers the other kinds', async () => {
    const { wrapper, rightClick, queryByText } = await mount({
      raw: null,
      affordances: [{ kind: 'correction', label: 'Correction…' }, ...KINDS],
    })
    rightClick(wrapper)
    expect(queryByText('Correction…')).toBeNull()
    expect(queryByText('Comment…')).not.toBeNull()
  })

  it('keeps chat, then kinds, in one group above the host items', async () => {
    const { wrapper, rightClick, container } = await mount({ affordances: KINDS, items: [hostItem()] })
    rightClick(wrapper)
    const labels = [...container.ownerDocument.querySelectorAll('button')].map((b) => b.textContent)
    expect(labels).toEqual(['Chat about this…', 'Comment…', 'Flag…', 'Turn into work item'])
    expect(container.ownerDocument.querySelectorAll('hr')).toHaveLength(1)
  })

  it('leaves the text-selection menu unchanged: kinds dispatch without a nodeKey', async () => {
    const seen: Payload[] = []
    const { container, getByText } = await mount({
      withSelection: true,
      affordances: KINDS,
      extra: <PayloadRecorder seen={seen} />,
    })
    const root = container.querySelector('[contenteditable="true"]')!
    act(() => {
      fireEvent.contextMenu(root, { clientX: 1, clientY: 2 })
    })
    act(() => {
      fireEvent.click(getByText('Comment…'))
    })
    expect(seen).toEqual([{ kind: 'comment' }])
  })
})
