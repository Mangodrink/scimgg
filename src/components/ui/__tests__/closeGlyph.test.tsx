// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CloseButton } from '../CloseButton';
import { closeGlyphMarkup } from '../closeGlyph';

describe('the one close X', () => {
  it('is the same drawing as markup as it is in <CloseButton>', () => {
    const { container } = render(<CloseButton aria-label="Close" />);
    const host = document.createElement('div');
    host.innerHTML = closeGlyphMarkup();
    expect(host.innerHTML).toBe(container.querySelector('button')?.innerHTML);
  });

  it('is a button that draws the glyph and passes its placement class and handlers through', () => {
    let pressed = 0;
    const { getByRole } = render(
      <CloseButton
        className="somewhere"
        aria-label="Close it"
        onClick={() => {
          pressed++;
        }}
      />,
    );
    const button = getByRole('button', { name: 'Close it' });
    expect(button.className).toBe('close-button somewhere');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.querySelector('svg[data-glyph="close"]')).not.toBeNull();
    expect(button.textContent).toBe('');
    button.click();
    expect(pressed).toBe(1);
  });

  describe('stylesheet', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/ui/CloseButton.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    const body = (selector: string) =>
      new RegExp(`(?:^|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ??
      '';

    it('is a 28px box around the 16px cell, and 44px in the Mobile layout', () => {
      expect(body('.close-button')).toMatch(/min-width:\s*28px/);
      expect(body('.close-button')).toMatch(/min-height:\s*28px/);
      expect(body('.close-button')).toMatch(/padding:\s*6px/);
      expect(body(':root[data-mobile-ui] .close-button')).toMatch(/min-width:\s*44px/);
      expect(body(':root[data-mobile-ui] .close-button')).toMatch(/min-height:\s*44px/);
    });

    it('recolors on hover and never fills, so it cannot read as a pressed tile beside a title', () => {
      expect(body('.close-button')).toMatch(/background:\s*transparent/);
      expect(body('.close-button:hover')).toMatch(/color:/);
      expect(body('.close-button:hover')).not.toMatch(/background/);
    });
  });
});

describe('no other close X', () => {
  // The looks this replaced: a "×" or "✕" character in whatever font is at hand, and hand-drawn
  // stroked crosses. A close or dismiss control draws <CloseButton>, or closeGlyphMarkup() where
  // React does not render it.
  const SRC = join(process.cwd(), 'src');
  const read = (path: string) => readFileSync(join(SRC, path), 'utf8');

  it.each([
    'components/launcher/TopChrome.tsx',
    'components/launcher/PracticePane.tsx',
    'components/SlotPickerPopover.tsx',
    'components/SidebarSearch.tsx',
    'components/ZoomHintToast.tsx',
    'components/HardwareAccelWarning.tsx',
  ])('%s closes with the shared primitive', (path) => {
    const source = read(path);
    expect(source).toMatch(/<CloseButton\b/);
    // A cross drawn as two strokes, or typed as a character.
    expect(source).not.toMatch(/d="M\s*\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s*L[^"]*M[^"]*L[^"]*"/);
    expect(source).not.toMatch(/>\s*(?:[×✕✖]|&times;)\s*</);
  });

  it("draws the tour popover's close and the menu's exit cell with the same glyph", () => {
    expect(read('tutorial/runtime/SpotlightRunner.ts')).toMatch(/closeGlyphMarkup\(\)/);
    expect(read('App.tsx')).toMatch(/controls-toggle-open--tutorial-exit[\s\S]{0,700}<LauncherIcon glyph="close" \/>/);
  });
});
