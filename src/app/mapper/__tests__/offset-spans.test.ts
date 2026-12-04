/**
 * PROVENANCE — ported from Zusammen (`verveguy/zusammen`) for Liminis #939
 * (SC-002/SC-003 evidence: these assertions carry over case-for-case).
 *
 * Doc comments below are the original author's, kept verbatim so the suite
 * stays diffable against its source. Their `FR-NNN`/`SC-NNN` identifiers and
 * `#NN` issue references name **Zusammen's** spec and issues, not this
 * repository's. "Comment" should be read as "annotation".
 */
/**
 * Parse-time offset decoration (#43's read pathway): each `OffsetSpan`
 * recovered by `importMarkdownToLexicalWithOffsets` must map a raw-markdown
 * character range onto the Lexical `TextNode` whose text is exactly that
 * substring of the source markdown — the offset->node lookup the load-time
 * mark-placement code depends on to wrap an anchor's `targetText` in a live
 * `MarkNode` with no fuzzy matching (FR-003/SC-003).
 */
import { describe, it, expect } from 'vitest';
import { $getNodeByKey } from 'lexical';
import { parseMarkdown } from '../../../markdown/parse';
import { importMarkdownToLexicalInEditorStateWithOffsets, type OffsetSpan } from '../mdastToLexical';
import { createTestEditor } from './roundtrip-test-utils';

/**
 * Import `markdown` and return its recovered OffsetSpans plus the raw text
 * they're relative to. Runs the import inside a `discrete: true` update so
 * the resulting editor state is committed synchronously before this
 * resolves — a plain (non-discrete) `editor.update()` defers its commit to a
 * microtask, which would make an immediate `getEditorState().read()` see the
 * pre-import (empty) state.
 */
function importWithOffsets(markdown: string): Promise<{ spans: OffsetSpan[]; markdown: string; verify: (span: OffsetSpan) => string; nodeTypes: (span: OffsetSpan) => string }> {
  return new Promise((resolve, reject) => {
    const { editor } = createTestEditor((error) => reject(error));
    const parsed = parseMarkdown(markdown);
    let spans: OffsetSpan[] = [];
    editor.update(
      () => {
        spans = importMarkdownToLexicalInEditorStateWithOffsets(parsed.root);
      },
      {
        discrete: true,
        onUpdate: () => {
          const verify = (span: OffsetSpan): string =>
            editor.getEditorState().read(() => $getNodeByKey(span.nodeKey)?.getTextContent() ?? '<missing node>');
          const nodeTypes = (span: OffsetSpan): string =>
            editor.getEditorState().read(() => $getNodeByKey(span.nodeKey)?.getType() ?? '<missing node>');
          resolve({ spans, markdown, verify, nodeTypes });
        },
      },
    );
  });
}

describe('OffsetSpan recovery (#43 read pathway)', () => {
  it('recovers a paragraph leaf span matching the source substring exactly', async () => {
    const { spans, markdown, verify } = await importWithOffsets('A simple paragraph of text.\n');
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(verify(span)).toBe(markdown.slice(span.start, span.end));
    }
  });

  it('recovers a heading leaf span matching the source substring exactly', async () => {
    const { spans, markdown, verify } = await importWithOffsets('## A Heading With Words\n');
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(verify(span)).toBe(markdown.slice(span.start, span.end));
    }
  });

  it('recovers list item leaf spans matching the source substring exactly', async () => {
    const { spans, markdown, verify } = await importWithOffsets('- first item\n- second item\n- third item\n');
    expect(spans.length).toBeGreaterThanOrEqual(3);
    for (const span of spans) {
      expect(verify(span)).toBe(markdown.slice(span.start, span.end));
    }
  });

  it('recovers table cell leaf spans matching the source substring exactly', async () => {
    const { spans, markdown, verify } = await importWithOffsets('| A | B |\n| - | - |\n| one | two |\n');
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(verify(span)).toBe(markdown.slice(span.start, span.end));
    }
  });

  it('recovers a blockquote leaf span matching the source substring exactly', async () => {
    const { spans, markdown, verify } = await importWithOffsets('> a quoted passage\n');
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(verify(span)).toBe(markdown.slice(span.start, span.end));
    }
  });

  it('recovers bold/italic leaf spans excluding their markdown delimiters', async () => {
    const { spans, markdown, verify } = await importWithOffsets('hello **big** and *small* end\n');
    const bigSpan = spans.find((s) => markdown.slice(s.start, s.end) === 'big');
    const smallSpan = spans.find((s) => markdown.slice(s.start, s.end) === 'small');
    expect(bigSpan).toBeDefined();
    expect(smallSpan).toBeDefined();
    expect(verify(bigSpan!)).toBe('big');
    expect(verify(smallSpan!)).toBe('small');
  });

  it('recovers inline code leaf spans', async () => {
    const { spans, markdown, verify } = await importWithOffsets('call `doThing()` now\n');
    const codeSpan = spans.find((s) => markdown.slice(s.start, s.end).includes('doThing'));
    expect(codeSpan).toBeDefined();
    expect(verify(codeSpan!)).toBe(markdown.slice(codeSpan!.start, codeSpan!.end));
  });

  it('returns spans sorted by start offset', async () => {
    const { spans } = await importWithOffsets('one **two** three [four](https://example.com) five\n');
    for (let i = 1; i < spans.length; i++) {
      expect(spans[i].start).toBeGreaterThanOrEqual(spans[i - 1].start);
    }
  });

  it('recovers a heading span after emoji (multi-code-unit characters), matching JS string indexing', async () => {
    const { spans, markdown, verify } = await importWithOffsets('## 🎉 Celebration time 🎉\n');
    const span = spans.find((s) => markdown.slice(s.start, s.end).includes('Celebration time'));
    expect(span).toBeDefined();
    expect(verify(span!)).toBe(markdown.slice(span!.start, span!.end));
  });

  /**
   * Review finding (CodeRabbit). mdast `position` describes the *source* range
   * while `node.value` is the *decoded* text, so a backslash escape or a
   * character reference makes the two widths disagree and every derived offset
   * past it skew. Such a span is dropped rather than recorded, so placement
   * declines instead of wrapping the wrong characters.
   */
  describe('spans whose raw width disagrees with the decoded text are dropped', () => {
    it('drops only the escaped character\'s own span, not its surrounding text (#17)', async () => {
      // Liminis #17: parse.ts's splitEscapedPunctuation now splits a text
      // node at every force-escaped character's boundary (to carry the
      // escape's provenance through to stringify), so "a \* b" arrives here
      // as three sibling text nodes — "a ", the escaped "*", " b" — rather
      // than one "a * b" node. Only the escaped character's own sub-span
      // still has a raw-width/decoded-length mismatch (source "\*" is 2
      // chars, decoded "*" is 1) and gets dropped; the plain runs on either
      // side now have widths that agree with their content and are kept, an
      // improvement over the previous whole-node drop.
      const { spans, markdown, verify } = await importWithOffsets('a \\* b\n');
      expect(spans.length).toBe(2);
      for (const span of spans) {
        expect(verify(span)).toBe(markdown.slice(span.start, span.end));
      }
      const covered = spans.map((s) => markdown.slice(s.start, s.end));
      expect(covered).toEqual(['a ', ' b']);
    });

    it('drops the span for a character reference', async () => {
      const { spans } = await importWithOffsets('a &amp; b\n');
      expect(spans).toEqual([]);
    });

    it('every recorded span has raw width equal to its node text length', async () => {
      const { spans, markdown, verify } = await importWithOffsets(
        'plain text, **bold**, `code`, a \\* escape and an &amp; entity, [link](https://x)\n',
      );
      expect(spans.length).toBeGreaterThan(0);
      for (const span of spans) {
        expect(verify(span)).toBe(markdown.slice(span.start, span.end));
      }
    });
  });

  // #222: block-transclusion embeds get their own span kind, matched by ordinal.
  describe('embed spans (#222)', () => {
    const embedSpans = (spans: OffsetSpan[]): OffsetSpan[] => spans.filter((s) => s.kind === 'embed');

    it('records one embed span per embed, in source order, with ordinals', async () => {
      const { spans } = await importWithOffsets('a ![[f#^one]] b ![[g#^two]] c ![[f#^one]]\n');
      const embeds = embedSpans(spans);
      expect(embeds.map((s) => s.ordinal)).toEqual([0, 1, 2]);
      expect(embeds[0].start).toBeLessThan(embeds[1].start);
      expect(embeds[1].start).toBeLessThan(embeds[2].start);
    });

    it('maps each embed span to a TransclusionNode key', async () => {
      const { spans, nodeTypes } = await importWithOffsets('![[f#^one]]\n');
      const embeds = embedSpans(spans);
      expect(embeds).toHaveLength(1);
      expect(nodeTypes(embeds[0])).toBe('transclusion');
    });

    it('records aliased embeds', async () => {
      const { spans } = await importWithOffsets('x ![[f#^one|Alias]] y ![[g#^two]]\n');
      expect(embedSpans(spans).map((s) => s.ordinal)).toEqual([0, 1]);
    });

    it('records embeds in table cells and list items', async () => {
      const { spans } = await importWithOffsets('| a |\n| - |\n| ![[f#^one]] |\n\n- ![[g#^two]]\n');
      expect(embedSpans(spans).map((s) => s.ordinal)).toEqual([0, 1]);
    });

    it('keeps source-order ordinals when a footnote definition is relocated', async () => {
      const { spans } = await importWithOffsets('![[f#^one]][^1]\n\n[^1]: note ![[g#^two]]\n\n![[h#^three]]\n');
      const embeds = embedSpans(spans);
      expect(embeds.map((s) => s.ordinal)).toEqual([0, 1, 2]);
      expect(embeds.map((s) => s.start)).toEqual([...embeds.map((s) => s.start)].sort((a, b) => a - b));
    });

    it('does not tag text spans', async () => {
      const { spans } = await importWithOffsets('a ![[f#^one]] b\n');
      for (const span of spans.filter((s) => s.kind !== 'embed')) {
        expect(span.ordinal).toBeUndefined();
      }
    });
  });
});
