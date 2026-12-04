import { describe, it, expect } from 'vitest'
import {
  parseMarkdown,
  isParagraph,
  isHeading,
  isList,
  isListItem,
  isBlockquote,
  isCode,
  isThematicBreak,
  isTable,
  isImage,
  isLink,
  isHtml,
  isText,
  isStrong,
  isEmphasis,
  isInlineCode,
  isDelete,
} from '../parse'
import { stringifyMarkdown } from '../stringify'
import { BLOCK_ANCHOR_POSITION_CASES } from './blockAnchorCases'

describe('parseMarkdown', () => {
  describe('basic parsing', () => {
    it('should parse simple paragraph', () => {
      const result = parseMarkdown('Hello, world!')
      expect(result.root.type).toBe('root')
      expect(result.root.children).toHaveLength(1)
      expect(result.root.children[0].type).toBe('paragraph')
    })

    it('should parse headings at all levels', () => {
      const markdown = `# H1
## H2
### H3
#### H4
##### H5
###### H6`
      const result = parseMarkdown(markdown)
      const headings = result.root.children.filter(c => c.type === 'heading') as any[]
      expect(headings).toHaveLength(6)
      expect(headings.map(h => h.depth)).toEqual([1, 2, 3, 4, 5, 6])
    })

    it('should parse unordered lists', () => {
      const markdown = `- Item 1
- Item 2
- Item 3`
      const result = parseMarkdown(markdown)
      expect(result.root.children).toHaveLength(1)
      const list = result.root.children[0] as any
      expect(list.type).toBe('list')
      expect(list.ordered).toBe(false)
      expect(list.children).toHaveLength(3)
    })

    it('should parse ordered lists', () => {
      const markdown = `1. First
2. Second
3. Third`
      const result = parseMarkdown(markdown)
      const list = result.root.children[0] as any
      expect(list.type).toBe('list')
      expect(list.ordered).toBe(true)
    })

    it('should parse code blocks', () => {
      const markdown = '```javascript\nconsole.log("hello")\n```'
      const result = parseMarkdown(markdown)
      const code = result.root.children[0] as any
      expect(code.type).toBe('code')
      expect(code.lang).toBe('javascript')
      expect(code.value).toBe('console.log("hello")')
    })

    it('should parse blockquotes', () => {
      const markdown = '> This is a quote'
      const result = parseMarkdown(markdown)
      expect(result.root.children[0].type).toBe('blockquote')
    })

    it('should parse thematic breaks', () => {
      const markdown = '---'
      const result = parseMarkdown(markdown)
      expect(result.root.children[0].type).toBe('thematicBreak')
    })
  })

  describe('GFM extensions', () => {
    it('should parse task lists in unordered lists', () => {
      const markdown = `- [ ] Unchecked
- [x] Checked`
      const result = parseMarkdown(markdown)
      const list = result.root.children[0] as any
      expect(list.children[0].checked).toBe(false)
      expect(list.children[1].checked).toBe(true)
    })

    it('should parse task lists in ordered lists', () => {
      const markdown = `1. [ ] Unchecked ordered
2. [x] Checked ordered`
      const result = parseMarkdown(markdown)
      const list = result.root.children[0] as any
      expect(list.ordered).toBe(true)
      expect(list.children[0].checked).toBe(false)
      expect(list.children[1].checked).toBe(true)
    })

    it('should parse tables', () => {
      const markdown = `| Header 1 | Header 2 |
| --- | --- |
| Cell 1 | Cell 2 |`
      const result = parseMarkdown(markdown)
      expect(result.root.children[0].type).toBe('table')
    })

    it('should parse strikethrough', () => {
      const markdown = '~~deleted~~'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      expect(paragraph.children[0].type).toBe('delete')
    })

    it('should parse autolinks', () => {
      const markdown = 'Visit https://example.com for more'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      const link = paragraph.children.find((c: any) => c.type === 'link')
      expect(link).toBeDefined()
      expect(link.url).toBe('https://example.com')
    })
  })

  describe('wiki-links', () => {
    it('should parse basic wiki-link', () => {
      const markdown = '[[my-note]]'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      expect(paragraph.children[0].type).toBe('wikiLink')
      expect(paragraph.children[0].value).toBe('my-note')
    })

    it('should parse wiki-link with alias', () => {
      const markdown = '[[my-note|Display Text]]'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      const wikiLink = paragraph.children[0]
      expect(wikiLink.type).toBe('wikiLink')
      expect(wikiLink.value).toBe('my-note')
      expect(wikiLink.data.alias).toBe('Display Text')
    })

    it('should parse wiki-link with empty alias', () => {
      const markdown = '[[my-note|]]'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      const wikiLink = paragraph.children[0]
      expect(wikiLink.type).toBe('wikiLink')
      expect(wikiLink.data._emptyAlias).toBe(true)
      expect(wikiLink.data.alias).toBe('')
    })

    it('should parse multiple wiki-links in paragraph', () => {
      const markdown = 'See [[note-a]] and [[note-b|B Note]]'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      const wikiLinks = paragraph.children.filter((c: any) => c.type === 'wikiLink')
      expect(wikiLinks).toHaveLength(2)
    })
  })

  describe('block-scoped links and transclusion (#119)', () => {
    it('parses a block-scoped link as a wikiLink carrying data.blockId', () => {
      const result = parseMarkdown('[[notes.md#^01ABC]]')
      const paragraph = result.root.children[0] as any
      const link = paragraph.children[0]
      expect(link.type).toBe('wikiLink')
      expect(link.value).toBe('notes.md')
      expect(link.data.blockId).toBe('01ABC')
    })

    it('does not set blockId for an ordinary heading anchor', () => {
      const result = parseMarkdown('[[notes.md#some-heading]]')
      const paragraph = result.root.children[0] as any
      const link = paragraph.children[0]
      expect(link.type).toBe('wikiLink')
      expect(link.value).toBe('notes.md#some-heading')
      expect(link.data.blockId ?? null).toBe(null)
    })

    it('retypes a transclusion embed to wikiEmbed', () => {
      const result = parseMarkdown('![[notes.md#^01ABC]]')
      const paragraph = result.root.children[0] as any
      expect(paragraph.children).toHaveLength(1)
      const embed = paragraph.children[0]
      expect(embed.type).toBe('wikiEmbed')
      expect(embed.value).toBe('notes.md')
      expect(embed.data.blockId).toBe('01ABC')
    })

    it('carries an alias on a transclusion embed', () => {
      const result = parseMarkdown('![[notes.md#^01ABC|Display]]')
      const paragraph = result.root.children[0] as any
      const embed = paragraph.children[0]
      expect(embed.type).toBe('wikiEmbed')
      expect(embed.data.alias).toBe('Display')
    })

    it('preserves surrounding text around an embed', () => {
      const result = parseMarkdown('before ![[notes.md#^01ABC]] after')
      const paragraph = result.root.children[0] as any
      expect(paragraph.children.map((c: any) => c.type)).toEqual(['text', 'wikiEmbed', 'text'])
      expect(paragraph.children[0].value).toBe('before ')
      expect(paragraph.children[2].value).toBe(' after')
    })

    it('does not embed a whole-file transclusion with no #^id, but records the marker (FR-013, #227)', () => {
      const result = parseMarkdown('![[notes.md]]')
      const paragraph = result.root.children[0] as any
      // Not a wikiEmbed, and no literal `!` text node: a single wikiLink
      // carrying `data._embed`.
      expect(paragraph.children.map((c: any) => c.type)).toEqual(['wikiLink'])
      expect(paragraph.children[0].value).toBe('notes.md')
      expect(paragraph.children[0].data._embed).toBe(true)
    })

    it('keeps surrounding text when recording the embed marker on a no-blockId link (#227)', () => {
      const result = parseMarkdown('Text ![[image.png]] end.')
      const paragraph = result.root.children[0] as any
      expect(paragraph.children.map((c: any) => c.type)).toEqual(['text', 'wikiLink', 'text'])
      expect(paragraph.children[0].value).toBe('Text ')
      expect(paragraph.children[1].data._embed).toBe(true)
    })

    it('does not set _embed on an escaped \\![[file]] (#227)', () => {
      const result = parseMarkdown('\\![[notes.md]]')
      const paragraph = result.root.children[0] as any
      expect(paragraph.children.map((c: any) => c.type)).toEqual(['text', 'wikiLink'])
      expect(paragraph.children[0].value).toBe('!')
      expect(paragraph.children[1].data._embed).toBeUndefined()
    })

    it('leaves an explicitly escaped ! before a wiki-link alone', () => {
      const result = parseMarkdown('\\![[notes.md#^01ABC]]')
      const paragraph = result.root.children[0] as any
      expect(paragraph.children.map((c: any) => c.type)).toEqual(['text', 'wikiLink'])
      expect(paragraph.children[0].value).toBe('!')
      // Explicitly escaped: stays a plain block-scoped link, not an embed.
      expect(paragraph.children[1].data.blockId).toBe('01ABC')
    })

    it('treats an even run of backslashes as not escaping the ! (CommonMark parity)', () => {
      // Two backslashes pair off into one literal `\`, so the `!` is NOT
      // escaped and this is still an embed — unlike the single-backslash
      // case above.
      const result = parseMarkdown('\\\\![[notes.md#^01ABC]]')
      const paragraph = result.root.children[0] as any
      const last = paragraph.children[paragraph.children.length - 1]
      expect(last.type).toBe('wikiEmbed')
      expect(last.data.blockId).toBe('01ABC')
      const precedingText = paragraph.children.slice(0, -1).map((c: any) => c.value ?? '').join('')
      expect(precedingText).toBe('\\')
      expect(precedingText).not.toContain('\u{E005}')
    })

    it('treats an odd run of backslashes (3) as escaping the ! (CommonMark parity)', () => {
      const result = parseMarkdown('\\\\\\![[notes.md#^01ABC]]')
      const paragraph = result.root.children[0] as any
      const last = paragraph.children[paragraph.children.length - 1]
      expect(last.type).toBe('wikiLink')
      expect(last.data.blockId).toBe('01ABC')
      const precedingText = paragraph.children.slice(0, -1).map((c: any) => c.value ?? '').join('')
      expect(precedingText).toBe('\\!')
    })

    it('parses multiple embeds and links in one paragraph', () => {
      const result = parseMarkdown('a [[b]] c ![[d#^e]] f [[g|h]] end')
      const paragraph = result.root.children[0] as any
      const types = paragraph.children.map((c: any) => c.type)
      expect(types).toEqual(['text', 'wikiLink', 'text', 'wikiEmbed', 'text', 'wikiLink', 'text'])
    })

    it('parses an embed inside a table cell', () => {
      const result = parseMarkdown('| a | ![[foo#^bar]] |\n| --- | --- |\n| 1 | 2 |')
      const table = result.root.children[0] as any
      const cell = table.children[0].children[1]
      expect(cell.children[0].type).toBe('wikiEmbed')
      expect(cell.children[0].value).toBe('foo')
      expect(cell.children[0].data.blockId).toBe('bar')
    })

    it('never leaks the embed-marker sentinel into text content', () => {
      // A malformed/unclosed wiki-link after the substituted `!` falls back
      // to plain text — the sentinel must be restored to a literal `!`.
      const result = parseMarkdown('![[unterminated')
      const paragraph = result.root.children[0] as any
      const text = paragraph.children.map((c: any) => c.value ?? '').join('')
      expect(text).not.toContain('\u{E005}')
      expect(text).toBe('![[unterminated')
    })

    it('never leaks the embed-marker sentinel into an inline code span', () => {
      // Inside a code span the wiki-link tokenizer never runs at all (the
      // content is verbatim), so there is no wikiLink node for
      // resolveWikiEmbeds's leftover-sentinel sweep to clean up around, and
      // that sweep doesn't walk into inlineCode's `value` anyway — the
      // substitution must not fire here in the first place.
      const result = parseMarkdown('Use `![[file#^id]]` syntax.')
      const paragraph = result.root.children[0] as any
      const codeNode = paragraph.children.find((c: any) => c.type === 'inlineCode')
      expect(codeNode.value).toBe('![[file#^id]]')
      expect(codeNode.value).not.toContain('\u{E005}')
    })

    it('never leaks the embed-marker sentinel into a fenced code block', () => {
      const result = parseMarkdown('```\n![[file#^id]]\n```')
      const codeNode = result.root.children[0] as any
      expect(codeNode.type).toBe('code')
      expect(codeNode.value).toBe('![[file#^id]]')
      expect(codeNode.value).not.toContain('\u{E005}')
    })
  })

  describe('wiki-links in tables', () => {
    it('should parse wiki-link with alias inside table cell', () => {
      const markdown = '| Header |\n| - |\n| [[page|alias]] |'
      const result = parseMarkdown(markdown)

      expect(result.root.children[0].type).toBe('table')
      const table = result.root.children[0] as any
      expect(table.children).toHaveLength(2) // header + data row

      const dataRow = table.children[1]
      expect(dataRow.children).toHaveLength(1) // 1 cell

      const cell = dataRow.children[0]
      expect(cell.children[0].type).toBe('wikiLink')
      expect(cell.children[0].value).toBe('page')
      expect(cell.children[0].data.alias).toBe('alias')
    })

    it('should parse multiple wiki-links with aliases in same cell', () => {
      const markdown = '| Links |\n| - |\n| [[a|A]], [[b|B]] |'
      const result = parseMarkdown(markdown)

      const table = result.root.children[0] as any
      const cell = table.children[1].children[0]

      const wikiLinks = cell.children.filter((c: any) => c.type === 'wikiLink')
      expect(wikiLinks).toHaveLength(2)
      expect(wikiLinks[0].value).toBe('a')
      expect(wikiLinks[0].data.alias).toBe('A')
      expect(wikiLinks[1].value).toBe('b')
      expect(wikiLinks[1].data.alias).toBe('B')
    })

    it('should parse wiki-link without alias in table (no regression)', () => {
      const markdown = '| Link |\n| - |\n| [[page]] |'
      const result = parseMarkdown(markdown)

      const table = result.root.children[0] as any
      const cell = table.children[1].children[0]
      expect(cell.children[0].type).toBe('wikiLink')
      expect(cell.children[0].value).toBe('page')
      // Note: mdast-util-wiki-link sets alias to target value when no explicit alias
      expect(cell.children[0].data.alias).toBe('page')
    })

    it('should parse mixed content in table cell (text + wiki-link)', () => {
      const markdown = '| Content |\n| - |\n| See [[page|link]] for details |'
      const result = parseMarkdown(markdown)

      const table = result.root.children[0] as any
      const cell = table.children[1].children[0]

      // Should have text, wiki-link, and more text
      const wikiLink = cell.children.find((c: any) => c.type === 'wikiLink')
      expect(wikiLink).toBeDefined()
      expect(wikiLink.value).toBe('page')
      expect(wikiLink.data.alias).toBe('link')

      const textNodes = cell.children.filter((c: any) => c.type === 'text')
      expect(textNodes.length).toBeGreaterThanOrEqual(1)
    })

    it('should parse wiki-link in table header row', () => {
      const markdown = '| [[page|Header Link]] |\n| - |\n| Data |'
      const result = parseMarkdown(markdown)

      const table = result.root.children[0] as any
      const headerRow = table.children[0]
      const headerCell = headerRow.children[0]

      expect(headerCell.children[0].type).toBe('wikiLink')
      expect(headerCell.children[0].value).toBe('page')
      expect(headerCell.children[0].data.alias).toBe('Header Link')
    })

    it('should round-trip wiki-links in tables', () => {
      const markdown = '| Col |\n| - |\n| [[page|alias]] |'
      const parsed = parseMarkdown(markdown)
      const stringified = stringifyMarkdown(parsed.root)
      const reparsed = parseMarkdown(stringified)

      const cell = (reparsed.root.children[0] as any).children[1].children[0]
      expect(cell.children[0].type).toBe('wikiLink')
      expect(cell.children[0].value).toBe('page')
      expect(cell.children[0].data.alias).toBe('alias')
    })

    it('should parse complex table from issue description', () => {
      const markdown = `| Time | Meeting |
| - | - |
| 10:05 am | [[meeting-note|Meeting Title]] — [[people/person|Person Name]] |`

      const result = parseMarkdown(markdown)
      const table = result.root.children[0] as any

      // Verify correct structure: 2 columns
      expect(table.children[0].children).toHaveLength(2) // header row: 2 cells
      expect(table.children[1].children).toHaveLength(2) // data row: 2 cells

      // Verify wiki-links in second cell
      const meetingCell = table.children[1].children[1]
      const wikiLinks = meetingCell.children.filter((c: any) => c.type === 'wikiLink')
      expect(wikiLinks).toHaveLength(2)
      expect(wikiLinks[0].value).toBe('meeting-note')
      expect(wikiLinks[0].data.alias).toBe('Meeting Title')
      expect(wikiLinks[1].value).toBe('people/person')
      expect(wikiLinks[1].data.alias).toBe('Person Name')
    })

    it('should parse full meeting table from issue #347', () => {
      // This is the exact markdown from the issue description
      const markdown = `| Time | Meeting | Key Outcome |
| - | - | - |
| 10:05 am | [[2026-03-05-gareth-jones|JARVIS/Tyto Architecture Sync — Gareth Jones]] (25m) — [[people/michelangelo-capraro|Michelangelo Capraro]], [[people/gareth-jones|Gareth Jones]] | Multi-agent domain boundary research collaboration initiated. |
| 10:35 am | [[2026-03-05-agentic-accelerator-leads|Agentic Acceleration - Leads check-in]] (25m) — [[people/ritesh-bansal|Ritesh Bansal]], [[people/carl-white|Carl White]] | All Hands reception confirmed positive. |`

      const result = parseMarkdown(markdown)
      const table = result.root.children[0] as any

      // Verify correct structure: 3 columns, not broken by wiki-link pipes
      expect(table.children[0].children).toHaveLength(3) // header row: 3 cells
      expect(table.children[1].children).toHaveLength(3) // data row 1: 3 cells
      expect(table.children[2].children).toHaveLength(3) // data row 2: 3 cells

      // Verify wiki-links in first data row (Meeting column)
      const row1MeetingCell = table.children[1].children[1]
      const row1WikiLinks = row1MeetingCell.children.filter((c: any) => c.type === 'wikiLink')
      expect(row1WikiLinks).toHaveLength(3)
      expect(row1WikiLinks[0].value).toBe('2026-03-05-gareth-jones')
      expect(row1WikiLinks[0].data.alias).toBe('JARVIS/Tyto Architecture Sync — Gareth Jones')
      expect(row1WikiLinks[1].value).toBe('people/michelangelo-capraro')
      expect(row1WikiLinks[2].value).toBe('people/gareth-jones')

      // Verify wiki-links in second data row (3 wiki-links)
      const row2MeetingCell = table.children[2].children[1]
      const row2WikiLinks = row2MeetingCell.children.filter((c: any) => c.type === 'wikiLink')
      expect(row2WikiLinks).toHaveLength(3)
      expect(row2WikiLinks[0].value).toBe('2026-03-05-agentic-accelerator-leads')
      expect(row2WikiLinks[0].data.alias).toBe('Agentic Acceleration - Leads check-in')
      expect(row2WikiLinks[1].value).toBe('people/ritesh-bansal')
      expect(row2WikiLinks[2].value).toBe('people/carl-white')
    })

    it('should round-trip full meeting table preserving wiki-link aliases', () => {
      const markdown = `| Time | Meeting |
| - | - |
| 10:05 am | [[meeting-note|Meeting Title]] — [[people/person|Person Name]] |`

      const parsed = parseMarkdown(markdown)
      const stringified = stringifyMarkdown(parsed.root)
      const reparsed = parseMarkdown(stringified)

      const table = reparsed.root.children[0] as any
      expect(table.children[0].children).toHaveLength(2) // Still 2 columns
      expect(table.children[1].children).toHaveLength(2)

      const meetingCell = table.children[1].children[1]
      const wikiLinks = meetingCell.children.filter((c: any) => c.type === 'wikiLink')
      expect(wikiLinks).toHaveLength(2)
      expect(wikiLinks[0].value).toBe('meeting-note')
      expect(wikiLinks[0].data.alias).toBe('Meeting Title')
      expect(wikiLinks[1].value).toBe('people/person')
      expect(wikiLinks[1].data.alias).toBe('Person Name')
    })
  })

  describe('frontmatter', () => {
    it('should parse YAML frontmatter', () => {
      const markdown = `---
title: My Note
tags: [test, sample]
---

Content here`
      const result = parseMarkdown(markdown)
      expect(result.root.children[0].type).toBe('yaml')
      const yaml = result.root.children[0] as any
      expect(yaml.value).toContain('title: My Note')
    })
  })

  describe('math', () => {
    it('should parse inline math', () => {
      const markdown = 'The equation $E = mc^2$ is famous.'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      const inlineMath = paragraph.children.find((c: any) => c.type === 'inlineMath')
      expect(inlineMath).toBeDefined()
      expect(inlineMath.value).toBe('E = mc^2')
    })

    it('should parse block math', () => {
      const markdown = `$$
\\sum_{i=1}^{n} x_i
$$`
      const result = parseMarkdown(markdown)
      const math = result.root.children[0] as any
      expect(math.type).toBe('math')
    })
  })

  describe('emphasis markers', () => {
    it('should annotate emphasis with asterisk marker', () => {
      const markdown = '*emphasized*'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      expect(paragraph.children[0].type).toBe('emphasis')
      expect(paragraph.children[0].data._emphasisMarker).toBe('*')
    })

    it('should annotate emphasis with underscore marker', () => {
      const markdown = '_emphasized_'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      expect(paragraph.children[0].type).toBe('emphasis')
      expect(paragraph.children[0].data._emphasisMarker).toBe('_')
    })

    it('should annotate strong with asterisk marker', () => {
      const markdown = '**strong**'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      expect(paragraph.children[0].type).toBe('strong')
      expect(paragraph.children[0].data._strongMarker).toBe('*')
    })

    it('should annotate strong with underscore marker', () => {
      const markdown = '__strong__'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      expect(paragraph.children[0].type).toBe('strong')
      expect(paragraph.children[0].data._strongMarker).toBe('_')
    })
  })

  describe('escaped punctuation provenance (#17)', () => {
    function textChildren(markdown: string): any[] {
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      return paragraph.children
    }

    it.each([
      ['*', 'backslash\\*star'],
      ['_', 'backslash\\_underscore'],
      ['`', 'backslash\\`tick'],
      ['[', 'backslash\\[bracket'],
      [']', 'backslash\\]bracket'],
      ['#', 'backslash\\#hash'],
      ['\\', 'backslash\\\\slash'],
    ])('flags an escaped %s as force-escaped', (char, markdown) => {
      const children = textChildren(markdown)
      const flagged = children.find((c) => c.data?._forceEscape === true)
      expect(flagged).toBeDefined()
      expect(flagged.value).toBe(char)
      // The run before the escaped char and the run after it should still
      // be present as plain text, and concatenating everything reproduces
      // the fully-decoded value.
      expect(children.map((c) => c.value).join('')).toBe(
        markdown.replace(/\\(.)/, '$1')
      )
    })

    it('does not flag a genuinely unescaped underscore', () => {
      const children = textChildren('mac_onboarding.sh')
      expect(children).toHaveLength(1)
      expect(children[0].data?._forceEscape).toBeUndefined()
      expect(children[0].value).toBe('mac_onboarding.sh')
    })

    it('does not flag a mid-sentence # (no escape present)', () => {
      const children = textChildren('a # b')
      expect(children).toHaveLength(1)
      expect(children[0].data?._forceEscape).toBeUndefined()
    })

    it('handles an escaped backslash followed by a bare underscore (\\\\_)', () => {
      // \\_ : an escaped backslash, then a plain, non-escaped underscore
      const children = textChildren('a \\\\_ b')
      const flagged = children.filter((c) => c.data?._forceEscape === true)
      expect(flagged).toHaveLength(1)
      expect(flagged[0].value).toBe('\\')
      expect(children.map((c) => c.value).join('')).toBe('a \\_ b')
    })

    it('bails out safely on a text node containing a character reference', () => {
      // &amp; decodes to '&', which desyncs the source-span replay from
      // node.value for the whole merged text node (fromMarkdown merges the
      // entity reference and surrounding literal text, including the
      // escaped asterisk, into a single text node) — so this conservatively
      // leaves the whole run unsplit rather than risk a wrong split. No
      // crash, no false flag; the pre-existing defect for this narrow
      // combination is unchanged (see splitTextNodeEscapes doc comment).
      const markdown = 'a &amp; b \\* c'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      expect(() => paragraph.children).not.toThrow()
      expect(paragraph.children).toHaveLength(1)
      expect(paragraph.children[0].value).toBe('a & b * c')
      expect(paragraph.children[0].data?._forceEscape).toBeUndefined()
    })

    it('still protects an escaped char when a character reference is in a separate text node', () => {
      // Here the entity reference and the escaped asterisk are split across
      // sibling text nodes by the emphasis span between them, so each is
      // decoded independently and the asterisk's escape is preserved.
      const markdown = 'a &amp; b *em* \\* c'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      const allText = paragraph.children.filter((c: any) => c.type === 'text')
      const flagged = allText.filter((c: any) => c.data?._forceEscape === true)
      expect(flagged).toHaveLength(1)
      expect(flagged[0].value).toBe('*')
    })

    it('leaves emphasis/strong marker annotation untouched alongside a split run', () => {
      const markdown = '*em \\_x\\_ text*'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      const emphasis = paragraph.children[0]
      expect(emphasis.type).toBe('emphasis')
      expect(emphasis.data._emphasisMarker).toBe('*')
      const flagged = emphasis.children.filter((c: any) => c.data?._forceEscape === true)
      expect(flagged).toHaveLength(2)
      expect(flagged.map((c: any) => c.value)).toEqual(['_', '_'])
    })

    it('computes accurate line/column positions for split nodes across a line break', () => {
      // Regression test (Copilot review, PR #29): split nodes previously
      // copied the original node's *start* line/column onto every sibling's
      // *end* position too, so a node split after an embedded newline got a
      // wrong (too-early) end position.
      const markdown = 'line one \\* still\nline two'
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      const children = paragraph.children as any[]
      expect(children.map((c) => c.value)).toEqual(['line one ', '*', ' still\nline two'])

      const [before, star, after] = children
      expect(before.position.start).toEqual({ line: 1, column: 1, offset: 0 })
      expect(before.position.end).toEqual({ line: 1, column: 10, offset: 9 })
      expect(star.position.start).toEqual({ line: 1, column: 10, offset: 9 })
      expect(star.position.end).toEqual({ line: 1, column: 12, offset: 11 })
      // The trailing run crosses the embedded newline, so its end position
      // must land on line 2, not stay pinned to line 1.
      expect(after.position.start).toEqual({ line: 1, column: 12, offset: 11 });
      expect(after.position.end.line).toBe(2)
      expect(after.position.end.column).toBe(9)
    })
  })

  describe('block anchor badges (#122)', () => {
    const ULID = '01M00VDX0S4JHMDNA7F776Y8R8'

    function paragraphChildren(markdown: string): any[] {
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      return paragraph.children
    }

    it('splits a bare ^ULID at the end of a line into a blockAnchor node', () => {
      const children = paragraphChildren(`Draft the boundary doc ^${ULID}`)
      expect(children.map((c) => c.type)).toEqual(['text', 'blockAnchor'])
      expect(children[1].id).toBe(ULID)
      expect(children[0].value).toBe('Draft the boundary doc ')
    })

    it('renders multiple independent anchors within one paragraph, one per line (#126: moved to line end, was mid-line)', () => {
      // #122's original intent: multiple anchors within one *paragraph* —
      // never multiple ids on one line. Each ULID now sits at its own
      // line's end (mirrors the rewritten multiple-anchors.md fixture),
      // since a mid-line ULID can never be resolved and stopped badging
      // under #126's universal position rule.
      const ULID2 = '01M00VDX0S4JHMDNA7F776Y8R9'
      const children = paragraphChildren(`first line ^${ULID}\nsecond line ^${ULID2}`)
      const anchors = children.filter((c) => c.type === 'blockAnchor')
      expect(anchors).toHaveLength(2)
      expect(anchors.map((a) => a.id)).toEqual([ULID, ULID2])
    })

    it('does not badge two ULIDs mid-line in the same paragraph (#126: the original, now-rejected shape)', () => {
      // The true #122 shape this rewrites: each id followed by more prose
      // on the same line. Preserved here explicitly so the closed gap is
      // documented rather than silently dropped from coverage.
      const ULID2 = '01M00VDX0S4JHMDNA7F776Y8R9'
      const children = paragraphChildren(`first ^${ULID} and second ^${ULID2}, with more after`)
      expect(children.every((c) => c.type === 'text')).toBe(true)
    })

    it('matches an anchor after a link, one space before the caret, at line end (#126: was zero-space adjacency mid-shape)', () => {
      // #122's original intent: an anchor immediately following a wikiLink
      // sibling (sibling-boundary handling). Zero-space adjacency can never
      // satisfy the universal position rule at any line position — a space
      // before the caret is required, not just end-of-line placement — so
      // this keeps the sibling-boundary text-node-splitting machinery under
      // test via the one-space variant. See the fixture rewrite for the
      // rationale in full.
      const children = paragraphChildren(`[[notes]] ^${ULID}`)
      expect(children[0].type).toBe('wikiLink')
      const anchor = children.find((c) => c.type === 'blockAnchor')
      expect(anchor).toBeDefined()
      expect(anchor.id).toBe(ULID)
    })

    it('does not badge an anchor immediately after a link with zero preceding space (#126)', () => {
      // The true zero-gap shape #122 originally tested. It correctly never
      // resolves under the universal position rule, at any position on the
      // line — recorded explicitly rather than silently absorbed into
      // "well, it's just plain text now".
      const children = paragraphChildren(`[[notes]]^${ULID}`)
      expect(children.some((c) => c.type === 'blockAnchor')).toBe(false)
    })

    it('matches an anchor after emphasis, one space before the caret, at line end (#126: was zero-space adjacency mid-shape)', () => {
      // #122's original intent: an anchor immediately following an
      // emphasis/strong sibling (same sibling-boundary category as the
      // wikiLink case above). See that test's comment for the rationale.
      const result = parseMarkdown(`*text* ^${ULID}`)
      const paragraph = result.root.children[0] as any
      expect(paragraph.children[0].type).toBe('emphasis')
      const anchor = paragraph.children.find((c: any) => c.type === 'blockAnchor')
      expect(anchor).toBeDefined()
      expect(anchor.id).toBe(ULID)
    })

    it('does not badge an anchor immediately after emphasis with zero preceding space (#126)', () => {
      const result = parseMarkdown(`*text*^${ULID}`)
      const paragraph = result.root.children[0] as any
      expect(paragraph.children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
    })

    it('does not badge a ULID mid-line, even alone with no other anchors (#126 Independent Test)', () => {
      const children = paragraphChildren(
        `The decision was recorded here ^${ULID} and continues.`,
      )
      expect(children.every((c) => c.type === 'text')).toBe(true)
    })

    it('leaves a caret inside an inline code span as literal text', () => {
      const children = paragraphChildren(`\`^${ULID}\``)
      expect(children).toHaveLength(1)
      expect(children[0].type).toBe('inlineCode')
      expect(children[0].value).toBe(`^${ULID}`)
    })

    it('leaves a caret inside a fenced code block as literal text', () => {
      const result = parseMarkdown('```\n^' + ULID + '\n```')
      const code = result.root.children[0] as any
      expect(code.type).toBe('code')
      expect(code.value).toBe(`^${ULID}`)
    })

    it('badges a 25-character run even though it is one character short of a ULID (#124)', () => {
      const children = paragraphChildren('^01M00VDX0S4JHMDNA7F776Y8R') // 25 chars
      expect(children).toHaveLength(1)
      expect(children[0].type).toBe('blockAnchor')
      expect(children[0].id).toBe('01M00VDX0S4JHMDNA7F776Y8R')
    })

    it('badges the full run when a ULID-shaped id is followed by more of the same charset (widened charset, no truncation) (#124)', () => {
      const children = paragraphChildren(`^${ULID}EXTRA`)
      expect(children).toHaveLength(1)
      expect(children[0].type).toBe('blockAnchor')
      expect(children[0].id).toBe(`${ULID}EXTRA`)
    })

    it('does not badge a backslash-escaped caret immediately before a ULID-shaped run', () => {
      // `decoded` resolves `\^` to a plain `^` before matching, so without
      // consulting `replayDecodeEscapes`'s per-offset `escaped` flag the
      // matcher can't tell this apart from a genuine anchor — but a badge
      // here would defeat the escape the author deliberately wrote.
      const children = paragraphChildren(`escaped \\^${ULID} stays literal`)
      expect(children.every((c) => c.type === 'text')).toBe(true)
    })

    it('round-trips byte-identical through parse -> stringify', () => {
      const markdown = `- [ ] @me Draft the boundary doc by 2026-09-15 ^${ULID}\n`
      const result = parseMarkdown(markdown)
      const output = stringifyMarkdown(result.root)
      expect(output).toBe(markdown)
    })
  })

  describe('block anchor badges - widened id forms (#124)', () => {
    function paragraphChildren(markdown: string): any[] {
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      return paragraph.children
    }

    it.each([
      ['raw-decimal snowflake', '1867432905318744064'],
      ['NanoID-shaped (underscore/hyphen)', 'V1StGXR8_Z5jdHi6B-myT'],
      ['mixed-case base62', '2Xq9vBc1aZk'],
      ['UUID-shaped (hyphens)', '018f3a2c-1234-7abc-9def-0123456789ab'],
      ['short alphanumeric', 'a1b2c3'],
    ])('badges a %s id at end of line, preceded by whitespace (FR-001/SC-001)', (_label, id) => {
      const children = paragraphChildren(`A block. ^${id}`)
      expect(children.map((c) => c.type)).toEqual(['text', 'blockAnchor'])
      expect(children[1].id).toBe(id)
    })

    it('badges a bare short numeric run at line end preceded by whitespace — an accepted, rare false positive, not a bug (spec Edge Cases)', () => {
      const children = paragraphChildren('The answer is ^100')
      expect(children.map((c) => c.type)).toEqual(['text', 'blockAnchor'])
      expect(children[1].id).toBe('100')
    })

    it.each(BLOCK_ANCHOR_POSITION_CASES)(
      'agrees with the resolver position rule (shouldBadge=$shouldBadge): $note ($markdown) (SC-005/#126 FR-005)',
      ({ markdown, shouldBadge }) => {
        const children = paragraphChildren(markdown)
        const hasAnchor = children.some((c) => c.type === 'blockAnchor')
        expect(hasAnchor).toBe(shouldBadge)
      },
    )

    it('leaves a wider-charset id inside an inline code span as literal text (FR-005)', () => {
      const children = paragraphChildren('`^a1b2c3-snowflake_id`')
      expect(children).toHaveLength(1)
      expect(children[0].type).toBe('inlineCode')
      expect(children[0].value).toBe('^a1b2c3-snowflake_id')
    })

    it('leaves a wider-charset id inside a fenced code block as literal text (FR-005)', () => {
      const result = parseMarkdown('```\n^a1b2c3-snowflake_id\n```')
      const code = result.root.children[0] as any
      expect(code.type).toBe('code')
      expect(code.value).toBe('^a1b2c3-snowflake_id')
    })

    it('leaves a wider-charset id inside inline math as literal text (FR-005)', () => {
      const result = parseMarkdown('The value $x^{a1b2c3}$ stays literal.')
      const paragraph = result.root.children[0] as any
      const inlineMath = paragraph.children.find((c: any) => c.type === 'inlineMath')
      expect(inlineMath).toBeDefined()
      expect(inlineMath.value).toBe('x^{a1b2c3}')
      expect(paragraph.children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
    })

    it.each([
      ['A block ^abc\\#def', 'a delimiter mid-id, more text after'],
      ['A block ^abc\\]   ', 'a delimiter mid-id, only trailing whitespace after'],
      ['A block ^abc\\#', 'a delimiter as the final character of the line'],
    ])(
      'does not badge an id containing a backslash-escaped delimiter (%s: %s) — review finding: confirmed no badge/resolver disagreement',
      (markdown) => {
        // A `\#`/`\]` inside an id decodes to a literal `#`/`]`, which
        // WIDE_ID_CHAR excludes, so the capture truncates before that point.
        // Verified (not just asserted) that this never diverges from what a
        // raw-text match would decide: whatever follows the truncation is
        // identical, non-whitespace content either way, so the end-of-line
        // right-boundary check rejects the match under both models alike —
        // see the comment above `findBlockAnchorMatches`'s id-capture loop.
        const children = paragraphChildren(markdown)
        expect(children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
      },
    )

    it('preserves a backslash-escaped delimiter inside an id that does badge, so it round-trips byte-identically (review finding)', () => {
      // Unlike `\#`/`\]` (excluded from WIDE_ID_CHAR, so they truncate the
      // capture — see the test above), an escaped backtick decodes to a
      // plain backtick, which IS a valid id character, so the capture
      // reaches end of line and the run badges. The `id` must therefore be
      // captured from raw source (keeping the backslash), not from
      // `decoded`, or the escape an author deliberately wrote is silently
      // dropped when `stringify.ts` re-emits `^${node.id}` verbatim on the
      // next save — and, unlike a bare backtick in ordinary prose, dropping
      // it here is not even meaning-preserving: an unescaped backtick could
      // pair with another one later on the line and open an unintended
      // inline code span.
      //
      // (An escaped underscore is deliberately not used for this case: this
      // codebase already unescapes intraword underscores globally in
      // stringify.ts, since CommonMark's flanking rules mean an intraword
      // `_` can never open emphasis — so that one backslash is dropped for
      // an unrelated, pre-existing reason, not by this bug.)
      const markdown = 'A block ^ab\\`cd'
      const children = paragraphChildren(markdown)
      const anchor = children.find((c: any) => c.type === 'blockAnchor')
      expect(anchor).toBeDefined()
      expect(anchor.id).toBe('ab\\`cd')

      const result = parseMarkdown(markdown)
      expect(stringifyMarkdown(result.root)).toBe(`${markdown}\n`)
    })

    it.each([
      ['a ^', 'end of document'],
      ['x ^\nmore text follows', 'end of a soft-wrapped line, more text after'],
      ['x ^\t', 'trailing tab at end of document'],
    ])(
      'does not badge a bare trailing caret with an empty id (%s: %s) — review finding',
      (markdown) => {
        // The character right after `^` is already whitespace or end of
        // text, so the id capture is empty. Without the empty-capture guard
        // in `findBlockAnchorMatches`, these three all pass the right-
        // boundary check anyway (trailing spaces/tabs, then end-of-line or
        // end-of-document) and would badge with `id: ''` — an empty badge.
        // Round-trip stays byte-identical either way (`^${node.id}` still
        // reproduces the bare `^`), so no roundtrip/ fixture would catch a
        // regression here; only this unit test does.
        const children = paragraphChildren(markdown)
        expect(children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
      },
    )
  })

  describe('block anchor badges - emphasis-wrapped (#127)', () => {
    const ULID = '01M00VDX0S4JHMDNA7F776Y8R8'
    const ULID2 = '01M00VDX0S4JHMDNA7F776Y8R9'

    function paragraphChildren(markdown: string): any[] {
      const result = parseMarkdown(markdown)
      const paragraph = result.root.children[0] as any
      return paragraph.children
    }

    it.each([
      ['**', '**'],
      ['__', '__'],
      ['*', '*'],
      ['_', '_'],
    ])('badges a %s-wrapped non-ULID id at line end, with no wrapper characters in the id (FR-1/SC-001)', (open, close) => {
      const result = parseMarkdown(`A block. ${open}^a1b2c3${close}`)
      const paragraph = result.root.children[0] as any
      const wrapper = paragraph.children.find((c: any) => c.type === 'strong' || c.type === 'emphasis')
      expect(wrapper).toBeDefined()
      const anchor = wrapper.children.find((c: any) => c.type === 'blockAnchor')
      expect(anchor).toBeDefined()
      expect(anchor.id).toBe('a1b2c3')
    })

    it('still badges the unwrapped form unchanged (no regression from routing through the same branch)', () => {
      const children = paragraphChildren('item ^a1b2c3')
      expect(children.map((c) => c.type)).toEqual(['text', 'blockAnchor'])
      expect(children[1].id).toBe('a1b2c3')
    })

    it('badges a bold-wrapped non-ULID id (spec User Story 1, scenario 1)', () => {
      const result = parseMarkdown('**^a1b2c3**')
      const paragraph = result.root.children[0] as any
      expect(paragraph.children).toHaveLength(1)
      expect(paragraph.children[0].type).toBe('strong')
      expect(paragraph.children[0].children).toHaveLength(1)
      expect(paragraph.children[0].children[0].type).toBe('blockAnchor')
      expect(paragraph.children[0].children[0].id).toBe('a1b2c3')
    })

    it('badges an italic-underscore-wrapped non-ULID id (spec User Story 1, scenario 2)', () => {
      const result = parseMarkdown('_^a1b2c3_')
      const paragraph = result.root.children[0] as any
      expect(paragraph.children).toHaveLength(1)
      expect(paragraph.children[0].type).toBe('emphasis')
      expect(paragraph.children[0].children).toHaveLength(1)
      expect(paragraph.children[0].children[0].type).toBe('blockAnchor')
      expect(paragraph.children[0].children[0].id).toBe('a1b2c3')
    })

    it('badges the deliberately-accepted false anchor `squared *^2*` (spec Edge Cases, ADR-122 amendment)', () => {
      const result = parseMarkdown('squared *^2*')
      const paragraph = result.root.children[0] as any
      const emphasis = paragraph.children.find((c: any) => c.type === 'emphasis')
      expect(emphasis).toBeDefined()
      const anchor = emphasis.children.find((c: any) => c.type === 'blockAnchor')
      expect(anchor).toBeDefined()
      expect(anchor.id).toBe('2')
    })

    it('does not badge an empty wrapped id (`**^**`)', () => {
      const result = parseMarkdown('a block **^**')
      const paragraph = result.root.children[0] as any
      expect(paragraph.children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
    })

    it('does not badge a non-ULID id via an asymmetric wrapper (`item **^a1b2c3_`) (SC-003)', () => {
      // `**` never finds a matching closer, so CommonMark leaves it as
      // literal text and the caret is not the first character of its text
      // node — the position rule's rejection of the mismatched closer is
      // the only thing standing between this and a corrupted-id badge.
      const result = parseMarkdown('item **^a1b2c3_')
      const paragraph = result.root.children[0] as any
      expect(paragraph.children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
    })

    it('does not badge a ULID via an asymmetric wrapper either (`item **^<ULID>_`) (#126: no more Branch A carve-out)', () => {
      // Before #126, `**^<ULID>_` badged the bare ULID via Branch A, which
      // ignored position entirely and so never noticed the mismatched
      // closer. Branch A is gone: a ULID gets no carve-out any more, so this
      // is rejected the same way the non-ULID case above always was — `**`
      // never parses as real emphasis here, the caret isn't its text node's
      // first character, and the universal position rule refuses the match.
      const result = parseMarkdown(`item **^${ULID}_`)
      const paragraph = result.root.children[0] as any
      expect(paragraph.children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
    })

    it('does not badge a triple-emphasis-wrapped id (`***^a1b2c3***`) — out of scope', () => {
      const result = parseMarkdown('a block ***^a1b2c3***')
      const paragraph = result.root.children[0] as any
      const hasAnchor = JSON.stringify(paragraph).includes('"blockAnchor"')
      expect(hasAnchor).toBe(false)
    })

    it('does not badge a strikethrough-wrapped id (`~~^a1b2c3~~`) — out of scope', () => {
      const result = parseMarkdown('a block ~~^a1b2c3~~')
      const paragraph = result.root.children[0] as any
      expect(paragraph.children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
    })

    it("does not badge a backtick-wrapped id (`` `^a1b2c3` ``) — out of scope, already literal via inline code", () => {
      const children = paragraphChildren('a block `^a1b2c3`')
      expect(children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
    })

    it('does not badge a paren-wrapped id (`(^a1b2c3)`) — out of scope', () => {
      const children = paragraphChildren('a block (^a1b2c3)')
      expect(children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
    })

    it("fixture checkbox-anchor-formatted.md's bold-wrapped ULID badges (User Story 2, scenario 1)", () => {
      const result = parseMarkdown(`- [ ] @me Draft the boundary doc by 2026-09-15 **^${ULID}**\n`)
      const listItem = (result.root.children[0] as any).children[0]
      const paragraph = listItem.children.find((c: any) => c.type === 'paragraph')
      const wrapper = paragraph.children.find((c: any) => c.type === 'strong')
      expect(wrapper).toBeDefined()
      expect(wrapper.children[0].type).toBe('blockAnchor')
      expect(wrapper.children[0].id).toBe(ULID)
    })

    it("fixture checkbox-anchor-formatted.md's italic-wrapped ULID badges (User Story 2, scenario 2)", () => {
      const result = parseMarkdown(`- [ ] @me A second item with an italic anchor _^${ULID2}_\n`)
      const listItem = (result.root.children[0] as any).children[0]
      const paragraph = listItem.children.find((c: any) => c.type === 'paragraph')
      const wrapper = paragraph.children.find((c: any) => c.type === 'emphasis')
      expect(wrapper).toBeDefined()
      expect(wrapper.children[0].type).toBe('blockAnchor')
      expect(wrapper.children[0].id).toBe(ULID2)
    })

    it('round-trips the checkbox-anchor-formatted.md fixture content byte-identical through parse -> stringify (FR-3/SC-002)', () => {
      const markdown =
        `- [ ] @me Draft the boundary doc by 2026-09-15 **^${ULID}**\n` +
        `- [ ] @me A second item with an italic anchor _^${ULID2}_\n`
      const result = parseMarkdown(markdown)
      const output = stringifyMarkdown(result.root)
      expect(output).toBe(markdown)
    })

    // Validate-stage correction: WRAPPED_ID_CHAR originally excluded `_`,
    // matching a stale, pre-implementation reading of the resolver's regex
    // rather than `ANCHOR_LINE_PATTERN` as actually shipped for
    // `liminis#1114` ([^\s\]#*]` — excludes `*` only, on both its wrapped
    // and unwrapped branches). See ADR-122's 2026-09-10 correction amendment.
    //
    // This case list is asserted against the resolver's actual, merged
    // `ANCHOR_LINE_PATTERN` (`verveguy/liminis`, `liminis-app/src/main/fs.ts`,
    // main @ 19330368) and is intended to stay in lockstep with the mirror
    // case list in that repo's `liminis-app/src/main/__tests__/
    // fs-transclusion.test.ts`, describe blocks `'emphasis-wrapped anchors
    // (FR-001 / FR-003 / FR-008 / issue #1114)'` and `'unwrapped anchors are
    // unaffected by the wrapped-anchor widening (FR-004)'` — which already
    // caught this exact underscore regression independently on that side
    // ("review finding: regression"). These two rules have now drifted twice
    // while both were open; if either suite's cases change, check the other.
    it.each([
      ['**', '**'],
      ['__', '__'],
      ['*', '*'],
      ['_', '_'],
    ])(
      'badges a %s-wrapped NanoID-shaped id containing an underscore, matching the resolver (ADR-122 correction)',
      (open, close) => {
        const id = 'V1StGXR8_Z5jdHi6B-myT'
        const result = parseMarkdown(`item ${open}^${id}${close}`)
        const paragraph = result.root.children[0] as any
        const wrapper = paragraph.children.find((c: any) => c.type === 'strong' || c.type === 'emphasis')
        expect(wrapper).toBeDefined()
        const anchor = wrapper.children.find((c: any) => c.type === 'blockAnchor')
        expect(anchor).toBeDefined()
        expect(anchor.id).toBe(id)
      },
    )

    it.each([
      ['**', '**'],
      ['*', '*'],
    ])('badges a %s-wrapped snake_case id, matching the resolver (ADR-122 correction)', (open, close) => {
      const result = parseMarkdown(`item ${open}^snake_case_id${close}`)
      const paragraph = result.root.children[0] as any
      const wrapper = paragraph.children.find((c: any) => c.type === 'strong' || c.type === 'emphasis')
      expect(wrapper).toBeDefined()
      const anchor = wrapper.children.find((c: any) => c.type === 'blockAnchor')
      expect(anchor).toBeDefined()
      expect(anchor.id).toBe('snake_case_id')
    })

    it.each([
      ['item ^ab*cd', 'a * in the middle of an unwrapped id'],
      ['item ^abc*', 'a trailing * in an unwrapped id'],
    ])(
      'does not badge an unwrapped id containing `*` (%s: %s), matching the resolver (ADR-122 correction)',
      (markdown) => {
        const children = paragraphChildren(markdown)
        expect(children.some((c: any) => c.type === 'blockAnchor')).toBe(false)
      },
    )
  })
})

describe('type guards', () => {
  describe('block-level type guards', () => {
    it('isParagraph should correctly identify paragraphs', () => {
      const result = parseMarkdown('Hello')
      expect(isParagraph(result.root.children[0])).toBe(true)

      const result2 = parseMarkdown('# Heading')
      expect(isParagraph(result2.root.children[0])).toBe(false)
    })

    it('isHeading should correctly identify headings', () => {
      const result = parseMarkdown('# Heading')
      expect(isHeading(result.root.children[0])).toBe(true)

      const result2 = parseMarkdown('Paragraph')
      expect(isHeading(result2.root.children[0])).toBe(false)
    })

    it('isList should correctly identify lists', () => {
      const result = parseMarkdown('- Item')
      expect(isList(result.root.children[0])).toBe(true)

      const result2 = parseMarkdown('Not a list')
      expect(isList(result2.root.children[0])).toBe(false)
    })

    it('isListItem should correctly identify list items', () => {
      const result = parseMarkdown('- Item')
      const list = result.root.children[0] as any
      expect(isListItem(list.children[0])).toBe(true)
    })

    it('isBlockquote should correctly identify blockquotes', () => {
      const result = parseMarkdown('> Quote')
      expect(isBlockquote(result.root.children[0])).toBe(true)
    })

    it('isCode should correctly identify code blocks', () => {
      const result = parseMarkdown('```\ncode\n```')
      expect(isCode(result.root.children[0])).toBe(true)
    })

    it('isThematicBreak should correctly identify thematic breaks', () => {
      const result = parseMarkdown('---')
      expect(isThematicBreak(result.root.children[0])).toBe(true)
    })

    it('isTable should correctly identify tables', () => {
      const result = parseMarkdown('| A | B |\n| - | - |\n| 1 | 2 |')
      expect(isTable(result.root.children[0])).toBe(true)
    })

    it('isHtml should correctly identify HTML blocks', () => {
      const result = parseMarkdown('<div>HTML</div>')
      expect(isHtml(result.root.children[0])).toBe(true)
    })
  })

  describe('phrasing-level type guards', () => {
    it('isText should correctly identify text nodes', () => {
      const result = parseMarkdown('Plain text')
      const paragraph = result.root.children[0] as any
      expect(isText(paragraph.children[0])).toBe(true)
    })

    it('isStrong should correctly identify strong nodes', () => {
      const result = parseMarkdown('**bold**')
      const paragraph = result.root.children[0] as any
      expect(isStrong(paragraph.children[0])).toBe(true)
    })

    it('isEmphasis should correctly identify emphasis nodes', () => {
      const result = parseMarkdown('*italic*')
      const paragraph = result.root.children[0] as any
      expect(isEmphasis(paragraph.children[0])).toBe(true)
    })

    it('isInlineCode should correctly identify inline code', () => {
      const result = parseMarkdown('Use `code` here')
      const paragraph = result.root.children[0] as any
      const inlineCode = paragraph.children.find((c: any) => c.type === 'inlineCode')
      expect(isInlineCode(inlineCode)).toBe(true)
    })

    it('isDelete should correctly identify strikethrough', () => {
      const result = parseMarkdown('~~deleted~~')
      const paragraph = result.root.children[0] as any
      expect(isDelete(paragraph.children[0])).toBe(true)
    })

    it('isLink should correctly identify links', () => {
      const result = parseMarkdown('[Link](https://example.com)')
      const paragraph = result.root.children[0] as any
      expect(isLink(paragraph.children[0])).toBe(true)
    })

    it('isImage should correctly identify images', () => {
      const result = parseMarkdown('![Alt](image.png)')
      const paragraph = result.root.children[0] as any
      expect(isImage(paragraph.children[0])).toBe(true)
    })
  })
})

describe('wiki-link _aliasWritten (#227)', () => {
  const link = (md: string) => (parseMarkdown(md).root.children[0] as any).children[0]

  it('is unset when no alias token was written', () => {
    expect(link('[[a]]').data._aliasWritten).toBeUndefined()
  })

  it('is set for an alias distinct from the target', () => {
    expect(link('[[a|b]]').data._aliasWritten).toBe(true)
  })

  it('is set for an alias equal to the target, which is otherwise indistinguishable from none', () => {
    const l = link('[[a|a]]')
    expect(l.data._aliasWritten).toBe(true)
    expect(l.data.alias).toBe('a')
  })

  it('is set for an empty alias', () => {
    const l = link('[[a|]]')
    expect(l.data._aliasWritten).toBe(true)
    expect(l.data._emptyAlias).toBe(true)
  })
})
