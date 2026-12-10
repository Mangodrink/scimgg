import type React from 'react';

/**
 * The training strip's monochrome pixel glyphs, in the launcher icons' family ("Glyph 12",
 * `components/launcher/launcherIcons.tsx`): bitmap rows (`#` is ink) drawn as crisp rects in the
 * button's current color, so rest, hover, selected and disabled recolor them as they do text.
 * Each sits in a 12x12 cell; no shadow, since the strip's controls sit on an opaque surface.
 */
const GLYPHS = {
  results: [
    '............',
    '##..########',
    '............',
    '............',
    '##..########',
    '............',
    '............',
    '##..########',
    '............',
    '............',
    '............',
    '............',
  ],
  play: [
    '..#.........',
    '..##........',
    '..###.......',
    '..####......',
    '..#####.....',
    '..######....',
    '..######....',
    '..#####.....',
    '..####......',
    '..###.......',
    '..##........',
    '..#.........',
  ],
  pause: [
    '............',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '............',
  ],
  stepBack: [
    '............',
    '.##.....##..',
    '.##....###..',
    '.##...####..',
    '.##..#####..',
    '.##.######..',
    '.##.######..',
    '.##..#####..',
    '.##...####..',
    '.##....###..',
    '.##.....##..',
    '............',
  ],
  stepForward: [
    '............',
    '..##.....##.',
    '..###....##.',
    '..####...##.',
    '..#####..##.',
    '..######.##.',
    '..######.##.',
    '..#####..##.',
    '..####...##.',
    '..###....##.',
    '..##.....##.',
    '............',
  ],
  // A counter-clockwise loop with its arrowhead at the top left.
  restart: [
    '..#.........',
    '.##.####....',
    '#######.##..',
    '.##......##.',
    '..#.......#.',
    '..........##',
    '##........##',
    '.#........#.',
    '.##......##.',
    '..##....##..',
    '...######...',
    '............',
  ],
  more: [
    '............',
    '............',
    '............',
    '............',
    '............',
    '##...##...##',
    '##...##...##',
    '............',
    '............',
    '............',
    '............',
    '............',
  ],
  check: [
    '............',
    '............',
    '..........##',
    '.........###',
    '........###.',
    '##.....###..',
    '###...###...',
    '.###.###....',
    '..#####.....',
    '...###......',
    '............',
    '............',
  ],
  cross: [
    '............',
    '............',
    '..##....##..',
    '..###..###..',
    '...######...',
    '....####....',
    '....####....',
    '...######...',
    '..###..###..',
    '..##....##..',
    '............',
    '............',
  ],
  // The fight held for the learner: Guided's hold, set apart from the transport's pause.
  hold: [
    '............',
    '............',
    '...##..##...',
    '...##..##...',
    '...##..##...',
    '...##..##...',
    '...##..##...',
    '...##..##...',
    '...##..##...',
    '...##..##...',
    '............',
    '............',
  ],
  // Information, not a fault: a wrong Guided answer's explanation, the example out of step.
  info: [
    '............',
    '.....##.....',
    '.....##.....',
    '............',
    '....###.....',
    '.....##.....',
    '.....##.....',
    '.....##.....',
    '.....##.....',
    '....####....',
    '............',
    '............',
  ],
  // Authoring (development builds): recording a take, stopping it, copying its source.
  record: [
    '............',
    '....####....',
    '..########..',
    '..########..',
    '.##########.',
    '.##########.',
    '.##########.',
    '.##########.',
    '..########..',
    '..########..',
    '....####....',
    '............',
  ],
  stop: [
    '............',
    '............',
    '..########..',
    '..########..',
    '..########..',
    '..########..',
    '..########..',
    '..########..',
    '..########..',
    '..########..',
    '............',
    '............',
  ],
  copy: [
    '............',
    '.######.....',
    '.#....#.....',
    '.#..######..',
    '.#..#....#..',
    '.#..#....#..',
    '.####....#..',
    '....#....#..',
    '....#....#..',
    '....######..',
    '............',
    '............',
  ],
} as const satisfies Record<string, readonly string[]>;

export type StripGlyph = keyof typeof GLYPHS;

const CELL = 12;

function runs(rows: readonly string[]): { x: number; y: number; width: number }[] {
  const out: { x: number; y: number; width: number }[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== '#') {
        x++;
        continue;
      }
      const start = x;
      while (row[x] === '#') x++;
      out.push({ x: start, y, width: x - start });
    }
  });
  return out;
}

const RUNS = Object.fromEntries(Object.entries(GLYPHS).map(([name, rows]) => [name, runs(rows)])) as Record<
  StripGlyph,
  ReturnType<typeof runs>
>;

export const StripGlyphIcon: React.FC<{ readonly glyph: StripGlyph }> = ({ glyph }) => (
  <svg
    className="ts-glyph"
    width={CELL}
    height={CELL}
    viewBox={`0 0 ${CELL} ${CELL}`}
    shapeRendering="crispEdges"
    aria-hidden="true"
    focusable="false"
    data-glyph={glyph}
  >
    <g fill="currentColor">
      {RUNS[glyph].map(({ x, y, width }) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={width} height={1} />
      ))}
    </g>
  </svg>
);
