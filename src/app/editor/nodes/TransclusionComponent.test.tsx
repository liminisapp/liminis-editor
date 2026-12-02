import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, act, cleanup, waitFor } from '@testing-library/react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $getRoot, $createParagraphNode, LexicalEditor } from 'lexical';
import { EditorHostProvider } from '../../../host/context';
import type { EditorHostServices } from '../../../host/types';
import TransclusionComponent from './TransclusionComponent';
import { getTransclusionSnapshot } from './transclusion-registry';
import { editorNodes } from '../../mapper/__tests__/roundtrip-test-utils';

function Harness({
  file,
  blockId,
  editorRef,
}: {
  file: string;
  blockId: string;
  editorRef: { current: LexicalEditor | null };
}) {
  const [editor] = useLexicalComposerContext();
  editorRef.current = editor;
  return <TransclusionComponent file={file} blockId={blockId} nodeKey="fake-node-key" />;
}

function mountTransclusion(
  file: string,
  blockId: string,
  services: EditorHostServices | undefined,
  editorRef: { current: LexicalEditor | null },
) {
  return render(
    <EditorHostProvider services={services}>
      <LexicalComposer
        initialConfig={{
          namespace: 'transclusion-component-test',
          nodes: editorNodes,
          onError: (e) => {
            throw e;
          },
        }}
      >
        <Harness file={file} blockId={blockId} editorRef={editorRef} />
      </LexicalComposer>
    </EditorHostProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('TransclusionComponent (#119)', () => {
  // SC-003: <Editor> mounted with default (no-op) host services renders a
  // transclusion without throwing.
  it('renders an unresolved placeholder with no host services at all', async () => {
    const editorRef: { current: LexicalEditor | null } = { current: null };
    const { container } = mountTransclusion('notes.md', '01ABC', undefined, editorRef);

    await waitFor(() => {
      expect(container.querySelector('.editor-transclusion-unresolved')).not.toBeNull();
    });
  });

  it('shows a loading state before the resolver settles', () => {
    let resolveContent: (value: string | null) => void = () => {};
    const resolveTransclusion = vi.fn(
      () => new Promise<string | null>((resolve) => { resolveContent = resolve; }),
    );
    const editorRef: { current: LexicalEditor | null } = { current: null };
    const { container } = mountTransclusion('notes.md', '01ABC', { resolveTransclusion }, editorRef);

    expect(container.querySelector('.editor-transclusion-loading')).not.toBeNull();
    // Settle the pending promise so the test doesn't leak a dangling timer.
    resolveContent('done');
  });

  it('renders resolved content once the resolver settles', async () => {
    const resolveTransclusion = vi.fn(async () => 'Draft the boundary doc');
    const editorRef: { current: LexicalEditor | null } = { current: null };
    const { container } = mountTransclusion('notes.md', '01ABC', { resolveTransclusion }, editorRef);

    await waitFor(() => {
      expect(container.textContent).toContain('Draft the boundary doc');
    });
    expect(resolveTransclusion).toHaveBeenCalledWith('notes.md', '01ABC');
  });

  it('renders "unresolved" when the resolver cannot find the block', async () => {
    const resolveTransclusion = vi.fn(async () => null);
    const editorRef: { current: LexicalEditor | null } = { current: null };
    const { container } = mountTransclusion('notes.md', '01ABC', { resolveTransclusion }, editorRef);

    await waitFor(() => {
      expect(container.querySelector('.editor-transclusion-unresolved')).not.toBeNull();
    });
  });

  // #219: the context-menu plugin reads what the component committed.
  it('publishes its committed state to the registry and clears it on unmount', async () => {
    const resolveTransclusion = vi.fn(async () => '- [ ] Draft the boundary doc');
    const editorRef: { current: LexicalEditor | null } = { current: null };
    const { container, unmount } = mountTransclusion('notes.md', '01ABC', { resolveTransclusion }, editorRef);
    const editor = editorRef.current!;

    // Before the first resolve commits there is no snapshot.
    expect(getTransclusionSnapshot(editor, 'fake-node-key')).toBeUndefined();

    await waitFor(() => {
      expect(container.textContent).toContain('Draft the boundary doc');
    });
    expect(getTransclusionSnapshot(editor, 'fake-node-key')).toEqual({
      kind: 'resolved',
      plainText: 'Draft the boundary doc',
      blockType: 'task-item',
    });

    unmount();
    expect(getTransclusionSnapshot(editor, 'fake-node-key')).toBeUndefined();
  });

  it('publishes a non-resolved snapshot without text or block type', async () => {
    const resolveTransclusion = vi.fn(async () => null);
    const editorRef: { current: LexicalEditor | null } = { current: null };
    mountTransclusion('notes.md', '01ABC', { resolveTransclusion }, editorRef);

    await waitFor(() => {
      expect(getTransclusionSnapshot(editorRef.current!, 'fake-node-key')).toEqual({ kind: 'unresolved' });
    });
  });

  // SC-002: a change to the source block's content is reflected once the
  // transcluding document re-renders — here, driven by any editor update,
  // not just a remount.
  it('re-resolves and reflects updated content after the document changes', async () => {
    // A mutable "source of truth" rather than counting calls: the initial
    // Lexical editor-state population can itself fire the update listener
    // before the test's own explicit update, so asserting on call count is
    // flaky. Returning the same value until the test flips it is not.
    let currentContent = '- [ ] Draft the boundary doc';
    const resolveTransclusion = vi.fn(async () => currentContent);
    const editorRef: { current: LexicalEditor | null } = { current: null };
    const { container } = mountTransclusion('notes.md', '01ABC', { resolveTransclusion }, editorRef);

    await waitFor(() => {
      expect(container.textContent).toContain('Draft the boundary doc');
    });
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(false);

    // Simulate the source block changing and the transcluding document
    // re-rendering: any dirty editor update should trigger re-resolution.
    currentContent = '- [x] Draft the boundary doc';
    await act(async () => {
      editorRef.current!.update(() => {
        $getRoot().append($createParagraphNode());
      });
    });

    await waitFor(() => {
      const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
      expect(checkbox?.checked).toBe(true);
    });
  });

  it('debounces re-resolution across a burst of rapid document updates', async () => {
    // Without debouncing, N dirty updates in quick succession would each
    // fire their own resolver call — an I/O-bound host resolver invoked
    // once per keystroke per visible transclusion. WikiLinkExistencePlugin
    // already debounces its own resolver for the same reason; this pins
    // the same behavior here.
    const resolveTransclusion = vi.fn(async () => 'content');
    const editorRef: { current: LexicalEditor | null } = { current: null };
    mountTransclusion('notes.md', '01ABC', { resolveTransclusion }, editorRef);

    await waitFor(() => expect(resolveTransclusion).toHaveBeenCalledTimes(1));

    await act(async () => {
      for (let i = 0; i < 5; i++) {
        editorRef.current!.update(() => {
          $getRoot().append($createParagraphNode());
        });
      }
    });

    // The burst above should coalesce into at most one additional resolve,
    // not one per update, once the debounce window elapses.
    await new Promise((r) => setTimeout(r, 400));
    expect(resolveTransclusion.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('never throws when the resolver rejects', async () => {
    const resolveTransclusion = vi.fn(async () => {
      throw new Error('boom');
    });
    const editorRef: { current: LexicalEditor | null } = { current: null };
    const { container } = mountTransclusion('notes.md', '01ABC', { resolveTransclusion }, editorRef);

    await waitFor(() => {
      expect(container.querySelector('.editor-transclusion-unresolved')).not.toBeNull();
    });
  });
  // #192: the source badge renders from props, so it is present in every
  // resolved state and survives a debounced re-resolve.
  describe('source badge (#192)', () => {
    const badge = (c: HTMLElement) => c.querySelector<HTMLAnchorElement>('a.editor-transclusion-source');

    it('shows the badge after resolve, pointing at the source file and block', async () => {
      const resolveTransclusion = vi.fn(async () => 'Draft the boundary doc');
      const editorRef: { current: LexicalEditor | null } = { current: null };
      const { container } = mountTransclusion('daily/sync.md', '01ABC', { resolveTransclusion }, editorRef);

      await waitFor(() => expect(container.textContent).toContain('Draft the boundary doc'));
      expect(badge(container)?.getAttribute('data-href')).toBe('daily/sync.md');
      expect(badge(container)?.getAttribute('data-block-id')).toBe('01ABC');
    });

    it('shows the badge when the block is unresolved', async () => {
      const resolveTransclusion = vi.fn(async () => null);
      const editorRef: { current: LexicalEditor | null } = { current: null };
      const { container } = mountTransclusion('daily/sync.md', '01ABC', { resolveTransclusion }, editorRef);

      await waitFor(() => {
        expect(container.querySelector('.editor-transclusion-unresolved')).not.toBeNull();
      });
      expect(badge(container)?.getAttribute('data-block-id')).toBe('01ABC');
    });

    it('shows no badge while loading', () => {
      const resolveTransclusion = vi.fn(() => new Promise<string | null>(() => {}));
      const editorRef: { current: LexicalEditor | null } = { current: null };
      const { container } = mountTransclusion('daily/sync.md', '01ABC', { resolveTransclusion }, editorRef);
      expect(badge(container)).toBeNull();
    });

    it('keeps the badge across a debounced re-resolve with changed source content', async () => {
      let currentContent = 'first version';
      const resolveTransclusion = vi.fn(async () => currentContent);
      const editorRef: { current: LexicalEditor | null } = { current: null };
      const { container } = mountTransclusion('daily/sync.md', '01ABC', { resolveTransclusion }, editorRef);

      await waitFor(() => expect(container.textContent).toContain('first version'));
      expect(badge(container)).not.toBeNull();

      currentContent = 'second version';
      await act(async () => {
        editorRef.current!.update(() => {
          $getRoot().append($createParagraphNode());
        });
      });

      await waitFor(() => expect(container.textContent).toContain('second version'));
      expect(badge(container)?.getAttribute('data-href')).toBe('daily/sync.md');
      expect(badge(container)?.getAttribute('data-block-id')).toBe('01ABC');
    });
  });
});
