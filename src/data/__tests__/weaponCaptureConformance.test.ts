import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from '../../audio/AudioEngine';
import { coreAudioRules } from '../../audio/coreAudioRules';
import { EventAudioPlayer } from '../../audio/EventAudioPlayer';
import type { NpcActor } from '../../core/actors/NpcActor';
import type { PlayerActor } from '../../core/actors/PlayerActor';
import { CombatSystem } from '../../core/combat/CombatSystem';
import type { PlayerAutoAttackDeps } from '../../core/combat/player/PlayerAutoAttackSystem';
import { processPlayerAutoAttack } from '../../core/combat/player/PlayerAutoAttackSystem';
import { setArenaConfig } from '../../core/constants';
import { TickEvents } from '../../core/events/TickEvents';
import { type GameEvent, isCoreEvent } from '../../core/events/types';
import { WorldState } from '../../core/WorldState';
import type { ReplayEffectSourceFrame } from '../../render/core/replayEffectContext';
import { describePlayerPrimaries } from '../../render/core/replayPrimaryCues';
import { describePlayerEffects, projectileEndCycle } from '../../render/effects/playerEffectDescriptors';
import { getWeaponCategory } from '../../types/attackStyles';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyStats } from '../../types/equipmentStats';
import { createDefaultSpecialAttack } from '../../types/playerState';
import { BLUE_MOON_SPEAR_SPECIAL, BLUE_MOON_SPEAR_WIELD_SOUND } from './fixtures/blueMoonSpearCapture';
import { CAPTURED_ATTACKS, type CapturedAttack } from './fixtures/weaponSoulreaperTridentsAttacks';

/**
 * Every attack in the capture, replayed through the real attack system and then through the same
 * presentation the app uses: the audio rules, the replay animation cues and the effect descriptors.
 * Tables alone cannot catch a rule that is right but never reached, or a swing sound that a special
 * also plays.
 *
 * The player stands one tile south of a POH combat dummy throughout. `com_mode` is the style
 * button: 0-3, with the last button of a three- or two-style weapon in slot 3.
 */
const CAPTURE =
  'weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt';
const PLAYER_TILE: [number, number] = [10, 9];
const DUMMY_TILE: [number, number] = [10, 10];

function styleIndex(weaponId: number, comMode: number): number {
  const styles = getWeaponCategory(weaponId).styles.length;
  return comMode === 3 ? styles - 1 : Math.min(comMode, styles - 2);
}

function attacker(
  weaponId: number,
  selectedAttackStyleIndex: number,
  special: boolean,
  wearing: Partial<PlayerActor['equipment']> = {},
): PlayerActor {
  return {
    id: 'player',
    kind: 'player',
    alive: true,
    position: PLAYER_TILE,
    previousPosition: PLAYER_TILE,
    facing: 0,
    size: 1,
    vitals: { hp: 99, maxHp: 99 },
    movementPath: [],
    isMoving: false,
    isRunning: false,
    history: new Map(),
    activePrayer: null,
    boostPrayers: [],
    independentPrayers: [],
    prayerState: { points: 99, maxPoints: 99, drainCounter: 0, activePrayers: [], prayerActivationTicks: {} },
    stats: Object.fromEntries(
      ['attack', 'strength', 'defence', 'ranged', 'magic', 'prayer', 'hitpoints', 'agility'].map((skill) => [
        skill,
        { current: 99, max: 99 },
      ]),
    ),
    specialAttack: createDefaultSpecialAttack(),
    combatTimers: { markOfDarknessActiveTicks: 0, statBoostDecayTick: 100 },
    inventory: Array(28).fill(null),
    combatSupplies: createEmptyCombatSupplies(),
    isRunEnabled: true,
    isSpecialAttackActive: special,
    runEnergy: { energy: 10000 },
    ctrlClickOverride: false,
    equipment: { ...wearing, weapon: weaponId },
    equipmentStats: createEmptyStats(),
    cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
    pendingInputOps: [],
    quickPrayersActive: false,
    activeEffects: [],
    attackTarget: 'dummy',
    autoAttackPause: null,
    selectedAttackStyleIndex,
    pendingConflictionAttack: null,
    manualCastSpell: null,
    attackInteractionActive: true,
    xpCounters: {},
  } as unknown as PlayerActor;
}

const DUMMY = {
  id: 'dummy',
  kind: 'npc',
  alive: true,
  position: DUMMY_TILE,
  previousPosition: DUMMY_TILE,
  facing: 0,
  size: 1,
  vitals: { hp: 10_000, maxHp: 10_000 },
  combat: { attackSpeed: 4, attackStyle: 'melee', attackRange: 1, nextActionTick: 0, targetId: null, animations: {} },
  npcTypeId: 2668,
  formulaStats: {
    levels: { attack: 1, strength: 1, defence: 1, ranged: 1, magic: 1 },
    offensive: { atk: 0, ranged: 0, magic: 0, str: 0, rangedStr: 0, magicStr: 0 },
    defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
  },
} as unknown as NpcActor;

/** Every event of the attack the real attack system launches on `tick`, with its `attack_started`. */
function launchAt(
  weaponId: number,
  tick: number,
  selectedAttackStyleIndex: number,
  special: boolean,
  wearing: Partial<PlayerActor['equipment']> = {},
): { readonly started: Extract<GameEvent, { type: 'attack_started' }>; readonly events: readonly GameEvent[] } {
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  const player = attacker(weaponId, selectedAttackStyleIndex, special, wearing);
  const world = new WorldState();
  world.tick = tick;
  world.actors.set(player.id, player);
  world.actors.set(DUMMY.id, { ...DUMMY, vitals: { ...DUMMY.vitals } });
  const deps: PlayerAutoAttackDeps = {
    world,
    tickEvents: new TickEvents(),
    combatSystem: new CombatSystem(),
    infiniteHealth: true,
    onDamageApplied: () => {},
    combatSupplies: createEmptyCombatSupplies(),
    lookupItemStats: () => createEmptyStats(),
    // Every roll lands: the capture's splats are all max hits.
    random: () => 0,
  };
  deps.tickEvents.setTick(tick);
  processPlayerAutoAttack(player, deps);
  const events = deps.tickEvents.flush();
  const started = events.find((event) => isCoreEvent(event, 'attack_started'));
  if (!started || !isCoreEvent(started, 'attack_started')) throw new Error(`No attack launched at ${tick}`);
  expect(started.usingSpecialAttack === true, `special at ${tick}`).toBe(special);
  return { started, events };
}

/** The attack the real attack system launches for one captured swing. */
function launch(weaponId: number, attack: CapturedAttack): Extract<GameEvent, { type: 'attack_started' }> {
  return launchAt(weaponId, attack.tick, styleIndex(weaponId, attack.comMode), attack.special).started;
}

/** The player's sounds for `event`, as `[id, delay in client cycles]` sorted by id. */
function playedSounds(event: GameEvent): (readonly [number, number])[] {
  const play = vi.fn();
  const audio = new EventAudioPlayer({ play } as unknown as AudioEngine, coreAudioRules);
  audio.onEvents([event], PLAYER_TILE);
  return play.mock.calls
    .map(([id, options]) => [id, Math.round((options.delayMs ?? 0) / 20)] as const)
    .sort((left, right) => left[0] - right[0]);
}

function frameOf(weaponId: number, event: GameEvent): ReplayEffectSourceFrame {
  return {
    state: {
      currentTick: event.tick,
      playerPosition: PLAYER_TILE,
      primaryNpcPosition: DUMMY_TILE,
      primaryNpcSize: 1,
      playerEquipment: { weapon: weaponId },
      npcs: [],
    },
    events: [event],
  } as unknown as ReplayEffectSourceFrame;
}

afterEach(() => {
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  vi.restoreAllMocks();
});

const ATTACKS = CAPTURED_ATTACKS;
const CASES = ATTACKS.flatMap((attack) => attack.weaponIds.map((weaponId) => ({ weaponId, ...attack })));

describe(`every attack in capture ${CAPTURE}`, () => {
  it('reads 28 swings, three of them specials', () => {
    expect(ATTACKS).toHaveLength(28);
    expect(ATTACKS.filter((attack) => attack.special).map((attack) => attack.tick)).toEqual([473, 522, 551]);
  });

  it.each(CASES)('plays tick $tick ($weaponId, com_mode $comMode) as captured', (attack) => {
    const event = launch(attack.weaponId, attack);

    // On the swing tick, landing a melee splat one tick later and a trident's two.
    expect(event.tick).toBe(attack.tick);
    expect(attack.tick + (event.impactDelayTicks ?? 0)).toBe(attack.splatTick);

    expect(playedSounds(event)).toEqual(attack.sounds);

    const frame = frameOf(attack.weaponId, event);
    const swing = describePlayerPrimaries(frame).find((cue) => cue.kind === 'attack');
    expect(swing?.sequenceIds[0]).toBe(attack.sequence);

    const effects = describePlayerEffects(frame);
    const graphic = effects.find((effect) => effect.kind === 'graphic');
    expect(graphic ? [graphic.spotAnimId, graphic.height] : null).toEqual(attack.playerGraphic);

    const projectile = effects.find((effect) => effect.kind === 'projectile');
    if (attack.projectile === null) {
      expect(projectile).toBeUndefined();
      expect(attack.impact).toBeNull();
      return;
    }
    if (projectile?.kind !== 'projectile') expect.fail(`Expected a projectile at ${attack.tick}`);
    expect({
      id: projectile.visuals.projectileId,
      start: projectile.visuals.projectileStartDelay,
      end: projectileEndCycle(projectile) - attack.tick * 30,
      angle: projectile.visuals.projectileSlope,
      progress: projectile.timing?.progress,
      heights: [projectile.visuals.projectileStartHeight, projectile.visuals.projectileEndHeight],
    }).toEqual(attack.projectile);
    // The impact graphic lands with the projectile.
    expect([
      projectile.visuals.hitSpotanim,
      projectileEndCycle(projectile) - attack.tick * 30,
      projectile.visuals.hitSpotanimHeight,
    ]).toEqual(attack.impact);
  });
});

describe('the Blue Moon spear in capture yama-bluemoonspear-full-session-packet-data.txt', () => {
  const SPEAR = 28988;
  const BLUE_MOON_SET = { head: 29019, body: 29013, legs: 29016 };
  const style = (name: string) => getWeaponCategory(SPEAR).styles.findIndex((option) => option.name === name);
  const swingOf = (event: GameEvent) =>
    describePlayerPrimaries(frameOf(SPEAR, event)).find((cue) => cue.kind === 'attack')?.sequenceIds[0];

  it('plays Break Shackles as captured on Swipe: clip, target graphic, sound, splat tick and experience', () => {
    const special = BLUE_MOON_SPEAR_SPECIAL;
    const { started, events } = launchAt(SPEAR, special.tick, style('Swipe'), true, BLUE_MOON_SET);
    expect(started.tick + (started.impactDelayTicks ?? 0)).toBe(special.splatTick);
    expect(playedSounds(started)).toEqual(special.sounds);
    expect(swingOf(started)).toBe(special.sequence);
    const graphic = describePlayerEffects(frameOf(SPEAR, started)).find(
      (effect) => effect.kind === 'impact' && effect.key.endsWith('-target-graphic'),
    );
    if (graphic?.kind !== 'impact') expect.fail('No target graphic');
    expect({
      spotAnimId: graphic.spotAnimId,
      delayCycles: Math.round((graphic.startTick - started.tick) * 30),
      height: graphic.height,
    }).toEqual(special.targetGraphic);
    const xp = events.find((event) => isCoreEvent(event, 'xp_drop'));
    if (!xp || !isCoreEvent(xp, 'xp_drop')) expect.fail('No experience for the special');
    expect(xp.skills.map((delta) => delta.skill).sort()).toEqual([...special.experienceSkills].sort());
  });

  // Fend: the special's captured clip and sound ("uses the Fend animation"). Jab and Swipe: the
  // Zamorakian spear's stab and slash, UNVERIFIED (weaponAnimations.ts, coreAudioRules.ts).
  it.each([
    { name: 'Fend', sequence: BLUE_MOON_SPEAR_SPECIAL.sequence, sound: 2555 },
    { name: 'Jab', sequence: 1711, sound: 2562 },
    { name: 'Swipe', sequence: 1712, sound: 2556 },
  ])('swings $name with clip $sequence and sound $sound', ({ name, sequence, sound }) => {
    const { started } = launchAt(SPEAR, BLUE_MOON_SPEAR_SPECIAL.tick, style(name), false);
    expect(started.tick + (started.impactDelayTicks ?? 0)).toBe(BLUE_MOON_SPEAR_SPECIAL.splatTick);
    expect(playedSounds(started)).toEqual([[sound, 0]]);
    expect(swingOf(started)).toBe(sequence);
  });

  it('wields with the captured sound', () => {
    const play = vi.fn();
    const audio = new EventAudioPlayer({ play } as unknown as AudioEngine, coreAudioRules);
    audio.onEvents(
      [{ type: 'item_equipped', tick: 876, slot: 'weapon', itemId: SPEAR, equipSound: 'fun' } as GameEvent],
      PLAYER_TILE,
    );
    expect(play.mock.calls.map(([id]) => id)).toEqual([BLUE_MOON_SPEAR_WIELD_SOUND]);
  });
});
