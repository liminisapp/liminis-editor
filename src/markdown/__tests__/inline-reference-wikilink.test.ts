/**
 * Pins the tokenizer behaviour inline reference chips depend on (ADR-223 / FR-008):
 * `[[prefix:id]]` keeps `prefix:id` as its target with NO alias, in both
 * directions, because the editor overrides the upstream `:` alias divider with
 * `|` at parse and stringify time. The tokenizer is intentionally unchanged.
 */
import { describe, expect, it } from 'vitest'
import { fromMarkdown as mdastFromMarkdown } from 'mdast-util-from-markdown'
import { toMarkdown as mdastToMarkdown } from 'mdast-util-to-markdown'
import { syntax as wikiLinkSyntax } from 'micromark-extension-wiki-link'
import {
  fromMarkdown as wikiLinkFromMarkdown,
  toMarkdown as wikiLinkToMarkdown,
} from '../vendor/mdast-util-wiki-link'
import { parseMarkdown } from '../parse'
import { stringifyMarkdown } from '../stringify'

interface WikiLinkLike {
  type: 'wikiLink'
  value: string
  data: { alias?: string | null; blockId?: string | null }
}

function firstWikiLink(markdown: string): WikiLinkLike {
  const root = parseMarkdown(markdown).root
  const found: WikiLinkLike[] = []
  const walk = (node: any) => {
    if (node.type === 'wikiLink') found.push(node)
    for (const child of node.children ?? []) walk(child)
  }
  walk(root)
  expect(found.length).toBeGreaterThan(0)
  return found[0]
}

describe('[[prefix:id]] wikilink tokenization', () => {
  it('parses the target as `work:wi-x` with no alias', () => {
    const node = firstWikiLink('[[work:wi-x]]\n')
    expect(node.value).toBe('work:wi-x')
    expect(node.data.alias === undefined || node.data.alias === null || node.data.alias === node.value).toBe(true)
    expect(node.data.alias).not.toBe('wi-x')
  })

  it('serializes back unchanged', () => {
    const markdown = '[[work:wi-x]]\n'
    expect(stringifyMarkdown(parseMarkdown(markdown).root)).toBe(markdown)
  })

  it('keeps a trailing block id and an explicit alias', () => {
    const withBlock = '[[work:wi-x]] ^01M00VDXABCDEFGHJKMNPQRSTV\n'
    expect(stringifyMarkdown(parseMarkdown(withBlock).root)).toBe(withBlock)
    const aliased = '[[work:wi-x|Alias]]\n'
    const node = firstWikiLink(aliased)
    expect(node.value).toBe('work:wi-x')
    expect(node.data.alias).toBe('Alias')
    expect(stringifyMarkdown(parseMarkdown(aliased).root)).toBe(aliased)
  })

  it('treats a spaced target as an ordinary wikilink target', () => {
    const markdown = '[[work: spaced]]\n'
    expect(firstWikiLink(markdown).value).toBe('work: spaced')
    expect(stringifyMarkdown(parseMarkdown(markdown).root)).toBe(markdown)
  })

  describe('vendored utility, driven directly', () => {
    const OPTIONS = { aliasDivider: '|' }
    const parse = (text: string, options: { aliasDivider?: string } | undefined) =>
      mdastFromMarkdown(text, {
        extensions: [wikiLinkSyntax(options)],
        mdastExtensions: [wikiLinkFromMarkdown(options)],
      } as never)

    it('keeps `work:wi-x` as the value when the `|` divider is passed', () => {
      const tree = parse('[[work:wi-x]]', OPTIONS)
      const node = (tree.children[0] as any).children[0] as WikiLinkLike
      expect(node.value).toBe('work:wi-x')
      expect(node.data.alias).toBe('work:wi-x')
    })

    it('serializes with the `|` divider without introducing an alias', () => {
      const tree = parse('[[work:wi-x]]', OPTIONS)
      const out = mdastToMarkdown(tree, { extensions: [wikiLinkToMarkdown(OPTIONS)] })
      expect(out).toBe('[[work:wi-x]]\n')
    })

    // Regression trap: the vendored serializer falls back to `:` when called
    // without options. If a future change drops the options at a call site, an
    // aliased reference `[[work:wi-x|Alias]]` is written as `[[work:wi-x:Alias]]`
    // — the prefix silently becomes the alias divider. Pin that the default is
    // the unsafe one so the explicit `|` at each call site stays.
    it('would write the alias with `:` if options were dropped', () => {
      const tree = parse('[[work:wi-x|Alias]]', OPTIONS)
      const safe = mdastToMarkdown(tree, { extensions: [wikiLinkToMarkdown(OPTIONS)] })
      const unsafe = mdastToMarkdown(tree, { extensions: [wikiLinkToMarkdown()] })
      expect(safe).toBe('[[work:wi-x|Alias]]\n')
      expect(unsafe).not.toBe(safe)
    })
  })
})
