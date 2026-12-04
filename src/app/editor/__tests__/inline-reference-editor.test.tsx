/**
 * Full `<Editor>` coverage for host-registered inline reference chips
 * (ADR-223 / FR-013, SC-007): a markdown document loads, `[[prefix:id]]` becomes
 * a chip only while its prefix is registered, runtime registry changes convert
 * links in place, and the saved markdown is never altered by any of it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { $createParagraphNode, $createTextNode, $getRoot, getNearestEditorFromDOMNode } from 'lexical';
import { Editor } from '../Editor';
import { EditorHostProvider } from '../../../host/context';
import type { EditorHostServices, InlineReferenceRegistration } from '../../../host/types';

afterEach(() => cleanup());

const DOC = 'See [[work:wi-x]] and [[work: spaced]] and [[notes]]\n';

const reg = (overrides: Partial<InlineReferenceRegistration> = {}): InlineReferenceRegistration => ({
  prefix: 'work',
  resolve: () => ({ state: 'resolved', label: 'Fix login', status: 'In progress' }),
  onClick: () => {},
  ...overrides,
});

function tree(services: EditorHostServices | undefined, onChange: (md: string) => void) {
  return (
    <EditorHostProvider services={services}>
      <Editor initialContent={DOC} onChange={onChange} />
    </EditorHostProvider>
  );
}

const chips = (c: HTMLElement) => c.querySelectorAll('a[data-inline-ref]');

describe('<Editor> with inline references', () => {
  it('makes no behavioural change when the host registers nothing (SC-007)', async () => {
    const { container } = render(tree(undefined, () => {}));
    await waitFor(() => expect(container.querySelectorAll('a[data-wiki-link="true"]').length).toBe(3));
    expect(chips(container).length).toBe(0);
    expect(container.querySelector('.editor-inline-ref')).toBeNull();
  });

  it('renders only the registered, well-formed reference as a chip', async () => {
    const { container } = render(tree({ inlineReferences: [reg()] }, () => {}));
    await waitFor(() => expect(chips(container).length).toBe(1));
    const chip = chips(container)[0];
    expect(chip.getAttribute('data-ref-id')).toBe('wi-x');
    await waitFor(() => expect(chip.getAttribute('data-ref-label')).toBe('Fix login'));
  });

  it('converts links in place on runtime registry changes and re-subscribes on replacement', async () => {
    const unsubscribeA = vi.fn();
    const first = [reg({ resolve: () => ({ state: 'resolved', label: 'A' }), subscribe: () => unsubscribeA })];
    const second = [reg({ resolve: () => ({ state: 'resolved', label: 'B' }) })];
    const { container, rerender } = render(tree({ inlineReferences: first }, () => {}));
    await waitFor(() => expect(chips(container)[0]?.getAttribute('data-ref-label')).toBe('A'));

    await act(async () => rerender(tree({ inlineReferences: second }, () => {})));
    await waitFor(() => expect(chips(container)[0]?.getAttribute('data-ref-label')).toBe('B'));
    expect(unsubscribeA).toHaveBeenCalledTimes(1);

    await act(async () => rerender(tree({}, () => {})));
    await waitFor(() => expect(chips(container).length).toBe(0));
    expect(container.querySelector('a[data-wiki-target="work:wi-x.md"]')).not.toBeNull();
  });

  it('never alters the saved document: an edit elsewhere still serializes every reference verbatim', async () => {
    const onChange = vi.fn();
    const { container } = render(tree({ inlineReferences: [reg({ resolve: () => ({ state: 'unresolved' }) })] }, onChange));
    await waitFor(() => expect(chips(container).length).toBe(1));

    const root = container.querySelector<HTMLElement>('[contenteditable]')!;
    const editor = getNearestEditorFromDOMNode(root)!;
    // Wait out the post-load suppress window so this edit is reported.
    await new Promise((r) => setTimeout(r, 650));
    await act(async () => {
      editor.update(() => {
        const p = $createParagraphNode();
        p.append($createTextNode('tail'));
        $getRoot().append(p);
      });
    });
    await waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 2000 });
    expect(onChange).toHaveBeenLastCalledWith(`${DOC}\ntail\n`);
  });
});
