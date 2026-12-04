/**
 * #222: creating an annotation on a block transclusion without a text
 * selection — `OPEN_ANNOTATION_COMPOSER_COMMAND` with a `nodeKey`.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useEffect } from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { LexicalComposer as Composer } from '@lexical/react/LexicalComposer';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import type { LexicalEditor } from 'lexical';
import { $dfs } from '@lexical/utils';
import { parseMarkdown } from '../../../markdown/parse';
import { importMarkdownToLexicalInEditorState } from '../../mapper/mdastToLexical';
import { editorNodes } from '../../mapper/__tests__/roundtrip-test-utils';
import { AnnotationPlugin, type AnnotationCreateEvent } from '../AnnotationPlugin';
import { OPEN_ANNOTATION_COMPOSER_COMMAND } from '../annotationCommands';
import { hasLiveMark } from '../annotation-marks';
import { $isTransclusionNode } from '../nodes/TransclusionNode';
import type { AnnotationKindConfigs } from '../../../annotations/types';

const MARKDOWN = 'Some prose here. Before ![[notes#^abc]] and again ![[notes#^abc]] after.\n';

const KINDS: AnnotationKindConfigs = {
  comment: { markerStyle: 'highlight', createAffordance: { surface: 'contextMenu' }, retainMarkOnCreate: true },
  fleeting: { markerStyle: 'none', createAffordance: { surface: 'contextMenu' }, retainMarkOnCreate: false },
  injected: { markerStyle: 'highlight' },
};

const logger = { warn: vi.fn() };

afterEach(cleanup);

function Harness({
  onCreate,
  editorRef,
}: {
  onCreate: (e: AnnotationCreateEvent) => void;
  editorRef: { current: LexicalEditor | null };
}) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    editorRef.current = editor;
    editor.update(
      () => {
        importMarkdownToLexicalInEditorState(parseMarkdown(MARKDOWN).root);
      },
      { discrete: true },
    );
  }, [editor, editorRef]);
  return <AnnotationPlugin kinds={KINDS} onCreateAnnotation={onCreate} logger={logger} />;
}

function setup(onCreate: (e: AnnotationCreateEvent) => void) {
  const editorRef: { current: LexicalEditor | null } = { current: null };
  render(
    <Composer
      initialConfig={{
        namespace: 'annotation-embed-capture-test',
        nodes: editorNodes,
        onError: (e: Error) => {
          throw e;
        },
      }}
    >
      <RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} />
      <Harness onCreate={onCreate} editorRef={editorRef} />
    </Composer>,
  );
  return editorRef;
}

function embedKey(editor: LexicalEditor, index: number): string {
  return editor.getEditorState().read(() => {
    const embeds = $dfs()
      .map((e) => e.node)
      .filter($isTransclusionNode);
    return embeds[index].getKey();
  });
}

function selectText(needle: string): void {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const index = node.textContent?.indexOf(needle) ?? -1;
    if (index !== -1) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + needle.length);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
  }
  throw new Error(`no text node containing ${JSON.stringify(needle)}`);
}

describe('AnnotationPlugin — create on a transclusion node (#222)', () => {
  it('anchors on the embed reference with no selection, calling the host exactly once', async () => {
    window.getSelection()?.removeAllRanges();
    const onCreate = vi.fn();
    const editorRef = setup(onCreate);

    await act(async () => {
      editorRef.current!.dispatchCommand(OPEN_ANNOTATION_COMPOSER_COMMAND, {
        kind: 'comment',
        nodeKey: embedKey(editorRef.current!, 0),
      });
    });

    expect(onCreate).toHaveBeenCalledOnce();
    const event = onCreate.mock.calls[0][0] as AnnotationCreateEvent;
    expect(event.kind).toBe('comment');
    expect(event.anchor?.targetText).toBe('![[notes#^abc]]');
    expect(event.anchor?.occurrenceIndex).toBe(0);
    expect(event.rect).toBeDefined();
    expect(hasLiveMark(editorRef.current!, event.id)).toBe(true);
  });

  it('ignores a stale text selection elsewhere in the document', async () => {
    const onCreate = vi.fn();
    const editorRef = setup(onCreate);

    await act(async () => {
      selectText('Some prose');
      editorRef.current!.dispatchCommand(OPEN_ANNOTATION_COMPOSER_COMMAND, {
        kind: 'comment',
        nodeKey: embedKey(editorRef.current!, 0),
      });
    });

    expect(onCreate).toHaveBeenCalledOnce();
    const anchor = (onCreate.mock.calls[0][0] as AnnotationCreateEvent).anchor;
    expect(anchor?.targetText).toBe('![[notes#^abc]]');
    expect(anchor?.targetText).not.toContain('prose');
  });

  it('distinguishes the second of two identical references by occurrenceIndex', async () => {
    window.getSelection()?.removeAllRanges();
    const onCreate = vi.fn();
    const editorRef = setup(onCreate);

    await act(async () => {
      editorRef.current!.dispatchCommand(OPEN_ANNOTATION_COMPOSER_COMMAND, {
        kind: 'comment',
        nodeKey: embedKey(editorRef.current!, 1),
      });
    });

    const anchor = (onCreate.mock.calls[0][0] as AnnotationCreateEvent).anchor;
    expect(anchor?.targetText).toBe('![[notes#^abc]]');
    expect(anchor?.occurrenceIndex).toBe(1);
  });

  it('discards the mark when the kind does not retain it', async () => {
    window.getSelection()?.removeAllRanges();
    const onCreate = vi.fn();
    const editorRef = setup(onCreate);

    await act(async () => {
      editorRef.current!.dispatchCommand(OPEN_ANNOTATION_COMPOSER_COMMAND, {
        kind: 'fleeting',
        nodeKey: embedKey(editorRef.current!, 0),
      });
    });

    expect(onCreate).toHaveBeenCalledOnce();
    const event = onCreate.mock.calls[0][0] as AnnotationCreateEvent;
    expect(event.anchor?.targetText).toBe('![[notes#^abc]]');
    expect(hasLiveMark(editorRef.current!, event.id)).toBe(false);
  });

  it('declines with a warning for an unknown node key', async () => {
    logger.warn.mockClear();
    const onCreate = vi.fn();
    const editorRef = setup(onCreate);

    await act(async () => {
      editorRef.current!.dispatchCommand(OPEN_ANNOTATION_COMPOSER_COMMAND, { kind: 'comment', nodeKey: 'no-such-key' });
    });

    expect(onCreate).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('no-such-key'));
  });

  it('declines with a warning when the key is not a transclusion', async () => {
    logger.warn.mockClear();
    const onCreate = vi.fn();
    const editorRef = setup(onCreate);
    const paragraphKey = editorRef.current!.getEditorState().read(() => {
      return $dfs()[1].node.getKey(); // the first paragraph
    });

    await act(async () => {
      editorRef.current!.dispatchCommand(OPEN_ANNOTATION_COMPOSER_COMMAND, { kind: 'comment', nodeKey: paragraphKey });
    });

    expect(onCreate).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
    expect(document.querySelectorAll('mark').length).toBe(0);
  });

  it('still honours the host-injected-only restriction', async () => {
    const onCreate = vi.fn();
    const editorRef = setup(onCreate);
    await act(async () => {
      editorRef.current!.dispatchCommand(OPEN_ANNOTATION_COMPOSER_COMMAND, {
        kind: 'injected',
        nodeKey: embedKey(editorRef.current!, 0),
      });
    });
    expect(onCreate).not.toHaveBeenCalled();
  });
});
