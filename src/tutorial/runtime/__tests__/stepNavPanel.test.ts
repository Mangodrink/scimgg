// @vitest-environment happy-dom
import type { PopoverDOM } from 'driver.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountStepNav } from '../stepNavPanel';

/** happy-dom lays nothing out, so each case gives the footer, the panel and the list their boxes. */
function mount(boxes: { footer: [top: number, bottom: number]; panel: number; list: number; window: number }) {
  const footer = document.createElement('div');
  const progress = document.createElement('span');
  footer.append(progress);
  document.body.append(footer);
  const dispose = mountStepNav({ footer, progress } as unknown as PopoverDOM, {
    titles: ['One', 'Two', 'Three', 'Four'],
    currentIndex: 0,
    isVisited: () => false,
    onJump: () => {},
  });
  const rect = (top: number, height: number) => ({ top, bottom: top + height, height }) as DOMRect;
  const root = footer.querySelector('.tutorial-stepnav') as HTMLElement;
  const panel = footer.querySelector('.tutorial-stepnav-panel') as HTMLElement;
  const list = footer.querySelector('.tutorial-stepnav-list') as HTMLElement;
  vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue(rect(boxes.footer[0], boxes.footer[1] - boxes.footer[0]));
  vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue(rect(0, boxes.panel));
  vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, boxes.list));
  vi.stubGlobal('innerHeight', boxes.window);
  const trigger = footer.querySelector('.tutorial-stepnav-trigger') as HTMLButtonElement;
  return { root, list, trigger, dispose };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('the step list — placed where it fits, never off screen', () => {
  it('opens above the footer, at its own height, where there is room', () => {
    const { root, list, trigger, dispose } = mount({ footer: [600, 648], panel: 300, list: 266, window: 900 });
    trigger.click();
    expect(root.classList.contains('flipped')).toBe(false);
    expect(list.style.maxHeight).toBe('');
    dispose();
  });

  it('opens below a popover near the top of a tall window', () => {
    const { root, list, trigger, dispose } = mount({ footer: [150, 198], panel: 300, list: 266, window: 900 });
    trigger.click();
    expect(root.classList.contains('flipped')).toBe(true);
    expect(list.style.maxHeight).toBe('');
    dispose();
  });

  // A phone held sideways: 390px tall, the popover near the top. Below there is less room than
  // above, so it stays above and the list is shortened to what shows, the rest reached by scrolling.
  it('shortens the list to the room it has when it fits on neither side', () => {
    const { root, list, trigger, dispose } = mount({ footer: [199, 247], panel: 204, list: 170, window: 390 });
    trigger.click();
    expect(root.classList.contains('flipped')).toBe(false);
    // 199 - 12 of room, less the 34px of the panel that is not the list.
    expect(list.style.maxHeight).toBe('153px');
    // Closed, it takes its own height again for the next place it opens.
    trigger.click();
    expect(list.style.maxHeight).toBe('');
    dispose();
  });

  it('never shortens the list below one row', () => {
    const { list, trigger, dispose } = mount({ footer: [40, 88], panel: 204, list: 170, window: 150 });
    trigger.click();
    expect(list.style.maxHeight).toBe('44px');
    dispose();
  });
});
