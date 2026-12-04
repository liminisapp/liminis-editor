/**
 * Inline reference chips inside transcluded blocks (ADR-223 / FR-010):
 * same live-update and click-to-host behaviour as the main editor, and the
 * ordinary live link (ADR-192) for anything that is not a registered reference.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { EditorHostProvider } from '../../../host/context';
import type {
  EditorHostServices,
  InlineReferenceRegistration,
  InlineReferenceResolution,
} from '../../../host/types';
import TransclusionComponent from './TransclusionComponent';
import { editorNodes } from '../../mapper/__tests__/roundtrip-test-utils';

const resolved = (label: string, status?: string): InlineReferenceResolution => ({
  state: 'resolved',
  label,
  status,
});

function mount(services: EditorHostServices) {
  const node = (s: EditorHostServices) => (
    <EditorHostProvider services={s}>
      <LexicalComposer
        initialConfig={{
          namespace: 'inline-ref-chip-test',
          nodes: editorNodes,
          onError: (e) => {
            throw e;
          },
        }}
      >
        <TransclusionComponent file="notes.md" blockId="01ABC" nodeKey="fake-node-key" />
      </LexicalComposer>
    </EditorHostProvider>
  );
  const view = render(node(services));
  return { ...view, setServices: (s: EditorHostServices) => view.rerender(node(s)) };
}

const reg = (overrides: Partial<InlineReferenceRegistration> = {}): InlineReferenceRegistration => ({
  prefix: 'work',
  resolve: () => resolved('Fix login', 'In progress'),
  onClick: () => {},
  ...overrides,
});

const content = (text: string): EditorHostServices['resolveTransclusion'] => async () => text;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('inline reference chip inside a transclusion', () => {
  it('renders a resolved chip with label and status', async () => {
    const { container } = mount({
      resolveTransclusion: content('See [[work:wi-x]] today'),
      inlineReferences: [reg()],
    });
    await waitFor(() => expect(container.querySelector('.editor-inline-ref-chip')).not.toBeNull());
    await waitFor(() =>
      expect(container.querySelector('.editor-inline-ref-chip')!.getAttribute('data-ref-state')).toBe('resolved'),
    );
    const chip = container.querySelector('.editor-inline-ref-chip')!;
    expect(chip.querySelector('.editor-inline-ref-label')!.textContent).toBe('Fix login');
    expect(chip.querySelector('.editor-inline-ref-status')!.textContent).toBe('In progress');
    // Not an anchor: the file-open click flow must not see it.
    expect(chip.closest('a.editor-link')).toBeNull();
  });

  it('shows a loading chip with the id, then the async result', async () => {
    let finish!: (r: InlineReferenceResolution) => void;
    const { container } = mount({
      resolveTransclusion: content('[[work:wi-x]]'),
      inlineReferences: [reg({ resolve: () => new Promise((r) => (finish = r)) })],
    });
    await waitFor(() => expect(container.querySelector('.editor-inline-ref-chip')).not.toBeNull());
    expect(container.querySelector('.editor-inline-ref-chip')!.getAttribute('data-ref-state')).toBe('loading');
    expect(container.querySelector('.editor-inline-ref-label')!.textContent).toBe('wi-x');
    await act(async () => finish(resolved('Done')));
    expect(container.querySelector('.editor-inline-ref-label')!.textContent).toBe('Done');
  });

  it('shows the id for an unresolved reference', async () => {
    const { container } = mount({
      resolveTransclusion: content('[[work:wi-gone]]'),
      inlineReferences: [reg({ resolve: () => ({ state: 'unresolved' }) })],
    });
    // The chip first renders in its loading state; wait for the final one.
    await waitFor(() =>
      expect(
        container.querySelector('.editor-inline-ref-chip')?.getAttribute('data-ref-state'),
      ).toBe('unresolved'),
    );
    const chip = container.querySelector('.editor-inline-ref-chip')!;
    expect(chip.textContent).toBe('wi-gone');
  });

  it('updates live from the host subscription and releases it on unmount', async () => {
    const unsubscribe = vi.fn();
    let push!: (r: InlineReferenceResolution) => void;
    const { container, unmount } = mount({
      resolveTransclusion: content('[[work:wi-x]]'),
      inlineReferences: [
        reg({
          subscribe: (_id, cb) => {
            push = cb;
            return unsubscribe;
          },
        }),
      ],
    });
    await waitFor(() => expect(container.querySelector('.editor-inline-ref-chip')).not.toBeNull());
    await act(async () => push(resolved('Renamed', 'Done')));
    expect(container.querySelector('.editor-inline-ref-label')!.textContent).toBe('Renamed');
    expect(container.querySelector('.editor-inline-ref-status')!.textContent).toBe('Done');
    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('calls the host click handler with the id', async () => {
    const onClick = vi.fn();
    const { container } = mount({
      resolveTransclusion: content('[[work:wi-x]]'),
      inlineReferences: [reg({ onClick })],
    });
    await waitFor(() => expect(container.querySelector('.editor-inline-ref-chip')).not.toBeNull());
    fireEvent.click(container.querySelector('.editor-inline-ref-chip')!);
    expect(onClick).toHaveBeenCalledOnce();
    expect(onClick).toHaveBeenCalledWith('wi-x');
  });

  it('renders unregistered and spaced targets as the ordinary live link', async () => {
    const { container } = mount({
      resolveTransclusion: content('[[other:wi-x]] and [[work: spaced]] and [[plain]]'),
      inlineReferences: [reg()],
    });
    await waitFor(() => expect(container.querySelectorAll('a.editor-link[data-href]:not(.editor-transclusion-source)').length).toBe(3));
    expect(container.querySelector('.editor-inline-ref-chip')).toBeNull();
  });

  it('renders every wikilink as an ordinary link when nothing is registered', async () => {
    const { container } = mount({ resolveTransclusion: content('[[work:wi-x]]') });
    await waitFor(() => expect(container.querySelector('a.editor-link[data-href="work:wi-x.md"]')).not.toBeNull());
    expect(container.querySelector('.editor-inline-ref-chip')).toBeNull();
  });

  it('reflects a runtime registry change', async () => {
    const m = mount({ resolveTransclusion: content('[[work:wi-x]]') });
    await waitFor(() => expect(m.container.querySelector('a.editor-link:not(.editor-transclusion-source)')).not.toBeNull());
    await act(async () => m.setServices({ resolveTransclusion: content('[[work:wi-x]]'), inlineReferences: [reg()] }));
    await waitFor(() => expect(m.container.querySelector('.editor-inline-ref-chip')).not.toBeNull());
  });
});
