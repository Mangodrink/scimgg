// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCueDock } from '../useCueDock';

/** The book, docked by the hook. */
function Book() {
  const ref = useRef<HTMLDivElement>(null);
  useCueDock(ref, false);
  return <div ref={ref} data-testid="book" />;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Painted chrome at `box`, outside the book. */
function chrome(className: string, box: Box): HTMLElement {
  const el = document.createElement('div');
  el.className = className;
  document.body.append(el);
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    ...box,
    x: box.left,
    y: box.top,
    width: box.right - box.left,
    height: box.bottom - box.top,
    toJSON: () => box,
  });
  return el;
}

/** Where the book sits now, from what the hook wrote. */
function slotOf(book: HTMLElement): Box {
  const px = (key: string) => Number.parseFloat(book.style.getPropertyValue(key));
  const left = px('--ts-left');
  const top = px('--ts-top');
  return { left, top, right: left + px('--ts-width'), bottom: top + px('--ts-room') };
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Lets the observers' callbacks run. */
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

afterEach(() => {
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  vi.restoreAllMocks();
});

describe('the cue dock', () => {
  it('keeps its same bottom anchor when the full-window game menu catcher opens', async () => {
    const book = render(<Book />).getByTestId('book');
    const before = slotOf(book);
    const catcher = chrome('context-catcher', { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
    catcher.setAttribute('role', 'dialog');
    catcher.setAttribute('data-context-menu-input-catcher', '');
    await flush();
    expect(book.hidden).toBe(false);
    expect(slotOf(book)).toEqual(before);
    expect(book.style.getPropertyValue('--ts-bottom')).toBe(`${innerHeight - before.bottom}px`);
  });
  it("keeps clear of the painted FPS readout, a body portal rather than the launcher's items", () => {
    const { getByTestId, unmount } = render(<Book />);
    const open = slotOf(getByTestId('book'));
    unmount();
    // The readout over where the book would rest.
    const readout = { left: open.left + 20, top: open.top + 10, right: open.left + 80, bottom: open.top + 30 };
    chrome('fps-overlay fps-overlay--backed', readout);
    const book = render(<Book />).getByTestId('book');
    expect(book.hidden).toBe(false);
    expect(overlaps(slotOf(book), readout)).toBe(false);
  });

  it('re-solves when a launcher item is tucked or shown again, though its box does not change', async () => {
    const style = document.createElement('style');
    style.textContent = '.top-chrome__item[data-tucked="true"] { visibility: hidden; }';
    document.head.append(style);
    const { getByTestId, unmount } = render(<Book />);
    const open = slotOf(getByTestId('book'));
    unmount();
    const box = { left: open.left, top: open.top, right: open.left + 120, bottom: open.top + 40 };
    const item = chrome('top-chrome__item', box);
    const book = render(<Book />).getByTestId('book');
    expect(overlaps(slotOf(book), box)).toBe(false);

    // Tucked: hidden, so the book may take its place.
    item.setAttribute('data-tucked', 'true');
    await flush();
    expect(slotOf(book)).toEqual(open);

    item.removeAttribute('data-tucked');
    await flush();
    expect(overlaps(slotOf(book), box)).toBe(false);
  });

  it('yields to the encounter configurer, a modal sheet over the fight, and returns when it closes', async () => {
    const book = render(<Book />).getByTestId('book');
    const before = slotOf(book);
    // EncounterPanel's overlay, as the picker's Configure opens it mid-lesson.
    const sheet = chrome('encounter-panel-overlay', { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    await flush();
    expect(book.hidden).toBe(true);

    sheet.remove();
    await flush();
    expect(book.hidden).toBe(false);
    expect(slotOf(book)).toEqual(before);
  });
});
