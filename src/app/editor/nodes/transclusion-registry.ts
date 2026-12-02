/**
 * Per-editor registry of the last state each mounted `TransclusionComponent`
 * committed (#219, ADR-219).
 *
 * The context-menu plugin must call `preventDefault()` synchronously, so it
 * cannot resolve a transclusion afresh — the host resolver is async. Instead
 * each component publishes what it renders, keyed by its Lexical node key, and
 * the plugin reads the snapshot at menu time.
 *
 * Imports nothing heavy on purpose: the statically-imported menu plugin
 * reads it, and it must not drag the lazily-loaded renderer into the default
 * import graph.
 */
import type { LexicalEditor, NodeKey } from 'lexical';
import type { TransclusionBlockType } from '../transclusion-target';

export interface TransclusionSnapshot {
  kind: 'resolved' | 'unresolved' | 'circular' | 'depth-exceeded';
  /** Present only when `kind === 'resolved'`. */
  plainText?: string;
  /** Present only when `kind === 'resolved'`. */
  blockType?: TransclusionBlockType;
}

const registry = new WeakMap<LexicalEditor, Map<NodeKey, TransclusionSnapshot>>();

export function setTransclusionSnapshot(
  editor: LexicalEditor,
  nodeKey: NodeKey,
  snapshot: TransclusionSnapshot,
): void {
  let perEditor = registry.get(editor);
  if (!perEditor) {
    perEditor = new Map();
    registry.set(editor, perEditor);
  }
  perEditor.set(nodeKey, snapshot);
}

export function getTransclusionSnapshot(
  editor: LexicalEditor,
  nodeKey: NodeKey,
): TransclusionSnapshot | undefined {
  return registry.get(editor)?.get(nodeKey);
}

export function deleteTransclusionSnapshot(editor: LexicalEditor, nodeKey: NodeKey): void {
  registry.get(editor)?.delete(nodeKey);
}
