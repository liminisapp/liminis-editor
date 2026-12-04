/**
 * InlineReferencePlugin (ADR-223): chip rendering over the existing wikilink
 * anchor, live updates, click → host, subscription lifecycle, runtime registry
 * changes and atomic deletion. The Lexical text child must never change.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $setSelection,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  type LexicalEditor,
  type ParagraphNode,
} from 'lexical';
import { EditorHostProvider } from '../../../host/context';
import type {
  EditorHostServices,
  InlineReferenceRegistration,
  InlineReferenceResolution,
} from '../../../host/types';
import type { UIToHostMessage } from '../../../types';
import { $createCustomLinkNode } from '../nodes';
import { LinkClickPlugin } from '../LinkClickPlugin';
import { InlineReferencePlugin } from '../InlineReferencePlugin';
import { editorNodes } from '../../mapper/__tests__/roundtrip-test-utils';

function Capture({ onReady }: { onReady: (e: LexicalEditor) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => onReady(editor), [editor, onReady]);
  return null;
}

const resolved = (label: string, status?: string): InlineReferenceResolution => ({
  state: 'resolved',
  label,
  status,
});

function makeReg(overrides: Partial<InlineReferenceRegistration> = {}): InlineReferenceRegistration {
  return {
    prefix: 'work',
    resolve: () => resolved('Fix login', 'In progress'),
    onClick: () => {},
    ...overrides,
  };
}

function Harness({
  services,
  editable,
  onReady,
}: {
  services: EditorHostServices;
  editable: boolean;
  onReady: (e: LexicalEditor) => void;
}) {
  return (
    <EditorHostProvider services={services}>
      <LexicalComposer
        initialConfig={{
          namespace: 'inline-reference-test',
          nodes: editorNodes,
          editable,
          onError: (e) => {
            throw e;
          },
        }}
      >
        <RichTextPlugin
          contentEditable={<ContentEditable />}
          placeholder={null}
          ErrorBoundary={({ children }) => <>{children}</>}
        />
        <Capture onReady={onReady} />
        <InlineReferencePlugin />
        <LinkClickPlugin editable={editable} />
      </LexicalComposer>
    </EditorHostProvider>
  );
}

async function mount(initial: EditorHostServices, editable = true) {
  let editor!: LexicalEditor;
  const posted: UIToHostMessage[] = [];
  const bridge = { postMessage: (m: UIToHostMessage) => posted.push(m), addMessageHandler: () => () => {} };
  const withBridge = (s: EditorHostServices) => ({ bridge, ...s });
  const onReady = (e: LexicalEditor) => {
    editor = e;
  };
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(<Harness services={withBridge(initial)} editable={editable} onReady={onReady} />);
  });
  return {
    editor,
    container: view.container,
    posted,
    setServices: async (s: EditorHostServices) => {
      await act(async () => {
        view.rerender(<Harness services={withBridge(s)} editable={editable} onReady={onReady} />);
      });
    },
    unmount: async () => {
      await act(async () => view.unmount());
    },
  };
}

/** Insert `before [[target]] after` with the link's text child equal to its target. */
async function setLinks(editor: LexicalEditor, ...targets: [url: string, text: string][]) {
  await act(async () => {
    editor.update(() => {
      const p = $createParagraphNode();
      for (const [url, text] of targets) {
        p.append($createTextNode('x '));
        const link = $createCustomLinkNode(url);
        link.append($createTextNode(text));
        p.append(link);
      }
      p.append($createTextNode(' y'));
      $getRoot().clear().append(p);
    });
  });
}

const paragraph = () => $getRoot().getFirstChild() as ParagraphNode;

const anchors = (c: HTMLElement) => [...c.querySelectorAll<HTMLAnchorElement>('a[data-wiki-link="true"]')];

afterEach(() => cleanup());

describe('InlineReferencePlugin', () => {
  it('renders a registered reference as a resolved chip with label and status', async () => {
    const { editor, container } = await mount({ inlineReferences: [makeReg()] });
    await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
    const [a] = anchors(container);
    expect(a.getAttribute('data-inline-ref')).toBe('work');
    expect(a.getAttribute('data-ref-id')).toBe('wi-x');
    expect(a.getAttribute('data-ref-state')).toBe('resolved');
    expect(a.getAttribute('data-ref-label')).toBe('Fix login');
    expect(a.getAttribute('data-ref-status')).toBe('In progress');
    expect(a.getAttribute('role')).toBe('button');
    expect(a.getAttribute('contenteditable')).toBe('false');
    expect(a.classList.contains('editor-inline-ref')).toBe(true);
  });

  it('leaves unregistered, spaced and plain wikilinks as ordinary links', async () => {
    const { editor, container } = await mount({ inlineReferences: [makeReg()] });
    await setLinks(editor, ['other:wi-x.md', 'other:wi-x'], ['work: spaced.md', 'work: spaced'], ['notes.md', 'notes']);
    for (const a of anchors(container)) {
      expect(a.hasAttribute('data-inline-ref')).toBe(false);
      expect(a.hasAttribute('tabindex')).toBe(false);
      expect(a.classList.contains('editor-inline-ref')).toBe(false);
    }
  });

  it('is a no-op when the host registers nothing', async () => {
    const { editor, container } = await mount({});
    await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
    expect(anchors(container)[0].hasAttribute('data-inline-ref')).toBe(false);
  });

  it('shows a loading state first, then the async result', async () => {
    let finish!: (r: InlineReferenceResolution) => void;
    const reg = makeReg({ resolve: () => new Promise((r) => (finish = r)) });
    const { editor, container } = await mount({ inlineReferences: [reg] });
    await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
    const [a] = anchors(container);
    expect(a.getAttribute('data-ref-state')).toBe('loading');
    expect(a.getAttribute('data-ref-label')).toBe('wi-x');
    await act(async () => finish(resolved('Done thing')));
    expect(a.getAttribute('data-ref-state')).toBe('resolved');
    expect(a.getAttribute('data-ref-label')).toBe('Done thing');
  });

  it('updates the chip when the host subscription fires, without editing the document', async () => {
    let push!: (r: InlineReferenceResolution) => void;
    const reg = makeReg({
      subscribe: (_id, cb) => {
        push = cb;
        return () => {};
      },
    });
    const { editor, container } = await mount({ inlineReferences: [reg] });
    await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
    const before = JSON.stringify(editor.getEditorState().toJSON());
    await act(async () => push(resolved('Renamed', 'Done')));
    const [a] = anchors(container);
    expect(a.getAttribute('data-ref-label')).toBe('Renamed');
    expect(a.getAttribute('data-ref-status')).toBe('Done');
    expect(JSON.stringify(editor.getEditorState().toJSON())).toBe(before);
  });

  it('shows an unresolved chip with the id and never alters the Lexical text', async () => {
    const reg = makeReg({ resolve: () => ({ state: 'unresolved', label: 'ignored' }) });
    const { editor, container } = await mount({ inlineReferences: [reg] });
    await setLinks(editor, ['work:wi-gone.md', 'work:wi-gone']);
    const [a] = anchors(container);
    expect(a.getAttribute('data-ref-state')).toBe('unresolved');
    expect(a.getAttribute('data-ref-label')).toBe('wi-gone');
    expect(a.textContent).toBe('work:wi-gone');
    editor.getEditorState().read(() => {
      expect($getRoot().getTextContent()).toBe('x work:wi-gone y');
    });
  });

  it('survives a throwing resolver and shows the id', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reg = makeReg({
      resolve: () => {
        throw new Error('boom');
      },
    });
    const { editor, container } = await mount({ inlineReferences: [reg] });
    await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
    expect(anchors(container)[0].getAttribute('data-ref-state')).toBe('unresolved');
    warn.mockRestore();
  });

  describe('click', () => {
    it.each([
      ['editable plain click', true, {}],
      ['editable meta click', true, { metaKey: true }],
      ['read-only plain click', false, {}],
    ])('%s calls the host once and never opens a link', async (_name, editable, init) => {
      const onClick = vi.fn();
      const { editor, container, posted } = await mount({ inlineReferences: [makeReg({ onClick })] }, editable);
      await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
      fireEvent.click(anchors(container)[0], init);
      expect(onClick).toHaveBeenCalledOnce();
      expect(onClick).toHaveBeenCalledWith('wi-x');
      expect(posted).toEqual([]);
    });

    it('an unregistered link still opens through the file flow', async () => {
      const onClick = vi.fn();
      const { editor, container, posted } = await mount({ inlineReferences: [makeReg({ onClick })] }, false);
      await setLinks(editor, ['other:wi-x.md', 'other:wi-x']);
      fireEvent.click(anchors(container)[0]);
      expect(onClick).not.toHaveBeenCalled();
      expect(posted).toEqual([{ type: 'OPEN_LINK', url: 'other:wi-x.md' }]);
    });

    it('a spaced target stays an ordinary link even when the prefix is registered', async () => {
      const onClick = vi.fn();
      const { editor, container, posted } = await mount({ inlineReferences: [makeReg({ onClick })] }, false);
      await setLinks(editor, ['work: spaced.md', 'work: spaced']);
      fireEvent.click(anchors(container)[0]);
      expect(onClick).not.toHaveBeenCalled();
      expect(posted).toEqual([{ type: 'OPEN_LINK', url: 'work: spaced.md' }]);
    });

    it('is keyboard-operable: focusable, and Enter / Space on the chip call the host', async () => {
      const onClick = vi.fn();
      const { editor, container, posted } = await mount({ inlineReferences: [makeReg({ onClick })] }, false);
      await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
      const chip = anchors(container)[0];
      expect(chip.getAttribute('tabindex')).toBe('0');
      fireEvent.keyDown(chip, { key: 'Enter' });
      fireEvent.keyDown(chip, { key: ' ' });
      fireEvent.keyDown(chip, { key: 'a' });
      fireEvent.keyDown(chip, { key: 'Enter', metaKey: true });
      expect(onClick).toHaveBeenCalledTimes(2);
      expect(onClick).toHaveBeenCalledWith('wi-x');
      expect(posted).toEqual([]);
    });

    it('a mouse press on a chip does not take focus off the editor', async () => {
      const { editor, container } = await mount({ inlineReferences: [makeReg()] });
      await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
      // fireEvent returns false when the default action was prevented, which is
      // what stops the browser focusing the (tabindex) anchor on mousedown.
      expect(fireEvent.mouseDown(anchors(container)[0], { button: 0 })).toBe(false);
      expect(fireEvent.mouseDown(container.querySelector('[contenteditable="true"]')!, { button: 0 })).toBe(true);
    });

    it('Enter in the editable root (caret, not chip focus) is not intercepted', async () => {
      const onClick = vi.fn();
      const { editor, container } = await mount({ inlineReferences: [makeReg({ onClick })] });
      await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
      fireEvent.keyDown(container.querySelector('[contenteditable="true"]')!, { key: 'Enter' });
      expect(onClick).not.toHaveBeenCalled();
    });

    it('a throwing onClick does not escape', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const onClick = vi.fn(() => {
        throw new Error('x');
      });
      const { editor, container } = await mount({ inlineReferences: [makeReg({ onClick })] });
      await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
      expect(() => fireEvent.click(anchors(container)[0])).not.toThrow();
      warn.mockRestore();
    });
  });

  describe('subscription lifecycle', () => {
    const subscribing = () => {
      const unsubscribe = vi.fn();
      const subscribe = vi.fn((_id: string, _cb: unknown) => unsubscribe);
      return { reg: makeReg({ subscribe }), subscribe, unsubscribe };
    };

    it('releases the subscription when the node is removed', async () => {
      const { reg, subscribe, unsubscribe } = subscribing();
      const { editor } = await mount({ inlineReferences: [reg] });
      await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
      expect(subscribe).toHaveBeenCalledTimes(1);
      await act(async () => {
        editor.update(() => $getRoot().clear().append($createParagraphNode()));
      });
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    });

    it('releases the subscription on unmount', async () => {
      const { reg, unsubscribe } = subscribing();
      const { editor, unmount } = await mount({ inlineReferences: [reg] });
      await setLinks(editor, ['work:wi-x.md', 'work:wi-x']);
      await unmount();
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    });

    it('subscribes once per chip, not once per update', async () => {
      const { reg, subscribe } = subscribing();
      const { editor } = await mount({ inlineReferences: [reg] });
      await setLinks(editor, ['work:a.md', 'work:a'], ['work:b.md', 'work:b']);
      await act(async () => {
        editor.update(() => paragraph().getLastChild()!.replace($createTextNode(' changed')));
      });
      expect(subscribe).toHaveBeenCalledTimes(2);
    });
  });

  describe('runtime registry changes', () => {
    it('adding a prefix turns existing links into chips, removing it reverts them', async () => {
      const m = await mount({});
      await setLinks(m.editor, ['work:wi-x.md', 'work:wi-x']);
      const before = JSON.stringify(m.editor.getEditorState().toJSON());
      expect(anchors(m.container)[0].hasAttribute('data-inline-ref')).toBe(false);

      await m.setServices({ inlineReferences: [makeReg()] });
      expect(anchors(m.container)[0].getAttribute('data-ref-label')).toBe('Fix login');

      await m.setServices({});
      const [a] = anchors(m.container);
      expect(a.hasAttribute('data-inline-ref')).toBe(false);
      expect(a.hasAttribute('contenteditable')).toBe(false);
      expect(a.classList.contains('editor-inline-ref')).toBe(false);
      expect(JSON.stringify(m.editor.getEditorState().toJSON())).toBe(before);
    });

    it('replacing services re-resolves and re-subscribes, releasing the old subscription', async () => {
      const unsubA = vi.fn();
      const regA = makeReg({ resolve: () => resolved('A'), subscribe: () => unsubA });
      const regB = makeReg({ resolve: () => resolved('B'), subscribe: () => () => {} });
      const m = await mount({ inlineReferences: [regA] });
      await setLinks(m.editor, ['work:wi-x.md', 'work:wi-x']);
      expect(anchors(m.container)[0].getAttribute('data-ref-label')).toBe('A');
      await m.setServices({ inlineReferences: [regB] });
      expect(unsubA).toHaveBeenCalledTimes(1);
      expect(anchors(m.container)[0].getAttribute('data-ref-label')).toBe('B');
    });
  });

  describe('atomic deletion', () => {
    async function withChip() {
      const m = await mount({ inlineReferences: [makeReg()] });
      await setLinks(m.editor, ['work:wi-x.md', 'work:wi-x']);
      return m;
    }

    it('Backspace right after a chip removes the whole link', async () => {
      const { editor } = await withChip();
      await act(async () => {
        editor.update(() => {
          const after = paragraph().getLastChild()!; // ' y'
          const sel = $createRangeSelection();
          sel.anchor.set(after.getKey(), 0, 'text');
          sel.focus.set(after.getKey(), 0, 'text');
          $setSelection(sel);
        });
      });
      await act(async () => {
        editor.dispatchCommand(KEY_BACKSPACE_COMMAND, new KeyboardEvent('keydown', { key: 'Backspace' }));
      });
      editor.getEditorState().read(() => {
        expect($getRoot().getTextContent()).toBe('x  y');
      });
    });

    it('Delete right before a chip removes the whole link', async () => {
      const { editor } = await withChip();
      await act(async () => {
        editor.update(() => {
          const before = paragraph().getFirstChild()!; // 'x '
          const sel = $createRangeSelection();
          sel.anchor.set(before.getKey(), 2, 'text');
          sel.focus.set(before.getKey(), 2, 'text');
          $setSelection(sel);
        });
      });
      await act(async () => {
        editor.dispatchCommand(KEY_DELETE_COMMAND, new KeyboardEvent('keydown', { key: 'Delete' }));
      });
      editor.getEditorState().read(() => {
        expect($getRoot().getTextContent()).toBe('x  y');
      });
    });
  });
});
