import { describe, expect, it, vi } from 'vitest'
import {
  createInlineReferenceIndex,
  matchInlineReference,
  observeInlineReference,
  wikiUrlToTarget,
  type InlineReferenceView,
} from '../inline-reference'
import type { InlineReferenceRegistration, InlineReferenceResolution } from '../../../host/types'
import { wikiLinkTargetToUrl } from '../../../utils/file-types'

const resolved = (label: string, status?: string): InlineReferenceResolution => ({
  state: 'resolved',
  label,
  status,
})

function reg(
  prefix: string,
  overrides: Partial<InlineReferenceRegistration> = {},
): InlineReferenceRegistration {
  return { prefix, resolve: () => resolved('L'), onClick: () => {}, ...overrides }
}

describe('createInlineReferenceIndex', () => {
  it('returns null when nothing is registered', () => {
    expect(createInlineReferenceIndex(undefined)).toBeNull()
    expect(createInlineReferenceIndex([])).toBeNull()
  })

  it('keeps the first registration for a duplicate prefix and warns', () => {
    const warn = vi.fn()
    const first = reg('ref')
    const second = reg('ref')
    const index = createInlineReferenceIndex([first, second], warn)
    expect(index?.get('ref')).toBe(first)
    expect(warn).toHaveBeenCalledOnce()
  })

  it('skips invalid prefixes', () => {
    const warn = vi.fn()
    const index = createInlineReferenceIndex([reg(''), reg('a:b'), reg('a b'), reg('ok')], warn)
    expect([...index!.keys()]).toEqual(['ok'])
    expect(warn).toHaveBeenCalledTimes(3)
  })

  it('returns null when every prefix is invalid', () => {
    expect(createInlineReferenceIndex([reg('')], vi.fn())).toBeNull()
  })
})

describe('wikiUrlToTarget', () => {
  it.each(['ref:a', 'ref:wi-1.2', 'ref:a.json', 'ref:a.md', 'ref:a#b', 'dir/', '#anchor', 'page'])(
    'inverts wikiLinkTargetToUrl for %s',
    (target) => {
      const roundTripped = wikiUrlToTarget(wikiLinkTargetToUrl(target))
      expect(roundTripped).toBe(target === 'ref:a.md' ? 'ref:a' : target)
    },
  )
})

describe('matchInlineReference', () => {
  const r = reg('ref')
  const index = createInlineReferenceIndex([r])

  const match = (target: string, blockId?: string) =>
    matchInlineReference({ url: wikiLinkTargetToUrl(target), blockId }, index)

  it('matches a registered prefix and yields the id', () => {
    expect(match('ref:wi-x')).toEqual({ reg: r, id: 'wi-x' })
  })

  it('handles dotted and extension-like ids', () => {
    expect(match('ref:wi-1.2')?.id).toBe('wi-1.2')
    expect(match('ref:a.json')?.id).toBe('a.json')
  })

  it('does not match an unregistered prefix', () => {
    expect(match('other:wi-x')).toBeNull()
    expect(match('plain note')).toBeNull()
  })

  it('is case-sensitive', () => {
    expect(match('REF:wi-x')).toBeNull()
  })

  it('does not match a spaced target', () => {
    expect(match('ref: spaced')).toBeNull()
    expect(match('ref:has space')).toBeNull()
  })

  it('does not match empty ids, # ids, trailing-slash ids or URL-shaped ids', () => {
    expect(match('ref:')).toBeNull()
    expect(match('ref:a#b')).toBeNull()
    expect(match('ref:dir/')).toBeNull()
    expect(match('ref://x')).toBeNull()
  })

  it('does not match a block-scoped link', () => {
    expect(match('ref:wi-x', 'BLOCKID')).toBeNull()
  })

  it('does not match when there is no index or url', () => {
    expect(matchInlineReference({ url: 'ref:a.md' }, null)).toBeNull()
    expect(matchInlineReference({ url: null }, index)).toBeNull()
  })

  it('does not match anchor-only or colon-leading targets', () => {
    expect(matchInlineReference({ url: '#x' }, index)).toBeNull()
    expect(matchInlineReference({ url: ':x.md' }, index)).toBeNull()
  })
})

describe('observeInlineReference', () => {
  const collect = () => {
    const views: InlineReferenceView[] = []
    return { views, onView: (v: InlineReferenceView) => views.push(v) }
  }

  it('emits loading then the sync result', () => {
    const { views, onView } = collect()
    observeInlineReference(reg('ref', { resolve: () => resolved('Fix', 'Open') }), 'a', onView)
    expect(views).toEqual([
      { kind: 'loading' },
      { kind: 'resolved', label: 'Fix', status: 'Open' },
    ])
  })

  it('emits loading then the async result', async () => {
    const { views, onView } = collect()
    observeInlineReference(
      reg('ref', { resolve: () => Promise.resolve(resolved('Fix')) }),
      'a',
      onView,
    )
    expect(views).toEqual([{ kind: 'loading' }])
    await Promise.resolve()
    expect(views.at(-1)).toEqual({ kind: 'resolved', label: 'Fix', status: undefined })
  })

  it('reports unresolved state', () => {
    const { views, onView } = collect()
    observeInlineReference(
      reg('ref', { resolve: () => ({ state: 'unresolved' }) }),
      'a',
      onView,
    )
    expect(views.at(-1)).toEqual({ kind: 'unresolved' })
  })

  it('turns a sync throw into unresolved without throwing', () => {
    const { views, onView } = collect()
    const warn = vi.fn()
    expect(() =>
      observeInlineReference(
        reg('ref', {
          resolve: () => {
            throw new Error('boom')
          },
        }),
        'a',
        onView,
        warn,
      ),
    ).not.toThrow()
    expect(views.at(-1)).toEqual({ kind: 'unresolved' })
    expect(warn).toHaveBeenCalled()
  })

  it('turns a rejection into unresolved', async () => {
    const { views, onView } = collect()
    const warn = vi.fn()
    observeInlineReference(
      reg('ref', { resolve: () => Promise.reject(new Error('nope')) }),
      'a',
      onView,
      warn,
    )
    await new Promise((r) => setTimeout(r, 0))
    expect(views.at(-1)).toEqual({ kind: 'unresolved' })
    expect(warn).toHaveBeenCalled()
  })

  it('stays loading for a never-resolving promise', async () => {
    const { views, onView } = collect()
    observeInlineReference(reg('ref', { resolve: () => new Promise(() => {}) }), 'a', onView)
    await new Promise((r) => setTimeout(r, 0))
    expect(views).toEqual([{ kind: 'loading' }])
  })

  it('applies subscription pushes', () => {
    const { views, onView } = collect()
    let push: (r: InlineReferenceResolution) => void = () => {}
    observeInlineReference(
      reg('ref', {
        subscribe: (_id, cb) => {
          push = cb
          return () => {}
        },
      }),
      'a',
      onView,
    )
    push(resolved('New', 'Done'))
    expect(views.at(-1)).toEqual({ kind: 'resolved', label: 'New', status: 'Done' })
  })

  it('lets a pushed value beat a later initial resolve', async () => {
    const { views, onView } = collect()
    let finish: (r: InlineReferenceResolution) => void = () => {}
    let push: (r: InlineReferenceResolution) => void = () => {}
    observeInlineReference(
      reg('ref', {
        resolve: () => new Promise((r) => (finish = r)),
        subscribe: (_id, cb) => {
          push = cb
          return () => {}
        },
      }),
      'a',
      onView,
    )
    push(resolved('live'))
    finish(resolved('stale'))
    await Promise.resolve()
    expect(views.at(-1)).toEqual({ kind: 'resolved', label: 'live', status: undefined })
  })

  it('ignores a throwing subscribe', () => {
    const { views, onView } = collect()
    const warn = vi.fn()
    observeInlineReference(
      reg('ref', {
        subscribe: () => {
          throw new Error('x')
        },
      }),
      'a',
      onView,
      warn,
    )
    expect(views.at(-1)).toMatchObject({ kind: 'resolved' })
    expect(warn).toHaveBeenCalled()
  })

  it('dispose drops late results, ignores later pushes and unsubscribes once', async () => {
    const { views, onView } = collect()
    const unsubscribe = vi.fn()
    let finish: (r: InlineReferenceResolution) => void = () => {}
    let push: (r: InlineReferenceResolution) => void = () => {}
    const dispose = observeInlineReference(
      reg('ref', {
        resolve: () => new Promise((r) => (finish = r)),
        subscribe: (_id, cb) => {
          push = cb
          return unsubscribe
        },
      }),
      'a',
      onView,
    )
    dispose()
    dispose()
    finish(resolved('late'))
    push(resolved('late push'))
    await Promise.resolve()
    expect(views).toEqual([{ kind: 'loading' }])
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
})
