import { describe, expect, it } from 'vitest';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { CHAT_HIGHLIGHT_COLORS } from '../../../core/events/gameMessages';
import type { GameEvent } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { createOlmLeftClawActor, OLM_CLENCHED_CLAW_ATTACK_MESSAGE } from '../../../npcs/olm/actors';
import {
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_ACTOR_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  OLM_SEQS,
  OLM_SPOTANIMS,
} from '../../../npcs/olm/constants';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import {
  OLM_CYCLE_STEP,
  OLM_NPC_SPAWNS,
  OLM_PHASE_ANIM_EVENT,
  OLM_WALL_LOC_PLACEMENTS,
  type OlmSide,
} from '../constants';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import { OlmSceneObjectController } from '../OlmSceneObjectController';
import { createOlmTestEngine, createOlmTestObjTypeLoader, olmState } from './olmTestHelpers';

function makeEngine(mechanics: Partial<MechanicsConfig> = {}, startPos: Coordinate = [37, 41], seed = 4242) {
  return createOlmTestEngine(
    startPos,
    {
      infiniteHealth: true,
      infiniteStamina: true,
      olmAttacks: false,
      olmSide: 'east',
      olmStartPhase: '1',
      ...mechanics,
    },
    seed,
  );
}

type ChatLine = { text: string; color?: string };

function messagesOf(events: readonly GameEvent[]): ChatLine[] {
  return events.flatMap((ev) =>
    ev.type === 'game_message'
      ? (ev as { readonly segments: readonly ChatLine[] }).segments.map(({ text, color }) =>
          color === undefined ? { text } : { text, color },
        )
      : [],
  );
}

const LANCE_GEAR = { weapon: 22978, shield: 12954, amulet: 29804, body: 30779, legs: 30781, hands: 22981 };

describe('Great Olm base combat rules, Prayer Spheres, and phase progression', () => {
  it('lets the head be hit outside the head phase (healed back next tick) and scales wrong-style damage by 1/3 on claws', () => {
    const encounter = new GreatOlmEncounter(1);
    const rules = encounter.getEngineRules();
    const fakeCtx = { tick: 0 } as never;

    const headNpc = encounter.createNpcs().find((n) => n.id === OLM_HEAD_ACTOR_ID);
    const leftNpc = encounter.createNpcs().find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID);
    const rightNpc = encounter.createNpcs().find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID);
    if (!headNpc || !leftNpc || !rightNpc || !rules.resolveTargetHitDamage) {
      throw new Error('Missing Olm NPCs or damage hook');
    }

    // Head in P1: the hit lands (ranged in full, other styles 1/3) and is healed back on the next tick.
    expect(
      rules.resolveTargetHitDamage(
        { target: headNpc, style: 'range', attackKind: 'range_arrow', damage: 60, accurate: true },
        fakeCtx,
      ),
    ).toEqual({ kind: 'damage', damage: 60 });
    expect(
      rules.resolveTargetHitDamage(
        { target: headNpc, style: 'magic', attackKind: 'magic_shadow', damage: 60, accurate: true },
        fakeCtx,
      ),
    ).toEqual({ kind: 'damage', damage: 20 });

    // Left Claw: full melee, 1/3 magic/ranged.
    expect(
      rules.resolveTargetHitDamage(
        { target: leftNpc, style: 'melee', attackKind: 'melee_stab', damage: 45, accurate: true },
        fakeCtx,
      ),
    ).toEqual({ kind: 'damage', damage: 45 });
    expect(
      rules.resolveTargetHitDamage(
        { target: leftNpc, style: 'magic', attackKind: 'magic_shadow', damage: 45, accurate: true },
        fakeCtx,
      ),
    ).toEqual({ kind: 'damage', damage: 15 });

    // Right Claw: full magic, 1/3 melee/ranged. Stat drains apply to the part hit (Wiki Great_Olm), so
    // a damaging hit on the active Right Claw does not block them.
    const rightMagic = rules.resolveTargetHitDamage(
      { target: rightNpc, style: 'magic', attackKind: 'magic_shadow', damage: 45, accurate: true },
      fakeCtx,
    );
    expect(rightMagic).toEqual({ kind: 'damage', damage: 45 });
    expect(rightMagic.kind === 'damage' && rightMagic.blockStatDrains).toBeFalsy();
    expect(
      rules.resolveTargetHitDamage(
        { target: rightNpc, style: 'melee', attackKind: 'melee_slash', damage: 45, accurate: true },
        fakeCtx,
      ),
    ).toEqual({ kind: 'damage', damage: 15 });
  });

  it('clenches the Left Claw on the next NULL step after >= 30 melee damage in 8 ticks and refuses attacks until it opens', () => {
    const engine = makeEngine({ olmAttacks: false, olmStartPhase: '1' }, [37, 41], 7);
    engine.setEquipment({ weapon: 22978 }); // Dragon hunter lance
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);

    let clenchedAtTick = -1;
    const messages: { text: string; color?: string }[] = [];
    const clawHitTicks: number[] = [];
    for (let tick = 1; tick <= 80; tick++) {
      engine.advanceTick([37, 41]);
      messages.push(...messagesOf(engine.getLastTickEvents()));
      for (const ev of engine.getLastTickEvents()) {
        if (ev.type === 'hit_applied' && ev.targetId === OLM_LEFT_CLAW_ACTOR_ID) clawHitTicks.push(ev.tick);
      }
      if (olmState(engine).leftClaw.state === 'clenched') {
        clenchedAtTick = tick;
        break;
      }
    }
    expect(clenchedAtTick).toBeGreaterThan(0);
    // Olm acts every 4 ticks from tick 7 in P1 (A=7, N=11, A=15, N=19...): NULL steps fall on (t - 7) % 8 === 4.
    // "Olm Attacks" off holds the head still but keeps the cycle and the clench check running.
    expect((clenchedAtTick - 7) % 8).toBe(4);
    // The threshold hitsplat landed in the 8-tick bucket ending on this NULL step (including the NULL tick itself).
    expect(clawHitTicks.some((t) => t <= clenchedAtTick && t > clenchedAtTick - 8)).toBe(true);
    expect(olmState(engine).leftClaw.clenchTicks).toBe(44);
    expect(messagesOf(engine.getLastTickEvents())).toContainEqual({
      text: "The Great Olm's left claw clenches to protect itself temporarily.",
    });
    // The attack under way stops on the clench tick with the refusal line.
    expect(messagesOf(engine.getLastTickEvents())).toContainEqual({ text: OLM_CLENCHED_CLAW_ATTACK_MESSAGE });
    expect(engine.getAttackTarget()).toBeNull();

    // A new attack (an Elder maul spec) is refused outright: no swing, roll, hit, damage or drain.
    const clawBefore = engine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID);
    engine.setEquipment({ weapon: 21003 }); // Elder maul
    engine.queueSpecialAttackToggle();
    const refused: GameEvent[] = [];
    for (let i = 0; i < 8; i++) {
      engine.applyAction({ type: 'attackTarget', targetId: OLM_LEFT_CLAW_ACTOR_ID });
      engine.advanceTick([37, 41]);
      refused.push(...engine.getLastTickEvents());
    }
    expect(refused.some((ev) => ev.type === 'attack_started' && ev.sourceId === 'player')).toBe(false);
    expect(refused.some((ev) => ev.type === 'hit_applied' && ev.targetId === OLM_LEFT_CLAW_ACTOR_ID)).toBe(false);
    expect(messagesOf(refused).filter((m) => m.text === OLM_CLENCHED_CLAW_ATTACK_MESSAGE)).toHaveLength(8);
    expect(engine.getAttackTarget()).toBeNull();
    expect(engine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp).toBe(clawBefore?.hp);

    // Once it opens (44 ticks after the clench) the claw can be attacked again.
    while (engine.getState().currentTick < clenchedAtTick + 44) engine.advanceTick([37, 41]);
    expect(olmState(engine).leftClaw.state).toBe('active');
    engine.setEquipment({ weapon: 22978 });
    engine.applyAction({ type: 'attackTarget', targetId: OLM_LEFT_CLAW_ACTOR_ID });
    const reopened: GameEvent[] = [];
    for (let i = 0; i < 4; i++) {
      engine.advanceTick([37, 41]);
      reopened.push(...engine.getLastTickEvents());
    }
    expect(
      reopened.some(
        (ev) => ev.type === 'attack_started' && ev.sourceId === 'player' && ev.targetId === OLM_LEFT_CLAW_ACTOR_ID,
      ),
    ).toBe(true);
    expect(messagesOf(reopened).some((m) => m.text === OLM_CLENCHED_CLAW_ATTACK_MESSAGE)).toBe(false);
  });

  it('checks and resets fixed 8-tick melee buckets on NULL steps without clenching across boundaries, and clenches on a NULL-tick hitsplat', () => {
    const encounter = new GreatOlmEncounter(5);
    const engine = new SimulationEngine({
      encounter,
      startPos: [33, 44],
      objTypeLoader: createOlmTestObjTypeLoader(),
      mechanics: { infiniteHealth: true, olmAttacks: false, olmSide: 'east', olmStartPhase: '1' },
      combatSeed: 5,
    });
    // Called between ticks with the tick the hit lands on (hits on a claw land on its own turn,
    // before Olm acts in the same NPC band).
    const meleeHit = (tick: number, damage: number) =>
      encounter.onPlayerAttackResolved(
        {
          tick,
          sourceId: 'player',
          targetId: OLM_LEFT_CLAW_ACTOR_ID,
          attackType: 'melee',
          baseDamage: damage,
          effectiveDamage: damage,
          hpBefore: 600,
          hpAfter: 600 - damage,
        },
        {} as never,
      );
    const advanceTo = (tick: number) => {
      while (engine.getState().currentTick < tick) engine.advanceTick([33, 44]);
    };

    // 25 at tick 8: below 30, so the tick-11 NULL_1 step does not clench and resets the bucket.
    advanceTo(8);
    meleeHit(8, 25);
    advanceTo(11);
    expect(olmState(engine).cycleStep).toBe(OLM_CYCLE_STEP.AUTO_2); // tick 11 ran NULL_1
    expect(olmState(engine).leftClaw.state).toBe('active');

    // 25 more at tick 12 is within 4 rolling ticks of tick 8 (50 total), but straddles tick-11 NULL_1:
    // the fixed [11..18] bucket only has 25 < 30, so tick-19 NULL_2 must NOT clench.
    meleeHit(12, 25);
    advanceTo(19);
    expect(olmState(engine).cycleStep).toBe(OLM_CYCLE_STEP.AUTO_1); // tick 19 ran NULL_2
    expect(olmState(engine).leftClaw.state).toBe('active');

    // Two hits summing to 30 inside the SAME fixed [19..26] bucket: nothing on hit ticks or tick-23
    // AUTO_1, then tick-27 NULL_1 clenches.
    advanceTo(20);
    meleeHit(20, 15);
    advanceTo(24);
    meleeHit(24, 15);
    expect(olmState(engine).leftClaw.state).toBe('active');
    advanceTo(26);
    expect(olmState(engine).leftClaw.state).toBe('active');
    advanceTo(27);
    expect(olmState(engine).leftClaw.state).toBe('clenched');
    expect(olmState(engine).leftClaw.seqId).toBe(OLM_SEQS.leftClaw.clench);

    // 44 ticks later it opens again, silently.
    advanceTo(70);
    expect(olmState(engine).leftClaw.state).toBe('clenched');
    engine.advanceTick([33, 44]);
    expect(olmState(engine).leftClaw.state).toBe('active');
    expect(olmState(engine).leftClaw.seqId).toBe(OLM_SEQS.leftClaw.unclench);
    expect(messagesOf(engine.getLastTickEvents()).some((m) => m.text.includes('unclenches'))).toBe(false);

    // A threshold hitsplat landing on a NULL step's own tick (Band 3 NPC turn, before Olm's action)
    // triggers the clench on that same tick (RSProx sub-3285@16378, sub-3282@7092; RuneLogs d84e6a2c, b62734a2, 08337367).
    advanceTo(74);
    meleeHit(75, 30);
    advanceTo(75);
    expect(olmState(engine).leftClaw.state).toBe('clenched');
    expect(olmState(engine).leftClaw.seqId).toBe(OLM_SEQS.leftClaw.clench);
    expect(olmState(engine).leftClaw.clenchTicks).toBe(44);

    // With the Mage Hand dead nothing clenches, whatever the damage.
    const soloMelee = new GreatOlmEncounter(5);
    const soloEngine = new SimulationEngine({
      encounter: soloMelee,
      startPos: [33, 44],
      objTypeLoader: createOlmTestObjTypeLoader(),
      mechanics: {
        infiniteHealth: true,
        olmAttacks: false,
        olmSide: 'east',
        olmStartPhase: '1',
        olmMageHandDead: true,
      },
      combatSeed: 5,
    });
    for (let t = 1; t <= 5; t++) soloEngine.advanceTick([33, 44]);
    soloMelee.onPlayerAttackResolved(
      {
        tick: 5,
        sourceId: 'player',
        targetId: OLM_LEFT_CLAW_ACTOR_ID,
        attackType: 'melee',
        baseDamage: 100,
        effectiveDamage: 100,
        hpBefore: 600,
        hpAfter: 500,
      },
      {} as never,
    );
    for (let t = 6; t <= 8; t++) soloEngine.advanceTick([33, 44]);
    expect(olmState(soloEngine).leftClaw.state).toBe('active');
  });

  it('saps a protection prayer at sphere launch (halving points), leaves other prayers on, and blocks a matched impact', () => {
    const engine = makeEngine({ infiniteHealth: false }, [33, 44], 21);
    engine.queueProtectionPrayer(PrayerType.ProtectMagic);
    engine.applyAction({ type: 'offensivePrayer', prayer: PrayerType.Augury });
    engine.advanceTick([33, 44]);
    expect(engine.getState().activePrayer).toBe(PrayerType.ProtectMagic);
    const pointsBefore = engine.getState().prayerState.points;
    const statBefore = engine.getState().stats.prayer.current;

    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'magic' });
    engine.advanceTick([33, 44]); // launch, tick 2
    const launchTick = engine.getState().currentTick;
    const launched = engine.getState();
    expect(launched.activePrayer).toBeNull();
    expect(launched.boostPrayers).toContain(PrayerType.Augury);
    // Halved at launch; this tick's ordinary drain may take one more point.
    expect(launched.prayerState.points).toBeLessThanOrEqual(Math.floor(pointsBefore / 2));
    expect(launched.prayerState.points).toBeGreaterThanOrEqual(Math.floor(pointsBefore / 2) - 1);
    expect(launched.stats.prayer.current).toBeLessThanOrEqual(Math.floor(statBefore / 2));
    expect(messagesOf(engine.getLastTickEvents())).toContainEqual({
      text: 'The Great Olm fires a sphere of magical power your way. Your prayers have been sapped.',
      color: CHAT_HIGHLIGHT_COLORS.blue,
    });
    const sphereProjectile = engine
      .getLastTickEvents()
      .filter(isEncounterVisualEvent)
      .flatMap((ev) => ev.projectiles)
      .find((p) => p.spotAnimId === OLM_SPOTANIMS.magicSphere);
    // Launched from the mouth tile (East, facing MIDDLE: [38, 44]), 180 cycles of flight.
    expect(sphereProjectile).toMatchObject({ sourcePosition: [38.5, 44.5], endDelayCycles: 180 });

    // Pray Magic again before the impact: no damage, and no second halving at impact.
    engine.queueProtectionPrayer(PrayerType.ProtectMagic);
    while (engine.getState().currentTick < launchTick + 5) engine.advanceTick([33, 44]);
    const pointsBeforeImpact = engine.getState().prayerState.points;
    engine.advanceTick([33, 44]); // impact
    expect(
      engine
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .some((ev) => ev.graphics.some((g) => g.spotAnimId === OLM_SPOTANIMS.magicSphereHit)),
    ).toBe(true);
    engine.advanceTick([33, 44]);
    expect(engine.getState().prayerState.points).toBeGreaterThanOrEqual(pointsBeforeImpact - 1);
    expect(engine.getState().damageHistory.some((h) => h.source === 'OlmPrayerSphere')).toBe(false);
  });

  it('launches a sphere without touching prayer when no protection prayer is on, and depletes prayer when halving reaches 0', () => {
    const unprayed = makeEngine({ infiniteHealth: false }, [33, 44], 22);
    unprayed.applyAction({ type: 'offensivePrayer', prayer: PrayerType.Augury });
    unprayed.advanceTick([33, 44]);
    const points = unprayed.getState().prayerState.points;
    unprayed.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'range' });
    unprayed.advanceTick([33, 44]);
    expect(unprayed.getState().prayerState.points).toBeGreaterThanOrEqual(points - 1);
    expect(unprayed.getState().boostPrayers).toContain(PrayerType.Augury);
    expect(messagesOf(unprayed.getLastTickEvents())).toContainEqual({
      text: 'The Great Olm fires a sphere of accuracy and dexterity your way.',
      color: CHAT_HIGHLIGHT_COLORS.green,
    });

    // Infinite Prayer keeps the points but the protection prayer still drops.
    const infinite = makeEngine({ infiniteHealth: false, infinitePrayer: true }, [33, 44], 23);
    infinite.queueProtectionPrayer(PrayerType.ProtectMelee);
    infinite.advanceTick([33, 44]);
    infinite.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'melee' });
    infinite.advanceTick([33, 44]);
    expect(infinite.getState().activePrayer).toBeNull();
    expect(infinite.getState().prayerState.points).toBe(99);
    expect(messagesOf(infinite.getLastTickEvents())).toContainEqual({
      text: 'The Great Olm fires a sphere of aggression your way. Your prayers have been sapped.',
      color: CHAT_HIGHLIGHT_COLORS.red,
    });

    // Halving 1 Prayer point to 0 at launch shuts every prayer down and emits prayer_depleted.
    const lowPrayer = makeEngine({ infiniteHealth: false }, [33, 44], 24);
    lowPrayer.queueProtectionPrayer(PrayerType.ProtectMagic);
    lowPrayer.applyAction({ type: 'offensivePrayer', prayer: PrayerType.Augury });
    lowPrayer.advanceTick([33, 44]);
    lowPrayer.prayerState.points = 1;
    lowPrayer.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'magic' });
    lowPrayer.advanceTick([33, 44]);
    expect(lowPrayer.getState().prayerState.points).toBe(0);
    expect(lowPrayer.getState().activePrayer).toBeNull();
    expect(lowPrayer.getState().boostPrayers).toEqual([]);
    expect(lowPrayer.getLastTickEvents().some((ev) => ev.type === 'prayer_depleted')).toBe(true);
  });

  it('deals floor(HP / 2) for an unmatched sphere one tick after the impact, judged on the HP before that tick’s other damage', () => {
    const engine = makeEngine({ infiniteHealth: false }, [33, 44], 22);
    engine.advanceTick([33, 44]);
    const startHp = engine.getState().playerHP;

    // Two spheres a tick apart: the second one's impact lands on the first one's damage tick.
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'range' });
    engine.advanceTick([33, 44]); // launch A (tick 2)
    const launchA = engine.getState().currentTick;
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'melee' });
    engine.advanceTick([33, 44]); // launch B (tick 3)

    while (engine.getState().currentTick < launchA + 6) engine.advanceTick([33, 44]);
    // Impact A: graphic now, no damage yet.
    expect(
      engine
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .some((ev) => ev.graphics.some((g) => g.spotAnimId === OLM_SPOTANIMS.rangeSphereHit)),
    ).toBe(true);
    expect(engine.getState().damageHistory.some((h) => h.source === 'OlmPrayerSphere')).toBe(false);

    engine.advanceTick([33, 44]); // A's damage; B's impact on the same tick
    engine.advanceTick([33, 44]); // B's damage
    const sphereHits = engine.getState().damageHistory.filter((h) => h.source === 'OlmPrayerSphere');
    expect(sphereHits.map((h) => [h.tick, h.effectiveDamage])).toEqual([
      [launchA + 7, Math.floor(startHp / 2)],
      // B saw the HP before A's same-tick damage.
      [launchA + 8, Math.floor(startHp / 2)],
    ]);
  });

  it('fires only Magic, Ranged, and Prayer Sphere attacks on base Attack -> Null -> Attack -> Null cycle', () => {
    const engine = makeEngine({ olmAttacks: true }, [33, 44], 77);
    const seenSpotAnims = new Set<number>();
    const allowedSpotAnims = new Set<number>([
      OLM_SPOTANIMS.magicAuto,
      OLM_SPOTANIMS.rangeAuto,
      OLM_SPOTANIMS.magicSphere,
      OLM_SPOTANIMS.rangeSphere,
      OLM_SPOTANIMS.meleeSphere,
    ]);
    for (let t = 1; t <= 400; t++) {
      engine.advanceTick([33, 44]);
      for (const ev of engine.getLastTickEvents()) {
        if (!isEncounterVisualEvent(ev)) continue;
        for (const p of ev.projectiles) {
          expect(allowedSpotAnims.has(p.spotAnimId)).toBe(true);
          seenSpotAnims.add(p.spotAnimId);
        }
      }
    }
    expect(seenSpotAnims.has(OLM_SPOTANIMS.magicAuto)).toBe(true);
    expect(seenSpotAnims.has(OLM_SPOTANIMS.rangeAuto)).toBe(true);
    expect(
      seenSpotAnims.has(OLM_SPOTANIMS.magicSphere) ||
        seenSpotAnims.has(OLM_SPOTANIMS.rangeSphere) ||
        seenSpotAnims.has(OLM_SPOTANIMS.meleeSphere),
    ).toBe(true);
  });

  it('caps solo standard auto max hits by phase (27/28/29) and reduces protected hits by 75% (floor(raw / 4))', () => {
    const samplePhaseMax = (phase: '1' | '3' | 'head', protectStyle: 'magic' | null) => {
      let maxObserved = 0;
      for (const seed of [101, 202, 303, 404, 505]) {
        const engine = makeEngine({ olmAttacks: true, olmStartPhase: phase, infinitePrayer: true }, [33, 44], seed);
        if (protectStyle === 'magic') engine.queueProtectionPrayer(PrayerType.ProtectMagic);
        for (let t = 1; t <= 800; t++) {
          if (protectStyle === 'magic' && engine.getState().activePrayer !== PrayerType.ProtectMagic) {
            engine.queueProtectionPrayer(PrayerType.ProtectMagic);
          }
          engine.advanceTick([33, 44]);
        }
        for (const h of engine.getState().damageHistory) {
          if (h.source !== 'GreatOlm') continue;
          if (protectStyle === 'magic' && h.attackType !== 'magic') continue;
          if (h.effectiveDamage > maxObserved) maxObserved = h.effectiveDamage;
        }
      }
      return maxObserved;
    };

    // Unprayed solo Normal max hits match phase-scaled Wiki/RuneLogs caps: P1=27, P3=28, Head=29.
    expect(samplePhaseMax('1', null)).toBe(27);
    expect(samplePhaseMax('3', null)).toBe(28);
    expect(samplePhaseMax('head', null)).toBe(29);

    // 75% protection reduction (floor(raw / 4)): P1 max floor(27/4)=6, P3 max floor(28/4)=7, Head max floor(29/4)=7.
    expect(samplePhaseMax('1', 'magic')).toBe(6);
    expect(samplePhaseMax('3', 'magic')).toBe(7);
    expect(samplePhaseMax('head', 'magic')).toBe(7);
  });

  it('rolls Prayer Spheres at ~6% with a 20-tick minimum spacing and rolls 1/5 style switches on Prayer Spheres too', () => {
    const sphereSpotAnims = new Set<number>([
      OLM_SPOTANIMS.magicSphere,
      OLM_SPOTANIMS.rangeSphere,
      OLM_SPOTANIMS.meleeSphere,
    ]);
    let headAttacks = 0;
    let sphereCount = 0;
    let minSphereGap = Infinity;
    let sphereStyleSwitches = 0;

    for (const seed of [11, 22, 33, 44, 55, 66, 77, 88]) {
      const engine = makeEngine({ olmAttacks: true, olmStartPhase: '1', infinitePrayer: true }, [33, 44], seed);
      let prevStyle = olmState(engine).head.lastAutoStyle;
      let lastSphereTick = -1e9;
      for (let t = 1; t <= 1600; t++) {
        engine.advanceTick([33, 44]);
        const curStyle = olmState(engine).head.lastAutoStyle;
        for (const ev of engine.getLastTickEvents()) {
          if (!isEncounterVisualEvent(ev)) continue;
          for (const p of ev.projectiles) {
            if (p.spotAnimId === OLM_SPOTANIMS.magicAuto || p.spotAnimId === OLM_SPOTANIMS.rangeAuto) {
              headAttacks++;
            } else if (sphereSpotAnims.has(p.spotAnimId)) {
              headAttacks++;
              sphereCount++;
              if (lastSphereTick > 0) minSphereGap = Math.min(minSphereGap, t - lastSphereTick);
              lastSphereTick = t;
              if (curStyle !== prevStyle) sphereStyleSwitches++;
            }
          }
        }
        prevStyle = curStyle;
      }
    }

    const sphereRate = sphereCount / headAttacks;
    // Steady-state ~6.0% in P1 (well below the old ~18% direct 1/3 roll).
    expect(sphereRate).toBeGreaterThan(0.035);
    expect(sphereRate).toBeLessThan(0.09);
    // 20-tick minimum spacing (blocks <= 16t; unshifted autos on an 8t grid space spheres by >= 24t).
    expect(minSphereGap).toBeGreaterThanOrEqual(20);
    // Prayer Spheres participate in the 1/5 style switch roll (not frozen at 0).
    expect(sphereStyleSwitches).toBeGreaterThan(0);
  });

  it('lets the head take hits outside the head phase and heals them back in full on the next tick', () => {
    const engine = makeEngine({ olmStartPhase: '1', olmAttacks: false }, [33, 44], 52);
    engine.setEquipment({ weapon: 20997 });
    engine.setSelectedAttackStyleIndex(1);
    engine.setCombatSupplies({
      equippedAmmo: { id: 11212 },
      quiverAmmo: null,
      runePouch: null,
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'standard',
    });
    engine.setAttackTarget(OLM_HEAD_ACTOR_ID);

    const messages: { text: string }[] = [];
    let damage = 0;
    for (let tick = 1; tick <= 60 && damage === 0; tick++) {
      engine.advanceTick([33, 44]);
      messages.push(...messagesOf(engine.getLastTickEvents()));
      const head = engine.getState().npcs.find((n) => n.id === OLM_HEAD_ACTOR_ID);
      damage = (head?.maxHp ?? 0) - (head?.hp ?? 0);
    }
    expect(damage).toBeGreaterThan(0);
    engine.setAttackTarget(null);

    engine.advanceTick([33, 44]);
    const head = engine.getState().npcs.find((n) => n.id === OLM_HEAD_ACTOR_ID);
    expect(head?.hp).toBe(head?.maxHp);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'hitsplat_spawned',
        targetId: OLM_HEAD_ACTOR_ID,
        amount: damage,
        hitsplatType: 'heal',
      }),
    );
    expect(messages.some((m) => m.text.includes('protected'))).toBe(false);
  });

  // Approved correction: https://github.com/scimgg/scimgg/issues/83
  // Source: great-olm-open-questions.md item 12 at e0248c2. These are engine regression
  // scenarios for the documented rule, not newly observed gameplay captures.
  it.each([
    '1',
    '2',
    '3',
  ] as const)('preserves a real Elder maul head drain through HP healing and the P%s boundary', (phase) => {
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(2),
      startPos: [38, 44],
      objTypeLoader: createOlmTestObjTypeLoader(),
      combatRandom: () => 0.1,
      mechanics: {
        olmStartPhase: phase,
        olmSide: 'east',
        olmAttacks: false,
        infiniteHealth: true,
        infiniteStamina: true,
      },
    });
    const world = Reflect.get(engine, 'worldState') as WorldState;
    const head = world.getNpc(OLM_HEAD_ACTOR_ID)!;
    engine.setEquipment({ weapon: 21003 });
    engine.queueSpecialAttackToggle();
    engine.setAttackTarget(OLM_HEAD_ACTOR_ID);
    for (let i = 0; i < 40 && (head.debuffs?.defenceDrain ?? 0) === 0; i++) engine.advanceTick([38, 44]);
    expect(head.debuffs?.defenceDrain).toBeGreaterThan(0);
    const drain = head.debuffs?.defenceDrain;
    expect(head.vitals.hp).toBeLessThan(head.vitals.maxHp);
    engine.setAttackTarget(null);
    engine.advanceTick([38, 44]);
    expect(head.vitals.hp).toBe(head.vitals.maxHp);
    expect(head.debuffs?.defenceDrain).toBe(drain);

    // Lower claw HP only to shorten the setup; defeat and phase progression still run
    // through actual player attacks and the engine's normal NPC death handling.
    const right = world.getNpc(OLM_RIGHT_CLAW_ACTOR_ID)!;
    right.vitals.hp = 1;
    engine.setEquipment({ weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 });
    engine.setSelectedAttackStyleIndex(0);
    engine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
    for (let i = 0; i < 100 && world.getNpc(OLM_RIGHT_CLAW_ACTOR_ID)?.alive; i++) engine.advanceTick([37, 48]);
    expect(world.getNpc(OLM_RIGHT_CLAW_ACTOR_ID)).toBeNull();
    world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)!.vitals.hp = 1;
    engine.setEquipment(LANCE_GEAR);
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    for (let i = 0; i < 100 && olmState(engine).phase === Number(phase) && olmState(engine).transitionTicks === 0; i++)
      engine.advanceTick([37, 40]);
    engine.setAttackTarget(null);
    if (phase === '3') {
      expect(olmState(engine).phase).toBe('head');
      expect(world.getNpc(OLM_HEAD_ACTOR_ID)).toBe(head);
      expect(head.debuffs?.defenceDrain).toBe(drain);
      // Head-phase entry keeps the original P3 actor's schedule, whose first opportunity was 101.
      const due = head.hitpointRegenNextTick!;
      expect(due).toBeGreaterThan(world.tick);
      expect(due).toBeLessThanOrEqual(world.tick + 100);
      expect(due % 100).toBe(1);
      head.vitals.hp = head.vitals.maxHp - 2;
      while (world.tick < due - 1) engine.advanceTick([33, 44]);
      expect(head.vitals.hp).toBe(head.vitals.maxHp - 2);
      engine.advanceTick([33, 44]);
      expect(head.vitals.hp).toBe(head.vitals.maxHp - 1);
    } else {
      expect(olmState(engine).transitionTicks).toBeGreaterThan(0);
      const rules = (Reflect.get(engine, 'encounter') as GreatOlmEncounter).getEngineRules();
      expect(
        rules.resolveTargetHitDamage?.(
          { target: head, style: 'melee', attackKind: 'melee_crush', damage: 60, accurate: true },
          { tick: world.tick } as never,
        ),
      ).toEqual({ kind: 'damage', damage: 0, blockStatDrains: true });
      for (let i = 0; i < 60 && olmState(engine).transitionTicks > 0; i++) engine.advanceTick([33, 44]);
      const risen = world.getNpc(OLM_HEAD_ACTOR_ID)!;
      expect(olmState(engine).phase).toBe(Number(phase) + 1);
      expect(risen).not.toBe(head);
      expect(risen.debuffs?.defenceDrain ?? 0).toBe(0);
    }
  });

  it('blocks stat drains on the head until its targetable tick', () => {
    const encounter = new GreatOlmEncounter(1);
    const head = encounter.createNpcs().find((n) => n.id === OLM_HEAD_ACTOR_ID)!;
    head.targetableFromTick = 46;
    const hit = { target: head, style: 'melee', attackKind: 'melee_crush', damage: 60, accurate: true } as const;
    expect(encounter.getEngineRules().resolveTargetHitDamage?.(hit, { tick: 45 } as never)).toEqual({
      kind: 'damage',
      damage: 0,
      blockStatDrains: true,
    });
    expect(encounter.getEngineRules().resolveTargetHitDamage?.(hit, { tick: 46 } as never)).toEqual({
      kind: 'damage',
      damage: 20,
    });
  });

  it('revives a P3 claw after 34 ticks at full HP, unattackable for 6 more, then advances to Head Phase and Victory', () => {
    // 1) P3 cripple and 34-tick revive when second claw is left alive:
    const p3Engine = makeEngine({ olmStartPhase: '3', olmAttacks: false }, [37, 41], 51);
    p3Engine.setEquipment({ weapon: 22978 });
    p3Engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);

    const messages: { text: string }[] = [];
    let crippled = false;
    for (let tick = 1; tick <= 400; tick++) {
      p3Engine.advanceTick([37, 41]);
      messages.push(...messagesOf(p3Engine.getLastTickEvents()));
      if (olmState(p3Engine).leftClaw.state === 'crippled') {
        crippled = true;
        break;
      }
    }
    expect(crippled).toBe(true);
    expect(olmState(p3Engine).leftClaw.crippleTicks).toBe(34);

    // Still crippled 33 ticks after defeat tick; revives at full HP on the 34th tick.
    p3Engine.setAttackTarget(null);
    for (let i = 0; i < 33; i++) {
      p3Engine.advanceTick([37, 41]);
      messages.push(...messagesOf(p3Engine.getLastTickEvents()));
    }
    expect(olmState(p3Engine).leftClaw.state).toBe('crippled');
    p3Engine.advanceTick([37, 41]);
    const reviveTick = p3Engine.getState().currentTick;
    expect(messagesOf(p3Engine.getLastTickEvents())).toContainEqual({
      text: 'The Great Olm regains control of its left claw!',
    });
    expect(olmState(p3Engine).leftClaw.state).toBe('active');
    const revivedLeft = p3Engine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID);
    expect(revivedLeft?.alive).toBe(true);
    expect(revivedLeft?.hp).toBe(revivedLeft?.maxHp);
    expect(revivedLeft?.targetableFromTick).toBe(reviveTick + 6);
    const world = Reflect.get(p3Engine, 'worldState') as WorldState;
    const claw = world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)!;
    expect(claw.hitpointRegenNextTick).toBe(reviveTick + 101);
    claw.vitals.hp = claw.vitals.maxHp - 2;
    for (let i = 0; i < 100; i++) p3Engine.advanceTick([37, 41]);
    expect(claw.vitals.hp).toBe(claw.vitals.maxHp - 2);
    p3Engine.advanceTick([37, 41]);
    expect(claw.vitals.hp).toBe(claw.vitals.maxHp - 1);
    expect(messages.some((m) => m.text.includes('crippled'))).toBe(false);

    // 2) Jump to Head Phase and kill Great Olm Head -> Victory!
    const headEngine = makeEngine({ olmStartPhase: 'head', olmAttacks: false }, [33, 44], 52);
    headEngine.setBossHp(1);
    headEngine.setEquipment({ weapon: 20997 });
    headEngine.setSelectedAttackStyleIndex(1);
    headEngine.setCombatSupplies({
      equippedAmmo: { id: 11212 },
      quiverAmmo: null,
      runePouch: null,
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'standard',
    });
    headEngine.setAttackTarget(OLM_HEAD_ACTOR_ID);

    const headMessages: { text: string; color?: string }[] = [];
    for (let tick = 1; tick <= 30; tick++) {
      headEngine.advanceTick([33, 44]);
      headMessages.push(...messagesOf(headEngine.getLastTickEvents()));
      if (headEngine.getEncounterOutcome().phase === 'victory') break;
    }
    expect(headEngine.getEncounterOutcome().phase).toBe('victory');
    expect(olmState(headEngine).isComplete).toBe(true);
    expect(headMessages).toContainEqual({
      text: 'As the Great Olm collapses, the crystal blocking your exit has been shattered.',
    });
  });

  it('rejects hits on a part before it becomes attackable', () => {
    const encounter = new GreatOlmEncounter(1);
    const rules = encounter.getEngineRules();
    const spawns = OLM_NPC_SPAWNS.east;
    const rising = createOlmLeftClawActor({
      position: spawns.leftClaw,
      facingAngle: spawns.facingAngle,
      addedTick: 40,
      targetableFromTick: 46,
    });
    const hit = { target: rising, style: 'melee', attackKind: 'melee_stab', damage: 45, accurate: true } as const;
    expect(rules.resolveTargetHitDamage?.(hit, { tick: 45 } as never)).toEqual({
      kind: 'damage',
      damage: 0,
      blockStatDrains: true,
    });
    expect(rules.resolveTargetHitDamage?.(hit, { tick: 46 } as never)).toEqual({ kind: 'damage', damage: 45 });
  });

  it.each([
    'east',
    'west',
  ] as const)('swaps Olm to the opposite wall after killing both hands in P1 and P2 (start side: %s)', (startSide) => {
    const oppositeSide: OlmSide = startSide === 'east' ? 'west' : 'east';
    const startPos: Coordinate = startSide === 'east' ? [37, 48] : [28, 39];
    const engine = makeEngine({ olmSide: startSide, olmStartPhase: '1', olmAttacks: false }, startPos, 61);
    const controller = new OlmSceneObjectController();

    const defeatBothClawsAndTransition = (
      currentSide: OlmSide,
      expectedNextPhase: 2 | 3,
      expectedNextSide: OlmSide,
    ) => {
      const mageTile: Coordinate = currentSide === 'east' ? [37, 48] : [28, 39];
      const meleeTile: Coordinate = currentSide === 'east' ? [37, 40] : [28, 48];

      // Kill Right Claw first with Tumeken's shadow so Left Claw cripples to solo idle (7363 -> 7365).
      engine.setEquipment({ weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 });
      engine.setSelectedAttackStyleIndex(0);
      engine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
      for (let i = 0; i < 300; i++) {
        engine.advanceTick(mageTile);
        if (olmState(engine).rightClaw.state === 'defeated') break;
      }
      expect(olmState(engine).rightClaw.state).toBe('defeated');
      expect(olmState(engine).leftClaw.seqId).toBe(OLM_SEQS.leftClaw.crippleFromOpen);

      // Kill Left Claw with Dragon hunter lance: the head falls 4 ticks later and rises 34 after that.
      engine.setEquipment(LANCE_GEAR);
      engine.setSelectedAttackStyleIndex(0);
      engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
      let deathTick = -1;
      for (let i = 0; i < 300; i++) {
        engine.advanceTick(meleeTile);
        if (olmState(engine).transitionTicks > 0) {
          deathTick = engine.getState().currentTick;
          break;
        }
      }
      expect(deathTick).toBeGreaterThan(0);

      engine.setAttackTarget(null);
      for (let i = 0; i < 50; i++) {
        engine.advanceTick(meleeTile);
        if (olmState(engine).transitionTicks === 0 && olmState(engine).phase === expectedNextPhase) break;
      }
      const riseTick = engine.getState().currentTick;
      expect(riseTick - deathTick).toBe(38);

      const nextSnap = olmState(engine);
      expect(nextSnap.phase).toBe(expectedNextPhase);
      expect(nextSnap.side).toBe(expectedNextSide);

      const expectedSpawns = OLM_NPC_SPAWNS[expectedNextSide];
      const npcs = engine.getState().npcs;
      expect(npcs.find((n) => n.id === OLM_HEAD_ACTOR_ID)).toMatchObject({
        position: expectedSpawns.head,
        facingAngle: expectedSpawns.facingAngle,
      });
      expect(npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)).toMatchObject({
        position: expectedSpawns.leftClaw,
        facingAngle: expectedSpawns.facingAngle,
      });
      expect(npcs.find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID)).toMatchObject({
        position: expectedSpawns.rightClaw,
        facingAngle: expectedSpawns.facingAngle,
      });

      const specs = controller.update({
        currentTick: engine.getState().currentTick,
        interpolatedTick: engine.getState().currentTick,
        state: engine.getState(),
        terrainHeights: null,
      });
      const byId = new Map(specs.map((s) => [s.id, s]));
      const nextWall = OLM_WALL_LOC_PLACEMENTS[expectedNextSide];
      const oldWall = OLM_WALL_LOC_PLACEMENTS[currentSide];
      expect(byId.get(`olm-wall-${expectedNextSide}-head`)?.data).toMatchObject({
        locId: OLM_HEAD_ACTIVE_LOC_ID,
        rotation: nextWall.rotation,
      });
      expect(byId.get(`olm-wall-${expectedNextSide}-left`)?.data).toMatchObject({
        locId: OLM_LEFT_CLAW_ACTIVE_LOC_ID,
        rotation: nextWall.rotation,
      });
      expect(byId.get(`olm-wall-${expectedNextSide}-right`)?.data).toMatchObject({
        locId: OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
        rotation: nextWall.rotation,
      });
      expect(byId.get(`olm-wall-${currentSide}-head`)?.data).toMatchObject({
        locId: OLM_HEAD_EMPTY_LOC_ID,
        rotation: oldWall.rotation,
      });
      expect(byId.get(`olm-wall-${currentSide}-left`)?.data).toMatchObject({
        locId: OLM_LEFT_CLAW_EMPTY_LOC_ID,
        rotation: oldWall.rotation,
      });
      expect(byId.get(`olm-wall-${currentSide}-right`)?.data).toMatchObject({
        locId: OLM_RIGHT_CLAW_EMPTY_LOC_ID,
        rotation: oldWall.rotation,
      });

      // The risen parts cannot be targeted for 6 ticks.
      for (let i = 0; i < 6; i++) engine.advanceTick(meleeTile);
    };

    expect(olmState(engine).phase).toBe(1);
    expect(olmState(engine).side).toBe(startSide);

    // P1 -> P2 swaps side.
    defeatBothClawsAndTransition(startSide, 2, oppositeSide);

    // P2 -> P3 swaps back to the starting side.
    defeatBothClawsAndTransition(oppositeSide, 3, startSide);
  });

  it.each([
    // [side, player tile, mouth tile centre, endDelayCycles, impact ticks]; the head faces MIDDLE.
    ['east', [36, 44], [38.5, 44.5], 56, 1], // mouth [38, 44], dist 2
    ['east', [33, 44], [38.5, 44.5], 71, 2], // dist 5
    ['east', [28, 44], [38.5, 44.5], 96, 3], // dist 10
    ['west', [29, 44], [27.5, 44.5], 56, 1], // mouth [27, 44], dist 2
    ['west', [36, 44], [27.5, 44.5], 91, 3], // dist 9: (91 - 1) / 30 = 3
  ] as const)('launches %s autos from the mouth tile with 46 + 5 * dist flight (%j)', (side, tile, source, endCycles, impactTicks) => {
    const auto = firstStandardAuto(makeEngine({ olmAttacks: true, olmSide: side }, [...tile], 81), [...tile]);
    expect(auto.projectile).toMatchObject({
      sourcePosition: source,
      endDelayCycles: endCycles,
      startDelayCycles: 32,
      slope: 5,
      startOffset: 0,
      startHeight: 340,
      endHeight: 160,
    });
    expect(auto.hitTick - auto.launchTick).toBe(impactTicks);
  });

  it('shifts the auto source with the head facing (East RIGHT [38, 42], LEFT [38, 46])', () => {
    // Pinky [37, 38] (s = +6) turns the head RIGHT; from the RIGHT mouth the distance is 4, not the 6 of MIDDLE.
    const right = firstStandardAuto(makeEngine({ olmAttacks: true }, [37, 38], 83), [37, 38]);
    expect(right.projectile).toMatchObject({ sourcePosition: [38.5, 42.5], endDelayCycles: 66, startHeight: 355 });
    expect(right.hitTick - right.launchTick).toBe(2);

    const left = firstStandardAuto(makeEngine({ olmAttacks: true }, [37, 50], 83), [37, 50]);
    expect(left.projectile).toMatchObject({ sourcePosition: [38.5, 46.5], endDelayCycles: 66, startHeight: 360 });
    expect(left.hitTick - left.launchTick).toBe(2);
  });

  it('falls 4 ticks after the last claw dies, rises 34 later, opens the parts at rise + 6 and acts at rise + 10', () => {
    const engine = makeEngine({ olmAttacks: true, olmMageHandDead: true }, [37, 40], 86);
    engine.setEquipment(LANCE_GEAR);
    engine.setSelectedAttackStyleIndex(0);
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    let deathTick = -1;
    for (let i = 0; i < 400; i++) {
      engine.advanceTick([37, 40]);
      if (olmState(engine).transitionTicks > 0) {
        deathTick = engine.getState().currentTick;
        break;
      }
    }
    expect(deathTick).toBeGreaterThan(0);
    expect(olmState(engine).transitionTicks).toBe(38);
    engine.setAttackTarget(null);

    const fallEvents: number[] = [];
    const riseEvents: number[] = [];
    const headActions: number[] = [];
    let headPresentUntil = deathTick;
    let riseTick = -1;
    const actionSeqs = new Set<number>([
      OLM_SEQS.headNormal.attackMiddle,
      OLM_SEQS.headNormal.attackLeft,
      OLM_SEQS.headNormal.attackRight,
      OLM_SEQS.headNormal.turnMiddleToLeft,
      OLM_SEQS.headNormal.turnMiddleToRight,
    ]);
    while (engine.getState().currentTick < deathTick + 48) {
      engine.advanceTick([37, 40]);
      const tick = engine.getState().currentTick;
      const snap = olmState(engine);
      for (const ev of engine.getLastTickEvents()) {
        if (ev.type !== OLM_PHASE_ANIM_EVENT) continue;
        (ev.kind === 'fall' ? fallEvents : riseEvents).push(tick);
      }
      if (snap.phase === 1 && engine.getState().npcs.some((n) => n.id === OLM_HEAD_ACTOR_ID)) headPresentUntil = tick;
      if (snap.phase === 2 && riseTick < 0) riseTick = tick;
      if (snap.head.seqStartTick === tick && actionSeqs.has(snap.head.seqId)) headActions.push(tick);
    }

    expect(headPresentUntil).toBe(deathTick + 3);
    expect(fallEvents).toEqual([deathTick + 4]);
    expect(riseTick).toBe(deathTick + 38);
    // The rise animation (and its sound) starts the tick after the parts appear.
    expect(riseEvents).toEqual([riseTick + 1]);
    for (const id of [OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID]) {
      expect(engine.getState().npcs.find((n) => n.id === id)?.targetableFromTick).toBe(riseTick + 6);
    }
    // Nothing between the death and the first action of P2, which comes at rise + 10.
    expect(headActions).toEqual([riseTick + 10]);
  });
});

function firstStandardAuto(engine: SimulationEngine, tile: Coordinate) {
  let launchTick: number | null = null;
  let projectile: unknown = null;
  for (let t = 1; t <= 80; t++) {
    engine.advanceTick([...tile]);
    for (const ev of engine.getLastTickEvents()) {
      if (launchTick === null && isEncounterVisualEvent(ev)) {
        const p = ev.projectiles.find(
          (pr) => pr.spotAnimId === OLM_SPOTANIMS.magicAuto || pr.spotAnimId === OLM_SPOTANIMS.rangeAuto,
        );
        if (p) {
          launchTick = ev.tick;
          projectile = p;
        }
      }
      if (
        launchTick !== null &&
        ev.type === 'hit_applied' &&
        ev.targetId === 'player' &&
        (ev.attackKind === 'magic_shadow' || ev.attackKind === 'range_arrow') &&
        ev.tick > launchTick
      ) {
        return { launchTick, projectile, hitTick: ev.tick };
      }
    }
  }
  throw new Error('No standard auto landed');
}
