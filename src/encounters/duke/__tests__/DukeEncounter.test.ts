import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ELYSIAN_SPIRIT_SHIELD_ID } from '../../../core/combat/elysian';
import { planFirstPartyPlayerAttack } from '../../../core/combat/player/firstPartyPlayerAttack';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { ReplayRecorder } from '../../../core/ReplayRecorder';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { ARDER_MUSCA_POISON_ITEM_ID } from '../../../data/itemIds';
import { DUKE_ASLEEP_NPC_ID, DUKE_NPC_ID, WARDEN_ID, WARDEN_MAX_HP } from '../../../npcs/duke/duke';
import { ObjType } from '../../../rs/config/objtype/ObjType';
import { startAwakeDukeOpening } from '../../../test/helpers/dukeOpening';
import { DUKE_ALWAYS_BILE_KEY, DUKE_AUDIO_EVENT, DUKE_START_PHASE_KEY } from '../../../types/duke';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { PARAM_ATTACK_SPEED } from '../../../types/equipmentStats';
import { createEmptyInventory } from '../../../types/inventory';
import { RESTORABLE_STATS } from '../../../types/playerState';
import { type Coordinate, EventType, PrayerType } from '../../../types/simulation';
import { DUKE_KIND } from '../../catalog';
import { reconstructReplayPrefix } from '../../simulationEngineFactory';
import { SLUG_TO_KIND } from '../../slugs';
import { ORB_LANE, START_TILE, VENTS } from '../arena';
import { DUKE_AWAKE_EYE_LOC_IDS, DUKE_DEAD_EYE_LOC_IDS, DUKE_SPOT_ANIMS } from '../constants';
import { BILE_HP, DUKE_CONTROLS, dukeStartHp, ENRAGE_HP } from '../controls';
import { DukeEncounter } from '../DukeEncounter';
import { DUKE_RENDER_CONFIG } from '../renderConfig';
import { DukeSceneObjectController } from '../sceneObjects';
import {
  DUKE_BILE_CAST_RUN_CAPTURE,
  DUKE_BILE_MELEE_CAPTURES,
  DUKE_BILE_POISON_VARP,
  DUKE_BILE_RECOVERY_CAPTURE,
  DUKE_BILE_REMOVAL_CAPTURE,
} from './fixtures/dukeBileCapture';
import {
  DUKE_BASIC_WINDUP_STEPS,
  DUKE_CONSECUTIVE_BILE_DELAY,
  DUKE_ENRAGE_VOLLEY_CAPTURE,
  DUKE_ENRAGED_BILE_CAPTURE,
  DUKE_ENRAGED_LATE_STEP,
  DUKE_ENRAGED_MAGIC_CAPTURE,
  DUKE_ENRAGED_MAGIC_TO_MELEE_CAPTURE,
  DUKE_FAILED_GAZE_CAPTURE,
  DUKE_GAS_DAMAGE_CAPTURE,
  DUKE_HIT_CUE_CAPTURE,
  DUKE_ORB_ACTIVATION_CAPTURE,
  DUKE_ORB_CONTACT_CAPTURE,
  DUKE_ORB_DAMAGE_CAPTURE,
  DUKE_ORB_WARNING_CAPTURE,
  DUKE_PHASE_VOLLEY_CAPTURES,
  DUKE_POISON_FEED_CAPTURE,
  DUKE_PROTECTED_CHIP_CAPTURE,
  DUKE_SLAM_REENTRIES,
  DUKE_UNPROTECTED_CHIP_CAPTURE,
  DUKE_VENT_DAMAGE_CAPTURE,
  DUKE_VENT_PULSE_CAPTURES,
  DUKE_VENT_TIE_CAPTURE,
  DUKE_WEST_ORB_CAPTURE,
  REGULAR_DUKE_EAST_GAZE_COVER_TILES,
  REGULAR_DUKE_GAZE_COVER_CAPTURE,
  REGULAR_DUKE_LATE_STEPS,
  REGULAR_DUKE_REAR_GAZE_ENTRY_CAPTURE,
} from './fixtures/dukeCombatCapture';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
  vi.restoreAllMocks();
});

function createDukeRun(startPhase = 'opening', infiniteHealth = true, encounterSeed = 71) {
  return new SimulationEngine({
    encounter: new DukeEncounter(encounterSeed),
    mechanics: { [DUKE_START_PHASE_KEY]: startPhase, infiniteHealth },
    combatSeed: 42,
  });
}

function startOpeningAtHp(phase: string, infiniteHealth = true, encounterSeed = 71) {
  const engine = createDukeRun('opening', infiniteHealth, encounterSeed);
  engine.setBossHp(dukeStartHp(phase));
  return engine;
}

function snapshot(engine: SimulationEngine) {
  const state = engine.getState().encounter;
  if (state.kind !== DUKE_KIND) throw new Error(`Unexpected encounter ${state.kind}`);
  return state;
}

function advanceTo(engine: SimulationEngine, tick: number, target: Coordinate = START_TILE): void {
  while (engine.currentTick < tick) {
    const before = engine.currentTick;
    engine.advanceTick(target);
    if (engine.currentTick === before) throw new Error(`Simulation stopped at tick ${before}`);
  }
}

function received(engine: SimulationEngine, source: string): boolean {
  return engine.getState().damageHistory.some((hit) => hit.source === source && hit.targetId === 'player');
}

function audioCues(engine: SimulationEngine) {
  return engine.getLastTickEvents().filter((event) => event.type === DUKE_AUDIO_EVENT);
}

function advanceThroughFlareLaunches(engine: SimulationEngine, endTick: number): number[] {
  const launches: number[] = [];
  for (let tick = engine.currentTick + 1; tick <= endTick; tick++) {
    advanceTo(engine, tick);
    if (audioCues(engine).some((event) => 'cue' in event && event.cue === 'ventLaunch')) launches.push(tick);
  }
  return launches;
}

/** The door-eye LOCs Duke's scene controller draws for the engine's current snapshot. */
function eyeLocIds(engine: SimulationEngine): Set<number | undefined> {
  const tick = engine.currentTick;
  const specs = new DukeSceneObjectController().update({
    state: engine.getState(),
    currentTick: tick,
    interpolatedTick: tick,
    terrainHeights: null,
  });
  return new Set(specs.filter(({ id }) => id.startsWith('duke-door-eye-')).map(({ data }) => data?.locId));
}

function mockCombatRolls(engine: SimulationEngine) {
  return vi.spyOn(engine as unknown as { combatRandom: () => number }, 'combatRandom');
}

/** Off the melee lane Duke picks either basic at random. Pin the pick to test one of them. */
function pinOffRowAttack(engine: SimulationEngine, clip: 'magic' | 'slam'): void {
  (engine['encounter'] as unknown as { offRowRandom: () => number }).offRowRandom = () => (clip === 'slam' ? 0 : 0.999);
}

// HP thresholds and relative timing from https://oldschool.runescape.wiki/w/Duke_Sucellus/Strategies#Awakened_mode
// See the timing ledger and practice setup in docs/encounters/duke-facts-spec.md.
describe('Awakened Duke', () => {
  it('spawns the sleeping cache NPC and leaves its hazards inactive while the player waits', () => {
    const engine = createDukeRun();
    const [boss] = engine.getState().npcs;
    expect(boss.npcTypeId).toBe(DUKE_ASLEEP_NPC_ID);
    expect(DUKE_RENDER_CONFIG.primaryNpc?.npcTypeId).toBe(DUKE_NPC_ID);
    advanceTo(engine, 20);
    expect(engine.getState().npcs[0].npcTypeId).toBe(DUKE_ASLEEP_NPC_ID);
    expect(snapshot(engine).visuals).toEqual({ hazards: [], orbTile: null });
  });

  // Cache 2772, map square (47, 100). The floor at y=52 and 53 blocks access under Duke.
  it('keeps sleeping Duke on the map and rejects attack and manual-cast inputs', () => {
    const engine = createDukeRun();
    const front: Coordinate = [31, 51];
    const underDuke: Coordinate = [31, 52];
    advanceTo(engine, 2, underDuke);
    expect(engine.getState().playerPosition).toEqual(front);
    expect(engine.getState().npcs[0].npcTypeId).toBe(12167);
    expect(engine.acceptsEncounterInput({ kind: 'npcInteraction', targetId: WARDEN_ID })).toBe(true);
    const inventory = createEmptyInventory();
    inventory[0] = { id: 556 }; // Air rune
    inventory[1] = { id: 558 }; // Mind rune
    engine.setInventory(inventory);
    engine.setCombatSupplies({ ...createEmptyCombatSupplies(), spellbook: 'standard' });

    for (const action of [
      { type: 'attackTarget', targetId: WARDEN_ID },
      { type: 'manualCast', spellName: 'Wind Strike', targetId: WARDEN_ID },
    ] as const) {
      engine.applyAction(action);
      engine.advanceTick(underDuke);
      expect(engine.getAttackTarget()).toBeNull();
      expect(engine.getLastTickEvents()).not.toContainEqual(expect.objectContaining({ type: 'attack_started' }));
      expect(engine.getLastTickEvents()).not.toContainEqual(expect.objectContaining({ type: 'spell_cast' }));
    }
    advanceTo(engine, 12, underDuke);
    expect(engine.getState().playerPosition).toEqual(front);
    expect(engine.getState().npcs[0]).toMatchObject({
      npcTypeId: 12167,
      hp: 1697,
      healthBarVitals: { hp: 0, maxHp: 370 },
    });
    expect(engine.getState().damageHistory).toHaveLength(0);
    expect(snapshot(engine).state.poisonToleranceFilled).toBe(0);
    expect(snapshot(engine).visuals.pose).toBeUndefined();
  });

  it('uses the Awakened formula stats before and after the NPC wakes', () => {
    const engine = createDukeRun();
    const duke = engine['worldState'].getNpc(WARDEN_ID)!;
    const expected = {
      levels: { attack: 435, strength: 500, defence: 316, magic: 465, ranged: 0 },
      offensive: { atk: 200, str: 38, magic: 150, magicStr: 32, ranged: 0, rangedStr: 0 },
      defensive: {
        stab: 255,
        slash: 65,
        crush: 190,
        magic: 440,
        rangedLight: 320,
        rangedStandard: 320,
        rangedHeavy: 320,
      },
      attributes: ['demon'],
      demonbaneVulnerability: 0.7,
    };
    expect(duke.formulaStats).toMatchObject(expected);

    startAwakeDukeOpening(engine);
    advanceTo(engine, 6);
    expect(duke.npcTypeId).toBe(DUKE_NPC_ID);
    expect(duke.formulaStats).toMatchObject(expected);
  });

  // The shatter rolls on impact; the bolt rolls on its windup.
  it.each([
    {
      source: 'Slam',
      tile: [31, 51] as Coordinate,
      rollTick: 8,
      impactTick: 8,
      levels: { strength: 300 },
      bonuses: { str: 0 },
    },
    {
      source: 'Magic bolt',
      tile: START_TILE,
      rollTick: 6,
      impactTick: 10,
      levels: { magic: 300 },
      bonuses: { magicStr: 0 },
    },
  ])('uses the actor’s offensive stats for the $source damage cap', ({
    source,
    tile,
    rollTick,
    impactTick,
    levels,
    bonuses,
  }) => {
    const engine = createDukeRun();
    pinOffRowAttack(engine, 'magic');
    startAwakeDukeOpening(engine);
    advanceTo(engine, rollTick - 1, tile);
    const duke = engine['worldState'].getNpc(WARDEN_ID)!;
    const stats = duke.formulaStats!;
    duke.formulaStats = {
      ...stats,
      levels: { ...stats.levels, ...levels },
      offensive: { ...stats.offensive, ...bonuses },
    };

    const roll = mockCombatRolls(engine).mockReturnValue(0.999);
    if (source === 'Magic bolt') roll.mockReturnValueOnce(0);
    try {
      engine.advanceTick(tile);
    } finally {
      roll.mockRestore();
    }
    advanceTo(engine, impactTick, tile);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ source, tick: impactTick, baseDamage: 31, effectiveDamage: 31 }),
    );
  });

  it('deals Emberlight special attack damage without lowering Duke’s stats', () => {
    const engine = createDukeRun('vents');
    const front: Coordinate = [31, 51];
    engine.setEquipment({ weapon: 29589 }); // Emberlight
    advanceTo(engine, 1, front);
    const duke = engine['worldState'].getNpc(WARDEN_ID)!;
    const hpBeforeAttack = duke.vitals.hp;

    engine.applyAction({ type: 'specialAttackToggle' });
    engine.applyAction({ type: 'attackTarget', targetId: WARDEN_ID });
    const roll = mockCombatRolls(engine).mockReturnValueOnce(0).mockReturnValue(0.5);
    try {
      advanceTo(engine, 3, front);
    } finally {
      roll.mockRestore();
    }

    expect(duke.vitals.hp).toBeLessThan(hpBeforeAttack);
    expect(engine.getState().specialAttack.energy).toBe(50);
    expect(duke.debuffs ?? {}).toEqual({});
  });

  // Duke blocks stat drains, so Division's damaging first hit leaves his Defence where it was and the
  // second hit rolls against his full 316, not the 258 a drain of floor(465 / 8) would leave.
  it("rolls Division's second hit at Duke's full Defence", () => {
    const engine = createDukeRun();
    engine.setEquipment({ weapon: 28922 }); // Tonalztics of Ralos
    const player = engine['worldState'].getPlayer()!;
    const duke = engine['worldState'].getNpc(WARDEN_ID)!;
    const plan = planFirstPartyPlayerAttack({
      player,
      target: duke,
      formulaStyle: 'ranged',
      resources: { kind: 'none', source: 'none' },
      attackSpeedTicks: 7,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: true,
      standardAccuracyMode: 'single_roll',
    });
    if (plan?.kind !== 'ready') throw new Error('Expected a ready Division plan');
    const second = plan.hits[1]?.accuracy;
    if (second?.kind !== 'rollByDrainingPriorCount') throw new Error('Expected a drain-dependent second roll');

    expect(second.chances[1]).toBe(second.chances[0]);
  });

  // As on all 299 awake ticks with a Duke splat in the server dumps (DUKE_HIT_CUE_CAPTURE).
  it.each([
    { splats: 'three zeros', firstRoll: 0.999, laterRolls: 0.999, landed: [false, false, false] },
    { splats: 'a zero and two hits', firstRoll: 0.999, laterRolls: 0, landed: [false, true, true] },
    { splats: 'three hits', firstRoll: 0, laterRolls: 0, landed: [true, true, true] },
  ])('plays one Duke hit cue for a Scythe swing of $splats', ({ firstRoll, laterRolls, landed }) => {
    const engine = createDukeRun();
    engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
    const random = mockCombatRolls(engine).mockReturnValueOnce(firstRoll).mockReturnValue(laterRolls);
    try {
      startAwakeDukeOpening(engine);
      advanceTo(engine, 2, [31, 51]);
      const hits = engine.getState().damageHistory.filter(({ targetId }) => targetId === WARDEN_ID);
      expect(hits.map(({ effectiveDamage }) => effectiveDamage > 0)).toEqual(landed);
      expect(audioCues(engine).filter((event) => 'cue' in event && event.cue === 'dukeHit')).toHaveLength(
        DUKE_HIT_CUE_CAPTURE.cues,
      );
    } finally {
      random.mockRestore();
    }
  });

  it('feeds three doses and lands the second swing of a six-tick opener without taking the first slam', () => {
    const engine = createDukeRun('opening', false);
    const openingWeapon = 11806;
    const secondWeapon = 29589;
    engine.setObjTypeLoader({
      load: (id) => {
        const item = new ObjType(id, {
          name: 'test',
          game: 'oldschool',
          environment: 'test',
          revision: 242,
          timestamp: '',
          size: 0,
        });
        item.params = new Map([[PARAM_ATTACK_SPEED, id === openingWeapon ? 6 : 4]]);
        return item;
      },
      getCount: () => 2,
      clearCache: () => {},
    });
    engine.setEquipment({ weapon: openingWeapon });
    const frontTile: Coordinate = [28, 51];
    const coverTile: Coordinate = [27, 51];
    const feed = { type: 'npcInteraction', targetId: WARDEN_ID } as const;
    const input = { kind: 'npcInteraction', targetId: WARDEN_ID } as const;
    const inventory = createEmptyInventory();
    inventory[0] = { id: ARDER_MUSCA_POISON_ITEM_ID };
    engine.setInventory(inventory);

    advanceTo(engine, 2, frontTile);
    expect(engine.acceptsEncounterInput(input)).toBe(true);
    for (const [index, { progress, splat }] of DUKE_POISON_FEED_CAPTURE.entries()) {
      engine.applyAction(feed);
      engine.applyAction(feed); // Repeated same-tick clicks make one feed.
      advanceTo(engine, 3 + index, frontTile);
      expect(engine.getState().inventory[0]).toEqual({ id: ARDER_MUSCA_POISON_ITEM_ID });
      expect(snapshot(engine).state.poisonToleranceFilled).toBe(progress);
      expect(engine.getState().npcs[0]).toMatchObject({
        hp: 1697,
        npcTypeId: 12167,
        healthBarVitals: { hp: progress, maxHp: 370 },
      });
      expect(engine.getLastTickEvents().filter(({ type }) => type === 'hitsplat_spawned')).toMatchObject([
        { targetId: WARDEN_ID, amount: splat, hitsplatType: 'poison' },
      ]);
      expect(engine.getState().npcs[0].attackTimer).toBeUndefined();
      expect(snapshot(engine).visuals.pose).toBeUndefined();
    }

    // The regular capture starts sequence 10179 one tick after the final dose,
    // then 10176 five ticks after that (105–106–111, 211–212–217, 337–338–343).
    engine.applyAction(feed);
    advanceTo(engine, 6, frontTile);
    expect(engine.getState().npcs[0]).toMatchObject({
      npcTypeId: 12191,
      hp: 1697,
      maxHp: 1697,
      alwaysShowHealthBar: true,
      attackTimer: { nextAttackTick: 11, attackSpeed: 5 },
    });
    expect(engine.getState().npcs[0].healthBarVitals).toBeUndefined();
    expect(engine.getState().inventory[0]).toEqual({ id: ARDER_MUSCA_POISON_ITEM_ID });
    expect(engine.acceptsEncounterInput(input)).toBe(false);
    expect(snapshot(engine).visuals.pose).toEqual({ clip: 'wake', startTick: 6 });
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'wake', tick: 6 }));
    expect(audioCues(engine)).not.toContainEqual(expect.objectContaining({ cue: 'feed' }));

    engine.applyAction({ type: 'attackTarget', targetId: WARDEN_ID });
    advanceTo(engine, 7, frontTile);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'attack_started', weaponId: openingWeapon, tick: 7 }),
    );
    engine.setEquipment({ weapon: secondWeapon });
    engine.applyAction({ type: 'attackTarget', targetId: null });
    advanceTo(engine, 10, coverTile);
    expect(snapshot(engine).visuals.hazards).toHaveLength(0);
    advanceTo(engine, 11, coverTile);
    expect(snapshot(engine).visuals.pose).toEqual({ clip: 'slam', startTick: 11 });
    expect(engine.getState().npcs[0].attackTimer).toEqual({ nextAttackTick: 16, attackSpeed: 5 });
    expect(engine.getState().damageHistory).toContainEqual(expect.objectContaining({ source: 'Icicles', tick: 11 }));

    advanceTo(engine, 12, coverTile);
    engine.applyAction({ type: 'attackTarget', targetId: WARDEN_ID });
    advanceTo(engine, 13, coverTile);
    expect(engine.getState().playerPosition).toEqual(frontTile);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'attack_started', weaponId: secondWeapon, tick: 13 }),
    );
    expect(received(engine, 'Slam')).toBe(false);
  });

  it('walks to Duke to feed and reports a missing poison stack', () => {
    const engine = createDukeRun();
    const inventory = createEmptyInventory();
    inventory[5] = { id: ARDER_MUSCA_POISON_ITEM_ID };
    engine.setInventory(inventory);
    const farTile: Coordinate = [31, 45];
    advanceTo(engine, 3, farTile);
    const feed = { type: 'npcInteraction', targetId: WARDEN_ID } as const;

    engine.applyAction(feed);
    advanceTo(engine, 4, farTile);
    expect(engine.getState().playerPosition).toEqual([31, 47]);
    expect(engine.getState().inventory[5]).toEqual({ id: ARDER_MUSCA_POISON_ITEM_ID });
    advanceTo(engine, 6, farTile);
    expect(engine.getState().playerPosition).toEqual([31, 51]);
    expect(engine.getState().inventory[5]).toEqual({ id: ARDER_MUSCA_POISON_ITEM_ID });
    expect(snapshot(engine).state.poisonToleranceFilled).toBe(125);
    expect(engine.getAttackTarget()).toBeNull();

    engine.setInventory(createEmptyInventory());
    engine.applyAction(feed);
    advanceTo(engine, 7, [31, 51]);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'game_message',
        segments: [{ text: 'You need Arder-musca poison to feed Duke.' }],
      }),
    );
    advanceTo(engine, 13, [31, 51]);
    expect(snapshot(engine).state.poisonToleranceFilled).toBe(125);
    expect(snapshot(engine).visuals.hazards).toHaveLength(0);
  });

  it.each([
    ['opening', 1697],
    ['vents', 1289],
    ['bile', 1103],
    ['orbs', 560],
    ['enrage', 440],
    ['stale', 1697],
  ])('opens the %s checkpoint at %d / 1697 HP', (phase, hp) => {
    expect(SLUG_TO_KIND.get('awakened-duke')).toBe(DUKE_KIND);
    const engine = createDukeRun(phase);
    expect(engine.getState().npcs[0]).toMatchObject({
      id: WARDEN_ID,
      hp,
      maxHp: WARDEN_MAX_HP,
      role: 'boss',
      npcTypeId: hp === WARDEN_MAX_HP ? DUKE_ASLEEP_NPC_ID : DUKE_NPC_ID,
    });
    expect(snapshot(engine).state.enraged).toBe(phase === 'enrage');
  });

  it('applies a checkpoint change before tick one and opens a clean retry', () => {
    const engine = createDukeRun();
    engine.setMechanicsConfig({ [DUKE_START_PHASE_KEY]: 'enrage' });
    expect(engine.getState().npcs[0].hp).toBe(440);
    advanceTo(engine, 3);
    expect(snapshot(engine).visuals.orbTile).not.toBeNull();
    engine.reset();
    expect(engine.getState().npcs[0].hp).toBe(440);
    expect(engine.getState().npcs[0].npcTypeId).toBe(DUKE_NPC_ID);
    // The retry opens clean but for the first orb's warning, which plays from the phase start.
    const { orbWarnings, ...visuals } = snapshot(engine).visuals;
    expect(visuals).toEqual({ hazards: [], orbTile: null });
    expect(orbWarnings).toHaveLength(1);
    expect(orbWarnings?.[0]?.tick).toBe(0);
    expect([
      [ORB_LANE.west, ORB_LANE.y],
      [ORB_LANE.east, ORB_LANE.y],
    ]).toContainEqual(orbWarnings?.[0]?.tile);
  });

  it('jumps to each HP breakpoint in the current attempt', () => {
    const engine = createDukeRun();
    startAwakeDukeOpening(engine);
    advanceTo(engine, 6);
    for (const preset of DUKE_CONTROLS.bossHpPresets ?? []) {
      engine.applyAction({ type: 'applyBossHpPreset', hp: preset.hp });
      expect(engine.currentTick).toBe(6);
      expect(engine.getState().npcs[0]).toMatchObject({ hp: preset.hp, npcTypeId: DUKE_NPC_ID });
    }
    expect(snapshot(engine).state.enraged).toBe(true);
    expect(advanceThroughFlareLaunches(engine, 29)).toEqual([22, 25, 27, 29]);
  });

  it.each(
    DUKE_PHASE_VOLLEY_CAPTURES.flatMap((capture) => [
      { ...capture, entry: 'Start at' },
      { ...capture, entry: 'Jump to phase' },
    ]),
  )('opens $label on its captured volley rotation via $entry', (capture) => {
    const { phase, hp, label, entry, flareTicks, nextVolleyTick, bileTick } = capture;
    const engine = createDukeRun(entry === 'Start at' ? phase : 'opening', true, bileTick === null ? 28 : 71);
    if (entry === 'Jump to phase') {
      const preset = DUKE_CONTROLS.bossHpPresets?.find((preset) => preset.label === label);
      expect(preset?.hp).toBe(hp);
      engine.applyAction({ type: 'applyBossHpPreset', hp });
    }
    expect(engine.getState().npcs[0]).toMatchObject({ hp, npcTypeId: DUKE_NPC_ID });
    expect(engine.acceptsEncounterInput({ kind: 'npcInteraction', targetId: WARDEN_ID })).toBe(false);

    advanceTo(engine, 2);
    expect(snapshot(engine).visuals.orbTile).toBeNull();
    advanceTo(engine, 3);
    expect(snapshot(engine).visuals.orbTile !== null).toBe(phase === 'orbs');
    advanceTo(engine, 4);
    expect(snapshot(engine).visuals.pose).toBeUndefined();

    const relativeTick = (tick: number) => tick - flareTicks[0] + 5;
    expect(advanceThroughFlareLaunches(engine, relativeTick(flareTicks[3]))).toEqual(flareTicks.map(relativeTick));
    advanceTo(engine, relativeTick(flareTicks[3]) + 4);
    if (bileTick !== null) {
      expect(snapshot(engine).visuals.pose).toMatchObject({ clip: 'bile', startTick: relativeTick(bileTick) });
    } else {
      expect(snapshot(engine).state.bileTicksRemaining).toBe(0);
    }
    expect(advanceThroughFlareLaunches(engine, relativeTick(nextVolleyTick))).toEqual([relativeTick(nextVolleyTick)]);
  });

  it('jumps from sleeping Duke into the four-tick enrage rotation without an opener', () => {
    const engine = createDukeRun();
    const preset = DUKE_CONTROLS.bossHpPresets?.find(({ label }) => label === 'Enrage');
    expect(preset?.hp).toBe(440);
    const inventory = createEmptyInventory();
    inventory[0] = { id: ARDER_MUSCA_POISON_ITEM_ID };
    engine.setInventory(inventory);
    engine.applyAction({ type: 'applyBossHpPreset', hp: preset!.hp });
    expect(engine.getState().npcs[0]).toMatchObject({ hp: 440, npcTypeId: DUKE_NPC_ID });
    expect(engine.acceptsEncounterInput({ kind: 'npcInteraction', targetId: WARDEN_ID })).toBe(false);

    const { basicTicks, flareTicks } = DUKE_ENRAGE_VOLLEY_CAPTURE;
    const cadence = basicTicks[1] - basicTicks[0];
    const relativeTick = (tick: number) => tick - basicTicks[0] + cadence;
    const cover: Coordinate = [27, 51];
    advanceTo(engine, 1, cover);
    expect(engine.getLastTickEvents()).not.toContainEqual(
      expect.objectContaining({ segments: [{ text: 'Feed Duke three Arder-musca poisons to wake him.' }] }),
    );
    advanceTo(engine, cadence - 1, cover);
    expect(snapshot(engine).visuals.pose).toBeUndefined();
    expect(snapshot(engine).visuals.orbTile).not.toBeNull();
    for (const recordedTick of basicTicks) {
      const tick = relativeTick(recordedTick);
      advanceTo(engine, tick, cover);
      expect(snapshot(engine).visuals.pose).toEqual({ clip: 'slam', startTick: tick });
    }
    expect(advanceThroughFlareLaunches(engine, relativeTick(flareTicks[3]))).toEqual(flareTicks.map(relativeTick));
    expect(engine.getState().inventory[0]).toEqual(inventory[0]);
  });

  it('replaces the queued enrage attack when jumping to Opening before the first windup', () => {
    const engine = createDukeRun();
    const cover: Coordinate = [27, 51];
    engine.applyAction({ type: 'applyBossHpPreset', hp: 440 });
    advanceTo(engine, 1, cover);
    engine.applyAction({ type: 'applyBossHpPreset', hp: 1697 });
    advanceTo(engine, 5, cover);
    expect(snapshot(engine).visuals).toEqual({ hazards: [], orbTile: null });
    advanceTo(engine, 6, cover);
    expect(snapshot(engine).visuals.pose).toEqual({ clip: 'slam', startTick: 6 });
  });

  it.each([undefined, -1, 2.5, 0x100000000])('refuses replay takeover with invalid Duke seed %s', (dukeSeed) => {
    const engine = createDukeRun('enrage');
    const recorder = new ReplayRecorder();
    const config = engine.getRunConfig();
    recorder.startRun(config);
    recorder.recordFrame(0, START_TILE, engine.getState(), []);
    const invalid = { ...config, encounter: { kind: 'duke', seeds: dukeSeed === undefined ? {} : { dukeSeed } } };
    const frames = recorder.getReconstructionFrames();

    expect(reconstructReplayPrefix(config, frames, 0, null)).not.toBeNull();
    expect(reconstructReplayPrefix(invalid, frames, 0, null)).toBeNull();
  });

  it('clears the current volley and starts a single-flare cycle when jumping back to Opening', () => {
    const engine = startOpeningAtHp('orbs');
    startAwakeDukeOpening(engine);
    advanceTo(engine, 61);
    expect(snapshot(engine).visuals.hazards.filter(({ kind }) => kind === 'vent')).toHaveLength(4);
    expect(snapshot(engine).visuals.orbTile).not.toBeNull();

    engine.applyAction({ type: 'applyBossHpPreset', hp: 1697 });
    expect(snapshot(engine).visuals).toEqual({ hazards: [], orbTile: null });
    expect(advanceThroughFlareLaunches(engine, 116)).toEqual([112]);
  });

  it.each([
    { hp: 1697, chipTicks: [6, 11, 16], slamTicks: [8, 13, 18] },
    { hp: 440, chipTicks: [6, 10, 14], slamTicks: [8, 12, 16] },
  ])('lands chip two ticks before each slam at $hp HP', ({ hp, chipTicks, slamTicks }) => {
    const engine = createDukeRun();
    engine.setBossHp(hp);
    startAwakeDukeOpening(engine);
    advanceTo(engine, slamTicks[2], [31, 51]);

    const history = engine.getState().damageHistory;
    expect(history.filter(({ source }) => source === 'Icicles').map(({ tick }) => tick)).toEqual(chipTicks);
    expect(history.filter(({ source }) => source === 'Slam').map(({ tick }) => tick)).toEqual(slamTicks);
  });

  it.each(DUKE_SLAM_REENTRIES)('matches the capture step-back and re-entry at tick $windupTick', ({
    beforeWindup,
    cover,
    reentry,
  }) => {
    const engine = createDukeRun('opening', false);
    startAwakeDukeOpening(engine);
    advanceTo(engine, 5, beforeWindup);
    advanceTo(engine, 6, cover);
    expect(engine.getState().playerPosition).toEqual(cover);
    expect(snapshot(engine).visuals.hazards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'spikes', impactTick: 6 }),
        expect.objectContaining({ kind: 'slam', impactTick: 8 }),
      ]),
    );
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'slamWindup', tick: 6 }));
    expect(engine.getState().damageHistory).toContainEqual(expect.objectContaining({ source: 'Icicles', tick: 6 }));

    advanceTo(engine, 7, cover);
    engine.applyAction({ type: 'attackTarget', targetId: WARDEN_ID });
    advanceTo(engine, 8, reentry);
    expect(engine.getState().playerPosition).toEqual(reentry);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'attack_started', sourceId: 'player', targetId: WARDEN_ID, tick: 8 }),
    );
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'slam', tick: 8 }));
    advanceTo(engine, 9, reentry);
    expect(received(engine, 'Slam')).toBe(false);
    expect(snapshot(engine).state.perfectKillEligible).toBe(true);

    engine.setBossHp(0);
    advanceTo(engine, 11);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'game_message', segments: [{ text: 'Perfect kill.' }] }),
    );
  });

  it.each([
    { prayer: null, roll: 0.999, base: 81, damage: 81 },
    { prayer: PrayerType.ProtectMelee, roll: 0.999, base: 81, damage: 60 },
    { prayer: null, roll: 0.25, base: 20, damage: 20 },
    { prayer: PrayerType.ProtectMagic, roll: 0.25, base: 20, damage: 20 },
    { prayer: PrayerType.ProtectMelee, roll: 0.25, base: 20, damage: 15 },
  ])('deals $damage slam damage for a base roll of $base with $prayer at impact', ({ prayer, roll, base, damage }) => {
    const engine = createDukeRun('opening', false);
    const front: Coordinate = [31, 51];
    startAwakeDukeOpening(engine);
    advanceTo(engine, 7, front);
    if (prayer) engine.queueProtectionPrayer(prayer);
    const random = mockCombatRolls(engine).mockReturnValue(roll);
    try {
      advanceTo(engine, 8, front);
    } finally {
      random.mockRestore();
    }
    expect(snapshot(engine).state.perfectKillEligible).toBe(false);
    advanceTo(engine, 10, START_TILE);
    expect(engine.getState().damageHistory.filter(({ source }) => source === 'Slam')).toEqual([
      expect.objectContaining({ tick: 8, baseDamage: base, effectiveDamage: damage, activePrayer: prayer }),
    ]);
  });

  it.each([
    { bait: [31, 51] as Coordinate, front: [32, 51] as Coordinate },
    { bait: [27, 51] as Coordinate, front: [28, 51] as Coordinate },
  ])('hits the front row at impact when baited from $bait', ({ bait, front }) => {
    const engine = createDukeRun('opening', false);
    startAwakeDukeOpening(engine);
    advanceTo(engine, 6, bait);
    advanceTo(engine, 7, front);
    expect(engine.getState().playerPosition).toEqual(front);
    advanceTo(engine, 8, front);
    expect(engine.getState().damageHistory).toContainEqual(expect.objectContaining({ source: 'Slam', tick: 8 }));
  });

  it.each(DUKE_BASIC_WINDUP_STEPS)('selects $clip before movement on capture tick $windupTick', ({
    phase,
    beforeMove,
    afterMove,
    clip,
  }) => {
    const engine = startOpeningAtHp(phase, false);
    // With magic pinned off the lane, either tile would select a different clip from the other.
    pinOffRowAttack(engine, 'magic');
    startAwakeDukeOpening(engine);
    advanceTo(engine, 5, beforeMove);
    expect(engine.getState().playerPosition).toEqual(beforeMove);
    advanceTo(engine, 6, afterMove);
    expect(engine.getState().playerPosition).toEqual(afterMove);
    expect(snapshot(engine).visuals.pose).toEqual({ clip, startTick: 6 });
    expect(received(engine, 'Icicles')).toBe(clip === 'slam');

    advanceTo(engine, 9, afterMove);
    expect(received(engine, 'Slam')).toBe(false);
    expect(received(engine, 'Magic bolt')).toBe(false);
  });

  it.each([
    { prayer: null, accuracyRoll: 0, damageRoll: 0.999, expected: 16 },
    { prayer: PrayerType.ProtectMagic, accuracyRoll: 0, damageRoll: 0.8, expected: DUKE_UNPROTECTED_CHIP_CAPTURE },
    { prayer: PrayerType.ProtectMelee, accuracyRoll: 0, damageRoll: 0.8, expected: 6 },
    { prayer: PrayerType.ProtectMelee, accuracyRoll: 0, damageRoll: 0.999, expected: DUKE_PROTECTED_CHIP_CAPTURE },
    { prayer: PrayerType.ProtectMelee, accuracyRoll: 0.999, damageRoll: 0.999, expected: 0 },
  ])('rolls icicle accuracy and can deal $expected chip damage with $prayer', ({
    prayer,
    accuracyRoll,
    damageRoll,
    expected,
  }) => {
    const engine = createDukeRun('opening', false);
    startAwakeDukeOpening(engine);
    advanceTo(engine, 5, [31, 51]);
    if (prayer) engine.queueProtectionPrayer(prayer);
    const random = mockCombatRolls(engine).mockReturnValueOnce(accuracyRoll).mockReturnValueOnce(damageRoll);
    try {
      advanceTo(engine, 6, START_TILE);
      expect(engine.getState().damageHistory).toContainEqual(
        expect.objectContaining({ source: 'Icicles', tick: 6, effectiveDamage: expected }),
      );
      expect(snapshot(engine).state.perfectKillEligible).toBe(true);
    } finally {
      random.mockRestore();
    }
  });

  it.each<Coordinate>([
    [27, 51],
    [35, 51],
  ])('still triggers melee but only takes icicle chip behind the pillar at (%i, %i)', (x, y) => {
    const engine = createDukeRun('opening', false);
    const cover: Coordinate = [x, y];
    startAwakeDukeOpening(engine);
    advanceTo(engine, 6, cover);
    const slam = snapshot(engine).visuals.hazards.find(({ kind }) => kind === 'slam');
    expect(slam?.impactTick).toBe(8);
    expect(slam?.tiles).not.toContainEqual(cover);

    advanceTo(engine, 8, cover);
    expect(engine.getState().playerPosition).toEqual(cover);
    expect(received(engine, 'Icicles')).toBe(true);
    expect(received(engine, 'Slam')).toBe(false);
  });

  it.each([
    ...REGULAR_DUKE_LATE_STEPS.map((step) => ({ ...step, phase: 'opening' })),
    { ...DUKE_ENRAGED_LATE_STEP, phase: 'enrage' },
  ])('matches the $phase capture slam at tick $hitTick before a late step from $front to $step', ({
    phase,
    windupTick,
    hitTick,
    front,
    step,
  }) => {
    const engine = startOpeningAtHp(phase, false);
    startAwakeDukeOpening(engine);
    const simWindup = 6;
    const simHit = simWindup + hitTick - windupTick;
    engine.queueProtectionPrayer(PrayerType.ProtectMelee);
    advanceTo(engine, simHit - 1, front);
    expect(engine.getState().playerPosition).toEqual(front);
    expect(received(engine, 'Slam')).toBe(false);

    const random = mockCombatRolls(engine).mockReturnValueOnce(0.5);
    try {
      advanceTo(engine, simHit, step);
      expect(engine.getState().playerPosition).toEqual(step);
      expect(engine.getState().damageHistory).toContainEqual(
        expect.objectContaining({ source: 'Slam', tick: simHit, activePrayer: PrayerType.ProtectMelee }),
      );
    } finally {
      random.mockRestore();
    }
  });

  it('uses the captured magic animation and arrival timing during enrage', () => {
    const { windupTick, nextWindupTick, arrivalCycle } = DUKE_ENRAGED_MAGIC_CAPTURE;
    const engine = startOpeningAtHp('enrage');
    pinOffRowAttack(engine, 'magic');
    startAwakeDukeOpening(engine);
    const simWindup = 6;
    const arrivalTick = simWindup + arrivalCycle / 30;
    const nextAttackTick = simWindup + nextWindupTick - windupTick;
    const outsideMelee: Coordinate = [31, 46];
    advanceTo(engine, simWindup - 1, outsideMelee);
    const random = mockCombatRolls(engine).mockReturnValueOnce(0).mockReturnValueOnce(0.5);
    try {
      advanceTo(engine, simWindup, outsideMelee);
      expect(snapshot(engine).visuals.pose).toEqual({ clip: 'magic', startTick: simWindup });
      expect(snapshot(engine).visuals.hazards).toContainEqual(
        expect.objectContaining({ kind: 'magic', windupTick: simWindup, impactTick: arrivalTick }),
      );
      expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'magicLaunch', tick: simWindup }));
      advanceTo(engine, arrivalTick - 1, outsideMelee);
      expect(received(engine, 'Magic bolt')).toBe(false);

      advanceTo(engine, arrivalTick, outsideMelee);
      expect(engine.getState().damageHistory).toContainEqual(
        expect.objectContaining({ source: 'Magic bolt', tick: arrivalTick }),
      );
      expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'magic', tick: arrivalTick }));
      expect(snapshot(engine).visuals.pose).toEqual({ clip: 'magic', startTick: nextAttackTick });
    } finally {
      random.mockRestore();
    }
  });

  it('lands the enraged bolt before the same-tick icicles when the player returns to melee range', () => {
    const { windupTick, nextWindupTick, castFrom, followUpFrom } = DUKE_ENRAGED_MAGIC_TO_MELEE_CAPTURE;
    const engine = startOpeningAtHp('enrage');
    pinOffRowAttack(engine, 'magic');
    startAwakeDukeOpening(engine);
    const simWindup = 6;
    const simFollowUp = simWindup + nextWindupTick - windupTick;
    const random = mockCombatRolls(engine).mockReturnValue(0.25);
    try {
      advanceTo(engine, simWindup, castFrom);
      expect(snapshot(engine).visuals.pose).toEqual({ clip: 'magic', startTick: simWindup });
      advanceTo(engine, simFollowUp - 1, followUpFrom);
      expect(received(engine, 'Magic bolt')).toBe(false);

      advanceTo(engine, simFollowUp, followUpFrom);
      const hits = engine
        .getDamageHistory()
        .filter(({ tick, targetId }) => tick === simFollowUp && targetId === 'player');
      expect(hits.map(({ source }) => source)).toEqual(['Magic bolt', 'Icicles']);
      expect(snapshot(engine).visuals.pose).toEqual({ clip: 'slam', startTick: simFollowUp });
      expect(audioCues(engine).map((event) => ('cue' in event ? event.cue : null))).toEqual(['magic', 'slamWindup']);
    } finally {
      random.mockRestore();
    }
  });

  it('keeps the lethal hit attributed to the arriving bolt', () => {
    const { castFrom, followUpFrom, windupTick, nextWindupTick } = DUKE_ENRAGED_MAGIC_TO_MELEE_CAPTURE;
    const engine = new SimulationEngine({
      encounter: new DukeEncounter(71),
      mechanics: { [DUKE_START_PHASE_KEY]: 'enrage' },
      combatRandom: () => 0.25,
      startHp: 4,
    });
    pinOffRowAttack(engine, 'magic');
    const simWindup = 4;
    const arrival = simWindup + nextWindupTick - windupTick;
    advanceTo(engine, simWindup, castFrom);
    advanceTo(engine, arrival, followUpFrom);
    const hits = engine.getDamageHistory().filter(({ targetId }) => targetId === 'player');
    expect(hits).toEqual([expect.objectContaining({ tick: arrival, source: 'Magic bolt', hpAfter: 0 })]);
  });

  it('does not apply a same-tick bile pool after the bolt kills the player', () => {
    const engine = new SimulationEngine({
      encounter: new DukeEncounter(71),
      mechanics: { [DUKE_START_PHASE_KEY]: 'bile', [DUKE_ALWAYS_BILE_KEY]: true },
      combatRandom: () => 0.25,
      startHp: 74,
    });
    pinOffRowAttack(engine, 'magic');
    for (let tick = 1; tick <= 25; tick++) engine.advanceTick([31, 44]);
    expect(engine.currentTick).toBe(25);
    const deathTick = engine.getDamageHistory().filter(({ tick, targetId }) => tick === 25 && targetId === 'player');
    expect(deathTick).toEqual([expect.objectContaining({ source: 'Magic bolt', hpBefore: 4, hpAfter: 0 })]);
    const tickEvents = engine.getLastTickEvents();
    expect(tickEvents.filter((event) => event.type === 'actor_died' && event.actorId === 'player')).toHaveLength(1);
    const deaths = engine.getEventLog().filter((event) => event.type === EventType.DEATH);
    expect(deaths).toEqual([expect.objectContaining({ tick: 25, cause: 'Magic bolt' })]);
  });

  it.each([
    { prayer: null, roll: 0.999, expected: 71 },
    { prayer: PrayerType.ProtectMagic, roll: 0.999, expected: 36 },
    { prayer: PrayerType.ProtectMagic, roll: 0, expected: 0 },
  ])('rolls the bolt at launch and judges $prayer on impact for $expected damage', ({ prayer, roll, expected }) => {
    const engine = createDukeRun('opening', false);
    pinOffRowAttack(engine, 'magic');
    startAwakeDukeOpening(engine);
    const hpBefore = engine.getState().stats.hitpoints.current;
    advanceTo(engine, 5, START_TILE);
    const random = mockCombatRolls(engine).mockReturnValueOnce(0).mockReturnValueOnce(roll);
    try {
      advanceTo(engine, 6, START_TILE);
      expect(snapshot(engine).visuals.hazards).toEqual([
        { kind: 'magic', tiles: [START_TILE], windupTick: 6, impactTick: 10, expiresTick: 11 },
      ]);
      expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'magicLaunch' }));
      const meleeTile: Coordinate = [31, 51];
      advanceTo(engine, 9, meleeTile);
      expect(engine.getState().stats.hitpoints.current).toBe(hpBefore);
      expect(received(engine, 'Magic bolt')).toBe(false);
      expect(snapshot(engine).state.perfectKillEligible).toBe(true);
      if (prayer) engine.queueProtectionPrayer(prayer);

      advanceTo(engine, 10, START_TILE);
      expect(engine.getState().stats.hitpoints.current).toBe(hpBefore - expected);
      expect(engine.getState().damageHistory).toContainEqual(
        expect.objectContaining({ source: 'Magic bolt', tick: 10, targetId: 'player', effectiveDamage: expected }),
      );
      expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'magic', tick: 10 }));
      expect(snapshot(engine).visuals.hazards).toContainEqual(
        expect.objectContaining({ kind: 'magic', tiles: [meleeTile] }),
      );
      expect(snapshot(engine).state.perfectKillEligible).toBe(false);
      engine.setBossHp(0);
      advanceTo(engine, 12);
      expect(engine.getState().encounterOutcome.phase).toBe('victory');
      expect(engine.getLastTickEvents()).not.toContainEqual(
        expect.objectContaining({ type: 'game_message', segments: [{ text: 'Perfect kill.' }] }),
      );
      engine.reset();
      expect(snapshot(engine).state.perfectKillEligible).toBe(true);
    } finally {
      random.mockRestore();
    }
  });

  it('caps a bolt at the player’s HP before Elysian mitigation on the arrival tick', () => {
    const engine = createDukeRun('opening', false);
    engine.setEquipment({ shield: ELYSIAN_SPIRIT_SHIELD_ID });
    pinOffRowAttack(engine, 'magic');
    startAwakeDukeOpening(engine);
    advanceTo(engine, 5);
    const random = mockCombatRolls(engine);
    // Accurate with maximum damage at launch.
    random.mockReturnValueOnce(0).mockReturnValueOnce(0.999);
    advanceTo(engine, 9);
    engine['worldState'].getPlayer()!.vitals.hp = 20;
    // Elysian proc on arrival.
    random.mockReturnValueOnce(0);
    advanceTo(engine, 10);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ source: 'Magic bolt', tick: 10, baseDamage: 71, effectiveDamage: 15 }),
    );
    expect(engine.getState().stats.hitpoints.current).toBe(5);
  });

  // Capture tick 128: block hitsplat without the 2435 spot or the 7197 sound.
  it('blocks an inaccurate bolt at arrival without spoiling a perfect kill', () => {
    const engine = createDukeRun();
    pinOffRowAttack(engine, 'magic');
    startAwakeDukeOpening(engine);
    advanceTo(engine, 5);
    mockCombatRolls(engine).mockReturnValueOnce(0.999);
    advanceTo(engine, 10);
    expect(engine.getState().damageHistory).toContainEqual(
      expect.objectContaining({ source: 'Magic bolt', tick: 10, effectiveDamage: 0 }),
    );
    expect(audioCues(engine)).not.toContainEqual(expect.objectContaining({ cue: 'magic' }));
    expect(engine.getLastTickEvents()).not.toContainEqual(
      expect.objectContaining({
        type: 'encounter_visual',
        graphics: expect.arrayContaining([expect.objectContaining({ spotAnimId: 2435 })]),
      }),
    );
    expect(snapshot(engine).visuals.hazards).toContainEqual(expect.objectContaining({ kind: 'magic', missed: true }));
    expect(snapshot(engine).state.perfectKillEligible).toBe(true);
  });

  // The game sends graphic 2435 and the block animation on the windup tick, delayed to the arrival.
  it.each([
    { launchDefence: 0, flightDefence: 10_000, expected: 36 },
    { launchDefence: 10_000, flightDefence: 0, expected: 0 },
  ])('keeps the launch roll ($expected) when Magic Defence changes mid-flight', ({
    launchDefence,
    flightDefence,
    expected,
  }) => {
    const engine = createDukeRun();
    pinOffRowAttack(engine, 'magic');
    const player = engine['worldState'].getPlayer()!;
    const setMagicDefence = (defenceMagic: number) => {
      player.equipmentStats = { ...player.equipmentStats, defenceMagic };
    };
    startAwakeDukeOpening(engine);
    advanceTo(engine, 5);
    setMagicDefence(launchDefence);
    // 0.5 hits the bare player and misses the armoured one, and rolls 36 of 0–71.
    const random = mockCombatRolls(engine).mockReturnValue(0.5);
    try {
      advanceTo(engine, 6);
      expect(snapshot(engine).visuals.pose).toEqual({ clip: 'magic', startTick: 6 });
      setMagicDefence(flightDefence);
      advanceTo(engine, 10);
    } finally {
      random.mockRestore();
    }
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Magic bolt')).toEqual([
      expect.objectContaining({ tick: 10, baseDamage: expected, effectiveDamage: expected }),
    ]);
    expect(snapshot(engine).visuals.hazards).toContainEqual(
      expect.objectContaining({ kind: 'magic', missed: expected === 0 }),
    );
  });

  // 18 of the 55 off-row basics across the Awakened recordings and captures were melee.
  it('picks melee for about a third of off-row basics, reproducibly from the Duke seed', () => {
    const rearPillar: Coordinate = [27, 47];
    const firstBasic = (seed: number) => {
      const engine = createDukeRun('enrage', true, seed);
      advanceTo(engine, 4, rearPillar);
      return snapshot(engine).visuals.pose?.clip;
    };
    const seeds = Array.from({ length: 200 }, (_, seed) => seed);
    const clips = seeds.map(firstBasic);
    expect(new Set(clips)).toEqual(new Set(['slam', 'magic']));
    // 18/55 of 200 is 65.5, with a standard deviation of 6.6.
    const melee = clips.filter((clip) => clip === 'slam').length;
    expect(melee).toBeGreaterThan(40);
    expect(melee).toBeLessThan(91);

    const engine = createDukeRun('enrage', true, 5);
    const runConfig = engine.getRunConfig();
    const basics = () => {
      const picks: string[] = [];
      for (let tick = 1; tick <= 40; tick++) {
        advanceTo(engine, tick, rearPillar);
        const pose = snapshot(engine).visuals.pose;
        if (pose?.startTick === tick && (pose.clip === 'slam' || pose.clip === 'magic')) picks.push(pose.clip);
      }
      return picks;
    };
    const recorded = basics();
    expect(recorded).toContain('slam');
    expect(recorded).toContain('magic');
    engine.reset(undefined, runConfig);
    expect(basics()).toEqual(recorded);
  });

  // Four captured off-row melees dealt neither chip nor shatter
  // (duke-awakened-packet-data-2.txt:12430, :14574 and :16765).
  it.each([
    { reentry: null, slam: false },
    { reentry: [31, 51] as Coordinate, slam: true },
  ])('chips no one on an off-row melee, whose shatter hits only the front row (re-entry $reentry)', ({
    reentry,
    slam,
  }) => {
    const engine = createDukeRun('opening', false);
    pinOffRowAttack(engine, 'slam');
    startAwakeDukeOpening(engine);
    advanceTo(engine, 6, START_TILE);
    expect(snapshot(engine).visuals.pose).toEqual({ clip: 'slam', startTick: 6 });
    expect(snapshot(engine).visuals.hazards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'spikes', impactTick: 6 }),
        expect.objectContaining({ kind: 'slam', impactTick: 8 }),
      ]),
    );
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'slamWindup', tick: 6 }));
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'encounter_visual',
        graphics: expect.arrayContaining([expect.objectContaining({ spotAnimId: 2439 })]),
      }),
    );
    advanceTo(engine, 7, reentry ?? START_TILE);
    advanceTo(engine, 9, reentry ?? START_TILE);
    expect(received(engine, 'Icicles')).toBe(false);
    expect(received(engine, 'Slam')).toBe(slam);
  });

  it('leaves two tiles between vents across each row and three between each pair of pillars', () => {
    const engine = createDukeRun();
    const { bounds, walkableTiles } = getArenaConfig();
    expect(bounds).toMatchObject({ width: 11, height: 20 });
    expect(engine.getState().npcs[0].size).toBe(7);
    for (const y of [42, 46, 50]) {
      expect(VENTS.filter(([, ventY]) => ventY === y).map(([x]) => x)).toEqual([28, 31, 34]);
    }
    for (const x of [27, 35]) {
      expect([48, 49, 50, 51, 52].map((y) => walkableTiles?.has(`${x},${y}`))).toEqual([
        false,
        true,
        true,
        true,
        false,
      ]);
    }
  });

  it.each<Coordinate>([
    [26, 51],
    [27, 51],
    [35, 51],
    [26, 47],
    [27, 47],
    [35, 47],
    ...REGULAR_DUKE_EAST_GAZE_COVER_TILES,
  ])('gives four ticks of gaze warning and protects the tile (%i, %i) behind a pillar', (x, y) => {
    const engine = createDukeRun();
    expect(getArenaConfig().walkableTiles?.has(`${x},${y + 1}`)).toBe(false);
    startAwakeDukeOpening(engine);
    advanceTo(engine, 31);
    expect(snapshot(engine).visuals.hazards.find((hazard) => hazard.kind === 'gaze')?.impactTick).toBe(36);
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'gazeWindup', tick: 31 }));
    advanceTo(engine, 35, [x, y]);
    expect(engine.getState().playerPosition).toEqual([x, y]);
    expect(received(engine, 'Freezing Gaze')).toBe(false);
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'gazeAvoided', tick: 35 }));
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'game_message',
        segments: [{ text: "You manage to avoid Duke Sucellus' gaze." }],
      }),
    );
    advanceTo(engine, 36);
    expect(received(engine, 'Freezing Gaze')).toBe(false);
  });

  it('deals Gaze damage two tiles behind a pillar', () => {
    const { windupTick, stepBackTick, messageTick, hitTick, cover, exposed } = REGULAR_DUKE_GAZE_COVER_CAPTURE;
    const engine = createDukeRun();
    const tickOffset = 31 - windupTick;
    startAwakeDukeOpening(engine);
    advanceTo(engine, stepBackTick + tickOffset - 1, cover);
    advanceTo(engine, messageTick + tickOffset, exposed);
    expect(engine.getState().playerPosition).toEqual(exposed);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'game_message',
        segments: [{ text: "You failed to avoid Duke Sucellus' gaze." }],
      }),
    );
    expect(received(engine, 'Freezing Gaze')).toBe(false);
    advanceTo(engine, hitTick + tickOffset, exposed);
    expect(engine.getState().damageHistory).toContainEqual(
      expect.objectContaining({ source: 'Freezing Gaze', tick: hitTick + tickOffset }),
    );
  });

  it.each([
    DUKE_FAILED_GAZE_CAPTURE,
    REGULAR_DUKE_REAR_GAZE_ENTRY_CAPTURE,
  ])('reports failed cover one tick before gaze damage on a late step to $cover', ({
    windupTick,
    messageTick,
    hitTick,
    beforeCover,
    cover,
  }) => {
    const engine = startOpeningAtHp('enrage');
    const simWindup = 26;
    const simCheck = simWindup + messageTick - windupTick;
    const simHit = simWindup + hitTick - windupTick;
    startAwakeDukeOpening(engine);
    advanceTo(engine, simCheck - 1, beforeCover);
    expect(engine.getState().playerPosition).toEqual(beforeCover);
    advanceTo(engine, simCheck, cover);
    expect(engine.getState().playerPosition).toEqual(cover);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'game_message',
        segments: [{ text: "You failed to avoid Duke Sucellus' gaze." }],
      }),
    );
    // The avoided-Gaze sound does not play; no capture records what a failure sounds like.
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'gazeFailed', tick: simCheck }));
    expect(audioCues(engine)).not.toContainEqual(expect.objectContaining({ cue: 'gazeAvoided' }));
    expect(received(engine, 'Freezing Gaze')).toBe(false);

    const random = mockCombatRolls(engine).mockReturnValue(0.999);
    try {
      advanceTo(engine, simHit, cover);
      expect(engine.getState().damageHistory).toContainEqual(
        expect.objectContaining({ source: 'Freezing Gaze', tick: simHit, effectiveDamage: 121 }),
      );
    } finally {
      random.mockRestore();
    }
  });

  it.each(DUKE_VENT_PULSE_CAPTURES)('matches the recorded $phase smoke pulses and expiry', ({
    phase,
    pulses,
    fade,
  }) => {
    const engine = createDukeRun();
    if (phase === 'enrage') engine.applyAction({ type: 'applyBossHpPreset', hp: ENRAGE_HP });
    else startAwakeDukeOpening(engine);
    const launch = phase === 'enrage' ? 16 : 52;
    advanceTo(engine, launch - 1);
    expect(snapshot(engine).visuals.hazards.some(({ kind }) => kind === 'vent')).toBe(false);
    advanceTo(engine, launch + 3);
    expect(snapshot(engine).visuals.hazards).toContainEqual(
      expect.objectContaining({ kind: 'vent', landingTick: launch + 3, expiresTick: launch + fade }),
    );
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'vent', tick: launch + 3 }));
    expect(received(engine, 'Gas flare')).toBe(false);
    advanceTo(engine, launch + fade);
    const hits = engine.getDamageHistory().filter(({ source }) => source === 'Gas flare');
    expect(hits.map(({ tick }) => tick - launch)).toEqual(pulses);
    expect(
      snapshot(engine).visuals.hazards.some(({ kind, windupTick }) => kind === 'vent' && windupTick === launch),
    ).toBe(false);
  });

  it.each([
    { roll: 0, expected: DUKE_GAS_DAMAGE_CAPTURE.min },
    { roll: 0.999, expected: DUKE_GAS_DAMAGE_CAPTURE.max },
  ])('rolls a gas pulse of $expected for a roll of $roll', ({ roll, expected }) => {
    const engine = createDukeRun();
    engine.applyAction({ type: 'applyBossHpPreset', hp: ENRAGE_HP });
    const firstPulse = 16 + DUKE_VENT_PULSE_CAPTURES[1].pulses[0];
    advanceTo(engine, firstPulse - 1);
    const random = mockCombatRolls(engine).mockReturnValue(roll);
    try {
      advanceTo(engine, firstPulse);
    } finally {
      random.mockRestore();
    }
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Gas flare')).toEqual([
      expect.objectContaining({ tick: firstPulse, baseDamage: expected, effectiveDamage: expected }),
    ]);
  });

  it.each([
    DUKE_VENT_DAMAGE_CAPTURE,
    DUKE_VENT_TIE_CAPTURE,
  ])('matches grate targets and damage for the enrage volley at capture tick $firstTick', (capture) => {
    const engine = createDukeRun('enrage');
    engine.applyAction({ type: 'applyBossHpPreset', hp: ENRAGE_HP });
    const simLaunch = 16;
    const offset = capture.firstTick - simLaunch;
    advanceTo(engine, simLaunch - 1, [...capture.beforeLaunch]);
    for (const tile of capture.moves) {
      engine.advanceTick(tile);
      expect(engine.getState().playerPosition, `true tile at capture tick ${engine.currentTick + offset}`).toEqual(
        tile,
      );
    }
    const launches = snapshot(engine)
      .visuals.hazards.filter(({ kind }) => kind === 'vent')
      .map(({ windupTick, tiles }) => ({ tick: windupTick! + offset, grate: tiles[4] }));
    expect(launches).toEqual(capture.launches);
    const hits = engine.getDamageHistory().filter(({ source }) => source === 'Gas flare');
    expect(hits.map(({ tick }) => tick + offset)).toEqual(capture.hits);
  });

  // Spit windups at 3:24–3:29: https://www.youtube.com/watch?v=h-Pqf0Y0td4&t=203s
  it.each([
    { phase: 'vents', expectedLaunches: [52, 55, 57, 59] },
    { phase: 'enrage', expectedLaunches: [44, 47, 49, 51] },
  ])('spaces the four flare launches by three, two, and two ticks in $phase', ({ phase, expectedLaunches }) => {
    const engine = startOpeningAtHp(phase);
    startAwakeDukeOpening(engine);
    expect(advanceThroughFlareLaunches(engine, expectedLaunches[3])).toEqual(expectedLaunches);
  });

  it.each([
    {
      phase: 'bile',
      lastFlareTick: 59,
      bileTick: 63,
      recovery: DUKE_BILE_RECOVERY_CAPTURE.nextBasicTick - DUKE_BILE_RECOVERY_CAPTURE.warningTick,
      flareImpacts: [56, 59, 61, 63],
    },
    {
      phase: 'enrage',
      lastFlareTick: 51,
      bileTick: 51 + DUKE_ENRAGED_BILE_CAPTURE.warningTick - DUKE_ENRAGED_BILE_CAPTURE.lastFlareTick,
      recovery: DUKE_ENRAGED_BILE_CAPTURE.nextBasicTick - DUKE_ENRAGED_BILE_CAPTURE.warningTick,
      flareImpacts: [48, 51, 53, 55],
    },
  ])('delays bile until tick $bileTick after the last flare in $phase', ({
    phase,
    lastFlareTick,
    bileTick,
    recovery,
    flareImpacts,
  }) => {
    const engine = startOpeningAtHp(phase);
    pinOffRowAttack(engine, 'magic');
    startAwakeDukeOpening(engine);
    advanceTo(engine, lastFlareTick);
    const flares = snapshot(engine).visuals.hazards.filter((hazard) => hazard.kind === 'vent');
    expect(flares.map(({ impactTick }) => impactTick)).toEqual(flareImpacts);
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'ventLaunch', tick: lastFlareTick }));
    for (let tick = lastFlareTick; tick < bileTick; tick++) {
      advanceTo(engine, tick);
      expect(audioCues(engine)).not.toContainEqual(expect.objectContaining({ cue: 'bile' }));
      expect(snapshot(engine).state.bileTicksRemaining).toBe(0);
    }
    // Duke spits at the player's tile before this tick's step: the flight time depends on it.
    const castTile = [...engine.getState().playerPosition];
    advanceTo(engine, bileTick);
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'bile', tick: bileTick }));
    expect(snapshot(engine).visuals.pose).toEqual({ clip: 'bile', startTick: bileTick, target: castTile });
    expect(snapshot(engine).state.bileTicksRemaining).toBe(15);
    expect(snapshot(engine).visuals.hazards.some((hazard) => hazard.kind === 'bile')).toBe(false);
    advanceTo(engine, bileTick + 1, [31, 49]);
    expect(snapshot(engine).visuals.hazards).toContainEqual(
      expect.objectContaining({
        kind: 'bile',
        tiles: [START_TILE],
        impactTick: bileTick + 2,
      }),
    );
    const nextAttackTick = bileTick + recovery;
    for (let tick = bileTick + 2; tick < nextAttackTick; tick++) {
      advanceTo(engine, tick, [31, START_TILE[1] - (tick - bileTick)]);
    }
    expect(received(engine, 'Bile pool')).toBe(false);
    expect(snapshot(engine).visuals.pose).toMatchObject({ clip: 'bile', startTick: bileTick });
    advanceTo(engine, nextAttackTick, [31, 45]);
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'magicLaunch', tick: nextAttackTick }));
  });

  it.each(DUKE_BILE_MELEE_CAPTURES)('matches the recorded $phase bile and melee damage ticks', (capture) => {
    const enraged = capture.phase === 'enrage';
    const engine = createDukeRun('opening', true, 70); // The orb during the enrage window enters from the west.
    engine.setMechanicsConfig({ ...engine.getState().mechanicsConfig, [DUKE_ALWAYS_BILE_KEY]: true });
    engine.applyAction({ type: 'applyBossHpPreset', hp: enraged ? ENRAGE_HP : BILE_HP });

    const simFlare = enraged ? 16 : 5;
    const tickOffset = capture.firstFlareTick - simFlare;
    advanceTo(engine, simFlare - 1, [...capture.beforeFirstFlare]);
    const historyStart = engine.getDamageHistory().length;
    const roll = mockCombatRolls(engine).mockReturnValue(0.1);
    try {
      for (const tile of capture.moves) {
        engine.advanceTick(tile);
        const tick = engine.currentTick + tickOffset;
        expect(engine.getState().playerPosition, `true tile at capture tick ${tick}`).toEqual(tile);
        if (tick === capture.warningTick) {
          expect(snapshot(engine).visuals.pose).toMatchObject({ clip: 'bile', startTick: engine.currentTick });
        }
      }
    } finally {
      roll.mockRestore();
    }
    const hits = engine
      .getDamageHistory()
      .slice(historyStart)
      // The capture starts with poison left over from before this sequence.
      .filter(
        ({ targetId, source, effectiveDamage }) => targetId === 'player' && source !== 'Poison' && effectiveDamage > 0,
      )
      .map(({ source, tick }) => ({ source, tick: tick + tickOffset }));
    expect(hits).toEqual(capture.hits);
  });

  it.each([
    { hp: 1290, flares: 1, bile: false },
    { hp: 1289, flares: 4, bile: false },
    { hp: 1104, flares: 4, bile: false },
    { hp: 1103, flares: 4, bile: true },
  ])('checks the first volley and bile eligibility at $hp HP', ({ hp, flares, bile }) => {
    const engine = createDukeRun();
    engine.setBossHp(hp);
    startAwakeDukeOpening(engine);

    expect(advanceThroughFlareLaunches(engine, 63)).toHaveLength(flares);
    expect(snapshot(engine).state.bileTicksRemaining > 0).toBe(bile);
  });

  it.each([
    { hp: WARDEN_MAX_HP, flares: 2, expected: [] },
    { hp: BILE_HP + 1, flares: 8, expected: [] },
    { hp: BILE_HP, flares: 8, expected: [63] }, // Natural regen lifts him above the cutoff before tick 105.
    { hp: BILE_HP - 1, flares: 8, expected: [63, 105] },
  ])('checks consecutive volleys at $hp HP with Always Bile enabled', ({ hp, flares, expected }) => {
    const engine = createDukeRun('opening', true, 28);
    engine.setBossHp(hp);
    startAwakeDukeOpening(engine);
    expect(engine.getState().npcs[0].hp).toBe(hp);
    engine.setMechanicsConfig({ ...engine.getState().mechanicsConfig, [DUKE_ALWAYS_BILE_KEY]: true });
    const casts: number[] = [];
    let launches = 0;
    for (let tick = 2; tick <= 105; tick++) {
      advanceTo(engine, tick);
      const cues = audioCues(engine);
      if (cues.some((event) => 'cue' in event && event.cue === 'ventLaunch')) launches++;
      if (cues.some((event) => 'cue' in event && event.cue === 'bile')) casts.push(tick);
    }
    expect(launches).toBe(flares);
    expect(casts).toEqual(expected);
  });

  it.each([
    { seed: 57, expected: [true, true, false] },
    { seed: 28, expected: [false, false, false, false, true] },
  ])('allows successive or skipped bile casts without Always Bile (seed $seed)', ({ seed, expected }) => {
    const engine = createDukeRun('enrage', true, seed);
    // Stay in enrage through the two natural heals in the 250-tick observation window.
    engine.setBossHp(dukeStartHp('enrage') - 2);
    const volleyCasts: boolean[] = [];
    let launchCount = 0;
    let warningTick = 0;
    for (let tick = 1; tick <= 250 && volleyCasts.length < expected.length; tick++) {
      advanceTo(engine, tick);
      const cues = audioCues(engine);
      if (cues.some((event) => 'cue' in event && event.cue === 'ventLaunch')) {
        launchCount++;
        if (launchCount % 4 === 0) warningTick = tick + DUKE_CONSECUTIVE_BILE_DELAY;
      }
      if (tick === warningTick) volleyCasts.push(cues.some((event) => 'cue' in event && event.cue === 'bile'));
    }
    expect(volleyCasts).toEqual(expected);
  });

  it('cancels queued bile when jumping to a different phase after the last flare', () => {
    const engine = startOpeningAtHp('bile');
    startAwakeDukeOpening(engine);
    advanceTo(engine, 60);
    engine.applyAction({ type: 'applyBossHpPreset', hp: 1697 });
    advanceTo(engine, 63);
    expect(audioCues(engine)).not.toContainEqual(expect.objectContaining({ cue: 'bile' }));
    expect(snapshot(engine).state.bileTicksRemaining).toBe(0);
  });

  it('retargets subsequent flares south when the player retreats between shots', () => {
    const engine = startOpeningAtHp('vents');
    startAwakeDukeOpening(engine);
    advanceTo(engine, 52);
    const firstFlare = snapshot(engine).visuals.hazards.find(({ kind }) => kind === 'vent');
    expect(firstFlare?.tiles[4]).toEqual([31, 50]);
    const retreat: Coordinate = [31, 47];
    advanceTo(engine, 59, retreat);
    const flares = snapshot(engine).visuals.hazards.filter((hazard) => hazard.kind === 'vent');
    expect(flares.map(({ tiles }) => tiles[4])).toEqual([
      [31, 50],
      [31, 46],
      [31, 46],
      [28, 46],
    ]);
    expect(
      flares
        .slice(1)
        .flatMap(({ tiles }) => tiles)
        .every(([, y]) => y < ORB_LANE.y),
    ).toBe(true);
    // The second shot for the middle grate cancels the previous cloud's pulse.
    expect(audioCues(engine)).not.toContainEqual(expect.objectContaining({ cue: 'ventIdle', position: [31, 46] }));
    expect(received(engine, 'Gas flare')).toBe(false);
    advanceTo(engine, 61, retreat);
    expect(audioCues(engine)).toEqual([expect.objectContaining({ cue: 'ventIdle', position: [31, 46], tick: 61 })]);
    expect(received(engine, 'Gas flare')).toBe(true);
    advanceTo(engine, 62, retreat);
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'vent', position: [28, 46], tick: 62 }));
    advanceTo(engine, 63, retreat);
    expect(audioCues(engine)).toContainEqual(
      expect.objectContaining({ cue: 'ventIdle', position: [31, 46], tick: 63 }),
    );
  });

  // 20261126-232238-Duke.jsonl ticks 139–157: gaze, one basic, then the due grate volley.
  it('uses a due grate volley one basic after gaze below the bile breakpoint', () => {
    const engine = startOpeningAtHp('bile');
    startAwakeDukeOpening(engine);
    const gazeTick = 120;
    advanceTo(engine, gazeTick, [27, 51]);
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'gazeWindup' }));
    expect(engine.getState().npcs[0].attackTimer).toEqual({ nextAttackTick: gazeTick + 6, attackSpeed: 6 });
    advanceTo(engine, gazeTick + 6, [27, 51]);
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'slamWindup' }));
    expect(advanceThroughFlareLaunches(engine, gazeTick + 18)).toEqual([131, 134, 136, 138]);
    const hazards = snapshot(engine).visuals.hazards;
    expect(hazards.filter(({ kind }) => kind === 'vent')).toHaveLength(4);
  });

  // 20261126-232238-Duke.jsonl:6586 and :6606–6607. The next drip covers both run steps.
  it('drops the first bile pool at the endpoint of a run on the cast tick', () => {
    const capture = DUKE_BILE_CAST_RUN_CAPTURE;
    const engine = createDukeRun();
    engine.setMechanicsConfig({ ...engine.getState().mechanicsConfig, [DUKE_ALWAYS_BILE_KEY]: true });
    engine.applyAction({ type: 'applyBossHpPreset', hp: BILE_HP });
    const simCast = 16;
    const offset = capture.castTick - simCast;
    advanceTo(engine, simCast - 1, [...capture.beforeCast]);
    for (const tile of capture.moves) {
      engine.advanceTick(tile);
      expect(engine.getState().playerPosition).toEqual(tile);
      if (engine.currentTick === simCast)
        expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'bile' }));
    }
    const pools = snapshot(engine)
      .visuals.hazards.filter(({ kind }) => kind === 'bile')
      .map(({ impactTick, tiles }) => ({ tick: impactTick - 1 + offset, tile: tiles[0] }));
    expect(pools).toEqual(capture.pools);
    const hits = engine.getDamageHistory().filter(({ source }) => source === 'Bile pool');
    expect(hits.map(({ tick }) => tick + offset)).toEqual(capture.hits);
  });

  it('leaves pools on both running tiles and keeps the original nine-tick lifetime', () => {
    const engine = startOpeningAtHp('bile');
    const cover: Coordinate = [27, 51];
    const turn: Coordinate = [29, 51];
    startAwakeDukeOpening(engine);
    advanceTo(engine, 63, cover);
    advanceTo(engine, 64, turn);
    expect(engine.getState().playerPosition).toEqual(turn);
    const pools = () => snapshot(engine).visuals.hazards.filter(({ kind }) => kind === 'bile');
    expect(pools()).toEqual([expect.objectContaining({ tiles: [cover], expiresTick: 73 })]);
    advanceTo(engine, 65, turn);
    expect(pools()).toEqual([
      expect.objectContaining({ tiles: [cover], expiresTick: 73 }),
      expect.objectContaining({ tiles: [turn], expiresTick: 74 }),
      expect.objectContaining({ tiles: [[28, 51]], expiresTick: 74 }),
    ]);
    advanceTo(engine, 72, turn);
    expect(pools()).toContainEqual(expect.objectContaining({ tiles: [turn], expiresTick: 74 }));
    advanceTo(engine, 73, turn);
    expect(pools()).not.toContainEqual(expect.objectContaining({ tiles: [cover] }));
  });

  it('checks the pool tile for damage on the removal tick', () => {
    const { placementTick, removalTick, tile } = DUKE_BILE_REMOVAL_CAPTURE;
    const engine = createDukeRun('bile');
    const adjacent: Coordinate = [28, 50];
    advanceTo(engine, 16, tile);
    engine.advanceTick(adjacent);
    const poolExpires = engine.currentTick + removalTick - placementTick;
    const originalPool = expect.objectContaining({ kind: 'bile', tiles: [tile], expiresTick: poolExpires });
    expect(snapshot(engine).visuals.hazards).toContainEqual(originalPool);
    advanceTo(engine, poolExpires - 2, adjacent);
    engine.advanceTick(tile);
    expect(engine.getState().playerPosition).toEqual(tile);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ tick: poolExpires - 1, source: 'Bile pool' }),
    );
    engine.advanceTick(adjacent);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ tick: poolExpires, source: 'Bile pool' }),
    );
    expect(snapshot(engine).visuals.hazards).not.toContainEqual(originalPool);
  });

  // duke-awakened-packet-data-1(incomplete).txt:12908: pool contact shows hitsplat 65, the poison splat.
  it('shows bile pool hits as poison splats', () => {
    const engine = startOpeningAtHp('bile');
    startAwakeDukeOpening(engine);
    const cover: Coordinate = [27, 51];
    for (let tick = 1; tick <= 65 && !received(engine, 'Bile pool'); tick++) advanceTo(engine, tick, cover);
    const hit = engine.getDamageHistory().find(({ source }) => source === 'Bile pool');
    expect(hit?.effectiveDamage).toBeGreaterThan(0);
    expect(hit?.tick).toBe(engine.currentTick);
    expect(
      engine.getLastTickEvents().filter((event) => event.type === 'hitsplat_spawned' && event.targetId === 'player'),
    ).toContainEqual(expect.objectContaining({ amount: hit?.effectiveDamage, hitsplatType: 'poison' }));
  });

  it('applies the captured bile poison severity while still damaging a player with poison immunity', () => {
    const cover: Coordinate = [27, 51];
    const bare = startOpeningAtHp('bile');
    startAwakeDukeOpening(bare);
    advanceTo(bare, 65, cover);
    expect(received(bare, 'Bile pool')).toBe(true);
    expect(bare.getState().poisonVarp).toBe(DUKE_BILE_POISON_VARP);

    const protectedPlayer = startOpeningAtHp('bile');
    startAwakeDukeOpening(protectedPlayer);
    const inventory = createEmptyInventory();
    inventory[0] = { id: 5952 }; // Antidote++(4)
    protectedPlayer.setInventory(inventory);
    protectedPlayer.applyAction({ type: 'itemAction', inventoryIndex: 0 });
    advanceTo(protectedPlayer, 65, cover);
    expect(received(protectedPlayer, 'Bile pool')).toBe(true);
    expect(protectedPlayer.getState().poisonVarp).toBeLessThan(0);
  });

  it('starts the orb delay on the threshold hit, including a player attack late in that tick', () => {
    const { hpBeforeHit, hpAfterHit, spawnTick, thresholdTick } = DUKE_ORB_ACTIVATION_CAPTURE;
    const engine = createDukeRun();
    const front: Coordinate = [31, 51];
    startAwakeDukeOpening(engine);
    advanceTo(engine, 7, front);
    engine.setBossHp(hpBeforeHit);
    engine.setAttackTarget(WARDEN_ID);
    const random = mockCombatRolls(engine).mockReturnValueOnce(0.5).mockReturnValueOnce(0).mockReturnValueOnce(0.3);
    try {
      advanceTo(engine, 8, front);
    } finally {
      random.mockRestore();
    }
    engine.setAttackTarget(null);
    advanceTo(engine, 9, front);
    expect(engine.getState().npcs[0].hp).toBe(hpAfterHit);
    const simSpawn = 9 + spawnTick - thresholdTick;
    const spawnTile: Coordinate = [ORB_LANE.east, ORB_LANE.y];
    // The warning graphic plays on the crossing tick, on the tile the orb will spawn on.
    expect(spawnTick - thresholdTick).toBe(DUKE_ORB_WARNING_CAPTURE.leadTicks);
    expect(snapshot(engine).visuals.orbWarnings).toEqual([{ tick: 9, tile: spawnTile }]);
    advanceTo(engine, simSpawn - 1);
    expect(snapshot(engine).visuals.orbTile).toBeNull();
    advanceTo(engine, simSpawn);
    expect(snapshot(engine).visuals.orbTile).toEqual(spawnTile);
  });

  it('shows graphic 382 on each orb spawn tile from three ticks before the orb', () => {
    const { leadTicks, spotAnimId } = DUKE_ORB_WARNING_CAPTURE;
    expect(DUKE_SPOT_ANIMS.orbWarning).toBe(spotAnimId);
    const warnings = (engine: SimulationEngine) => snapshot(engine).visuals.orbWarnings ?? [];
    // Seed 19 spawns west, west, west, then east on ticks 3, 15, 27 and 39.
    const engine = createDukeRun('orbs', true, 19);
    const spawns: Coordinate[] = [];
    for (let tick = 1; tick <= 39; tick++) {
      advanceTo(engine, tick, [31, 45]);
      const orbTile = snapshot(engine).visuals.orbTile;
      const spawned = audioCues(engine).some((event) => 'cue' in event && event.cue === 'orbSpawn');
      if (spawned && orbTile) {
        spawns.push(orbTile);
        expect(warnings(engine)).toContainEqual({ tick: tick - leadTicks, tile: orbTile });
      }
      // Each warning lasts its cache sequence (193 client cycles) and none starts early.
      for (const warning of warnings(engine)) {
        expect(warning.tick).toBeLessThanOrEqual(tick);
        expect(tick - warning.tick).toBeLessThan(7);
      }
    }
    expect(spawns).toEqual([
      [ORB_LANE.west, ORB_LANE.y],
      [ORB_LANE.west, ORB_LANE.y],
      [ORB_LANE.west, ORB_LANE.y],
      [ORB_LANE.east, ORB_LANE.y],
    ]);
    // At tick 42 the warning for the orb at 39 is still playing and the next (tick 48) has not begun.
    advanceTo(engine, 42, [31, 45]);
    expect(warnings(engine).map(({ tick }) => tick)).toEqual([36]);
  });

  it('shows the first orb warning in the snapshot of the phase change itself', () => {
    const west = [ORB_LANE.west, ORB_LANE.y];
    // A run that starts in the orb phase: seed 19 sends its first orb from the west.
    const started = createDukeRun('orbs', true, 19);
    expect(snapshot(started).visuals).toMatchObject({ orbTile: null, orbWarnings: [{ tick: 0, tile: west }] });

    // A jump mid-fight, before the next tick runs.
    const jumped = createDukeRun('enrage', true, 19);
    advanceTo(jumped, 5, [31, 45]);
    expect(snapshot(jumped).visuals.orbWarnings).toEqual([{ tick: 0, tile: west }]);
    advanceTo(jumped, 12, [31, 45]);
    jumped.applyAction({ type: 'applyBossHpPreset', hp: DUKE_CONTROLS.bossHpPresets?.at(-1)?.hp ?? 0 });
    expect(snapshot(jumped).visuals.orbWarnings).toEqual([expect.objectContaining({ tick: 12 })]);
  });

  // An unstarted run takes each setup edit at tick zero, and a replay applies only the last one.
  it('draws the same orb sides however many tick-zero setup edits came before the first tick', () => {
    const sides = (engine: SimulationEngine) => {
      const spawns: number[] = [];
      for (let tick = 1; tick <= 75; tick++) {
        advanceTo(engine, tick, [31, 45]);
        const orbTile = snapshot(engine).visuals.orbTile;
        if (audioCues(engine).some((event) => 'cue' in event && event.cue === 'orbSpawn') && orbTile) {
          spawns.push(orbTile[0]);
        }
      }
      return spawns;
    };
    const edited = createDukeRun('opening', true, 19);
    for (const phase of ['orbs', 'enrage', 'opening', 'orbs', 'enrage']) {
      edited.setMechanicsConfig({ infiniteHealth: true, [DUKE_START_PHASE_KEY]: phase });
    }
    const expected = sides(createDukeRun('enrage', true, 19));
    expect(expected).toHaveLength(7);
    expect(new Set(expected).size).toBe(2);
    expect(sides(edited)).toEqual(expected);
  });

  it.each([
    { roll: 0, expectedDamage: DUKE_ORB_DAMAGE_CAPTURE.min },
    { roll: 0.999, expectedDamage: DUKE_ORB_DAMAGE_CAPTURE.max },
  ])('hits for $expectedDamage and despawns the orb on the tick after contact', ({ roll, expectedDamage }) => {
    const { spawnTick, spawnTile, contactTick, contactTile, hitTick, nextSpawnTick, nextSpawnTile } =
      DUKE_ORB_CONTACT_CAPTURE;
    const engine = createDukeRun('orbs');
    const simSpawn = 3;
    const simHit = simSpawn + hitTick - spawnTick;
    const simNextSpawn = simSpawn + nextSpawnTick - spawnTick;
    advanceTo(engine, simSpawn, contactTile);
    expect(snapshot(engine).visuals.orbTile).toEqual(spawnTile);
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'orbSpawn', position: spawnTile }));
    advanceTo(engine, simSpawn + contactTick - spawnTick, contactTile);
    expect(snapshot(engine).visuals.orbTile).toEqual(contactTile);
    expect(received(engine, 'Orb of Darkness')).toBe(false);
    const random = mockCombatRolls(engine).mockReturnValue(roll);
    try {
      advanceTo(engine, simHit, START_TILE);
    } finally {
      random.mockRestore();
    }
    expect(snapshot(engine).visuals.orbTile).toBeNull();
    expect(snapshot(engine).visuals.orbBursts).toContainEqual({ tick: simHit, tile: contactTile });
    expect(audioCues(engine)).toContainEqual(
      expect.objectContaining({ cue: 'orbHit', tick: simHit, position: [33, 51] }),
    );
    expect(engine.getState().damageHistory).toContainEqual(
      expect.objectContaining({ source: 'Orb of Darkness', tick: simHit, baseDamage: expectedDamage }),
    );
    const { stats, prayerState } = engine.getState();
    for (const skill of RESTORABLE_STATS) expect(stats[skill].current).toBe(stats[skill].max - 8);
    expect(prayerState.points).toBe(prayerState.maxPoints - 8);
    advanceTo(engine, simNextSpawn - 1);
    expect(snapshot(engine).visuals.orbTile).toBeNull();
    advanceTo(engine, simNextSpawn);
    expect(snapshot(engine).visuals.orbTile).toEqual(nextSpawnTile);
  });

  it('can start and repeat from the west and restores those rolls from a saved seed', () => {
    const engine = createDukeRun('orbs', true, 19);
    const runConfig = engine.getRunConfig();
    expect(runConfig.encounter.seeds).toEqual({ dukeSeed: 19 });
    const { tile, repeatInterval } = DUKE_WEST_ORB_CAPTURE;
    const expectedTiles = [tile, tile, tile, [ORB_LANE.east, ORB_LANE.y]];

    for (let attempt = 0; attempt < 2; attempt++) {
      for (const [index, expectedTile] of expectedTiles.entries()) {
        const tick = 3 + index * repeatInterval;
        advanceTo(engine, tick);
        expect(snapshot(engine).visuals.orbTile).toEqual(expectedTile);
        expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'orbSpawn', position: expectedTile }));
      }
      if (attempt === 0) engine.reset(undefined, runConfig);
    }
  });

  // duke-awakened-packet-data-2.txt:11079–11080: a westbound orb removed at (26, 51), 179 at (25, 51).
  it('sounds the end of an uninterrupted sweep one tile past the lane, in either direction', () => {
    const engine = createDukeRun('orbs', true, 19);
    const { repeatInterval } = DUKE_WEST_ORB_CAPTURE;
    const lane = ORB_LANE.east - ORB_LANE.west;
    const sweeps = [
      { spawnTick: 3, lastTile: [ORB_LANE.east, ORB_LANE.y], soundTile: [ORB_LANE.east + 1, ORB_LANE.y] },
      {
        spawnTick: 3 + 3 * repeatInterval,
        lastTile: [ORB_LANE.west, ORB_LANE.y],
        soundTile: [ORB_LANE.west - 1, ORB_LANE.y],
      },
    ];
    for (const { spawnTick, lastTile, soundTile } of sweeps) {
      advanceTo(engine, spawnTick + lane, [31, 45]);
      expect(snapshot(engine).visuals.orbTile).toEqual(lastTile);
      expect(audioCues(engine).filter((event) => 'cue' in event && event.cue === 'orbEnd')).toEqual([]);
      advanceTo(engine, spawnTick + lane + 1, [31, 45]);
      expect(snapshot(engine).visuals.orbTile).toBeNull();
      expect(snapshot(engine).visuals.orbBursts).toContainEqual({ tick: spawnTick + lane + 1, tile: lastTile });
      expect(audioCues(engine)).toContainEqual(
        expect.objectContaining({ cue: 'orbEnd', tick: spawnTick + lane + 1, position: soundTile }),
      );
      expect(audioCues(engine)).not.toContainEqual(expect.objectContaining({ cue: 'orbHit' }));
    }
  });

  it('winds up again four ticks after a basic attack in enrage', () => {
    const engine = createDukeRun('enrage');
    advanceTo(engine, 4, [31, 51]);
    expect(snapshot(engine).visuals.hazards).toContainEqual(expect.objectContaining({ kind: 'slam', impactTick: 6 }));
    advanceTo(engine, 7, [31, 51]);
    expect(snapshot(engine).visuals.pose).toEqual({ clip: 'slam', startTick: 4 });
    advanceTo(engine, 8, [31, 51]);
    expect(snapshot(engine).visuals.pose).toEqual({ clip: 'slam', startTick: 8 });
  });

  it('reports the volley spit waits as the attack timer interval', () => {
    const engine = createDukeRun('vents');
    const timer = () => engine.getState().npcs[0].attackTimer;
    advanceTo(engine, 5);
    expect(audioCues(engine)).toContainEqual(expect.objectContaining({ cue: 'ventLaunch' }));
    expect(timer()).toEqual({ nextAttackTick: 8, attackSpeed: 3 });
    advanceTo(engine, 8);
    expect(timer()).toEqual({ nextAttackTick: 10, attackSpeed: 2 });
  });

  it('allows standard attack targeting and clears encounter hazards on victory', () => {
    const engine = createDukeRun('enrage');
    engine.setEquipment({ weapon: 29589 });
    engine.setAttackTarget(WARDEN_ID);
    advanceTo(engine, 1);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'attack_started', sourceId: 'player', targetId: WARDEN_ID, weaponId: 29589 }),
    );
    advanceTo(engine, 12);
    expect(snapshot(engine).visuals.hazards.length).toBeGreaterThan(0);
    engine.setBossHp(0);
    // The practice kill starts Duke's death sequence, and the eyes', on tick 12 itself.
    expect(snapshot(engine).visuals.doorEyes).toEqual({ deathTick: 12 });
    advanceTo(engine, 14);
    expect(engine.getState().encounterOutcome.phase).toBe('victory');
    // Only the door eyes' death transition and the orb graphics still playing out remain, and the
    // terminal snapshot shows the eyes dead.
    const { orbBursts: _bursts, orbWarnings: _warnings, ...visuals } = snapshot(engine).visuals;
    expect(visuals).toEqual({ hazards: [], orbTile: null, doorEyes: { deathTick: 12 } });
    expect(eyeLocIds(engine)).toEqual(new Set(DUKE_DEAD_EYE_LOC_IDS));
  });

  // duke-awakened-packet-data-2.txt:19234 (a 382 warning on K-2) and :19302 (a 379 burst on K): both
  // play out after the kill, and the warned orb never comes.
  it('lets orb bursts and warnings play out after the kill, and spawns no more orbs', () => {
    /** Seed 19 sends orbs from the west; the player's swings at (31, 51) land on even ticks. */
    const killOn = (kill: number) => {
      const engine = createDukeRun('orbs', true, 19);
      engine.setAttackTarget(WARDEN_ID);
      const random = mockCombatRolls(engine).mockReturnValue(0.999);
      try {
        advanceTo(engine, kill - 2);
        engine.setBossHp(1);
        random.mockReturnValue(0);
        advanceTo(engine, kill);
      } finally {
        random.mockRestore();
      }
      expect(engine.getState().npcs[0].alive).toBe(false);
      expect(engine.getState().damageHistory).toContainEqual(
        expect.objectContaining({ targetId: WARDEN_ID, tick: kill, hpAfter: 0 }),
      );
      return engine;
    };
    const orbVisuals = (engine: SimulationEngine) => {
      const { orbTile, orbBursts = [], orbWarnings = [] } = snapshot(engine).visuals;
      return { orbTile, orbBursts, orbWarnings };
    };

    // The contact burst of tick 9 still plays on the kill tick, then runs out.
    const afterBurst = killOn(10);
    expect(orbVisuals(afterBurst)).toEqual({
      orbTile: null,
      orbBursts: [{ tick: 9, tile: [31, 51] }],
      orbWarnings: [],
    });
    advanceTo(afterBurst, 11);
    expect(orbVisuals(afterBurst).orbBursts).toEqual([]);

    // The warning of tick 12 keeps playing, but its orb, due on 15, never spawns.
    const warned = killOn(14);
    const warning = { tick: 12, tile: [ORB_LANE.west, ORB_LANE.y] };
    for (const tick of [14, 15, 16]) {
      advanceTo(warned, tick);
      expect(orbVisuals(warned)).toEqual({ orbTile: null, orbBursts: [], orbWarnings: [warning] });
      expect(audioCues(warned)).not.toContainEqual(expect.objectContaining({ cue: 'orbSpawn' }));
    }
  });

  // duke-awakened-packet-data-2.txt:420 and -1(incomplete).txt:1361: the wake tick's message. "Duke is
  // waking up." answers a Feed while the meter is full (-1:1321–1328); P2's fill (-2:376–415) has none.
  it('announces the wake on its tick, and answers no Feed while one Feed a tick fills the meter', () => {
    const engine = createDukeRun();
    const front: Coordinate = [28, 51];
    const inventory = createEmptyInventory();
    inventory[0] = { id: ARDER_MUSCA_POISON_ITEM_ID };
    engine.setInventory(inventory);
    const messages = () =>
      engine.getLastTickEvents().flatMap((event) => (event.type === 'game_message' ? [event.segments] : []));
    advanceTo(engine, 2, front);
    for (const tick of [3, 4, 5, 6]) {
      // The Feed on 6 comes after the fill, but Duke wakes first in that tick's turns.
      engine.applyAction({ type: 'npcInteraction', targetId: WARDEN_ID });
      advanceTo(engine, tick, front);
      if (tick < 6) expect(messages()).toEqual([]);
    }
    // The meter filled on 5, silently.
    expect(snapshot(engine).visuals.pose).toEqual({ clip: 'wake', startTick: 6 });
    expect(messages()).toEqual([[{ text: 'Duke Sucellus awakens...', color: '#ff289d' }]]);
  });

  // The Awakened infobox: `poisonresistance = 0` (https://oldschool.runescape.wiki/w/Duke_Sucellus).
  it('can be poisoned by a poisoned weapon', () => {
    const engine = createDukeRun('enrage');
    engine.setEquipment({ weapon: 5698 }); // Dragon dagger(p++)
    engine.setAttackTarget(WARDEN_ID);
    const random = mockCombatRolls(engine).mockReturnValue(0);
    try {
      advanceTo(engine, 8, [31, 51]);
    } finally {
      random.mockRestore();
    }
    const duke = engine['worldState'].getNpc(WARDEN_ID);
    expect(duke?.poison).toMatchObject({ sourceId: 'player', severity: 30 });
    const poisonedOn = (duke?.poison?.nextPulseTick ?? 0) - 30;
    engine.setAttackTarget(null);
    advanceTo(engine, poisonedOn + 30, [31, 45]);
    expect(engine.getState().damageHistory).toContainEqual(
      expect.objectContaining({ targetId: WARDEN_ID, tick: poisonedOn + 30, effectiveDamage: 6 }),
    );
  });

  it('opens the eyes again when the practice HP bar revives Duke', () => {
    const engine = createDukeRun('enrage');
    advanceTo(engine, 3);
    engine.setBossHp(0);
    expect(snapshot(engine).visuals.doorEyes).toEqual({ deathTick: 3 });
    engine.setBossHp(ENRAGE_HP);
    expect(engine.getState().npcs[0].alive).toBe(true);
    expect(snapshot(engine).visuals.doorEyes).toBeUndefined();
    advanceTo(engine, 8);
    expect(eyeLocIds(engine)).toEqual(new Set(DUKE_AWAKE_EYE_LOC_IDS));
  });

  // duke-awakened-packet-data-2.txt:426–467 (wake), and :19286–19352 for a kill on K = tick 5593:
  // the lethal splat on K (:19294), Duke's death sequence and the eyes' on K+1 (:19326–19334), the
  // dead eyes on K+3 (:19347–19352).
  it("wakes the door eyes with Duke and starts both deaths the tick after the lethal hit, Duke's turns unchanged", () => {
    const engine = createDukeRun();
    const front: Coordinate = [28, 51];
    const inventory = createEmptyInventory();
    inventory[0] = { id: ARDER_MUSCA_POISON_ITEM_ID };
    engine.setInventory(inventory);
    advanceTo(engine, 2, front);
    for (const tick of [3, 4, 5]) {
      engine.applyAction({ type: 'npcInteraction', targetId: WARDEN_ID });
      advanceTo(engine, tick, front);
    }
    expect(snapshot(engine).visuals.doorEyes).toBeUndefined();
    advanceTo(engine, 6, front);
    expect(snapshot(engine).visuals.pose).toEqual({ clip: 'wake', startTick: 6 });
    expect(snapshot(engine).visuals.doorEyes).toEqual({ wakeTick: 6 });

    // Missing swings until the one that lands on tick 16, the tick Duke's next slam winds up.
    engine.setAttackTarget(WARDEN_ID);
    const random = mockCombatRolls(engine).mockReturnValue(0.999);
    const dukeActions = () =>
      audioCues(engine).flatMap((event) => ('cue' in event && event.cue !== 'dukeHit' ? [event.cue] : []));
    try {
      advanceTo(engine, 14, front);
      // The swing that lands on 16 is rolled at its launch on 15.
      engine.setBossHp(1);
      random.mockReturnValue(0);
      advanceTo(engine, 15, front);
      expect(engine.getState().npcs[0].attackTimer?.nextAttackTick).toBe(16);
      advanceTo(engine, 16, front);
    } finally {
      random.mockRestore();
    }
    const kill = 16;
    const duke = () => engine.getState().npcs[0];
    expect(engine.getState().damageHistory).toContainEqual(
      expect.objectContaining({ targetId: WARDEN_ID, tick: kill, hpAfter: 0 }),
    );
    // Death itself is immediate: no windup on K, and the outcome is anchored to K as before.
    expect(duke().alive).toBe(false);
    expect(dukeActions()).toEqual([]);
    expect(engine.getState().encounterOutcome).toMatchObject({
      phase: 'resolving',
      decisiveTick: kill,
      completionTick: kill + 2,
    });
    // Only its presentation waits a tick: Duke's clip, the eyes and the death roar.
    expect(duke().deathAnimationTick).toBe(kill + 1);
    expect(snapshot(engine).visuals.doorEyes).toEqual({ wakeTick: 6, deathTick: kill + 1 });
    expect(eyeLocIds(engine)).toEqual(new Set(DUKE_AWAKE_EYE_LOC_IDS));

    advanceTo(engine, kill + 1, front);
    expect(dukeActions()).toEqual(['defeat']);
    expect(engine.getLastTickEvents()).not.toContainEqual(
      expect.objectContaining({ type: 'attack_started', sourceId: WARDEN_ID }),
    );
    advanceTo(engine, kill + 2, front);
    expect(engine.getState().encounterOutcome.phase).toBe('victory');
    expect(engine.canAdvance()).toBe(false);
    // The run ends on K+2, a tick before the dead eyes replace the dying ones, so its last
    // snapshot shows them dying.
    expect(eyeLocIds(engine)).toEqual(new Set(DUKE_AWAKE_EYE_LOC_IDS));
    engine.reset();
    expect(snapshot(engine).visuals.doorEyes).toBeUndefined();
  });

  it('opens a later phase with awake door eyes and no wake transition', () => {
    const engine = createDukeRun('enrage');
    advanceTo(engine, 3);
    expect(engine.getState().npcs[0].npcTypeId).toBe(DUKE_NPC_ID);
    expect(snapshot(engine).visuals.doorEyes).toBeUndefined();
  });
});
