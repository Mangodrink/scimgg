import { describe, expect, it } from 'vitest';
import { getEquipmentCatalog } from '../../../../data/equipmentCatalog';
import { EQUIPMENT_COMBAT_FAMILIES } from '../../../../data/equipmentCombatFamilies';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats } from '../../../../types/equipmentStats';
import { createEmptyInventory } from '../../../../types/inventory';
import { createDefaultTimers } from '../../../../types/playerState';
import { resolveAttackResources } from '../../attackResources';
import { CALC_GAPS } from '../../combatGaps';
import { hitChance, type NpcFormulaActor, type PlayerFormulaActor } from '../../formulas';
import { type PlayerAttackProfile, planPlayerAttack } from '../../playerAttackPlanning';
import type { FormulaRatio } from '../../playerAttackProfiles';
import type { ReadyPlayerAttackPlan } from '../../playerAttackTypes';
import { getEffectiveCombatParams, getFormulaStyle, getRangedDefenceType } from '../../weaponCombatData';
import { planFirstPartyPlayerAttack } from '../firstPartyPlayerAttack';
import { selectPlayerAttackProfile } from '../playerAttackProfileSelection';

describe.each(EQUIPMENT_COMBAT_FAMILIES)('profile family $baseId', ({ baseId, variantIds }) => {
  it.each(variantIds)('preserves ordinary and special capability when item %i is cosmetic', (variantId) => {
    for (const isSpecialAttack of [false, true]) {
      const input = { weaponId: baseId, targetSize: 3, isSpecialAttack, formulaStyle: getFormulaStyle(baseId) };
      expect(selectPlayerAttackProfile({ ...input, weaponId: variantId })).toEqual(selectPlayerAttackProfile(input));
    }
  });
});

describe('state-specific equipment bonuses', () => {
  it.each(
    EQUIPMENT_COMBAT_FAMILIES.filter(({ baseId }) => [11864, 11865, 25177, 26674].includes(baseId)),
  )('retains Slayer source $baseId bonuses for every cosmetic', ({ baseId, variantIds }) => {
    const input = { weaponId: 9185, targetSize: 1, isSpecialAttack: false, formulaStyle: 'ranged' as const };
    for (const headId of [baseId, ...variantIds]) {
      const profile = selectPlayerAttackProfile({ ...input, headId });
      expect(profile).toEqual(selectPlayerAttackProfile({ ...input, headId: baseId }));
      expect(profile).toMatchObject({
        maxHit: baseId === 11864 ? { kind: 'base' } : { kind: 'staged', stages: [{ numerator: 23, denominator: 20 }] },
      });
    }
  });

  it.each([
    { headId: 27705, bodyId: 27697, legsId: 27701, accuracy: 130, damage: 230 },
    { headId: 33031, bodyId: 33023, legsId: 33027, accuracy: 130, damage: 230 },
    { headId: 27707, bodyId: 27699, legsId: 27703, accuracy: 100, damage: 200 },
  ])('keeps active and inactive crystal bonuses separate for head $headId', ({
    headId,
    bodyId,
    legsId,
    accuracy,
    damage,
  }) => {
    const profile = selectPlayerAttackProfile({
      weaponId: 25888,
      targetSize: 3,
      isSpecialAttack: false,
      headId,
      bodyId,
      legsId,
    });
    expect(profile).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: damage, denominator: 200 }] },
      hit: { accuracy: { attackRollStages: [{ numerator: accuracy, denominator: 100 }] } },
    });
  });
});

const SCYTHE_IDS = [22325, 22486, 25736, 25738, 25739, 25741, 28543, 28545] as const;
const DUAL_MACUAHUITL_IDS = [28997, 29850] as const;
const ORDINARY_ATTACK_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'base' },
  hit: {
    accuracy: { kind: 'standard' },
    damage: { kind: 'uniformToMaxHit' },
  },
};

const SPECIAL_PROFILE_CASES = [
  {
    weaponIds: [1215, 1231, 5680, 5698],
    profile: {
      kind: 'independentMultiHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 23, denominator: 20 }] },
      accuracy: { kind: 'standard', attackRollStages: [{ numerator: 23, denominator: 20 }] },
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 1 },
      ],
    },
  },
  {
    weaponIds: [13265, 13267, 13269, 13271],
    profile: {
      kind: 'independentMultiHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 17, denominator: 20 }] },
      accuracy: { kind: 'standard', attackRollStages: [{ numerator: 5, denominator: 4 }] },
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 1 },
      ],
    },
  },
  {
    // /w/Dragon_warhammer: +50% damage, no accuracy bonus.
    weaponIds: [13576],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 3, denominator: 2 }] },
      hit: {
        accuracy: { kind: 'standard' },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    weaponIds: [11804, 20370],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 121, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    weaponIds: [11802, 20368],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 11, denominator: 8 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 5, denominator: 4 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    weaponIds: [12926],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 3, denominator: 2 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    weaponIds: [21003, 27100],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 5, denominator: 4 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    weaponIds: [31113],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 13, denominator: 10 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    // /w/Arkan_blade § Special attack: one hit with 50% increased accuracy and damage.
    weaponIds: [30955],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 3, denominator: 2 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 3, denominator: 2 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
] as const satisfies readonly {
  readonly weaponIds: readonly number[];
  readonly profile: PlayerAttackProfile;
}[];

const SPECIAL_PROFILE_ID_CASES = SPECIAL_PROFILE_CASES.flatMap(({ weaponIds, profile }) =>
  weaponIds.map((weaponId) => ({ weaponId, profile })),
);

const ATTACKER: PlayerFormulaActor = {
  kind: 'player',
  levels: { attack: 99, strength: 99, defence: 99, ranged: 99, magic: 99 },
  stance: 'Controlled',
};

const TARGET: NpcFormulaActor = {
  kind: 'npc',
  levels: { attack: 1, strength: 1, defence: 80, ranged: 1, magic: 80 },
  offensive: { atk: 0, str: 0, ranged: 0, rangedStr: 0, magic: 0, magicStr: 0 },
  defensive: { stab: 36, slash: 20, crush: 36, rangedLight: 36, rangedStandard: 36, rangedHeavy: 36, magic: 36 },
};

function selectedProfile(weaponId: number | undefined, targetSize: number): PlayerAttackProfile {
  const profile = selectPlayerAttackProfile({ weaponId, targetSize, isSpecialAttack: false });
  if (profile === null) throw new TypeError('Expected a selected player attack profile');
  return profile;
}

function selectedSpecialProfile(weaponId: number): PlayerAttackProfile {
  const profile = selectPlayerAttackProfile({ weaponId, targetSize: 5, isSpecialAttack: true });
  if (profile === null) throw new TypeError('Expected a selected special attack profile');
  return profile;
}

function compile(profile: PlayerAttackProfile): ReadyPlayerAttackPlan {
  const plan = planPlayerAttack({
    attacker: ATTACKER,
    target: TARGET,
    formulaStyle: 'melee_slash',
    equipmentStats: { ...createEmptyStats(), attackSlash: 100, meleeStrength: 176 },
    prayerMultipliers: {
      attack: 1,
      strength: 1,
      defence: 1,
      ranged: 1,
      rangedStrength: 1,
      magic: 1,
      magicDamage: 1,
    },
    attackSpeedTicks: 5,
    delivery: { style: 'melee', attackKind: 'melee_slash', impactDelayTicks: 3 },
    application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
    profile,
    rangedDefenceType: 'standard',
  });
  if (plan.kind !== 'ready') throw new TypeError('Expected a ready player attack plan');
  return plan;
}

describe('selectPlayerAttackProfile', () => {
  it('compiles Voidwaker from the ordinary melee maximum with guaranteed accuracy', () => {
    const plan = compile(selectedSpecialProfile(27690));
    expect(plan.hits[0].damage).toEqual({ kind: 'uniform', minimumInclusive: 20, maximumInclusive: 61 });
    expect(plan.hits[0].accuracy).toMatchObject({ kind: 'guaranteed' });
  });
  it('returns null when a special attack has no registered weapon', () => {
    expect(selectPlayerAttackProfile({ weaponId: undefined, targetSize: 3, isSpecialAttack: true })).toBeNull();
  });

  it.each([
    { weaponId: 4153, gap: CALC_GAPS.ANIMATION_ONLY_SPECIAL },
    { weaponId: 29000, gap: CALC_GAPS.ECLIPSE_SPECIAL_FORMULA },
  ])('returns an explicit unsupported plan profile for registered special $weaponId', ({ weaponId, gap }) => {
    expect(selectPlayerAttackProfile({ weaponId, targetSize: 3, isSpecialAttack: true })).toEqual({
      kind: 'unsupported',
      gaps: [gap],
    });
  });

  describe("Osmumten's fang — Eviscerate", () => {
    it.each([26219, 27246])('plans item %i as a double-rolled +50% accuracy stab', (weaponId) => {
      const plan = compile(selectedSpecialProfile(weaponId));
      const ordinary = compile(ORDINARY_ATTACK_PROFILE);
      expect(plan.hits).toHaveLength(1);
      // The 41 ordinary max hit stays the top; the floor is 15% of it, floored.
      expect(plan.hits[0].damage).toEqual({ kind: 'uniform', minimumInclusive: 6, maximumInclusive: 41 });
      const chance = (p: ReadyPlayerAttackPlan) => (p.hits[0].accuracy.kind === 'roll' ? p.hits[0].accuracy.chance : 0);
      expect(chance(plan)).toBeGreaterThan(chance(ordinary));
      expect(selectedSpecialProfile(weaponId)).toMatchObject({
        hit: { accuracy: { kind: 'doubleRoll', attackRollStages: [{ numerator: 3, denominator: 2 }] } },
      });
    });
  });

  describe("Osmumten's fang — passive", () => {
    const fang = (weaponId: number, formulaStyle: 'melee_stab' | 'melee_slash' | 'melee_crush') => {
      const profile = selectPlayerAttackProfile({ weaponId, targetSize: 1, isSpecialAttack: false, formulaStyle });
      if (profile === null) throw new TypeError('Expected a fang profile');
      return profile;
    };

    it.each([26219, 27246])('rolls item %i from floor(15%) of the max hit to the max less that', (weaponId) => {
      // 41 max: floor(6.15) = 6 to 41 - 6 = 35.
      expect(compile(fang(weaponId, 'melee_stab')).hits[0].damage).toEqual({
        kind: 'uniform',
        minimumInclusive: 6,
        maximumInclusive: 35,
      });
      expect(compile(fang(weaponId, 'melee_slash')).hits[0].damage).toEqual({
        kind: 'uniform',
        minimumInclusive: 6,
        maximumInclusive: 35,
      });
    });

    // capture weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt,
    // ticks 497-522: Eviscerate's 100% splat shows a true max of 28 and the ordinary swings top out
    // at 28 - floor(4.2) = 24, not /w/Maximum_melee_hit's floor(0.85 x 28) = 23.
    it('caps a true max of 28 at 24, as captured, while Eviscerate reaches 28', () => {
      const planAt28 = (profile: PlayerAttackProfile) => {
        const plan = planPlayerAttack({
          attacker: ATTACKER,
          target: TARGET,
          formulaStyle: 'melee_stab',
          equipmentStats: { ...createEmptyStats(), attackStab: 100, meleeStrength: 100 },
          prayerMultipliers: {
            attack: 1,
            strength: 1,
            defence: 1,
            ranged: 1,
            rangedStrength: 1,
            magic: 1,
            magicDamage: 1,
          },
          attackSpeedTicks: 4,
          delivery: { style: 'melee', attackKind: 'melee_stab', impactDelayTicks: 1 },
          application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
          profile,
          rangedDefenceType: 'standard',
        });
        if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
        expect(plan.diagnostics?.baseMaxHit).toBe(28);
        return plan.hits[0].damage;
      };
      expect(planAt28(fang(26219, 'melee_stab'))).toEqual({
        kind: 'uniform',
        minimumInclusive: 4,
        maximumInclusive: 24,
      });
      expect(planAt28(selectedSpecialProfile(26219))).toEqual({
        kind: 'uniform',
        minimumInclusive: 4,
        maximumInclusive: 28,
      });
    });

    it("matches the article's 60 max hit rolling 9 to 51", () => {
      const plan = planPlayerAttack({
        attacker: { ...ATTACKER, levels: { ...ATTACKER.levels, strength: 118 }, stance: 'Aggressive' },
        target: TARGET,
        formulaStyle: 'melee_stab',
        equipmentStats: { ...createEmptyStats(), attackStab: 100, meleeStrength: 181 },
        prayerMultipliers: {
          attack: 1,
          strength: 1.23,
          defence: 1,
          ranged: 1,
          rangedStrength: 1,
          magic: 1,
          magicDamage: 1,
        },
        attackSpeedTicks: 5,
        delivery: { style: 'melee', attackKind: 'melee_stab', impactDelayTicks: 1 },
        application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
        profile: fang(26219, 'melee_stab'),
        rangedDefenceType: 'standard',
      });
      if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
      expect(plan.diagnostics?.baseMaxHit).toBe(60);
      expect(plan.hits[0].damage).toEqual({ kind: 'uniform', minimumInclusive: 9, maximumInclusive: 51 });
    });

    it('rolls accuracy twice on a stab only', () => {
      const plan = compile(fang(26219, 'melee_stab'));
      const a = plan.diagnostics?.baseAttackRoll ?? 0;
      const d = plan.diagnostics?.baseDefenceRoll ?? 0;
      // The article's closed form for either of two rolls beating one defence roll.
      const wiki =
        a >= d ? 1 - ((d + 2) * (2 * d + 3)) / (6 * (a + 1) ** 2) : (a * (4 * a + 5)) / (6 * (a + 1) * (d + 1));
      expect(plan.hits[0].accuracy).toEqual({ kind: 'roll', chance: wiki });
      expect(fang(26219, 'melee_stab')).toMatchObject({ hit: { accuracy: { kind: 'doubleRoll' } } });
      expect(fang(26219, 'melee_slash')).toMatchObject({ hit: { accuracy: { kind: 'standard' } } });
      expect(fang(26219, 'melee_crush')).toMatchObject({ hit: { accuracy: { kind: 'standard' } } });
    });
  });

  describe('Soulreaper axe — Behead', () => {
    const behead = (soulreaperStacks: number) =>
      selectPlayerAttackProfile({ weaponId: 28338, targetSize: 1, isSpecialAttack: true, soulreaperStacks });

    it('adds 12% accuracy, 6% max hit and a 6%-of-max minimum per stack consumed', () => {
      expect(behead(5)).toEqual({
        kind: 'singleHit',
        maxHit: { kind: 'staged', stages: [{ numerator: 130, denominator: 100 }] },
        hit: {
          accuracy: { kind: 'standard', attackRollStages: [{ numerator: 160, denominator: 100 }] },
          damage: {
            kind: 'uniformMaxHitFractionBounds',
            minimum: { ratio: { numerator: 30, denominator: 100 }, rounding: 'floor' },
            maximum: { ratio: { numerator: 1, denominator: 1 }, rounding: 'floor' },
          },
        },
      });
      // 41 -> floor(41 x 1.30) = 53, minimum floor(53 x 0.30) = 15.
      expect(compile(behead(5)!).hits[0].damage).toEqual({
        kind: 'uniform',
        minimumInclusive: 15,
        maximumInclusive: 53,
      });
      expect(compile(behead(2)!).hits[0].damage).toEqual({
        kind: 'uniform',
        minimumInclusive: 5,
        maximumInclusive: 45,
      });
    });

    it('is an ordinary hit with no bonus at zero stacks', () => {
      expect(behead(0)).toEqual(ORDINARY_ATTACK_PROFILE);
    });

    it('shares Behead with the (o) variant', () => {
      expect(
        selectPlayerAttackProfile({ weaponId: 33335, targetSize: 1, isSpecialAttack: true, soulreaperStacks: 3 }),
      ).toEqual(behead(3));
    });
  });

  it.each(SPECIAL_PROFILE_ID_CASES)('selects the exact special profile for item $weaponId', ({ weaponId, profile }) => {
    expect(selectPlayerAttackProfile({ weaponId, targetSize: 5, isSpecialAttack: true })).toEqual(profile);
  });

  describe('burning claws — Burning barrage', () => {
    const burningBarrage = (
      overrides: Partial<Parameters<typeof selectPlayerAttackProfile>[0]> = {},
    ): PlayerAttackProfile | null =>
      selectPlayerAttackProfile({
        weaponId: 29577,
        targetSize: 5,
        isSpecialAttack: true,
        resources: { kind: 'none', source: 'none' },
        ...overrides,
      });

    it('splits the swing across three hitsplats instead of failing closed as unsupported', () => {
      expect(burningBarrage()).toMatchObject({
        kind: 'accuracyBranchedSplit',
        maxHit: { kind: 'base' },
        accuracy: { kind: 'standard' },
      });
    });

    it('carries the 5% demonbane bonus into the special on both accuracy and max hit', () => {
      expect(burningBarrage({ targetAttributes: ['demon'] })).toMatchObject({
        maxHit: { kind: 'staged', stages: [{ numerator: 105, denominator: 100 }] },
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 105, denominator: 100 }] },
      });
    });

    it('doubles that bonus against a 200% demonbane vulnerability void flare', () => {
      expect(burningBarrage({ targetAttributes: ['demon'], demonbaneVulnerability: 2 })).toMatchObject({
        maxHit: { kind: 'staged', stages: [{ numerator: 110, denominator: 100 }] },
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 110, denominator: 100 }] },
      });
    });

    it('compiles three splats whose branch totals bracket the 41 max hit at 75/50/25% to 175/150/125%', () => {
      const profile = burningBarrage();
      if (profile === null) throw new TypeError('Expected a Burning barrage profile');
      const plan = compile(profile);

      expect(plan.hits).toHaveLength(3);
      expect(plan.hits.map((hit) => hit.accuracy.kind)).toEqual([
        'whenDamagePositive',
        'whenDamagePositive',
        'whenDamagePositive',
      ]);
      expect(plan.branchSelection?.attempts.map((attempt) => attempt.total)).toEqual([
        { minimumInclusive: 30, maximumInclusive: 71 },
        { minimumInclusive: 20, maximumInclusive: 61 },
        { minimumInclusive: 10, maximumInclusive: 51 },
      ]);
    });

    it('rolls the same accuracy chance for all three attempts', () => {
      const profile = burningBarrage();
      if (profile === null) throw new TypeError('Expected a Burning barrage profile');
      const chances = compile(profile).branchSelection?.attempts.map((attempt) => attempt.chance) ?? [];

      expect(chances).toHaveLength(3);
      expect(new Set(chances).size).toBe(1);
      expect(chances[0]).toBeGreaterThan(0);
    });
  });

  it.each([
    { weaponId: 1215, maximumInclusive: [47, 47] },
    { weaponId: 13265, maximumInclusive: [34, 34] },
    { weaponId: 13576, maximumInclusive: [61] },
    { weaponId: 11804, maximumInclusive: [49] },
    { weaponId: 11802, maximumInclusive: [56] },
    { weaponId: 12926, maximumInclusive: [61] },
    { weaponId: 21003, maximumInclusive: [41] },
    { weaponId: 31113, maximumInclusive: [53] },
    { weaponId: 27665, maximumInclusive: [61] },
    { weaponId: 27679, maximumInclusive: [61] },
    { weaponId: 11808, maximumInclusive: [45] },
    { weaponId: 4151, maximumInclusive: [41] },
    { weaponId: 4587, maximumInclusive: [41] },
    { weaponId: 12006, maximumInclusive: [41] },
  ])('compiles item $weaponId with one sequentially floored maximum per hit', ({ weaponId, maximumInclusive }) => {
    const plan = compile(selectedSpecialProfile(weaponId));

    expect(plan.hits.map((hit) => hit.damage)).toEqual(
      maximumInclusive.map((maximum) => ({ kind: 'uniform', minimumInclusive: 0, maximumInclusive: maximum })),
    );
  });

  it('selects the ordinary profile for documented special weapons outside their special attack', () => {
    for (const { weaponId } of SPECIAL_PROFILE_ID_CASES) {
      expect(selectPlayerAttackProfile({ weaponId, targetSize: 3, isSpecialAttack: false })).toEqual(
        ORDINARY_ATTACK_PROFILE,
      );
    }
  });

  it('selects the ordinary single-hit profile when no weapon is equipped', () => {
    expect(selectedProfile(undefined, 1)).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard' },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    { targetSize: 1, maximumFractions: [{ numerator: 1, denominator: 1 }] },
    {
      targetSize: 2,
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 2 },
      ],
    },
    {
      targetSize: 3,
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 2 },
        { numerator: 1, denominator: 4 },
      ],
    },
    {
      targetSize: 5,
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 2 },
        { numerator: 1, denominator: 4 },
      ],
    },
  ])('selects Scythe maxima for a $targetSize x $targetSize target', ({ targetSize, maximumFractions }) => {
    expect(selectedProfile(SCYTHE_IDS[0], targetSize)).toEqual({
      kind: 'independentMultiHit',
      maxHit: { kind: 'base' },
      accuracy: { kind: 'standard' },
      maximumFractions,
    });
  });

  it.each(SCYTHE_IDS)('selects the Scythe profile for item %i', (weaponId) => {
    expect(selectedProfile(weaponId, 3)).toEqual({
      kind: 'independentMultiHit',
      maxHit: { kind: 'base' },
      accuracy: { kind: 'standard' },
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 2 },
        { numerator: 1, denominator: 4 },
      ],
    });
  });

  it.each([
    ...SCYTHE_IDS,
    ...DUAL_MACUAHUITL_IDS,
  ])('keeps a spell cast single-hit while holding item %i', (weaponId) => {
    expect(
      selectPlayerAttackProfile({
        weaponId,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Ice Barrage' },
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it('does not apply held Twisted bow modifiers to a spell cast', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 20997,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Ice Barrage' },
        targetMagicLevel: 250,
        targetMagicAttackBonus: 100,
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it.each(DUAL_MACUAHUITL_IDS)('selects the gated Dual macuahuitl profile for item %i', (weaponId) => {
    expect(selectedProfile(weaponId, 5)).toEqual({
      kind: 'secondHitIfFirstAccurate',
      maxHit: { kind: 'base' },
      first: {
        accuracy: { kind: 'standard' },
        damage: {
          kind: 'uniformMaxHitFractionBounds',
          minimum: { ratio: { numerator: 0, denominator: 1 }, rounding: 'floor' },
          maximum: { ratio: { numerator: 1, denominator: 2 }, rounding: 'floor' },
        },
      },
      second: {
        impactDelayOffsetTicks: 1,
        accuracy: { kind: 'standard' },
        damage: {
          kind: 'uniformMaxHitFractionBounds',
          minimum: { ratio: { numerator: 0, denominator: 1 }, rounding: 'ceiling' },
          maximum: { ratio: { numerator: 1, denominator: 2 }, rounding: 'ceiling' },
        },
      },
    });
  });

  it('compiles an odd Dual macuahuitl maximum into floor and ceiling halves one tick apart', () => {
    const plan = compile(selectedProfile(DUAL_MACUAHUITL_IDS[0], 1));

    expect(plan.hits.map(({ impactDelayTicks, gate, damage }) => ({ impactDelayTicks, gate, damage }))).toEqual([
      {
        impactDelayTicks: 3,
        gate: { kind: 'always' },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 20 },
      },
      {
        impactDelayTicks: 4,
        gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 21 },
      },
    ]);
  });

  it('selects the ordinary profile for every other equipped weapon', () => {
    expect(selectPlayerAttackProfile({ weaponId: 4587, targetSize: 3, isSpecialAttack: false })).toEqual(
      ORDINARY_ATTACK_PROFILE,
    );
  });

  describe('dragonbane weapons against a dragon', () => {
    const vsDragon = { targetSize: 5, isSpecialAttack: false, targetAttributes: ['dragon'] } as const;
    const DRAGON_BOLTS = { kind: 'ammo', source: 'equipped', ammoId: 21905 } as const;
    const staged = (accuracyStages: readonly FormulaRatio[], maxHitStages: readonly FormulaRatio[]) => ({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: maxHitStages },
      hit: { accuracy: { kind: 'standard', attackRollStages: accuracyStages }, damage: { kind: 'uniformToMaxHit' } },
    });

    it('multiplies the Dragon hunter lance bonus after a Slayer helmet', () => {
      const lance = { ...vsDragon, weaponId: 22978, formulaStyle: 'melee_stab' } as const;
      const dragonbane = { numerator: 120, denominator: 100 };
      const slayer = { numerator: 7, denominator: 6 };

      expect(selectPlayerAttackProfile(lance)).toEqual(staged([dragonbane], [dragonbane]));
      expect(selectPlayerAttackProfile({ ...lance, headId: 11864 })).toEqual(
        staged([slayer, dragonbane], [slayer, dragonbane]),
      );
    });

    it("adds the Dragon hunter crossbow bonus to an imbued Slayer helmet's", () => {
      const crossbow = { ...vsDragon, weaponId: 21012, formulaStyle: 'ranged', resources: DRAGON_BOLTS } as const;

      expect(selectPlayerAttackProfile(crossbow)).toEqual(
        staged([{ numerator: 130, denominator: 100 }], [{ numerator: 125, denominator: 100 }]),
      );
      // 15% + 30% accuracy and 15% + 25% damage.
      expect(selectPlayerAttackProfile({ ...crossbow, headId: 11865 })).toEqual(
        staged([{ numerator: 29, denominator: 20 }], [{ numerator: 7, denominator: 5 }]),
      );
    });

    it.each([21012, 25916, 25918])('fires Dragon hunter crossbow %i only with its bolts', (weaponId) => {
      const formulaStyle = getFormulaStyle(weaponId);
      const resolve = (equippedAmmo: { id: number } | null) =>
        resolveAttackResources({
          weaponId,
          equipment: { weapon: weaponId },
          inventory: createEmptyInventory(),
          formulaStyle,
          supplies: { ...createEmptyCombatSupplies(), equippedAmmo },
        });

      expect(formulaStyle).toBe('ranged');
      expect(resolve(null)).toEqual({ kind: 'unavailable', source: 'none' });
      const resources = resolve({ id: 21905 });
      expect(resources).toEqual(DRAGON_BOLTS);
      expect(selectPlayerAttackProfile({ ...vsDragon, weaponId, formulaStyle, resources })).toEqual(
        staged([{ numerator: 130, denominator: 100 }], [{ numerator: 125, denominator: 100 }]),
      );
    });

    it('fails the unmodeled Dragon hunter wand closed, cast or bashed', () => {
      const cast = {
        ...vsDragon,
        weaponId: 30070,
        formulaStyle: 'magic',
        resources: { kind: 'spell', source: 'none', spellId: 'Fire Surge' },
      } as const;

      expect(selectPlayerAttackProfile(cast)).toBeNull();
      expect(selectPlayerAttackProfile({ ...vsDragon, weaponId: 30070 })).toBeNull();
      expect(selectPlayerAttackProfile({ ...cast, targetAttributes: [] })).toEqual(ORDINARY_ATTACK_PROFILE);
    });
  });

  it('raises the Twisted bow Magic cap from 250 to 350 only against a xerician target', () => {
    const shot = {
      weaponId: 20997,
      targetSize: 5,
      isSpecialAttack: false,
      resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
      targetMagicLevel: 450,
    } as const;

    // Capped at 350: floor(3*350/10) = 105 -> accuracy 140% (capped), damage 250 + 10 - 12 = 248%.
    expect(selectPlayerAttackProfile({ ...shot, targetAttributes: ['xerician'] })).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 248, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 140, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
    // Capped at 250: floor(3*250/10) = 75 -> damage 250 + 7 - 42 = 215%.
    expect(selectPlayerAttackProfile(shot)).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: 215, denominator: 100 }] },
    });
  });

  it('scales the Twisted bow from the higher of the target Magic level and Magic attack bonus', () => {
    const fromLevel = selectPlayerAttackProfile({
      weaponId: 20997,
      targetSize: 5,
      isSpecialAttack: false,
      resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
      targetMagicLevel: 250,
      targetMagicAttackBonus: 100,
    });

    // 250 Magic -> floor(3*250/10) = 75 -> accuracy 140% (capped), damage 215%.
    expect(fromLevel).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 215, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 140, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
    expect(
      selectPlayerAttackProfile({
        weaponId: 20997,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
        targetMagicLevel: 150,
        targetMagicAttackBonus: 550,
      }),
    ).toEqual(fromLevel);
  });

  it.each(
    getEquipmentCatalog()
      .filter((item) => /slayer helmet/i.test(item.name))
      .map((item) => ({ headId: item.id, imbued: item.name.includes('(i)'), name: item.name })),
  )('always applies the on-task bonuses for $name', ({ headId, imbued }) => {
    const melee = selectPlayerAttackProfile({
      weaponId: 4587,
      headId,
      formulaStyle: 'melee_slash',
      targetSize: 1,
      isSpecialAttack: false,
    });
    const ranged = selectPlayerAttackProfile({
      weaponId: 9185,
      headId,
      formulaStyle: 'ranged',
      targetSize: 1,
      isSpecialAttack: false,
      resources: { kind: 'ammo', source: 'equipped', ammoId: 9242 },
    });

    expect(melee).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: 7, denominator: 6 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 7, denominator: 6 }] },
      },
    });
    expect(ranged).toEqual(
      imbued
        ? {
            kind: 'singleHit',
            maxHit: { kind: 'staged', stages: [{ numerator: 23, denominator: 20 }] },
            hit: {
              accuracy: { kind: 'standard', attackRollStages: [{ numerator: 23, denominator: 20 }] },
              damage: { kind: 'uniformToMaxHit' },
            },
          }
        : ORDINARY_ATTACK_PROFILE,
    );
  });

  it('applies the slayer helmet gear bonus before the Twisted bow target modifier', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 20997,
        headId: 25912,
        formulaStyle: 'ranged',
        targetSize: 7,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'quiver', ammoId: 11212 },
        targetMagicLevel: 150,
        targetMagicAttackBonus: 550,
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: {
        kind: 'staged',
        stages: [
          { numerator: 23, denominator: 20 },
          { numerator: 215, denominator: 100 },
        ],
      },
      hit: {
        accuracy: {
          kind: 'standard',
          attackRollStages: [
            { numerator: 23, denominator: 20 },
            { numerator: 140, denominator: 100 },
          ],
        },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    { magic: 34, accuracy: 59, damage: 81 },
    { magic: 47, accuracy: 68, damage: 93 },
    { magic: 90, accuracy: 89, damage: 125 },
    { magic: 100, accuracy: 93, damage: 131 },
    { magic: 140, accuracy: 111, damage: 158 },
    { magic: 240, accuracy: 140, damage: 211 },
  ])('truncates each Twisted bow curve term at $magic Magic', ({ magic, accuracy, damage }) => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 20997,
        targetSize: 3,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
        targetMagicLevel: magic,
        targetMagicAttackBonus: 0,
      }),
    ).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: damage, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: accuracy, denominator: 100 }] },
      },
    });
  });

  it.each([
    [25865, 'Bow of Faerdhinen'],
    [23983, 'Crystal bow'],
    [24123, 'Crystal bow (new)'],
  ])('applies every equipped crystal armour bonus to %i (%s)', (weaponId) => {
    expect(
      selectPlayerAttackProfile({
        weaponId,
        headId: 23971,
        bodyId: 23975,
        legsId: 23979,
        formulaStyle: 'ranged',
        targetSize: 7,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 230, denominator: 200 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 130, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    [25865, 'Bow of Faerdhinen'],
    [25888, 'Bow of Faerdhinen (c), Trahaearn'],
    [23983, 'Crystal bow'],
  ])('applies the Slayer helmet bonus after the crystal-armour bonus for %i (%s)', (weaponId) => {
    expect(
      selectPlayerAttackProfile({
        weaponId,
        headId: 25912,
        bodyId: 23975,
        legsId: 23979,
        formulaStyle: 'ranged',
        targetSize: 7,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
      }),
    ).toMatchObject({
      maxHit: {
        kind: 'staged',
        stages: [
          { numerator: 225, denominator: 200 },
          { numerator: 23, denominator: 20 },
        ],
      },
      hit: {
        accuracy: {
          kind: 'standard',
          attackRollStages: [
            { numerator: 125, denominator: 100 },
            { numerator: 23, denominator: 20 },
          ],
        },
      },
    });
  });

  it('applies each crystal armour piece to the crystal bow on its own', () => {
    const select = (piece: { headId?: number; bodyId?: number; legsId?: number }) =>
      selectPlayerAttackProfile({
        weaponId: 23983,
        ...piece,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
      });
    expect(select({ headId: 23971 })).toMatchObject({
      maxHit: { stages: [{ numerator: 205, denominator: 200 }] },
      hit: { accuracy: { attackRollStages: [{ numerator: 105, denominator: 100 }] } },
    });
    expect(select({ bodyId: 23975 })).toMatchObject({
      maxHit: { stages: [{ numerator: 215, denominator: 200 }] },
      hit: { accuracy: { attackRollStages: [{ numerator: 115, denominator: 100 }] } },
    });
    expect(select({ legsId: 23979 })).toMatchObject({
      maxHit: { stages: [{ numerator: 210, denominator: 200 }] },
      hit: { accuracy: { attackRollStages: [{ numerator: 110, denominator: 100 }] } },
    });
  });

  it('uses the melee on-task bonus for the Eclipse atlatl', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29000,
        headId: 11864,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 28991 },
      }),
    ).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: 7, denominator: 6 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 7, denominator: 6 }] },
      },
    });
  });

  it.each([
    { ammoId: 9242, kind: 'rubyBolt', chance: 6, targetCurrentHp: 1_200 },
    { ammoId: 21944, kind: 'rubyBolt', chance: 6, targetCurrentHp: 1_200 },
    { ammoId: 9243, kind: 'diamondBolt', chance: 10, targetCurrentHp: undefined },
    { ammoId: 21946, kind: 'diamondBolt', chance: 10, targetCurrentHp: undefined },
  ])('models the enchanted bolt proc for ammo $ammoId', ({ ammoId, kind, chance, targetCurrentHp }) => {
    expect(
      selectPlayerAttackProfile({
        weaponId: ammoId >= 20_000 ? 11785 : 9185,
        formulaStyle: 'ranged',
        targetSize: 7,
        targetCurrentHp: 1_200,
        playerCurrentHp: 99,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId },
      }),
    ).toMatchObject({
      hit: {
        proc: kind === 'rubyBolt' ? { kind, chancePercent: chance, targetCurrentHp } : { kind, chancePercent: chance },
      },
    });
  });

  it.each([1, 2, 9])('does not activate Ruby bolts at %i HP', (playerCurrentHp) => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 9185,
        formulaStyle: 'ranged',
        targetSize: 7,
        targetCurrentHp: 1_200,
        playerCurrentHp,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 9242 },
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it('adds the Slayer helmet bonus to the Scorching bow demonbane bonus', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29591,
        headId: 25912,
        formulaStyle: 'ranged',
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
        targetAttributes: ['demon'],
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 29, denominator: 20 }] },
      hit: {
        accuracy: {
          kind: 'standard',
          attackRollStages: [
            { numerator: 23, denominator: 20 },
            { numerator: 130, denominator: 100 },
          ],
        },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    { markOfDarknessActive: false, weaponId: 4675, accuracy: 120, maxHit: undefined },
    { markOfDarknessActive: true, weaponId: 4675, accuracy: 140, maxHit: 125 },
    { markOfDarknessActive: true, weaponId: 29594, accuracy: 180, maxHit: 150 },
  ])('boosts a demonbane cast by $accuracy% accuracy against a demon', ({
    markOfDarknessActive,
    weaponId,
    accuracy,
    maxHit,
  }) => {
    expect(
      selectPlayerAttackProfile({
        weaponId,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Dark Demonbane' },
        targetAttributes: ['demon'],
        markOfDarknessActive,
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit:
        maxHit === undefined ? { kind: 'base' } : { kind: 'staged', stages: [{ numerator: maxHit, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: accuracy, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it('casts the demonbane spell for the purging staff special rather than refusing it', () => {
    const spec = selectPlayerAttackProfile({
      weaponId: 29594,
      targetSize: 2,
      isSpecialAttack: true,
      resources: { kind: 'spell', source: 'none', spellId: 'Dark Demonbane' },
      targetAttributes: ['demon'],
      markOfDarknessActive: true,
      demonbaneVulnerability: 2,
    });

    expect(spec).toEqual(
      selectPlayerAttackProfile({
        weaponId: 29594,
        targetSize: 2,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Dark Demonbane' },
        targetAttributes: ['demon'],
        markOfDarknessActive: true,
        demonbaneVulnerability: 2,
      }),
    );
  });

  it('compiles the Saradomin godsword special with doubled accuracy and a 10% higher max', () => {
    expect(selectPlayerAttackProfile({ weaponId: 11806, targetSize: 5, isSpecialAttack: true })).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 11, denominator: 10 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it('doubles the demonbane bonus, not the hit, against a 200%-vulnerable void flare', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29594,
        targetSize: 2,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Dark Demonbane' },
        targetAttributes: ['demon'],
        markOfDarknessActive: true,
        demonbaneVulnerability: 2,
      }),
    ).toEqual({
      kind: 'singleHit',
      // +80% accuracy and +50% damage both double to +160% and +100%.
      maxHit: { kind: 'staged', stages: [{ numerator: 200, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 260, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it('doubles a demonbane sword bonus against a 200%-vulnerable void flare', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29589,
        targetSize: 2,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
        targetAttributes: ['demon'],
        demonbaneVulnerability: 2,
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 240, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 240, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it('boosts a demonbane sword by 70% accuracy and damage against a demon', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29589,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
        targetAttributes: ['demon'],
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 170, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 170, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    { weaponId: 2402, bonus: 160 },
    { weaponId: 6745, bonus: 160 },
    { weaponId: 6746, bonus: 160 },
    { weaponId: 29577, bonus: 105 },
    { weaponId: 29591, bonus: 130 },
  ])('applies the complete demonbane bonus for weapon $weaponId', ({ weaponId, bonus }) => {
    expect(
      selectPlayerAttackProfile({
        weaponId,
        targetSize: 5,
        isSpecialAttack: false,
        resources:
          weaponId === 29591 ? { kind: 'ammo', source: 'equipped', ammoId: 11212 } : { kind: 'none', source: 'none' },
        targetAttributes: ['demon'],
      }),
    ).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: bonus, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: bonus, denominator: 100 }] },
      },
    });
  });

  it('scales Emberlight to Yama 120% demonbane vulnerability', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29589,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
        targetAttributes: ['demon'],
        demonbaneVulnerability: 1.2,
      }),
    ).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: 184, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 184, denominator: 100 }] },
      },
    });
  });

  it('keeps enchanted bolts supported when target HP is unavailable', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 9185,
        targetSize: 3,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 9242 },
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it('retains the base profile when dragonbane and demonbane target attributes do not match', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 21012,
        targetSize: 3,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
        targetAttributes: ['demon'],
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
    expect(
      selectPlayerAttackProfile({
        weaponId: 4675,
        targetSize: 3,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Dark Demonbane' },
        targetAttributes: ['dragon'],
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });
});

describe("Inquisitor's armour", () => {
  // /w/Inquisitor's_armour: helm +0.5%, hauberk +1%, plateskirt +1% crush accuracy and damage.
  const crush = { weaponId: 24417, targetSize: 1, isSpecialAttack: false, formulaStyle: 'melee_crush' as const };

  it.each([
    ['the full set', { headId: 24419, bodyId: 24420, legsId: 24421 }, 1025],
    ['the hauberk and plateskirt', { bodyId: 24420, legsId: 24421 }, 1020],
    ['the helm alone', { headId: 24419 }, 1005],
  ])('adds its crush bonus for %s', (_what, pieces, numerator) => {
    const bonus = { numerator, denominator: 1000 };
    expect(selectPlayerAttackProfile({ ...crush, ...pieces })).toMatchObject({
      maxHit: { kind: 'staged', stages: [bonus] },
      hit: { accuracy: { attackRollStages: [bonus] } },
    });
  });

  it('adds nothing to a stab attack', () => {
    const pieces = { headId: 24419, bodyId: 24420, legsId: 24421 };
    expect(selectPlayerAttackProfile({ ...crush, ...pieces, formulaStyle: 'melee_stab' })).toEqual(
      selectPlayerAttackProfile({ ...crush, formulaStyle: 'melee_stab' }),
    );
  });

  it('applies after a Slayer helm, as the Maximum melee hit passives are ordered', () => {
    const profile = selectPlayerAttackProfile({ ...crush, headId: 11865, bodyId: 24420, legsId: 24421 });
    expect(profile).toMatchObject({
      maxHit: {
        kind: 'staged',
        stages: [
          { numerator: 7, denominator: 6 },
          { numerator: 1020, denominator: 1000 },
        ],
      },
    });
  });
});

describe('chinchompa fuse accuracy', () => {
  const BLACK_CHINCHOMPA = 11959;
  const throwAt = (combatStyle: 'Accurate' | 'Rapid' | 'Longrange', targetDistance: number | undefined) =>
    selectPlayerAttackProfile({
      weaponId: BLACK_CHINCHOMPA,
      targetSize: 1,
      isSpecialAttack: false,
      formulaStyle: 'ranged',
      combatStyle,
      targetDistance,
    });
  const accuracyPercent = (profile: PlayerAttackProfile | null): number => {
    if (profile?.kind !== 'singleHit' || profile.hit.accuracy.kind !== 'standard')
      throw new TypeError('Expected a throw');
    const [stage, ...rest] = profile.hit.accuracy.attackRollStages ?? [];
    expect(rest).toEqual([]);
    return stage === undefined ? 100 : (100 * stage.numerator) / stage.denominator;
  };

  it.each([
    { fuse: 'Short', combatStyle: 'Accurate', bands: [100, 75, 50] },
    { fuse: 'Medium', combatStyle: 'Rapid', bands: [75, 100, 75] },
    { fuse: 'Long', combatStyle: 'Longrange', bands: [50, 75, 100] },
  ] as const)('$fuse fuse scales the attack roll by $bands % at 0-3, 4-6 and 7+ tiles', ({ combatStyle, bands }) => {
    const [near, middle, far] = bands;
    expect([0, 1, 3, 4, 6, 7, 9, 10].map((distance) => accuracyPercent(throwAt(combatStyle, distance)))).toEqual([
      near,
      near,
      near,
      middle,
      middle,
      far,
      far,
      far,
    ]);
  });

  it('scales only the attack roll, never the max hit', () => {
    expect(throwAt('Longrange', 1)).toMatchObject({ maxHit: { kind: 'base' } });
  });

  it('rolls accuracy from the floored, scaled attack roll', () => {
    const profile = throwAt('Accurate', 4);
    if (profile === null) throw new TypeError('Expected a throw');
    const plan = planPlayerAttack({
      attacker: ATTACKER,
      target: TARGET,
      formulaStyle: 'ranged',
      equipmentStats: { ...createEmptyStats(), attackRanged: 81, rangedStrength: 30 },
      prayerMultipliers: {
        attack: 1,
        strength: 1,
        defence: 1,
        ranged: 1,
        rangedStrength: 1,
        magic: 1,
        magicDamage: 1,
      },
      attackSpeedTicks: 4,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      profile,
      rangedDefenceType: 'heavy',
    });
    if (plan.kind !== 'ready') throw new TypeError('Expected a ready player attack plan');
    const attackRoll = plan.diagnostics?.baseAttackRoll ?? Number.NaN;
    const defenceRoll = plan.diagnostics?.baseDefenceRoll ?? Number.NaN;
    expect(attackRoll % 4).not.toBe(0); // so the floor matters
    expect(plan.hits[0].accuracy).toEqual({
      kind: 'roll',
      chance: hitChance(Math.floor((attackRoll * 75) / 100), defenceRoll),
    });
  });

  it('applies after the imbued Slayer helmet', () => {
    const profile = selectPlayerAttackProfile({
      weaponId: BLACK_CHINCHOMPA,
      headId: 11865,
      targetSize: 1,
      isSpecialAttack: false,
      formulaStyle: 'ranged',
      combatStyle: 'Accurate',
      targetDistance: 8,
    });
    expect(profile).toMatchObject({
      hit: {
        accuracy: {
          attackRollStages: [
            { numerator: 23, denominator: 20 },
            { numerator: 50, denominator: 100 },
          ],
        },
      },
    });
  });

  it('leaves the roll alone without a known distance, off a ranged throw, and on other weapons', () => {
    expect(accuracyPercent(throwAt('Accurate', undefined))).toBe(100);
    expect(
      selectPlayerAttackProfile({
        weaponId: BLACK_CHINCHOMPA,
        targetSize: 1,
        isSpecialAttack: false,
        formulaStyle: 'magic',
        combatStyle: 'Accurate',
        targetDistance: 9,
        resources: { kind: 'spell', source: 'none', spellId: 'Ice Barrage' },
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
    expect(
      selectPlayerAttackProfile({
        weaponId: 12926,
        targetSize: 1,
        isSpecialAttack: false,
        formulaStyle: 'ranged',
        combatStyle: 'Accurate',
        targetDistance: 9,
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });
});

describe("Dharok's set effect, Wretched Strength", () => {
  // /w/Dharok_the_Wretched's_equipment: 1 + (maxHp - hp) / 100 × maxHp / 100, full set only.
  const DHAROK_SET = { weaponId: 4718, headId: 4716, bodyId: 4720, legsId: 4722 };
  const swing = {
    ...DHAROK_SET,
    targetSize: 1,
    isSpecialAttack: false,
    formulaStyle: 'melee_slash' as const,
    playerMaxHp: 99,
  };
  const wretched = (numerator: number) => ({ kind: 'staged', stages: [{ numerator, denominator: 10_000 }] });

  it.each([
    // "when a player has 99 Hitpoints and is reduced to 1, ... (97.02% higher)"
    { hp: 1, numerator: 19_702 },
    { hp: 50, numerator: 14_851 },
    { hp: 98, numerator: 10_099 },
  ])('multiplies the max hit, and only the max hit, at $hp of 99 HP', ({ hp, numerator }) => {
    expect(selectPlayerAttackProfile({ ...swing, playerCurrentHp: hp })).toEqual({
      ...ORDINARY_ATTACK_PROFILE,
      maxHit: wretched(numerator),
    });
  });

  it('scales with the maximum too, as the formula squares it', () => {
    // 70 max HP at 1 HP: 1 + 0.69 × 0.70 = 1.483.
    expect(selectPlayerAttackProfile({ ...swing, playerMaxHp: 70, playerCurrentHp: 1 })).toMatchObject({
      maxHit: wretched(14_830),
    });
  });

  it('adds nothing at full or boosted HP', () => {
    for (const playerCurrentHp of [99, 115]) {
      expect(selectPlayerAttackProfile({ ...swing, playerCurrentHp })).toEqual(ORDINARY_ATTACK_PROFILE);
    }
  });

  it.each([
    ['without the helm', { headId: undefined }],
    ['with a degraded helm', { headId: 4880 }],
    ['with the Last Man Standing platebody', { bodyId: 25515 }],
    ['without the platelegs', { legsId: undefined }],
    ['with another weapon', { weaponId: 28338 }],
  ])('needs the full undegraded set: nothing %s', (_what, change) => {
    expect(selectPlayerAttackProfile({ ...swing, ...change, playerCurrentHp: 1 })).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it('applies to the crush style as well', () => {
    expect(selectPlayerAttackProfile({ ...swing, formulaStyle: 'melee_crush', playerCurrentHp: 1 })).toMatchObject({
      maxHit: wretched(19_702),
    });
  });

  it('floors the multiplied max hit through the planner', () => {
    // Hack (aggressive), 99 Strength, +105: floor((110 × 169 + 320) / 640) = 29; floor(29 × 1.9702) = 57.
    const level = { current: 99, max: 99 };
    const maxHitAt = (hitpoints: { current: number; max: number }) => {
      const plan = planFirstPartyPlayerAttack({
        player: {
          stats: {
            attack: level,
            strength: level,
            defence: level,
            ranged: level,
            magic: level,
            prayer: level,
            hitpoints,
            agility: level,
          },
          equipment: { weapon: 4718, head: 4716, body: 4720, legs: 4722 },
          equipmentStats: { ...createEmptyStats(), attackSlash: 103, meleeStrength: 105 },
          activePrayer: null,
          boostPrayers: [],
          selectedAttackStyleIndex: 1,
          combatTimers: createDefaultTimers(),
        },
        target: {
          size: 1,
          npcTypeId: 1,
          formulaStats: { levels: TARGET.levels, offensive: TARGET.offensive, defensive: TARGET.defensive },
        },
        formulaStyle: 'melee_slash',
        resources: { kind: 'none', source: 'none' },
        attackSpeedTicks: 7,
        delivery: { style: 'melee', attackKind: 'melee_slash', impactDelayTicks: 1 },
        application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
        manualCast: false,
        isSpecialAttack: false,
        standardAccuracyMode: 'single_roll',
      });
      if (plan?.kind !== 'ready') throw new TypeError('Expected a ready plan');
      return plan.diagnostics?.profileMaxHit;
    };
    expect(maxHitAt({ current: 99, max: 99 })).toBe(29);
    expect(maxHitAt({ current: 1, max: 99 })).toBe(57);
    expect(maxHitAt({ current: 50, max: 99 })).toBe(43);
  });
});

describe('crossbow bolt specials and the Zaryte crossbow passive', () => {
  const RUBY = { kind: 'ammo', source: 'equipped', ammoId: 9242 } as const;
  const DIAMOND_DRAGON = { kind: 'ammo', source: 'equipped', ammoId: 21946 } as const;
  const select = (
    weaponId: number,
    isSpecialAttack: boolean,
    resources: typeof RUBY | typeof DIAMOND_DRAGON,
    targetCurrentHp = 1_200,
  ) =>
    selectPlayerAttackProfile({
      weaponId,
      formulaStyle: 'ranged',
      targetSize: 1,
      targetCurrentHp,
      playerCurrentHp: 99,
      isSpecialAttack,
      resources,
    });
  const compileRanged = (profile: PlayerAttackProfile | null, target: NpcFormulaActor = TARGET) => {
    if (profile === null) throw new TypeError('Expected a profile');
    const plan = planPlayerAttack({
      attacker: { ...ATTACKER, stance: 'Accurate' },
      target,
      formulaStyle: 'ranged',
      equipmentStats: { ...createEmptyStats(), attackRanged: 120, rangedStrength: 120 },
      prayerMultipliers: { attack: 1, strength: 1, defence: 1, ranged: 1, rangedStrength: 1, magic: 1, magicDamage: 1 },
      attackSpeedTicks: 6,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      profile,
      rangedDefenceType: 'light',
    });
    if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
    return plan;
  };
  const chanceOf = (accuracy: ReadyPlayerAttackPlan['hits'][number]['accuracy']) =>
    accuracy.kind === 'roll' ? accuracy.chance : Number.NaN;

  // /w/Ruby_bolts_(e), /w/Diamond_bolts_(e); /w/Armadyl_crossbow and /w/Zaryte_crossbow, the
  // passive's table included.
  it.each([
    { weaponId: 11785, special: false, ruby: [6, 20, 100], diamond: [10, 115], guaranteed: false },
    { weaponId: 11785, special: true, ruby: [12, 20, 100], diamond: [20, 115], guaranteed: false },
    { weaponId: 26374, special: false, ruby: [6, 22, 110], diamond: [10, 126], guaranteed: false },
    { weaponId: 26374, special: true, ruby: [6, 22, 110], diamond: [10, 126], guaranteed: true },
  ])('gives $weaponId (special $special) its bolt effects', ({ weaponId, special, ruby, diamond, guaranteed }) => {
    const extra = guaranteed ? { guaranteedOnAccurateHit: true } : {};
    expect(select(weaponId, special, RUBY)).toMatchObject({
      hit: {
        proc: { kind: 'rubyBolt', chancePercent: ruby[0], targetHpPercent: ruby[1], damageCap: ruby[2], ...extra },
      },
    });
    expect(select(weaponId, special, DIAMOND_DRAGON)).toMatchObject({
      hit: { proc: { kind: 'diamondBolt', chancePercent: diamond[0], maxHitPercent: diamond[1], ...extra } },
    });
    const proc = select(weaponId, special, RUBY);
    expect(proc?.kind === 'singleHit' && proc.hit.proc?.guaranteedOnAccurateHit).toBe(guaranteed ? true : undefined);
  });

  it.each([11785, 26374])('doubles the attack roll of %i on its special, and only the attack roll', (weaponId) => {
    const ordinary = compileRanged(select(weaponId, false, RUBY));
    const special = compileRanged(select(weaponId, true, RUBY));
    const attackRoll = ordinary.diagnostics?.baseAttackRoll ?? 0;
    const defenceRoll = ordinary.diagnostics?.baseDefenceRoll ?? 0;

    expect(select(weaponId, true, RUBY)).toMatchObject({
      maxHit: { kind: 'base' },
      hit: { accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] } },
    });
    expect(chanceOf(special.hits[0].accuracy)).toBe(hitChance(attackRoll * 2, defenceRoll));
    expect(chanceOf(ordinary.hits[0].accuracy)).toBe(hitChance(attackRoll, defenceRoll));
    expect(special.hits[0].damage).toEqual(ordinary.hits[0].damage);
  });

  it.each([
    // 22% of current HP, capped at 110, against 20% capped at 100.
    { weaponId: 26374, targetCurrentHp: 300, damage: 66 },
    { weaponId: 26374, targetCurrentHp: 1_200, damage: 110 },
    { weaponId: 11785, targetCurrentHp: 300, damage: 60 },
    { weaponId: 11785, targetCurrentHp: 1_200, damage: 100 },
  ])('makes a $weaponId ruby proc deal $damage at $targetCurrentHp HP', ({ weaponId, targetCurrentHp, damage }) => {
    expect(compileRanged(select(weaponId, false, RUBY, targetCurrentHp)).hits[0].proc).toEqual({
      kind: 'fixedDamage',
      chance: 0.06,
      damage,
      selfDamageRatio: { numerator: 1, denominator: 10 },
    });
  });

  it('raises a diamond proc to 126% of the max hit, floored, for the Zaryte crossbow only', () => {
    const zaryte = compileRanged(select(26374, true, DIAMOND_DRAGON));
    const armadyl = compileRanged(select(11785, true, DIAMOND_DRAGON));
    const maxHit = zaryte.diagnostics?.profileMaxHit ?? 0;
    expect(maxHit).toBeGreaterThan(0);
    expect(zaryte.hits[0].proc).toEqual({
      kind: 'uniformDamage',
      chance: 0.1,
      minimumInclusive: 0,
      maximumInclusive: Math.floor((maxHit * 126) / 100),
      guaranteedOnAccurateHit: true,
    });
    expect(armadyl.hits[0].proc).toMatchObject({ chance: 0.2, maximumInclusive: Math.floor((maxHit * 115) / 100) });
  });

  it('gives a special with unenchanted bolts no proc', () => {
    const plain = selectPlayerAttackProfile({
      weaponId: 26374,
      formulaStyle: 'ranged',
      targetSize: 1,
      isSpecialAttack: true,
      resources: { kind: 'ammo', source: 'equipped', ammoId: 9144 },
    });
    expect(plain).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  describe('Tonalztics of Ralos', () => {
    const THREE_QUARTERS = { numerator: 3, denominator: 4 };
    const throwProfile = (weaponId: number, isSpecialAttack: boolean) =>
      selectPlayerAttackProfile({
        weaponId,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack,
        resources: { kind: 'none', source: 'none' },
      });

    it('throws the charged glaive for two independent 0-75% rolls', () => {
      const [weaponId, hits] = [28922, 2];
      expect(throwProfile(weaponId, false)).toEqual({
        kind: 'independentMultiHit',
        maxHit: { kind: 'base' },
        accuracy: { kind: 'standard' },
        maximumFractions: Array(hits).fill(THREE_QUARTERS),
      });
      const plan = compileRanged(throwProfile(weaponId, false));
      const maxHit = plan.diagnostics?.profileMaxHit ?? 0;
      expect(maxHit).toBeGreaterThan(3);
      expect(plan.hits.map((hit) => hit.damage)).toEqual(
        Array(hits).fill({ kind: 'uniform', minimumInclusive: 0, maximumInclusive: Math.floor((maxHit * 3) / 4) }),
      );
      expect(plan.hits.map((hit) => hit.accuracy)).toEqual(Array(hits).fill(plan.hits[0].accuracy));
    });

    it('gives Division +50% accuracy and the drain between hits', () => {
      expect(throwProfile(28922, true)).toMatchObject({
        kind: 'independentMultiHit',
        maxHit: { kind: 'base' },
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 3, denominator: 2 }] },
        defenceDrainBetweenHits: { targetMagicLevelRatio: { numerator: 1, denominator: 8 } },
      });
    });

    it("rolls the charged Division's second hit against the Defence an accurate first hit drained", () => {
      const plan = compileRanged(throwProfile(28922, true));
      // TARGET: Defence 80, Magic 80, so one drain takes floor(80 / 8) = 10 Defence.
      const drained = compileRanged(throwProfile(28922, true), {
        ...TARGET,
        levels: { ...TARGET.levels, defence: 70 },
      });
      const first = chanceOf(plan.hits[0].accuracy);

      expect(plan.hits[1].accuracy).toEqual({
        kind: 'rollByDrainingPriorCount',
        priorHitIndices: [0],
        chances: [first, chanceOf(drained.hits[0].accuracy)],
      });
      expect(chanceOf(drained.hits[0].accuracy)).toBeGreaterThan(first);
      // +50% on the attack roll: the plain throw's roll is lower.
      const ordinary = compileRanged(throwProfile(28922, false));
      expect(first).toBe(
        hitChance(
          Math.floor(((ordinary.diagnostics?.baseAttackRoll ?? 0) * 3) / 2),
          plan.diagnostics?.baseDefenceRoll ?? 0,
        ),
      );
    });

    it('never drains Defence below a target floor in the second roll', () => {
      const floored = { ...TARGET, defenceDrainFloor: 80 };
      const plan = compileRanged(throwProfile(28922, true), floored);
      const first = chanceOf(plan.hits[0].accuracy);
      expect(plan.hits[1].accuracy).toEqual({
        kind: 'rollByDrainingPriorCount',
        priorHitIndices: [0],
        chances: [first, first],
      });
    });

    it('rolls every hit against light ranged defence', () => {
      expect(getRangedDefenceType(28922)).toBe('light');
    });

    it.each([
      // /w/Tonalztics_of_Ralos: speed 7, range 7 (charged); Rapid -1, Longrange +2.
      { weaponId: 28922, baseRange: 7, speeds: [7, 6, 7], ranges: [7, 7, 9] },
    ])('times $weaponId at $speeds ticks and reaches $ranges tiles', ({ weaponId, baseRange, speeds, ranges }) => {
      const params = [0, 1, 2].map((style) => getEffectiveCombatParams(7, baseRange, weaponId, style));
      expect(params.map((param) => param.attackSpeed)).toEqual(speeds);
      expect(params.map((param) => param.attackRange)).toEqual(ranges);
    });
  });
});

describe('bone daggers, the crimson kisten and the sulphur blades', () => {
  const level = { current: 99, max: 99 };
  const planFor = (
    weaponId: number,
    formulaStyle: 'melee_stab' | 'melee_slash' | 'melee_crush',
    isSpecialAttack: boolean,
    meleeStrength: number,
    target: { readonly lastDamagedBy?: string } = {},
  ): ReadyPlayerAttackPlan => {
    const plan = planFirstPartyPlayerAttack({
      player: {
        id: 'player',
        stats: {
          attack: level,
          strength: level,
          defence: level,
          ranged: level,
          magic: level,
          prayer: level,
          hitpoints: level,
          agility: level,
        },
        equipment: { weapon: weaponId },
        equipmentStats: { ...createEmptyStats(), attackStab: 5, attackSlash: 72, attackCrush: 80, meleeStrength },
        activePrayer: null,
        boostPrayers: [],
        selectedAttackStyleIndex: 1,
        combatTimers: createDefaultTimers(),
      },
      target: {
        size: 1,
        npcTypeId: 1,
        formulaStats: { levels: TARGET.levels, offensive: TARGET.offensive, defensive: TARGET.defensive },
        ...target,
      },
      formulaStyle,
      resources: { kind: 'none', source: 'none' },
      attackSpeedTicks: 4,
      delivery: { style: 'melee', attackKind: formulaStyle, impactDelayTicks: 1 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack,
      standardAccuracyMode: 'single_roll',
    });
    if (plan?.kind !== 'ready') throw new TypeError('Expected a ready plan');
    return plan;
  };

  // /w/Bone_dagger: Backstab "will never miss as long as the target has not been damaged previously
  // or you weren't the last one to damage the target".
  it.each([
    8872, 8874, 8876, 8878,
  ])('guarantees bone dagger %i Backstab unless the player damaged the target last', (id) => {
    expect(planFor(id, 'melee_stab', true, 4).hits[0].accuracy).toEqual({ kind: 'guaranteed' });
    expect(planFor(id, 'melee_stab', true, 4, { lastDamagedBy: 'npc-1' }).hits[0].accuracy).toEqual({
      kind: 'guaranteed',
    });
    expect(planFor(id, 'melee_stab', true, 4, { lastDamagedBy: 'player' }).hits[0].accuracy.kind).toBe('roll');
    expect(
      selectPlayerAttackProfile({
        weaponId: id,
        targetSize: 1,
        isSpecialAttack: true,
        targetLastDamagedByPlayer: true,
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  // /w/Crimson_kisten: four accuracy rolls, 70-110% of the max hit on one, +20% per further roll.
  it('bands Brutal Swing by how many of its four crush rolls land', () => {
    const plan = planFor(33631, 'melee_crush', true, 56);
    const maxHit = plan.diagnostics?.profileMaxHit ?? 0;
    expect(maxHit).toBe(plan.diagnostics?.baseMaxHit);
    const band = (low: number, high: number) => ({
      minimumInclusive: Math.floor((maxHit * low) / 100),
      maximumInclusive: Math.floor((maxHit * high) / 100),
    });
    expect(plan.branchSelection?.selection).toBe('accurateCount');
    expect(plan.branchSelection?.attempts.map((attempt) => attempt.total)).toEqual([
      band(70, 110),
      band(90, 130),
      band(110, 150),
      band(130, 170),
    ]);
    const chance = plan.branchSelection?.attempts[0].chance ?? 0;
    expect(chance).toBeGreaterThan(0);
    expect(plan.branchSelection?.attempts.every((attempt) => attempt.chance === chance)).toBe(true);
    expect(plan.hits).toHaveLength(1);
  });

  // /w/Sulphur_blades: two independently rolled hits, the max hit split with an odd point rounded up
  // on one half and down on the other.
  it('splits the sulphur blades max hit into a floored and a ceiled half, each rolling its own accuracy', () => {
    // An odd max hit, 23: 99 Strength on Slash (aggressive) and +70 strength.
    const plan = planFor(29084, 'melee_slash', false, 70);
    const maxHit = plan.diagnostics?.profileMaxHit ?? 0;
    expect(maxHit % 2).toBe(1);
    expect(plan.hits.map((hit) => [hit.gate, hit.accuracy.kind, hit.damage, hit.impactDelayTicks])).toEqual([
      [{ kind: 'always' }, 'roll', { kind: 'uniform', minimumInclusive: 0, maximumInclusive: (maxHit - 1) / 2 }, 1],
      [{ kind: 'always' }, 'roll', { kind: 'uniform', minimumInclusive: 0, maximumInclusive: (maxHit + 1) / 2 }, 1],
    ]);
  });
});

describe('Dawnbringer', () => {
  const level = { current: 99, max: 99 };
  const planAt = (input: { readonly isSpecialAttack: boolean; readonly magic: number }): ReadyPlayerAttackPlan => {
    const plan = planFirstPartyPlayerAttack({
      player: {
        stats: {
          attack: level,
          strength: level,
          defence: level,
          ranged: level,
          magic: { current: input.magic, max: 99 },
          prayer: level,
          hitpoints: level,
          agility: level,
        },
        equipment: { weapon: 22516 },
        equipmentStats: { ...createEmptyStats(), attackMagic: 25 },
        activePrayer: null,
        boostPrayers: [],
        selectedAttackStyleIndex: 0,
        combatTimers: createDefaultTimers(),
      },
      target: {
        size: 1,
        npcTypeId: 1,
        formulaStats: { levels: TARGET.levels, offensive: TARGET.offensive, defensive: TARGET.defensive },
      },
      formulaStyle: 'magic',
      resources: { kind: 'none', source: 'none' },
      attackSpeedTicks: 4,
      delivery: { style: 'magic', attackKind: 'magic_fire', impactDelayTicks: 1 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: input.isSpecialAttack,
      standardAccuracyMode: 'single_roll',
    });
    if (plan?.kind !== 'ready') throw new TypeError('Expected a ready plan');
    return plan;
  };

  it.each([
    // /w/Dawnbringer § Maximum hit: floor((floor(Magic / 3) - 2) / 2), at least 2.
    { magic: 99, maxHit: 15 },
    { magic: 75, maxHit: 11 },
    { magic: 12, maxHit: 2 },
    { magic: 0, maxHit: 2 },
  ])('casts its built-in spell for $maxHit at $magic Magic, never missing', ({ magic, maxHit }) => {
    const plan = planAt({ isSpecialAttack: false, magic });
    expect(plan.diagnostics?.profileMaxHit).toBe(maxHit);
    expect(plan.hits[0]?.accuracy).toEqual({ kind: 'guaranteed' });
  });

  it('Pulsate always lands 75-150, whatever the Magic level', () => {
    for (const magic of [1, 99]) {
      const plan = planAt({ isSpecialAttack: true, magic });
      expect(plan.hits).toHaveLength(1);
      expect(plan.hits[0]).toMatchObject({
        accuracy: { kind: 'guaranteed' },
        damage: { kind: 'uniform', minimumInclusive: 75, maximumInclusive: 150 },
      });
    }
  });
});

describe("the Fractured Archive's weapons", () => {
  const OBLIGATOR = 34715;
  const ASCENSION_CROSSBOWS = 34681;
  const thrust = (weaponId: number, overrides: Record<string, unknown> = {}) =>
    selectPlayerAttackProfile({
      weaponId,
      formulaStyle: 'melee_crush',
      targetSize: 1,
      isSpecialAttack: false,
      weaponMotion: 'thrust',
      ...overrides,
    });

  // /w/Obligator (rev 15416856): two rolls at least, one more for each of stab and slash defence above
  // crush, and +20%/+40% when two or three tiles of a large target lie in the 3x1 range.
  it.each([
    { defence: { stab: 0, slash: 0, crush: 0 }, rolls: 2 },
    { defence: { stab: 50, slash: 0, crush: 10 }, rolls: 3 },
    { defence: { stab: 50, slash: 20, crush: 10 }, rolls: 4 },
  ])('rolls the charged Thrust $rolls times against $defence', ({ defence, rolls }) => {
    expect(thrust(OBLIGATOR, { targetMeleeDefence: defence })).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: { accuracy: { kind: 'standard' }, damage: { kind: 'highestOfUniformToMaxHit', rolls } },
    });
  });

  // The count is the target's tiles in the 3x1 range, not its size: a 5x5 with one tile there gets none.
  it.each([
    { targetSize: 1, obligatorRangeTiles: 1, stages: undefined },
    { targetSize: 5, obligatorRangeTiles: 1, stages: undefined },
    { targetSize: 5, obligatorRangeTiles: undefined, stages: undefined },
    { targetSize: 2, obligatorRangeTiles: 2, stages: [{ numerator: 6, denominator: 5 }] },
    { targetSize: 3, obligatorRangeTiles: 3, stages: [{ numerator: 7, denominator: 5 }] },
  ])('raises the charged Thrust against a size-$targetSize target with $obligatorRangeTiles tiles in range', ({
    targetSize,
    obligatorRangeTiles,
    stages,
  }) => {
    expect(thrust(OBLIGATOR, { targetSize, obligatorRangeTiles })).toMatchObject({
      maxHit: stages === undefined ? { kind: 'base' } : { kind: 'staged', stages },
    });
  });

  it('keeps Smash an ordinary single roll', () => {
    const ordinary = { kind: 'singleHit', maxHit: { kind: 'base' }, hit: { damage: { kind: 'uniformToMaxHit' } } };
    expect(thrust(OBLIGATOR, { weaponMotion: 'smash', targetSize: 3 })).toMatchObject(ordinary);
  });

  // /w/Diamond_ascension_bolts_(e) (rev 15417605): "a 5% chance", the crossbows' halved 10%.
  it('halves the diamond ascension bolts (e) effect chance on the ascension crossbows', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: ASCENSION_CROSSBOWS,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 34696 },
      }),
    ).toMatchObject({ hit: { proc: { kind: 'diamondBolt', chancePercent: 5, maxHitPercent: 115 } } });
  });
});

const NO_PRAYER = { attack: 1, strength: 1, defence: 1, ranged: 1, rangedStrength: 1, magic: 1, magicDamage: 1 };

describe('Webweaver bow profiles', () => {
  it('plans Swarm as four doubled-accuracy hits up to 40% of the max hit, rounded up, three of them a tick later', () => {
    const swarm = (encounterDamageRoll?: boolean) =>
      selectPlayerAttackProfile({
        weaponId: 27655,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack: true,
        resources: { kind: 'none', source: 'none' },
        ...(encounterDamageRoll === undefined ? {} : { encounterDamageRoll }),
      });
    const doubled = { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] };
    // "each dealing up to 40%, rounded up, of the player's max hit" (/w/Webweaver_bow § Special attack).
    const capped = {
      kind: 'uniformMaxHitFractionBounds',
      minimum: { ratio: { numerator: 0, denominator: 1 }, rounding: 'floor' },
      maximum: { ratio: { numerator: 2, denominator: 5 }, rounding: 'ceiling' },
    };
    const hits = (damage: object) => [
      { accuracy: doubled, damage },
      { impactDelayOffsetTicks: 1, accuracy: doubled, damage },
      { impactDelayOffsetTicks: 1, accuracy: doubled, damage },
      { impactDelayOffsetTicks: 1, accuracy: doubled, damage },
    ];
    const profile = swarm();
    expect(profile).toEqual({ kind: 'independentHits', maxHit: { kind: 'base' }, hits: hits(capped) });
    expect(swarm(false)).toEqual(profile);
    // An encounter's own damage roll replaces the cap: each hit rolls to the full max hit.
    expect(swarm(true)).toEqual({
      kind: 'independentHits',
      maxHit: { kind: 'base' },
      hits: hits({ kind: 'uniformToMaxHit' }),
    });
    if (profile === null) throw new TypeError('Expected a profile');
    const plan = planPlayerAttack({
      attacker: { ...ATTACKER, stance: 'Accurate' },
      target: TARGET,
      formulaStyle: 'ranged',
      equipmentStats: { ...createEmptyStats(), attackRanged: 85, rangedStrength: 65 },
      prayerMultipliers: NO_PRAYER,
      attackSpeedTicks: 4,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      profile,
      rangedDefenceType: 'standard',
    });
    if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
    expect(plan.hits.map((hit) => hit.impactDelayTicks)).toEqual([2, 3, 3, 3]);
    const maxHit = plan.diagnostics?.profileMaxHit ?? 0;
    expect(maxHit).toBeGreaterThan(0);
    for (const hit of plan.hits) {
      expect(hit.damage).toEqual({
        kind: 'uniform',
        minimumInclusive: 0,
        maximumInclusive: Math.ceil((maxHit * 2) / 5),
      });
    }
  });
});

describe('Twinflame staff profiles', () => {
  const cast = (weaponId: number, spellId: string) =>
    selectPlayerAttackProfile({
      weaponId,
      formulaStyle: 'magic',
      targetSize: 1,
      isSpecialAttack: false,
      resources: { kind: 'spell', source: 'none', spellId },
    });

  it.each([
    'Fire Bolt',
    'Earth Blast',
    'Water Wave',
  ])('adds the Twinflame staff second spell to %s, for 40% of the first, with no XP', (spellId) => {
    expect(cast(30634, spellId)).toEqual({
      kind: 'priorDamageHits',
      maxHit: { kind: 'base' },
      first: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 11, denominator: 10 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
      followUps: [
        {
          referenceHitIndex: 0,
          fraction: { numerator: 2, denominator: 5 },
          impactDelayOffsetTicks: 1,
          accuracy: 'whenDamagePositive',
          grantsExperience: false,
        },
      ],
    });
  });

  it('gives a Twinflame Strike or Surge only the accuracy, and an Ancient spell nothing', () => {
    const accurate = {
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 11, denominator: 10 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    };
    expect(cast(30634, 'Fire Strike')).toEqual(accurate);
    expect(cast(30634, 'Fire Surge')).toEqual(accurate);
    expect(cast(30634, 'Ice Barrage')).toEqual(cast(24422, 'Ice Barrage'));
    expect(cast(24422, 'Fire Wave')).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it('plans the second spell a tick later, blocked when the first deals nothing', () => {
    const profile = cast(30634, 'Fire Wave');
    if (profile === null) throw new TypeError('Expected a profile');
    const plan = planPlayerAttack({
      attacker: ATTACKER,
      target: TARGET,
      formulaStyle: 'magic',
      equipmentStats: { ...createEmptyStats(), attackMagic: 12 },
      prayerMultipliers: NO_PRAYER,
      attackSpeedTicks: 6,
      delivery: { style: 'magic', attackKind: 'magic_fire', impactDelayTicks: 3 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      profile,
      rangedDefenceType: 'standard',
    });
    if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
    expect(plan.hits.map((hit) => hit.impactDelayTicks)).toEqual([3, 4]);
    expect(plan.hits[1]).toMatchObject({
      gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 },
      accuracy: { kind: 'whenDamagePositive' },
      grantsExperience: false,
      appliedDamage: true,
    });
  });

  it("puts the Sanguinesti staff's leech in its built-in spell's plan, not a spellbook cast's", () => {
    const builtIn = (weaponId: number) =>
      selectPlayerAttackProfile({ weaponId, formulaStyle: 'magic', targetSize: 1, isSpecialAttack: false });
    const leech = { chance: 0.2, damage: 8 };
    // 22323 and the holy staff (25731), its combat family.
    expect(builtIn(22323)).toMatchObject({ kind: 'singleHit', hit: { accurateHitBonus: leech } });
    expect(builtIn(25731)).toMatchObject({ kind: 'singleHit', hit: { accurateHitBonus: leech } });
    expect(cast(22323, 'Fire Wave')).toEqual(ORDINARY_ATTACK_PROFILE);
    expect(builtIn(11905)).toEqual(ORDINARY_ATTACK_PROFILE);
  });
});
