/**
 * The host seam for `@liminis/editor`.
 *
 * The package boundary is drawn at **persistence**: anything about text ranges,
 * marks, rendering and in-document UX lives in this package; storage, lifecycle,
 * identity and higher-level panels live in the embedding application. Everything
 * the package needs from its host crosses that seam through the interfaces below
 * (see ADR-075).
 *
 * Every member is optional and has a safe default (see `./defaults.ts`), so
 * `<Editor>` renders in a host that supplies nothing at all.
 */

import type { HostToUIMessage, UIToHostMessage } from '../types'

/** Minimal logging surface. Structurally compatible with liminis-app's `Logger`. */
export interface EditorLogger {
  debug: (...args: unknown[]) => void
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
  error: (...args: unknown[]) => void
}

/** Factory producing a namespaced logger, e.g. `createLogger('slashmd/App')`. */
export type EditorLoggerFactory = (namespace: string) => EditorLogger

/**
 * The channel through which the package talks to its embedding environment.
 *
 * Deliberately two methods: all higher-level helpers (`requestInit`,
 * `applyTextEdits`, `writeAsset`, `openLink`) are built on `postMessage`
 * inside the package, so every host adapter emits byte-identical payloads.
 */
export interface EditorHostBridge {
  postMessage(message: UIToHostMessage): void
  /** Subscribe to host → UI messages. Returns an unsubscribe function. */
  addMessageHandler(handler: (message: HostToUIMessage) => void): () => void
}

/**
 * Persistence and knowledge-graph services backing the correction feature.
 *
 * The in-editor correction UI is package-side; reading and writing the
 * corrections document and driving the knowledge tools stays host-side. That
 * split is the package boundary drawn at persistence (`docs/decisions/adr-075.md`):
 * this package renders and edits, and never decides where bytes live or which
 * knowledge pipeline consumes them.
 */
export interface CorrectionHostServices {
  /** Raw YAML text of the corrections file, or `null` when it does not exist. */
  readCorrections(): Promise<string | null>
  /** Persist the corrections file. The host owns mkdir and atomic-write semantics. */
  writeCorrections(yaml: string): Promise<void>
  /** Entity-name suggestions for an autocomplete query. */
  suggestEntities(query: string, numResults: number): Promise<string[]>
  /** Passage/source-name suggestions for an autocomplete query. */
  suggestPassages(query: string, numResults: number, minScore: number): Promise<string[]>
  /** Apply pending corrections to the knowledge graph. Resolves true on success. */
  applyCorrections(): Promise<boolean>
}

/**
 * The outcome of resolving one inline reference id (ADR-223).
 *
 * `state` is the only field the package interprets. `label` and `status` are
 * opaque display strings supplied by the host — the package attaches no
 * meaning to either (ADR-075).
 */
export interface InlineReferenceResolution {
  state: 'resolved' | 'unresolved'
  /** Display label. Ignored when `state` is `'unresolved'` (the chip shows the id). */
  label?: string
  /** Optional status text shown beside the label. Opaque to the package. */
  status?: string
}

/**
 * A host-registered inline reference type (ADR-223).
 *
 * A wikilink whose target is `<prefix>:<id>` renders as a live chip instead of
 * a link to a note. The stored form stays an ordinary wikilink.
 */
export interface InlineReferenceRegistration {
  /**
   * Exact, case-sensitive prefix: the text before the first `:` in the
   * wikilink target. Must be non-empty and contain neither `:` nor whitespace.
   */
  prefix: string
  /** Resolve an id to its display data. May be synchronous or asynchronous. */
  resolve(id: string): InlineReferenceResolution | Promise<InlineReferenceResolution>
  /**
   * Optional live updates for one id. Returns an unsubscribe function, which
   * the editor calls when the chip is removed, unmounted or re-resolved.
   */
  subscribe?(id: string, onChange: (resolution: InlineReferenceResolution) => void): () => void
  /** Called with the id when the user clicks the chip. */
  onClick(id: string): void
}

/** Everything the package may ask of its host. */
export interface EditorHostServices {
  /** Host message channel (Electron IPC in liminis-app). */
  bridge?: EditorHostBridge
  /** Namespaced logger factory. */
  logger?: EditorLoggerFactory
  /**
   * Resolve wiki-link targets to existing paths. Returns a map of target →
   * resolved path, or `null` for targets that do not resolve.
   */
  resolveWikiLinks?: (targets: string[]) => Promise<Record<string, string | null>>
  /** Subscribe to host-driven "scroll to this anchor" requests. */
  onScrollToAnchor?: (callback: (anchor: string) => void) => () => void
  /** Surface a user-visible error (a toast in liminis-app). */
  notifyError?: (message: string, description?: string) => void
  /** Correction persistence + knowledge-graph services. */
  corrections?: CorrectionHostServices
  /**
   * Resolve a workspace-global block reference (`file#^blockId`, #119) to
   * that block's current markdown content. Backs both transclusion
   * (`![[file#^id]]`) and existence-checking for block-scoped links
   * (`[[file#^id]]`) — see `TransclusionComponent`/`WikiLinkExistencePlugin`.
   *
   * Returns `null` when the file or block id does not resolve (FR-009); the
   * two are not distinguished here — a host that cares to tell them apart
   * can encode that in its own lookup, but the contract only needs
   * resolved-vs-not. Absent entirely (the default), transclusion renders an
   * "unresolved" placeholder rather than throwing (FR-008).
   */
  resolveTransclusion?: (file: string, blockId: string) => Promise<string | null>
  /**
   * Inline reference types (ADR-223). Absent (the default) means the feature
   * is off and every wikilink behaves as an ordinary note link. Read by
   * identity: change the registry by passing a new `services` object, and
   * memoize that object so chips are not re-resolved on every render.
   */
  inlineReferences?: readonly InlineReferenceRegistration[]
}

/** `EditorHostServices` with every member resolved to a concrete implementation. */
export type ResolvedEditorHostServices = Required<
  Pick<EditorHostServices, 'bridge' | 'logger' | 'notifyError'>
> &
  Pick<
    EditorHostServices,
    | 'resolveWikiLinks'
    | 'onScrollToAnchor'
    | 'corrections'
    | 'resolveTransclusion'
    | 'inlineReferences'
  >
