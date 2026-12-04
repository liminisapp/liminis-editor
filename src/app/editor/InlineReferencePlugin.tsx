import { useEffect, useRef } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_LOW,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  type LexicalNode,
} from 'lexical';
import { $isCustomLinkNode, type CustomLinkNode } from './nodes/CustomLinkNode';
import {
  matchInlineReference,
  observeInlineReference,
  useInlineReferenceIndex,
  type InlineReferenceIndex,
  type InlineReferenceView,
} from './inline-reference';

/**
 * InlineReferencePlugin — renders host-registered `[[prefix:id]]` wikilinks as
 * live chips (ADR-223).
 *
 * The chip is a presentation layer over the *existing* `<a data-wiki-link>`
 * anchor: this plugin only writes attributes (and a class) on it. The Lexical
 * node, its text child and therefore the saved markdown are never touched, so
 * a chip can never rewrite the document. The chip text is drawn by CSS from
 * `data-ref-label` / `data-ref-status`.
 *
 * Whether a link is a chip is decided here, at render time, from the current
 * registry — not at import time — so adding or removing a prefix at runtime
 * converts existing links without any document edit.
 *
 * Clicking a chip calls the host's `onClick(id)` and nothing else: no file
 * navigation, no file creation. A plain click activates it, in editable and
 * read-only mode alike.
 */

const ATTRS = [
  'data-inline-ref',
  'data-ref-id',
  'data-ref-state',
  'data-ref-label',
  'data-ref-status',
  'aria-label',
  'role',
  'tabindex',
  'contenteditable',
] as const;

interface Tracked {
  key: string;
  dispose: () => void;
  view: InlineReferenceView;
  prefix: string;
  id: string;
}

function applyView(anchor: HTMLAnchorElement, t: Tracked): void {
  const { view, id, prefix } = t;
  const label = view.kind === 'resolved' && view.label ? view.label : id;
  const status = view.kind === 'resolved' && view.status ? view.status : null;
  anchor.classList.add('editor-inline-ref');
  anchor.classList.remove('editor-link-broken');
  anchor.setAttribute('data-inline-ref', prefix);
  anchor.setAttribute('data-ref-id', id);
  anchor.setAttribute('data-ref-state', view.kind);
  anchor.setAttribute('data-ref-label', label);
  if (status) anchor.setAttribute('data-ref-status', status);
  else anchor.removeAttribute('data-ref-status');
  anchor.setAttribute('aria-label', status ? `${label}, ${status}` : label);
  anchor.setAttribute('role', 'button');
  // `role="button"` promises keyboard operation: make the chip a tab stop; the
  // root keydown handler below activates it on Enter / Space.
  anchor.setAttribute('tabindex', '0');
  anchor.setAttribute('contenteditable', 'false');
}

function clearChip(anchor: HTMLAnchorElement): void {
  anchor.classList.remove('editor-inline-ref');
  for (const attr of ATTRS) anchor.removeAttribute(attr);
}

function linkOf(anchor: Element): { url: string | null; blockId: string | null } {
  return {
    url: anchor.getAttribute('data-wiki-target') ?? anchor.getAttribute('data-href'),
    blockId: anchor.getAttribute('data-block-id'),
  };
}

export function InlineReferencePlugin() {
  const [editor] = useLexicalComposerContext();
  const index = useInlineReferenceIndex();
  const indexRef = useRef<InlineReferenceIndex | null>(index);
  indexRef.current = index;

  // Anchor reconcile + click handling, re-created whenever the registry changes
  // (which disposes every subscription and removes every chip attribute).
  useEffect(() => {
    const tracked = new Map<HTMLAnchorElement, Tracked>();

    const release = (anchor: HTMLAnchorElement, removeAttrs: boolean) => {
      const t = tracked.get(anchor);
      if (!t) return;
      t.dispose();
      tracked.delete(anchor);
      if (removeAttrs) clearChip(anchor);
    };

    const reconcile = () => {
      const root = editor.getRootElement();
      if (!root || !index) return;
      const present = new Set<HTMLAnchorElement>();
      root.querySelectorAll<HTMLAnchorElement>('a[data-wiki-link="true"]').forEach((anchor) => {
        const match = matchInlineReference(linkOf(anchor), index);
        const existing = tracked.get(anchor);
        if (!match) {
          if (existing) release(anchor, true);
          return;
        }
        present.add(anchor);
        const key = `${match.reg.prefix}:${match.id}`;
        if (existing?.key === key) {
          // Lexical may have rewritten attributes; keep the chip in sync.
          applyView(anchor, existing);
          return;
        }
        if (existing) release(anchor, false);
        const entry: Tracked = {
          key,
          prefix: match.reg.prefix,
          id: match.id,
          view: { kind: 'loading' },
          dispose: () => {},
        };
        tracked.set(anchor, entry);
        applyView(anchor, entry);
        entry.dispose = observeInlineReference(match.reg, match.id, (view) => {
          // Guard: the entry may have been released and replaced.
          if (tracked.get(anchor) !== entry) return;
          entry.view = view;
          applyView(anchor, entry);
        });
      });
      for (const anchor of [...tracked.keys()]) {
        if (!present.has(anchor) || !anchor.isConnected) release(anchor, anchor.isConnected);
      }
    };

    // Resolve the chip under an event target, or null when it is not a registered reference.
    const chipFor = (target: EventTarget | null) => {
      const anchor = (target as HTMLElement | null)?.closest?.('a[data-wiki-link="true"]');
      return anchor ? matchInlineReference(linkOf(anchor), index) : null;
    };

    const activate = (match: NonNullable<ReturnType<typeof chipFor>>) => {
      try {
        match.reg.onClick(match.id);
      } catch (err) {
        console.warn(`[inline-reference] onClick("${match.id}") threw for prefix "${match.reg.prefix}"`, err);
      }
    };

    const handleClick = (event: MouseEvent) => {
      const match = chipFor(event.target);
      if (!match) return;
      event.preventDefault();
      event.stopPropagation();
      activate(match);
    };

    // `tabindex` makes the chip focusable by mouse as well as by keyboard. A press
    // on it must not move DOM focus off the editable root: otherwise the next
    // Enter / Space would target the anchor, re-fire the host handler and never
    // reach Lexical, and typing would stop until the user clicked back into the
    // text. Keyboard focus (Tab) is unaffected.
    const handleMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || !chipFor(event.target)) return;
      event.preventDefault();
    };

    // Keyboard activation (Enter / Space) when the chip itself has focus. While
    // the caret is in the editor the event target is the editable root, not the
    // anchor, so normal typing is never intercepted.
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const match = chipFor(event.target);
      if (!match) return;
      event.preventDefault();
      event.stopPropagation();
      activate(match);
    };

    let currentRoot: HTMLElement | null = null;
    const attachRoot = (root: HTMLElement | null) => {
      currentRoot?.removeEventListener('mousedown', handleMouseDown, { capture: true });
      currentRoot?.removeEventListener('click', handleClick, { capture: true });
      currentRoot?.removeEventListener('keydown', handleKeyDown, { capture: true });
      currentRoot = root;
      root?.addEventListener('mousedown', handleMouseDown, { capture: true });
      root?.addEventListener('click', handleClick, { capture: true });
      root?.addEventListener('keydown', handleKeyDown, { capture: true });
      reconcile();
    };

    attachRoot(editor.getRootElement());
    const unregisterRoot = editor.registerRootListener(attachRoot);
    const unregisterUpdate = editor.registerUpdateListener(() => reconcile());

    return () => {
      unregisterRoot();
      unregisterUpdate();
      currentRoot?.removeEventListener('mousedown', handleMouseDown, { capture: true });
      currentRoot?.removeEventListener('click', handleClick, { capture: true });
      currentRoot?.removeEventListener('keydown', handleKeyDown, { capture: true });
      for (const anchor of [...tracked.keys()]) release(anchor, true);
    };
  }, [editor, index]);

  // A chip is an atomic token: Backspace/Delete next to it (or with the caret
  // somehow inside it) removes the whole link node rather than editing its
  // hidden text.
  useEffect(() => {
    if (!index) return;

    const isChip = (node: LexicalNode | null | undefined): node is CustomLinkNode =>
      $isCustomLinkNode(node) &&
      matchInlineReference({ url: node.getURL(), blockId: node.getBlockId?.() ?? null }, indexRef.current) !==
        null;

    const chipAround = (backward: boolean): CustomLinkNode | null => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection) || !selection.isCollapsed()) return null;
      const { anchor } = selection;
      const node = anchor.getNode();
      const parent = node.getParent();
      if (isChip(parent)) return parent;
      if (isChip(node)) return node;
      if ($isTextNode(node)) {
        if (backward && anchor.offset === 0) {
          const prev = node.getPreviousSibling();
          return isChip(prev) ? prev : null;
        }
        if (!backward && anchor.offset === node.getTextContentSize()) {
          const next = node.getNextSibling();
          return isChip(next) ? next : null;
        }
        return null;
      }
      if ($isElementNode(node)) {
        const sibling = node.getChildAtIndex(backward ? anchor.offset - 1 : anchor.offset);
        return isChip(sibling) ? sibling : null;
      }
      return null;
    };

    const remove = (backward: boolean) => (event: KeyboardEvent | null) => {
      const chip = chipAround(backward);
      if (!chip) return false;
      event?.preventDefault();
      chip.remove();
      return true;
    };

    const offBackspace = editor.registerCommand(
      KEY_BACKSPACE_COMMAND,
      remove(true),
      COMMAND_PRIORITY_LOW,
    );
    const offDelete = editor.registerCommand(KEY_DELETE_COMMAND, remove(false), COMMAND_PRIORITY_LOW);
    return () => {
      offBackspace();
      offDelete();
    };
  }, [editor, index]);

  return null;
}
