import { isYamaSnapshot } from '../../../core/encounters/snapshot';
import { isCoreEvent } from '../../../core/events/types';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import {
  FIREBALL_EXPLOSION_OFFSET,
  FIREBALL_IMPACT_OFFSET,
  FIREBALL_SET_OFFSETS,
  YAMA_FIREBALL_DELAY,
} from '../../../encounters/yamaP3/constants';
import { VOID_FLARE_CHARGE_TICKS, YAMA_FULL_FIGHT_HP } from '../../../encounters/yamaP3/contractConfig';
import { getFireballBurstAimedOn, getFireballPerfectDodgeTiles } from '../../../encounters/yamaP3/fireball';
import { DEFAULT_WAVE_DELTAS, DEFAULT_WAVE_PERIOD, getWaveTiles, isWaveTile } from '../../../encounters/yamaP3/waves';
import {
  DEFAULT_YAMA_ATTACK_PATTERN,
  getAttackKindForStyle,
  getYamaBeatInfo,
  VOID_FLARE_UNTARGETABLE_TICKS,
  type YamaBeatInfo,
} from '../../../npcs/yama/timing';
import { isTileInYamaMeleeRange } from '../../../npcs/yama/yama';
import { cloneCombatSupplies, createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createDefaultStats } from '../../../types/playerState';
import { type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { moveFactsOf } from '../../groundClick';
import { sameInput } from '../../guided';
import type {
  Baseline,
  BeatApplicability,
  BeatContext,
  Comparability,
  EndsWhen,
  Goal,
  GroundClickAim,
  Guidance,
  Hazard,
  Measure,
  MissReason,
  OffsetInput,
  Opportunity,
  Outcome,
  Sample,
  Signal,
  Situation,
  SpawnKind,
  TakeInput,
  Tech,
  TickInput,
  Tile,
  Tip,
  WorldContext,
} from '../../model';
import { GROUND_CLICK_REACH, plainClick, tileDistance } from '../../stepMarks';
import { beforeOffset, beforeTick, clickSpawned, decision, protect, walkTo, worldContextOf } from '../../tech';
import {
  CRASH_LINES,
  type CrashSet,
  crashAim,
  crashSetAimedIn,
  crashSetsIn,
  crashStillCatches,
  lastRead,
  markUpAtExplosion,
} from './crashAnswers';
import {
  ownWaveAim,
  RETURN_BEFORE_WAVE_INSTRUCTION,
  returnAim,
  type WavePass,
  waveConfigIn,
  waveLife,
  wavePassIn,
  waveStepAim,
} from './waveAnswers';

/**
 * Yama phase 3, as training sees it: pinned setups, the tell and wave signals, and goals judged on
 * the fight's own resolution facts. Facts: `docs/encounters/yama-facts-spec.md`.
 */

const YAMA = 'yama';
const PLAYER = 'player';

/** The damage record's source for Yama's own attacks. */
const YAMA_ATTACK_SOURCE = 'YamaAttack';
/** `YamaEncounter.resolveHazards` labels a wave's damage with this source. */
const WAVE_DAMAGE_SOURCE = 'Waves';

/** Every Yama situation starts from these, so a take relies on nothing rolled. */
const SEEDS = { encounterSeed: 123, fireballSeed: 124, voidFlareSeed: 125, firstRangeMageType: 'range' } as const;
const COMBAT_SEED = 123;

type Style = 'magic' | 'range';

const STYLES: readonly Style[] = ['magic', 'range'];
const PROTECTION_NAME: Record<Style, string> = { magic: 'Protect from Magic', range: 'Protect from Missiles' };

const ORDINALS = ['first', 'second', 'third'];

function ordinal(index: number): string {
  return ORDINALS[index] ?? `number ${index + 1}`;
}

/* ------------------------------------------------------------------------------------------------
 * The phase as it is fought: a real Yama loadout, every attack of Yama's on, the learner attacking
 * throughout, and goals judged on what the fight resolved. Facts: `docs/encounters/yama-facts-spec.md`
 * §1 (cadence, alternation, flares) and §5 (waves, fireballs); `src/npcs/yama/timing.ts`.
 * --------------------------------------------------------------------------------------------- */

/** Yama's loadout presets (`EQUIPMENT_PRESETS.yama_p3`) a phase Tech fights with. */
export type YamaLoadout = 'learner-mage' | 'max-mage' | 'melee';

/** What a phase Tech adds to Yama's own attacks (magic, ranged and melee, always on). */
export interface PhaseLayers {
  readonly fireballs?: boolean;
  readonly waves?: boolean;
  readonly voidFlares?: boolean;
  /** Pins the axis every Shadow Crash burst opens on; absent, the fight's own coin flip per burst. */
  readonly fireballStart?: 'vertical' | 'horizontal';
}

/**
 * The autocast for the mage sets: the Yama sets carry no preselected spell, and their Arceuus pouch
 * holds the runes for Dark Demonbane (`ARCEUUS_DIVINE_RUNE_POUCH` in `src/data/playerPresets.ts`).
 */
const MAGE_AUTOCAST = 'Dark Demonbane';

const PATTERN = DEFAULT_YAMA_ATTACK_PATTERN;
/** One loop of Yama's song: ten beats of seven ticks. */
const LOOP_TICKS = PATTERN.beatsPerCycle * PATTERN.beatIntervalTicks;
/**
 * The beat a loop starts on: the first beat at or after the beat-8 flare pair's fuse, so that every
 * hazard of a loop resolves inside it. The pair spawns a tick after its beat and detonates
 * `VOID_FLARE_CHARGE_TICKS` later (facts spec §1); the burst of beat 0 lands within the two beats
 * before it, and the ranged and magic autos land three ticks after they start. On base Yama: beat 2.
 */
const LOOP_START_BEAT =
  Math.ceil(
    (PATTERN.voidFlareBeats[0] * PATTERN.beatIntervalTicks + 1 + VOID_FLARE_CHARGE_TICKS) / PATTERN.beatIntervalTicks,
  ) % PATTERN.beatsPerCycle;
/** Phase 3's first beat: Yama's first decision, a Shadow Crash beat without an attack. */
const PHASE_START_TICK = PATTERN.beatStartTick;
/** The first full loop starts on the loop beat of the second cycle: the first cycle is irregular. */
const FIRST_LOOP_TICK = PHASE_START_TICK + (PATTERN.beatsPerCycle + LOOP_START_BEAT) * PATTERN.beatIntervalTicks;
/** The opening runs from the phase's first beat to the first full loop. */
const OPENING_TICKS = FIRST_LOOP_TICK - PHASE_START_TICK;
/** A ready attack left unused for longer than one of Yama's beats is no longer fighting him. */
const ATTACK_GRACE_TICKS = PATTERN.beatIntervalTicks;
/** `resolveFireballHazards` labels Shadow Crash damage with this source. */
const FIREBALL_DAMAGE_SOURCE = 'Fireball';

const TELL_NAME: Record<Style, string> = { magic: 'fire', range: 'shadow' };
const PROTECTION_PRAYER: Record<Style, PrayerType> = { magic: PrayerType.ProtectMagic, range: PrayerType.ProtectRange };
const AUTO_KINDS = new Set<string>([getAttackKindForStyle('magic'), getAttackKindForStyle('range')]);
const MELEE_KIND = getAttackKindForStyle('melee');

/** Yama's beat on `tick` by the fight's own attack pattern (read from `sample`), or null off a beat. */
function beatAt(sample: Sample, tick: number): YamaBeatInfo | null {
  const snapshot = sample.state.encounter;
  if (!isYamaSnapshot(snapshot)) return null;
  const beat = getYamaBeatInfo(tick, snapshot.state.attackPattern);
  return beat.isBeat ? beat : null;
}

function yamaAlive(sample: Sample): boolean {
  return sample.state.npcs.some((npc) => npc.id === YAMA && npc.alive);
}

function damagedBy(sample: Sample, source: string): boolean {
  return sample.state.damageHistory.some(
    (entry) => entry.tick === sample.tick && entry.targetId === PLAYER && entry.source === source,
  );
}

/** The two tiles across a Shadow Crash line, in the player's words (`getFireballPerfectDodgeTiles`). */
const ACROSS_LINE: Record<string, { readonly line: string; readonly across: string }> = {
  vertical: { line: 'runs north–south', across: CRASH_LINES.vertical.across },
  horizontal: { line: 'runs east–west', across: CRASH_LINES.horizontal.across },
  diagonal: { line: 'runs north-west to south-east', across: CRASH_LINES.diagonal.across },
  'diagonal-alt': { line: 'runs north-east to south-west', across: CRASH_LINES['diagonal-alt'].across },
};

/** The Shadow Crash set whose impact or explosion resolved on this sample (the fight's own offsets for each). */
function resolvingCrash(sample: Sample): { readonly angle: string; readonly exploded: boolean } | null {
  const snapshot = sample.state.encounter;
  if (!isYamaSnapshot(snapshot)) return null;
  for (const fireball of snapshot.visuals.fireballStates) {
    if (fireball.angle === null) continue;
    if (fireball.ticksIntoPhase === FIREBALL_IMPACT_OFFSET) return { angle: fireball.angle, exploded: false };
    if (fireball.ticksIntoPhase === FIREBALL_EXPLOSION_OFFSET) return { angle: fireball.angle, exploded: true };
  }
  return null;
}

/**
 * Yama's magic and ranged attacks in a fight that opens with `opener` (the situation's seed) and in
 * which he casts on every beat he can, as every example's does, in order and without end: each by
 * the tick it starts on and its style. The one schedule of his casts. An attack starts the tick after
 * a beat that casts one (`yama.ts`), and the style swaps with every cast (facts spec §1, ranged-style
 * alternation), so a Shadow Crash beat without an attack does not flip it. With `everyBeat` (the
 * drill's `attackOnShadowCrashBeats`) those beats cast too, each one a swap.
 */
function* castSchedule(
  opener: Style,
  everyBeat: boolean,
): Generator<{ readonly start: number; readonly style: Style }> {
  const other: Style = opener === 'magic' ? 'range' : 'magic';
  let count = 0;
  for (let beat = PHASE_START_TICK; ; beat++) {
    const info = getYamaBeatInfo(beat, PATTERN);
    if (!info.isBeat || (info.fireballBeatKind === 'snap' && !everyBeat)) continue;
    yield { start: beat + 1, style: count % 2 === 0 ? opener : other };
    count += 1;
  }
}

/**
 * Each of those attacks starting in a section that starts on `startTick` and runs `ticks`, as the
 * offset a switch for it lands on (before the tick after its tell) and its style.
 */
function castsIn(options: {
  readonly startTick: number;
  readonly ticks: number;
  readonly opener: Style;
  /** The drill's option (`situation`'s `attackOnShadowCrashBeats`). */
  readonly everyBeat?: boolean;
}) {
  const casts: { readonly offset: number; readonly style: Style }[] = [];
  for (const { start, style } of castSchedule(options.opener, options.everyBeat === true)) {
    const tell = start - options.startTick;
    if (tell + 1 > options.ticks) break;
    if (tell >= 0) casts.push({ offset: tell + 1, style });
  }
  return casts;
}

/** The latest of those attacks starting on or before `tick`; undefined before the first. */
function scheduledCast(
  opener: Style,
  everyBeat: boolean,
  tick: number,
): { readonly start: number; readonly style: Style } | undefined {
  let latest: { readonly start: number; readonly style: Style } | undefined;
  for (const cast of castSchedule(opener, everyBeat)) {
    if (cast.start > tick) break;
    latest = cast;
  }
  return latest;
}

/**
 * The lesson that practices each of the phase's mechanics on its own, by id: what a miss on that
 * mechanic in any other lesson offers (`practicedIn`; the catalog checks each exists). The melee
 * method and the perfect dodge are checked only in their own lessons, so they point nowhere.
 */
const PRACTICE = {
  prayers: 'yama-mage-prayers',
  crash: 'yama-crash-read',
  waves: 'yama-shadow-waves',
  flares: 'yama-flare-pair',
} as const;

const unprotectedAttack: Hazard = {
  name: 'unprotected attack',
  practicedIn: PRACTICE.prayers,
  observe: (sample) => {
    for (const event of sample.events) {
      if (!isCoreEvent(event, 'hit_applied') || event.targetId !== PLAYER || event.prayedCorrectly !== false) continue;
      if (event.attackKind === MELEE_KIND) {
        // Not a prayer switch missed: the prayers tip does not answer it.
        return {
          reason: 'Yama hit you with his axe because you were in melee range. Keep at least one tile between you.',
          untipped: true,
        };
      }
      if (!AUTO_KINDS.has(event.attackKind)) continue;
      const style: Style = event.attackKind === getAttackKindForStyle('magic') ? 'magic' : 'range';
      const other: Style = style === 'magic' ? 'range' : 'magic';
      const wanted = PROTECTION_NAME[style];
      const active = sample.state.activePrayer;
      if (active === null) {
        return `Yama's ${TELL_NAME[style]} attack hit you with no protection prayer on.`;
      }
      return active === PROTECTION_PRAYER[other]
        ? `Yama's ${TELL_NAME[style]} attack hit you through ${PROTECTION_NAME[other]}.`
        : `Yama's ${TELL_NAME[style]} attack hit you without ${wanted}.`;
    }
    return null;
  },
};

/**
 * A reminder in every lesson: an attack left unused costs damage, not the mechanic the lesson teaches,
 * and Guided holds no click back on Yama after a step.
 */
/** What a learner who has not clicked Yama again after the flares is told, in every lesson with flares. */
const BACK_ON_YAMA_ADVICE = 'Once both flares are dead, attack Yama again.';

/** Whether the learner has left a ready attack unused for longer than the grace, with Yama alive. */
function attackIdle(sample: Sample): boolean {
  if (!yamaAlive(sample)) return false;
  const ready = sample.state.playerNextAttackTick;
  // Never attacked at all: idle since the fight began, not since this cycle did, so the condition
  // does not seem to stop at every cycle start.
  const idle = ready < 0 ? sample.tick : sample.tick - ready;
  return idle > ATTACK_GRACE_TICKS;
}

/**
 * Whether what the learner last attacked was a void flare: they have not clicked Yama since. Yama and
 * his flares are all there is to attack.
 */
function lastOnFlare(sample: Sample): boolean {
  const last = sample.state.lastAttackTarget;
  return last !== null && last !== YAMA;
}

const stoppedAttacking: Hazard = {
  name: 'stopped attacking',
  reminder: { advice: 'A step cancels your attack. Click Yama again after each step.' },
  // Not when the last thing attacked was a flare: no step was the cause (`stoppedAfterFlares`).
  observe: (sample) =>
    attackIdle(sample) && !lastOnFlare(sample)
      ? 'You stopped attacking Yama. A step cancels your attack, so click him again after each step.'
      : null,
};

/**
 * {@link stoppedAttacking} when the cause was the flares: the last thing attacked was a flare, none
 * is alive now, and Yama has not been clicked again. In the lessons with flares and the whole fight.
 * At most one of the two fires; with a flare still alive neither does (the flare is what to attack).
 */
const stoppedAfterFlares: Hazard = {
  name: 'stopped attacking after the flares',
  reminder: { advice: BACK_ON_YAMA_ADVICE },
  observe: (sample) =>
    attackIdle(sample) && lastOnFlare(sample) && !flaresIn(sample).some((flare) => flare.alive)
      ? 'You stopped attacking Yama once the flares were dead. Click him again.'
      : null,
};

const crashHit: Hazard = {
  name: 'Shadow Crash hit',
  practicedIn: PRACTICE.crash,
  observe: (sample) => {
    if (!damagedBy(sample, FIREBALL_DAMAGE_SOURCE)) return null;
    const crash = resolvingCrash(sample);
    const across = crash === null ? undefined : ACROSS_LINE[crash.angle];
    if (crash === null || across === undefined) {
      return 'A Shadow Crash hit you.';
    }
    return crash.exploded
      ? 'A Shadow Crash explosion caught you: it spreads along the line of fireballs.'
      : 'A Shadow Crash fireball landed on you.';
  },
};

/** A burst's three sets are aimed `FIREBALL_SET_OFFSETS` apart; the last explodes `FIREBALL_EXPLOSION_OFFSET` ticks after it is aimed. */
const BURST_TICKS = FIREBALL_SET_OFFSETS[FIREBALL_SET_OFFSETS.length - 1] + FIREBALL_EXPLOSION_OFFSET;

/**
 * A perfect dodge of each set of a burst whose first set the cycle starts on: the encounter's own
 * `yama_perfect_dodge`, decided on the set's explosion tick (`resolveFireballHazards`).
 */
const perfectDodges: Outcome[] = FIREBALL_SET_OFFSETS.map((after, set) => {
  const explodes = after + FIREBALL_EXPLOSION_OFFSET;
  return {
    name: `perfect dodge, ${ordinal(set)} Shadow Crash`,
    observe: (sample, cycle) => {
      if (cycle.offset !== explodes) return null;
      if (sample.events.some((event) => event.type === 'yama_perfect_dodge')) return { passed: true };
      return {
        passed: false,
        reason: `No perfect dodge on the ${ordinal(set)} Shadow Crash. Only the tile exactly one step to the side of the center fireball counts. Two steps away does not.`,
      };
    },
  };
});

/** Yama started a swing on this sample: he decided it on the beat, with the player in his reach. */
function yamaSwung(sample: Sample): boolean {
  return sample.events.some(
    (event) => isCoreEvent(event, 'attack_started') && event.sourceId === YAMA && event.attackKind === MELEE_KIND,
  );
}

/** Yama's casts that landed on the player on the right protection prayer since `fromTick`, by style. */
function prayedAgainstSince(sample: Sample, fromTick: number): Set<string> {
  const styles = new Set<string>();
  const history = sample.state.damageHistory;
  for (let index = history.length - 1; index >= 0 && history[index].tick >= fromTick; index--) {
    const entry = history[index];
    if (entry.targetId === PLAYER && entry.source === YAMA_ATTACK_SOURCE && entry.prayedCorrectly === true) {
      styles.add(entry.attackType);
    }
  }
  return styles;
}

/** The styles of Yama's attacks that landed on the player since `fromTick`, on the right prayer or not. */
function landedSince(sample: Sample, fromTick: number): Set<string> {
  const styles = new Set<string>();
  const history = sample.state.damageHistory;
  for (let index = history.length - 1; index >= 0 && history[index].tick >= fromTick; index--) {
    const entry = history[index];
    if (entry.targetId === PLAYER && entry.source === YAMA_ATTACK_SOURCE) styles.add(entry.attackType);
  }
  return styles;
}

/**
 * The prayer lesson happened: by the end of the cycle Yama landed both a fire and a shadow attack, each
 * on its protection prayer (the fight's own `prayedCorrectly`, read from the damage record). He casts
 * only at a player out of his reach (`yama.ts` `postTick`), so a learner who stays in it meets no cast;
 * a swing alone is not judged here, whenever it comes, and a hit it lands unprotected is
 * `unprotectedAttack`'s.
 */
function castsPrayedAgainst(within: number): Outcome {
  return {
    name: 'right prayer for magic and ranged',
    practicedIn: PRACTICE.prayers,
    observe: (sample, cycle) => {
      const styles = prayedAgainstSince(sample, cycle.start.tick);
      if (styles.has('magic') && styles.has('range')) return { passed: true };
      if (cycle.offset < within) return null;
      // He used both and one landed off its prayer (the unprotected attack says which), or he did not use both.
      const landed = landedSince(sample, cycle.start.tick);
      return {
        passed: false,
        reason:
          landed.has('magic') && landed.has('range')
            ? 'You did not pray against both a magic and a ranged attack.'
            : 'Yama did not use both a magic and a ranged attack. In melee range he swings his axe instead: stay out of it.',
      };
    },
  };
}

/**
 * The melee lesson happened: the learner started a melee attack on Yama in the cycle, judged on the
 * fight's own `attack_started`. Any tile, step or timing that gets one in counts.
 */
function meleeAttackOnYama(within: number): Outcome {
  return {
    name: 'melee hit on Yama',
    observe: (sample, cycle) => {
      const hit = sample.events.some(
        (event) =>
          isCoreEvent(event, 'attack_started') &&
          event.sourceId === PLAYER &&
          event.targetId === YAMA &&
          event.attackKind.startsWith('melee'),
      );
      if (hit) return { passed: true };
      return cycle.offset >= within
        ? {
            passed: false,
            reason:
              'You did not land a melee hit on Yama. Step out of melee range before he attacks, then click him to step back in and hit.',
          }
        : null;
    },
  };
}

const meleeSwing: Hazard = {
  name: 'axe swing',
  observe: (sample) => {
    const snapshot = sample.state.encounter;
    if (!isYamaSnapshot(snapshot)) return null;
    const { lastAttackKind, lastAttackTick } = snapshot.state;
    return lastAttackKind === MELEE_KIND && lastAttackTick === sample.tick
      ? 'Yama hit you with his axe: you were in melee range when he picked his attack.'
      : null;
  },
};

/**
 * The wave rule, as `__tests__/waveRule.test.ts` certifies it: said when a wave hits a learner who
 * stood where one step works (the tile both arms land their lower row on: the middle mage tile, and
 * every second tile on its column) within the last three ticks, so the timing was what went wrong.
 */
const WAVE_HIT_REASON: MissReason = { reason: 'A shadow wave hit you. At two tiles away it is too late.' };
/**
 * Said instead when they stood nowhere that one step works: where they stood was what went wrong. The
 * waves tip is the timing from a tile where one step works, so it is not shown with this.
 */
const WAVE_HIT_OFF_CROSSING: MissReason = {
  reason: 'A shadow wave hit you. Stand on the middle tile, where its two arms cross: one step works there.',
  untipped: true,
};

/**
 * Whether both arms of a wave land their lower row on `tile` on some tick from `from` to `to`: the
 * tiles one step toward the wave passes it from (the fight's own `getWaveTiles`).
 */
function armsCrossOn(config: NonNullable<ReturnType<typeof waveConfigIn>>, tile: Tile, from: number, to: number) {
  for (let tick = from; tick <= to; tick++) {
    const lower = getWaveTiles(tick, tile[0], tile[0], tile[1], tile[1], config).filter((wave) => wave.layer === 0);
    if (lower.some((wave) => wave.waveType === 'L') && lower.some((wave) => wave.waveType === 'R')) return true;
  }
  return false;
}

/** Why the wave that hit on `sample` did: the timing, or where the learner stood (see the two reasons). */
function waveHitReason(sample: Sample): MissReason {
  const config = waveConfigIn(sample);
  if (config === null) return WAVE_HIT_REASON;
  // The hit read the tile the tick before left them on; an early step left the right tile two ticks back.
  for (let back = 1; back <= 3; back++) {
    const stood = sample.state.playerHistory.get(sample.tick - back);
    if (stood !== undefined && armsCrossOn(config, [stood[0], stood[1]], sample.tick - 3, sample.tick + 3)) {
      return WAVE_HIT_REASON;
    }
  }
  return WAVE_HIT_OFF_CROSSING;
}

const waveHit: Hazard = {
  name: 'shadow wave hit',
  practicedIn: PRACTICE.waves,
  observe: (sample) => (damagedBy(sample, WAVE_DAMAGE_SOURCE) ? waveHitReason(sample) : null),
};

/** A learner further than this from the tile a wave drill is read at is not in its lesson. */
const WAVE_NEAR = 3;
/**
 * Waves "close together": no further apart than the closest two of the base phase's wave cycle (its
 * `deltas`), and how long such a run of waves can last.
 */
const WAVE_CLOSE_GAP = Math.min(
  ...[...DEFAULT_WAVE_DELTAS]
    .sort((a, b) => a - b)
    .flatMap((delta, index, deltas) => (index === 0 ? [] : [delta - deltas[index - 1]])),
);
/** The longest a run of close waves lasts in the base phase, first to last: its `deltas`, chained by `WAVE_CLOSE_GAP`. */
const WAVE_SET_SPAN = [...DEFAULT_WAVE_DELTAS]
  .sort((a, b) => a - b)
  .reduce(
    (runs, delta, index, deltas) => {
      const close = index > 0 && delta - deltas[index - 1] <= WAVE_CLOSE_GAP;
      const span = close ? runs.span + delta - deltas[index - 1] : 0;
      return { span, longest: Math.max(runs.longest, span) };
    },
    { span: 0, longest: 0 },
  ).longest;

/**
 * The ticks a close group of waves reaches `at`, from the wave that reaches it on `first`: each wave
 * that follows the one before within `WAVE_CLOSE_GAP`. Read from the fight's own `isWaveTile`.
 */
function waveGroupFrom(config: NonNullable<ReturnType<typeof waveConfigIn>>, at: Tile, first: number): number[] {
  const arrivals = [first];
  for (let tick = first + 1; tick <= first + WAVE_SET_SPAN; tick++) {
    if (tick - arrivals[arrivals.length - 1] > WAVE_CLOSE_GAP) break;
    if (isWaveTile(at[0], at[1], tick, config)) arrivals.push(tick);
  }
  return arrivals;
}

/**
 * Whether the group's last wave, which reaches `at` on `last`, has gone by the learner where they
 * stood: on some tick up to `through` they stood (`stoodOn`), near `at`, on a tile it had by then
 * been on for the last time. By the fight's own `isWaveTile`. The one rule for the lesson's outcome,
 * which reads where the fight had them, and for a click Guided is asked to take, which reads where
 * the click would have them.
 */
function waveWentBy(
  stoodOn: (tick: number) => readonly [number, number] | undefined,
  through: number,
  config: NonNullable<ReturnType<typeof waveConfigIn>>,
  at: Tile,
  last: number,
): boolean {
  for (let stood = last - WAVE_NEAR; stood <= Math.min(through, last + WAVE_NEAR); stood++) {
    const tile = stoodOn(stood);
    if (tile === undefined) continue;
    const [x, y] = tile;
    // A wave is on a tile no more ticks before or after `at` than the tiles between them.
    const reach = Math.min(tileDistance([x, y], at), WAVE_NEAR);
    let on: number | null = null;
    for (let tick = last - reach; tick <= last + reach; tick++) {
      if (isWaveTile(x, y, tick, config)) on = tick;
    }
    if (on !== null && stood >= on) return true;
  }
  return false;
}

/**
 * The waves lesson happened: every wave of the close group whose first reaches `at` `lead` ticks after
 * the cycle's start went by the learner, who stood in its path, and none of them hit the learner for
 * as long as it was in the arena. Judged on the fight's own wave damage, `isWaveTile` and the waves'
 * own life (`waveLife`). A wave that has gone by where the learner stood is not over: it is two arms
 * that pass a tile off the middle column ticks apart, and a learner who then walks to the side is hit
 * by the other one. So a hit fails the lesson until the group's last wave has left the arena, and the
 * skip is earned only then (the judge stops looking at an outcome once it is met). Any move that gets
 * through or past each wave counts, and none is asked for by tile. A learner the waves never reached
 * has not done the lesson, which is also said only once they are over: until then one can still
 * reach them.
 */
function wavesPassed(at: Tile, lead: number): Outcome {
  return {
    name: 'shadow wave skip',
    observe: (sample, cycle) => {
      if (damagedBy(sample, WAVE_DAMAGE_SOURCE)) return { passed: false, ...waveHitReason(sample) };
      const config = waveConfigIn(sample);
      if (config === null) return null;
      const last = waveGroupFrom(config, at, cycle.start.tick + lead).at(-1)!;
      // The last tick it can still hit anyone: that tick's own hit is in this sample.
      if (sample.tick < waveLife(config, at, last).ends) return null;
      const stoodOn = (tick: number) =>
        tick === sample.tick ? sample.state.playerPosition : sample.state.playerHistory.get(tick);
      if (waveWentBy(stoodOn, sample.tick, config, at, last)) return { passed: true };
      return {
        passed: false,
        reason: 'The waves never reached you. Stay in their path and step into each one.',
        // Out of their path: the tip's timing is not what was missed.
        untipped: true,
      };
    },
  };
}

/**
 * How many ticks a wave of the base phase stays in the arena after it reaches `at`, from the fight's
 * own schedule: the first wave to reach it (every wave moves alike).
 */
function waveTicksAfter(at: Tile): number {
  for (let tick = 1; tick <= 2 * DEFAULT_WAVE_PERIOD; tick++) {
    if (isWaveTile(at[0], at[1], tick)) return waveLife(undefined, at, tick).ends - tick;
  }
  throw new Error(`no shadow wave reaches [${at[0]},${at[1]}] in the base phase`);
}

/** `createVoidFlareActor` gives every flare this archetype. */
const FLARE_ARCHETYPE = 'voidflare';
const MARK_OF_DARKNESS = { kind: 'action', action: { type: 'castMarkOfDarkness' } } as const;

function flaresIn(sample: Sample) {
  return sample.state.npcs.filter((npc) => npc.archetypeId === FLARE_ARCHETYPE);
}

/** A live flare the player can click on this tick: untargetable for its first three ticks (facts spec §1). */
function clickableFlare(sample: Sample): boolean {
  return flaresIn(sample).some(
    (flare) => flare.alive && (flare.targetableFromTick ?? flare.spawnTick ?? 0) <= sample.tick,
  );
}

function playerAttackOn(sample: Sample, target: (id: string) => boolean): boolean {
  return sample.events.some(
    (event) => isCoreEvent(event, 'attack_started') && event.sourceId === PLAYER && target(event.targetId),
  );
}

const isFlare = (sample: Sample) => (id: string) => flaresIn(sample).some((flare) => flare.id === id);

/**
 * A player hit on a flare that leaves it alive. Flares take every player hit at its maximum and never
 * splash (`alwaysMaximumPlayerHit`, `alwaysAccuratePlayerHit` in `voidFlare.ts`), so whether one cast
 * kills is the max hit alone: with the mage sets' Dark Demonbane, only with Mark of Darkness up as the
 * cast goes out (the roll reads it then, `firstPartyPlayerAttack.ts`).
 */
const flareSurvivedCast: Hazard = {
  name: 'a flare took two casts',
  practicedIn: PRACTICE.flares,
  observe: (sample) => {
    const survived = sample.events.some(
      (event) =>
        isCoreEvent(event, 'hit_applied') &&
        flaresIn(sample).some((flare) => flare.id === event.targetId && flare.alive && flare.hp > 0),
    );
    return survived ? 'A void flare survived your cast. One cast only kills it with Mark of Darkness active.' : null;
  },
};

/**
 * {@link flareSurvivedCast} where one cast per flare is not the lesson's named skill: the flares can
 * still be killed before their fuse, so it is advice there, required only where the lesson names it.
 */
const flareSurvivedCastReminder: Hazard = {
  ...flareSurvivedCast,
  reminder: { advice: 'With Mark of Darkness active, one cast kills a flare.' },
};

/**
 * Casts at Yama while a flare could be clicked: for the report, never judged. Taking the flares first
 * is the method, but a cast left on Yama and both flares still killed in one cast each before the
 * fuse is the lesson met; what counts is the flares, not the order.
 */
const yamaWithFlareUp: Measure = {
  name: 'casts at Yama while a flare was alive',
  observe: (sample) => (clickableFlare(sample) && playerAttackOn(sample, (id) => id === YAMA) ? 1 : 0),
};

/**
 * The ticks a cast sat ready, unused, while Yama lived to be cast at: for the report, never judged.
 * An attack that goes out moves the next one on, so a ready tick still showing is one left unused.
 * A click a tick late costs a tick, not the flare: it is counted, not failed.
 */
const castWaited: Measure = {
  name: 'ticks your cast waited',
  observe: (sample) => {
    const ready = sample.state.playerNextAttackTick;
    return yamaAlive(sample) && ready >= 0 && ready <= sample.tick ? 1 : 0;
  },
};

/** Casts at flares in a cycle: the report's count, never judged. */
const flareCasts: Measure = {
  name: 'casts at flares',
  observe: (sample) =>
    sample.events.filter(
      (event) => isCoreEvent(event, 'attack_started') && event.sourceId === PLAYER && isFlare(sample)(event.targetId),
    ).length,
};

/** The player's casts at Yama in a cycle: for the report, never judged. */
const castsAtYama: Measure = {
  name: 'casts at Yama',
  observe: (sample) =>
    sample.events.filter(
      (event) => isCoreEvent(event, 'attack_started') && event.sourceId === PLAYER && event.targetId === YAMA,
    ).length,
};

/** Perfect dodges in a cycle (`yama_perfect_dodge`, Mark of Darkness up): for the report, never judged. */
const perfectDodgeCount: Measure = {
  name: 'perfect dodges',
  observe: (sample) => sample.events.filter((event) => event.type === 'yama_perfect_dodge').length,
};

/**
 * Where a pair's clicks fall, by offset from the tick it appears: the first flare as soon as it can be
 * clicked, the second the tick after the cast at the first leaves, Yama the tick after the cast at the
 * second. A flare is targetable `VOID_FLARE_UNTARGETABLE_TICKS` after it appears (`targetableFromTick`),
 * and a click lands before the tick after the frame it is made on, which must show the flare
 * clickable: so the first is the offset after that, made on the frame the flare first shows clickable.
 * The other two are the example's own, authored for its gear: they rely on the player's attack being
 * ready by the fifth tick, so a cast leaves on 5 and 10; certification checks each flare gets one.
 */
const FLARE_CLICKS = { first: VOID_FLARE_UNTARGETABLE_TICKS + 1, second: 6, back: 11 } as const;

/**
 * Back on Yama: the first cast at him once every flare of the pair is dead. A reminder: it costs damage,
 * not the pair the lesson is about.
 */
const backOnYama: Outcome = {
  name: 'back on Yama',
  reminder: { advice: BACK_ON_YAMA_ADVICE },
  observe: (sample) =>
    flaresIn(sample).length > 0 &&
    flaresIn(sample).every((flare) => !flare.alive) &&
    playerAttackOn(sample, (id) => id === YAMA)
      ? { passed: true }
      : null,
};

const flareExploded: Hazard = {
  name: 'void flare exploded',
  practicedIn: PRACTICE.flares,
  observe: (sample) =>
    sample.events.some((event) => event.type === 'voidflare_exploded')
      ? 'A void flare exploded: that hits you and heals Yama. Attack each flare as soon as you can click it.'
      : null,
};

/**
 * Whether a click on the void flare `targetId` should wait, on `sample`: the learner is attacking
 * another live flare and their cast at it has not left on this tick, so switching now would leave that
 * flare standing. The example clicks its second flare the tick after its cast at the first leaves
 * (`FLARE_CLICKS`), which is right only when the learner's attack comes round when the example's did;
 * with their own cooldown the moment is their own `attack_started` on the flare they chose. A flare
 * already cast at and still alive (the cast is in flight) waits for the hit the same way, a tick or two.
 */
function flareClickWaits(targetId: string | null, sample: Sample): boolean {
  const flares = flaresIn(sample);
  if (targetId === null || !flares.some((flare) => flare.id === targetId)) return false;
  const current = sample.state.attackTarget;
  if (current === null || current === targetId) return false;
  if (!flares.some((flare) => flare.id === current && flare.alive)) return false;
  return !playerAttackOn(sample, (id) => id === current);
}

/**
 * Whether the click back on Yama should wait, on `sample`: a flare of the pair is alive, and it is not
 * the last one with the learner's cast at it leaving on this tick. That tick is the example's own
 * (`FLARE_CLICKS.back`): the cast is on its way, so the click takes nothing off the flare. A learner
 * whose cast left sooner is asked once the flare is dead, a tick or two later.
 */
function backClickWaits(sample: Sample): boolean {
  const alive = flaresIn(sample).filter((flare) => flare.alive);
  if (alive.length === 0) return false;
  const current = sample.state.attackTarget;
  return !(alive.length === 1 && alive[0].id === current && playerAttackOn(sample, (id) => id === current));
}

/** The routes each `phase3.guidance` was built from, by world (`phase3.routeOf`). */
const ROUTES = new WeakMap<Guidance, readonly (readonly RouteStep[])[]>();

/** One step of an example's route, from the tile the example stood on to the next. */
export interface RouteStep {
  readonly section: string;
  readonly offset: number;
  readonly from: Tile;
  readonly to: Tile;
  /** Marks the step as a decision; absent for a supporting step (back to where the example stands). */
  readonly prompt?: string;
  /** For a step off a Shadow Crash line: the set it dodges, as the example's fight aimed it. */
  readonly aim?: CrashAim;
  /** A step into a shadow wave reaching `from`: judged by whether the wave hits, not by its tile. */
  readonly wave?: true;
  /**
   * A step back after a wave that another follows in the same section: the next wave step's offset and
   * the tile it starts from. Judged by whether the next wave can be answered from where it leaves the learner.
   */
  readonly back?: { readonly nextOffset: number; readonly start: Tile };
  /**
   * A step out of Yama's reach landing on a beat: judged by whether the beat finds the learner out of
   * his reach (the encounter's own `isTileInYamaMeleeRange`), not by its tile.
   */
  readonly reach?: true;
}

/** Where a Shadow Crash set was aimed (its middle fireball) and the way its line runs. */
export interface CrashAim {
  readonly tile: Tile;
  readonly angle: string;
}

const COMPASS: Record<string, string> = {
  '1,0': 'east',
  '-1,0': 'west',
  '0,1': 'north',
  '0,-1': 'south',
  '1,1': 'north-east',
  '-1,-1': 'south-west',
  '1,-1': 'south-east',
  '-1,1': 'north-west',
};

/**
 * What the ghost says over its head for a step: about two ticks on screen, so the tell and the move
 * in the fewest words. The hazard reasons carry the full explanation.
 */
const WAVE_STEP_PROMPT = 'Wave: step into it.';
const RETURN_PROMPT = 'Back to your tile.';
/**
 * How many ticks before a wave step's tell a learner off the tile the waves are met from is asked
 * back to it: time to walk the four tiles a hold looks within, and after the burst before it has landed.
 */
const WAVE_RETURN_LEAD = 6;
const STEP_OUT_PROMPT = 'Before swing: step out.';
/** Held while the fight is frozen: any tile out of his reach answers. */
const STEP_OUT_INSTRUCTION = 'Before he swings: step out of melee range.';
/** The click that walks back into his reach and attacks: the first one, and each one after a step out. */
const STEP_IN_PROMPT = 'Step in: attack Yama.';
/** What the example's figure says for a step out and the step back in after it. */
const STEP_PAIR_LINE = 'Step out, then back in.';

/** The first attack of a lesson that starts with none: asked for, so a learner who does only what is asked is attacking. */
const FIRST_ATTACK_PROMPT = 'Attack Yama.';
/** The click back on Yama once a pair of flares is dead, where Guided asks for it. */
const BACK_TO_YAMA_PROMPT = 'Attack Yama again.';
const LINE_LABEL: Record<string, string> = {
  vertical: 'Fireballs north–south',
  horizontal: 'Fireballs east–west',
  diagonal: 'Fireballs diagonal',
  'diagonal-alt': 'Fireballs diagonal',
};

/** What the ghost says stepping to `to`, across the line through `center`. */
function crashPrompt(angle: string, center: Tile, to: Tile): string {
  const side = COMPASS[`${to[0] - center[0]},${to[1] - center[1]}`];
  return `${LINE_LABEL[angle] ?? 'Shadow Crash'}: step ${side}.`;
}

const ATTACK_YAMA = { kind: 'action', action: { type: 'attackTarget', targetId: YAMA } } as const;

/** The set aimed in this sample (its `fireball_spawned` event), as the fight aimed it. */
function aimedIn(sample: Sample): CrashAim | null {
  const snapshot = sample.state.encounter;
  if (!isYamaSnapshot(snapshot)) return null;
  for (const event of sample.events) {
    if (event.type !== 'fireball_spawned') continue;
    const set = snapshot.visuals.fireballStates.find((fireball) => fireball.phaseIndex === event.fireballIndex);
    const tile = event.targetPosition as readonly number[];
    return { tile: [tile[0], tile[1]], angle: set?.angle ?? '' };
  }
  return null;
}

/**
 * What the example's switch to `style`'s prayer asks of the learner on its tell `sample`. The example's
 * styles follow the schedule, but Yama's alternation advances only on a cast he actually makes (facts
 * spec §1): after a beat he swung at a learner in his reach, the fight's next style is the other one.
 * So it reads the attack he started on the tell: a cast with its protection already up is satisfied, a
 * cast of the other style asks for that style's prayer instead, and a swing leaves no cast to pray
 * against.
 */
function prayerApplies(style: Style, sample: Sample): BeatApplicability | undefined {
  if (yamaSwung(sample)) {
    return {
      kind: 'not-applicable',
      reason: 'Yama swung his axe because you are in melee range. Step out of it.',
    };
  }
  const started = sample.events.find(
    (event) => isCoreEvent(event, 'attack_started') && event.sourceId === YAMA && AUTO_KINDS.has(event.attackKind),
  );
  if (started === undefined || !isCoreEvent(started, 'attack_started')) {
    return { kind: 'not-applicable', reason: 'Yama did not attack here, so there is nothing to switch.' };
  }
  const actual: Style = started.attackKind === getAttackKindForStyle('magic') ? 'magic' : 'range';
  if (sample.state.activePrayer === PROTECTION_PRAYER[actual]) {
    return { kind: 'satisfied', reason: `${PROTECTION_NAME[actual]} is already on.` };
  }
  // The other style than the example met here: the switch this cast needs, under its own prompt.
  return actual === style ? undefined : { kind: 'instead', input: protect(actual), prompt: switchPrompt(actual) };
}

/** What a switch for a cast of `style` is asked with: the tell, then the prayer. */
function switchPrompt(style: Style): string {
  return `${TELL_NAME[style][0].toUpperCase()}${TELL_NAME[style].slice(1)}: ${PROTECTION_NAME[style]}.`;
}

/**
 * The waves tip as a step ("Four tiles away: click toward it."): on a tile with both arms' lower row
 * drawn four tiles in front as this tick comes on screen, one step toward the wave; else none. What
 * the tip's `follow` plays, and what a wave hold asks itself before showing the tip.
 */
function waveTipStep(sample: Sample): Tile | null {
  const config = waveConfigIn(sample);
  if (config === null) return null;
  const [x, y] = sample.state.playerPosition;
  const ahead = getWaveTiles(sample.tick, x, x, y - 4, y - 4, config).filter((wave) => wave.layer === 0);
  return ahead.some((wave) => wave.waveType === 'L') && ahead.some((wave) => wave.waveType === 'R') ? [x, y - 1] : null;
}

/**
 * The melee tip as a step ("Next to him, Yama swings every 7 ticks: step out 2 ticks before."):
 * counted from the phase's first beat and nothing else, on the tick before every seventh, the nearest
 * tile out of his melee range for a learner standing in it. He picks his attack on the beat, from
 * where the learner stands once that tick has moved them, and the swing is first seen the tick
 * after: so the click is made on the tick before the beat, two ticks before the swing would show. It never reads what he is doing: his beats
 * are fixed ticks of the phase whatever the learner does (`getYamaBeatInfo` is a function of the
 * tick alone), and in melee range he swings on every one (`yama.ts` `postTick`). His tile is read
 * only to know where his melee range ends.
 */
function meleeTipStep(sample: Sample): Tile | null {
  const beat = sample.tick + 1;
  if (beat < PHASE_START_TICK || (beat - PHASE_START_TICK) % PATTERN.beatIntervalTicks !== 0) return null;
  const yama = sample.state.npcs.find((npc) => npc.id === YAMA && npc.alive);
  if (yama === undefined) return null;
  const stands: [number, number] = [yama.position[0], yama.position[1]];
  const [x, y] = sample.state.playerPosition;
  if (!isTileInYamaMeleeRange([x, y], stands)) return null;
  const out: Tile[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if ((dx !== 0 || dy !== 0) && !isTileInYamaMeleeRange([x + dx, y + dy], stands)) out.push([x + dx, y + dy]);
    }
  }
  // Straight out before diagonally; then west before east and south before north, for one answer.
  const [nearest] = out.sort(
    (a, b) =>
      Math.abs(a[0] - x) + Math.abs(a[1] - y) - (Math.abs(b[0] - x) + Math.abs(b[1] - y)) || a[0] - b[0] || a[1] - b[1],
  );
  return nearest ?? null;
}

/**
 * The Shadow Crash tip as a step ("Step one tile to the side of the line of fireballs."): for the
 * set aimed on this sample, the tile one to the side of its center fireball, toward `home` where
 * the two sides differ, so the dodges end where the lesson stands; none with no set aimed.
 */
function crashTipStep(sample: Sample, home: Tile): Tile | null {
  const aimed = aimedIn(sample);
  if (aimed === null) return null;
  const sides = getFireballPerfectDodgeTiles([aimed.tile[0], aimed.tile[1]], aimed.angle as never).map(
    ([x, y]): Tile => [x, y],
  );
  const [side] = [...sides].sort((a, b) => tileDistance(a, home) - tileDistance(b, home));
  return side ?? null;
}

/** The world playing, by its index in the Tech's variations; the Tech's own for one without. */
function worldIndex(world: WorldContext): number {
  return world.variation?.index ?? 0;
}

function sameAim(a: CrashAim | null, b: CrashAim | undefined): boolean {
  return a !== null && b !== undefined && sameTile(a.tile, b.tile) && a.angle === b.angle;
}

function sameTile(a: readonly number[], b: readonly number[]): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

export const phase3 = {
  trainingMenu: {
    subtitle: 'Phase 3',
    summary: 'Prayers, Shadow Crash, shadow waves and void flares.',
    topics: {
      'Shadow Crash': 'Dodge the fireballs he drops on your tile.',
      'Shadow waves': 'Skip the waves that sweep the arena.',
      'Void flares': 'Kill each flare in one cast.',
      Melee: 'Hit him in melee without getting hit back.',
    },
  },
  /** One loop of Yama's song in ticks, and how long the opening is before the first full loop. */
  loopTicks: LOOP_TICKS,
  openingTicks: OPENING_TICKS,
  firstLoopTick: FIRST_LOOP_TICK,
  phaseStartTick: PHASE_START_TICK,
  /** Clicking Yama: what the player does after every step, since a step cancels the attack. */
  attackYama: ATTACK_YAMA as TakeInput,
  /** The prompt of a lesson's first attack on Yama, where the learner starts without one. */
  firstAttackPrompt: FIRST_ATTACK_PROMPT,

  /**
   * Phase 3 from its start with a Yama loadout (`EQUIPMENT_PRESETS.yama_p3`), every attack of Yama's
   * on and `layers` added; the mage sets autocast Dark Demonbane. The player cannot die, so a learner
   * meets every beat. By default the learner plays from the tick control returns, four ticks before
   * Yama's first beat.
   */
  situation(options: {
    readonly loadout: YamaLoadout;
    readonly layers: PhaseLayers;
    readonly start: Tile;
    /** The style of Yama's first attack, phase 2's northern glyphs in the real fight (facts spec §1). */
    readonly opener: Style;
    /** Seeds the coin flip each Shadow Crash burst opens on (`getFireballBurstStartsVertical`). */
    readonly fireballSeed: number;
    readonly prefix?: readonly TickInput[];
    readonly throughTick?: number;
    /**
     * Yama's HP at tick zero. Open-ended practice that should not end on the kill starts him on
     * `phase3.fullPoolHp`; a Tech that teaches the kill leaves the phase's own.
     */
    readonly bossHp?: number;
    /** The take depends on gear numbers (a kill, a one-cast flare): certified on the game's item stats only. */
    readonly reliesOnItemStats?: true;
    /**
     * Yama's own attacks (magic, ranged and melee), on by default. Off for a drill of one hazard that
     * runs on the fight's clock alone, which his attacks do not move: the shadow waves, a Shadow
     * Crash burst, a pair of void flares (`__tests__/oneMechanic.test.ts` certifies each).
     */
    readonly yamaAttacks?: boolean;
    /**
     * A practice option for a drill of his standard attacks alone, with Shadow Crash off: he uses a
     * standard attack on the beats he would spend on a Shadow Crash too, so every beat brings one
     * (`MechanicsConfig.yamaAttackOnShadowCrashBeats`). Not the game's cadence: the lesson says so.
     */
    readonly attackOnShadowCrashBeats?: true;
  }): Situation {
    const preset = EQUIPMENT_PRESETS.yama_p3[options.loadout];
    const supplies = cloneCombatSupplies(preset.supplies ?? createEmptyCombatSupplies());
    const mechanics: Partial<MechanicsConfig> = {
      yamaMageRange: options.yamaAttacks !== false,
      yamaMelee: options.yamaAttacks !== false,
      ...(options.attackOnShadowCrashBeats === true ? { yamaAttackOnShadowCrashBeats: true } : {}),
      waves: options.layers.waves === true,
      fireballs: options.layers.fireballs === true,
      fireballStart: options.layers.fireballStart ?? 'random',
      duoSide: 'player1',
      voidFlares: options.layers.voidFlares === true,
      // The player can neither die nor run dry: they meet every beat however long practice runs,
      // and eating and drinking are not what these Techs teach. Protection prayers run out around
      // tick 645 on either mage preset otherwise.
      infiniteHealth: true,
      infinitePrayer: true,
    };
    const baseline: Baseline = {
      mechanics,
      seeds: { ...SEEDS, fireballSeed: options.fireballSeed, firstRangeMageType: options.opener },
      combatSeed: COMBAT_SEED,
      start: options.start,
      stats: createDefaultStats(),
      inventory: preset.inventory.map((slot) => (slot === null ? null : { ...slot })),
      equipment: { ...preset.equipment },
      supplies: options.loadout === 'melee' ? supplies : { ...supplies, selectedSpell: MAGE_AUTOCAST },
      attackStylePerCategory: {},
      prepot: false,
      openingCommands: [],
      ...(options.bossHp === undefined ? {} : { bossHp: options.bossHp }),
      ...(options.reliesOnItemStats === undefined ? {} : { reliesOnItemStats: options.reliesOnItemStats }),
    };
    return {
      encounter: 'yama_p3',
      trainingMenu: phase3.trainingMenu,
      baseline,
      prefix: options.prefix ?? [],
      // From the tick the player regains control in phase 3 (sim tick 0), as in the fight.
      throughTick: options.throughTick ?? 0,
    };
  },

  /** Yama's whole hitpoint pool (the encounter's `YAMA_FULL_FIGHT_HP`); phase 3 opens on a third of it. */
  fullPoolHp: YAMA_FULL_FIGHT_HP,

  /**
   * Phase 3's first beat, or `lead` ticks before it: a section whose decision comes before a beat
   * (stepping out before Yama decides his attack) starts early, so the beat and what it resolves
   * belong to the same cycle.
   */
  phaseStart(lead = 0): Opportunity {
    return {
      name: 'the start of phase 3',
      within: PATTERN.beatIntervalTicks,
      matches: (sample) => beatAt(sample, sample.tick + lead)?.globalBeatOrdinal === 0,
    };
  },

  /** The start of a full loop of Yama's song while he lives (see `LOOP_START_BEAT`), or `lead` ticks before it. */
  loopStart(lead = 0): Opportunity {
    return {
      name: 'the start of the next cycle',
      within: LOOP_TICKS,
      matches: (sample) => {
        const beat = beatAt(sample, sample.tick + lead);
        return (
          beat !== null &&
          beat.beatIndex === LOOP_START_BEAT &&
          beat.globalBeatOrdinal >= PATTERN.beatsPerCycle &&
          yamaAlive(sample)
        );
      },
    };
  },

  /**
   * Shadow waves coming: a wave reaches `at` in `lead` ticks, the first of its close group (none
   * reached it in the `WAVE_CLOSE_GAP` ticks before). Read from the fight's own `isWaveTile`.
   */
  wavesNear(at: Tile, lead: number): Opportunity {
    return {
      name: 'the next shadow waves',
      within: LOOP_TICKS,
      matches: (sample) => {
        const config = waveConfigIn(sample);
        if (config === null) return false;
        const arrives = sample.tick + lead;
        if (!isWaveTile(at[0], at[1], arrives, config)) return false;
        for (let tick = arrives - WAVE_CLOSE_GAP; tick < arrives; tick++) {
          if (isWaveTile(at[0], at[1], tick, config)) return false;
        }
        return true;
      },
    };
  },

  /**
   * The waves are over: every wave that reached `at` has left the arena (none of the last
   * `waveTicksAfter` ticks' arrivals is still in it), and none reaches `at` in the next `ahead`. It
   * ends a waves drill the tick after its group's last wave is gone, hit or not, rather than at the
   * end of the longest group's window: the tick after `wavesPassed` can be earned, never before it.
   * `ahead` covers the wait before the group the drill plays (so the drill is not over before it
   * starts) and the gap inside a close group.
   */
  wavesGoneBy(at: Tile, ahead: number): Signal {
    if (ahead <= WAVE_CLOSE_GAP)
      throw new Error(`wavesGoneBy: expected to look more than ${WAVE_CLOSE_GAP} ticks ahead`);
    const after = waveTicksAfter(at);
    return {
      name: 'the waves are over',
      matches: (sample) => {
        const config = waveConfigIn(sample);
        if (config === null) return false;
        for (let tick = sample.tick - after; tick <= sample.tick + ahead; tick++) {
          if (!isWaveTile(at[0], at[1], tick, config)) continue;
          // Still to come, or come and not yet out of the arena.
          if (tick > sample.tick || waveLife(config, at, tick).ends >= sample.tick) return false;
        }
        return true;
      },
    };
  },

  /**
   * Shadow waves with nothing else in the fight, from `lead` ticks before a wave reaches `at`: that
   * wave and any close behind it passed, unhit, a learner standing in their path (`wavesPassed`). It
   * passes when the group's last wave has left the arena, so a lone wave is a shorter attempt; the
   * window is the longest group's.
   */
  wavesGoal(at: Tile, lead: number): Goal {
    return {
      expect: [wavesPassed(at, lead)],
      avoid: [],
      checkpoints: [],
      within: lead + WAVE_SET_SPAN + waveTicksAfter(at) + 1,
      timeout: 'The waves did not all go by.',
    };
  },

  /**
   * The ticks the base phase's waves reach `at` up to `throughTick`, by `isWaveTile` under the base
   * wave cycle: a lesson picks its waves from the fight's own schedule.
   */
  waveArrivals(at: Tile, throughTick: number): number[] {
    const arrivals: number[] = [];
    for (let tick = 1; tick <= throughTick; tick++) if (isWaveTile(at[0], at[1], tick)) arrivals.push(tick);
    return arrivals;
  },

  /**
   * The tiles that show a learner on `home` when to click: the arm tiles nearest them on the tick the
   * window opens, two ticks before a wave reaches `home` (`__tests__/waveRule.test.ts`). The wave is
   * drawn on them for the first half of that tick. From the wave geometry, never written down: the
   * same for every wave of the base phase, since each crosses on the same column.
   */
  waveCueTiles(home: Tile): Tile[] {
    const [arrives] = phase3.waveArrivals(home, LOOP_TICKS);
    if (arrives === undefined) return [];
    const reach = 6;
    const arms = getWaveTiles(arrives - 2, home[0] - reach, home[0] + reach, home[1] - reach, home[1] + reach)
      .filter((wave) => wave.layer === 0)
      .map((wave): Tile => [wave.x, wave.y]);
    const nearest = Math.min(...arms.map((tile) => tileDistance(tile, home)));
    const cues = arms.filter((tile) => tileDistance(tile, home) === nearest);
    return cues.filter((tile, index) => cues.findIndex((other) => sameTile(other, tile)) === index);
  },

  /**
   * The example's steps for waves reaching `home` on `arrivals` (ticks), in a cycle that starts `lead`
   * ticks before the first: a step toward each on the tick before it arrives, so it passes under; and
   * between two, a step back to `home` the tick after the first, so the second can be answered the
   * same way. All are decisions.
   */
  waveSetSteps(options: {
    readonly section: string;
    readonly lead: number;
    readonly home: Tile;
    readonly arrivals: readonly number[];
  }): { readonly steps: RouteStep[]; readonly inputs: OffsetInput[] } {
    const { home, lead, section, arrivals } = options;
    const through: Tile = [home[0], home[1] - 1];
    const offsetOf = (arrival: number) => lead + arrival - arrivals[0];
    const steps: RouteStep[] = arrivals.flatMap((arrival, index): RouteStep[] => {
      const next = arrivals[index + 1];
      return [
        { section, offset: offsetOf(arrival) - 1, from: home, to: through, prompt: WAVE_STEP_PROMPT, wave: true },
        ...(next === undefined
          ? []
          : [
              {
                section,
                offset: offsetOf(arrival) + 1,
                from: through,
                to: home,
                prompt: RETURN_PROMPT,
                back: { nextOffset: offsetOf(next) - 1, start: home },
              },
            ]),
      ];
    });
    return { steps, inputs: steps.map((step) => phase3.step(step)) };
  },

  /** The ticks from a burst's first set being aimed to its last set's explosion. */
  burstTicks: BURST_TICKS,

  /** A Shadow Crash burst's first line aimed at the player: the moment to read which way it runs. */
  burstAimed(): Opportunity {
    return {
      name: 'a Shadow Crash aimed at you',
      within: LOOP_TICKS,
      matches: (sample) =>
        sample.events.some((event) => event.type === 'fireball_spawned') &&
        beatAt(sample, sample.tick - YAMA_FIREBALL_DELAY)?.isFireballBeat === true,
    };
  },

  /**
   * The fight up to `throughTick` as a player already in it plays it, for a situation's prefix:
   * attacking Yama from the first tick, praying against each attack he casts, and with
   * `markOfDarkness` casting it first. Mark of Darkness lasts three ticks per Magic level, five times
   * that with the Purging staff (`castMarkOfDarkness` in `src/core/timers.ts`): 1,485 ticks at 99.
   * With `yamaAttacks` off (as the situation has it) he casts nothing, so nothing is prayed.
   */
  inFight(options: {
    readonly throughTick: number;
    readonly opener: Style;
    readonly markOfDarkness?: boolean;
    readonly yamaAttacks?: boolean;
  }): TickInput[] {
    const prayers =
      options.yamaAttacks === false
        ? []
        : castsIn({ startTick: 0, ticks: options.throughTick + 1, opener: options.opener })
            .filter(({ offset }) => offset <= options.throughTick)
            .map(({ offset, style }) => beforeTick(offset, protect(style)));
    return [
      ...(options.markOfDarkness === true
        ? [beforeTick(1, { kind: 'action', action: { type: 'castMarkOfDarkness' } } as const)]
        : []),
      beforeTick(1, ATTACK_YAMA),
      ...prayers,
    ];
  },

  /**
   * One Shadow Crash burst, from its first line being aimed to its last line's explosion: no crash
   * damage, and with `perfect` a perfect dodge of each line; and a reminder to keep attacking
   * throughout. Yama's own attacks are off in these lessons, so no prayer is judged.
   */
  burstGoal(perfect: boolean): Goal {
    return {
      expect: perfect ? perfectDodges : [],
      avoid: [crashHit, stoppedAttacking],
      checkpoints: [],
      within: BURST_TICKS,
      timeout: 'The Shadow Crashes did not finish.',
    };
  },

  /** Cast Mark of Darkness (`castMarkOfDarkness`): needs its runes, so the mage presets carry them. */
  markOfDarkness: MARK_OF_DARKNESS as TakeInput,

  /** Yama's void flares, by the id the encounter gives each as it spawns (`voidflare_spawned`). */
  voidFlares(): SpawnKind {
    return {
      name: 'void flare',
      spawnedIn: (sample) =>
        sample.events.flatMap((event) =>
          event.type === 'voidflare_spawned' && typeof event.flareId === 'string' ? [event.flareId] : [],
        ),
    };
  },

  /** The report's neutral counts for the learner path: casts at Yama, and perfect dodges once Mark is up. */
  measures: { castsAtYama, perfectDodges: perfectDodgeCount },

  /**
   * The offsets, from `startTick`, on which a pair of void flares appears in a section running
   * `ticks`: the tick after each flare beat (beat 8), when the encounter spawns the pair it queued on
   * the beat (`processPendingSpawns`).
   */
  flarePairs(options: { readonly startTick: number; readonly ticks: number }): number[] {
    const offsets: number[] = [];
    for (let tick = options.startTick; tick < options.startTick + options.ticks; tick++) {
      const beat = getYamaBeatInfo(tick, PATTERN);
      if (beat.isBeat && beat.isVoidFlareBeat && tick + 1 - options.startTick < options.ticks) {
        offsets.push(tick + 1 - options.startTick);
      }
    }
    return offsets;
  },

  /**
   * The clicks that take a pair appearing on offset `spawned`, one cast each, then Yama: see
   * `FLARE_CLICKS`. With `askBack` the click back on Yama is a decision too ("Attack Yama again."), so a
   * learner who does only what Guided asks is attacking him again; it waits for the pair to be dead
   * and is skipped when he is already the target (`guidance`).
   */
  flareClicks(spawned: number, options: { readonly askBack?: boolean } = {}): OffsetInput[] {
    const back = beforeOffset(spawned + FLARE_CLICKS.back, ATTACK_YAMA);
    return [
      decision('Flare: attack it.', beforeOffset(spawned + FLARE_CLICKS.first, clickSpawned('voidflare', 0))),
      decision('Other flare: attack it.', beforeOffset(spawned + FLARE_CLICKS.second, clickSpawned('voidflare', 1))),
      options.askBack === true ? decision(BACK_TO_YAMA_PROMPT, back) : back,
    ];
  },

  /** The offsets after a pair appears on which the example's clicks target a flare, not Yama. */
  flareClickSpan: FLARE_CLICKS,

  /** A beat's pair of void flares appearing (beat 8 of each cycle; facts spec §1). */
  flaresAppear(): Opportunity {
    return {
      name: 'the void flares',
      within: LOOP_TICKS,
      matches: (sample) => sample.events.some((event) => event.type === 'voidflare_spawned'),
    };
  },

  /**
   * One pair of void flares with Max Mage, from their appearing to their fuse: each killed in one cast
   * (the lesson's named skill) and none exploding; and a reminder to get back on Yama. The ticks a
   * cast waited and the casts at Yama with a flare up are counted for the report, not failed. Yama's
   * own attacks are off in this lesson, so no prayer is judged.
   */
  flarePairGoal(): Goal {
    return {
      expect: [backOnYama],
      avoid: [flareExploded, flareSurvivedCast],
      checkpoints: [],
      within: VOID_FLARE_CHARGE_TICKS + 1,
      timeout: 'You were not attacking Yama again by the time the flares would have exploded.',
      measures: [flareCasts, castWaited, yamaWithFlareUp],
    };
  },

  /** Yama dies: the end of phase 3. */
  yamaDefeated(): Signal {
    return {
      name: 'Yama defeated',
      matches: (sample) => sample.events.some((event) => isCoreEvent(event, 'actor_died') && event.actorId === YAMA),
    };
  },

  /**
   * Open-ended practice on Yama's whole pool ends when he dies: the loop he dies in is interrupted,
   * neither passed nor failed on casts he can no longer make, and the fight is set up afresh.
   */
  practiceEnds(): EndsWhen {
    return { signal: this.yamaDefeated(), ending: 'Yama is dead. Practice starts again.' };
  },

  /**
   * Judged on what the fight resolved: Yama's fire and shadow attacks landing on their prayers (the
   * lesson, which a learner in his reach never meets), and one hazard per mechanic: an attack of
   * Yama's landing without the right protection, and each layer's own damage or explosion. The
   * learner no longer attacking is a reminder. With flares, a flare left alive by a cast is a miss
   * with `oneCastPerFlare`, for the lesson that names it, and a reminder otherwise; in either order,
   * and a cast left on Yama is not.
   */
  goal(
    layers: PhaseLayers,
    within: number,
    measures: readonly Measure[] = [],
    options: { readonly oneCastPerFlare?: boolean } = {},
  ): Goal {
    return {
      measures,
      expect: [castsPrayedAgainst(within)],
      avoid: [
        unprotectedAttack,
        stoppedAttacking,
        ...(layers.voidFlares === true ? [stoppedAfterFlares] : []),
        ...(layers.fireballs === true ? [crashHit] : []),
        ...(layers.waves === true ? [waveHit] : []),
        ...(layers.voidFlares === true ? [flareExploded] : []),
        ...(layers.voidFlares === true
          ? [options.oneCastPerFlare === true ? flareSurvivedCast : flareSurvivedCastReminder]
          : []),
      ],
      checkpoints: [],
      within,
      timeout: 'The cycle did not finish.',
    };
  },

  /**
   * The protection switch for each of Yama's magic and ranged attacks starting in the section
   * (`castsIn`): one decision on each tell, landing before the next tick.
   */
  prayerSwitches(options: {
    readonly startTick: number;
    readonly ticks: number;
    readonly opener: Style;
    /** With the drill's `attackOnShadowCrashBeats`: he casts on every beat, so a switch on every one. */
    readonly everyBeat?: boolean;
  }): OffsetInput[] {
    return castsIn(options).map(({ offset, style }) =>
      decision(switchPrompt(style), beforeOffset(offset, protect(style))),
    );
  },

  /**
   * The example's route through a section starting on `startTick` and running `ticks`, standing on
   * `home` and returning to it: a step through each shadow wave that reaches it, and for each Shadow
   * Crash set a step to one of the two tiles straight across its line from the middle fireball, the
   * tick after it is aimed; after every step a click back on Yama. Each burst is aimed at the tile the
   * example stands on, and its three steps are chosen to end back on `home`.
   *
   * Every timing and tile comes from the encounter's own functions for base phase 3 (`isWaveTile`,
   * `getFireballBurstAimedOn` for the world's `fireballSeed`, `getFireballPerfectDodgeTiles`). A repeated
   * section plays one example every cycle, so every one of its `cycles` must deal the same lines; a
   * wave that reaches `home` other than right after a burst is aimed is not planned for. Both throw.
   */
  route(options: {
    readonly section: string;
    readonly startTick: number;
    readonly ticks: number;
    readonly cycles?: number;
    readonly layers: PhaseLayers;
    readonly fireballSeed: number;
    readonly home: Tile;
  }): { readonly steps: RouteStep[]; readonly inputs: OffsetInput[]; readonly aims: Record<number, CrashAim> } {
    const { home, startTick } = options;
    const end = startTick + options.ticks;
    const fail = (problem: string): never => {
      throw new Error(`phase3.route, section '${options.section}': ${problem}`);
    };
    const start = options.layers.fireballStart ?? 'random';
    // Every burst whose first set is aimed inside the section (a section may start on that aim), from
    // the fight's own schedule of bursts and their lines.
    const bursts = (from: number) => {
      const found: { readonly aimed: number; readonly angles: string[] }[] = [];
      for (let tick = from; tick < from + options.ticks; tick++) {
        const sets = getFireballBurstAimedOn(tick, options.fireballSeed, PATTERN, start);
        if (sets !== null) found.push({ aimed: tick, angles: sets.map((set) => set.angle) });
      }
      return options.layers.fireballs === true ? found : [];
    };
    const own = bursts(startTick);
    for (let cycle = 1; cycle < (options.cycles ?? 1); cycle++) {
      const again = bursts(startTick + cycle * LOOP_TICKS);
      if (JSON.stringify(again.map((burst) => burst.angles)) !== JSON.stringify(own.map((burst) => burst.angles))) {
        fail(
          `fireball seed ${options.fireballSeed} deals other lines in cycle ${cycle + 1}; pick a seed whose cycles match`,
        );
      }
    }
    const waves: number[] = [];
    if (options.layers.waves === true) {
      for (let tick = startTick + 1; tick <= end; tick++) if (isWaveTile(home[0], home[1], tick)) waves.push(tick);
    }
    /** Toward the wave, which sweeps north: on its tile the tick before it reaches `home`, behind it after. */
    const through: Tile = [home[0], home[1] - 1];
    for (const hit of waves) {
      if (!isWaveTile(through[0], through[1], hit - 1) || isWaveTile(through[0], through[1], hit)) {
        fail(`the wave reaching home on tick ${hit} cannot be stepped through to [${through.join(',')}]`);
      }
    }

    const moves = new Map<
      number,
      {
        readonly to: Tile;
        readonly prompt?: string;
        readonly aim?: CrashAim;
        readonly wave?: true;
        readonly back?: { readonly nextOffset: number; readonly start: Tile };
      }
    >();
    const aims: Record<number, CrashAim> = {};
    const handled = new Set<number>();
    for (const burst of own) {
      const sets = FIREBALL_SET_OFFSETS.map((after, set) => ({ aimed: burst.aimed + after, angle: burst.angles[set] }));
      const last = sets[sets.length - 1].aimed + FIREBALL_EXPLOSION_OFFSET;
      // A wave reaching home the tick after the burst is aimed at it: through the wave first.
      const wave = waves.find((hit) => hit > burst.aimed - 1 && hit <= last);
      let at: Tile = home;
      if (wave !== undefined) {
        if (wave !== burst.aimed + 1)
          fail(`a wave reaches home on tick ${wave}, inside the burst aimed on ${burst.aimed}`);
        moves.set(wave - 1, { to: through, prompt: WAVE_STEP_PROMPT, wave: true });
        handled.add(wave);
        at = through;
      }
      const plans: Tile[][] = [];
      const extend = (from: Tile, center: Tile, set: number, path: Tile[]): void => {
        if (set === sets.length) {
          if (sameTile(from, home)) plans.push(path);
          return;
        }
        for (const across of getFireballPerfectDodgeTiles([center[0], center[1]], sets[set].angle as never)) {
          const to: Tile = [across[0], across[1]];
          if (Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])) > 1) continue;
          extend(to, to, set + 1, [...path, to]);
        }
      };
      extend(at, home, 0, []);
      const chosen = plans[0] ?? fail(`no dodges of the burst aimed on tick ${burst.aimed} lead back home`);
      let center: Tile = home;
      for (const [set, { aimed, angle }] of sets.entries()) {
        aims[aimed - startTick] = { tile: center, angle };
        const to = chosen[set];
        if (!sameTile(to, at)) {
          moves.set(aimed + 1, { to, prompt: crashPrompt(angle, center, to), aim: { tile: center, angle } });
        }
        at = to;
        center = to;
      }
    }
    for (const hit of waves) {
      if (handled.has(hit)) continue;
      moves.set(hit - 1, { to: through, prompt: WAVE_STEP_PROMPT, wave: true });
      // Back home after it: a decision when another wave follows in the section, as the next one may
      // reach a learner left out there before they can answer it; otherwise only supporting.
      const next = waves.find((later) => later > hit);
      moves.set(
        hit + 1,
        next === undefined
          ? { to: home }
          : { to: home, prompt: RETURN_PROMPT, back: { nextOffset: next - 1 - startTick, start: home } },
      );
    }

    const steps: RouteStep[] = [];
    const inputs: OffsetInput[] = [];
    let at: Tile = home;
    for (const tick of [...moves.keys()].sort((a, b) => a - b)) {
      const move = moves.get(tick)!;
      if (tick <= startTick || tick > end) fail(`a step on tick ${tick} falls outside the section`);
      const step: RouteStep = {
        section: options.section,
        offset: tick - startTick,
        from: at,
        to: move.to,
        ...(move.prompt === undefined ? {} : { prompt: move.prompt }),
        ...(move.aim === undefined ? {} : { aim: move.aim }),
        ...(move.wave === undefined ? {} : { wave: move.wave }),
        ...(move.back === undefined ? {} : { back: move.back }),
      };
      steps.push(step);
      inputs.push(phase3.step(step));
      if (!moves.has(tick + 1) && tick + 1 <= end) inputs.push(beforeOffset(tick + 1 - startTick, ATTACK_YAMA));
      at = move.to;
    }
    if (!sameTile(at, home)) fail('the route does not end back home');
    return { steps, inputs, aims };
  },

  /**
   * Melee against Yama's beat: he swings at a player touching his footprint when a beat decides his
   * attack (`yama.ts` `postTick`, from the tile after that tick's movement), and casts at anyone
   * further away. Judged on the learner hitting him in melee, Yama never starting a swing and his casts
   * landing on the right prayer, with a reminder never to leave a ready attack unused for a beat.
   */
  meleeGoal(within: number): Goal {
    return {
      expect: [meleeAttackOnYama(within)],
      avoid: [meleeSwing, unprotectedAttack, stoppedAttacking],
      checkpoints: [],
      within,
      timeout: 'The cycle did not finish.',
    };
  },

  /**
   * The example's steps in a section starting on `startTick` and running `ticks`: for each of Yama's
   * beats in it, a step from `inside` (touching his footprint) to `outside` landing on the beat tick, so
   * the beat finds the player out of reach, then a click on Yama the tick after, which walks back in
   * and attacks. A beat that finds the player already outside needs no step. Both are decisions: the
   * method is the step and the click together, and a learner who makes neither click never hits him.
   */
  stepOuts(options: {
    readonly section: string;
    readonly startTick: number;
    readonly ticks: number;
    readonly inside: Tile;
    readonly outside: Tile;
    readonly startsOutside?: boolean;
  }): { readonly steps: RouteStep[]; readonly inputs: OffsetInput[] } {
    const steps: RouteStep[] = [];
    const inputs: OffsetInput[] = [];
    let outside = options.startsOutside === true;
    for (let tick = options.startTick + 1; tick < options.startTick + options.ticks; tick++) {
      if (getYamaBeatInfo(tick, PATTERN).isBeat === false) continue;
      if (!outside) {
        const step: RouteStep = {
          section: options.section,
          offset: tick - options.startTick,
          from: options.inside,
          to: options.outside,
          prompt: STEP_OUT_PROMPT,
          reach: true,
        };
        steps.push(step);
        // One motion a tick apart: the step out says the line for both, the step in says nothing.
        inputs.push(decision(STEP_OUT_PROMPT, beforeOffset(step.offset, walkTo(step.to)), STEP_PAIR_LINE));
        inputs.push(decision(STEP_IN_PROMPT, beforeOffset(tick + 1 - options.startTick, ATTACK_YAMA), null));
      } else {
        // The first step in, from outside: its own line.
        inputs.push(decision(STEP_IN_PROMPT, beforeOffset(tick + 1 - options.startTick, ATTACK_YAMA)));
      }
      outside = false;
    }
    return { steps, inputs };
  },

  /** A step of the route; a decision when it carries a prompt. */
  step(step: RouteStep): OffsetInput {
    const input = beforeOffset(step.offset, walkTo(step.to));
    return step.prompt === undefined ? input : decision(step.prompt, input);
  },

  /**
   * Guided for a phase Tech. A prayer switch is held for only when it matches the attack Yama started
   * on the tell, and is satisfied when that prayer is already on (`prayerApplies`).
   *
   * A Shadow Crash step and a shadow wave step are judged by what they accomplish, not by their tile,
   * from wherever the learner stands. On a crash step's tell Yama has just aimed a set at the learner's
   * own tile, and any ground click the fight would not punish answers it (`crashAnswer`, or
   * `perfectAnswer` with `perfect`). On a wave step's tell the wave the example steps into is about to
   * reach the example's tile, and any ground click no wave then hits answers it (`waveAnswer`): the
   * example's one-tile step, a run two tiles through, or the same from another tile. Where the
   * learner is clear of it as they stand, the framework does not hold. The step back after a wave that
   * another follows in the same section is judged by where it leaves the learner: on a tile from which
   * that next wave can still be answered when its tell comes (`returnAim`), home or any other. A step
   * out of Yama's reach is judged the same way: any click that leaves the learner out of his reach
   * on the beat answers it, from whichever tile beside him they stand on, and one who is already out
   * of it is not asked. The click on Yama that steps back in is asked for unless he is already the
   * learner's target.
   */
  guidance(
    routes: readonly (readonly RouteStep[])[],
    options: {
      readonly perfect?: boolean;
      /**
       * The waves lesson's own goal (`wavesGoal(at, lead)`): its wave is skipped, not fled. A click
       * on the group's last wave is then taken only if it also leaves the learner where that wave
       * goes by them, as the lesson's outcome asks, so a marked tile earns what the lesson judges.
       */
      readonly skip?: { readonly at: Tile; readonly lead: number };
    } = {},
  ): Guidance {
    /**
     * A wave step's aim on the tell `sample` (an input made on it lands before `offset` of the
     * cycle): no wave hits the click (`waveStepAim`), and in the waves lesson (`skip`), for the
     * group's last wave, the wave goes by the learner where the click leaves them.
     */
    const waveAimOn =
      (sample: Sample, offset: number) =>
      (pass: WavePass): GroundClickAim => {
        const aim = waveStepAim(pass);
        const { skip } = options;
        const config = waveConfigIn(sample);
        if (skip === undefined || config === null) return aim;
        const last = waveGroupFrom(config, skip.at, sample.tick + 1 - offset + skip.lead).at(-1);
        // The same wave has the same last tick in the arena, wherever it is met. An earlier wave of
        // the group is followed by the step back and the next step, which are asked in their turn.
        if (last === undefined || waveLife(config, skip.at, last).ends !== pass.ends) return aim;
        // Read now: where the fight had them before this tell.
        const before = new Map<number, readonly [number, number]>();
        for (let tick = last - WAVE_NEAR; tick < sample.tick; tick++) {
          const stood = sample.state.playerHistory.get(tick);
          if (stood !== undefined) before.set(tick, [stood[0], stood[1]]);
        }
        const through = aim.readsThrough ?? last + WAVE_NEAR;
        return {
          ...aim,
          answeredBy: (move) => {
            const answer = aim.answeredBy(move);
            if (!answer.accepted) return answer;
            const stoodOn = (tick: number) => (tick < move.tellTick ? before.get(tick) : move.at(tick));
            return waveWentBy(stoodOn, through, config, skip.at, last)
              ? answer
              : {
                  accepted: false,
                  reason: "That takes you out of the wave's path. Stay in it and step into the wave.",
                };
          },
        };
      };
    /**
     * `aim`, taken only by a click that also keeps clear of every Shadow Crash set already on its way
     * on `sample`. For a wave's tell of the learner's own, which can fall while a set is in the air:
     * its marker must not walk them out of the wave and into the fireballs. A set aimed later is
     * its own decision.
     */
    const clearOfCrashes = (sample: Sample, aim: GroundClickAim): GroundClickAim => {
      const sets = crashSetsIn(sample).filter((set) => lastRead(set) > sample.tick);
      if (sets.length === 0) return aim;
      return {
        ...aim,
        readsThrough: Math.max(aim.readsThrough ?? sample.tick, ...sets.map(lastRead)),
        checks: [...(aim.checks ?? []), crashHit.name],
        answeredBy: (move) => {
          const answer = aim.answeredBy(move);
          if (!answer.accepted) return answer;
          return sets.some((set) => crashStillCatches(set, move.tellTick, move.at))
            ? { accepted: false, reason: 'The fireballs already falling would catch you there.' }
            : answer;
        },
      };
    };
    /** Whether `tile` is in Yama's melee range on `tell`, in a fight where he swings his axe. */
    const inAxeRange = (tile: Tile, tell: Sample): boolean => {
      const yama = tell.state.npcs.find((npc) => npc.id === YAMA && npc.alive);
      if (yama === undefined || tell.state.mechanicsConfig.yamaMelee === false) return false;
      return isTileInYamaMeleeRange([tile[0], tile[1]], [yama.position[0], yama.position[1]]);
    };
    /** The aim of a step off the set aimed on `tell`, from the tell as the learner's fight has it. */
    const crashClickAim = (
      set: CrashSet,
      tell: Sample,
      home: Tile | undefined,
    ): GroundClickAim | { readonly kind: 'not-applicable'; readonly reason: string } => {
      // Read from the tell now: the sample is the framework's only for this call.
      const facts = moveFactsOf(tell);
      const hold = crashAim(
        { set, facts, markUp: markUpAtExplosion(set, tell) },
        options.perfect === true ? 'perfect' : 'ordinary',
      );
      if ('reason' in hold) return { kind: 'not-applicable', reason: hold.reason };
      const aim: GroundClickAim = {
        instruction: hold.instruction,
        readsThrough: lastRead(set),
        // The perfect dodge's own outcomes are this click's only when the hold asks for one.
        checks: hold.perfect ? [crashHit.name, ...perfectDodges.map((outcome) => outcome.name)] : [crashHit.name],
        // One tile to the side of the center fireball; with his axe live, never a side inside his
        // melee range (the step would trade the fireballs for a swing), unless the hold is for a
        // perfect dodge, which only those two tiles give.
        marks: hold.perfect ? hold.sides : hold.sides.filter((side) => !inAxeRange(side, tell)),
        answeredBy: (move) => hold.answer(move.at),
      };
      // The tip is one step to the side of the line: true here only if that step, from where the
      // learner stands (a tile away, not a run back to the line they have left), is taken.
      const side = home === undefined ? null : crashTipStep(tell, home);
      const tipHolds = side !== null && tileDistance(facts.from, side) === 1 && plainClick(facts, aim, side) !== null;
      return tipHolds ? aim : { ...aim, untipped: true };
    };
    /** Where the lesson stands: the tile its first step is made from. */
    const homeOf = (world: WorldContext): Tile | undefined => routes[worldIndex(world)]?.[0]?.from;
    const planned = (beat: BeatContext): RouteStep | undefined => {
      const step = beat.resolved;
      if (step.kind !== 'walk') return undefined;
      return (routes[worldIndex(beat)] ?? []).find(
        (candidate) =>
          candidate.section === beat.sectionId && candidate.offset === beat.offset && sameTile(candidate.to, step.to),
      );
    };
    const guidance: Guidance = {
      applies: (beat) => {
        const { resolved, sample } = beat;
        const style = STYLES.find((candidate) => sameInput(resolved, protect(candidate)));
        if (style !== undefined) return prayerApplies(style, sample);
        // Mark of Darkness lasts the phase: asked for only while it is not up.
        if (sameInput(resolved, MARK_OF_DARKNESS) && sample.state.markOfDarknessActive) {
          return { kind: 'satisfied', reason: 'Mark of Darkness is already active.' };
        }
        // A marked click on a void flare: not before the cast at the flare they are on has left.
        if (resolved.kind === 'action' && resolved.action.type === 'attackTarget') {
          const { targetId } = resolved.action;
          // Already on that flare (clicked before it was asked for): nothing to click.
          if (targetId !== YAMA && targetId !== null && sample.state.attackTarget === targetId) {
            return { kind: 'satisfied', reason: 'You are already attacking that flare.' };
          }
          const waits = flareClickWaits(targetId, sample);
          if (waits) return { kind: 'later' };
        }
        // A marked click on Yama (the melee method's step in): nothing to click when he is already the target.
        if (sameInput(resolved, ATTACK_YAMA)) {
          if (sample.state.attackTarget === YAMA)
            return { kind: 'satisfied', reason: 'You are already attacking Yama.' };
          // The click back after the flares: not while it would leave one of the pair standing.
          if (beat.input.decision === BACK_TO_YAMA_PROMPT && backClickWaits(sample)) return { kind: 'later' };
          return undefined;
        }
        const step = planned(beat);
        // A crash, wave, return or reach step applies wherever the learner stands; `groundClickAim` judges the click.
        if (
          step === undefined ||
          step.aim !== undefined ||
          step.wave === true ||
          step.back !== undefined ||
          step.reach === true
        ) {
          return undefined;
        }
        // A marked step with none of these is exact: asked as the example made it.
        return undefined;
      },
      groundClickAim: (beat) => {
        const step = planned(beat);
        if (step?.back !== undefined) {
          const next = { tell: beat.sample.tick + step.back.nextOffset - step.offset, start: step.back.start };
          // Read from the tell now: the sample is the framework's only for this call.
          const aim = returnAim(beat.sample, moveFactsOf(beat.sample), next);
          return aim ?? { kind: 'not-applicable', reason: 'No shadow wave follows here.' };
        }
        if (step?.reach === true) {
          // The beat decides his attack on the tick the step lands, from the tile that tick leaves the
          // learner on (`yama.ts` `postTick`): out of his reach there, he casts instead of swinging.
          const beatTick = beat.sample.tick + 1;
          const yama = beat.sample.state.npcs.find((npc) => npc.id === YAMA && npc.alive);
          if (yama === undefined || beatAt(beat.sample, beatTick) === null) {
            return { kind: 'not-applicable', reason: 'No attack of his is coming here.' };
          }
          const stands: readonly [number, number] = [yama.position[0], yama.position[1]];
          // The tip is the count: the framework shows it where the step it counts to, from where they
          // stand, is one this takes (`Tip.follow`).
          return {
            instruction: STEP_OUT_INSTRUCTION,
            readsThrough: beatTick,
            checks: [meleeSwing.name],
            answeredBy: (move) => {
              const [x, y] = move.at(beatTick);
              return isTileInYamaMeleeRange([x, y], stands)
                ? {
                    accepted: false,
                    reason:
                      'You would still be in melee range when he picks his attack. Step at least one tile away from him.',
                  }
                : { accepted: true };
            },
          };
        }
        if (step?.wave === true) {
          // The wave the example steps into, reaching its tile: the learner's move is judged against it.
          const pass = wavePassIn(beat.sample, step.from);
          if (pass === null) return { kind: 'not-applicable', reason: 'No shadow wave is coming at you here.' };
          // The tip is the timing from a tile where one step works: the framework shows it only where
          // that step, from where they stand, is one this takes (`Tip.follow`).
          return waveAimOn(beat.sample, beat.offset)(pass);
        }
        if (step?.aim === undefined) return undefined;
        const set = crashSetAimedIn(beat.sample);
        if (set === null) return { kind: 'not-applicable', reason: 'No Shadow Crash is aimed at you here.' };
        return crashClickAim(set, beat.sample, homeOf(beat));
      },
      // A set the example needed no step for (its step into a wave had already taken it off the line)
      // is still aimed at the learner's own tile: asked of them from wherever they stand.
      unmarkedGroundClick: (tell) => {
        const set = crashSetAimedIn(tell.sample);
        if (set !== null) {
          const [side] = getFireballPerfectDodgeTiles([set.center[0], set.center[1]], set.angle);
          return {
            prompt: crashPrompt(set.angle, set.center, [side[0], side[1]]),
            aim: crashClickAim(set, tell.sample, homeOf(tell)),
          };
        }
        // A wave about to reach the learner where they stand or are walking, before the lesson's own
        // tell for it could help: asked of them on the last tell a click still passes it (`ownWaveAim`).
        const route = routes[worldIndex(tell)] ?? [];
        if (tell.sample.state.mechanicsConfig.waves === true && !tell.sample.walkHeld) {
          const own = ownWaveAim(
            tell.sample,
            moveFactsOf(tell.sample),
            (tick) => {
              const offset = tell.offset + tick - tell.sample.tick;
              const step = route.find((each) => each.section === tell.sectionId && each.offset === offset);
              // The example's wave step and its step back ask about waves themselves; any other step of its own does not.
              return step === undefined || step.wave === true || step.back !== undefined;
            },
            (pass) => clearOfCrashes(tell.sample, waveAimOn(tell.sample, tell.offset)(pass)),
          );
          if (own !== null) return { prompt: WAVE_STEP_PROMPT, aim: own };
        }
        // Off the tile the waves are met from, with one close and no Shadow Crash still to land: back
        // to it first. The example returns there by a step of its own that nothing asks for where no
        // wave follows in the same cycle, and its markers lead back there only from its own tiles.
        const home = route.find((step) => step.wave === true)?.from;
        const config = waveConfigIn(tell.sample);
        if (home === undefined || config === null || crashSetsIn(tell.sample).length > 0) return undefined;
        // A learner on the move is going somewhere (back there, on the click this just asked for): asked once they stand.
        if (tell.sample.state.playerIsMoving) return undefined;
        // Only from where that tile can still be walked to: further off, the wave step's own tell says what it finds.
        const [x, y] = tell.sample.state.playerPosition;
        if (tileDistance([x, y], home) > GROUND_CLICK_REACH) return undefined;
        for (let arrives = tell.sample.tick + 3; arrives <= tell.sample.tick + 2 + WAVE_RETURN_LEAD; arrives++) {
          if (!isWaveTile(home[0], home[1], arrives, config)) continue;
          // The wave step's own tell is two ticks before the wave reaches the tile.
          const aim = returnAim(
            tell.sample,
            moveFactsOf(tell.sample),
            { tell: arrives - 2, start: home },
            RETURN_BEFORE_WAVE_INSTRUCTION,
          );
          return aim === null ? undefined : { prompt: RETURN_PROMPT, aim };
        }
        return undefined;
      },
    };
    ROUTES.set(guidance, routes);
    return guidance;
  },

  /**
   * The authored steps of `world`, the route its `guidance` was built from: each with its section,
   * offset, tiles and the mechanic it answers (`aim`: a Shadow Crash set, `wave`, `back`, `reach`).
   * For a controls file to pick a step by what it is and where it falls, never by its prompt's
   * words. Empty for a lesson with no route.
   */
  routeOf(world: Tech): readonly RouteStep[] {
    const routes = world.guidance === undefined ? undefined : ROUTES.get(world.guidance);
    return routes?.[worldIndex(worldContextOf(world))] ?? [];
  },

  /** A phase Tech's aims (by offset into its opening and into a loop) as aims by tick, for `aimedCrashes`. */
  aimsByTick(aims: {
    readonly opening: Readonly<Record<number, CrashAim>>;
    readonly loop: Readonly<Record<number, CrashAim>>;
  }): (tick: number) => CrashAim | undefined {
    return (tick) =>
      tick < FIRST_LOOP_TICK ? aims.opening[tick - PHASE_START_TICK] : aims.loop[(tick - FIRST_LOOP_TICK) % LOOP_TICKS];
  },

  /**
   * The phase's tips: one rule of thumb per mechanic, each with the rule as something to do, which the
   * contract plays in every lesson that lists it (`Tip`). The words live here and nowhere else.
   */
  tips: {
    /** `__tests__/waveRule.test.ts`: on a tile both arms land their lower row on, with the wave drawn four tiles ahead. */
    waves: {
      text: 'Four tiles away: click toward it.',
      checks: ['shadow wave hit', 'shadow wave skip'],
      decisions: [WAVE_STEP_PROMPT],
      follow: (sample) => {
        const step = waveTipStep(sample);
        return step === null ? [] : [walkTo(step)];
      },
    } satisfies Tip,
    prayers: {
      text: 'Flames: Protect from Magic. Shadow: Protect from Missiles.',
      checks: ['unprotected attack'],
      decisions: STYLES.map(switchPrompt),
      follow: (sample) => {
        const started = sample.events.find(
          (event) =>
            isCoreEvent(event, 'attack_started') && event.sourceId === YAMA && AUTO_KINDS.has(event.attackKind),
        );
        if (started === undefined || !isCoreEvent(started, 'attack_started')) return [];
        const style: Style = started.attackKind === getAttackKindForStyle('magic') ? 'magic' : 'range';
        return sample.state.activePrayer === PROTECTION_PRAYER[style] ? [] : [protect(style)];
      },
    } satisfies Tip,
    /** To the side of the line, toward `home` where the two sides differ, so the dodges end where the lesson stands. */
    crash(home: Tile): Tip {
      return {
        text: 'Step one tile to the side of the line of fireballs.',
        checks: ['Shadow Crash hit'],
        decisions: [...new Set(Object.values(LINE_LABEL))].flatMap((label) =>
          Object.values(COMPASS).map((side) => `${label}: step ${side}.`),
        ),
        follow: (sample) => {
          const side = crashTipStep(sample, home);
          return side === null ? [] : [walkTo(side)];
        },
      };
    },
    /** `yama.ts` `postTick`: in melee range he swings on every beat, and a beat is every seventh tick of the phase. */
    melee: {
      text: 'Next to him, Yama swings every 7 ticks: step out 2 ticks before.',
      checks: [meleeSwing.name],
      decisions: [STEP_OUT_PROMPT],
      follow: (sample) => {
        const step = meleeTipStep(sample);
        return step === null ? [] : [walkTo(step)];
      },
    } satisfies Tip,
    flares: {
      text: 'Mark of Darkness before your first cast.',
      checks: ['a flare took two casts'],
      decisions: ['Flares: Mark of Darkness.', 'Start: Mark of Darkness.'],
      follow: (sample) =>
        sample.events.some((event) => event.type === 'voidflare_spawned') && !sample.state.markOfDarknessActive
          ? [MARK_OF_DARKNESS]
          : [],
    } satisfies Tip,
  },

  /**
   * Yama's attacks come in the example's order only while he casts on every beat the example's did:
   * his style swaps with each cast, and a beat he spends swinging at a learner in his reach is not a
   * swap (facts spec §1), so from that swing on every cast is the other style from the example's.
   * `openers` are the worlds' opening styles, in variation order. The example stops matching on the
   * swing, or on a cast of another style than the example's on that tick. It matches again at a
   * cycle start once the latest attack of his to land was a cast in the example's order: a second
   * swing puts the order back.
   */
  castOrder(openers: readonly Style[], options: { readonly everyBeat?: boolean } = {}): Comparability {
    const planned = (world: WorldContext, tick: number) => {
      const opener = openers[worldIndex(world)];
      return opener === undefined ? undefined : scheduledCast(opener, options.everyBeat === true, tick);
    };
    return {
      diverged: (sample, world) => {
        const cast = planned(world, sample.tick);
        const onThisTick = cast?.start === sample.tick ? cast.style : undefined;
        if (yamaSwung(sample)) {
          return onThisTick === undefined
            ? null
            : "Yama swung his axe at you, so his magic and ranged attacks now come in the other order from the example's.";
        }
        const started = sample.events.find(
          (event) =>
            isCoreEvent(event, 'attack_started') && event.sourceId === YAMA && AUTO_KINDS.has(event.attackKind),
        );
        if (started === undefined || !isCoreEvent(started, 'attack_started')) return null;
        const actual: Style = started.attackKind === getAttackKindForStyle('magic') ? 'magic' : 'range';
        return actual === onThisTick
          ? null
          : "Yama's magic and ranged attacks come in the other order from the example's, because he swung his axe at you.";
      },
      realigns: ({ sample, ...world }) => {
        const history = sample.state.damageHistory;
        for (let index = history.length - 1; index >= 0; index--) {
          const hit = history[index];
          if (hit.targetId !== PLAYER || hit.source !== YAMA_ATTACK_SOURCE) continue;
          if (hit.attackType !== 'magic' && hit.attackType !== 'range') return false;
          // The cast that landed here is the latest one the schedule starts before it.
          return planned(world, hit.tick - 1)?.style === hit.attackType;
        }
        // Nothing of his has landed yet: the fight is as the example's began.
        return true;
      },
    };
  },

  /** Several ways an example can stop matching, as one: the first to say so, and back in step when all are. */
  comparable(...parts: readonly Comparability[]): Comparability {
    return {
      diverged: (sample, world) => {
        for (const part of parts) {
          const reason = part.diverged(sample, world);
          if (reason !== null) return reason;
        }
        return null;
      },
      realigns: (start) => parts.every((part) => part.realigns?.(start) ?? true),
    };
  },

  /**
   * Shadow Crash is aimed at the tile the player stands on. The example matches the learner's fight
   * while every set is aimed where the example's was, on the same line: `aimAt`, one per world in
   * variation order, says where that world's example had its set aimed on a tick. It realigns at a loop start with the learner back on `home`,
   * where every example loop starts.
   */
  aimedCrashes(aimAt: readonly ((tick: number) => CrashAim | undefined)[], home: Tile): Comparability {
    return {
      diverged: (sample, world) => {
        const aimed = aimedIn(sample);
        if (aimed === null) return null;
        return sameAim(aimed, aimAt[worldIndex(world)]?.(sample.tick))
          ? null
          : "Shadow Crash lands on your own tile and its direction is picked each time, so this one is not the example's.";
      },
      realigns: ({ sectionId, sample }) => sectionId !== 'opening' && sameTile(sample.state.playerPosition, home),
    };
  },
};
