import type { NpcState } from '../../types/simulation';
import type { AuthoredInput, Hazard, Opportunity, Outcome, SpawnKind, TakeInput, Tech, Tile } from '../model';
import { TrainingSession } from '../session';
import type { TrainingSessionView } from '../sessionView';
import { beforeOffset, clickSpawned, decision, onTile, tech, walkTo } from '../tech';
import { type FakeFrame, FakeHost } from './fakeHost';
import prayerSwitch from './fixtures/yama/prayer-switch.tech';
import waveLane from './fixtures/yama/wave-lane.tech';
import { engineFor } from './testEngine';

/**
 * Session test fixtures: the retired first Yama Techs (`fixtures/yama/`, outside the catalog), lobby
 * Techs over the tick count and the player's tile, and a session on a fake host.
 */

export { prayerSwitch, waveLane };

export const SPOT: Tile = [31, 25];
export const AWAY: Tile = [31, 27];

/** A lobby Tech: no boss, so its signals and goals are the tick count and the player's tile. */
export function lobbyTech(definition: Pick<Tech, 'id' | 'sections'> & Partial<Tech>): Tech {
  return tech({
    title: definition.id,
    goalVersion: 1,
    evidence: ['docs/architecture/training.md'],
    situation: {
      encounter: 'lobby',
      baseline: {
        ...prayerSwitch.situation.baseline,
        mechanics: {},
        seeds: {},
        openingCommands: [],
        start: SPOT,
      },
      prefix: [],
      throughTick: 2,
    },
    ...definition,
  });
}

export const everySixth: Opportunity = { name: 'the sixth tick', within: 12, matches: ({ tick }) => tick % 6 === 0 };

/** Open-ended with an entry: find the beat on the spot, then be on the spot after every beat. */
export const holdTheSpot = lobbyTech({
  id: 'hold-the-spot',
  entry: {
    acquire: everySixth,
    corroborate: onTile(SPOT, [1, 2], 'Stand on the spot when the beat comes.'),
    example: [],
    withinCycles: 3,
    withinTicks: 40,
  },
  sections: [
    {
      id: 'hold',
      count: 2,
      start: everySixth,
      example: [decision('Stay on the spot.', beforeOffset(1, walkTo(SPOT)))],
      summary: 'Be on the spot after every beat.',
      goal: {
        expect: [],
        avoid: [],
        checkpoints: [onTile(SPOT, [1, 2], 'You left the spot.')],
        within: 5,
        timeout: '',
      },
    },
  ],
});

export function open(
  subject: Tech,
  mode: 'solo' | 'guided' | 'watch' = 'solo',
  options?: ConstructorParameters<typeof TrainingSession<FakeFrame>>[3],
) {
  const host = new FakeHost(engineFor(subject));
  // The lobby has no NPCs: a Tech clicking the fixture's markers gets them on its samples, as a fight would.
  if (subject.spawns?.marker === markers) host.sampleNpcs = markerNpcs;
  const session = new TrainingSession<FakeFrame>(subject, host, mode, options);
  const views: TrainingSessionView[] = [];
  session.subscribe(() => views.push(session.getSnapshot()));
  return { host, session, views, view: () => session.getSnapshot() };
}

/** Off the tile the cycle started on: what both worlds' examples do. */
const offTheStart: Outcome = {
  name: 'a step off the start',
  observe: (sample, cycle) =>
    sample.state.playerPosition[1] === cycle.start.state.playerPosition[1] ? null : { passed: true },
};
/** Two worlds of one lesson: from the spot north to the other tile, or from the other tile south to the spot. */
export const twoWays = lobbyTech({
  id: 'two-ways',
  sections: [
    {
      id: 'go',
      start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
      example: [decision('Step north.', beforeOffset(1, walkTo(AWAY)))],
      summary: 'Step off the tile you start on.',
      goal: { expect: [offTheStart], avoid: [], checkpoints: [], within: 4, timeout: 'You did not step off.' },
    },
  ],
  variations: [
    { name: 'From the spot' },
    {
      name: 'From the other tile',
      situation: { ...holdTheSpot.situation, baseline: { ...holdTheSpot.situation.baseline, start: AWAY } },
      example: { go: [decision('Step south.', beforeOffset(1, walkTo(SPOT)))] },
    },
  ],
});

/** An example input a learner script can click as it is: refuses a click on a cycle-produced NPC, which has no fixed id. */
export function asPlayed(input: AuthoredInput): TakeInput {
  if (input.kind === 'spawned') throw new Error('a click on a cycle-produced NPC has no fixed id to script');
  return input;
}

/**
 * A spawn kind over the lobby's ticks: every sixth tick "produces" two markers, named after the tick.
 * No NPC stands behind them (the lobby has none); what these fixtures need is ids that change per cycle.
 */
export const markers: SpawnKind = {
  name: 'marker',
  spawnedIn: ({ tick }) => (tick % 6 === 0 ? [`marker-${tick}-a`, `marker-${tick}-b`] : []),
};

/** A stand-in NPC snapshot for a fake host's samples: alive and clickable unless `change` says otherwise. */
export function fakeNpc(id: string, change: Partial<NpcState> = {}): NpcState {
  return {
    id,
    npcTypeId: 0,
    archetypeId: 'marker',
    role: 'minion',
    alive: true,
    position: [31, 30],
    previousPosition: [31, 30],
    facingAngle: 0,
    size: 1,
    hp: 1,
    maxHp: 1,
    history: new Map(),
    ...change,
  };
}

/** The markers standing on `tick`: the latest sixth tick's pair, clickable, until the next pair. */
export function markerNpcs(tick: number): readonly NpcState[] {
  const spawned = tick - (tick % 6);
  return [fakeNpc(`marker-${spawned}-a`), fakeNpc(`marker-${spawned}-b`)];
}

const nothing: Hazard = { name: 'nothing', observe: () => null };

/** Open-ended: on every sixth tick, click both of that cycle's markers. */
export const clickMarkers = lobbyTech({
  id: 'click-markers',
  spawns: { marker: markers },
  sections: [
    {
      id: 'click',
      count: 2,
      start: everySixth,
      example: [
        decision('Click the first marker.', beforeOffset(1, clickSpawned('marker', 0))),
        decision('Click the second marker.', beforeOffset(1, clickSpawned('marker', 1))),
      ],
      summary: 'Click both markers.',
      goal: { expect: [], avoid: [nothing], checkpoints: [], within: 5, timeout: '' },
    },
  ],
});
