import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isNpcTargetable } from '../../../../core/actors/NpcActor';
import { isYamaSnapshot } from '../../../../core/encounters/snapshot';
import { isCoreEvent } from '../../../../core/events/types';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, type Performer, resolveInput, runAttempt, scriptedPerformer } from '../../../driver';
import { applicableBeat, beatAt, respond } from '../../../guided';
import type { Sample, Take, Tech } from '../../../model';
import { retainSample } from '../../../sample';
import { variationsOf, worldContextOf } from '../../../tech';
import { phase3 } from '../binding';
import crashRead from '../crash-read.tech';
import flarePairControls from '../flare-pair.controls';
import flarePair from '../flare-pair.tech';
import { HOME } from '../learnerPath';
import magePhase from '../mage-phase.tech';
import stepOut, { INSIDE, OUTSIDE } from '../melee-step-out.tech';
import perfectDodge from '../perfect-dodge.tech';

/** Engine facts behind the practiced Yama Techs, beyond the verdicts their controls pin. */

const TECHS = Object.values(import.meta.glob<{ default: Tech }>('../*.tech.ts', { eager: true })).map(
  (module) => module.default,
);

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

function play(
  world: Tech,
  take: Take = exampleTake(world),
  itemStats: Awaited<ReturnType<typeof loadItemStats>> | null = null,
) {
  const samples: Sample[] = [];
  const attempt = runAttempt(engineFor(world, itemStats), world, scriptedPerformer(take), ({ sample }) =>
    samples.push(retainSample(sample)),
  );
  return { attempt, samples };
}

const yamaAttacks = (samples: readonly Sample[]) =>
  samples.flatMap((sample) =>
    sample.events.flatMap((event) =>
      event.type === 'attack_started' && event.sourceId === 'yama' ? [[sample.tick, event.attackKind]] : [],
    ),
  );

const at = (samples: readonly Sample[], tick: number) => samples.find((sample) => sample.tick === tick);

describe('Step out of the swing', () => {
  it('is out of reach on every beat and in reach between them, so Yama only ever casts', () => {
    for (const world of variationsOf(stepOut)) {
      const { attempt, samples } = play(world);
      expect(attempt.verdict.passed, world.id).toBe(true);
      const attacks = yamaAttacks(samples);
      expect(attacks.length).toBeGreaterThan(0);
      expect(attacks.filter(([, kind]) => kind === 'melee_crush')).toEqual([]);
      for (let beat = phase3.phaseStartTick; beat <= attempt.verdict.tick; beat += 7) {
        expect(at(samples, beat)?.state.playerPosition, `beat ${beat}`).toEqual(OUTSIDE);
        expect(at(samples, beat + 1)?.state.playerPosition, `after beat ${beat}`).toEqual(INSIDE);
      }
    }
  });

  it('meets a swing on a Shadow Crash beat too: reach, not the beat kind, decides a swing (`yama.ts` postTick)', () => {
    // Beat 3 (tick 25) is a Shadow Crash beat with no cast in the first cycle; standing in reach on it
    // draws a swing on 26 all the same.
    const own = exampleTake(stepOut);
    const keepIn = own.opening.filter((input) => input.input.kind !== 'walk' || input.beforeOffset + 1 !== 25);
    const { samples } = play(stepOut, { ...own, opening: keepIn });
    expect(yamaAttacks(samples)).toContainEqual([26, 'melee_crush']);
  });
});

describe('Read each line and Perfect dodge', () => {
  it('aims the burst at the player on 56, 59 and 62, its first line running the way the variation pins', () => {
    const firstLines = variationsOf(crashRead).map((world) => {
      const { attempt, samples } = play(world);
      expect(attempt.verdict, world.id).toEqual({ passed: true, tick: 66 });
      const spawned = samples.filter((sample) => sample.events.some((event) => event.type === 'fireball_spawned'));
      expect(spawned.map((sample) => sample.tick)).toEqual([56, 59, 62]);
      const angles = spawned.map((sample) => {
        const snapshot = sample.state.encounter;
        return isYamaSnapshot(snapshot) ? snapshot.visuals.fireballStates.at(-1)?.angle : undefined;
      });
      expect(angles[1]).toMatch(/^diagonal/);
      expect(at(samples, 56)?.state.playerPosition).toEqual(HOME);
      return angles[0];
    });
    expect(firstLines).toEqual(['vertical', 'horizontal']);
  });

  it('perfect-dodges each line on its explosion, and each brings the next attack a tick sooner', () => {
    for (const world of variationsOf(perfectDodge)) {
      const { samples } = play(world);
      const dodges = samples.filter((sample) => sample.events.some((event) => event.type === 'yama_perfect_dodge'));
      expect(
        dodges.map((sample) => sample.tick),
        world.id,
      ).toEqual([60, 63, 66]);
      // Max Mage attacks every five ticks: 56, 61, then 65 and 69 rather than 66 and 71. The first
      // line's tick falls on the second line's step, which spends it.
      const attacks = samples.flatMap((sample) =>
        sample.events.some((event) => event.type === 'attack_started' && event.sourceId === 'player')
          ? [sample.tick]
          : [],
      );
      expect(attacks.filter((tick) => tick >= 56)).toEqual([56, 61, 65]);
      expect(at(samples, 66)?.state.playerNextAttackTick).toBe(69);
    }
  });

  it('casts Mark of Darkness in the prefix, lasting far past the burst: no recast belongs in the drill', () => {
    const { samples } = play(perfectDodge);
    // 99 Magic x 3 ticks, five times with the Purging staff (`castMarkOfDarkness`): 1,485, cast before tick 1.
    expect(at(samples, 66)?.state.markOfDarknessTicksRemaining).toBe(1485 - 66);
  });
});

/** The flare facts need the game's item stats: they are skipped, visibly, without the pinned cache. */
describe.skipIf(!itemStatsAvailable())("void flares, on the game's item stats", () => {
  const flareCasts = (samples: readonly Sample[]) =>
    samples.flatMap((sample) =>
      sample.events.flatMap((event) =>
        isCoreEvent(event, 'attack_started') && event.sourceId === 'player' && event.targetId.startsWith('vf-')
          ? [[sample.tick, event.targetId]]
          : [],
      ),
    );
  const deaths = (samples: readonly Sample[], id: (actor: string) => boolean) =>
    samples.flatMap((sample) =>
      sample.events.flatMap((event) => (isCoreEvent(event, 'actor_died') && id(event.actorId) ? [sample.tick] : [])),
    );

  it(
    'kills each flare of a pair in one cast with Mark of Darkness up as the cast leaves, and 42 short without it',
    async () => {
      const itemStats = await loadItemStats();
      const { attempt, samples } = play(flarePair, exampleTake(flarePair), itemStats);
      expect(attempt.verdict.passed).toBe(true);
      expect(flareCasts(samples)).toEqual([
        [66, 'vf-0'],
        [71, 'vf-1'],
      ]);
      expect(deaths(samples, (id) => id.startsWith('vf-'))).toEqual([68, 73]);
      const withoutMark = {
        pair: flarePair.sections[0].example.filter(
          (input) => !(input.input.kind === 'action' && input.input.action.type === 'castMarkOfDarkness'),
        ),
      };
      const hits = play(flarePair, withoutMark, itemStats).samples.flatMap((sample) =>
        sample.events.flatMap((event) =>
          isCoreEvent(event, 'hit_applied') && event.targetId === 'vf-0' ? [event.damage] : [],
        ),
      );
      expect(hits[0]).toBe(42);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    'counts a click a tick late as a tick the cast waited, and passes it',
    async () => {
      const itemStats = await loadItemStats();
      const waited = (take: Take) => {
        const { attempt } = play(flarePair, take, itemStats);
        expect(attempt.verdict.passed).toBe(true);
        return attempt.cycles[0].report?.measures;
      };
      const control = (name: string) => flarePairControls.controls.find((each) => each.name === name)!.take;
      expect(waited(exampleTake(flarePair))).toEqual([
        { name: 'casts at flares', count: 2 },
        { name: 'ticks your cast waited', count: 0 },
        { name: 'casts at Yama while a flare was alive', count: 0 },
      ]);
      for (const name of ['the second flare a tick after the cast was due', 'back on Yama a tick late']) {
        expect(waited(control(name)), name).toContainEqual({ name: 'ticks your cast waited', count: 1 });
      }
      expect(waited(control('one more cast at Yama, then both flares, before the fuse'))).toContainEqual({
        name: 'casts at Yama while a flare was alive',
        count: 1,
      });
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    'takes the whole phase to the kill in its third loop, one cast per flare and no flare left to explode',
    async () => {
      const itemStats = await loadItemStats();
      for (const world of variationsOf(magePhase)) {
        const { attempt, samples } = play(world, exampleTake(world), itemStats);
        expect(attempt.verdict.passed, world.id).toBe(true);
        expect(
          deaths(samples, (id) => id === 'yama'),
          world.id,
        ).toEqual([242]);
        expect(attempt.cycles.map((cycle) => cycle.sectionId)).toEqual(['opening', 'loop', 'loop', 'loop']);
        expect(flareCasts(samples).map(([tick]) => tick)).toEqual([66, 71, 136, 141, 206, 211]);
        expect(samples.some((sample) => sample.events.some((event) => event.type === 'voidflare_exploded'))).toBe(
          false,
        );
      }
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});

/**
 * The real picker offers no attack on an NPC that is not targetable on the frame shown (`isNpcTargetable`,
 * `Grid.tsx`), and Guided holds on the sample before an input lands: every NPC click of every example
 * must name an NPC the encounter reports as alive and targetable on that sample. The scripted performer
 * bypasses the picker, so this is checked here, on the game's item stats where the take relies on them.
 */
/**
 * The example's marked steps, by section and offset: every one is judged by what it accomplishes (a
 * line cleared, a wave passed, the spot regained, his reach left), never by its tile.
 */
function aimedSteps(world: Tech): number {
  return world.sections.reduce(
    (count, section) =>
      count +
      new Set(
        section.example
          .filter((input) => input.input.kind === 'walk' && input.decision !== undefined)
          .map((input) => input.beforeOffset),
      ).size,
    0,
  );
}

describe('every click on an NPC in a Yama example, and every decision Guided holds for', () => {
  for (const tech of TECHS) {
    for (const world of variationsOf(tech)) {
      const declared = world.situation.baseline.reliesOnItemStats === true;
      it.skipIf(declared && !itemStatsAvailable())(
        `${world.id}: clickable and held on its tell`,
        async () => {
          const take = exampleTake(world);
          const scripted = scriptedPerformer(take, world);
          const problems: string[] = [];
          const aimed = new Set<string>();
          const checked: Performer = (context) => {
            const inputs = scripted(context);
            const { position, spawns, sample, nextTick } = context;
            if (position === null) return inputs;
            const authored = (take[position.sectionId] ?? []).filter(
              (input) => input.beforeOffset === nextTick - position.startTick,
            );
            // Guided holds for every decision of the example in its own fight, and takes the example's
            // own inputs, a crash or wave step judged by where it goes like any other click (`groundClickAim`).
            if (authored.some((input) => input.decision !== undefined)) {
              const example = world.sections.find((section) => section.id === position.sectionId)!.example;
              const where = {
                sectionId: position.sectionId,
                cycle: position.cycle,
                offset: nextTick - position.startTick,
                tick: sample.tick,
              };
              const beat = beatAt(example, where, spawns);
              if (beat === null || 'unresolved' in beat)
                problems.push(`${position.sectionId} on tick ${sample.tick}: no beat`);
              else {
                const { held, skipped } = applicableBeat(beat, sample, world.guidance, worldContextOf(world));
                for (const { input, applicability } of skipped)
                  problems.push(`${input.decision} on tick ${sample.tick}: ${applicability.reason}`);
                if (held !== null) {
                  const answer = { beat: held, staged: [], next: 0 };
                  for (const input of held.required) {
                    if (input.aim !== undefined) aimed.add(`${position.sectionId}:${where.offset}`);
                    const response = respond(answer, input.input);
                    if (response.kind !== 'stage')
                      problems.push(`${input.decision} on tick ${sample.tick}: ${JSON.stringify(response)}`);
                  }
                }
              }
            }
            for (const each of authored) {
              const resolved = resolveInput(each.input, spawns);
              if (resolved === null || resolved.kind !== 'action' || !('targetId' in resolved.action)) continue;
              const targetId = resolved.action.targetId;
              const npc = sample.state.npcs.find((candidate) => candidate.id === targetId);
              if (npc === undefined || !npc.alive || !isNpcTargetable(npc, sample.tick)) {
                problems.push(`${position.sectionId} cycle ${position.cycle}: ${targetId} on tick ${sample.tick}`);
              }
            }
            return inputs;
          };
          runAttempt(engineFor(world, declared ? await loadItemStats() : null), world, checked);
          expect(problems).toEqual([]);
          // Every marked step is judged by its aim; nothing else is.
          expect(aimed.size).toBe(aimedSteps(world));
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );
    }
  }
});
