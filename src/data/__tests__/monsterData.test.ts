import { describe, expect, it } from 'vitest';
import { collectCacheRoots } from '../../../scripts/cacheRoots';
import { discoverCacheUsage } from '../../../scripts/discoverCacheUsage';
import { createOlmHeadActor, createOlmLeftClawActor, createOlmRightClawActor } from '../../npcs/olm/actors';
import type { Coordinate } from '../../types/simulation';
import { applyMonsterStatOverrideToFormulaStats, getMonsterFormulaStats, getMonsterName } from '../monsterData';
import monsters from '../osrs/monsters.json';

/** NPCs the simulator spawns that have no Wiki monster infobox, so no `monsters.json` entry. */
const WITHOUT_WIKI_ENTRY: Readonly<Record<number, string>> = {
  0: 'no NPC: the placeholder sweep target in playerEffectDescriptors.ts',
  7520: 'Olmlet (pet used for Great Olm encounter picker portrait)',
  7556: 'unnamed Great Olm NPC: the regeneration bar over a downed Mage Hand, untargetable',
  7557: 'unnamed Great Olm NPC: the regeneration bar over a downed Melee Hand, untargetable',
  7707: 'Ancestral Glyph',
  7709: 'Rocky support',
  7710: 'Rocky support',
  10878: 'Lesser ghost thrall (the cache leaves ids 10878-10886 unnamed; thralls are not targetable monsters)',
  10879: 'Superior ghost thrall',
  10880: 'Greater ghost thrall',
  10881: 'Lesser skeleton thrall',
  10882: 'Superior skeleton thrall',
  10883: 'Greater skeleton thrall',
  10884: 'Lesser zombie thrall',
  10885: 'Superior zombie thrall',
  10886: 'Greater zombie thrall',
  11708: 'Orb of Darkness encounter hazard',
  12216: 'Leviathan tail',
  12217: 'Leviathan tail',
  12218: 'Leviathan tail',
  12220: 'Awakened Leviathan abyssal pathfinder',
  12222: 'Awakened Leviathan tornado',
  12225: 'Large Tendril, Vardorvis axe hazard',
  12226: "Vardorvis' Head, untargetable projectile source",
  12227: 'Vardorvis travelling axe hazard',
  12229: 'Vardorvis static axe hazard',
  12823: 'Bee Swarm',
  12824: 'unnamed Colosseum NPC',
  12826: 'unnamed Colosseum NPC',
  12827: 'Sol Heredit, seated',
  12828: 'Volatility gib (unnamed Colosseum NPC)',
  12829: 'Volatility gib (unnamed Colosseum NPC)',
  12830: 'Volatility gib (unnamed Colosseum NPC)',
  12831: 'Volatility gib (unnamed Colosseum NPC)',
};

describe('monsterData', () => {
  it.each([
    [7706, 'TzKal-Zuk'],
    [7703, 'Jal-Zek'],
    [7702, 'Jal-Xil'],
    [7704, 'JalTok-Jad'],
    [7705, 'Yt-HurKot'],
    [12166, 'Duke Sucellus'],
    [12191, 'Duke Sucellus'],
    [14176, 'Yama'],
  ])('returns the monster name when NPC id %i is known', (npcId, name) => {
    const result = getMonsterName(npcId);

    expect(result).toBe(name);
  });

  it('returns undefined when the monster name has an unknown NPC id', () => {
    const result = getMonsterName(-1);

    expect(result).toBeUndefined();
  });

  // monsters.json is trimmed to the simulator's NPCs (scripts/sync-osrs-data.ts filters by the
  // cache roots), so a newly referenced NPC needs a re-sync, not just a new id.
  it('carries an entry for every NPC the simulator can spawn, and for no other monster', async () => {
    const npcIds = collectCacheRoots(await discoverCacheUsage(process.cwd())).npcs;

    expect([...npcIds.keys()].filter((id) => !(id in WITHOUT_WIKI_ENTRY) && getMonsterName(id) === undefined)).toEqual(
      [],
    );
    expect(Object.keys(WITHOUT_WIKI_ENTRY).filter((id) => getMonsterName(Number(id)) !== undefined)).toEqual([]);
    expect(monsters.filter((m) => !m.ids.some((id) => npcIds.has(id))).map((m) => m.name)).toEqual([]);
  });

  it('selects versioned formula stats explicitly for duplicate NPC ids', () => {
    expect(getMonsterFormulaStats(14176, 'Phase 3')?.defensive).toEqual({
      stab: 135,
      slash: 108,
      crush: 449,
      rangedLight: 449,
      rangedStandard: 297,
      rangedHeavy: 449,
      magic: 81,
    });
  });

  it('applies every ranged defence an encounter override names, keeping the rest from the dataset', () => {
    const base = getMonsterFormulaStats(14176, 'Phase 3');

    const restatted = applyMonsterStatOverrideToFormulaStats(base, {
      defensive: { light: 1, heavy: 3 },
      skills: { def: 247 },
    });

    expect(restatted?.defensive).toEqual({
      stab: 135,
      slash: 108,
      crush: 449,
      rangedLight: 1,
      rangedStandard: 297,
      rangedHeavy: 3,
      magic: 81,
    });
    expect(restatted?.levels.defence).toBe(247);
    expect(applyMonsterStatOverrideToFormulaStats(base, { defensive: { standard: 2 } })?.defensive).toMatchObject({
      rangedLight: 449,
      rangedStandard: 2,
      rangedHeavy: 449,
    });
  });

  it('carries the elemental weakness through an encounter restat, and omits it for a monster without one', () => {
    const restatted = applyMonsterStatOverrideToFormulaStats(getMonsterFormulaStats(14176, 'Phase 3'), {
      skills: { def: 247, magic: 1 },
      defensive: { magic: 0 },
    });

    expect(restatted?.elementalWeakness).toEqual({ element: 'water', percent: 50 });
    expect(getMonsterFormulaStats(12821)).not.toHaveProperty('elementalWeakness');
  });

  it('gives Great Olm parts xerician + dragon attributes and 50% earth elemental weakness', () => {
    for (const npcId of [7553, 7554, 7555]) {
      expect(getMonsterFormulaStats(npcId)).toMatchObject({
        attributes: ['dragon', 'xerician'],
        elementalWeakness: { element: 'earth', percent: 50 },
      });
    }
  });

  // Each Olm page lists Normal and Challenge Mode under the same ids, and the head's Challenge
  // Mode row comes first, so the actors must name the Normal version (/w/Great_Olm infoboxes).
  it('builds the Great Olm actors from the Normal rows, not Challenge Mode', () => {
    const options = { position: [32, 44] as Coordinate, facingAngle: 512, addedTick: 0 };
    expect(getMonsterFormulaStats(7554)?.levels.defence).toBe(225);
    expect(createOlmHeadActor(options).formulaStats?.levels).toEqual({
      attack: 250,
      strength: 250,
      defence: 150,
      ranged: 250,
      magic: 250,
    });
    expect(createOlmLeftClawActor(options).formulaStats?.levels).toMatchObject({ defence: 175, magic: 175 });
    expect(createOlmRightClawActor(options).formulaStats?.levels).toMatchObject({ defence: 175, magic: 87 });
  });
});
