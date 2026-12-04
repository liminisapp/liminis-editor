/**
 * #222: capture on an embed that sits directly in a list item or table cell.
 * A transclusion directly under a list item used to be routed to the block
 * dispatcher, which has no phrasing slot for the annotation sentinel token, so
 * `readAnchorFields` came back null and the host received `anchor: null`.
 */
import { describe, it, expect } from 'vitest';
import { createEditor, type LexicalEditor } from 'lexical';
import { $dfs } from '@lexical/utils';
import { parseMarkdown } from '../../../markdown/parse';
import { importMarkdownToLexicalInEditorStateWithOffsets } from '../../mapper/mdastToLexical';
import { editorNodes } from '../../mapper/__tests__/roundtrip-test-utils';
import { exportLexicalToMdast } from '../../mapper/lexicalToMdast';
import { stringifyMarkdown } from '../../../markdown/stringify';
import { readAnchorFields, wrapNodeInMark, placeMarksForAnchors } from '../annotation-marks';
import { $isTransclusionNode } from '../nodes/TransclusionNode';

function mount(markdown: string): { editor: LexicalEditor; spans: ReturnType<typeof importMarkdownToLexicalInEditorStateWithOffsets> } {
  const element = document.createElement('div');
  element.contentEditable = 'true';
  document.body.appendChild(element);
  const editor = createEditor({ namespace: 'embed-containers', nodes: editorNodes, onError: (e) => { throw e; } });
  editor.setRootElement(element);
  let spans: ReturnType<typeof importMarkdownToLexicalInEditorStateWithOffsets> = [];
  editor.update(() => { spans = importMarkdownToLexicalInEditorStateWithOffsets(parseMarkdown(markdown).root); }, { discrete: true });
  return { editor, spans };
}

function embedKeys(editor: LexicalEditor): string[] {
  return editor.getEditorState().read(() => $dfs().map((e) => e.node).filter($isTransclusionNode).map((n) => n.getKey()));
}

describe.each([
  ['a bare list item', '- ![[f#^id]]\n', '![[f#^id]]'],
  ['a list item with text', '- see ![[f#^id]] here\n', '![[f#^id]]'],
  ['a task list item', '- [ ] ![[f#^id]]\n', '![[f#^id]]'],
  ['an ordered list item', '1. ![[f#^id]]\n', '![[f#^id]]'],
  ['a nested list item', '- a\n  - ![[f#^id]]\n', '![[f#^id]]'],
  ['a table cell', '| h |\n| - |\n| ![[f#^id]] |\n', '![[f#^id]]'],
  ['a paragraph alone', '![[f#^id]]\n', '![[f#^id]]'],
  ['a blockquote', '> ![[f#^id]]\n', '![[f#^id]]'],
])('capture on an embed in %s', (_name, markdown, expected) => {
  it('reads back a non-null anchor equal to the embed reference', () => {
    const { editor } = mount(markdown);
    expect(wrapNodeInMark(editor, embedKeys(editor)[0], 'm1')).toBe(true);
    const anchor = readAnchorFields(editor, 'm1');
    expect(anchor).not.toBeNull();
    expect(anchor?.targetText).toBe(expected);
  });

  it('round-trips: capture, then place in a fresh editor on the same embed', () => {
    const first = mount(markdown);
    wrapNodeInMark(first.editor, embedKeys(first.editor)[0], 'm1');
    const fields = readAnchorFields(first.editor, 'm1')!;

    const second = mount(markdown);
    const placed = placeMarksForAnchors(second.editor, second.spans, markdown, [{ anchor: { ...fields, docVersion: 'v' }, id: 'm1' }]);
    expect(placed).toEqual(['m1']);
  });
});

describe('list-item embeds still round-trip when nothing is annotated', () => {
  it.each(['- ![[f#^id]]\n', '- see ![[f#^id]] here\n', '- [ ] ![[f#^id]]\n'])('exports %j unchanged', (markdown) => {
    const { editor } = mount(markdown);
    // An annotate-free export must equal the source: the list-item branch only
    // changes where a hoisted token can land, never the serialised document.
    expect(stringifyMarkdown(exportLexicalToMdast(editor))).toBe(markdown);
  });
});
