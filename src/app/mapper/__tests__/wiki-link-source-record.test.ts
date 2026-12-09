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

const editText = (value: string) => (l: CustomLinkNode) => {
  const text = l.getFirstChild();
  if ($isTextNode(text)) text.setTextContent(value);
};
const toggleBold = (l: CustomLinkNode) => {
  const text = l.getFirstChild();
  if ($isTextNode(text)) text.toggleFormat('bold');
};

describe('an edited wikilink stays a wikilink (FR-006, ADR-227)', () => {
  it('uses the recorded text when nothing changed', () => {
    expect(exportAfter('[[Note.md]]\n', () => {})).toBe('[[Note.md]]\n');
  });

  it('keeps the .md suffix only if the original target had one', () => {
    expect(exportAfter('[[Note.md]]\n', (l) => l.setURL('Other.md'))).toBe('[[Other.md]]\n');
    expect(exportAfter('[[Note]]\n', (l) => l.setURL('Other.md'))).toBe('[[Other]]\n');
  });

  it('a URL change to another vault file keeps the wikilink form', () => {
    expect(exportAfter('[[data.json]]\n', (l) => l.setURL('other.json'))).toBe('[[other.json]]\n');
  });

  it('a URL change keeps a written alias', () => {
    expect(exportAfter('[[data.json|My data]]\n', (l) => l.setURL('other.json'))).toBe(
      '[[other.json|My data]]\n',
    );
  });

  it('a text edit adds an alias', () => {
    expect(exportAfter('[[data.json]]\n', editText('My data'))).toBe('[[data.json|My data]]\n');
  });

  it('a text edit that restores the target writes no alias', () => {
    expect(exportAfter('[[data.json|My data]]\n', editText('data.json'))).toBe('[[data.json]]\n');
  });

  it('a format change writes the formatting into the alias', () => {
    expect(exportAfter('[[Note]]\n', toggleBold)).toBe('[[Note|**Note**]]\n');
  });

  it('a block id change uses the current block id', () => {
    const out = exportAfter('[[Note.md#^b1]]\n', (l) => l.setBlockId('b2'));
    expect(out).toBe('[[Note.md#^b2]]\n');
  });

  it('the block id survives a text edit', () => {
    expect(exportAfter('[[data.json#^b1]]\n', editText('My data'))).toBe('[[data.json#^b1|My data]]\n');
  });

  it('a link to a prefix: reference stays a wikilink after an edit', () => {
    expect(exportAfter('[[work:a.json]]\n', editText('A'))).toBe('[[work:a.json|A]]\n');
  });

  it('falls back to a markdown link only for an outside URL', () => {
    expect(exportAfter('[[data.json]]\n', (l) => l.setURL('https://example.com/x'))).toBe(
      '[data.json](https://example.com/x)\n',
    );
  });
});

describe('an embed keeps its `!` through every edit (ADR-227)', () => {
  it('survives a text edit', () => {
    expect(exportAfter('![[image.png]]\n', editText('a picture'))).toBe('![[image.png|a picture]]\n');
  });

  it('survives a bold toggle', () => {
    expect(exportAfter('![[image.png]]\n', toggleBold)).toBe('![[image.png|**image.png**]]\n');
  });

  it('survives a URL change to another vault file', () => {
    expect(exportAfter('![[image.png]]\n', (l) => l.setURL('other.png'))).toBe('![[other.png]]\n');
  });

  it('becomes an image, still embedding, when the URL goes outside the vault', () => {
    expect(exportAfter('![[image.png]]\n', (l) => l.setURL('https://example.com/a.png'))).toBe(
      '![image.png](https://example.com/a.png)\n',
    );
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
