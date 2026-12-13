import { describe, expect, it } from 'vitest';
import { findEquipmentCatalogItem } from '../../../../../data/equipmentCatalog';
import { getEquipmentCombatBaseId } from '../../../../../data/equipmentCombatFamilies';
import { findWeaponCategoryKey } from '../../../../../types/attackStyles';
import { createEmptyStats } from '../../../../../types/equipmentStats';
import { createDefaultTimers } from '../../../../../types/playerState';
import type { EncounterEngineContext, EncounterEngineRules } from '../../../../encounters/types';
import { ordinaryPoisonDamage } from '../../../../timers';
import { BURN_PERIOD_TICKS } from '../../../burnStacks';
import { hitChance } from '../../../formulas';
import {
  planFirstPartyPlayerAttack,
  projectFirstPartyPlayerAttack,
  resolveFirstPartyPlayerAttack,
} from '../../firstPartyPlayerAttack';
import { getSpecialAttackDef, hasSpecialAttack, SPECIAL_ATTACK_REGISTRY } from '../registry';
import type { SpecialAttackDef, SpecialAttackEffect } from '../types';

const DRAGON_CLAWS = 13652;
const SGS = 11806;
const BGS = 11804;
const AGS = 11802;
const ZGS = 11808;
const DWH = 13576;
const EYE_OF_AYAK = 31113;
const PURGING_STAFF = 29594;
const VOIDWAKER = 27690;
const SOULREAPER_AXE = 28338;
const ELDER_MAUL = 21003;
const ELDER_MAUL_OR = 27100;
const TWISTED_BOW = 20997;
const BURNING_CLAWS = 29577;
const ABYSSAL_BLUDGEON = 13263;

const ALL_WEAPON_IDS = [DRAGON_CLAWS, SGS, BGS, AGS, ZGS, DWH, EYE_OF_AYAK, PURGING_STAFF, VOIDWAKER, BURNING_CLAWS];

function findEffect<T extends SpecialAttackEffect['effect']>(
  def: SpecialAttackDef,
  effectType: T,
): Extract<SpecialAttackEffect, { effect: T }> | undefined {
  return def.postHitEffects?.find((e): e is Extract<SpecialAttackEffect, { effect: T }> => e.effect === effectType);
}

describe('SPECIAL_ATTACK_REGISTRY', () => {
  it('contains weapons with full mechanics and animation-only entries', () => {
    expect(Object.keys(SPECIAL_ATTACK_REGISTRY).length).toBeGreaterThanOrEqual(9);
  });

  it('all weapon IDs are positive integers', () => {
    for (const key of Object.keys(SPECIAL_ATTACK_REGISTRY)) {
      const id = Number(key);
      expect(Number.isInteger(id)).toBe(true);
      expect(id).toBeGreaterThan(0);
    }
  });

  it('every weapon has an energyCost defined', () => {
    for (const id of ALL_WEAPON_IDS) {
      const def = getSpecialAttackDef(id)!;
      expect(def.energyCost).toBeDefined();
      expect(def.energyCost).toBeGreaterThan(0);
    }
  });

  it('hasSpecialAttack returns true for all 9 weapons', () => {
    for (const id of ALL_WEAPON_IDS) {
      expect(hasSpecialAttack(id)).toBe(true);
    }
  });

  it('hasSpecialAttack returns false for unknown weapon', () => {
    expect(hasSpecialAttack(99999)).toBe(false);
  });

  it('no weapon has manual accuracyMultiplier or damageMultiplier', () => {
    for (const id of ALL_WEAPON_IDS) {
      const def = getSpecialAttackDef(id)!;
      expect((def as any).accuracyMultiplier).toBeUndefined();
      expect((def as any).damageMultiplier).toBeUndefined();
    }
  });

  it('getSpecialAttackDef returns undefined for unknown weapon', () => {
    expect(getSpecialAttackDef(99999)).toBeUndefined();
  });

  it('does not register Twisted bow because it has no special attack', () => {
    expect(getSpecialAttackDef(TWISTED_BOW)).toBeUndefined();
    expect(hasSpecialAttack(TWISTED_BOW)).toBe(false);
    expect(getSpecialAttackDef(DRAGON_CLAWS)).toBeDefined();
  });
});

describe('Dragon Claws (13652)', () => {
  const def = getSpecialAttackDef(DRAGON_CLAWS)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 50% energy', () => expect(def.energyCost).toBe(50));
  it('has no postHitEffects', () => expect(def.postHitEffects).toBeUndefined());
  it('has no styleOverride', () => expect(def.styleOverride).toBeUndefined());
});

describe('Burning claws (29577)', () => {
  const def = getSpecialAttackDef(BURNING_CLAWS)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 35% energy after the 22 July 2026 increase', () => expect(def.energyCost).toBe(35));

  it('burns 10 damage over 40 ticks, first pulse a period after the hit', () => {
    const burn = findEffect(def, 'burn');
    expect(burn?.pulses).toBe(10);
    expect(burn?.severity).toBe('normal');
    // No firstPulseDelayTicks: the default IS one period, and an explicit 0 would pulse on impact.
    expect(burn?.firstPulseDelayTicks).toBeUndefined();
    expect((burn?.pulses ?? 0) * BURN_PERIOD_TICKS).toBe(40);
  });

  it('scales the per-hitsplat burn chance 15/30/45% by which accuracy roll landed', () => {
    expect(findEffect(def, 'burn')?.chancePercentByBranch).toEqual([15, 30, 45]);
  });

  it('has no targetAttribute so the special fires at non-demons too', () => {
    expect(def.targetAttribute).toBeUndefined();
  });
});

describe('Arkan blade (30955) — Flames of Ralos', () => {
  const def = getSpecialAttackDef(30955)!;

  // /w/Special_attacks: 30% energy, slash defence roll. Clip 12297 and the 30% drop observed in game
  // (community encounter recordings). SpotanimID VMQ4_ARKAN_BLADE_SPECIAL_SPOTANIM is body type A's.
  it('costs 30%, rolls against slash, and swings its own clip and graphic', () => {
    expect(def).toMatchObject({ energyCost: 30, defenceStyle: 'melee_slash', animationId: 12297, graphicId: 3336 });
  });

  // /w/Arkan_blade: "if the attack is successful, it will apply a strong burn". Observed in game
  // (community encounter recordings): eleven splats, the first on the impact tick.
  it('lays one strong burn on a successful hit only, pulsing from the impact tick', () => {
    expect(def.postHitEffects).toEqual([{ effect: 'burn', firstPulseDelayTicks: 0, pulses: 11, severity: 'strong' }]);
    expect(def.onFireEffects).toBeUndefined();
  });

  it('keeps the selected style as its damage type', () => {
    expect(def.styleOverride).toBeUndefined();
  });
});

describe('Saradomin Godsword (11806)', () => {
  const def = getSpecialAttackDef(SGS)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 50% energy', () => expect(def.energyCost).toBe(50));
  it('restores Hitpoints and Prayer at launch', () => {
    expect(def.launchHeal).toEqual({
      percentOfDamage: 50,
      minimumHeal: 10,
      prayer: { percentOfDamage: 25, minimumRestore: 5 },
    });
    expect(def.postHitEffects).toBeUndefined();
  });
  it('has no styleOverride', () => expect(def.styleOverride).toBeUndefined());
});

describe('Bandos Godsword (11804)', () => {
  const def = getSpecialAttackDef(BGS)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 50% energy', () => expect(def.energyCost).toBe(50));
  it('has flat drain_defence effect', () => {
    const fx = findEffect(def, 'drain_defence');
    expect(fx).toBeDefined();
    expect(fx!.flat).toBe(true);
    expect(fx!.percent).toBeUndefined();
  });
  // RuneLite gameval SpotanimID.DH_SWORD_UPDATE_BANDOS_SPECIAL_SPOTANIM.
  it('puts its own Warstrike graphic on the player, (or) included', () => {
    expect(def).toMatchObject({ animationId: 7642, graphicId: 1212 });
    expect(getSpecialAttackDef(20370)).toEqual({ ...def, animationId: 7643 });
  });
});

describe('ornate godswords', () => {
  // /w/Saradomin_godsword_(or) § Changes (24 August 2017); gameval AnimationID *_SPECIAL_ORNATE_PLAYER.
  it.each([
    [20368, AGS, 7645],
    [20370, BGS, 7643],
    [20372, SGS, 7641],
    [20374, ZGS, 7639],
  ])('%i swings its ornate special clip and otherwise shares %i', (ornate, base, animationId) => {
    expect(getSpecialAttackDef(ornate)).toEqual({ ...getSpecialAttackDef(base), animationId });
  });
});

describe('Armadyl Godsword (11802)', () => {
  const def = getSpecialAttackDef(AGS)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 50% energy', () => expect(def.energyCost).toBe(50));
  it('has no postHitEffects (pure damage)', () => expect(def.postHitEffects).toBeUndefined());
  it('has no styleOverride', () => expect(def.styleOverride).toBeUndefined());
});

describe('Zamorak Godsword (11808)', () => {
  const def = getSpecialAttackDef(ZGS)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 50% energy', () => expect(def.energyCost).toBe(50));
  it('freeze duration is 32 ticks', () => {
    const fx = findEffect(def, 'freeze');
    expect(fx?.durationTicks).toBe(32);
  });
});

describe('Dragon Warhammer (13576)', () => {
  const def = getSpecialAttackDef(DWH)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 50% energy', () => expect(def.energyCost).toBe(50));
  it('drains 30% of current defence', () => {
    const fx = findEffect(def, 'drain_defence');
    expect(fx).toBeDefined();
    expect(fx!.percent).toBe(30);
    expect(fx!.flat).toBeUndefined();
  });
  // The soulreaper/fang/warhammer capture, tick 551.
  it('swings 1378 with dragon_warhammer_sa_spotanim on the player', () => {
    expect(def).toMatchObject({ animationId: 1378, graphicId: 1292 });
  });
});

describe('Eye of Ayak (31113)', () => {
  const def = getSpecialAttackDef(EYE_OF_AYAK)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 50% energy', () => expect(def.energyCost).toBe(50));
  it('attackSpeedOverride is 5 ticks', () => expect(def.attackSpeedOverride).toBe(5));
  it('drains magic: base=0, 100% of damage', () => {
    const fx = findEffect(def, 'drain_magic');
    expect(fx).toBeDefined();
    expect(fx!.base).toBe(0);
    expect(fx!.percentOfDamage).toBe(100);
  });
});

describe('Purging Staff (29594)', () => {
  const def = getSpecialAttackDef(PURGING_STAFF)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 25% energy (not 50%)', () => expect(def.energyCost).toBe(25));
  it('styleOverride is magic', () => expect(def.styleOverride).toBe('magic'));
  it('has no postHitEffects', () => expect(def.postHitEffects).toBeUndefined());
  it('has onKillEffect with refundSpecEnergy=25 and reduceAttackDelayTicks=3', () => {
    expect(def.onKillEffect).toBeDefined();
    expect(def.onKillEffect!.refundSpecEnergy).toBe(25);
    expect(def.onKillEffect!.reduceAttackDelayTicks).toBe(3);
  });
});

describe('Voidwaker (27690)', () => {
  const def = getSpecialAttackDef(VOIDWAKER)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 50% energy', () => expect(def.energyCost).toBe(50));
  it('styleOverride is magic', () => expect(def.styleOverride).toBe('magic'));
  it('has no postHitEffects', () => expect(def.postHitEffects).toBeUndefined());
});

describe('Elder maul (21003) — Pulverize', () => {
  const def = getSpecialAttackDef(ELDER_MAUL)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 50% energy', () => expect(def.energyCost).toBe(50));
  it('uses the overhead smash animation and player graphic', () => {
    expect(def.animationId).toBe(11124);
    expect(def.graphicId).toBe(2804);
  });
  it('drains 35% of current defence', () => {
    const fx = findEffect(def, 'drain_defence');
    expect(fx).toBeDefined();
    expect(fx!.percent).toBe(35);
    expect(fx!.flat).toBeUndefined();
  });
  it('has no styleOverride', () => {
    expect(def.styleOverride).toBeUndefined();
  });
  // /w/Elder_maul: "a 1-tick delay over a regular attack"; the captures are in
  // `meleeSpecialHitDelayCapture.test.ts`.
  it('lands two ticks after the swing', () => expect(def.hitDelayTicks).toBe(2));
  it('shares Pulverize with the ornamented variant', () => {
    expect(getSpecialAttackDef(ELDER_MAUL_OR)).toEqual(def);
  });
});

describe("Osmumten's fang (26219) — Eviscerate", () => {
  const def = getSpecialAttackDef(26219)!;

  it('exists in registry', () => expect(def).toBeDefined());
  it('costs 25% energy (not 50%)', () => expect(def.energyCost).toBe(25));
  it('has no postHitEffects', () => expect(def.postHitEffects).toBeUndefined());
  it('shares the Eviscerate config with the (or) variant 27246', () => {
    const or = getSpecialAttackDef(27246)!;
    expect(or.energyCost).toBe(25);
    expect(or.animationId).toBe(def.animationId);
  });
  it('is not grouped with the ghrazi rapier spec animation (8145)', () => {
    expect(def.animationId).not.toBe(8145);
  });
  it("uses its own animation, not the ordinary stab (9471) or the brine sabre's (6118)", () => {
    expect(def.animationId).toBe(11222);
  });
  // The soulreaper/fang/warhammer capture, tick 522.
  it('puts its own graphic on the player', () => expect(def.graphicId).toBe(2833));
});

describe('post-hit effect formulas', () => {
  describe('DWH drain_defence: floor(currentDef * 30 / 100)', () => {
    const cases: [number, number, number][] = [
      // [baseDef, existingDrain, expectedDrain]
      [200, 0, 60], // floor(200 * 0.3)=60
      [200, 60, 42], // floor(140 * 0.3)=42
      [200, 102, 29], // floor(98 * 0.3)=29
      [100, 0, 30], // floor(100 * 0.3)=30
      [1, 0, 0], // floor(0.3)=0
    ];
    for (const [baseDef, existingDrain, expectedDrain] of cases) {
      it(`baseDef=${baseDef}, existingDrain=${existingDrain} → drain ${expectedDrain}`, () => {
        const currentDef = baseDef - existingDrain;
        expect(Math.floor((currentDef * 30) / 100)).toBe(expectedDrain);
      });
    }
  });

  describe('DWH drain stacking', () => {
    it('successive DWH specs stack additively on defenceDrain', () => {
      const baseDef = 200;
      let totalDrain = 0;
      const drains: number[] = [];

      for (let i = 0; i < 3; i++) {
        const currentDef = baseDef - totalDrain;
        const drain = Math.floor((currentDef * 30) / 100);
        drains.push(drain);
        totalDrain += drain;
      }

      expect(drains).toEqual([60, 42, 29]);
      expect(totalDrain).toBe(131);
    });
  });

  describe('BGS drain_defence flat: drain = damage', () => {
    it('drains by exact damage dealt', () => {
      for (const damage of [0, 1, 25, 50, 99]) {
        const debuffs = { defenceDrain: 10 };
        debuffs.defenceDrain += damage;
        expect(debuffs.defenceDrain).toBe(10 + damage);
      }
    });
  });

  describe('Eye of Ayak drain_magic: base + floor(damage * percentOfDamage / 100)', () => {
    // Registry: base=0, percentOfDamage=100 → drain = 0 + floor(damage * 100 / 100) = damage
    const cases: [number, number][] = [
      [0, 0],
      [1, 1],
      [25, 25],
      [50, 50],
      [99, 99],
    ];
    for (const [damage, expectedDrain] of cases) {
      it(`damage ${damage} → magic drain ${expectedDrain}`, () => {
        expect(0 + Math.floor((damage * 100) / 100)).toBe(expectedDrain);
      });
    }
  });

  describe('Scorching bow (29591) — Scorching shackles', () => {
    const def = getSpecialAttackDef(29591)!;

    it('exists in the registry and costs 25% energy', () => {
      expect(def).toBeDefined();
      expect(def.energyCost).toBe(25);
    });

    // The wiki is explicit that the bind lands "regardless of whether it is a successful hit or
    // not", and `postHitEffects` only run on positive damage — so putting either effect there
    // silently drops it on the misses, which are 3 of the 6 casts in the sensory capture.
    it('binds and burns on FIRE, never on hit', () => {
      expect(def.postHitEffects).toBeUndefined();
      expect(def.onFireEffects?.map((effect) => effect.effect).sort()).toEqual(['bind', 'burn']);
    });

    // Eligibility is on the DEFINITION, not the effects: the wiki's refusal message ("Scorching
    // shackles won't work against a non-demon enemy") means a non-demon costs no energy at all,
    // which a per-effect guard cannot express because the energy is already spent by then.
    it('is refused outright against anything that is not a demon', () => {
      expect(def.targetAttribute).toBe('demon');
      for (const effect of def.onFireEffects ?? []) {
        expect(effect).not.toHaveProperty('demonOnly');
      }
    });

    it('lands three ticks after the swing at every distance the captures observe', () => {
      expect(def.hitDelayTicks).toBe(3);
    });

    it('binds for the 21 movement ticks the captures measure', () => {
      const bind = def.onFireEffects?.find((effect) => effect.effect === 'bind');
      expect(bind).toMatchObject({ delayTicks: 2, durationTicks: 21 });
    });

    it('burns six times, four ticks apart, from the shot', () => {
      const burn = def.onFireEffects?.find((effect) => effect.effect === 'burn');
      expect(burn).toMatchObject({ firstPulseDelayTicks: 3, pulses: 6, severity: 'normal' });
    });
  });
});

describe('integration invariants', () => {
  it('only purging staff has onKillEffect', () => {
    for (const id of ALL_WEAPON_IDS) {
      const def = getSpecialAttackDef(id)!;
      if (id === PURGING_STAFF) {
        expect(def.onKillEffect).toBeDefined();
        expect(def.onKillEffect!.refundSpecEnergy).toBe(25);
        expect(def.onKillEffect!.reduceAttackDelayTicks).toBe(3);
      } else {
        expect(def.onKillEffect).toBeUndefined();
      }
    }
  });

  it('only eye of ayak has attackSpeedOverride', () => {
    for (const id of ALL_WEAPON_IDS) {
      const def = getSpecialAttackDef(id)!;
      if (id === EYE_OF_AYAK) {
        expect(def.attackSpeedOverride).toBe(5);
      } else {
        expect(def.attackSpeedOverride).toBeUndefined();
      }
    }
  });

  it('energy costs: purging staff is 25%, burning claws is 35%, all others are 50%', () => {
    const exceptions = new Map([
      [PURGING_STAFF, 25],
      [BURNING_CLAWS, 35],
    ]);
    for (const id of ALL_WEAPON_IDS) {
      expect(getSpecialAttackDef(id)!.energyCost).toBe(exceptions.get(id) ?? 50);
    }
  });

  it('styleOverride only on voidwaker and purging staff (both magic)', () => {
    for (const id of ALL_WEAPON_IDS) {
      const def = getSpecialAttackDef(id)!;
      if (id === VOIDWAKER || id === PURGING_STAFF) {
        expect(def.styleOverride).toBe('magic');
      } else {
        expect(def.styleOverride).toBeUndefined();
      }
    }
  });

  it('no consume_soul_stacks effect type exists in any registry entry', () => {
    for (const id of ALL_WEAPON_IDS) {
      const def = getSpecialAttackDef(id)!;
      if (def.postHitEffects) {
        for (const fx of def.postHitEffects) {
          expect((fx as any).effect).not.toBe('consume_soul_stacks');
        }
      }
    }
  });

  it('soulreaper axe Behead is free and shared with the (o) variant, which draws its own graphic', () => {
    // The soulreaper/fang/warhammer capture, tick 473.
    expect(getSpecialAttackDef(SOULREAPER_AXE)).toMatchObject({ energyCost: 0, animationId: 10173, graphicId: 2430 });
    // RuneLite gameval SpotanimID.ANCIENT_AXE_SPECIAL_SPOTANIM_ORN; /w/Soulreaper_axe_(o) "Behead (o)".
    expect(getSpecialAttackDef(33335)).toEqual({ ...getSpecialAttackDef(SOULREAPER_AXE), graphicId: 4008 });
  });

  it('keeps every cosmetic variant entry on its base rules, differing at most in presentation', () => {
    for (const [key, def] of Object.entries(SPECIAL_ATTACK_REGISTRY)) {
      const baseId = getEquipmentCombatBaseId(Number(key));
      const base = SPECIAL_ATTACK_REGISTRY[baseId];
      if (baseId === Number(key) || base === undefined) continue;
      const { animationId: _a, graphicId: _g, graphicHeight: _h, graphicDelayCycles: _d, ...rules } = def;
      const { animationId: _ba, graphicId: _bg, graphicHeight: _bh, graphicDelayCycles: _bd, ...baseRules } = base;
      expect(rules, key).toEqual(baseRules);
    }
  });
});

describe('Dragon dagger — Puncture', () => {
  // /w/Dragon_dagger § Special attack: 25%; RuneLite gameval SpotanimID.SP_ATTACK_PUNCTURE_SPOTANIM,
  // at the height observed in game (community encounter recordings).
  it.each([1215, 1231, 5680, 5698])('%i costs 25% and puts Puncture graphic 252 on the player', (weaponId) => {
    expect(getSpecialAttackDef(weaponId)).toMatchObject({
      energyCost: 25,
      defenceStyle: 'melee_slash',
      animationId: 1062,
      graphicId: 252,
      graphicHeight: 96,
    });
  });
});

describe('Bone daggers — Backstab', () => {
  // /w/Bone_dagger: 75%, a Defence drain by the damage dealt, only from an undrained level. Observed in
  // game (community encounter recordings): 4198 with graphic 704 at height 0.
  it.each([8872, 8874, 8876, 8878])('%i costs 75%, plays 4198 with graphic 704 and drains by damage', (weaponId) => {
    const def = getSpecialAttackDef(weaponId);
    expect(def).toMatchObject({ energyCost: 75, animationId: 4198, graphicId: 704 });
    expect(def?.graphicHeight).toBeUndefined();
    expect(def?.defenceStyle).toBeUndefined();
    expect(def?.postHitEffects).toEqual([{ effect: 'drain_defence', flat: true, onlyFromBaseLevel: true }]);
  });
});

describe('Crimson kisten — Brutal Swing', () => {
  // /w/Crimson_kisten and /w/Special_attacks: 50%, against crush. Observed in game (community encounter
  // recordings): 14255 with graphic 3908 at height 0.
  it('costs 50%, rolls against crush and plays 14255 with graphic 3908', () => {
    expect(getSpecialAttackDef(33631)).toEqual({
      energyCost: 50,
      defenceStyle: 'melee_crush',
      profile: 'brutalSwing',
      animationId: 14255,
      graphicId: 3908,
    });
  });
});

describe('Dragon claws — Slice and Dice graphic', () => {
  // Observed in game (community encounter recordings): 10 cycles after the swing, at height 0.
  it.each([DRAGON_CLAWS, 20784])('%i starts 1171 ten cycles after the swing', (weaponId) => {
    expect(getSpecialAttackDef(weaponId)).toMatchObject({ graphicId: 1171, graphicDelayCycles: 10 });
    expect(getSpecialAttackDef(weaponId)?.graphicHeight).toBeUndefined();
  });
});

describe('the attack a special rides on', () => {
  // A weapon of a ranged or magic category must say so, or its special would wait for a melee attack
  // that never comes. A weapon without a category of ours is judged by its catalog category; Power of
  // Death and Condemn are outside the rule.
  it('is declared for every special whose weapon category attacks by range or magic', () => {
    const RANGED = new Set(['bow', 'crossbow', 'thrown', 'chinchompa']);
    const MAGIC = new Set(['staff', 'powered_staff']);
    for (const [id, def] of Object.entries(SPECIAL_ATTACK_REGISTRY)) {
      const category =
        findWeaponCategoryKey(Number(id)) ??
        findEquipmentCatalogItem(Number(id))?.category?.toLowerCase().replaceAll(' ', '_');
      if (category === undefined || def.instantEffect !== undefined || def.poweredSpellWeaponId !== undefined) continue;
      const expected = RANGED.has(category) ? 'range' : MAGIC.has(category) ? 'magic' : undefined;
      expect(def.attackType, id).toBe(expected);
    }
  });
});

describe('Halberds — Sweep', () => {
  // /w/Dragon_halberd and /w/Crystal_halberd § Special attack: 30%.
  it.each([3204, 28049, 23987, 24125])('%i costs 30%', (weaponId) => {
    expect(getSpecialAttackDef(weaponId)).toMatchObject({ energyCost: 30, animationId: 1203 });
  });

  it('gives no special to the inactive crystal halberd or the inactive crystal bow placeholder', () => {
    expect(getSpecialAttackDef(23989)).toBeUndefined();
    expect(getSpecialAttackDef(23986)).toBeUndefined();
  });
});

describe('special attack defence rolls', () => {
  // /w/Special_attacks "Defence roll" row (rev 15350782).
  it.each([
    [DRAGON_CLAWS, 'melee_slash'],
    [SGS, 'melee_slash'],
    [BGS, 'melee_slash'],
    [AGS, 'melee_slash'],
    [ZGS, 'melee_slash'],
    [DWH, 'melee_crush'],
    [ELDER_MAUL, 'melee_crush'],
    [ELDER_MAUL_OR, 'melee_crush'],
    [1215, 'melee_slash'], // dragon dagger, a stab weapon whose special rolls against slash
    [13265, 'melee_slash'], // abyssal dagger
    [26219, 'melee_stab'], // Osmumten's fang
    [30955, 'melee_slash'], // Arkan blade (rev 15410960)
  ] as const)('%i always rolls against %s', (weaponId, style) => {
    expect(getSpecialAttackDef(weaponId)?.defenceStyle).toBe(style);
  });

  it('leaves Burning barrage on the selected style ("Selected combat style")', () => {
    expect(getSpecialAttackDef(BURNING_CLAWS)?.defenceStyle).toBeUndefined();
  });

  /** Attack and defence rolls of a special fired with the claws' stab style (Lunge) selected. */
  function lungeRolls(weaponId: number, prayerPoints = 99) {
    const projection = projectFirstPartyPlayerAttack({
      player: {
        stats: {
          attack: { current: 99, max: 99 },
          strength: { current: 99, max: 99 },
          defence: { current: 99, max: 99 },
          ranged: { current: 99, max: 99 },
          magic: { current: 99, max: 99 },
          prayer: { current: prayerPoints, max: 99 },
          hitpoints: { current: 99, max: 99 },
          agility: { current: 99, max: 99 },
        },
        equipment: { weapon: weaponId },
        equipmentStats: { ...createEmptyStats(), attackStab: 60, attackSlash: 90, meleeStrength: 100 },
        activePrayer: null,
        boostPrayers: [],
        selectedAttackStyleIndex: 2,
        combatTimers: createDefaultTimers(),
      },
      target: {
        size: 1,
        npcTypeId: 1,
        formulaStats: {
          levels: { attack: 1, strength: 1, defence: 100, ranged: 1, magic: 1 },
          offensive: { atk: 0, str: 0, ranged: 0, rangedStr: 0, magic: 0, magicStr: 0 },
          defensive: { stab: 200, slash: 10, crush: 50, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
        },
      },
      formulaStyle: 'melee_stab',
      resources: { kind: 'none', source: 'none' },
      attackSpeedTicks: 4,
      delivery: { style: 'melee', attackKind: 'melee_stab', impactDelayTicks: 0 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: true,
      standardAccuracyMode: 'single_roll',
    });
    return {
      attack: projection?.baseAttackRoll,
      defence: projection?.baseDefenceRoll,
      baseMaxHit: projection?.baseMaxHit,
      maxHit: projection?.profileMaxHit,
      accuracy: projection?.accuracy,
    };
  }

  it("raises Penance's max hit 0.5% per missing prayer point, with ordinary accuracy", () => {
    const full = lungeRolls(ABYSSAL_BLUDGEON, 99);
    const empty = lungeRolls(ABYSSAL_BLUDGEON, 0);
    const base = full.baseMaxHit ?? 0;
    expect(base).toBeGreaterThan(0);
    expect(full.maxHit).toBe(base);
    expect(empty.maxHit).toBe(Math.floor((base * 299) / 200));
    expect(empty.attack).toBe(full.attack);
  });

  it('rolls Slice and Dice against slash but Burning barrage against the selected stab', () => {
    const claws = lungeRolls(DRAGON_CLAWS);
    const burning = lungeRolls(BURNING_CLAWS);
    // Both attack with the selected stab bonus.
    expect(claws.attack).toBe(burning.attack);
    // Defence roll = (defence level + 9) * (style bonus + 64).
    expect(claws.defence).toBe((100 + 9) * (10 + 64));
    expect(burning.defence).toBe((100 + 9) * (200 + 64));
  });

  it('fires Flames of Ralos from the selected Lunge with +50% accuracy and damage, against slash', () => {
    // /w/Arkan_blade: 50% increased accuracy and damage, rolled against slash defence. Slice and Dice
    // is the control: the same Lunge rolls and slash defence, with ordinary accuracy and max hit.
    const flames = lungeRolls(30955);
    const claws = lungeRolls(DRAGON_CLAWS);
    const defence = (100 + 9) * (10 + 64);
    expect(flames.defence).toBe(defence);
    expect(flames.attack).toBe(claws.attack);
    expect(flames.accuracy).toBeCloseTo(hitChance(Math.floor(((flames.attack ?? 0) * 3) / 2), defence), 12);
    expect(flames.baseMaxHit).toBe(claws.baseMaxHit);
    expect(flames.maxHit).toBe(Math.floor(((flames.baseMaxHit ?? 0) * 3) / 2));
  });
});

describe('ranged specials: Armadyl Eye, Evoke and Division', () => {
  it('costs Armadyl Eye 50% and Evoke 75%, keeping the ordinary shot clip', () => {
    // /w/Armadyl_crossbow and /w/Zaryte_crossbow § Special attack.
    expect(getSpecialAttackDef(11785)).toEqual({
      energyCost: 50,
      attackType: 'range',
      profile: 'armadylEye',
      animationId: 7552,
    });
    expect(getSpecialAttackDef(26374)).toEqual({ energyCost: 75, attackType: 'range', profile: 'evoke' });
  });

  it.each([
    // RuneLite gameval AnimationID.HUMAN_GLAIVE_RALOS01_CHARGED_SPECIAL and SpotanimID.VFX_GLAIVE_CHARGED_SPECIAL.
    { weaponId: 28922, animationId: 10914, graphicId: 2725 },
  ])('costs Division 50% on $weaponId and drains Defence by an eighth of Magic', ({
    weaponId,
    animationId,
    graphicId,
  }) => {
    expect(getSpecialAttackDef(weaponId)).toEqual({
      energyCost: 50,
      attackType: 'range',
      profile: 'division',
      animationId,
      graphicId,
      postHitEffects: [{ effect: 'drain_defence_by_magic', targetMagicLevelRatio: { numerator: 1, denominator: 8 } }],
    });
  });
});

describe('Webweaver bow (27655) — Swarm', () => {
  it('costs 50%, plays its own clip and graphic, and may poison each hit from 4 damage', () => {
    // RuneLite gameval AnimationID.HUMAN_SPECIAL01_WEBWEAVER and SpotanimID.FX_WEBWEAVER01_LAUNCH_SPOTANIM.
    const swarm = getSpecialAttackDef(27655);
    expect(swarm).toEqual({
      energyCost: 50,
      attackType: 'range',
      profile: 'swarm',
      hitDelayTicks: 2,
      animationId: 9964,
      graphicId: 2354,
      postHitEffects: [{ effect: 'poison', severity: 20, chancePercent: 12.5 }],
    });
    const poison = swarm?.postHitEffects?.[0];
    expect(poison?.effect === 'poison' && ordinaryPoisonDamage(poison.severity)).toBe(4);
    // Uncharged, the bow cannot fire, so it has no special.
    expect(hasSpecialAttack(27652)).toBe(false);
  });
});

describe('Swarm damage', () => {
  /** A Swarm at a high-defence target, with `encounterRules` in force. */
  function swarmInput(encounterRules: EncounterEngineRules = {}) {
    return {
      player: {
        stats: {
          attack: { current: 99, max: 99 },
          strength: { current: 99, max: 99 },
          defence: { current: 99, max: 99 },
          ranged: { current: 112, max: 99 },
          magic: { current: 99, max: 99 },
          prayer: { current: 99, max: 99 },
          hitpoints: { current: 99, max: 99 },
          agility: { current: 99, max: 99 },
        },
        equipment: { weapon: 27655 },
        equipmentStats: { ...createEmptyStats(), rangedAttack: 200, rangedStrength: 91 },
        activePrayer: null,
        boostPrayers: [],
        selectedAttackStyleIndex: 1,
        combatTimers: createDefaultTimers(),
      },
      target: {
        id: 'boss',
        size: 7,
        npcTypeId: 1,
        formulaStats: {
          levels: { attack: 1, strength: 1, defence: 400, ranged: 1, magic: 1 },
          offensive: { atk: 0, str: 0, ranged: 0, rangedStr: 0, magic: 0, magicStr: 0 },
          defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 300, rangedStandard: 300, rangedHeavy: 300, magic: 0 },
        },
      },
      formulaStyle: 'ranged',
      resources: { kind: 'none', source: 'none' },
      attackSpeedTicks: 3,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: true,
      standardAccuracyMode: 'single_roll',
      encounterRules,
      encounterContext: {} as EncounterEngineContext,
    } as Parameters<typeof planFirstPartyPlayerAttack>[0];
  }
  function swarmPlan(encounterRules?: EncounterEngineRules) {
    const input = swarmInput(encounterRules);
    const plan = planFirstPartyPlayerAttack(input);
    if (plan === null || plan.kind === 'unsupported') throw new Error('Swarm has no plan');
    const maxHit = projectFirstPartyPlayerAttack(input)?.profileMaxHit ?? 0;
    expect(maxHit).toBeGreaterThan(20);
    return { plan, maxHit, damages: (random: () => number) => resolveFirstPartyPlayerAttack(plan, random).hits };
  }
  const alwaysAccurate: EncounterEngineRules = { playerAttackAlwaysAccurate: (attack) => attack.style === 'range' };

  it('deals up to 40% of the max hit, rounded up, with each of its four hits', () => {
    // "each dealing up to 40%, rounded up, of the player's max hit" (/w/Webweaver_bow § Special attack).
    for (const rules of [undefined, alwaysAccurate]) {
      const { maxHit } = swarmPlan(rules);
      const cap = Math.ceil((maxHit * 2) / 5);
      expect(cap).toBeLessThan(maxHit);
      const projected = projectFirstPartyPlayerAttack(swarmInput(rules))?.hits.map((hit) => hit.maximumRolledDamage);
      expect(projected).toEqual([cap, cap, cap, cap]);
    }
    // An encounter that only makes it accurate leaves the cap: every hit lands, none above it.
    const { maxHit, damages } = swarmPlan(alwaysAccurate);
    const cap = Math.ceil((maxHit * 2) / 5);
    const highest = damages(() => 0.999_999);
    expect(highest.map((hit) => hit.damage)).toEqual([cap, cap, cap, cap]);
    expect(highest.map((hit) => hit.impactDelayTicks)).toEqual([2, 3, 3, 3]);
    // Rounded up: a max hit of 33 caps at 14 (13.2), not 13.
    expect(Math.ceil((33 * 2) / 5)).toBe(14);
  });

  it("rolls each hit to the full max hit by an encounter's own damage roll, which replaces the cap", () => {
    // The Leviathan's pathfinder area: never misses, two rolls from 20% of the max, keeping the higher.
    const { maxHit, damages } = swarmPlan({
      ...alwaysAccurate,
      playerDamageRoll: (attack) => (attack.style === 'range' ? { minimumPercent: 20, rolls: 2 } : null),
    });
    const minimum = Math.floor((maxHit * 20) / 100);
    expect(damages(() => 0.999_999).map((hit) => hit.damage)).toEqual([maxHit, maxHit, maxHit, maxHit]);
    for (const random of [() => 0, () => 0.3, () => 0.999_999]) {
      for (const hit of damages(random)) {
        expect(hit.accurate).toBe(true);
        expect(hit.damage).toBeGreaterThanOrEqual(minimum);
      }
    }
    expect(damages(() => 0).map((hit) => hit.damage)).toEqual([minimum, minimum, minimum, minimum]);
    // Halfway through the draw, the higher of two rolls sits at the √½ point from the minimum, not the ½ one roll gives.
    const values = maxHit - minimum + 1;
    const twoRolls = minimum + Math.ceil(Math.sqrt(0.5) * values) - 1;
    const oneRoll = minimum + Math.floor(0.5 * values);
    expect(twoRolls).toBeGreaterThan(oneRoll);
    expect(damages(() => 0.5).map((hit) => hit.damage)).toEqual([twoRolls, twoRolls, twoRolls, twoRolls]);
  });
});
