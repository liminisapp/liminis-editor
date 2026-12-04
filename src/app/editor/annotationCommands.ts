import { createCommand, type LexicalCommand } from 'lexical';

/**
 * Dispatched to open the annotation composer for the current selection,
 * carrying the kind to create. Kept in its own module so a toolbar or context
 * menu can trigger creation without importing the annotation plugin (and its
 * anchor-capture dependencies) directly.
 *
 * Without `nodeKey` the listener reads the live selection itself, so there is
 * no range in the payload — the selection must still be live when this is
 * dispatched.
 *
 * With `nodeKey` (#222) the annotation targets that node instead — today only a
 * block transclusion (`TransclusionNode`), which no text selection can cover.
 * The listener then ignores the current selection entirely (a stale selection
 * elsewhere in the document is never captured), anchors the annotation on the
 * embed's reference in the host document, and declines (returns false) if the
 * key is not a live transclusion. Optional and additive: a payload of just
 * `{ kind }` behaves exactly as before.
 */
export const OPEN_ANNOTATION_COMPOSER_COMMAND: LexicalCommand<{ kind: string; nodeKey?: string }> =
  createCommand('OPEN_ANNOTATION_COMPOSER');
