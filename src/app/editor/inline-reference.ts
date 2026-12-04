/**
 * Shared logic for host-registered inline reference chips (ADR-223).
 *
 * A wikilink whose target is `<registered-prefix>:<id>` renders as a chip. This
 * module is the single place that decides "is this link a reference?" so the
 * chip plugin, the click plugin, the existence plugin and the transclusion
 * renderer cannot disagree.
 *
 * Deliberately free of Lexical, markdown-pipeline and DOM dependencies beyond
 * the host context hook: it is imported by modules that sit on the `./nodes`
 * static graph (see `src/__tests__/nodes-subpath.test.ts`).
 */

import { useMemo } from 'react'
import { useEditorHost } from '../../host/context'
import type {
  InlineReferenceRegistration,
  InlineReferenceResolution,
} from '../../host/types'

/** Registered references keyed by prefix. */
export type InlineReferenceIndex = ReadonlyMap<string, InlineReferenceRegistration>

/** What a chip is currently showing. */
export type InlineReferenceView =
  | { kind: 'loading' }
  | { kind: 'resolved'; label?: string; status?: string }
  | { kind: 'unresolved' }

export interface InlineReferenceMatch {
  reg: InlineReferenceRegistration
  id: string
}

type Warn = (message: string, ...args: unknown[]) => void

/**
 * Build the prefix index. Returns `null` when nothing usable is registered, so
 * callers can treat "no index" as "feature off" with a single check.
 *
 * - A prefix that is empty or contains `:` or whitespace can never match and is
 *   skipped with a warning.
 * - Duplicate prefixes: the first registration wins, with a warning.
 */
export function createInlineReferenceIndex(
  registrations: readonly InlineReferenceRegistration[] | undefined,
  warn: Warn = (message, ...args) => console.warn(`[inline-reference] ${message}`, ...args),
): InlineReferenceIndex | null {
  if (!registrations || registrations.length === 0) return null
  const index = new Map<string, InlineReferenceRegistration>()
  for (const reg of registrations) {
    const prefix = reg?.prefix
    if (typeof prefix !== 'string' || prefix === '' || /[:\s]/.test(prefix)) {
      warn('ignoring registration with an invalid prefix', prefix)
      continue
    }
    if (index.has(prefix)) {
      warn(`duplicate prefix "${prefix}": keeping the first registration`)
      continue
    }
    index.set(prefix, reg)
  }
  return index.size > 0 ? index : null
}

/**
 * The registry index for the current host services, memoized on the
 * `inlineReferences` array identity. `null` when the feature is off.
 */
export function useInlineReferenceIndex(): InlineReferenceIndex | null {
  const { inlineReferences } = useEditorHost()
  return useMemo(() => createInlineReferenceIndex(inlineReferences), [inlineReferences])
}

/**
 * Reverse of `wikiLinkTargetToUrl` using exactly the serializer's own rules
 * (`convertLinkNode` in the mapper), so the id a chip shows is the id that
 * would be saved: `.md#` → `#`, a trailing `.md` is stripped, anything else is
 * unchanged.
 */
export function wikiUrlToTarget(url: string): string {
  if (url.includes('.md#')) return url.replace('.md#', '#')
  if (url.endsWith('.md')) return url.slice(0, -3)
  return url
}

/**
 * The single "is this a registered reference?" predicate.
 *
 * `url` is the link node's URL form (`data-href` / `data-wiki-target`), `blockId`
 * the `#^block` id of a block-scoped link (`data-block-id`), if any.
 *
 * Not a reference: no index, a block-scoped link, an unregistered prefix, an
 * empty id, an id containing whitespace (`work: spaced`), an id containing `#`
 * or ending in `/` (not reversible from the URL form), or a URL-shaped id
 * (`http://…`).
 */
export function matchInlineReference(
  link: { url: string | null | undefined; blockId?: string | null },
  index: InlineReferenceIndex | null,
): InlineReferenceMatch | null {
  if (!index || !link.url || link.blockId) return null
  const target = wikiUrlToTarget(link.url)
  const colon = target.indexOf(':')
  if (colon <= 0) return null
  const reg = index.get(target.slice(0, colon))
  if (!reg) return null
  const id = target.slice(colon + 1)
  if (id === '' || /\s/.test(id) || id.includes('#') || id.endsWith('/') || id.startsWith('//')) {
    return null
  }
  return { reg, id }
}

function toView(resolution: InlineReferenceResolution | null | undefined): InlineReferenceView {
  if (!resolution || resolution.state !== 'resolved') return { kind: 'unresolved' }
  return { kind: 'resolved', label: resolution.label, status: resolution.status }
}

/**
 * Drive one chip's state: resolve the id, subscribe for live updates, and
 * report every state change through `onView`. Returns a `dispose` function.
 *
 * - Emits `loading` immediately.
 * - `resolve` may be sync or async; a sync throw or a rejection logs a warning
 *   and becomes `unresolved` (the chip shows the id). A never-resolving promise
 *   leaves the chip `loading`.
 * - `subscribe` failures are logged and ignored. A value pushed by the
 *   subscription wins over a later initial-resolve result, so a stale async
 *   answer cannot overwrite a live update.
 * - After `dispose`, nothing is reported and the host unsubscribe has been
 *   called (once).
 */
export function observeInlineReference(
  reg: InlineReferenceRegistration,
  id: string,
  onView: (view: InlineReferenceView) => void,
  warn: Warn = (message, ...args) => console.warn(`[inline-reference] ${message}`, ...args),
): () => void {
  let disposed = false
  let pushed = false
  let unsubscribe: (() => void) | undefined

  const emit = (view: InlineReferenceView) => {
    if (!disposed) onView(view)
  }

  emit({ kind: 'loading' })

  try {
    const result = reg.resolve(id)
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      ;(result as Promise<InlineReferenceResolution>).then(
        (resolution) => {
          if (!pushed) emit(toView(resolution))
        },
        (err: unknown) => {
          warn(`resolve("${id}") rejected for prefix "${reg.prefix}"`, err)
          if (!pushed) emit({ kind: 'unresolved' })
        },
      )
    } else {
      emit(toView(result as InlineReferenceResolution))
    }
  } catch (err) {
    warn(`resolve("${id}") threw for prefix "${reg.prefix}"`, err)
    emit({ kind: 'unresolved' })
  }

  if (typeof reg.subscribe === 'function') {
    try {
      const unsub = reg.subscribe(id, (resolution) => {
        if (disposed) return
        pushed = true
        emit(toView(resolution))
      })
      if (typeof unsub === 'function') unsubscribe = unsub
    } catch (err) {
      warn(`subscribe("${id}") threw for prefix "${reg.prefix}"`, err)
    }
  }

  return () => {
    if (disposed) return
    disposed = true
    const unsub = unsubscribe
    unsubscribe = undefined
    if (unsub) {
      try {
        unsub()
      } catch (err) {
        warn(`unsubscribe("${id}") threw for prefix "${reg.prefix}"`, err)
      }
    }
  }
}
