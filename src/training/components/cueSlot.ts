import type { FrameObstacle } from '../../layout/chromeBreakpoints';

export interface CueSlot {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Find a resting place, not a position that depends on this tick's words. The book can scroll
 * inside this rectangle but can never grow into another control. Left first at comparable size,
 * then right. Only if neither edge fits, try the shallow band *above* the protected floor. */
export function cueSlot(
  bounds: FrameObstacle,
  floor: FrameObstacle,
  obstacles: readonly FrameObstacle[],
  mobile: boolean,
): CueSlot | null {
  const gap = 4;
  const ideal = mobile ? 284 : 336;
  // Three mode targets and two tool keys, each at least 44px wide, plus their frame and gaps.
  const minimum = mobile ? 232 : 140;
  const clear = obstacles.map((b) => ({
    left: b.left - gap,
    top: b.top - gap,
    right: b.right + gap,
    bottom: b.bottom + gap,
  }));
  const lanes = [
    { ...bounds, right: Math.min(bounds.right, Math.floor(floor.left) - gap) },
    { ...bounds, left: Math.max(bounds.left, Math.ceil(floor.right) + gap) },
    { ...bounds, bottom: Math.min(bounds.bottom, Math.floor(floor.top) - gap) },
  ];
  let best: CueSlot | null = null;
  let bestScore = -Infinity;
  for (const [i, lane] of lanes.entries()) {
    const blocks = clear.filter(
      (b) => b.right > lane.left && b.left < lane.right && b.bottom > lane.top && b.top < lane.bottom,
    );
    const xs = new Set([
      lane.left,
      lane.right - ideal,
      ...blocks.flatMap((b) => [Math.ceil(b.right), Math.floor(b.left) - ideal]),
    ]);
    for (const left of xs) {
      if (left < lane.left || left + minimum > lane.right) continue;
      // A useful width ends at the lane's edge or just before an obstacle.
      const widest = Math.min(ideal, lane.right - left);
      const widths = new Set([widest, ...blocks.map((b) => Math.floor(b.left) - left)]);
      for (const width of widths) {
        if (width < minimum || width > widest) continue;
        const column = blocks.filter((b) => left < b.right && left + width > b.left).sort((a, b) => a.top - b.top);
        let top = lane.top;
        const consider = (bottom: number) => {
          const height = Math.floor(bottom) - top;
          if (height < (mobile ? 148 : 72)) return;
          // Prefer room for a complete cue before its position. Extra empty height beyond
          // a useful reading column isn't worth moving for. Stable across report changes.
          const score =
            (i === 2 ? -1e7 : 0) +
            Math.min(height, 260) * Math.min(width, ideal) -
            (i === 1 ? 1500 : 0) -
            (top - lane.top) * 2 -
            (i === 1 ? lane.right - left - width : left - lane.left);
          if (score > bestScore) {
            bestScore = score;
            best = { left, top, width, height };
          }
        };
        for (const b of column) {
          consider(Math.min(lane.bottom, b.top));
          top = Math.max(top, Math.ceil(b.bottom));
        }
        consider(lane.bottom);
      }
    }
  }
  return best;
}
