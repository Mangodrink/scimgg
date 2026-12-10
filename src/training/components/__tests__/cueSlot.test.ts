import { describe, expect, it } from 'vitest';
import { cueSlot } from '../cueSlot';

const window = { left: 4, top: 4, right: 1276, bottom: 716 };
const floor = { left: 496, top: 216, right: 784, bottom: 720 };

describe('the training book yields to the workspace', () => {
  it('yields rather than squeezing the Mobile controls into a 175px gap beside a drawer', () => {
    const drawer = { ...window, right: floor.left - 179 };
    expect(
      cueSlot(window, floor, [drawer, { ...window, left: floor.right }, { ...floor, top: window.top }], true),
    ).toBeNull();
  });
  it('fits under an open launcher pane rather than covering it or shifting the fight', () => {
    const pane = { left: 4, top: 4, right: 244, bottom: 198 };
    const slot = cueSlot(window, floor, [pane], false);
    expect(slot?.top).toBeGreaterThanOrEqual(pane.bottom + 4);
    expect(slot && slot.left + slot.width).toBeLessThan(floor.left);
  });
  it('uses the opposite edge when the left column is entirely occupied, and stops before controls below it', () => {
    const left = { ...window, right: floor.left };
    const lower = { ...window, left: floor.right, top: 508 };
    const slot = cueSlot(window, floor, [left, lower], false);
    expect(slot?.left).toBeGreaterThan(floor.right);
    expect(slot && slot.top + slot.height).toBeLessThan(lower.top);
  });
  it('uses only space above the protected ground if neither edge fits, or yields when that is occupied too', () => {
    const narrow = { ...window, left: 420, right: 840 };
    const slot = cueSlot(narrow, floor, [], false);
    expect(slot && slot.top + slot.height).toBeLessThan(floor.top);
    expect(cueSlot(narrow, floor, [{ ...narrow, bottom: floor.top }], false)).toBeNull();
  });
});
