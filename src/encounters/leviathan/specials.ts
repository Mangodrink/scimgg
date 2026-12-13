import { LEVIATHAN_SPOTANIMS } from './constants';
import { SMOKE_BLAST_OFFSET } from './smokeBlast';

/**
 * The specials a wound hit starts: their order, their timelines and the damage reduction while one runs.
 * The Lightning Barrage's beam and orbs are in `lightningBarrage.ts`, the Smoke Blast's spits and blast in
 * `smokeBlast.ts`. See docs/encounters/leviathan-policy.md#specials.
 */

export type LeviathanSpecial = 'lightning' | 'smoke';

/**
 * The first special of a run: drawn evenly from the run's seed. Recorded: R1's first was a Smoke Blast and R2's a
 * Lightning Barrage; S says it is shown by where the first roar's debris stays ("east and west" for Lightning, "north
 * and south" for Smoke). The even draw is Policy (open question 13).
 */
export function firstSpecial(random: () => number): LeviathanSpecial {
  return random() < 0.5 ? 'lightning' : 'smoke';
}

/** Recorded: R2's nine specials alternate (`LEVIATHAN_STUNS`). */
export function nextSpecial(previous: LeviathanSpecial | null, first: LeviathanSpecial): LeviathanSpecial {
  if (previous === null) return first;
  return previous === 'lightning' ? 'smoke' : 'lightning';
}

/**
 * The chat on the wound tick, after "You hit the Leviathan right in its weak spot!". Recorded: R2's nine wounds
 * (`LEVIATHAN_STUNS`) and R1's one (relative tick 132).
 */
export const SPECIAL_MESSAGES: Readonly<Record<LeviathanSpecial, string>> = {
  lightning: 'The Leviathan charges up a lightning attack...',
  smoke: 'The Leviathan begins to spit out debris...',
};

/** "Damage dealt to the Leviathan is reduced by 33% for the duration of each special attack" (Strategies). */
export const LEVIATHAN_SPECIAL_DAMAGE_MULTIPLIER = 0.67;

/**
 * A clip on the boss `offset` ticks after the wound, with a graphic on it if `spotAnimId` is set. A one-tick loop held
 * until the next clip sets `untilOffset`: it is played again every tick before that offset, as the client's loop
 * repeats (the cache's 10286 and 10289 are 30 cycles long), like the volley's `projectileLoop`.
 */
interface SpecialClip {
  readonly offset: number;
  readonly clipId: string;
  readonly spotAnimId?: number;
  readonly untilOffset?: number;
  /** Client cycles the clip waits before it starts. */
  readonly delayCycles?: number;
}

interface SpecialTimeline {
  readonly clips: readonly SpecialClip[];
  /** The end clip's offset from the wound: the reduction lasts through it. */
  readonly endOffset: number;
  /** Ticks from the end clip to the next volley. */
  readonly nextVolleyDelay: number;
}

/**
 * Recorded (`LEVIATHAN_LIGHTNING`): 10285 three ticks after the wound, the 10286 loop from 7, 10287 on 42,
 * the next orb 6 ticks after it. 10285 starts 30 cycles on (P1 6 of 6, P2 1 of 1), 11 before its sound 7051. The
 * beam and its orbs are in `lightningBarrage.ts`.
 */
const LIGHTNING_TIMELINE: SpecialTimeline = {
  clips: [
    { offset: 3, clipId: 'spinStart', delayCycles: 30 },
    { offset: 7, clipId: 'spinLoop', untilOffset: 42 },
    { offset: 42, clipId: 'spinEnd' },
  ],
  endOffset: 42,
  nextVolleyDelay: 6,
};

/**
 * Recorded (`LEVIATHAN_SMOKE`): 10288 three ticks after the wound, 10289 on 4, 10290 with graphic 2494 on 13,
 * 10287 with graphic 2505 on 16 (the blast), and the next orb 8 ticks after it.
 */
const SMOKE_TIMELINE: SpecialTimeline = {
  clips: [
    { offset: 3, clipId: 'spitStart' },
    { offset: 4, clipId: 'spitLoop', untilOffset: 13 },
    { offset: 13, clipId: 'explosionStart', spotAnimId: LEVIATHAN_SPOTANIMS.smokeExplosion },
    { offset: SMOKE_BLAST_OFFSET, clipId: 'spinEnd', spotAnimId: LEVIATHAN_SPOTANIMS.smokeBlast },
  ],
  endOffset: SMOKE_BLAST_OFFSET,
  nextVolleyDelay: 8,
};

const LEVIATHAN_SPECIAL_TIMELINES: Readonly<Record<LeviathanSpecial, SpecialTimeline>> = {
  lightning: LIGHTNING_TIMELINE,
  smoke: SMOKE_TIMELINE,
};

/** A special under way, started by the wound hit on `woundTick`. */
export interface ActiveSpecial {
  readonly kind: LeviathanSpecial;
  readonly woundTick: number;
  readonly endTick: number;
  readonly nextVolleyTick: number;
}

export function startSpecial(kind: LeviathanSpecial, woundTick: number): ActiveSpecial {
  const { endOffset, nextVolleyDelay } = LEVIATHAN_SPECIAL_TIMELINES[kind];
  const endTick = woundTick + endOffset;
  return { kind, woundTick, endTick, nextVolleyTick: endTick + nextVolleyDelay };
}

export function specialClipsAt(special: ActiveSpecial, tick: number): readonly SpecialClip[] {
  const offset = tick - special.woundTick;
  return LEVIATHAN_SPECIAL_TIMELINES[special.kind].clips.filter((clip) =>
    clip.untilOffset === undefined ? clip.offset === offset : offset >= clip.offset && offset < clip.untilOffset,
  );
}

/**
 * Damage to it from an attack started on `launchTick`: x0.67, floored, for an attack started from the wound tick
 * through the end clip, wherever it lands. The wound hit itself, which starts the special, is not reduced. Recorded
 * (`LEVIATHAN_SPECIAL_END_HITS`, six Awakened recordings of 2026-11-25 and 2026-11-26): the 43 bow shots started up to
 * the end clip that landed after it hit at most 0.67 of the unreduced max hit of the setup each was shot in (77, 83 or
 * 88), while of the 13 started after it, 68 and 74 went above that (on max hits of 77 and 88). Judging the start of the window by the launch too is Policy.
 */
export function reduceSpecialDamage(special: ActiveSpecial | null, launchTick: number, damage: number): number {
  if (!special || launchTick < special.woundTick || launchTick > special.endTick) return damage;
  return Math.floor(damage * LEVIATHAN_SPECIAL_DAMAGE_MULTIPLIER);
}
