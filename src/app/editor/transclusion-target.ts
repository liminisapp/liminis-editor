/**
 * Public types for the transclusion context menu (#219, ADR-219).
 *
 * Pure type declarations (plus one const tuple) with no imports, so both the
 * statically-imported menu plugin and the lazily-loaded transclusion renderer
 * can depend on them without pulling each other into the import graph.
 */

/**
 * The kind of the resolved transcluded block, derived from the first block of
 * the resolved markdown. Deliberately separate from the annotation
 * `BlockType` (`annotations/block-structure.ts`) so the public `ANCHOR_SCHEMA`
 * zod enum is not widened.
 *
 * - `task-item`: a list whose first item has a checkbox (`- [ ]` / `- [x]`).
 * - `list-item`: any other list.
 * - `other`: a block shape the transclusion renderer has no dedicated name for.
 */
export type TransclusionBlockType =
  | 'paragraph'
  | 'heading'
  | 'list-item'
  | 'task-item'
  | 'code'
  | 'blockquote'
  | 'table'
  | 'other';

/** Describes the transclusion a context menu was opened on. */
export interface TransclusionTarget {
  kind: 'transclusion';
  /** The transcluded file, as written in `![[file#^id]]`. */
  file: string;
  /** The transcluded block id (without the `^`). */
  blockId: string;
  /** Lexical node key of the embed node in the host document. */
  nodeKey: string;
  /**
   * Plain text of the resolved block, as the user sees it (no badge, bullet or
   * checkbox glyph; nested embeds contribute nothing). Absent unless resolved.
   */
  resolvedText?: string;
  /** Block type of the resolved block. Absent unless resolved. */
  blockType?: TransclusionBlockType;
}

/** A host-registered context-menu item that applies to transclusion targets. */
export interface TransclusionContextMenuItem {
  /** Stable identifier, used as the React key. */
  id: string;
  label: string;
  /**
   * Restrict the item to these block types. When omitted the item appears on
   * every transclusion. When set, the item is never shown on a transclusion
   * whose block type is unknown (unresolved, circular, depth-exceeded, or not
   * yet resolved).
   */
  blockTypes?: TransclusionBlockType[];
  /** Invoked with the full target descriptor when the item is chosen. */
  onSelect: (target: TransclusionTarget) => void;
}

/** Fired when the context menu opens on a transclusion. */
export interface TransclusionContextMenuEvent {
  position: { x: number; y: number };
  target: TransclusionTarget;
}

/**
 * The host-registered items that apply to `target` (#219). An item without
 * `blockTypes` applies to every transclusion; a scoped item needs a known
 * block type, so it never shows on an unresolved target (FR-006).
 */
export function selectTransclusionItems(
  items: readonly TransclusionContextMenuItem[],
  target: TransclusionTarget,
): TransclusionContextMenuItem[] {
  return items.filter(
    (item) =>
      !item.blockTypes || (target.blockType !== undefined && item.blockTypes.includes(target.blockType)),
  );
}
