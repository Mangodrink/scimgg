// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CursorArrow, POINTER_CURSOR_HOTSPOT } from '../cursors/PointerCursor';

const pointerCursorSource = readFileSync(join(process.cwd(), 'src/components/cursors/PointerCursor.tsx'), 'utf8');
const pointerCursorCss = readFileSync(join(process.cwd(), 'src/components/cursors/PointerCursor.css'), 'utf8');
const arrowRule = pointerCursorCss.match(/\.demo-cursor-arrow\s*\{(?<body>[^}]*)\}/)?.groups?.body ?? '';
const disallowedCursorSourcePattern = new RegExp(
  [
    ['A', 'e', 'r', 'o'].join(''),
    ['W', 'i', 'n', 'd', 'o', 'w', 's'].join(''),
    ['D', 'e', 'v', 'i', 'a', 'n', 't', 'A', 'r', 't'].join(''),
    ['K', 'D', 'E'].join(''),
    ['B', 'r', 'e', 'e', 'z', 'e'].join(''),
    ['P', 'o', 's', 'y'].join(''),
  ].join('|'),
);

afterEach(cleanup);

// The arrow the replay cursor and training's pointer draw.
describe('CursorArrow', () => {
  it('draws the pointer at its normal size with the tip on the upper-left hotspot', () => {
    const { container } = render(<CursorArrow />);

    const svg = container.querySelector('svg.demo-cursor-arrow');
    const pointer = container.querySelector('svg.demo-cursor-arrow .demo-cursor-pointer');

    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '21');
    expect(svg).toHaveAttribute('height', '32');
    // One viewBox unit per CSS pixel, so path coordinates are pixel offsets from the hotspot origin.
    expect(svg).toHaveAttribute('viewBox', '0 0 21 32');
    expect(container.querySelector('svg.demo-cursor-arrow title')).toBeNull();
    expect(POINTER_CURSOR_HOTSPOT).toEqual({ x: 1, y: 1 });
    expect(pointer?.getAttribute('d')).toMatch(
      new RegExp(`^M${POINTER_CURSOR_HOTSPOT.x}[ ,]${POINTER_CURSOR_HOTSPOT.y}(?![\\d.])`),
    );
  });

  it('does not reference disallowed or unverified cursor asset sources', () => {
    expect(`${pointerCursorSource}\n${pointerCursorCss}`).not.toMatch(disallowedCursorSourcePattern);
  });

  it('scales to 85% of the normal pointer size about the hotspot', () => {
    expect(arrowRule).toContain('--demo-cursor-scale: 0.85;');
    expect(arrowRule).toContain('--demo-cursor-press-scale: 0.84;');
    expect(arrowRule).toContain('transform-origin: 1px 1px;');
    expect(arrowRule).toContain('transform: scale(var(--demo-cursor-scale));');
  });

  it('lets its drop-shadow paint past the SVG viewport (no square clip)', () => {
    // The arrow SVG opts out of the UA-default `svg { overflow: hidden }`, so the path's drop-shadow
    // is not chopped off in a hard square at the SVG viewport edge.
    expect(arrowRule).toContain('overflow: visible;');
  });
});
