import { describe, expect, it } from 'vitest';
import { type EncounterGraphicTarget, isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { CHAT_HIGHLIGHT_COLORS } from '../../../core/events/gameMessages';
import { type GameEvent, isCoreEvent } from '../../../core/events/types';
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
  isOlmMainFloorTile,
  OLM_CRYSTAL_BURST_EVENT,
  OLM_CYCLE_STEP,
  OLM_NPC_SPAWNS,
  OLM_PHASE_ANIM_EVENT,
  OLM_WALL_LOC_PLACEMENTS,
  type OlmSide,
} from '../constants';
import { buildGreatOlmControls } from '../controls';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import { OlmSceneObjectController } from '../OlmSceneObjectController';
import { OLM_BURST_SHOVE_ATTACKS } from './fixtures/olmBurstShoveCapture';
import { createOlmTestEngine, createOlmTestObjTypeLoader, olmState } from './olmTestHelpers';

function makeEngine(mechanics: Partial<MechanicsConfig> = {}, startPos: Coordinate = [37, 41], seed = 4242) {
  return createOlmTestEngine(
    startPos,
    {
      infiniteHealth: true,
      infiniteStamina: true,
      olmAttacks: false,
      olmSpecials: true,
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

describe('Great Olm combat rules, specials, and phase progression', () => {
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

  it('erupts a Crystal Burst 4 ticks after the cast for 20–40, shoving onto a random neighbour, with a sound event and no graphic', () => {
    const shoves = new Set<string>();
    const damages: number[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const engine = makeEngine({}, [33, 44], seed);
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
      expect(olmState(engine).crystalBursts).toHaveLength(1);
      for (let i = 0; i < 3; i++) engine.advanceTick([33, 44]);
      expect(engine.getState().damageHistory.some((h) => h.source === 'OlmCrystalBurst')).toBe(false);

      engine.advanceTick([33, 44]);
      const events = engine.getLastTickEvents();
      const hit = engine.getState().damageHistory.find((h) => h.source === 'OlmCrystalBurst');
      expect(hit?.tick).toBe(4);
      expect(hit?.baseDamage).toBeGreaterThanOrEqual(20);
      expect(hit?.baseDamage).toBeLessThanOrEqual(40);
      if (hit) damages.push(hit.baseDamage);
      expect(events).toContainEqual(expect.objectContaining({ type: OLM_CRYSTAL_BURST_EVENT, position: [33, 44] }));
      expect(events.filter(isEncounterVisualEvent).flatMap((ev) => ev.graphics)).toEqual([]);
      expect(messagesOf(events)).toContainEqual({
        text: 'The crystal beneath your feet grows rapidly and shunts you to the side.',
      });
      const [x, y] = engine.getState().playerPosition;
      expect(Math.max(Math.abs(x - 33), Math.abs(y - 44))).toBe(1);
      shoves.add(`${x - 33},${y - 44}`);
    }
    // Not a fixed direction (recordings: NE, NE, N, NW, E; RSProx N = 38 all 8 directions).
    expect(shoves.size).toBeGreaterThan(2);
    expect(Math.min(...damages)).toBeLessThan(24);
    expect(Math.max(...damages)).toBeGreaterThan(32);
  });

  it('sends four lightning bolts in distinct columns, each north or south at random', () => {
    const northboundCounts = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      const bolts = triggeredLightning(seed, [32, 38]);
      expect(bolts).toHaveLength(4);
      expect(new Set(bolts.map((b) => b.x)).size).toBe(4);
      for (const bolt of bolts) {
        expect(bolt.y).toBe(bolt.dy === 1 ? 35 : bolt.x === 37 ? 51 : 52);
      }
      northboundCounts.add(bolts.filter((b) => b.dy === 1).length);
    }
    expect(northboundCounts.size).toBeGreaterThan(2);
  });

  it.each([
    ['1', 5, 15, 4],
    ['3', 5, 16, 6],
  ] as const)('hits with P%s lightning (%i–%i dmg, %it bind, 8t prayer lockout)', (phase, minDmg, maxDmg, bindTicks) => {
    const seed = 12;
    const bolts = triggeredLightning(seed, [32, 38]);
    // A bolt sits on its start tile on the trigger tick and moves a tile a tick: on tick 3 it is 3 tiles on.
    const bolt = bolts.find((b) => {
      const side = [b.x - 1, b.x + 1].find(
        (x) => isOlmMainFloorTile(x, b.y + 3 * b.dy) && !bolts.some((o) => o.x === x),
      );
      return side !== undefined;
    });
    if (!bolt) throw new Error('No bolt with a free neighbouring column');
    const row = bolt.y + 3 * bolt.dy;
    const side = [bolt.x - 1, bolt.x + 1].find((x) => isOlmMainFloorTile(x, row) && !bolts.some((o) => o.x === x));
    if (side === undefined) throw new Error('unreachable');
    const lightningHits = (engine: SimulationEngine) =>
      engine.getState().damageHistory.filter((h) => h.source === 'OlmLightning');

    // Stepping onto the bolt's tile on the tick it is there does not hit.
    const stepIn = makeEngine({ olmStartPhase: phase }, [side, row], seed);
    stepIn.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-lightning' });
    expect(olmState(stepIn).lightningBolts).toEqual(bolts);
    stepIn.advanceTick([side, row]);
    stepIn.advanceTick([side, row]);
    stepIn.advanceTick([bolt.x, row]);
    expect(stepIn.getState().playerPosition).toEqual([bolt.x, row]);
    stepIn.advanceTick([bolt.x, row]);
    stepIn.advanceTick([bolt.x, row]);
    expect(lightningHits(stepIn)).toEqual([]);

    // Starting the tick on it hits, though the player tries to step off.
    const stepOut = makeEngine({ olmStartPhase: phase }, [bolt.x, row], seed);
    stepOut.queueProtectionPrayer(PrayerType.ProtectMagic);
    stepOut.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-lightning' });
    stepOut.advanceTick([bolt.x, row]);
    stepOut.advanceTick([bolt.x, row]);
    expect(stepOut.getState().activePrayer).toBe(PrayerType.ProtectMagic);
    stepOut.advanceTick([side, row]);
    const [hit] = lightningHits(stepOut);
    expect(hit?.tick).toBe(3);
    expect(hit?.baseDamage).toBeGreaterThanOrEqual(minDmg);
    expect(hit?.baseDamage).toBeLessThanOrEqual(maxDmg);
    expect(messagesOf(stepOut.getLastTickEvents())).toContainEqual({
      text: "You've been electrocuted to the spot!",
      color: '#ef4444',
    });
    // Bound from the hit tick: this tick's step is held too.
    expect(stepOut.getState().playerPosition).toEqual([bolt.x, row]);
    expect(stepOut.getState().activePrayer).toBeNull();
    expect(olmState(stepOut).playerFrozenTicks).toBe(bindTicks - 1);

    // The bolt keeps travelling after the hit.
    stepOut.queueProtectionPrayer(PrayerType.ProtectMagic);
    stepOut.advanceTick([side, row]);
    expect(olmState(stepOut).lightningBolts.find((b) => b.id === bolt.id)?.y).toBe(row + bolt.dy);
    // Protection prayers are refused while tick < 3 + 8; movement is bound while tick < 3 + bindTicks.
    for (let tick = 5; tick <= 11; tick++) {
      stepOut.queueProtectionPrayer(PrayerType.ProtectMagic);
      stepOut.advanceTick([side, row]);
      expect(stepOut.getState().activePrayer, `tick ${tick}`).toBe(tick < 11 ? null : PrayerType.ProtectMagic);
      expect(stepOut.getState().playerPosition, `tick ${tick}`).toEqual(
        tick < 3 + bindTicks ? [bolt.x, row] : [side, row],
      );
    }
    expect(lightningHits(stepOut)).toHaveLength(1);

    // Sample across seeds to verify exact min and phase-scaled max (5–15 in P1/P2, 5–16 in P3).
    const sampled: number[] = [];
    for (let s = 1; s <= 120; s++) {
      const wave = triggeredLightning(s, [32, 38]);
      const sampleBolt = wave[0];
      const hitRow = sampleBolt.y + sampleBolt.dy;
      const e = makeEngine({ olmStartPhase: phase }, [sampleBolt.x, hitRow], s);
      e.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-lightning' });
      e.advanceTick([sampleBolt.x, hitRow]);
      const h = lightningHits(e)[0];
      if (h) sampled.push(h.baseDamage);
    }
    expect(Math.min(...sampled)).toBe(minDmg);
    expect(Math.max(...sampled)).toBe(maxDmg);
  });

  it('sends a fresh lightning graphic on each bolt tile every tick, from the start tile on the cast tick', () => {
    const engine = makeEngine({}, [32, 38], 12);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-lightning' });
    const boltTiles = () => olmState(engine).lightningBolts.map((b): Coordinate => [b.x, b.y]);
    const cueTiles = () =>
      graphicsOf(engine.getLastTickEvents(), OLM_SPOTANIMS.lightning).map((g) => {
        expect(g).toMatchObject({ delayCycles: 0, height: 0 });
        return tileOf(g.target);
      });
    expect(boltTiles()).toHaveLength(4);
    expect(cueTiles()).toEqual(boltTiles());
    for (let t = 1; t <= 20; t++) {
      engine.advanceTick([32, 38]);
      expect(cueTiles(), `tick ${t}`).toEqual(boltTiles());
    }
    expect(boltTiles()).toEqual([]);
  });

  it('starts falling crystal waves on the Head Phase start, alternating 1 crystal on the player and 3 random every 2 ticks', () => {
    const engine = makeEngine({ olmStartPhase: 'head', olmAttacks: true }, [33, 44], 83);
    const waves: [number, Coordinate[]][] = [];
    const shatterTicks = new Set<number>();
    const sourceOffsets = new Set<string>();
    for (let t = 1; t <= 12; t++) {
      engine.advanceTick([33, 44]);
      const events = engine.getLastTickEvents();
      const crystals = projectilesOf(events, OLM_SPOTANIMS.fallingCrystal);
      for (const crystal of crystals) {
        // Recordings: sd 0, ed 120, sh 1000, eh 0, slope 10, progress 64, from a tile next to the target.
        expect(crystal).toMatchObject({
          startDelayCycles: 0,
          endDelayCycles: 120,
          startHeight: 1000,
          endHeight: 0,
          slope: 10,
          startOffset: 64,
        });
        const [tx, ty] = tileOf(crystal.target);
        const [sx, sy] = crystal.sourcePosition.map((v) => v - 0.5);
        expect(Math.max(Math.abs(sx - tx), Math.abs(sy - ty))).toBe(1);
        sourceOffsets.add(`${sx - tx},${sy - ty}`);
      }
      if (crystals.length > 0) waves.push([t, crystals.map((p) => tileOf(p.target))]);
      // One shadow per crystal on its target as it launches; no persistent effect stands in for it.
      expect(graphicsOf(events, OLM_SPOTANIMS.crystalShadow).map((g) => [tileOf(g.target), g.height])).toEqual(
        crystals.map((p) => [tileOf(p.target), 0]),
      );
      const shatters = graphicsOf(events, OLM_SPOTANIMS.fallingCrystalShatter);
      for (const shatter of shatters) expect(shatter.height).toBe(20);
      if (shatters.length > 0) shatterTicks.add(t);
    }
    expect(waves.map(([tick, tiles]) => [tick, tiles.length])).toEqual([
      [1, 1],
      [3, 3],
      [5, 1],
      [7, 3],
      [9, 1],
      [11, 3],
    ]);
    for (const [tick, tiles] of waves) {
      if (tiles.length === 1) expect(tiles, `tick ${tick}`).toEqual([[33, 44]]);
      else expect(new Set(tiles.map((tile) => tile.join(','))).size, `tick ${tick}`).toBe(3);
    }
    // Each lands 3 ticks after its wave.
    expect([...shatterTicks]).toEqual([4, 6, 8, 10, 12]);
    expect(sourceOffsets.size).toBeGreaterThan(3);
  });

  it('hits with a falling crystal by the start-of-tick 3x3, not the tile stepped onto', () => {
    const crystalHits = (engine: SimulationEngine) =>
      engine.getState().damageHistory.filter((h) => h.source === 'OlmFallingCrystal');

    // The tick-1 crystal falls on [33, 44] and lands on tick 4. Starting tick 4 on it hits in full.
    const stepOut = makeEngine({ olmStartPhase: 'head', olmAttacks: true }, [33, 44], 83);
    for (let t = 1; t <= 3; t++) stepOut.advanceTick([33, 44]);
    stepOut.advanceTick([36, 44]);
    expect(stepOut.getState().playerPosition).not.toEqual([33, 44]);
    const [hit] = crystalHits(stepOut);
    expect(hit?.tick).toBe(4);
    expect(hit?.baseDamage).toBeGreaterThanOrEqual(16);
    expect(hit?.baseDamage).toBeLessThanOrEqual(25);

    // Starting tick 4 two tiles away and stepping next to it does not.
    const stepIn = makeEngine({ olmStartPhase: 'head', olmAttacks: true }, [33, 44], 83);
    for (let t = 1; t <= 3; t++) stepIn.advanceTick([35, 44]);
    expect(stepIn.getState().playerPosition).toEqual([35, 44]);
    stepIn.advanceTick([34, 44]);
    expect(stepIn.getState().playerPosition).toEqual([34, 44]);
    expect(crystalHits(stepIn).filter((h) => h.tick === 4)).toEqual([]);
  });

  it('places the solo portal on any other floor tile and resolves it at cast + 8, damage a tick later, without healing Olm', () => {
    const distances: number[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const engine = makeEngine({}, [32, 38], seed);
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
      const [portal] = olmState(engine).portals;
      distances.push(Math.max(Math.abs(portal.x - 32), Math.abs(portal.y - 38)));
    }
    expect(Math.min(...distances)).toBeGreaterThan(0);
    expect(Math.max(...distances)).toBeGreaterThan(10);

    const engine = makeEngine({}, [34, 44], 97);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
    const [portal] = olmState(engine).portals;
    const d = Math.max(Math.abs(portal.x - 34), Math.abs(portal.y - 44));
    const graphicTicks: number[] = [];
    const floorTicks: number[] = [];
    const events: GameEvent[] = [];
    for (let t = 1; t <= 9; t++) {
      engine.advanceTick([34, 44]);
      events.push(...engine.getLastTickEvents());
      const portalGraphics = graphicsOf(engine.getLastTickEvents(), OLM_SPOTANIMS.portalWhite);
      const onPlayer = portalGraphics.filter((g) => g.target.kind === 'attached' && g.target.actorId === 'player');
      if (onPlayer.length > 0) graphicTicks.push(t);
      // The floor graphic is a one-shot re-sent every 2 ticks from cast + 2 (recordings: 18/19 casts).
      const onFloor = portalGraphics.filter((g) => g.target.kind === 'tile');
      for (const g of onFloor) expect(g).toMatchObject({ delayCycles: 0, height: 0 });
      if (onFloor.length > 0) {
        expect(onFloor.map((g) => tileOf(g.target))).toEqual([[portal.x, portal.y]]);
        floorTicks.push(t);
      }
      if (t === 8) {
        expect(engine.getState().playerPosition).toEqual([portal.x, portal.y]);
        expect(messagesOf(engine.getLastTickEvents())).toContainEqual({
          text: 'As you had no pairing... you are taken to a random spot.',
        });
        expect(engine.getState().damageHistory.some((h) => h.source === 'OlmPortal')).toBe(false);
      }
    }
    // The cast tick (0) is not simulated here; a real cast plays it on its own tick too.
    expect(graphicTicks).toEqual([2, 4, 6, 8]);
    expect(floorTicks).toEqual([2, 4, 6, 8]);
    const hit = engine.getState().damageHistory.find((h) => h.source === 'OlmPortal');
    expect(hit?.tick).toBe(9);
    expect(hit?.baseDamage).toBe(5 * d);
    const olmIds: readonly unknown[] = [OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID];
    expect(
      events.some((ev) => ev.type === 'hitsplat_spawned' && olmIds.includes(ev.targetId) && ev.hitsplatType === 'heal'),
    ).toBe(false);

    // P3 empowered portals deal deterministic floor(5.4 * d) = floor(27 * d / 5) with no 50 cap.
    let sawOver50 = false;
    for (let seed = 1; seed <= 25; seed++) {
      const p3 = makeEngine({ olmStartPhase: '3' }, [32, 38], seed);
      p3.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
      const [p3Portal] = olmState(p3).portals;
      const dist = Math.max(Math.abs(p3Portal.x - 32), Math.abs(p3Portal.y - 38));
      for (let t = 1; t <= 9; t++) p3.advanceTick([32, 38]);
      const p3Hit = p3.getState().damageHistory.find((h) => h.source === 'OlmPortal');
      expect(p3Hit?.baseDamage, `seed ${seed} d=${dist}`).toBe(Math.floor((27 * dist) / 5));
      if ((p3Hit?.baseDamage ?? 0) > 50) sawOver50 = true;
    }
    expect(sawOver50).toBe(true);
  });

  it('does nothing when the player already stands on the portal at cast + 8', () => {
    let seed = 1;
    let engine = makeEngine({}, [33, 44], seed);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
    // A portal close enough to walk onto (running, 2 tiles a tick) before it resolves.
    while (Math.max(Math.abs(olmState(engine).portals[0].x - 33), Math.abs(olmState(engine).portals[0].y - 44)) > 6) {
      engine = makeEngine({}, [33, 44], ++seed);
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
    }
    const [portal] = olmState(engine).portals;
    for (let t = 1; t <= 7; t++) engine.advanceTick([portal.x, portal.y]);
    expect(engine.getState().playerPosition).toEqual([portal.x, portal.y]);
    engine.advanceTick([portal.x, portal.y]);
    expect(messagesOf(engine.getLastTickEvents())).toContainEqual({ text: 'The teleport attack has no effect!' });
    expect(olmState(engine).portals).toEqual([]);
    engine.advanceTick([portal.x, portal.y]);
    expect(engine.getState().damageHistory.some((h) => h.source === 'OlmPortal')).toBe(false);
  });

  it('shows Life Siphon pools as their 46 + 10d projectiles land and resolves them at cast + 8 for floor(HP / 5) + 1, healing the head 5x', () => {
    const engine = makeEngine({ olmStartPhase: 'head', infiniteHealth: false }, [33, 44], 34);
    engine.setBossHp(500);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-life-siphon' });
    const projectiles = projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.healSpit);
    expect(projectiles).toHaveLength(2);
    const pools = projectiles.map((p) => {
      const tile = tileOf(p.target);
      // East, facing MIDDLE: the mouth tile is [38, 44].
      expect(p.endDelayCycles).toBe(46 + 10 * Math.max(Math.abs(tile[0] - 38), Math.abs(tile[1] - 44)));
      return { tile, visibleFromTick: Math.ceil(p.endDelayCycles / 30) };
    });
    expect(pools.some(({ tile }) => tile[0] === 33 && tile[1] === 44)).toBe(false);
    // Each pool graphic is sent with the cast, timed to its projectile's landing...
    expect(
      graphicsOf(engine.getLastTickEvents(), OLM_SPOTANIMS.lifeSiphonPool).map((g) => [
        tileOf(g.target),
        g.delayCycles,
      ]),
    ).toEqual(projectiles.map((p) => [tileOf(p.target), p.endDelayCycles]));

    for (let t = 1; t <= 7; t++) {
      engine.advanceTick([33, 44]);
      const shown = olmState(engine).lifeSiphons.map((p) => [p.x, p.y]);
      expect(shown, `tick ${t}`).toEqual(pools.filter((p) => p.visibleFromTick <= t).map((p) => p.tile));
      // ...then re-sent undelayed on both pools at cast + 3 and + 6.
      const resent = graphicsOf(engine.getLastTickEvents(), OLM_SPOTANIMS.lifeSiphonPool);
      for (const g of resent) expect(g.delayCycles).toBe(0);
      expect(
        resent.map((g) => tileOf(g.target)),
        `tick ${t}`,
      ).toEqual(t === 3 || t === 6 ? pools.map((p) => p.tile) : []);
      expect(engine.getState().damageHistory.some((h) => h.source === 'OlmLifeSiphon')).toBe(false);
    }
    const hp = engine.getState().playerHP;
    engine.advanceTick([33, 44]);
    const hit = engine.getState().damageHistory.find((h) => h.source === 'OlmLifeSiphon');
    expect(hit).toMatchObject({ tick: 8, baseDamage: Math.floor(hp / 5) + 1 });
    expect(messagesOf(engine.getLastTickEvents())).toContainEqual({ text: 'Your health is sapped!' });
    expect(engine.getState().npcs.find((n) => n.id === OLM_HEAD_ACTOR_ID)?.hp).toBe(500 + 5 * (Math.floor(hp / 5) + 1));
    expect(olmState(engine).lifeSiphons).toEqual([]);
  });

  it('announces a real Life Siphon cast and resolves it 8 ticks later', () => {
    const engine = makeEngine({ olmStartPhase: 'head', olmAttacks: true }, [33, 44], 34);
    let castTick = -1;
    let pools: Coordinate[] = [];
    for (let t = 1; t <= 400 && castTick < 0; t++) {
      engine.advanceTick([33, 44]);
      const spits = projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.healSpit);
      if (spits.length > 0) {
        castTick = t;
        pools = spits.map((p) => tileOf(p.target));
      }
    }
    expect(castTick).toBeGreaterThan(0);
    expect(messagesOf(engine.getLastTickEvents())).toContainEqual({
      text: 'The Great Olm prepares to absorb energy from anyone unprotected...',
    });
    while (engine.getState().currentTick < castTick + 8) engine.advanceTick([33, 44]);
    const onPool = pools.some(([x, y]) => x === 33 && y === 44);
    const hits = engine.getState().damageHistory.filter((h) => h.source === 'OlmLifeSiphon');
    expect(hits.map((h) => h.tick)).toEqual(onPool ? [] : [castTick + 8]);
  });

  it('judges Life Siphon by the start-of-tick tile at cast + 8', () => {
    const siphonHits = (engine: SimulationEngine) =>
      engine.getState().damageHistory.filter((h) => h.source === 'OlmLifeSiphon');
    const setup = () => {
      const engine = makeEngine({ olmStartPhase: 'head' }, [33, 44], 34);
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-life-siphon' });
      return engine;
    };
    const pools = projectilesOf(setup().getLastTickEvents(), OLM_SPOTANIMS.healSpit).map((p) => tileOf(p.target));
    const [pool] = pools;
    const beside = ([-1, 1] as const)
      .map((dx): Coordinate => [pool[0] + dx, pool[1]])
      .find(([x, y]) => isOlmMainFloorTile(x, y) && !pools.some((p) => p[0] === x && p[1] === y));
    if (!beside) throw new Error('No free tile beside the pool');

    // Stepping onto a pool on the deciding tick is too late (recordings: 3/3 damaged).
    const stepIn = setup();
    for (let t = 1; t <= 7; t++) stepIn.advanceTick(beside);
    expect(stepIn.getState().playerPosition).toEqual(beside);
    stepIn.advanceTick(pool);
    expect(stepIn.getState().playerPosition).toEqual(pool);
    expect(siphonHits(stepIn).map((h) => h.tick)).toEqual([8]);

    // Starting the tick on a pool is safe, even stepping off it.
    const stepOut = setup();
    for (let t = 1; t <= 7; t++) stepOut.advanceTick(pool);
    expect(stepOut.getState().playerPosition).toEqual(pool);
    stepOut.advanceTick(beside);
    expect(siphonHits(stepOut)).toEqual([]);
  });

  it('absorbs Left Claw hits as healing through real P3 Auto-Heal specials without overhealing past maxHp', () => {
    // Drive P3 into the 4th SPECIAL slot (Left Claw Auto-Heal, seq 7367 with Mage Hand dead).
    const p3HealEngine = makeEngine(
      { olmStartPhase: '3', olmAttacks: true, olmSpecials: true, olmMageHandDead: true },
      [37, 41],
      14,
    );
    p3HealEngine.setEquipment({
      weapon: 22978,
      shield: 12954,
      amulet: 29804,
      body: 30779,
      legs: 30781,
      hands: 22981,
    });
    // Damage Left Claw before Auto-Heal arrives so a real heal can be observed.
    p3HealEngine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    let enteredAutoHeal = false;
    for (let t = 1; t <= 80; t++) {
      p3HealEngine.advanceTick([37, 41]);
      if (olmState(p3HealEngine).leftClaw.autoHealTicks > 0) {
        enteredAutoHeal = true;
        break;
      }
      // Stop damaging once HP is well below maxHp so the claw does not die before Auto-Heal.
      const clawHp = p3HealEngine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp ?? 600;
      if (clawHp <= 450) {
        p3HealEngine.setAttackTarget(null);
      }
    }
    expect(enteredAutoHeal).toBe(true);
    const hpAtAutoHealStart = p3HealEngine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp ?? 0;
    expect(hpAtAutoHealStart).toBeLessThan(600);

    // Attack during Auto-Heal: Left Claw heals instead of taking damage and stays <= maxHp (600).
    p3HealEngine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    let sawHealSplat = false;
    for (let i = 0; i < 12; i++) {
      p3HealEngine.advanceTick([37, 41]);
      if (
        p3HealEngine
          .getLastTickEvents()
          .some(
            (ev) =>
              ev.type === 'hitsplat_spawned' && ev.targetId === OLM_LEFT_CLAW_ACTOR_ID && ev.hitsplatType === 'heal',
          )
      ) {
        sawHealSplat = true;
      }
      const curHp = p3HealEngine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp ?? 0;
      expect(curHp).toBeLessThanOrEqual(600);
    }
    const hpAfterAutoHeal = p3HealEngine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp ?? 0;
    expect(sawHealSplat).toBe(true);
    expect(hpAfterAutoHeal).toBeGreaterThan(hpAtAutoHealStart);
  });

  it('casts a silent P3 Auto-Heal (solo seq 7367) that heals hits from cast + 1 through cast + 16', () => {
    const encounter = new GreatOlmEncounter(14);
    const engine = new SimulationEngine({
      encounter,
      startPos: [37, 41],
      objTypeLoader: createOlmTestObjTypeLoader(),
      mechanics: {
        infiniteHealth: true,
        infiniteStamina: true,
        olmAttacks: true,
        olmSpecials: true,
        olmSide: 'east',
        olmStartPhase: '3',
        olmMageHandDead: true,
      },
      combatSeed: 14,
    });
    let castTick = -1;
    const messages: ChatLine[] = [];
    for (let t = 1; t <= 200 && castTick < 0; t++) {
      engine.advanceTick([37, 41]);
      const claw = olmState(engine).leftClaw;
      if (claw.seqStartTick === t && claw.seqId === OLM_SEQS.leftClaw.autoHealSoloSpec) {
        castTick = t;
        messages.push(...messagesOf(engine.getLastTickEvents()));
      }
    }
    expect(castTick).toBeGreaterThan(0);
    expect(messages).toEqual([]);
    expect(olmState(engine).leftClaw.autoHealTicks).toBe(16);

    const claw = encounter.createNpcs().find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID);
    const resolve = encounter.getEngineRules().resolveTargetHitDamage;
    if (!claw || !resolve) throw new Error('Missing Left Claw or damage hook');
    const hitAt = (tick: number) =>
      resolve({ target: claw, style: 'melee', attackKind: 'melee_stab', damage: 40, accurate: true }, {
        tick,
      } as never).kind;
    expect(hitAt(castTick)).toBe('damage');
    expect(hitAt(castTick + 1)).toBe('heal');
    expect(hitAt(castTick + 16)).toBe('heal');
    expect(hitAt(castTick + 17)).toBe('damage');
  });

  it('pauses the special rotation on SPECIAL steps while the Left Claw is clenched, a clench on the step itself included', () => {
    const run = (clench: boolean) => {
      const encounter = new GreatOlmEncounter(5);
      const engine = new SimulationEngine({
        encounter,
        startPos: [33, 44],
        objTypeLoader: createOlmTestObjTypeLoader(),
        mechanics: { infiniteHealth: true, olmAttacks: true, olmSpecials: true, olmSide: 'east', olmStartPhase: '1' },
        combatSeed: 5,
      });
      const indexAfter = (tick: number) => {
        while (engine.getState().currentTick < tick) engine.advanceTick([33, 44]);
        return olmState(engine).specialIndex;
      };
      // P1 SPECIAL steps fall on ticks 19, 35, 51, 67. A 30-damage hitsplat landing on tick 19
      // clenches on that SPECIAL step (until tick 63).
      expect(indexAfter(18)).toBe(0);
      if (clench) {
        encounter.onPlayerAttackResolved(
          {
            tick: 19,
            sourceId: 'player',
            targetId: OLM_LEFT_CLAW_ACTOR_ID,
            attackType: 'melee',
            baseDamage: 30,
            effectiveDamage: 30,
            hpBefore: 600,
            hpAfter: 570,
          },
          {} as never,
        );
      }
      return [19, 35, 51, 67].map((tick) => {
        const index = indexAfter(tick);
        expect(olmState(engine).leftClaw.state === 'clenched', `tick ${tick}`).toBe(clench && tick < 63);
        return index;
      });
    };
    expect(run(false)).toEqual([1, 2, 0, 1]);
    expect(run(true)).toEqual([0, 0, 0, 1]);
  });

  it('lets debug special triggers spawn hazards without animating a hidden claw', () => {
    const engine = makeEngine({ olmStartPhase: 'head' }, [33, 44], 91);
    engine.advanceTick([33, 44]);
    const before = olmState(engine).leftClaw;
    expect(before.seqId).toBe(OLM_SEQS.leftClaw.hidden);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-lightning' });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
    for (let t = 0; t < 5; t++) {
      engine.advanceTick([33, 44]);
      expect(olmState(engine).leftClaw).toMatchObject({ seqId: before.seqId, seqStartTick: before.seqStartTick });
    }
    expect(olmState(engine).lightningBolts.length).toBeGreaterThan(0);
    expect(olmState(engine).portals).toHaveLength(1);
  });

  it('keeps Prayer Spheres with Specials off, which only removes claw specials, Life Siphon and falling crystals', () => {
    const p1 = makeEngine({ olmAttacks: true, olmSpecials: false }, [33, 44], 77);
    const p1Projectiles = new Set<number>();
    for (let t = 1; t <= 600; t++) {
      p1.advanceTick([33, 44]);
      for (const p of p1
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .flatMap((ev) => ev.projectiles)) {
        p1Projectiles.add(p.spotAnimId);
      }
      expect(olmState(p1).crystalBursts).toEqual([]);
      expect(olmState(p1).lightningBolts).toEqual([]);
      expect(olmState(p1).portals).toEqual([]);
    }
    expect(
      [OLM_SPOTANIMS.magicSphere, OLM_SPOTANIMS.rangeSphere, OLM_SPOTANIMS.meleeSphere].some((id) =>
        p1Projectiles.has(id),
      ),
    ).toBe(true);

    const head = makeEngine({ olmAttacks: true, olmSpecials: false, olmStartPhase: 'head' }, [33, 44], 77);
    const headProjectiles = new Set<number>();
    for (let t = 1; t <= 600; t++) {
      head.advanceTick([33, 44]);
      for (const p of head
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .flatMap((ev) => ev.projectiles)) {
        headProjectiles.add(p.spotAnimId);
      }
    }
    expect(headProjectiles.has(OLM_SPOTANIMS.healSpit)).toBe(false);
    expect(headProjectiles.has(OLM_SPOTANIMS.fallingCrystal)).toBe(false);
    expect(
      [OLM_SPOTANIMS.magicSphere, OLM_SPOTANIMS.rangeSphere, OLM_SPOTANIMS.meleeSphere].some((id) =>
        headProjectiles.has(id),
      ),
    ).toBe(true);
  });

  it('checks and resets fixed 8-tick melee buckets on NULL / SPECIAL steps without clenching across boundaries, and clenches on a check-tick hitsplat', () => {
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

  it('fires only Magic, Ranged, and Prayer Sphere head projectiles in P1 before elemental phases', () => {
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
        const engine = makeEngine(
          { olmAttacks: true, olmSpecials: false, olmStartPhase: phase, infinitePrayer: true },
          [33, 44],
          seed,
        );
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

  it('offers a chip per phase, named by phase because the head is full HP in all of them', () => {
    const presets = buildGreatOlmControls().bossHpPresets ?? [];
    const headHp = presets[0]?.hp ?? 0;
    expect(headHp).toBeGreaterThan(0);
    expect(presets.map(({ label, hp, phase }) => [label, hp, phase])).toEqual([
      ['P1', headHp, '1'],
      ['P2', headHp, '2'],
      ['P3', headHp, '3'],
      ['Head', headHp, 'head'],
      ['Head 50%', Math.floor(headHp / 2), 'head'],
    ]);
  });

  it.each(['Head', 'Head 50%'])('rebuilds the Head Phase on the current wall at the %s chip HP', (label) => {
    const preset = buildGreatOlmControls().bossHpPresets?.find((candidate) => candidate.label === label);
    if (!preset) throw new Error(`No ${label} chip`);
    const engine = makeEngine({ olmSide: 'west', olmAttacks: true }, [33, 44], 7);
    for (let t = 1; t <= 6; t++) engine.advanceTick([33, 44]);
    expect(olmState(engine).phase).toBe(1);
    // The replay path: the recorded action carries the chip's phase.
    engine.applyAction({ type: 'applyBossHpPreset', hp: preset.hp, phase: preset.phase });

    const state = olmState(engine);
    expect(state).toMatchObject({ phase: 'head', side: 'west', transitionTicks: 0, risingTicks: 0 });
    expect(state.leftClaw.state).toBe('defeated');
    expect(state.rightClaw.state).toBe('defeated');
    const npcs = engine.getState().npcs;
    expect(npcs.map((npc) => npc.id)).toEqual([OLM_HEAD_ACTOR_ID]);
    expect(npcs[0].hp).toBe(preset.hp);
    // The Head Phase's crystal waves start with it.
    engine.advanceTick([33, 44]);
    expect(projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.fallingCrystal)).toHaveLength(1);
  });

  it.each([
    ['P1', 1],
    ['P2', 2],
    ['P3', 3],
  ] as const)('jumps to %s from the Head Phase with both claws up on the current wall', (label, phase) => {
    const preset = buildGreatOlmControls().bossHpPresets?.find((candidate) => candidate.label === label);
    if (!preset) throw new Error(`No ${label} chip`);
    const engine = makeEngine({ olmStartPhase: 'head', olmAttacks: true }, [33, 44], 9);
    for (let t = 1; t <= 3; t++) engine.advanceTick([33, 44]);
    engine.applyBossHpPreset(preset.hp, preset.phase);

    const state = olmState(engine);
    expect(state).toMatchObject({ phase, side: 'east', transitionTicks: 0 });
    expect(state.head.state).toBe('active');
    expect(state.leftClaw.state).toBe('active');
    expect(state.rightClaw.state).toBe('active');
    expect(state.fallingCrystals).toEqual([]);
    expect(
      engine
        .getState()
        .npcs.map((npc) => npc.id)
        .sort(),
    ).toEqual([OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID].sort());

    // The phase runs: no more ceiling crystals, and the head attacks again.
    let headAttacks = 0;
    for (let t = 1; t <= 16; t++) {
      engine.advanceTick([33, 44]);
      const events = engine.getLastTickEvents();
      expect(projectilesOf(events, OLM_SPOTANIMS.fallingCrystal)).toEqual([]);
      headAttacks +=
        projectilesOf(events, OLM_SPOTANIMS.magicAuto).length + projectilesOf(events, OLM_SPOTANIMS.rangeAuto).length;
    }
    expect(headAttacks).toBeGreaterThan(0);
  });

  it('treats a preset without a phase as a plain head HP set', () => {
    const engine = makeEngine({ olmStartPhase: 'head' }, [33, 44], 9);
    engine.advanceTick([33, 44]);
    engine.applyBossHpPreset(300);
    expect(olmState(engine).phase).toBe('head');
    expect(engine.getState().npcs.find((npc) => npc.id === OLM_HEAD_ACTOR_ID)?.hp).toBe(300);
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

      // Kill Right Claw first with Tumeken's shadow so Left Claw transitions to solo idle (7363 -> 7365)
      // on Olm's next 2-tick heartbeat >= death + 3 (3 or 4 ticks later).
      engine.setEquipment({ weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 });
      engine.setSelectedAttackStyleIndex(0);
      engine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
      for (let i = 0; i < 300; i++) {
        engine.advanceTick(mageTile);
        if (olmState(engine).rightClaw.state === 'defeated') break;
      }
      expect(olmState(engine).rightClaw.state).toBe('defeated');
      const rightDeathTick = engine.getState().currentTick;
      engine.setAttackTarget(null);
      let gripTick = -1;
      for (let i = 1; i <= 4; i++) {
        engine.advanceTick(mageTile);
        if (olmState(engine).leftClaw.seqId === OLM_SEQS.leftClaw.crippleFromOpen) {
          gripTick = engine.getState().currentTick;
          break;
        }
      }
      expect(gripTick - rightDeathTick).toBeGreaterThanOrEqual(3);
      expect(gripTick - rightDeathTick).toBeLessThanOrEqual(4);

      // Kill Left Claw with Dragon hunter lance: head falls 3–4 ticks later on the 2-tick heartbeat and rises 34 after that.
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
      expect(riseTick - deathTick).toBeGreaterThanOrEqual(37);
      expect(riseTick - deathTick).toBeLessThanOrEqual(38);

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

  it('plays solo Left Claw special sequences when Mage Hand is dead, with the portal cast line and graphic on the cast tick', () => {
    // Solo Left Claw specials play solo seqs (7366, 7368, 7369) when Mage Hand is dead (P1 SPECIALs at ticks 19, 35, 51).
    const soloSpecEngine = makeEngine({ olmAttacks: true, olmSpecials: true, olmMageHandDead: true }, [35, 44], 82);
    const observedClawSpecs: number[] = [];
    const portalCastLines: number[] = [];
    const portalGraphicTicks: number[] = [];
    for (let t = 1; t <= 55; t++) {
      soloSpecEngine.advanceTick([35, 44]);
      const snap = olmState(soloSpecEngine);
      if (
        snap.leftClaw.seqStartTick === t &&
        (snap.leftClaw.seqId === OLM_SEQS.leftClaw.crystalBurstSoloSpec ||
          snap.leftClaw.seqId === OLM_SEQS.leftClaw.lightningSoloSpec ||
          snap.leftClaw.seqId === OLM_SEQS.leftClaw.portalsSoloSpec)
      ) {
        observedClawSpecs.push(snap.leftClaw.seqId);
      }
      const events = soloSpecEngine.getLastTickEvents();
      if (
        messagesOf(events).some(
          (m) => m.text === 'The Great Olm had no one to pair you with! The magical power will enact soon...',
        )
      ) {
        portalCastLines.push(t);
      }
      if (graphicsOf(events, OLM_SPOTANIMS.portalWhite).some((g) => g.target.kind === 'attached')) {
        portalGraphicTicks.push(t);
      }
    }
    expect(observedClawSpecs).toEqual([
      OLM_SEQS.leftClaw.crystalBurstSoloSpec,
      OLM_SEQS.leftClaw.lightningSoloSpec,
      OLM_SEQS.leftClaw.portalsSoloSpec,
    ]);
    expect(portalCastLines).toEqual([51]);
    expect(portalGraphicTicks).toEqual([51, 53, 55]);
  });

  it('falls on the next 2-tick heartbeat 3–4 ticks after the last claw dies, rises 34 later, opens parts at rise + 6 and acts at rise + 10, with heartbeat-aligned crystal waves', () => {
    const mechanics = { olmAttacks: true, olmSpecials: false, olmMageHandDead: true };
    const engine = makeEngine(mechanics, [37, 40], 86);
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
    // P1 acts at ticks 7, 11, 15, ... (3 mod 4); 2-tick heartbeat ticks are odd.
    const expectedFallDelay = (deathTick + 3) % 2 === 1 ? 3 : 4;
    const expectedFallTick = deathTick + expectedFallDelay;
    const expectedFirstSingle = (((expectedFallTick + 6 - 3) % 4) + 4) % 4 === 0;
    expect(olmState(engine).transitionTicks).toBe(expectedFallDelay + 34);
    engine.setAttackTarget(null);
    // Specials off kept the claw still for the kill; transition crystals need them on.
    engine.setMechanicsConfig({
      infiniteHealth: true,
      infiniteStamina: true,
      olmSide: 'east',
      olmStartPhase: '1',
      ...mechanics,
      olmSpecials: true,
    });

    const crystalWaves: [number, number][] = [];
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
    while (engine.getState().currentTick < expectedFallTick + 44) {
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
      const crystals = projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.fallingCrystal);
      if (crystals.length > 0) crystalWaves.push([tick - expectedFallTick, crystals.length]);
    }

    expect(headPresentUntil).toBe(expectedFallTick - 1);
    expect(fallEvents).toEqual([expectedFallTick]);
    expect(riseTick).toBe(expectedFallTick + 34);
    // The rise animation (and its sound) starts the tick after the parts appear.
    expect(riseEvents).toEqual([riseTick + 1]);
    for (const id of [OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID]) {
      expect(engine.getState().npcs.find((n) => n.id === id)?.targetableFromTick).toBe(riseTick + 6);
    }
    // Nothing between the death and the first action of P2, which comes at rise + 10.
    expect(headActions).toEqual([riseTick + 10]);
    // 15 waves, every 2 ticks from fall + 6 through the rise (fall + 34), opening with 1 on 0 mod 4 or 3 on 2 mod 4.
    expect(crystalWaves).toEqual(
      Array.from({ length: 15 }, (_, i) => [6 + 2 * i, (i % 2 === 0) === expectedFirstSingle ? 1 : 3]),
    );
  });

  it.each([
    // P1 clock%4 === 3 (actions at 7, 11, 15, ...).
    // Death at tick 11 -> fall at 15 (0 mod 4) -> fall+6=21 (2 mod 4) -> opens with 3; P2 clock stays 3.
    [11, 15, 3, 3],
    // Death at tick 10 -> fall at 13 (2 mod 4) -> fall+6=19 (0 mod 4) -> opens with 1; P2 clock shifts to 1.
    [10, 13, 1, 1],
  ] as const)('aligns transition fall and opening crystal wave (%i -> %i, %i)', (deathTick, fallTick, open, p2Mod4) => {
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(31),
      startPos: [37, 40],
      objTypeLoader: createOlmTestObjTypeLoader(),
      combatRandom: () => 0.1,
      mechanics: {
        infiniteHealth: true,
        infiniteStamina: true,
        olmAttacks: true,
        olmSpecials: true,
        olmSide: 'east',
        olmStartPhase: '1',
        olmMageHandDead: true,
      },
    });
    const world = Reflect.get(engine, 'worldState') as WorldState;
    engine.setEquipment(LANCE_GEAR);
    engine.setSelectedAttackStyleIndex(0);

    // Lance swings on tick T and lands its 1-tick melee hitsplat on tick T + 1 (Band 3).
    while (engine.getState().currentTick < deathTick - 2) engine.advanceTick([37, 40]);
    world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)!.vitals.hp = 1;
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    while (engine.getState().currentTick < deathTick) engine.advanceTick([37, 40]);
    expect(olmState(engine).transitionTicks).toBe(fallTick - deathTick + 34);
    engine.setAttackTarget(null);

    let firstFallTick = -1;
    let firstWave: [number, number] | null = null;
    let riseTick = -1;
    let firstP2ActionTick = -1;
    const actionSeqs = new Set<number>([
      OLM_SEQS.headNormal.attackMiddle,
      OLM_SEQS.headNormal.attackLeft,
      OLM_SEQS.headNormal.attackRight,
      OLM_SEQS.headNormal.turnMiddleToLeft,
      OLM_SEQS.headNormal.turnMiddleToRight,
    ]);
    while (engine.getState().currentTick < fallTick + 45) {
      engine.advanceTick([37, 40]);
      const tick = engine.getState().currentTick;
      const snap = olmState(engine);
      const events = engine.getLastTickEvents();
      if (firstFallTick < 0 && events.some((ev) => ev.type === OLM_PHASE_ANIM_EVENT && ev.kind === 'fall')) {
        firstFallTick = tick;
      }
      const crystals = projectilesOf(events, OLM_SPOTANIMS.fallingCrystal);
      if (!firstWave && crystals.length > 0) firstWave = [tick, crystals.length];
      if (snap.phase === 2 && riseTick < 0) riseTick = tick;
      if (
        snap.phase === 2 &&
        firstP2ActionTick < 0 &&
        snap.head.seqStartTick === tick &&
        actionSeqs.has(snap.head.seqId)
      ) {
        firstP2ActionTick = tick;
      }
    }
    expect(firstFallTick).toBe(fallTick);
    expect(firstWave).toEqual([fallTick + 6, open]);
    expect(riseTick).toBe(fallTick + 34);
    expect(firstP2ActionTick).toBe(riseTick + 10);
    expect(firstP2ActionTick % 4).toBe(p2Mod4);
  });

  it('shifts remaining specials by +8t without advancing rotation when Left Claw solo grip (7363) lands on SPECIAL or NULL, and does not shift on AUTO or half-beat', () => {
    const soloSpecSeqs = new Set<number>([
      OLM_SEQS.leftClaw.crystalBurstSoloSpec,
      OLM_SEQS.leftClaw.lightningSoloSpec,
      OLM_SEQS.leftClaw.portalsSoloSpec,
    ]);
    const pairedSpecSeqs = new Set<number>([
      OLM_SEQS.leftClaw.crystalBurstSpec,
      OLM_SEQS.leftClaw.lightningSpec,
      OLM_SEQS.leftClaw.portalsSpec,
    ]);

    const runWithRightDeathAt = (deathTick: number, clenchOnTick11 = false) => {
      const encounter = new GreatOlmEncounter(41);
      const engine = new SimulationEngine({
        encounter,
        startPos: [37, 48],
        objTypeLoader: createOlmTestObjTypeLoader(),
        combatRandom: () => 0.1,
        mechanics: {
          infiniteHealth: true,
          infiniteStamina: true,
          olmAttacks: true,
          olmSpecials: true,
          olmSide: 'east',
          olmStartPhase: '1',
        },
      });
      const world = Reflect.get(engine, 'worldState') as WorldState;
      // Stand at [37, 48] (in MIDDLE/LEFT LOS, distance 2 to Right Claw [39, 47]) with Tumeken's shadow (4t hit delay).
      engine.setEquipment({ weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 });
      engine.setSelectedAttackStyleIndex(0);

      let gripTick = -1;
      let gripSeqId = -1;
      const specs: { tick: number; seqId: number; solo: boolean }[] = [];
      const headAutos: number[] = [];
      const headAutoSeqs = new Set<number>([
        OLM_SEQS.headNormal.attackMiddle,
        OLM_SEQS.headNormal.attackLeft,
        OLM_SEQS.headNormal.attackRight,
      ]);

      for (let t = 1; t <= 60; t++) {
        if (clenchOnTick11 && t === 11) {
          encounter.onPlayerAttackResolved(
            {
              tick: 11,
              sourceId: 'player',
              targetId: OLM_LEFT_CLAW_ACTOR_ID,
              attackType: 'melee',
              baseDamage: 30,
              effectiveDamage: 30,
              hpBefore: 600,
              hpAfter: 570,
            },
            {} as never,
          );
        }
        if (t === deathTick - 4) {
          world.getNpc(OLM_RIGHT_CLAW_ACTOR_ID)!.vitals.hp = 1;
          engine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
        }
        engine.advanceTick([37, 48]);
        if (t === deathTick - 4) {
          engine.setAttackTarget(null);
        }
        if (t === deathTick) {
          expect(olmState(engine).rightClaw.state).toBe('defeated');
          if (clenchOnTick11) expect(olmState(engine).leftClaw.state).toBe('clenched');
        }
        const snap = olmState(engine);
        if (snap.leftClaw.seqStartTick === t) {
          if (
            snap.leftClaw.seqId === OLM_SEQS.leftClaw.crippleFromOpen ||
            snap.leftClaw.seqId === OLM_SEQS.leftClaw.crippleFromClench
          ) {
            gripTick = t;
            gripSeqId = snap.leftClaw.seqId;
          }
          if (soloSpecSeqs.has(snap.leftClaw.seqId)) specs.push({ tick: t, seqId: snap.leftClaw.seqId, solo: true });
          if (pairedSpecSeqs.has(snap.leftClaw.seqId)) {
            specs.push({ tick: t, seqId: snap.leftClaw.seqId, solo: false });
          }
        }
        if (snap.head.seqStartTick === t && headAutoSeqs.has(snap.head.seqId)) {
          headAutos.push(t);
        }
      }
      return { gripTick, gripSeqId, specs, headAutos, finalClawState: olmState(engine).leftClaw.state };
    };

    // P1 schedule: AUTO_1=7, NULL=11, AUTO_2=15, SPECIAL=19, AUTO_1=23, NULL=27, AUTO_2=31, SPECIAL=35, ...
    // 1) Right death at 16 -> grip at 19 (SPECIAL): suppresses tick-19 Burst without advancing rotation;
    //    head still autos at 23, then solo Burst fires at 27 (+8t), solo Lightning at 43, solo Portals at 59.
    const onSpecial = runWithRightDeathAt(16);
    expect(onSpecial.gripTick).toBe(19);
    expect(onSpecial.gripSeqId).toBe(OLM_SEQS.leftClaw.crippleFromOpen);
    expect(onSpecial.specs).toEqual([
      { tick: 27, seqId: OLM_SEQS.leftClaw.crystalBurstSoloSpec, solo: true },
      { tick: 43, seqId: OLM_SEQS.leftClaw.lightningSoloSpec, solo: true },
      { tick: 59, seqId: OLM_SEQS.leftClaw.portalsSoloSpec, solo: true },
    ]);
    expect(onSpecial.headAutos).toContain(23);
    expect(onSpecial.headAutos).toContain(31);

    // 2) Right death at 24 -> grip at 27 (NULL): tick-19 paired Burst already fired; NULL/SPECIAL swap,
    //    so tick 35 becomes NULL (no special) and solo Lightning shifts +8t to tick 43, solo Portals at 59.
    const onNull = runWithRightDeathAt(24);
    expect(onNull.gripTick).toBe(27);
    expect(onNull.specs).toEqual([
      { tick: 19, seqId: OLM_SEQS.leftClaw.crystalBurstSpec, solo: false },
      { tick: 43, seqId: OLM_SEQS.leftClaw.lightningSoloSpec, solo: true },
      { tick: 59, seqId: OLM_SEQS.leftClaw.portalsSoloSpec, solo: true },
    ]);
    expect(onNull.headAutos).toContain(31);
    expect(onNull.headAutos).toContain(39);

    // 3) Right death at 20 -> grip at 23 (AUTO_1): NO shift, solo Lightning still fires on tick 35.
    const onAuto = runWithRightDeathAt(20);
    expect(onAuto.gripTick).toBe(23);
    expect(onAuto.specs).toEqual([
      { tick: 19, seqId: OLM_SEQS.leftClaw.crystalBurstSpec, solo: false },
      { tick: 35, seqId: OLM_SEQS.leftClaw.lightningSoloSpec, solo: true },
      { tick: 51, seqId: OLM_SEQS.leftClaw.portalsSoloSpec, solo: true },
    ]);

    // 4) Right death at 18 -> SPECIAL fires paired seq (7356) at 19 BEFORE grip (7363) at 21 (half-beat): NO shift.
    const onHalfBeat = runWithRightDeathAt(18);
    expect(onHalfBeat.gripTick).toBe(21);
    expect(onHalfBeat.specs).toEqual([
      { tick: 19, seqId: OLM_SEQS.leftClaw.crystalBurstSpec, solo: false },
      { tick: 35, seqId: OLM_SEQS.leftClaw.lightningSoloSpec, solo: true },
      { tick: 51, seqId: OLM_SEQS.leftClaw.portalsSoloSpec, solo: true },
    ]);

    // 5) Right death at 24 while Left Claw is clenched -> stays clenched during fall, lifts clench at 27 (NULL)
    //    with crippleFromClench (7364) and shifts the paused Crystal Burst onto tick 43.
    const fromClench = runWithRightDeathAt(24, true);
    expect(fromClench.gripTick).toBe(27);
    expect(fromClench.gripSeqId).toBe(OLM_SEQS.leftClaw.crippleFromClench);
    expect(fromClench.finalClawState).toBe('active');
    expect(fromClench.specs).toEqual([
      { tick: 43, seqId: OLM_SEQS.leftClaw.crystalBurstSoloSpec, solo: true },
      { tick: 59, seqId: OLM_SEQS.leftClaw.lightningSoloSpec, solo: true },
    ]);
  });

  it.each(OLM_BURST_SHOVE_ATTACKS)('keeps the attack target through Crystal Burst ($name)', ({
    attackDueOnShove,
    staysInRange,
    animationId,
    seed,
    landing,
  }) => {
    const start: Coordinate = [37, 40];
    const engine = makeEngine({ olmSpecials: false }, start, seed);
    engine.setEquipment(LANCE_GEAR);
    engine.setSelectedAttackStyleIndex(0);
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    const meleeAttacks = () =>
      engine.getLastTickEvents().filter((event) => isCoreEvent(event, 'attack_started') && event.sourceId === 'player');
    const cast = () => engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });

    if (!attackDueOnShove) cast();
    engine.advanceTick(start);
    expect(meleeAttacks()).toEqual([expect.objectContaining({ tick: 1, targetId: OLM_LEFT_CLAW_ACTOR_ID })]);
    if (attackDueOnShove) cast();
    const shoveTick = attackDueOnShove ? 5 : 4;
    for (let tick = 2; tick < shoveTick; tick++) {
      engine.advanceTick(start);
      expect(meleeAttacks()).toEqual([]);
    }

    engine.advanceTick(start);
    expect(engine.getState()).toMatchObject({
      attackTarget: OLM_LEFT_CLAW_ACTOR_ID,
      playerPushed: true,
      playerPreviousPosition: start,
      playerPosition: landing,
      playerMovementPath: [],
    });
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ tick: shoveTick, type: 'player_pushed', animationId }),
    );
    expect(meleeAttacks()).toEqual([]);

    // Feed the landing tile as the neutral walk target, with no fresh attack click.
    engine.advanceTick(landing);
    expect(engine.getState().playerPushed).toBeUndefined();
    const { playerMovementPath } = engine.getState();
    expect(playerMovementPath).toHaveLength(staysInRange ? 0 : 1);
    expect(meleeAttacks()).toEqual([
      expect.objectContaining({ tick: shoveTick + 1, targetId: OLM_LEFT_CLAW_ACTOR_ID }),
    ]);
  });

  it('discards walk target when Crystal Burst shoves the player so they do not walk back onto the crystal', () => {
    const engine = makeEngine({ olmAttacks: false, olmSpecials: false }, [34, 44], 96);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });

    let walkTarget: [number, number] | null = [34, 44];
    for (let t = 1; t <= 3; t++) {
      engine.advanceTick(walkTarget);
      expect(engine.getState().playerPosition).toEqual([34, 44]);
      expect(engine.didLastTickDiscardWalkTarget()).toBe(false);
    }

    // Tick 4: Band-3 Crystal Burst erupts, shoves off [34, 44], suppresses Band-4 step, and flags discard.
    engine.advanceTick(walkTarget);
    const burstHit = engine.getState().damageHistory.find((h) => h.source === 'OlmCrystalBurst');
    expect(burstHit?.baseDamage).toBeGreaterThanOrEqual(20);
    expect(burstHit?.baseDamage).toBeLessThanOrEqual(40);
    const shovedPos = [...engine.getState().playerPosition];
    expect(shovedPos).not.toEqual([34, 44]);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(true);

    if (engine.didLastTickDiscardWalkTarget()) {
      walkTarget = null;
    }

    // Next tick stays on the shoved tile rather than walking back onto [34, 44].
    engine.advanceTick(walkTarget ?? [...engine.getState().playerPosition]);
    expect(engine.getState().playerPosition).toEqual(shovedPos);
  });

  it('discards walk target when Teleport Portal warps the player so they do not run back to the origin tile', () => {
    const engine = makeEngine({ olmAttacks: false, olmSpecials: false }, [34, 44], 97);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });

    const portalSnap = olmState(engine).portals[0];
    expect(portalSnap).toBeDefined();
    const portalTile: [number, number] = [portalSnap.x, portalSnap.y];
    expect(portalTile).not.toEqual([34, 44]);

    let walkTarget: [number, number] | null = [34, 44];
    for (let t = 1; t <= 7; t++) {
      engine.advanceTick(walkTarget);
      expect(engine.getState().playerPosition).toEqual([34, 44]);
      expect(engine.didLastTickDiscardWalkTarget()).toBe(false);
    }

    // Tick 8: Band-3 portal warps player onto portalTile, keeps Band 4 from walking back, and flags discard.
    engine.advanceTick(walkTarget);
    expect(engine.getState().playerPosition).toEqual(portalTile);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(true);

    if (engine.didLastTickDiscardWalkTarget()) {
      walkTarget = null;
    }

    // Next tick remains at portalTile rather than returning to [34, 44].
    engine.advanceTick(walkTarget ?? [...engine.getState().playerPosition]);
    expect(engine.getState().playerPosition).toEqual(portalTile);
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

function triggeredLightning(seed: number, startPos: Coordinate) {
  const engine = makeEngine({}, startPos, seed);
  engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-lightning' });
  return olmState(engine).lightningBolts;
}

function projectilesOf(events: readonly GameEvent[], spotAnimId: number) {
  return events
    .filter(isEncounterVisualEvent)
    .flatMap((ev) => ev.projectiles)
    .filter((p) => p.spotAnimId === spotAnimId);
}

function graphicsOf(events: readonly GameEvent[], spotAnimId: number) {
  return events
    .filter(isEncounterVisualEvent)
    .flatMap((ev) => ev.graphics)
    .filter((g) => g.spotAnimId === spotAnimId);
}

function tileOf(target: EncounterGraphicTarget): Coordinate {
  if (target.kind !== 'tile') throw new Error(`Expected a tile target, got ${target.kind}`);
  return [...target.position];
}
