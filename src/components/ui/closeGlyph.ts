import { LAUNCHER_GLYPH_CELL, LAUNCHER_GLYPHS } from '../launcher/launcherIcons';

/**
 * The close X as markup, for chrome React does not render: the tour popover's close, which Driver.js
 * owns, and a tour step's inline picture of it. The drawing is `<CloseButton>`'s own
 * (`<LauncherIcon glyph="close" />`); closeGlyph.test.tsx holds the two equal, so there is one X.
 */
export function closeGlyphMarkup(): string {
  const {
    origin: [ox, oy],
    rows,
  } = LAUNCHER_GLYPHS.close;
  // One rect per horizontal run of ink, as LauncherIcon draws it.
  const runs = rows.flatMap((row, y) =>
    [...row.matchAll(/#+/g)].map((run) => ({ x: ox + run.index, y: oy + y, width: run[0].length })),
  );
  const rects = (shift: number) =>
    runs
      .map(({ x, y, width }) => `<rect x="${x + shift}" y="${y + shift}" width="${width}" height="1"></rect>`)
      .join('');
  const cell = LAUNCHER_GLYPH_CELL;
  return (
    `<svg class="launcher-icon" width="${cell}" height="${cell}" viewBox="0 0 ${cell} ${cell}" overflow="visible" ` +
    `aria-hidden="true" focusable="false" data-glyph="close">` +
    `<g fill="#000">${rects(1)}</g><g fill="currentColor">${rects(0)}</g></svg>`
  );
}
