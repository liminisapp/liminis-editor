import { LinkNode, SerializedLinkNode } from '@lexical/link';
import { $isElementNode, $isTextNode, DOMConversionMap, DOMConversionOutput, EditorConfig, LexicalNode } from 'lexical';

/**
 * What the author actually wrote inside `[[…]]`, plus a snapshot of the
 * derived link state it was recorded alongside (#227).
 *
 * The first group is the *original wikilink text*: an unedited genuine
 * wikilink is re-emitted from it byte-for-byte, independent of the shape of
 * the derived `url`. The second group is the *snapshot* used to decide, at
 * export, whether the user has since edited the link (any difference means the
 * record is stale and is not reused verbatim — the link is rebuilt from its
 * current state but stays a wikilink, and keeps its embed marker, ADR-227).
 *
 * Absent (`null`) on a link that was not imported from `[[…]]` syntax, and on
 * state saved before this field existed — both take the derivation path.
 */
export interface WikiLinkSource {
  /** Raw target as written, including any `.md` suffix, excluding `#^blockId` and alias. */
  target: string;
  /** `#^blockId` fragment, if written. */
  blockId?: string;
  /** Alias as written; present means an alias token was written (`''` = empty alias `[[t|]]`). */
  alias?: string;
  /** The link was written as `![[…]]` (embed marker without a block id). */
  embed?: true;
  /** Snapshot: `getURL()` when recorded. */
  url: string;
  /** Snapshot: `getTextContent()` when recorded. */
  text: string;
  /** Snapshot: signature of every child's text format when recorded (see `linkFormatSignature`). */
  formats: string;
}

export type SerializedCustomLinkNode = SerializedLinkNode & {
  /** Original wikilink text record (#227). Omitted when absent. */
  wikiSource?: WikiLinkSource;
  wikiAliasState?: 'empty';
  wikiLinkOrigin?: true;
  /** Obsidian-style `#^blockId` fragment (#119), carried as a field separate
   * from `url` so it never has to round-trip through the lossy `.md#`
   * URL-string channel the plain anchor-link path uses. */
  blockId?: string;
};

/**
 * CustomLinkNode - Extends Lexical's LinkNode to prevent VS Code webview link interception
 *
 * The standard LinkNode renders `<a href="...">` which VS Code webviews intercept and
 * open automatically on click. This custom node renders `<a data-href="...">` instead,
 * allowing us to control navigation via JavaScript (Cmd+click to open).
 */
export class CustomLinkNode extends LinkNode {
  /** @internal */
  __wikiAliasState: 'empty' | null;
  /**
   * Whether this link was parsed from genuine `[[target]]` / `[[target|alias]]`
   * wiki-link syntax, as opposed to a standard `[text](url)` link whose URL
   * merely looks wiki-link-shaped. Export (`convertLinkNode` in
   * `lexicalToMdast.ts`) always promotes a node with this flag set back to
   * wiki-link syntax, regardless of `wikiLinkPromotionMode` — an opted-out
   * host still must not corrupt a document's existing wiki-links (liminis#951).
   * @internal
   */
  __wikiLinkOrigin: boolean;
  /**
   * Obsidian-style `#^blockId` fragment (#119), when this link is a
   * block-scoped wiki-link (`[[file#^id]]`). `null` for an ordinary
   * file-only or heading-anchor wiki-link. Deliberately a field separate
   * from `__url` — see `mdastToLexical.ts`/`lexicalToMdast.ts` for why.
   * @internal
   */
  __blockId: string | null;
  /**
   * Original wikilink text and the derived state it was recorded alongside
   * (#227). `null` when the link was not imported from `[[…]]` syntax.
   * @internal
   */
  __wikiSource: WikiLinkSource | null;

  constructor(
    url: string,
    attributes?: { rel?: null | string; target?: null | string; title?: null | string },
    key?: string
  ) {
    super(url, attributes, key);
    this.__wikiAliasState = null;
    this.__wikiLinkOrigin = false;
    this.__blockId = null;
    this.__wikiSource = null;
  }

  static getType(): string {
    return 'link';  // Use same type to replace the default LinkNode
  }

  static clone(node: CustomLinkNode): CustomLinkNode {
    const cloned = new CustomLinkNode(
      node.__url,
      { rel: node.__rel, target: node.__target, title: node.__title },
      node.__key
    );
    cloned.__wikiAliasState = node.__wikiAliasState;
    cloned.__wikiLinkOrigin = node.__wikiLinkOrigin;
    cloned.__blockId = node.__blockId;
    cloned.__wikiSource = node.__wikiSource;
    return cloned;
  }

  createDOM(config: EditorConfig): HTMLAnchorElement {
    void config;
    const element = document.createElement('a');
    // Store URL in data-href instead of href to prevent webview interception
    element.setAttribute('data-href', this.__url);
    if (this.__target !== null) {
      element.target = this.__target;
    }
    if (this.__rel !== null) {
      element.rel = this.__rel;
    }
    if (this.__title !== null) {
      element.title = this.__title;
    }
    // Add visual styling class
    element.className = 'editor-link';
    
    // Mark wiki-links (internal .md links) with a data attribute
    // This allows the WikiLinkExistencePlugin to check and style broken links
    if (this.isWikiLink()) {
      element.setAttribute('data-wiki-link', 'true');
      element.setAttribute('data-wiki-target', this.__url);
      if (this.__blockId) {
        element.setAttribute('data-block-id', this.__blockId);
      }
    } else if (this.isExternalLink()) {
      // External links get blue styling to differentiate from wiki-links
      element.classList.add('editor-link-external');
    }
    return element;
  }
  
  /**
   * Check if this link is a wiki-link (internal markdown file)
   */
  isWikiLink(): boolean {
    const url = this.__url;
    // Wiki-links are internal paths that don't start with http/https/mailto
    // and typically end in .md or have no extension
    return !url.startsWith('http://') &&
           !url.startsWith('https://') &&
           !url.startsWith('mailto:') &&
           !url.startsWith('#');
  }

  /**
   * Check if this link is an external link (http/https/mailto)
   */
  isExternalLink(): boolean {
    const url = this.__url;
    return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('mailto:');
  }

  updateDOM(
    prevNode: CustomLinkNode,
    anchor: HTMLAnchorElement,
    config: EditorConfig
  ): boolean {
    void config;
    const url = this.__url;
    const target = this.__target;
    const rel = this.__rel;
    const title = this.__title;
    if (url !== prevNode.__url) {
      anchor.setAttribute('data-href', url);
      // Update wiki-link attributes and external link class when URL changes
      if (this.isWikiLink()) {
        anchor.setAttribute('data-wiki-link', 'true');
        anchor.setAttribute('data-wiki-target', url);
        anchor.classList.remove('editor-link-external');
      } else {
        anchor.removeAttribute('data-wiki-link');
        anchor.removeAttribute('data-wiki-target');
        anchor.removeAttribute('data-block-id');
        anchor.classList.remove('editor-link-broken');
        if (this.isExternalLink()) {
          anchor.classList.add('editor-link-external');
        } else {
          anchor.classList.remove('editor-link-external');
        }
      }
    }
    if (this.__blockId !== prevNode.__blockId) {
      if (this.__blockId && this.isWikiLink()) {
        anchor.setAttribute('data-block-id', this.__blockId);
      } else {
        anchor.removeAttribute('data-block-id');
      }
    }
    if (target !== prevNode.__target) {
      if (target) {
        anchor.target = target;
      } else {
        anchor.removeAttribute('target');
      }
    }
    if (rel !== prevNode.__rel) {
      if (rel) {
        anchor.rel = rel;
      } else {
        anchor.removeAttribute('rel');
      }
    }
    if (title !== prevNode.__title) {
      if (title) {
        anchor.title = title;
      } else {
        anchor.removeAttribute('title');
      }
    }
    return false;
  }

  static importDOM(): DOMConversionMap | null {
    return {
      a: (node: Node) => {
        void node;
        return {
          conversion: convertAnchorElement,
          priority: 1,
        };
      },
    };
  }

  static importJSON(serializedNode: SerializedCustomLinkNode): CustomLinkNode {
    const node = $createCustomLinkNode(serializedNode.url, {
      rel: serializedNode.rel,
      target: serializedNode.target,
      title: serializedNode.title,
    });
    if (serializedNode.wikiAliasState === 'empty') {
      node.__wikiAliasState = 'empty';
    }
    if (serializedNode.wikiLinkOrigin) {
      node.__wikiLinkOrigin = true;
    }
    if (serializedNode.blockId) {
      node.__blockId = serializedNode.blockId;
    }
    if (serializedNode.wikiSource) {
      node.__wikiSource = { ...serializedNode.wikiSource };
    }
    node.setFormat(serializedNode.format);
    node.setIndent(serializedNode.indent);
    node.setDirection(serializedNode.direction);
    return node;
  }

  exportJSON(): SerializedCustomLinkNode {
    return {
      ...super.exportJSON(),
      type: 'link',
      version: 1,
      wikiAliasState: this.__wikiAliasState ?? undefined,
      wikiLinkOrigin: this.__wikiLinkOrigin ? true : undefined,
      blockId: this.__blockId ?? undefined,
      wikiSource: this.__wikiSource ? { ...this.__wikiSource } : undefined,
    };
  }

  setWikiAliasState(state: 'empty' | null): void {
    const writable = this.getWritable();
    writable.__wikiAliasState = state;
  }

  getWikiAliasState(): 'empty' | null {
    return this.__wikiAliasState ?? null;
  }

  setWikiLinkOrigin(origin: boolean): void {
    const writable = this.getWritable();
    writable.__wikiLinkOrigin = origin;
  }

  getWikiLinkOrigin(): boolean {
    return this.__wikiLinkOrigin;
  }

  setBlockId(blockId: string | null): void {
    const writable = this.getWritable();
    writable.__blockId = blockId;
  }

  getBlockId(): string | null {
    return this.__blockId;
  }

  setWikiSource(source: WikiLinkSource | null): void {
    const writable = this.getWritable();
    writable.__wikiSource = source;
  }

  getWikiSource(): WikiLinkSource | null {
    return this.getLatest().__wikiSource ?? null;
  }
}

function convertAnchorElement(domNode: Node): DOMConversionOutput {
  let node: CustomLinkNode | null = null;
  if (domNode instanceof HTMLAnchorElement) {
    // Check data-href first (our custom attribute), then fall back to href
    const url = domNode.getAttribute('data-href') || domNode.getAttribute('href');
    if (url) {
      node = $createCustomLinkNode(url, {
        rel: domNode.getAttribute('rel'),
        target: domNode.getAttribute('target'),
        title: domNode.getAttribute('title'),
      });
      const blockId = domNode.getAttribute('data-block-id');
      if (blockId) {
        node.__blockId = blockId;
      }
    }
  }
  return { node };
}

export function $createCustomLinkNode(
  url: string,
  attributes?: {
    rel?: null | string;
    target?: null | string;
    title?: null | string;
  }
): CustomLinkNode {
  const node = new CustomLinkNode(url, attributes);
  node.__wikiAliasState = null;
  return node;
}

export function $isCustomLinkNode(node: LexicalNode | null | undefined): node is CustomLinkNode {
  return node instanceof CustomLinkNode;
}

/**
 * Signature of the link's text formatting, e.g. `0,1` for a plain run followed
 * by a bold one. A non-text leaf contributes `x`. Part of the edit-detection
 * snapshot: toggling bold on the link text changes it (#227).
 *
 * Deliberately blind to *how* the runs are split: element wrappers (a live
 * annotation `MarkNode`) are descended into and consecutive runs with the same
 * format are merged. Wrapping part of the link text in a mark splits one
 * `TextNode` into several same-format siblings, and a mark must never change
 * what is serialized — `mark-transparency-corpus.test.ts`.
 */
function linkFormatSignature(link: CustomLinkNode): string {
  const runs: string[] = [];
  const visit = (node: LexicalNode): void => {
    if ($isTextNode(node)) {
      runs.push(String(node.getFormat()));
    } else if ($isElementNode(node)) {
      node.getChildren().forEach(visit);
    } else {
      runs.push('x');
    }
  };
  link.getChildren().forEach(visit);
  return runs.filter((run, i) => i === 0 || run !== runs[i - 1] || run === 'x').join(',');
}

/**
 * The derived state a {@link WikiLinkSource} is recorded alongside. Call after
 * the link's children have been appended.
 */
export function $wikiLinkSnapshot(link: CustomLinkNode): Pick<WikiLinkSource, 'url' | 'text' | 'formats'> {
  return {
    url: link.getURL(),
    text: link.getTextContent(),
    formats: linkFormatSignature(link),
  };
}

/**
 * The link's original wikilink text record, or `null` when there is none or it
 * is stale. Stale means the user changed the link since it was recorded — its
 * URL, visible text, text formatting or block id no longer match the snapshot
 * — in which case the record must not be reused verbatim; export rebuilds the
 * wikilink from its current state, keeping the embed marker (ADR-227, FR-006).
 */
export function $getCurrentWikiSource(link: CustomLinkNode): WikiLinkSource | null {
  const source = link.getWikiSource();
  if (!source) return null;
  const now = $wikiLinkSnapshot(link);
  if (now.url !== source.url || now.text !== source.text || now.formats !== source.formats) {
    return null;
  }
  if ((link.getBlockId() ?? null) !== (source.blockId ?? null)) return null;
  return source;
}
