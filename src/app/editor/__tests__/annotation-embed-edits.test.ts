/**
 * #222 US3: an embed annotation stays attached through edits around the embed,
 * is orphaned (not moved to another node) when the embed goes, and coexists
 * with other annotations on or around the same embed.
 */
import { describe, it, expect } from 'vitest';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
  type LexicalEditor,
} from 'lexical';
import { $dfs } from '@lexical/utils';
import { $isMarkNode } from '@lexical/mark';
import { parseMarkdown } from '../../../markdown/parse';
import { importMarkdownToLexicalInEditorStateWithOffsets, type OffsetSpan } from '../../mapper/mdastToLexical';
import { exportLexicalToMdast } from '../../mapper/lexicalToMdast';
import { stringifyMarkdown } from '../../../markdown/stringify';
import { editorNodes } from '../../mapper/__tests__/roundtrip-test-utils';
import { captureAnchor, type Anchor } from '../../../annotations/anchor-model';
import { hasLiveMark, markElementsForId, placeMarksForAnchors, readAnchorFields, wrapNodeInMark } from '../annotation-marks';
import { registerMarkOverlapResolver } from '../mark-overlap-resolver';
import { $isTransclusionNode } from '../nodes/TransclusionNode';

function mount(markdown: string): { editor: LexicalEditor; spans: OffsetSpan[] } {
  const element = document.createElement('div');
  element.contentEditable = 'true';
  document.body.appendChild(element);
  const editor = createEditor({ namespace: 'embed-edits', nodes: editorNodes, onError: (e) => { throw e; } });
  editor.setRootElement(element);
  registerMarkOverlapResolver(editor);
  let spans: OffsetSpan[] = [];
  editor.update(() => { spans = importMarkdownToLexicalInEditorStateWithOffsets(parseMarkdown(markdown).root); }, { discrete: true });
  return { editor, spans };
}

const embedKeys = (editor: LexicalEditor): string[] =>
  editor.getEditorState().read(() => $dfs().map((e) => e.node).filter($isTransclusionNode).map((n) => n.getKey()));

const markdownOf = (editor: LexicalEditor): string => stringifyMarkdown(exportLexicalToMdast(editor));

function anchorFor(markdown: string, target: string, occurrence = 0): Anchor {
  let start = markdown.indexOf(target);
  for (let seen = 0; start !== -1 && seen < occurrence; seen++) start = markdown.indexOf(target, start + 1);
  return captureAnchor(markdown, { start, end: start + target.length }, 'v1');
}

describe('embed annotation under edits (#222)', () => {
  it('stays on the embed when text is inserted before it', () => {
    const md = 'Start ![[f#^1]] end.\n';
    const { editor } = mount(md);
    wrapNodeInMark(editor, embedKeys(editor)[0], 'a');
    editor.update(() => {
      const first = $getRoot().getFirstDescendant();
      first?.insertBefore($createTextNode('Inserted words. '));
    }, { discrete: true });

    expect(hasLiveMark(editor, 'a')).toBe(true);
    const anchor = readAnchorFields(editor, 'a');
    expect(anchor?.targetText).toBe('![[f#^1]]');
    expect(anchor?.prefixContext).toContain('Inserted words.');
    // Re-resolved against the edited document it lands on the same (only) embed.
    const edited = markdownOf(editor);
    expect(edited.slice(edited.indexOf('![[f#^1]]'))).toContain('![[f#^1]]');
  });

  it('moves with the embed when the marked embed is moved as a unit', () => {
    const md = 'First ![[f#^1]] one.\n\nSecond paragraph.\n';
    const { editor } = mount(md);
    wrapNodeInMark(editor, embedKeys(editor)[0], 'a');
    editor.update(() => {
      const mark = $dfs().map((e) => e.node).find($isMarkNode)!;
      const second = $getRoot().getLastChild() as ReturnType<typeof $createParagraphNode>;
      second.append(mark);
    }, { discrete: true });

    const anchor = readAnchorFields(editor, 'a');
    expect(anchor?.targetText).toBe('![[f#^1]]');
    expect(anchor?.prefixContext).toContain('Second paragraph.');
  });

  it('has no live mark (orphaned) once the embed is deleted, and nothing else is marked', () => {
    const md = 'A ![[f#^1]] b ![[g#^2]] c.\n';
    const { editor } = mount(md);
    wrapNodeInMark(editor, embedKeys(editor)[0], 'a');
    editor.update(() => {
      const embed = $dfs().map((e) => e.node).filter($isTransclusionNode)[0];
      embed.remove();
    }, { discrete: true });

    expect(hasLiveMark(editor, 'a')).toBe(false);
    expect(readAnchorFields(editor, 'a')).toBeNull();
    expect(editor.getRootElement()?.querySelectorAll('mark').length).toBe(0);
  });

  it('keeps two annotations on one embed distinguishable', () => {
    const md = 'See ![[f#^1]] now.\n';
    const { editor, spans } = mount(md);
    const anchor = anchorFor(md, '![[f#^1]]');
    placeMarksForAnchors(editor, spans, md, [{ anchor, id: 'one' }, { anchor, id: 'two' }]);
    expect(markElementsForId(editor, 'one')).toHaveLength(1);
    expect(markElementsForId(editor, 'two')).toHaveLength(1);
    expect(readAnchorFields(editor, 'one')?.targetText).toBe('![[f#^1]]');
    expect(readAnchorFields(editor, 'two')?.targetText).toBe('![[f#^1]]');
  });

  it('keeps an embed annotation intact beside a text annotation over the same sentence', () => {
    const md = 'Alpha ![[f#^1]] omega.\n';
    const { editor, spans } = mount(md);
    const placed = placeMarksForAnchors(editor, spans, md, [
      { anchor: anchorFor(md, 'Alpha ![[f#^1]] omega'), id: 'text' },
      { anchor: anchorFor(md, '![[f#^1]]'), id: 'embed' },
    ]);
    // The embed annotation is placed on the embed and reads back as the embed
    // reference, whatever the neighbouring text annotation does. (A text range
    // that starts in the run directly before an embed is a pre-existing
    // placement limitation — that run's span is dropped by the mapper — and is
    // deliberately untouched here; see ADR-222.)
    expect(placed).toContain('embed');
    expect(readAnchorFields(editor, 'embed')?.targetText).toBe('![[f#^1]]');
    expect(markElementsForId(editor, 'embed')).toHaveLength(1);
  });

  it('survives serialise → read anchor → re-place in a fresh editor on the same embed', () => {
    const md = 'x ![[f#^1]] y ![[f#^1]] z\n';
    const first = mount(md);
    wrapNodeInMark(first.editor, embedKeys(first.editor)[1], 'second');
    const fields = readAnchorFields(first.editor, 'second')!;
    expect(fields.occurrenceIndex).toBe(1);

    const second = mount(md);
    placeMarksForAnchors(second.editor, second.spans, markdownOf(second.editor), [{ anchor: { ...fields, docVersion: 'v' }, id: 'second' }]);
    const [, secondEmbedKey] = embedKeys(second.editor);
    const markedParentKey = second.editor.getEditorState().read(() => {
      const n = $dfs().map((e) => e.node).filter($isTransclusionNode)[1];
      return $isMarkNode(n.getParent()) ? n.getKey() : null;
    });
    expect(markedParentKey).toBe(secondEmbedKey);
    const firstMarked = second.editor.getEditorState().read(() => $isMarkNode($dfs().map((e) => e.node).filter($isTransclusionNode)[0].getParent()));
    expect(firstMarked).toBe(false);
  });
});
