/**
 * #222: embed-anchored annotations (the host markdown span of a
 * `![[file#^id]]` reference) re-place onto the same `TransclusionNode` on load.
 *
 * Placement matches by ordinal among the document's embed references, so these
 * tests concentrate on duplicates, neighbours, aliases, the decline cases, and
 * on text placement being unchanged around an embed.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createEditor, type LexicalEditor } from 'lexical';
import { $dfs } from '@lexical/utils';
import { $isMarkNode } from '@lexical/mark';
import { parseMarkdown } from '../../../markdown/parse';
import { importMarkdownToLexicalInEditorStateWithOffsets, type OffsetSpan } from '../../mapper/mdastToLexical';
import { editorNodes } from '../../mapper/__tests__/roundtrip-test-utils';
import { captureAnchor, type Anchor } from '../../../annotations/anchor-model';
import { hasLiveMark, markElementsForId, placeMarksForAnchors } from '../annotation-marks';
import { $isTransclusionNode } from '../nodes/TransclusionNode';

let mounted: HTMLElement | null = null;
afterEach(() => {
  mounted?.remove();
  mounted = null;
});

function mount(markdown: string): { editor: LexicalEditor; spans: OffsetSpan[] } {
  const element = document.createElement('div');
  element.contentEditable = 'true';
  document.body.appendChild(element);
  mounted = element;
  const editor = createEditor({
    namespace: 'embed-placement-test',
    nodes: editorNodes,
    onError: (error) => {
      throw error;
    },
  });
  editor.setRootElement(element);
  let spans: OffsetSpan[] = [];
  editor.update(
    () => {
      spans = importMarkdownToLexicalInEditorStateWithOffsets(parseMarkdown(markdown).root);
    },
    { discrete: true },
  );
  return { editor, spans };
}

/** An anchor over the `occurrence`-th literal occurrence of `target`, as the capture path would record it. */
function anchorFor(markdown: string, target: string, occurrence = 0): Anchor {
  let start = markdown.indexOf(target);
  for (let seen = 0; start !== -1 && seen < occurrence; seen++) start = markdown.indexOf(target, start + 1);
  if (start === -1) throw new Error(`anchorFor: not found: ${JSON.stringify(target)}`);
  return captureAnchor(markdown, { start, end: start + target.length }, 'v1');
}

/** Document-order ordinals of the embeds whose parent mark carries `id`. */
function markedEmbedOrdinals(editor: LexicalEditor, id: string): number[] {
  return editor.getEditorState().read(() => {
    const embeds = $dfs()
      .map((entry) => entry.node)
      .filter($isTransclusionNode);
    const result: number[] = [];
    embeds.forEach((embed, index) => {
      const parent = embed.getParent();
      if ($isMarkNode(parent) && parent.hasID(id)) result.push(index);
    });
    return result;
  });
}

describe('embed annotation placement (#222)', () => {
  it('places a mark on the annotated embed', () => {
    const md = 'Before ![[notes#^abc]] after.\n';
    const { editor, spans } = mount(md);
    const placed = placeMarksForAnchors(editor, spans, md, [{ anchor: anchorFor(md, '![[notes#^abc]]'), id: 'a1' }]);
    expect(placed).toEqual(['a1']);
    expect(hasLiveMark(editor, 'a1')).toBe(true);
    expect(markedEmbedOrdinals(editor, 'a1')).toEqual([0]);
    expect(markElementsForId(editor, 'a1')).toHaveLength(1);
  });

  it('re-places on the second of two identical references (FR-005)', () => {
    const md = 'One ![[notes#^abc]] and two ![[notes#^abc]] end.\n';
    const { editor, spans } = mount(md);
    placeMarksForAnchors(editor, spans, md, [{ anchor: anchorFor(md, '![[notes#^abc]]', 1), id: 'second' }]);
    expect(markedEmbedOrdinals(editor, 'second')).toEqual([1]);
  });

  it('places each of several distinct annotations on its own embed, in one batch', () => {
    const md = '![[a#^1]] ![[b#^2]] ![[a#^1]]\n';
    const { editor, spans } = mount(md);
    const placed = placeMarksForAnchors(editor, spans, md, [
      { anchor: anchorFor(md, '![[a#^1]]', 1), id: 'third' },
      { anchor: anchorFor(md, '![[b#^2]]'), id: 'second' },
      { anchor: anchorFor(md, '![[a#^1]]', 0), id: 'first' },
    ]);
    expect(placed.sort()).toEqual(['first', 'second', 'third']);
    expect(markedEmbedOrdinals(editor, 'first')).toEqual([0]);
    expect(markedEmbedOrdinals(editor, 'second')).toEqual([1]);
    expect(markedEmbedOrdinals(editor, 'third')).toEqual([2]);
  });

  it('places adjacent embeds separately', () => {
    const md = '![[a#^1]]![[b#^2]]\n';
    const { editor, spans } = mount(md);
    placeMarksForAnchors(editor, spans, md, [{ anchor: anchorFor(md, '![[b#^2]]'), id: 'b' }]);
    expect(markedEmbedOrdinals(editor, 'b')).toEqual([1]);
  });

  it('places an embed that is alone in its block', () => {
    const md = 'Intro.\n\n![[a#^1]]\n\nOutro.\n';
    const { editor, spans } = mount(md);
    placeMarksForAnchors(editor, spans, md, [{ anchor: anchorFor(md, '![[a#^1]]'), id: 'solo' }]);
    expect(markedEmbedOrdinals(editor, 'solo')).toEqual([0]);
  });

  it('places an aliased embed, and later embeds after it (normalised offsets must not matter)', () => {
    const md = 'x ![[a#^1|Alias]] y ![[b#^2]]\n';
    const { editor, spans } = mount(md);
    placeMarksForAnchors(editor, spans, md, [
      { anchor: anchorFor(md, '![[a#^1|Alias]]'), id: 'aliased' },
      { anchor: anchorFor(md, '![[b#^2]]'), id: 'after' },
    ]);
    expect(markedEmbedOrdinals(editor, 'aliased')).toEqual([0]);
    expect(markedEmbedOrdinals(editor, 'after')).toEqual([1]);
  });

  it('places embeds in a list item and a table cell', () => {
    const md = '- ![[a#^1]]\n\n| h |\n| - |\n| ![[b#^2]] |\n';
    const { editor, spans } = mount(md);
    placeMarksForAnchors(editor, spans, md, [
      { anchor: anchorFor(md, '![[a#^1]]'), id: 'li' },
      { anchor: anchorFor(md, '![[b#^2]]'), id: 'cell' },
    ]);
    expect(markedEmbedOrdinals(editor, 'li')).toEqual([0]);
    expect(markedEmbedOrdinals(editor, 'cell')).toEqual([1]);
  });

  it('puts two annotations on the same embed into one mark', () => {
    const md = 'See ![[a#^1]].\n';
    const { editor, spans } = mount(md);
    const anchor = anchorFor(md, '![[a#^1]]');
    placeMarksForAnchors(editor, spans, md, [
      { anchor, id: 'one' },
      { anchor, id: 'two' },
    ]);
    expect(markedEmbedOrdinals(editor, 'one')).toEqual([0]);
    expect(markedEmbedOrdinals(editor, 'two')).toEqual([0]);
    expect(markElementsForId(editor, 'one')).toEqual(markElementsForId(editor, 'two'));
  });

  it('is idempotent: a second placement of the same id is a no-op that still reports placed', () => {
    const md = 'See ![[a#^1]].\n';
    const { editor, spans } = mount(md);
    const entries = [{ anchor: anchorFor(md, '![[a#^1]]'), id: 'x' }];
    placeMarksForAnchors(editor, spans, md, entries);
    expect(placeMarksForAnchors(editor, spans, md, entries)).toEqual(['x']);
    expect(markElementsForId(editor, 'x')).toHaveLength(1);
  });

  it('declines when the embed count in the markdown disagrees with the parse', () => {
    const md = 'See ![[a#^1]] and ![[b#^2]].\n';
    const { editor, spans } = mount(md);
    // Table built from a different parse (one embed fewer) than the text handed to placement.
    const staleSpans = spans.filter((s) => !(s.kind === 'embed' && s.ordinal === 1));
    const placed = placeMarksForAnchors(editor, staleSpans, md, [{ anchor: anchorFor(md, '![[a#^1]]'), id: 'x' }]);
    expect(placed).toEqual([]);
    expect(hasLiveMark(editor, 'x')).toBe(false);
  });

  it('declines when the span table is empty', () => {
    const md = 'See ![[a#^1]].\n';
    const { editor } = mount(md);
    expect(placeMarksForAnchors(editor, [], md, [{ anchor: anchorFor(md, '![[a#^1]]'), id: 'x' }])).toEqual([]);
  });

  it('does not treat an embed reference in a code span as an embed', () => {
    const md = 'Real ![[a#^1]] and `![[a#^1]]` quoted.\n';
    const { editor, spans } = mount(md);
    // The second occurrence is inside inline code: not an embed, so no embed placement.
    placeMarksForAnchors(editor, spans, md, [{ anchor: anchorFor(md, '![[a#^1]]', 1), id: 'code' }]);
    expect(markedEmbedOrdinals(editor, 'code')).toEqual([]);
  });

  it('leaves text annotations beside an embed unchanged', () => {
    const md = 'Alpha beta gamma ![[a#^1]] delta epsilon.\n';
    const { editor, spans } = mount(md);
    const placed = placeMarksForAnchors(editor, spans, md, [{ anchor: anchorFor(md, 'delta epsilon'), id: 't' }]);
    expect(placed).toEqual(['t']);
    expect(markElementsForId(editor, 't').map((e) => e.textContent)).toEqual(['delta epsilon']);
    expect(markedEmbedOrdinals(editor, 't')).toEqual([]);
  });
});
