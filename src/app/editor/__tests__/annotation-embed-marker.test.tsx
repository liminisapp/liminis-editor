/**
 * #222: marker decoration for a mark that wraps a block transclusion.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { useEffect } from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { LexicalComposer as Composer } from '@lexical/react/LexicalComposer';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { parseMarkdown } from '../../../markdown/parse';
import { importMarkdownToLexicalInEditorStateWithOffsets, type OffsetSpan } from '../../mapper/mdastToLexical';
import { editorNodes } from '../../mapper/__tests__/roundtrip-test-utils';
import { AnnotationMarkerPlugin } from '../AnnotationMarkerPlugin';
import { placeMarksForAnchors } from '../annotation-marks';
import { captureAnchor } from '../../../annotations/anchor-model';
import type { AnnotationKindConfigs, MarkerTarget } from '../../../annotations/types';

const MARKDOWN = 'Before ![[notes#^abc]] and ![[notes#^abc]] after, plus some text to mark.\n';
const EMBED = '![[notes#^abc]]';

const KINDS: AnnotationKindConfigs = {
  comment: { markerStyle: 'highlight', createAffordance: { surface: 'toolbar' }, retainMarkOnCreate: true },
  flag: { markerStyle: 'squiggle', createAffordance: { surface: 'toolbar' }, retainMarkOnCreate: true },
};

function anchorAt(target: string, occurrence: number) {
  let start = MARKDOWN.indexOf(target);
  for (let i = 0; i < occurrence; i++) start = MARKDOWN.indexOf(target, start + 1);
  return captureAnchor(MARKDOWN, { start, end: start + target.length }, 'v1');
}

const TARGETS: MarkerTarget[] = [
  { annotationId: 'e1', kind: 'comment', anchor: anchorAt(EMBED, 0), outcome: 'unchanged' },
  { annotationId: 'e2', kind: 'flag', anchor: anchorAt(EMBED, 1), outcome: 'unchanged' },
  { annotationId: 't1', kind: 'comment', anchor: anchorAt('some text', 0), outcome: 'unchanged' },
];

function Harness({
  activeId,
  onActivate,
  scrollTo,
}: {
  activeId: string | null;
  onActivate: (id: string) => void;
  scrollTo: { id: string; nonce: number } | null;
}) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    let spans: OffsetSpan[] = [];
    editor.update(
      () => {
        spans = importMarkdownToLexicalInEditorStateWithOffsets(parseMarkdown(MARKDOWN).root);
      },
      { discrete: true },
    );
    placeMarksForAnchors(
      editor,
      spans,
      MARKDOWN,
      TARGETS.map((t) => ({ anchor: t.anchor, id: t.annotationId })),
    );
  }, [editor]);
  return (
    <AnnotationMarkerPlugin
      targets={TARGETS}
      kinds={KINDS}
      activeAnnotationId={activeId}
      onActivateAnnotation={onActivate}
      scrollToAnnotation={scrollTo}
    />
  );
}

function renderMarkers(activeId: string | null, onActivate: (id: string) => void, scrollTo: { id: string; nonce: number } | null = null) {
  return render(
    <Composer
      initialConfig={{
        namespace: 'embed-marker-test',
        nodes: editorNodes,
        onError: (e: Error) => {
          throw e;
        },
      }}
    >
      <RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} />
      <Harness activeId={activeId} onActivate={onActivate} scrollTo={scrollTo} />
    </Composer>,
  );
}

beforeEach(() => {
  // happy-dom does not implement scrollIntoView.
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe('embed marker decoration (#222)', () => {
  it('marks each annotated embed with the embed class and its kind style, and not the text mark', () => {
    const { container } = renderMarkers(null, () => undefined);
    const marks = [...container.querySelectorAll('mark')];
    const embedMarks = marks.filter((m) => m.classList.contains('annotation-mark-embed'));
    expect(embedMarks).toHaveLength(2);
    expect(embedMarks[0].classList.contains('annotation-mark-highlight')).toBe(true);
    expect(embedMarks[1].classList.contains('annotation-mark-squiggle')).toBe(true);
    expect(embedMarks.every((m) => m.querySelector('.editor-transclusion'))).toBe(true);
    const textMark = marks.find((m) => !m.classList.contains('annotation-mark-embed'));
    expect(textMark?.textContent).toBe('some text');
    expect(textMark?.classList.contains('annotation-mark-highlight')).toBe(true);
  });

  it('is keyboard and screen-reader reachable like a text marker', () => {
    const { container } = renderMarkers(null, () => undefined);
    const embedMark = container.querySelector('mark.annotation-mark-embed')!;
    expect(embedMark.getAttribute('role')).toBe('button');
    expect(embedMark.getAttribute('tabindex')).toBe('0');
    expect(embedMark.getAttribute('aria-label')).toBe('comment');
  });

  it('activates the annotation when the marker is clicked', () => {
    const onActivate = vi.fn();
    const { container } = renderMarkers(null, onActivate);
    const embedMarks = container.querySelectorAll('mark.annotation-mark-embed');
    act(() => {
      embedMarks[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onActivate).toHaveBeenCalledOnce();
    expect(onActivate).toHaveBeenCalledWith('e2');
  });

  it('does not activate when the click starts on a link or button inside the embed', () => {
    const onActivate = vi.fn();
    const { container } = renderMarkers(null, onActivate);
    const embedMark = container.querySelector('mark.annotation-mark-embed')!;
    const link = document.createElement('a');
    link.href = '#';
    embedMark.querySelector('.editor-transclusion')!.appendChild(link);
    const button = document.createElement('button');
    embedMark.querySelector('.editor-transclusion')!.appendChild(button);
    act(() => {
      link.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onActivate).not.toHaveBeenCalled();
    // ...but a click on the embed's own surface still does.
    act(() => {
      embedMark.querySelector('.editor-transclusion')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onActivate).toHaveBeenCalledOnce();
  });

  it('activates a text marker on a click originating at a link (unchanged behaviour)', () => {
    const onActivate = vi.fn();
    const { container } = renderMarkers(null, onActivate);
    const textMark = [...container.querySelectorAll('mark')].find((m) => !m.classList.contains('annotation-mark-embed'))!;
    const link = document.createElement('a');
    textMark.appendChild(link);
    act(() => {
      link.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onActivate).toHaveBeenCalledWith('t1');
  });

  it('shows the active embed as active', () => {
    const { container } = renderMarkers('e1', () => undefined);
    const embedMarks = container.querySelectorAll('mark.annotation-mark-embed');
    expect(embedMarks[0].classList.contains('annotation-mark-active')).toBe(true);
    expect(embedMarks[1].classList.contains('annotation-mark-active')).toBe(false);
  });

  it('scrolls the annotated embed into view when scrollToAnnotation targets it', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { container } = renderMarkers(null, () => undefined, { id: 'e2', nonce: 1 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    const embedMarks = container.querySelectorAll('mark.annotation-mark-embed');
    expect(scroll).toHaveBeenCalled();
    expect(scroll.mock.instances[0]).toBe(embedMarks[1]);
  });
});
