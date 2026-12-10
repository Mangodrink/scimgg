import { OSRS_TICK_MS } from '../../types/simulation';
import type { PlayerVisualState } from '../core/interpolation';
import { recordedPlayerVisual } from '../core/replayPresentation';
import type { PlayerPrimaryCue } from '../core/replayPrimaryCues';
import type { PrimaryCue } from '../core/replayPrimaryIndex';
import type { GhostFrame, GhostTile } from './ghostActorInput';

/** Where and how the ghost stands at one displayed ghost tick, sampled from its frames alone. */
export interface GhostPose {
  /** The displayed ghost tick: the scene's displayed whole tick plus the source's offset. */
  readonly tick: number;
  /** How far the presentation clock is through `tick`, 0..1. 1 completes `tick`; it never reaches the next. */
  readonly tickProgress: number;
  readonly frameIndex: number;
  readonly frame: GhostFrame;
  /** How far through `frame`'s movement the pose is, 0..1; 1 once the frame is held past its tick. */
  readonly progress: number;
  readonly visual: PlayerVisualState;
}

/** The index of the last frame at or before tick `tick`, or -1. */
export function ghostFrameIndexAt(frames: readonly GhostFrame[], tick: number): number {
  let lower = 0;
  let upper = frames.length;
  while (lower < upper) {
    const middle = (lower + upper) >>> 1;
    if (frames[middle].tick <= tick) lower = middle + 1;
    else upper = middle;
  }
  return lower - 1;
}

/**
 * The ghost's pose at displayed ghost tick `tick`, `tickProgress` (0..1) through it, by the replayed
 * player's own rule: the frame of `tick` plays its movement over the tick that follows it. The frame
 * is chosen by `tick` alone, so a presentation clock that has settled at the end of a held tick
 * (`tickProgress` 1) completes that tick's frame and never shows the next one before the scene
 * displays it. Null before the first frame.
 */
export function sampleGhostPose(frames: readonly GhostFrame[], tick: number, tickProgress: number): GhostPose | null {
  if (!Number.isFinite(tick) || !Number.isFinite(tickProgress)) return null;
  const clamped = Math.min(1, Math.max(0, tickProgress));
  const frameIndex = ghostFrameIndexAt(frames, tick);
  if (frameIndex < 0) return null;
  const frame = frames[frameIndex];
  const progress = frame.tick === tick ? clamped : 1;
  const visual = recordedPlayerVisual(
    {
      previousTile: frame.previousTile,
      path: frame.path,
      tile: frame.tile,
      facing: frame.facing,
      attacking: frame.attackTarget !== null,
      running: frame.running,
    },
    progress,
  );
  return { tick, tickProgress: clamped, frameIndex, frame, progress, visual };
}

/** The animation cues of every frame, in the shape the replay's primary timeline samples. */
export function ghostPrimaryCues(frames: readonly GhostFrame[]): PrimaryCue<PlayerPrimaryCue>[] {
  const cues: PrimaryCue<PlayerPrimaryCue>[] = [];
  frames.forEach((frame, frameIndex) => {
    for (const cue of frame.cues)
      cues.push({
        frameIndex,
        tick: frame.tick,
        value: { tick: frame.tick, kind: cue.kind, sequenceIds: cue.sequenceIds },
      });
  });
  return cues;
}

/**
 * The world click cross's sprite (`public/yellow_click.webp`): four 100 ms frames, then nothing.
 * Each frame's diagonal arms, as [inner, outer] per-axis extents from the center in halves of the
 * sprite (16 px, so 8 px is 1): the X opens, then its arms retract into the corners.
 */
export const CLICK_CROSS_ARMS: readonly (readonly [number, number])[] = [
  [0, 0.5],
  [0, 0.75],
  [0.375, 0.75],
  [0.625, 0.75],
];
const CLICK_CROSS_FRAME_MS = 100;

export interface GhostClickCross {
  readonly tile: GhostTile;
  /** Index into {@link CLICK_CROSS_ARMS}. */
  readonly spriteFrame: number;
}

/** The click crosses showing at `pose`: its frame's clicks, from the start of that frame's tick. */
export function ghostClickCrosses(pose: GhostPose): GhostClickCross[] {
  const { frame } = pose;
  if (frame.clicks.length === 0 || frame.tick !== pose.tick) return [];
  const spriteFrame = Math.floor((pose.tickProgress * OSRS_TICK_MS) / CLICK_CROSS_FRAME_MS);
  if (spriteFrame < 0 || spriteFrame >= CLICK_CROSS_ARMS.length) return [];
  return frame.clicks.map((click) => ({ tile: click.tile, spriteFrame }));
}
