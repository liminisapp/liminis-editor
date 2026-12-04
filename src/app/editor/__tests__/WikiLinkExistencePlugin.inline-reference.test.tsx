/**
 * WikiLinkExistencePlugin × inline references (ADR-223 / FR-009): registered
 * references are skipped and never flagged broken; unregistered `prefix:id`
 * notes are still checked; a registry change re-evaluates in both directions.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $createParagraphNode, $createTextNode, $getRoot, type LexicalEditor } from 'lexical';
import { EditorHostProvider } from '../../../host/context';
import type { EditorHostServices } from '../../../host/types';
import { $createCustomLinkNode } from '../nodes';
import { WikiLinkExistencePlugin } from '../WikiLinkExistencePlugin';
import { editorNodes } from '../../mapper/__tests__/roundtrip-test-utils';

function Capture({ onReady }: { onReady: (e: LexicalEditor) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => onReady(editor), [editor, onReady]);
  return null;
}

function Harness({ services, onReady }: { services: EditorHostServices; onReady: (e: LexicalEditor) => void }) {
  return (
    <EditorHostProvider services={services}>
      <LexicalComposer
        initialConfig={{ namespace: 'existence-ref-test', nodes: editorNodes, onError: (e) => { throw e; } }}
      >
        <RichTextPlugin
          contentEditable={<ContentEditable />}
          placeholder={null}
          ErrorBoundary={({ children }) => <>{children}</>}
        />
        <Capture onReady={onReady} />
        <WikiLinkExistencePlugin />
      </LexicalComposer>
    </EditorHostProvider>
  );
}

const reg = { prefix: 'work', resolve: () => ({ state: 'resolved' as const, label: 'L' }), onClick: () => {} };

async function mount(services: EditorHostServices) {
  let editor!: LexicalEditor;
  const onReady = (e: LexicalEditor) => {
    editor = e;
  };
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(<Harness services={services} onReady={onReady} />);
  });
  await act(async () => {
    editor.update(() => {
      const p = $createParagraphNode();
      for (const [url, text] of [
        ['work:wi-x.md', 'work:wi-x'],
        ['other:wi-y.md', 'other:wi-y'],
      ]) {
        const link = $createCustomLinkNode(url);
        link.append($createTextNode(text));
        p.append(link, $createTextNode(' '));
      }
      $getRoot().clear().append(p);
    });
  });
  const anchor = (target: string) =>
    view.container.querySelector<HTMLAnchorElement>(`a[data-wiki-target="${target}"]`)!;
  return {
    anchor,
    setServices: async (s: EditorHostServices) => {
      await act(async () => view.rerender(<Harness services={s} onReady={onReady} />));
    },
  };
}

afterEach(() => cleanup());

describe('WikiLinkExistencePlugin with inline references', () => {
  it('skips registered references, still checks unregistered prefix:id links', async () => {
    const resolveWikiLinks = vi.fn(async (targets: string[]) =>
      Object.fromEntries(targets.map((t) => [t, null])),
    );
    const m = await mount({ resolveWikiLinks, inlineReferences: [reg] });
    await waitFor(() => expect(resolveWikiLinks).toHaveBeenCalled());
    expect(resolveWikiLinks).toHaveBeenCalledWith(['other:wi-y.md']);
    await waitFor(() => expect(m.anchor('other:wi-y.md').classList.contains('editor-link-broken')).toBe(true));
    expect(m.anchor('work:wi-x.md').classList.contains('editor-link-broken')).toBe(false);
  });

  it('checks `work:` links as ordinary notes when no prefix is registered', async () => {
    const resolveWikiLinks = vi.fn(async (targets: string[]) =>
      Object.fromEntries(targets.map((t) => [t, null])),
    );
    const m = await mount({ resolveWikiLinks });
    await waitFor(() => expect(m.anchor('work:wi-x.md').classList.contains('editor-link-broken')).toBe(true));
    expect(resolveWikiLinks.mock.calls[0][0].sort()).toEqual(['other:wi-y.md', 'work:wi-x.md']);
  });

  it('registering a prefix un-flags a broken link; removing it re-checks', async () => {
    const resolveWikiLinks = vi.fn(async (targets: string[]) =>
      Object.fromEntries(targets.map((t) => [t, null])),
    );
    const m = await mount({ resolveWikiLinks });
    await waitFor(() => expect(m.anchor('work:wi-x.md').classList.contains('editor-link-broken')).toBe(true));

    await m.setServices({ resolveWikiLinks, inlineReferences: [reg] });
    await waitFor(() => expect(m.anchor('work:wi-x.md').classList.contains('editor-link-broken')).toBe(false));

    await m.setServices({ resolveWikiLinks });
    await waitFor(() => expect(m.anchor('work:wi-x.md').classList.contains('editor-link-broken')).toBe(true));
  });

  it('un-flags even when every link in the document is a reference', async () => {
    const resolveWikiLinks = vi.fn(async (targets: string[]) =>
      Object.fromEntries(targets.map((t) => [t, null])),
    );
    const m = await mount({ resolveWikiLinks });
    await waitFor(() => expect(m.anchor('work:wi-x.md').classList.contains('editor-link-broken')).toBe(true));
    await m.setServices({
      resolveWikiLinks,
      inlineReferences: [reg, { ...reg, prefix: 'other' }],
    });
    await waitFor(() => expect(m.anchor('work:wi-x.md').classList.contains('editor-link-broken')).toBe(false));
    expect(m.anchor('other:wi-y.md').classList.contains('editor-link-broken')).toBe(false);
  });
});
