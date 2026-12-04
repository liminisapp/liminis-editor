import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { wikiLinkTargetToUrl } from '../../../utils/file-types';
import {
  matchInlineReference,
  observeInlineReference,
  useInlineReferenceIndex,
  type InlineReferenceView,
} from '../inline-reference';

/**
 * Inline reference chip for wikilinks inside transcluded content (ADR-223).
 *
 * The main editor decorates the existing `<a>` (see `InlineReferencePlugin`);
 * transcluded blocks are rendered by the bespoke mdast → React renderer outside
 * Lexical, so the chip here is a real React component with a real subscription
 * lifecycle. It reads the registry itself via `useEditorHost`, which keeps
 * `transclusion-render.tsx` pure and its signature unchanged.
 *
 * Lazy boundary: this module is imported only from `transclusion-render.tsx`,
 * which sits behind `TransclusionNode`'s dynamic import. It must never be
 * imported statically from a node class (`src/__tests__/nodes-subpath.test.ts`).
 */

export interface TransclusionWikiLinkProps {
  /** Raw wikilink target (`prefix:id`, `page`, `page#heading`, …). */
  target: string;
  /** Alias text, if any. Used for the ordinary-link fallback only. */
  alias?: string;
  /** `#^block` id of a block-scoped link, if any. */
  blockId?: string;
}

/** A wikilink inside transcluded content: a chip when registered, else the live link (ADR-192). */
export function TransclusionWikiLink({ target, alias, blockId }: TransclusionWikiLinkProps): ReactNode {
  const index = useInlineReferenceIndex();
  const url = wikiLinkTargetToUrl(target);
  const match = useMemo(() => matchInlineReference({ url, blockId }, index), [url, blockId, index]);
  const [view, setView] = useState<InlineReferenceView>({ kind: 'loading' });

  const reg = match?.reg;
  const id = match?.id;
  useEffect(() => {
    if (!reg || id === undefined) return undefined;
    return observeInlineReference(reg, id, setView);
  }, [reg, id]);

  if (!match) {
    return (
      <a className="editor-link" data-href={url} {...(blockId ? { 'data-block-id': blockId } : {})}>
        {alias || target}
      </a>
    );
  }

  const label = view.kind === 'resolved' && view.label ? view.label : match.id;
  const status = view.kind === 'resolved' ? view.status : undefined;

  const handleClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      match.reg.onClick(match.id);
    } catch (err) {
      console.warn(`[inline-reference] onClick("${match.id}") threw for prefix "${match.reg.prefix}"`, err);
    }
  };

  return (
    <span
      className="editor-inline-ref-chip"
      role="button"
      tabIndex={0}
      data-inline-ref={match.reg.prefix}
      data-ref-id={match.id}
      data-ref-state={view.kind}
      aria-label={status ? `${label}, ${status}` : label}
      onClick={handleClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') handleClick(event as unknown as MouseEvent);
      }}
    >
      <span className="editor-inline-ref-label">{label}</span>
      {status ? <span className="editor-inline-ref-status">{status}</span> : null}
    </span>
  );
}
