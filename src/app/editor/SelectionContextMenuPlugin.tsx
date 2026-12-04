/**
 * Lexical plugin that shows a context menu when right-clicking a text selection.
 * Provides a "Chat about this..." action that passes the selected text and click
 * position to the host via callback, plus one entry per configured
 * `contextMenu`-surfaced annotation kind (ADR-077) — `correction` additionally
 * opens the legacy inline correction panel.
 *
 * It also opens on a block transclusion (`![[file#^id]]`, #219): the rendered
 * block is a decorator, so no Lexical text selection ever covers it. There the
 * target is the embed node itself, and the menu offers "Chat about this…" and
 * `correction` (resolved only), every other configured `contextMenu` kind in
 * every state (resolved, unresolved, circular, depth-exceeded) and the
 * host-registered `transclusionContextMenuItems`. Choosing a kind dispatches the
 * create command with the embed's `nodeKey`, so the annotation anchors on the
 * embed in the host document and never on a stale text selection (#222, which
 * lifted the ADR-219 restriction). `correction` keeps opening only the legacy
 * panel.
 *
 * Follows the TableActionsPlugin pattern for attaching to the editor root element,
 * and the DiagramContextMenu pattern for the overlay menu UI.
 */

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { OPEN_ANNOTATION_COMPOSER_COMMAND } from './annotationCommands';
import { $getNearestNodeFromDOMNode, $getSelection, $isRangeSelection } from 'lexical';
import { useCorrectionStore } from '../../stores/correctionStore';
import { $isTransclusionNode } from './nodes/TransclusionNode';
import { getTransclusionSnapshot } from './nodes/transclusion-registry';
import { selectTransclusionItems } from './transclusion-target';
import type {
  TransclusionContextMenuEvent,
  TransclusionContextMenuItem,
  TransclusionTarget,
} from './transclusion-target';

export interface SelectionContextMenuEvent {
  position: { x: number; y: number };
  selectedText: string;
}

/** One context-menu-surfaced annotation kind's affordance, plain data only (FR-004/FR-010). */
export interface ContextMenuAnnotationAffordance {
  kind: string;
  label: string;
}

interface SelectionContextMenuPluginProps {
  onSelectionContextMenu?: (event: SelectionContextMenuEvent) => void;
  /** One entry per configured kind whose `createAffordance.surface` is `contextMenu` (ADR-077). */
  annotationAffordances?: ContextMenuAnnotationAffordance[];
  /** Host-registered items shown when the menu opens on a transclusion (#219). */
  transclusionContextMenuItems?: TransclusionContextMenuItem[];
  /** Fired when the menu opens on a transclusion (#219). */
  onTransclusionContextMenu?: (event: TransclusionContextMenuEvent) => void;
}

/** One rendered menu entry. Groups are separated by a divider. */
interface MenuEntry {
  key: string;
  label: string;
  onSelect: () => void;
}

// --- Menu overlay component ---

const menuStyle: React.CSSProperties = {
  position: 'fixed',
  zIndex: 10000,
  borderRadius: '6px',
  padding: '4px 0',
  minWidth: '180px',
};

const itemStyle: React.CSSProperties = {
  display: 'block',
  width: '100%',
  padding: '6px 12px',
  background: 'transparent',
  border: 'none',
  fontSize: '13px',
  textAlign: 'left',
  cursor: 'pointer',
  fontFamily: 'system-ui, -apple-system, sans-serif',
};

interface SelectionContextMenuProps {
  visible: boolean;
  x: number;
  y: number;
  /** Entries in groups; a divider is drawn between non-empty groups. */
  groups: MenuEntry[][];
  onClose: () => void;
}

function SelectionContextMenu({ visible, x, y, groups, onClose }: SelectionContextMenuProps): JSX.Element | null {
  const menuRef = useRef<HTMLDivElement>(null);
  const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  const bgColor = `var(--liminis-editor-menu-background)`;
  const borderColor = `var(--liminis-editor-menu-border)`;
  const textColor = `var(--liminis-editor-menu-foreground)`;
  const hoverBg = `var(--liminis-editor-menu-selectionBackground)`;

  useEffect(() => {
    if (!visible) return;

    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [visible, onClose]);

  if (!visible) return null;

  const handleHover = (e: React.MouseEvent, entering: boolean) => {
    (e.currentTarget as HTMLElement).style.background = entering ? hoverBg : 'transparent';
  };

  const nonEmptyGroups = groups.filter((group) => group.length > 0);

  return (
    <div
      ref={menuRef}
      // Keep the document selection alive across a menu click. This overlay is
      // a fixed-position sibling of the contenteditable, so pressing a button
      // in it moves focus out of the editor on `mousedown` and collapses
      // `window.getSelection()` — before any `onClick` handler runs. The
      // annotation create path reads that native selection
      // (`AnnotationPlugin`) and bails silently on a collapsed one, so a
      // contextMenu-surfaced kind would capture no anchor while the correction
      // panel still opened as if nothing had gone wrong (review finding,
      // @handarbeit-pruefer). Preventing the default mousedown action stops
      // the focus shift without affecting the subsequent click.
      //
      // Liminis doesn't feel this today only because it supplies no
      // `onCreateAnnotation`, leaving the command unlistened — i.e. it would
      // have bitten the first host to wire the callback up.
      onMouseDown={(e) => e.preventDefault()}
      style={{
        ...menuStyle,
        left: x,
        top: y,
        background: bgColor,
        border: `1px solid ${borderColor}`,
        boxShadow: isDark ? '0 4px 12px rgba(0,0,0,0.3)' : '0 4px 12px rgba(0,0,0,0.12)',
      }}
    >
      {nonEmptyGroups.map((group, groupIndex) => (
        <Fragment key={groupIndex}>
          {groupIndex > 0 && (
            <hr style={{ margin: '4px 0', border: 'none', borderTop: `1px solid ${borderColor}` }} />
          )}
          {group.map(({ key, label, onSelect }) => (
            <button
              key={key}
              onClick={() => { onSelect(); onClose(); }}
              style={{ ...itemStyle, color: textColor }}
              onMouseEnter={(e) => handleHover(e, true)}
              onMouseLeave={(e) => handleHover(e, false)}
            >
              {label}
            </button>
          ))}
        </Fragment>
      ))}
    </div>
  );
}

// --- Plugin ---

type MenuState =
  | { visible: false }
  | { visible: true; x: number; y: number; kind: 'text'; selectedText: string }
  | { visible: true; x: number; y: number; kind: 'transclusion'; target: TransclusionTarget };

export function SelectionContextMenuPlugin({
  onSelectionContextMenu,
  annotationAffordances = [],
  transclusionContextMenuItems,
  onTransclusionContextMenu,
}: SelectionContextMenuPluginProps) {
  const [editor] = useLexicalComposerContext();
  const [menuState, setMenuState] = useState<MenuState>({ visible: false });

  // The contextmenu listener is registered once per editor; it reads the
  // current props through this ref instead of re-subscribing.
  const latest = useRef({
    onSelectionContextMenu,
    annotationAffordances,
    transclusionContextMenuItems,
    onTransclusionContextMenu,
  });
  latest.current = {
    onSelectionContextMenu,
    annotationAffordances,
    transclusionContextMenuItems,
    onTransclusionContextMenu,
  };

  const close = useCallback(() => {
    setMenuState({ visible: false });
  }, []);

  useEffect(() => {
    /**
     * Built-in entries on a transclusion: Chat and `correction` (resolved only),
     * and every other annotation kind in any state (#222).
     */
    const hasBuiltIns = (target: TransclusionTarget): boolean => {
      const { onSelectionContextMenu: chat, annotationAffordances: affordances } = latest.current;
      const hasText = !!target.resolvedText?.trim();
      if (affordances.some((a) => a.kind !== 'correction')) return true;
      return hasText && (!!chat || affordances.some((a) => a.kind === 'correction'));
    };

    const handleTransclusionContextMenu = (e: MouseEvent): boolean => {
      const origin = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement;
      const wrapper = origin?.closest('.editor-transclusion');
      if (!wrapper) return false;

      let handled = false;
      editor.getEditorState().read(() => {
        const node = $getNearestNodeFromDOMNode(wrapper);
        if (!$isTransclusionNode(node)) return;

        const nodeKey = node.getKey();
        const snapshot = getTransclusionSnapshot(editor, nodeKey);
        const target: TransclusionTarget = {
          kind: 'transclusion',
          file: node.getFile(),
          blockId: node.getBlockId(),
          nodeKey,
          ...(snapshot?.kind === 'resolved'
            ? { resolvedText: snapshot.plainText ?? '', blockType: snapshot.blockType }
            : {}),
        };

        // The transclusion wins over any text selection elsewhere, and the
        // native menu stays when there is nothing to offer (FR-012).
        handled = true;
        const hostItems = selectTransclusionItems(latest.current.transclusionContextMenuItems ?? [], target);
        if (!hasBuiltIns(target) && hostItems.length === 0) return;

        e.preventDefault();
        setMenuState({ visible: true, x: e.clientX, y: e.clientY, kind: 'transclusion', target });
        latest.current.onTransclusionContextMenu?.({
          position: { x: e.clientX, y: e.clientY },
          target,
        });
      }, { editor });
      return handled;
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (handleTransclusionContextMenu(e)) return;

      editor.getEditorState().read(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection) || selection.isCollapsed()) return;

        const selectedText = selection.getTextContent();
        if (!selectedText.trim()) return;

        e.preventDefault();

        setMenuState({
          visible: true,
          x: e.clientX,
          y: e.clientY,
          kind: 'text',
          selectedText,
        });
      });
    };

    const editorElement = editor.getRootElement();
    if (editorElement) {
      editorElement.addEventListener('contextmenu', handleContextMenu);
      return () => editorElement.removeEventListener('contextmenu', handleContextMenu);
    }
  }, [editor]);

  // Dispatching the command rather than calling the capture primitive
  // directly is deliberate: `annotationCommands` declares the command and
  // nothing else, so this statically-imported plugin can enter the annotation
  // mechanism without pulling any annotation machinery into the default
  // (annotations-disabled) import graph. The listener lives in the lazily
  // loaded surface, and is simply absent when annotations are off.
  const dispatchCreateAnnotation = useCallback(
    (kind: string, nodeKey?: string) => {
      // With a `nodeKey` the command targets that node (a transclusion, #222)
      // and ignores the text selection; without one it reads the selection.
      editor.dispatchCommand(OPEN_ANNOTATION_COMPOSER_COMMAND, nodeKey === undefined ? { kind } : { kind, nodeKey });
    },
    [editor]
  );

  if (!menuState.visible) {
    return <SelectionContextMenu visible={false} x={0} y={0} groups={[]} onClose={close} />;
  }

  const { x, y } = menuState;
  const chat = (selectedText: string): MenuEntry[] =>
    onSelectionContextMenu
      ? [
          {
            key: 'chat',
            label: 'Chat about this…',
            onSelect: () => {
              if (selectedText) onSelectionContextMenu({ position: { x, y }, selectedText });
            },
          },
        ]
      : [];

  let groups: MenuEntry[][];
  if (menuState.kind === 'text') {
    const { selectedText } = menuState;
    groups = [
      chat(selectedText),
      annotationAffordances.map(({ kind, label }) => ({
        key: kind,
        label,
        // Every kind on this surface enters the same shared capture path
        // (ADR-077). `correction` additionally opens the legacy, name-gated
        // correction panel (Out-of-Scope: this generalizes only the dispatch,
        // not the panel). The `correction` kind discards its transient mark,
        // so nothing paints and the panel's visible behaviour is unchanged. A
        // host that supplies no `onCreateAnnotation` (as liminis-app does not)
        // has no handler registered for the command, so dispatch is simply a
        // no-op there.
        //
        // CAUTION for future hosts: if a host ever configures a kind literally
        // named `correction` *and* supplies `onCreateAnnotation`, both fire
        // off this one click — the host's generic create flow and this
        // hardcoded legacy panel, with no coordination between them. See the
        // caveat on `AnnotationKindConfig` in `annotations/types.ts`.
        onSelect: () => {
          dispatchCreateAnnotation(kind);
          if (kind === 'correction') {
            useCorrectionStore.getState().open({ x, y }, selectedText);
          }
        },
      })),
    ];
  } else {
    const { target } = menuState;
    const resolvedText = target.resolvedText?.trim() ? target.resolvedText : '';
    const correction = resolvedText
      ? annotationAffordances.filter((a) => a.kind === 'correction')
      : [];
    groups = [
      [
        // Nothing to pass without resolved text (FR-009).
        ...(resolvedText ? chat(resolvedText) : []),
        // `correction` opens the legacy panel only (resolved state only, since
        // it needs the block's text). It deliberately does not dispatch the
        // annotation command: ADR-077 gives it no durable anchor and no marker,
        // and a host kind literally named `correction` would otherwise fire
        // both the generic flow and this panel from one click (ADR-219, #222).
        ...correction.map(({ kind, label }) => ({
          key: kind,
          label,
          onSelect: () => useCorrectionStore.getState().open({ x, y }, resolvedText),
        })),
        // Every other kind, in every state: the anchor is the embed reference in
        // the host document, which exists whether or not the source resolved.
        // Dispatched with the embed's key so no text selection is consulted.
        ...annotationAffordances
          .filter((a) => a.kind !== 'correction')
          .map(({ kind, label }) => ({
            key: kind,
            label,
            onSelect: () => dispatchCreateAnnotation(kind, target.nodeKey),
          })),
      ],
      selectTransclusionItems(transclusionContextMenuItems ?? [], target).map((item) => ({
        key: `host:${item.id}`,
        label: item.label,
        onSelect: () => item.onSelect(target),
      })),
    ];
  }

  return <SelectionContextMenu visible x={x} y={y} groups={groups} onClose={close} />;
}
