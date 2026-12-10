import { isYamaSnapshot } from '../../../../core/encounters/snapshot';
import { isCoreEvent } from '../../../../core/events/types';
import {
  DEFAULT_WAVE_DELTAS,
  DEFAULT_WAVE_PERIOD,
  getWaveTiles,
  type WaveConfig,
} from '../../../../encounters/yamaP3/waves';
import { getAttackKindForStyle } from '../../../../npcs/yama/timing';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../../types/inventory';
import { createDefaultStats } from '../../../../types/playerState';
import type { MechanicsConfig } from '../../../../types/simulation';
import { protectionAlreadyActive, sameInput } from '../../../guided';
import type {
  Baseline,
  Checkpoint,
  Goal,
  Guidance,
  Hazard,
  Opportunity,
  Situation,
  TickInput,
  Tile,
} from '../../../model';
import { movedTo, onTile, protect } from '../../../tech';

/**
 * The first Yama Techs' helpers, retired from the shipped content with them: Yama's basic attacks or
 * shadow waves alone, the tell, and the wave lane. They stay as the framework's test fixtures, the
 * Techs the session, Guided, recorder and contract tests drive on a real engine. Facts:
 * `docs/encounters/yama-facts-spec.md`. The constants below match `content/yama/binding.ts`'s, so
 * the fixtures play the fights their pinned ticks were taken from.
 */

const YAMA = 'yama';
const PLAYER = 'player';

/** `YamaEncounter.resolveHazards` labels a wave's damage with this source. */
const WAVE_DAMAGE_SOURCE = 'Waves';

/** Every Yama situation starts from these, so a take relies on nothing rolled. */
const SEEDS = { encounterSeed: 123, fireballSeed: 124, voidFlareSeed: 125, firstRangeMageType: 'range' } as const;
const COMBAT_SEED = 123;

/** Yama's beat (`attackPattern.beatIntervalTicks` in base phase 3). */
const BEAT_TICKS = 7;

type Style = 'magic' | 'range';

/** What a Yama situation switches on. Everything else in the encounter's defaults is off. */
interface Hazards {
  readonly basicAttacks?: boolean;
  readonly waves?: boolean;
}

function situation(
  hazards: Hazards,
  options: { readonly start: Tile; readonly prefix?: readonly TickInput[]; readonly throughTick: number },
  opener?: Style,
): Situation {
  const mechanics: Partial<MechanicsConfig> = {
    yamaMageRange: hazards.basicAttacks === true,
    yamaMelee: false,
    waves: hazards.waves === true,
    fireballs: false,
    voidFlares: false,
    infiniteHealth: true,
  };
  const baseline: Baseline = {
    mechanics,
    seeds: opener === undefined ? SEEDS : { ...SEEDS, firstRangeMageType: opener },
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
  return { encounter: 'yama_p3', baseline, prefix: options.prefix ?? [], throughTick: options.throughTick };
}

const STYLES: readonly Style[] = ['magic', 'range'];
const PROTECTION_NAME: Record<Style, string> = { magic: 'Protect from Magic', range: 'Protect from Missiles' };
const STYLE_NAME: Record<Style, string> = { magic: 'magic', range: 'ranged' };

const ORDINALS = ['first', 'second', 'third'];

/** A tile as an author reads it, for validation errors and evidence names; learner copy names lane tiles instead. */
function tileName(tile: Tile): string {
  return `[${tile[0]},${tile[1]}]`;
}

function ordinal(index: number): string {
  return ORDINALS[index] ?? `number ${index + 1}`;
}

/** Whether any wave, or wave `waveIndex`, of base phase 3 lights `tile` on `tick` (`waves.ts`). */
function lights(tick: number, tile: Tile, waveIndex?: number): boolean {
  return getWaveTiles(tick, tile[0], tile[0], tile[1], tile[1]).some(
    (wave) => waveIndex === undefined || wave.waveIndex === waveIndex,
  );
}

/**
 * Whether the lead wave of a full group lights `tile` on `tick`. The lead is the group's delta-0
 * wave; base Yama's first cycle fires only its delta-14 wave (`DEFAULT_FIRST_CYCLE_DELTAS`), so that
 * partial group has no lead, and neither do a group's later waves.
 */
function isLeadWaveOn(tick: number, tile: Tile, config?: WaveConfig): boolean {
  const deltas = config?.deltas ?? DEFAULT_WAVE_DELTAS;
  return getWaveTiles(tick, tile[0], tile[0], tile[1], tile[1], config).some((wave) => deltas[wave.waveIndex] === 0);
}

/** The lead wave of a full group reaching `tile`, read from the tick's wave event and the run's wave config. */
function leadWaveAt(tile: Tile, place: string): Opportunity {
  const [x, y] = tile;
  return {
    name: `the lead shadow wave reaching ${place}`,
    within: DEFAULT_WAVE_PERIOD,
    matches: (sample) => {
      const lit = sample.events.some(
        (event) =>
          event.type === 'wave_activated' &&
          Array.isArray(event.wavePositions) &&
          event.wavePositions.some((position: readonly number[]) => position[0] === x && position[1] === y),
      );
      const snapshot = sample.state.encounter;
      return lit && isYamaSnapshot(snapshot) && isLeadWaveOn(sample.tick, tile, snapshot.state.waveConfig);
    },
  };
}

export const yama = {
  /** Yama's alternating magic and ranged attacks alone, opening on `opener`. */
  basicAttacks(options: {
    readonly opener: Style;
    readonly start: Tile;
    readonly prefix?: readonly TickInput[];
    readonly throughTick: number;
  }): Situation {
    return situation({ basicAttacks: true }, options, options.opener);
  },

  /** Shadow waves alone. */
  wavesOnly(options: {
    readonly start: Tile;
    readonly prefix?: readonly TickInput[];
    readonly throughTick: number;
  }): Situation {
    return situation({ waves: true }, options);
  },

  /** Yama starts an attack of `style`: the tell. It lands three ticks later (`yama.ts`, `releaseTick`). */
  tell(style: Style): Opportunity {
    const attackKind = getAttackKindForStyle(style);
    return {
      name: `Yama's ${STYLE_NAME[style]} tell`,
      within: 2 * BEAT_TICKS,
      matches: (sample) =>
        sample.events.some(
          (event) => isCoreEvent(event, 'attack_started') && event.sourceId === YAMA && event.attackKind === attackKind,
        ),
    };
  },

  /**
   * Guided for prayer switches: a switch to a protection prayer already up on the tell is satisfied,
   * as clicking it would turn it off. Every other decision is held for.
   */
  prayerSwitchGuidance(): Guidance {
    return {
      applies: ({ resolved, sample }) => {
        if (!protectionAlreadyActive(resolved, sample)) return undefined;
        const style = STYLES.find((candidate) => sameInput(resolved, protect(candidate)));
        return style === undefined
          ? undefined
          : { kind: 'satisfied', reason: `${PROTECTION_NAME[style]} is already on.` };
      },
    };
  },

  /**
   * The cycle's tell lands with the matching protection prayer up: the hit's own `prayedCorrectly`,
   * which Yama checks at impact for magic and ranged attacks. Typeless hits (`null`) say nothing.
   */
  nextHitPrayedAgainst(style: Style): Goal {
    const attackKind = getAttackKindForStyle(style);
    const within = BEAT_TICKS;
    return {
      expect: [
        {
          name: `Yama's ${STYLE_NAME[style]} hit`,
          observe: (sample, cycle) => {
            for (const event of sample.events) {
              if (!isCoreEvent(event, 'hit_applied')) continue;
              if (event.targetId !== PLAYER || event.attackKind !== attackKind || event.prayedCorrectly === null)
                continue;
              if (event.prayedCorrectly) return { passed: true };
              return {
                passed: false,
                // The ticks stay in the verdict's own fields; the learner reads them relative to the tell.
                reason: `Yama's ${STYLE_NAME[style]} attack landed without ${PROTECTION_NAME[style]}, ${sample.tick - cycle.start.tick} ticks after its tell. Switch as soon as you see the ${STYLE_NAME[style]} tell.`,
              };
            }
            return null;
          },
        },
      ],
      avoid: [],
      checkpoints: [],
      within,
      timeout: `Yama's ${STYLE_NAME[style]} attack did not land within ${within} ticks of its tell.`,
    };
  },

  /**
   * A wave group crossed in one lane: each cycle starts on the lead wave of a full group reaching
   * `lead`. Wave k of the group is crossed from the tile before marker k (`home`, then marker k-1)
   * onto marker k, then the player returns `home`, taking no wave hit.
   *
   * A crossing is judged against its own wave: the player must arrive on marker k straight from the
   * tile before it between the tick wave k lights the marker and the tick it lights the tile before,
   * the two ticks the wave is between them. Which of the two is safe (hazards are checked before the
   * move) is the hit hazard's to judge. The return is due once the group's last wave has lit home, and
   * may land on the next group's first sample, which still belongs to this cycle. The ticks come from
   * the encounter's own wave tiles, for base phase 3's waves.
   *
   * Guided holds for a crossing only when the learner stands on the tile it starts from at its tell.
   * Anywhere else (moved early, out of the lane) it does not arise: there is no timed crossing to make,
   * and the hit hazard judges where they are. It is never satisfied by standing on the marker.
   */
  waveLane(lane: { readonly lead: Tile; readonly markers: readonly Tile[]; readonly home: Tile }): {
    readonly start: Opportunity;
    readonly goal: Goal;
    /** Home and the markers: the lane a player marks. */
    readonly places: readonly Tile[];
    readonly guidance: Guidance;
  } {
    const within = DEFAULT_WAVE_PERIOD;
    let origin = -1;
    for (let tick = 0; tick < 3 * DEFAULT_WAVE_PERIOD && origin < 0; tick++) {
      if (isLeadWaveOn(tick, lane.lead)) origin = tick;
    }
    // The group's waves in the order they come.
    const waves = DEFAULT_WAVE_DELTAS.map((delta, index) => ({ delta, index })).sort((a, b) => a.delta - b.delta);
    if (origin < 0 || lane.markers.length !== waves.length) {
      throw new Error(
        `yama.waveLane: expected a lead wave to reach ${tileName(lane.lead)} and one marker per wave of the group (${waves.length})`,
      );
    }
    /** The offset at which wave `waveIndex` (or any wave, for the last one) lights `tile` in this group. */
    const litAt = (tile: Tile, waveIndex?: number, last = false): number => {
      let found = -1;
      for (let offset = 1; offset < within && (last || found < 0); offset++) {
        if (lights(origin + offset, tile, waveIndex)) found = offset;
      }
      if (found < 0) throw new Error(`yama.waveLane: expected a wave of the group to reach ${tileName(tile)}`);
      return found;
    };
    /** The lane's tiles as the learner knows them: the home tile and the markers, in order. */
    const placeName = (tile: Tile): string | null => {
      if (tile[0] === lane.home[0] && tile[1] === lane.home[1]) return 'the home tile';
      const marker = lane.markers.findIndex((candidate) => candidate[0] === tile[0] && candidate[1] === tile[1]);
      return marker < 0 ? null : `the ${ordinal(marker)} marker`;
    };
    const lead = placeName(lane.lead);
    if (lead === null)
      throw new Error(`yama.waveLane: expected the lead ${tileName(lane.lead)} to be home or a marker`);
    const crossings = lane.markers.map((marker, k): Checkpoint => {
      const from = k === 0 ? lane.home : lane.markers[k - 1];
      const wave = waves[k].index;
      const onto = `the ${ordinal(k)} marker`;
      return {
        ...movedTo(
          from,
          marker,
          [litAt(marker, wave), litAt(from, wave)],
          `You did not cross the ${ordinal(k)} wave onto ${onto}. Wait on ${placeName(from)} and step onto ${onto} as that wave passes.`,
        ),
        name: `crossing ${k + 1} onto ${tileName(marker)}`,
      };
    });
    const homeReturn: Checkpoint = {
      ...onTile(
        lane.home,
        [litAt(lane.home, undefined, true), within],
        'You did not return to the home tile after the last wave passed.',
      ),
      name: `return to ${tileName(lane.home)}`,
    };
    const waveHit: Hazard = {
      name: 'shadow wave hit',
      observe: (sample) => {
        const hit = sample.state.damageHistory.some(
          (entry) => entry.tick === sample.tick && entry.targetId === PLAYER && entry.source === WAVE_DAMAGE_SOURCE,
        );
        if (!hit) return null;
        const where = placeName([sample.state.playerPosition[0], sample.state.playerPosition[1]]);
        return `A shadow wave hit you${where === null ? '' : ` on ${where}`}. Run to the next marker when the wave is four tiles ahead.`;
      },
    };
    const guidance: Guidance = {
      applies: ({ input, sample }) => {
        const step = input.input;
        if (step.kind !== 'walk') return undefined;
        const k = lane.markers.findIndex((marker) => marker[0] === step.to[0] && marker[1] === step.to[1]);
        if (k < 0) return undefined;
        const from = k === 0 ? lane.home : lane.markers[k - 1];
        const [x, y] = sample.state.playerPosition;
        if (x === from[0] && y === from[1]) return undefined;
        return {
          kind: 'not-applicable',
          reason: `This crossing starts from ${placeName(from)}, and you are not on it.`,
        };
      },
    };
    return {
      places: [lane.home, ...lane.markers],
      guidance,
      start: leadWaveAt(lane.lead, lead),
      goal: {
        expect: [],
        avoid: [waveHit],
        checkpoints: [...crossings, homeReturn],
        within,
        timeout: 'The wave group did not finish.',
      },
    };
  },
};
