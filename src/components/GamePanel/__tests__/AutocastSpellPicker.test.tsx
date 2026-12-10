// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAutocastableSpells } from '../../../data/spellCatalog';
import type { SpellbookType } from '../../../types/spellbook';
import { TooltipProvider } from '../../Tooltip';
import { AutocastSpellPicker } from '../AutocastSpellPicker';

const PANEL_W = 204;
const TITLE_BOTTOM = 33;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function boxOf(element: HTMLElement): Box {
  const left = Number.parseFloat(element.style.left);
  const top = Number.parseFloat(element.style.top);
  return {
    left,
    top,
    right: left + Number.parseFloat(element.style.width),
    bottom: top + Number.parseFloat(element.style.height),
  };
}

/** Renders the picker and reads every button's box from the inline layout it was drawn with. */
function renderPicker(spellbook: SpellbookType, onSelect = vi.fn<(name: string) => void>()) {
  render(
    <TooltipProvider>
      <AutocastSpellPicker spellbook={spellbook} selectedSpell={null} onSelect={onSelect} onCancel={() => {}} />
    </TooltipProvider>,
  );
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  const spellButtons = screen.getAllByRole('button').filter((button) => button !== cancel);
  return {
    cancel: boxOf(cancel),
    spells: spellButtons.map((button) => ({
      name: button.querySelector('[role="img"]')?.getAttribute('aria-label'),
      button,
      box: boxOf(button),
    })),
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AutocastSpellPicker layout', () => {
  it('fits every standard autocast spell between the title and Cancel without overlaps', () => {
    // Given: the standard book, whose 20 spells need five rows, one more than the large layout fits.
    const expected = getAutocastableSpells('standard').map((spell) => spell.name);
    expect(expected).toHaveLength(20);

    // When: the picker is drawn.
    const { cancel, spells } = renderPicker('standard');

    // Then: one button per spell, each wholly inside the panel and above Cancel.
    expect(spells.map(({ name }) => name)).toEqual(expected);
    for (const { box } of spells) {
      expect(box.top).toBeGreaterThanOrEqual(TITLE_BOTTOM);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(PANEL_W);
      expect(box.bottom).toBeLessThan(cancel.top);
    }
    // And: no two spell buttons share a pixel, so every one is reachable by pointer.
    for (let i = 0; i < spells.length; i++) {
      for (let j = i + 1; j < spells.length; j++) {
        const a = spells[i].box;
        const b = spells[j].box;
        const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        expect(overlap, `${expected[i]} overlaps ${expected[j]}`).toBe(false);
      }
    }
  });

  it('selects the last standard spells, which used to fall outside the panel', () => {
    // Given: the standard picker.
    const onSelect = vi.fn<(name: string) => void>();
    const { spells } = renderPicker('standard', onSelect);

    // When: the last two, Earth Surge and Fire Surge, are pressed.
    for (const name of ['Earth Surge', 'Fire Surge']) {
      const spell = spells.find((candidate) => candidate.name === name);
      if (!spell) throw new Error(`${name} has no button`);
      fireEvent.mouseDown(spell.button, { button: 0 });
    }

    // Then: both are chosen.
    expect(onSelect.mock.calls.map(([name]) => name)).toEqual(['Earth Surge', 'Fire Surge']);
    // Each spell's button is named for targeting (training's pointer).
    for (const { name, button } of spells) expect(button.getAttribute('data-autocast-spell')).toBe(name);
  });

  it.each([
    ['ancient', 16],
    ['arceuus', 6],
  ] as const)('keeps the large 40px four-column layout for the %s book', (spellbook, count) => {
    const { spells, cancel } = renderPicker(spellbook);

    expect(spells).toHaveLength(count);
    spells.forEach(({ box }, index) => {
      // The pre-existing geometry: 40px slots, 50px column pitch from x=7, 46px row pitch from y=33.
      expect(box).toEqual({
        left: 7 + (index % 4) * 50,
        top: TITLE_BOTTOM + Math.floor(index / 4) * 46,
        right: 47 + (index % 4) * 50,
        bottom: TITLE_BOTTOM + 40 + Math.floor(index / 4) * 46,
      });
      expect(box.bottom).toBeLessThan(cancel.top);
    });
  });
});
