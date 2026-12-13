import type { ReplayFramePreview, ReplayFrameSnapshot } from '../../core/replayFrameStore';
import { frameIndexAtMs, frameStartMs } from '../../core/replayTimeline';
import { type Coordinate, OSRS_TICK_MS, type PlayerForcedMove } from '../../types/simulation';
import { calculateVisualPlayerPosition, type PlayerVisualState } from './interpolation';

/** The player facts of one recorded tick that its pose is sampled from. */
export interface RecordedPlayerMotion {
  readonly previousTile: Readonly<Coordinate>;
  readonly path: readonly Readonly<Coordinate>[];
  readonly tile: Readonly<Coordinate>;
  /** A forced move this tick, glided rather than walked (`SimulationState.playerForcedMove`). */
  readonly forcedMove?: PlayerForcedMove;
  readonly facing: number;
  /** Holding an attack target: the recorded facing wins over the step direction. */
  readonly attacking: boolean;
  readonly running: boolean;
}

/**
 * The player's pose `progress` (0..1) through the tick a recorded frame closes, sampled without
 * history: the rule replay review and the training ghost both draw a recorded player by.
 */
export function recordedPlayerVisual(motion: RecordedPlayerMotion, progress: number): PlayerVisualState {
  const visual = calculateVisualPlayerPosition(
    motion.previousTile,
    motion.path,
    motion.tile,
    progress,
    motion.facing,
    motion.forcedMove,
  );
  const facingAngle = motion.attacking ? motion.facing : visual.facingAngle;
  return {
    ...visual,
    facingAngle,
    targetAngle: facingAngle,
    simIsMoving: visual.isVisuallyMoving,
    isRunning: visual.isVisuallyMoving && motion.running,
    isTurning: false,
    locomotionState: visual.locomotionState ?? null,
  };
}

export function getReplayPresentation(snapshot: ReplayFrameSnapshot | undefined, fallback: ReplayFramePreview) {
  const completedSnapshot = snapshot?.preview?.completedBoundary === true;
  const history = snapshot?.history;
  const playheadMs = snapshot?.playheadMs ?? frameStartMs(history ?? [], fallback.frameIndex);
  const frameIndex =
    snapshot?.preview?.frameIndex ?? (history?.length ? frameIndexAtMs(history, playheadMs) : fallback.frameIndex);
  const recordedFrame = history?.[frameIndex];
  // Recorder history omits damageHistory; the committed copy restores it for overlays.
  const committedFrame = frameIndex === fallback.frameIndex && recordedFrame?.events === fallback.events;
  const frame = snapshot?.preview ?? (committedFrame ? fallback : recordedFrame) ?? fallback;
  const elapsedMs = snapshot?.preview ? 0 : Math.max(0, playheadMs - frameStartMs(history ?? [], frameIndex));
  // A tick that ran late plays for as long as it took, but like the live view its motion
  // completes in one tick and then holds: the render clock must not run past where the next
  // tick starts it again. Past the last frame it runs on, through the recording's tail.
  const lastFrame = history === undefined || frameIndex >= history.length - 1;
  // A takeover preflight shows the completed snapshot, not the beginning of its motion interval.
  // Keep its original frame index/event cutoff even though its canonical pose time reaches T+1.
  const renderElapsedMs = completedSnapshot ? OSRS_TICK_MS : lastFrame ? elapsedMs : Math.min(elapsedMs, OSRS_TICK_MS);
  const tickProgress = completedSnapshot ? 1 : Math.min(elapsedMs / OSRS_TICK_MS, 1);
  const state = frame.state;
  const playerVisual = recordedPlayerVisual(
    {
      previousTile: state.playerPreviousPosition,
      path: state.playerMovementPath,
      tile: state.playerPosition,
      forcedMove: state.playerForcedMove,
      facing: state.playerFacingAngle,
      attacking: Boolean(state.attackTarget),
      running: state.playerIsRunning,
    },
    tickProgress,
  );
  return {
    state,
    events: frame.events,
    frameIndex,
    tickProgress,
    timeMs: state.currentTick * OSRS_TICK_MS + renderElapsedMs,
    interpolatedTick: state.currentTick + tickProgress,
    playerVisual,
    previewing: snapshot?.preview !== undefined,
    replayHistory: history ? { frames: history, throughFrameIndex: frameIndex } : undefined,
  };
}
