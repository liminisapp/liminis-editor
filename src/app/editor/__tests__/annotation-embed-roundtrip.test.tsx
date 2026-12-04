/**
 * #222, end to end through the real `<Editor>`: create an annotation on a
 * transclusion from the context menu, then load the same document fresh with
 * the stored anchor and check the marker comes back on the same embed.
 */
import { describe, it, expect, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { Editor } from '../Editor';
import { EditorHostProvider } from '../../../host/context';
import type { AnnotationCreateEvent } from '../AnnotationPlugin';
import type { AnnotationKindConfigs } from '../../../annotations/types';

afterEach(cleanup);
beforeAll(async () => {
  await import('../AnnotationSurface');
});
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

const KINDS: AnnotationKindConfigs = {
  comment: {
    markerStyle: 'highlight',
    createAffordance: { surface: 'contextMenu', label: 'Comment…' },
    retainMarkOnCreate: true,
  },
};

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

type Resolver = (file: string, blockId: string) => Promise<string | null>;

function ui(markdown: string, resolve: Resolver, props: Record<string, unknown> = {}) {
  return (
    <EditorHostProvider services={{ resolveTransclusion: resolve }}>
      <Editor initialContent={markdown} onChange={() => undefined} annotationKinds={KINDS} {...props} />
    </EditorHostProvider>
  );
}

async function renderEditor(markdown: string, resolve: Resolver, props: Record<string, unknown> = {}) {
  const utils = render(ui(markdown, resolve, props));
  await flush();
  await waitFor(() => {
    const wrappers = document.querySelectorAll('.editor-transclusion');
    expect(wrappers.length).toBeGreaterThan(0);
    for (const w of wrappers) expect(w.querySelector('.editor-transclusion-loading')).toBeNull();
  });
  return utils;
}

async function createOn(embedIndex: number, onCreate: ReturnType<typeof vi.fn>): Promise<AnnotationCreateEvent> {
  const wrapper = document.querySelectorAll('.editor-transclusion')[embedIndex];
  await act(async () => {
    fireEvent.contextMenu(wrapper, { clientX: 5, clientY: 6 });
  });
  const entry = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Comment…');
  expect(entry).toBeTruthy();
  await act(async () => {
    fireEvent.click(entry!);
  });
  await flush();
  expect(onCreate).toHaveBeenCalledOnce();
  return onCreate.mock.calls[0][0] as AnnotationCreateEvent;
}

const DOC = 'Intro paragraph.\n\nSee ![[notes#^abc]] here and again ![[notes#^abc]] there.\n';

const CASES: [string, Resolver][] = [
  ['resolved', async () => '- [ ] Draft the doc'],
  ['unresolved', async () => null],
];

describe.each(CASES)('embed annotation round trip — %s transclusion', (_state, resolver) => {
  it('creates on the second of two identical embeds, then re-places and activates it after reload', async () => {
    const onCreate = vi.fn();
    const first = await renderEditor(DOC, resolver, { onCreateAnnotation: onCreate });
    const event = await createOn(1, onCreate);

    // The anchor is the embed reference in the host document, nothing from the source.
    expect(event.kind).toBe('comment');
    expect(event.anchor?.targetText).toBe('![[notes#^abc]]');
    expect(event.anchor?.occurrenceIndex).toBe(1);
    expect(JSON.stringify(event.anchor)).not.toContain('Draft the doc');
    // The marker shows right away (retainMarkOnCreate), on the second embed only.
    first.unmount();

    // "Reload": a fresh editor given the stored annotation.
    const annotation = { id: event.id, kind: 'comment', anchor: { ...event.anchor!, docVersion: 'v1' }, outcome: 'unchanged' as const };
    const second = await renderEditor(DOC, resolver, { annotations: [annotation] });
    await flush();

    const marks = document.querySelectorAll('mark.annotation-mark-embed');
    expect(marks).toHaveLength(1);
    const wrappers = document.querySelectorAll('.editor-transclusion');
    expect(marks[0].contains(wrappers[1])).toBe(true);
    expect(marks[0].contains(wrappers[0])).toBe(false);
    expect(document.querySelector('[data-annotation-kind="comment"]')).not.toBeNull();

    // Activation: active class + scroll-to lands on the embed's mark.
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    second.rerender(
      ui(DOC, resolver, { annotations: [annotation], activeAnnotationId: event.id, scrollToAnnotation: { id: event.id, nonce: 1 } }),
    );
    await flush();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(document.querySelector('mark.annotation-mark-embed')!.classList.contains('annotation-mark-active')).toBe(true);
    expect(scroll).toHaveBeenCalled();
    expect(scroll.mock.instances[0]).toBe(document.querySelector('mark.annotation-mark-embed'));
  });
});
