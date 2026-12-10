import type { GameEvent } from '../../../../core/events/types';
import { DUKE_KIND } from '../../../../encounters/catalog';
import { COVER_TILES } from '../../../../encounters/duke/arena';
import type { DukeAudioCue } from '../../../../encounters/duke/audioCues';
import { DUKE_GAZE_COVER_CHECK_TICKS } from '../../../../encounters/duke/constants';
import type { DUKE_START_PHASES } from '../../../../encounters/duke/controls';
import { DUKE_ALWAYS_BILE_KEY, DUKE_AUDIO_EVENT, DUKE_START_PHASE_KEY } from '../../../../types/duke';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../../types/inventory';
import { createDefaultStats } from '../../../../types/playerState';
import type { MechanicsConfig } from '../../../../types/simulation';
import type { Baseline, Goal, Guidance, Opportunity, Sample, Situation, Tile } from '../../../model';

/**
 * Awakened Duke Sucellus, as training sees it: pinned setups, the Freezing Gaze tell and a goal
 * judged on the fight's own cover check. Facts: `docs/encounters/duke-facts-spec.md`.
 *
 * A test fixture, not a shipped lesson: it keeps the generic framework proven on a second encounter
 * (another seed payload, a start phase set through the baseline, a goal read from the encounter's
 * own cue and the tile the player left). The app's catalog never finds it.
 */

/** Every Duke situation starts from these, so a take relies on nothing rolled. */
const SEEDS = { dukeSeed: 123 } as const;
const COMBAT_SEED = 123;

/** The start phases that open with Duke awake; `opening` needs him fed first. */
type AwakePhase = Exclude<(typeof DUKE_START_PHASES)[number]['value'], 'opening'>;

/**
 * A whole rotation before bile and enrage, the longest a section waits for a gaze: the gaze (6
 * ticks), a basic (5), a four-flare volley (3, 2, 2 and 4) and four more basics (5 each).
 */
const GAZE_ROTATION_TICKS = 42;

/** The cover tile behind the west front pillar, at the west end of the front lane. */
const WEST_PILLAR_COVER: Tile = [27, 51];

/** Whether `tile` is one of the encounter's own gaze cover tiles. */
function isCover(tile: Tile): boolean {
  return COVER_TILES.some(([x, y]) => x === tile[0] && y === tile[1]);
}

function hasCue(sample: Sample, cue: DukeAudioCue): boolean {
  return sample.events.some((event: GameEvent) => event.type === DUKE_AUDIO_EVENT && event.cue === cue);
}

export const duke = {
  trainingMenu: {
    summary: 'Take cover from Freezing Gaze.',
    topics: { 'Freezing Gaze': 'Get behind a pillar when Duke opens his eyes.' },
  },
  /** Duke awake from start phase `phase`, the player unkillable; Always Bile stays off. */
  awake(options: { readonly phase: AwakePhase; readonly start: Tile; readonly throughTick: number }): Situation {
    const mechanics: Partial<MechanicsConfig> = {
      [DUKE_START_PHASE_KEY]: options.phase,
      [DUKE_ALWAYS_BILE_KEY]: false,
      infiniteHealth: true,
    };
    const baseline: Baseline = {
      mechanics,
      seeds: SEEDS,
      combatSeed: COMBAT_SEED,
      start: options.start,
      stats: createDefaultStats(),
      inventory: createEmptyInventory(),
      equipment: {},
      supplies: createEmptyCombatSupplies(),
      attackStylePerCategory: {},
      prepot: false,
      openingCommands: [],
    };
    return {
      encounter: DUKE_KIND,
      trainingMenu: duke.trainingMenu,
      baseline,
      prefix: [],
      throughTick: options.throughTick,
    };
  },

  westPillarCover: WEST_PILLAR_COVER,

  /** Duke opens his eyes for Freezing Gaze: the tell. He checks for cover four ticks later. */
  gazeTell(): Opportunity {
    return {
      name: "Duke's Freezing Gaze",
      within: GAZE_ROTATION_TICKS,
      matches: (sample) => hasCue(sample, 'gazeWindup'),
    };
  },

  /**
   * The gaze's own cover check passes. Duke decides on one tick, from where the player stood before
   * moving, whether they are behind a pillar (`DukeEncounter.resolveHazards`), and emits the avoided
   * or failed cue at that branch, before any damage. The goal reads that decision; the tile the player
   * left and the one they reached only choose the explanation of a miss.
   */
  gazeAvoided(): Goal {
    const within = DUKE_GAZE_COVER_CHECK_TICKS;
    return {
      expect: [
        {
          name: 'Freezing Gaze cover check',
          observe: (sample, cycle) => {
            if (hasCue(sample, 'gazeAvoided')) return { passed: true };
            if (!hasCue(sample, 'gazeFailed')) return null;
            const after = sample.tick - cycle.start.tick;
            // Duke checked the tile the player stood on before this tick's step, which the sample
            // keeps as their previous tile: stepping into cover on the check tick is a tick late.
            const [fromX, fromY] = sample.state.playerPreviousPosition;
            const [x, y] = sample.state.playerPosition;
            const steppedIntoCover = (fromX !== x || fromY !== y) && isCover([x, y]);
            return {
              passed: false,
              reason: steppedIntoCover
                ? `You reached cover one tick too late: Duke looked ${after} ticks after his eyes opened. Step behind a pillar as soon as his eyes open.`
                : `Duke's Freezing Gaze caught you in the open, ${after} ticks after his eyes opened. Step onto the tile right behind a pillar as soon as his eyes open.`,
            };
          },
        },
      ],
      avoid: [],
      checkpoints: [],
      within,
      timeout: `Duke did not check for cover within ${within} ticks of his gaze.`,
    };
  },

  /**
   * Guided for taking cover: a learner already behind any pillar at the tell has done what the step
   * asks, and walking to the demonstrated pillar from another could even arrive too late. The goal
   * judges the cover check either way.
   */
  coverGuidance(): Guidance {
    return {
      applies: ({ input, sample }) => {
        if (input.input.kind !== 'walk') return undefined;
        const [x, y] = sample.state.playerPosition;
        return isCover([x, y]) ? { kind: 'satisfied', reason: 'You are already behind a pillar.' } : undefined;
      },
    };
  },
};
