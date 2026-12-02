/**
 * TransclusionComponent - resolves and renders a block transclusion
 * (`![[file#^id]]`, #119)
 *
 * Mirrors `MermaidComponent`'s split: `TransclusionNode` is a static,
 * serializable value (`file`/`blockId`/`alias`); the actual host-resolver
 * call happens here, inside the lazily-loaded component, since resolution is
 * `Promise`-based and the mdast<->Lexical mapper is synchronous.
 */
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { NodeKey } from 'lexical';
import { useEffect, useRef, useState } from 'react';
import { useEditorHost } from '../../../host/context';
import {
  resolveAndRenderTransclusion,
  renderTransclusionState,
  type TransclusionRenderState,
} from './transclusion-render';
import { renderTransclusionLoading } from './transclusion-loading';
import { deleteTransclusionSnapshot, setTransclusionSnapshot } from './transclusion-registry';

interface TransclusionComponentProps {
  file: string;
  blockId: string;
  nodeKey: NodeKey;
}

// Matches WikiLinkExistencePlugin's debounce window for the same reason:
// both re-run a host resolver on every dirty editor update, and without
// debouncing that fires one resolver call (potentially I/O-bound) per
// keystroke per visible reference.
const RESOLVE_DEBOUNCE_MS = 300;

export default function TransclusionComponent({ file, blockId, nodeKey }: TransclusionComponentProps): JSX.Element {
  const [editor] = useLexicalComposerContext();
  const { resolveTransclusion } = useEditorHost();
  const [state, setState] = useState<TransclusionRenderState | null>(null);
  // Guards against a stale resolution landing after a newer one already
  // started (e.g. file/blockId changed, or two update-listener firings
  // overlap) — only the most recent request is allowed to commit state.
  const generationRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let debounceTimeout: ReturnType<typeof setTimeout> | null = null;

    const resolve = async (): Promise<void> => {
      const generation = ++generationRef.current;
      const result = await resolveAndRenderTransclusion(file, blockId, resolveTransclusion, []);
      if (!cancelled && generation === generationRef.current) {
        setState(result);
      }
    };

    void resolve();

    // FR-006/SC-002: re-resolve on every document change so an edit to the
    // source block — in this document, or elsewhere once the host's own
    // resolver reflects it — shows up without the host having to remount
    // the editor. Pull-based and unmemoized (every dirty update re-resolves
    // every visible transclusion): an accepted v1 cost, not a correctness
    // gap — see the Plan's "no push/invalidation channel" risk note. The
    // debounce below only bounds *how often* that cost is paid per burst of
    // edits, mirroring WikiLinkExistencePlugin's existing convention.
    const unregister = editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
      if (dirtyElements.size > 0 || dirtyLeaves.size > 0) {
        if (debounceTimeout) clearTimeout(debounceTimeout);
        debounceTimeout = setTimeout(() => { void resolve() }, RESOLVE_DEBOUNCE_MS);
      }
    });

    return () => {
      cancelled = true;
      if (debounceTimeout) clearTimeout(debounceTimeout);
      unregister();
    };
  }, [editor, file, blockId, resolveTransclusion]);

  // Publish what is on screen so the context-menu plugin can read it
  // synchronously (#219). Nothing is published until the first resolve commits,
  // so a menu opened before that sees no snapshot; the entry is removed on
  // unmount. `file` and `blockId` are immutable on `TransclusionNode` (it has
  // no setters for them), so a different target is a different node and a
  // remount: a snapshot is never paired with another target's identity. `state`
  // is not reset to null while mounted — it keeps the last committed result
  // until the next resolve replaces it.
  useEffect(() => {
    if (state === null) {
      deleteTransclusionSnapshot(editor, nodeKey);
      return;
    }
    setTransclusionSnapshot(
      editor,
      nodeKey,
      state.kind === 'resolved'
        ? { kind: 'resolved', plainText: state.plainText, blockType: state.blockType }
        : { kind: state.kind },
    );
  }, [editor, nodeKey, state]);
  useEffect(() => () => deleteTransclusionSnapshot(editor, nodeKey), [editor, nodeKey]);

  if (state === null) {
    return renderTransclusionLoading() as JSX.Element;
  }
  return renderTransclusionState(state, { file, blockId }) as JSX.Element;
}
