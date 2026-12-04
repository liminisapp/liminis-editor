/**
 * #227 / ADR-227: an unedited genuine wikilink is re-emitted from the original
 * text recorded on the link node at import, not re-derived from its URL.
 *
 * Covers what the byte-identical fixture corpus cannot: edit detection,
 * state saved before the record existed, navigation URLs, and promotion mode.
 */
import { describe, it, expect } from 'vitest';
import { $getRoot, $isElementNode, $isTextNode, type LexicalNode } from 'lexical';
import { $isCustomLinkNode, CustomLinkNode } from '../../editor/nodes';
import { parseMarkdown } from '../../../markdown/parse';
import { stringifyMarkdown } from '../../../markdown/stringify';
import { importMarkdownToLexicalInEditorState } from '../mdastToLexical';
import { exportLexicalToMdast, type ExportOptions } from '../lexicalToMdast';
import { createTestEditor, roundTrip } from './roundtrip-test-utils';

function findLinks(node: LexicalNode, out: CustomLinkNode[] = []): CustomLinkNode[] {
  if ($isCustomLinkNode(node)) out.push(node);
  if ($isElementNode(node)) for (const c of node.getChildren()) findLinks(c, out);
  return out;
}

/** Import `markdown`, run `mutate` against the first link, export. */
function exportAfter(
  markdown: string,
  mutate?: (link: CustomLinkNode) => void,
  exportOptions?: ExportOptions,
): string {
  const { editor, dispose } = createTestEditor();
  editor.update(
    () => {
      importMarkdownToLexicalInEditorState(parseMarkdown(markdown).root);
    },
    { discrete: true },
  );
  if (mutate) {
    editor.update(
      () => {
        const [link] = findLinks($getRoot());
        mutate(link);
      },
      { discrete: true },
    );
  }
  const out = stringifyMarkdown(exportLexicalToMdast(editor, exportOptions));
  dispose();
  return out;
}

function firstLink<T>(markdown: string, read: (link: CustomLinkNode) => T): T {
  const { editor, dispose } = createTestEditor();
  editor.update(
    () => {
      importMarkdownToLexicalInEditorState(parseMarkdown(markdown).root);
    },
    { discrete: true },
  );
  const value = editor.getEditorState().read(() => read(findLinks($getRoot())[0]));
  dispose();
  return value;
}

describe('recorded wikilink text (#227)', () => {
  it('records the original text at import', () => {
    const source = firstLink('[[data.json#^b1|My data]]\n', (l) => l.getWikiSource());
    expect(source).toMatchObject({ target: 'data.json', blockId: 'b1', alias: 'My data' });
  });

  it('records no alias when none was written, and an empty one when `|` was', () => {
    expect(firstLink('[[Note]]\n', (l) => l.getWikiSource()?.alias)).toBeUndefined();
    expect(firstLink('[[Note|]]\n', (l) => l.getWikiSource()?.alias)).toBe('');
    expect(firstLink('[[Note|Note]]\n', (l) => l.getWikiSource()?.alias)).toBe('Note');
  });

  it('records the embed marker for ![[file]] without a block id', () => {
    expect(firstLink('![[image.png]]\n', (l) => l.getWikiSource()?.embed)).toBe(true);
  });

  it('records nothing for an ordinary markdown link', () => {
    expect(firstLink('[x](data.json)\n', (l) => l.getWikiSource())).toBeNull();
  });
});

describe('navigation is unchanged (FR-007)', () => {
  it('keeps the derived URL and DOM target', () => {
    expect(firstLink('[[data.json]]\n', (l) => l.getURL())).toBe('data.json');
    expect(firstLink('[[Note]]\n', (l) => l.getURL())).toBe('Note.md');
    expect(firstLink('[[Note.md]]\n', (l) => l.getURL())).toBe('Note.md');
    expect(firstLink('[[work:a.json]]\n', (l) => l.getURL())).toBe('work:a.json');
    const target = firstLink('[[Note]]\n', (l) =>
      l.createDOM({ theme: {} } as never).getAttribute('data-wiki-target'),
    );
    expect(target).toBe('Note.md');
  });

  it('keeps the block id on the node for the existence check', () => {
    expect(firstLink('[[data.json#^b1]]\n', (l) => l.getBlockId())).toBe('b1');
  });
});

describe('an edited link is re-derived (FR-006, ADR-227)', () => {
  it('uses the recorded text when nothing changed', () => {
    expect(exportAfter('[[Note.md]]\n', () => {})).toBe('[[Note.md]]\n');
  });

  it('re-derives after the URL changes', () => {
    const out = exportAfter('[[Note.md]]\n', (l) => l.setURL('Other.md'));
    expect(out).toBe('[[Other|Note.md]]\n');
  });

  it('re-derives after the visible text is edited', () => {
    const out = exportAfter('[[data.json]]\n', (l) => {
      const text = l.getFirstChild();
      if ($isTextNode(text)) text.setTextContent('renamed');
    });
    expect(out).toBe('[renamed](data.json)\n');
  });

  it('re-derives after the text format changes', () => {
    const out = exportAfter('[[Note]]\n', (l) => {
      const text = l.getFirstChild();
      if ($isTextNode(text)) text.toggleFormat('bold');
    });
    expect(out).toBe('[[Note|**Note**]]\n');
  });

  it('re-derives after the block id changes', () => {
    const out = exportAfter('[[Note.md#^b1]]\n', (l) => l.setBlockId('b2'));
    expect(out).not.toContain('b1');
    expect(out).toContain('b2');
  });

  it('does not reuse the record once the URL is edited, even if the text still matches', () => {
    const out = exportAfter('[[data.json|My data]]\n', (l) => l.setURL('other.json'));
    expect(out).toBe('[My data](other.json)\n');
  });

  it('an edited embed-marked link loses its `!`', () => {
    const out = exportAfter('![[image.png]]\n', (l) => l.setURL('other.png'));
    expect(out).not.toContain('![[');
  });
});

describe('state without a record keeps today\'s behaviour (FR-011)', () => {
  it('derives a genuine wikilink with no record exactly as before', () => {
    const noRecord = (l: CustomLinkNode) => l.setWikiSource(null);
    expect(exportAfter('[[Note.md]]\n', noRecord)).toBe('[[Note|Note.md]]\n');
    expect(exportAfter('[[Note]]\n', noRecord)).toBe('[[Note]]\n');
    expect(exportAfter('[[data.json]]\n', noRecord)).toBe('[data.json](data.json)\n');
    expect(exportAfter('[[data.json|My data]]\n', noRecord)).toBe('[My data](data.json)\n');
  });

  it('serialized state without the field loads and exports like a node without a record', () => {
    const { editor, dispose } = createTestEditor();
    editor.update(
      () => {
        importMarkdownToLexicalInEditorState(parseMarkdown('[[data.json]]\n').root);
      },
      { discrete: true },
    );
    const json = JSON.parse(JSON.stringify(editor.getEditorState().toJSON()));
    const strip = (n: { wikiSource?: unknown; children?: unknown[] }): void => {
      delete n.wikiSource;
      (n.children as typeof n[] | undefined)?.forEach(strip);
    };
    strip(json.root);
    const legacy = createTestEditor().editor;
    legacy.setEditorState(legacy.parseEditorState(JSON.stringify(json)));
    expect(stringifyMarkdown(exportLexicalToMdast(legacy))).toBe('[data.json](data.json)\n');
    dispose();
  });

  it('the record survives a serialize / parse of the editor state', () => {
    const { editor, dispose } = createTestEditor();
    editor.update(
      () => {
        importMarkdownToLexicalInEditorState(parseMarkdown('[[data.json#^b1|My data]]\n').root);
      },
      { discrete: true },
    );
    const restored = createTestEditor().editor;
    restored.setEditorState(restored.parseEditorState(JSON.stringify(editor.getEditorState().toJSON())));
    expect(stringifyMarkdown(exportLexicalToMdast(restored))).toBe('[[data.json#^b1|My data]]\n');
    dispose();
  });
});

describe('modes and edge cases', () => {
  it('re-emits a genuine wikilink regardless of wikiLinkPromotion (#951)', () => {
    expect(exportAfter('[[data.json]]\n', undefined, { wikiLinkPromotion: 'off' })).toBe('[[data.json]]\n');
    expect(exportAfter('[[Note.md]]\n', undefined, { wikiLinkPromotion: 'off' })).toBe('[[Note.md]]\n');
  });

  it('leaves an ordinary markdown link alone in both modes', () => {
    expect(exportAfter('[x](data.json)\n')).toBe('[x](data.json)\n');
    expect(exportAfter('[x](data.json)\n', undefined, { wikiLinkPromotion: 'off' })).toBe('[x](data.json)\n');
    expect(exportAfter('[x](notes.md)\n', undefined, { wikiLinkPromotion: 'off' })).toBe('[x](notes.md)\n');
  });

  it('skips the record for a titled link (wikilink syntax has no title slot)', () => {
    const out = exportAfter('[[data.json]]\n', (l) => l.setTitle('a title'));
    expect(out).toBe('[data.json](data.json "a title")\n');
  });

  it.each([
    ['list item', '- [[data.json|x]]\n'],
    ['nested list item', '- a\n  - [[folder/file.csv]]\n'],
    ['blockquote', '> see [[report.pdf#^b1]]\n'],
    ['heading', '# [[Note.md]]\n'],
    ['table cell', '| a | b |\n| --- | --- |\n| [[data.json]] | [[data.json|My data]] |\n'],
  ])('round-trips inside a %s', async (_name, md) => {
    const { output } = await roundTrip(md);
    expect(output).toBe(md);
  });

  it('keeps an explicitly escaped \\![[file]] as text plus a link, distinct from the embed marker', async () => {
    // Not in the fixture corpus: annotate mode inserts sentinel tokens between
    // the text `!` and the link, which defeats the stringifier's `\\!` escape.
    // That is independent of this change and applies to any `\\![[x]]`.
    const { output } = await roundTrip('Text \\![[image.png]] end.\n');
    expect(output).toBe('Text \\![[image.png]] end.\n');
  });

  it('keeps an annotate-mode alias token path working for a recorded alias', async () => {
    // Existing alias-sentinel behaviour is covered in mark-transparency.test.ts;
    // here we only check the plain export of the same shape is unchanged.
    const { output } = await roundTrip('See [[some-page|the quick brown fox]] here.\n');
    expect(output).toBe('See [[some-page|the quick brown fox]] here.\n');
  });
});
