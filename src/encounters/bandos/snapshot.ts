import type { GraardorAttackStyle } from '../../npcs/bandos/graardor';

/** `fight` lasts until Graardor and every sergeant the run spawned are dead; then `defeated`. */
export type BandosStage = 'lead_in' | 'fight' | 'defeated';

/**
 * General Graardor's public per-tick payload. Plain, readonly, `structuredClone`-safe data: the
 * replay recorder clones it every frame.
 */
export interface BandosPublicState {
  readonly stage: BandosStage;
  /** T0: the tick Graardor appears and can first be targeted. */
  readonly bossSpawnTick: number;
  /** The tick the sergeants appear, or null when the run has none. */
  readonly sergeantSpawnTick: number | null;
  /**
   * The respawn preset's clock. `leadInTicks` are simulated; `skippedTicks` are the rest of the
   * normal respawn timer, which the preset skips and no tick of the run stands for.
   */
  readonly respawn: {
    readonly normalRespawnTicks: number;
    readonly leadInTicks: number;
    readonly skippedTicks: number;
  };
  /** Graardor's most recent attack start, the cue a recovery is timed from. Null before his first. */
  readonly lastBossAttack: {
    readonly style: GraardorAttackStyle;
    readonly launchTick: number;
    readonly impactTick: number;
  } | null;
  /** Attacks Graardor has started this run. */
  readonly bossAttackCount: number;
}

export type BandosVisuals = Record<string, never>;
