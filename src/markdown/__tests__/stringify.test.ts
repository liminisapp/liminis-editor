import { describe, it, expect } from 'vitest'
import { stringifyMarkdown } from '../stringify'
import { parseMarkdown } from '../parse'
import type { Root } from 'mdast'

describe('stringifyMarkdown', () => {
  describe('basic stringification', () => {
    it('should stringify paragraphs', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [{ type: 'text', value: 'Hello, world!' }],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result.trim()).toBe('Hello, world!')
    })

    it('should stringify headings', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'heading',
            depth: 2,
            children: [{ type: 'text', value: 'My Heading' }],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result.trim()).toBe('## My Heading')
    })

    it('should stringify unordered lists with dash bullets', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'list',
            ordered: false,
            spread: false,
            children: [
              {
                type: 'listItem',
                spread: false,
                children: [
                  {
                    type: 'paragraph',
                    children: [{ type: 'text', value: 'Item 1' }],
                  },
                ],
              },
              {
                type: 'listItem',
                spread: false,
                children: [
                  {
                    type: 'paragraph',
                    children: [{ type: 'text', value: 'Item 2' }],
                  },
                ],
              },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('- Item 1')
      expect(result).toContain('- Item 2')
    })

    it('should stringify ordered lists', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'list',
            ordered: true,
            start: 1,
            spread: false,
            children: [
              {
                type: 'listItem',
                spread: false,
                children: [
                  {
                    type: 'paragraph',
                    children: [{ type: 'text', value: 'First' }],
                  },
                ],
              },
              {
                type: 'listItem',
                spread: false,
                children: [
                  {
                    type: 'paragraph',
                    children: [{ type: 'text', value: 'Second' }],
                  },
                ],
              },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('1.')
      expect(result).toContain('2.')
    })

    it('should stringify code blocks with backticks', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'code',
            lang: 'javascript',
            value: 'console.log("hello")',
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('```javascript')
      expect(result).toContain('console.log("hello")')
      expect(result).toContain('```')
    })

    it('should stringify blockquotes', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'blockquote',
            children: [
              {
                type: 'paragraph',
                children: [{ type: 'text', value: 'A quote' }],
              },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('> A quote')
    })

    it('should stringify thematic breaks as dashes', () => {
      const root: Root = {
        type: 'root',
        children: [{ type: 'thematicBreak' }],
      }
      const result = stringifyMarkdown(root)
      expect(result.trim()).toBe('---')
    })
  })

  describe('wiki-links', () => {
    it('should stringify basic wiki-link', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'wikiLink',
                value: 'my-note',
                data: {},
              } as any,
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('[[my-note]]')
    })

    it('should stringify wiki-link with alias', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'wikiLink',
                value: 'my-note',
                data: { alias: 'Display Text' },
              } as any,
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('[[my-note|Display Text]]')
    })

    it('should stringify wiki-link with empty alias marker', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'wikiLink',
                value: 'my-note',
                data: { alias: '', _emptyAlias: true },
              } as any,
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('[[my-note|]]')
    })
  })

  describe('emphasis markers preservation', () => {
    it('should preserve asterisk emphasis markers', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'emphasis',
                data: { _emphasisMarker: '*' } as any,
                children: [{ type: 'text', value: 'italic' }],
              },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('*italic*')
    })

    it('should preserve underscore emphasis markers', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'emphasis',
                data: { _emphasisMarker: '_' } as any,
                children: [{ type: 'text', value: 'italic' }],
              },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('_italic_')
    })

    it('should preserve asterisk strong markers', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'strong',
                data: { _strongMarker: '*' } as any,
                children: [{ type: 'text', value: 'bold' }],
              },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('**bold**')
    })

    it('should preserve underscore strong markers', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'strong',
                data: { _strongMarker: '_' } as any,
                children: [{ type: 'text', value: 'bold' }],
              },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('__bold__')
    })
  })

  describe('force-escaped punctuation (#17)', () => {
    it.each([
      ['*', '\\*'],
      ['_', '\\_'],
      ['`', '\\`'],
      ['[', '\\['],
      [']', '\\]'],
      ['#', '\\#'],
      ['\\', '\\\\'],
    ])('restores the backslash for a force-escaped %s', (char, expected) => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              { type: 'text', value: 'a ' },
              { type: 'text', value: char, data: { _forceEscape: true } } as any,
              { type: 'text', value: ' b' },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result.trim()).toBe(`a ${expected} b`)
    })

    it('does not add a backslash to a plain (non-force-escaped) text node', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [{ type: 'text', value: 'plain * text' }],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result.trim()).toBe('plain \\* text')
      // Unrelated to force-escape: this is mdast-util-to-markdown's own
      // unconditional '*' escaping, present with or without this issue's fix.
    })

    it('restores adjacent force-escaped characters independently, in order', () => {
      // Regression coverage for the fusion Lexical's reconciliation performs
      // on adjacent same-style TextNodes: two independently force-escaped
      // characters can arrive at stringify time already merged into one
      // multi-character node (see convertForceEscapeTextNodes), and each
      // must still get its own backslash.
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              { type: 'text', value: 'literal ' },
              { type: 'text', value: '**', data: { _forceEscape: true } } as any,
              { type: 'text', value: ' end' },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result.trim()).toBe('literal \\*\\* end')
    })

    it('does not over-escape a character adjacent to a force-escaped one', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              { type: 'text', value: 'mac' },
              { type: 'text', value: '_', data: { _forceEscape: true } } as any,
              { type: 'text', value: 'onboarding.sh and mac_onboarding.sh' },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      // The force-escaped underscore keeps its backslash; the unrelated,
      // genuinely-intraword underscore later in the same paragraph is
      // unaffected by the existing intraword-underscore-unescape post-process.
      expect(result.trim()).toBe('mac\\_onboarding.sh and mac_onboarding.sh')
    })
  })

  describe('ordered list checkboxes', () => {
    it('should add checkbox text to ordered list items with checked property', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'list',
            ordered: true,
            start: 1,
            spread: false,
            children: [
              {
                type: 'listItem',
                spread: false,
                checked: false,
                children: [
                  {
                    type: 'paragraph',
                    children: [{ type: 'text', value: 'Task 1' }],
                  },
                ],
              },
              {
                type: 'listItem',
                spread: false,
                checked: true,
                children: [
                  {
                    type: 'paragraph',
                    children: [{ type: 'text', value: 'Task 2' }],
                  },
                ],
              },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      expect(result).toContain('[ ] Task 1')
      expect(result).toContain('[x] Task 2')
    })
  })

  describe('post-processing', () => {
    // #943 FR-002 removed the `/\n{3,}/g` collapse post-process on the grounds that
    // mdast-util-to-markdown's own join logic already never emits 3+ newlines between
    // sibling blocks. This test is the direct in-repo evidence for that claim: it
    // passes unchanged with the post-process gone. It no longer covers any Liminis
    // code — it pins the library guarantee that FR-002's removal rests on, so that
    // if a future upgrade breaks the guarantee, this fails rather than silently
    // letting blank-line runs through.
    it('never emits 3+ consecutive newlines between sibling blocks (library guarantee)', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [{ type: 'text', value: 'First' }],
          },
          {
            type: 'paragraph',
            children: [{ type: 'text', value: 'Second' }],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      // Two plain sibling paragraphs: the library emits exactly one blank line between
      // them, with no post-process help from us.
      expect(result).not.toMatch(/\n{3,}/)
    })

    // The paragraph-pair case above is the minimal one. The library guarantee FR-002
    // relies on is broader than that, so pin it across the block types the serializer
    // actually emits — each parsed from source containing a 3-blank-line run, which
    // mdast discards at parse time (blank-line count between flow siblings has no mdast
    // representation) and which the library therefore never reproduces.
    const siblingPairs: { name: string; markdown: string }[] = [
      { name: 'paragraph then heading', markdown: 'A\n\n\n\n# H\n' },
      { name: 'heading then paragraph', markdown: '# H\n\n\n\nA\n' },
      { name: 'paragraph then fenced code', markdown: 'A\n\n\n\n```js\nconst a = 1;\n```\n' },
      { name: 'fenced code then paragraph', markdown: '```js\nconst a = 1;\n```\n\n\n\nA\n' },
      { name: 'paragraph then list', markdown: 'A\n\n\n\n- a\n- b\n' },
      { name: 'list then paragraph', markdown: '- a\n- b\n\n\n\nA\n' },
      { name: 'paragraph then table', markdown: 'A\n\n\n\n| a |\n| - |\n| 1 |\n' },
      { name: 'table then paragraph', markdown: '| a |\n| - |\n| 1 |\n\n\n\nA\n' },
      { name: 'paragraph then blockquote', markdown: 'A\n\n\n\n> q\n' },
      { name: 'paragraph then thematic break', markdown: 'A\n\n\n\n---\n\n\n\nB\n' },
      { name: 'paragraph then block math', markdown: 'A\n\n\n\n$$\nx\n$$\n' },
      { name: 'paragraph then html block', markdown: 'A\n\n\n\n<div>x</div>\n' },
      { name: 'nested list then list item', markdown: '- a\n\n  - b\n\n\n\n- c\n' },
      { name: 'frontmatter then paragraph', markdown: '---\ntitle: x\n---\n\n\n\nA\n' },
    ]

    siblingPairs.forEach(({ name, markdown }) => {
      it(`never emits 3+ consecutive newlines: ${name}`, () => {
        const result = stringifyMarkdown(parseMarkdown(markdown).root)
        // Mask verbatim regions (frontmatter, fenced code, block math) before asserting:
        // FR-002 deliberately preserves blank-line runs *inside* those, and the guarantee
        // being pinned here is only about the joins *between* sibling blocks. Each region
        // is replaced by a single-line placeholder rather than deleted — deleting it would
        // splice the newlines on either side into a run that was never in the output.
        const VERBATIM = '<<verbatim>>'
        const betweenBlocks = result
          .replace(/^---\n[\s\S]*?\n---\n/, `${VERBATIM}\n`)
          .replace(/^(```|~~~)[\s\S]*?^\1[ \t]*$/gm, VERBATIM)
          .replace(/^\$\$[\s\S]*?^\$\$[ \t]*$/gm, VERBATIM)
        expect(betweenBlocks).not.toMatch(/\n{3,}/)
      })
    })

    it('should convert backslash line breaks to two-space breaks', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              { type: 'text', value: 'Line 1' },
              { type: 'break' },
              { type: 'text', value: 'Line 2' },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root)
      // The result should have two spaces before newline, not backslash
      expect(result).toContain('  \n')
    })
  })

  describe('options', () => {
    it('should support asterisk bullet style', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'list',
            ordered: false,
            spread: false,
            children: [
              {
                type: 'listItem',
                spread: false,
                children: [
                  {
                    type: 'paragraph',
                    children: [{ type: 'text', value: 'Item' }],
                  },
                ],
              },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root, { bulletStyle: '*' })
      expect(result).toContain('* Item')
    })

    it('should support plus bullet style', () => {
      const root: Root = {
        type: 'root',
        children: [
          {
            type: 'list',
            ordered: false,
            spread: false,
            children: [
              {
                type: 'listItem',
                spread: false,
                children: [
                  {
                    type: 'paragraph',
                    children: [{ type: 'text', value: 'Item' }],
                  },
                ],
              },
            ],
          },
        ],
      }
      const result = stringifyMarkdown(root, { bulletStyle: '+' })
      expect(result).toContain('+ Item')
    })
  })
})

describe('round-trip fidelity', () => {
  const testCases = [
    {
      name: 'simple paragraph',
      markdown: 'Hello, world!',
    },
    {
      name: 'headings',
      markdown: '# Heading 1\n\n## Heading 2',
    },
    {
      name: 'unordered list',
      markdown: '- Item 1\n- Item 2\n- Item 3',
    },
    {
      name: 'ordered list',
      markdown: '1. First\n2. Second\n3. Third',
    },
    {
      name: 'wiki-link basic',
      markdown: '[[my-note]]',
    },
    {
      name: 'wiki-link with alias',
      markdown: '[[target|Display Name]]',
    },
    {
      name: 'block-scoped wiki-link (#119)',
      markdown: '[[notes.md#^01ABC]]',
    },
    {
      name: 'block-scoped wiki-link with alias (#119)',
      markdown: '[[notes.md#^01ABC|Display]]',
    },
    {
      name: 'transclusion embed (#119)',
      markdown: '![[notes.md#^01ABC]]',
    },
    {
      name: 'transclusion embed with alias (#119)',
      markdown: '![[notes.md#^01ABC|Display]]',
    },
    {
      name: 'mixed links and embeds (#119)',
      markdown: 'a [[b]] c ![[d#^e]] f [[g|h]] end',
    },
    {
      name: 'emphasis with asterisks',
      markdown: '*italic* and **bold**',
    },
    {
      name: 'emphasis with underscores',
      markdown: '_italic_ and __bold__',
    },
    {
      name: 'code block',
      markdown: '```javascript\nconst x = 1;\n```',
    },
    {
      name: 'blockquote',
      markdown: '> This is a quote',
    },
    {
      name: 'inline code',
      markdown: 'Use `code` here',
    },
    {
      name: 'link',
      markdown: '[Link Text](https://example.com)',
    },
    {
      name: 'image',
      markdown: '![Alt text](image.png)',
    },
    {
      name: 'strikethrough',
      markdown: '~~deleted text~~',
    },
    {
      name: 'frontmatter',
      markdown: '---\ntitle: Test\n---\n\nContent',
    },
    {
      name: 'c4 diagram',
      markdown: '```c4\nSystem(test, "Test")\n```',
    },
    {
      name: 'mermaid diagram',
      markdown: '```mermaid\nflowchart TD\n    A --> B\n```',
    },
  ]

  testCases.forEach(({ name, markdown }) => {
    it(`should round-trip ${name}`, () => {
      const parsed = parseMarkdown(markdown)
      const stringified = stringifyMarkdown(parsed.root)
      const reparsed = parseMarkdown(stringified)

      // Compare the structure (ignoring position data)
      const normalizeTree = (node: any): any => {
        if (!node || typeof node !== 'object') return node
        const { position: _position, ...rest } = node
        if (rest.children) {
          rest.children = rest.children.map(normalizeTree)
        }
        return rest
      }

      expect(normalizeTree(reparsed.root)).toEqual(normalizeTree(parsed.root))
    })
  })
})

// SC-001 / User Story 5: block-scoped links and transclusion round-trip
// byte-identically through parse -> stringify.
describe('block transclusion byte-identical round-trip (#119)', () => {
  const cases = [
    '[[notes.md#^01ABC]]',
    '[[notes.md#^01ABC|Display]]',
    '![[notes.md#^01ABC]]',
    '![[notes.md#^01ABC|Display]]',
    'before ![[notes.md#^01ABC]] after',
    'a [[b]] c ![[d#^e]] f [[g|h]] end',
    // #347 regression class: link + embed constructs mixed inside a table cell.
    '| Content |\n| --- |\n| See [[page|link]] and ![[block#^01ABC]] here |',
    // Documenting the syntax in prose must not be interpreted as an embed:
    // the embed-marker sentinel must never fire inside verbatim content.
    'Use `![[file#^id]]` syntax.',
    '```\n![[file#^id]]\n```',
  ]

  it.each(cases)('round-trips %s byte-identically', (markdown) => {
    const parsed = parseMarkdown(markdown)
    const stringified = stringifyMarkdown(parsed.root).trim()
    expect(stringified).toBe(markdown)
  })

  // ADR-119 FR-013 (as amended by #227): a whole-file `![[file]]` (no #^id) is
  // still not a transclusion, but the embed marker is no longer converted to an
  // escaped `\!` text node. It is recorded as `data._embed` and re-emitted, so
  // the text survives byte-identically.
  it('round-trips ![[file]] (no blockId) byte-identically (#227)', () => {
    for (const md of ['![[notes.md]]', 'Text ![[image.png]] end.', '![[image.png]] and [[data.json]]']) {
      const parsed = parseMarkdown(md)
      const stringified = stringifyMarkdown(parsed.root).trim()
      expect(stringified).toBe(md)
      expect(stringifyMarkdown(parseMarkdown(stringified).root).trim()).toBe(stringified)
    }
  })

  it('keeps an explicitly escaped \\![[file]] as text ! plus a link', () => {
    const parsed = parseMarkdown('\\![[notes.md]]')
    const stringified = stringifyMarkdown(parsed.root).trim()
    expect(stringified).toBe('\\![[notes.md]]')
  })
})

describe('wiki-link alias presence (#227)', () => {
  it.each(['[[a]]', '[[a|a]]', '[[a|]]', '[[a|b]]', '[[a#^b1|a]]', '[[data.json|data.json]]'])(
    'round-trips %s byte-identically',
    (md) => {
      expect(stringifyMarkdown(parseMarkdown(md).root).trim()).toBe(md)
    }
  )

  it('still drops an alias equal to the target when _aliasWritten is absent (hand-built mdast)', () => {
    const root: Root = {
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [{ type: 'wikiLink', value: 'a', data: { alias: 'a' } } as any],
        },
      ],
    }
    expect(stringifyMarkdown(root).trim()).toBe('[[a]]')
  })

  it('emits a leading ! for a wikiLink carrying data._embed', () => {
    const root: Root = {
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [{ type: 'wikiLink', value: 'image.png', data: { alias: 'image.png', _embed: true } } as any],
        },
      ],
    }
    expect(stringifyMarkdown(root).trim()).toBe('![[image.png]]')
  })
})

describe('block anchor badge (#122)', () => {
  it('stringifies a bare blockAnchor node back to ^id', () => {
    const root: Root = {
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [
            { type: 'text', value: 'Draft the boundary doc ' },
            { type: 'blockAnchor', id: '01M00VDX0S4JHMDNA7F776Y8R8' } as any,
          ],
        } as any,
      ],
    }
    const result = stringifyMarkdown(root)
    expect(result.trim()).toBe('Draft the boundary doc ^01M00VDX0S4JHMDNA7F776Y8R8')
  })

  const ULID = '01M00VDX0S4JHMDNA7F776Y8R8'
  const cases = [
    `- [ ] @me Draft the boundary doc by 2026-09-15 ^${ULID}`,
    `first ^${ULID} and second ^01M00VDX0S4JHMDNA7F776Y8R9`,
    `[[notes]]^${ULID}`,
    `*text*^${ULID}`,
    `\`^${ULID}\` stays literal`,
    'x^2 and 2^10 and a ^ b are untouched',
  ]

  it.each(cases)('round-trips %s byte-identically', (markdown) => {
    const parsed = parseMarkdown(markdown)
    const stringified = stringifyMarkdown(parsed.root).trim()
    expect(stringified).toBe(markdown)
  })
})

// A force-escaped character (#17) is serialised through a placeholder
// codepoint, so mdast-util-to-markdown never sees the real character beside
// it. From 2.1.3 it leaves `_` unescaped when both neighbours classify as word
// characters. The placeholder used to be private-use, which classifies as one —
// so a `_` typed in the editor next to a preserved escape went out bare, and
// `a \\_b c_\\ d` re-parsed as emphasis. It now classifies as punctuation, as
// the backslash it stands for does. Every force-escapable character was
// affected, beside `_` and `__` alike, so all of them are covered. Text typed
// beside preserved escapes cannot be written as a markdown fixture (any source
// spelling either already is emphasis or escapes the `_` too), hence these
// tests build the mdast.
describe('underscores beside force-escaped characters', () => {
  const forced = (value: string) => ({ type: 'text', value, data: { _forceEscape: true } })
  const text = (value: string) => ({ type: 'text', value })

  const cases: [string, { type: string; value: string }[]][] = []
  for (const char of ['\\', '*', '_', '`', '[', ']', '#']) {
    for (const run of ['_', '__']) {
      cases.push(
        [`a ${char}${run}b c${run}${char} d`, [text('a '), forced(char), text(`${run}b c${run}`), forced(char), text(' d')]],
        [`x${char}${run}y z${run}${char}w`, [text('x'), forced(char), text(`${run}y z${run}`), forced(char), text('w')]],
      )
    }
  }

  it.each(cases)('keeps %s as plain text', (_label, children) => {
    const value = children.map((c) => c.value).join('')
    const root = { type: 'root', children: [{ type: 'paragraph', children }] } as unknown as Root
    const paragraph = parseMarkdown(stringifyMarkdown(root)).root.children[0] as {
      children: { type: string; value?: string }[]
    }
    expect(paragraph.children.map((c) => c.type).filter((t) => t !== 'text')).toEqual([])
    expect(paragraph.children.map((c) => c.value).join('')).toBe(value)
  })
})
