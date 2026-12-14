import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { EnumTypeLoader } from '../../rs/config/enumtype/EnumTypeLoader';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import { loadCacheLoaders, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../test/helpers/real-cache';
import {
  _resetSpecCache,
  getSpecialAttackCost,
  weaponHasSimulatedSpecialAttack,
  weaponHasSpecialAttack,
} from '../specialAttacks';

describe('specialAttacks (without loader)', () => {
  it('should return 0 cost without enumTypeLoader', () => {
    expect(getSpecialAttackCost(11802)).toBe(0);
    expect(getSpecialAttackCost(undefined)).toBe(0);
  });

  it('should return false without enumTypeLoader', () => {
    expect(weaponHasSpecialAttack(11802)).toBe(false);
    expect(weaponHasSpecialAttack(undefined)).toBe(false);
  });
});

describe('weaponHasSimulatedSpecialAttack', () => {
  afterEach(() => {
    _resetSpecCache();
  });

  // Enum 906 at the pinned cache gives the Blue Moon spear, its Last Man Standing copy and the Eclipse
  // atlatl a 50% special; only the main-game spear's is simulated.
  const enumTypeLoader = {
    load: () => ({ keys: [28988, 29849, 29000], intValues: [500, 500, 500] }),
  } as unknown as EnumTypeLoader;

  it.each([
    { id: 28988, name: 'Blue Moon spear', simulated: true },
    { id: 29849, name: 'Blue Moon spear (Last Man Standing)', simulated: false },
    { id: 29000, name: 'Eclipse atlatl', simulated: false },
  ])('offers the control for $name only when its listed special is simulated', ({ id, simulated }) => {
    expect(weaponHasSpecialAttack(id, enumTypeLoader)).toBe(true);
    expect(weaponHasSimulatedSpecialAttack(id, enumTypeLoader)).toBe(simulated);
  });

  it('offers no control for a weapon the cache gives no special, or without the cache', () => {
    expect(weaponHasSimulatedSpecialAttack(11802, enumTypeLoader)).toBe(false);
    expect(weaponHasSimulatedSpecialAttack(28988)).toBe(false);
    expect(weaponHasSimulatedSpecialAttack(undefined, enumTypeLoader)).toBe(false);
  });
});

const WEAPONS_WITH_SPEC: { id: number; name: string; expectedCost: number }[] = [
  { id: 11802, name: 'Armadyl godsword', expectedCost: 50 },
  { id: 11806, name: 'Saradomin godsword', expectedCost: 50 },
  { id: 29594, name: 'Purging staff', expectedCost: 25 },
  { id: 4151, name: 'Abyssal whip', expectedCost: 50 },
  { id: 13652, name: 'Dragon claws', expectedCost: 50 },
  { id: 1215, name: 'Dragon dagger', expectedCost: 25 },
  { id: 27665, name: 'Accursed sceptre', expectedCost: 50 },
  { id: 5698, name: 'Dragon dagger(p++)', expectedCost: 25 },
  { id: 8872, name: 'Bone dagger', expectedCost: 75 },
  { id: 8878, name: 'Bone dagger (p++)', expectedCost: 75 },
  { id: 33631, name: 'Crimson kisten', expectedCost: 50 },
];

const WEAPONS_WITHOUT_SPEC: { id: number; name: string }[] = [
  { id: 29084, name: 'Sulphur blades' },
  { id: 27275, name: "Tumeken's shadow" },
  { id: 4675, name: 'Ancient staff' },
];

describe.skipIf(skipWithoutRealCache('pinned'))('specialAttacks (real cache - enum 906)', () => {
  let objTypeLoader: ObjTypeLoader;
  let enumTypeLoader: EnumTypeLoader;

  beforeAll(async () => {
    const loaders = await loadCacheLoaders('pinned');
    objTypeLoader = loaders.objTypeLoader;
    enumTypeLoader = loaders.enumTypeLoader;
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  afterAll(() => {
    _resetSpecCache();
  });

  it(
    'should load items from cache',
    () => {
      const gold = objTypeLoader.load(995);
      expect(gold.name).toBe('Coins');
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  describe('spec weapons detected from enum 906', () => {
    for (const weapon of WEAPONS_WITH_SPEC) {
      it(
        `${weapon.name} (${weapon.id}) has spec with cost ${weapon.expectedCost}%`,
        () => {
          const obj = objTypeLoader.load(weapon.id);
          expect(obj.name).toBe(weapon.name);
          expect(weaponHasSpecialAttack(weapon.id, enumTypeLoader)).toBe(true);
          expect(getSpecialAttackCost(weapon.id, enumTypeLoader)).toBe(weapon.expectedCost);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );
    }
  });

  describe('non-spec weapons excluded by enum 906', () => {
    for (const weapon of WEAPONS_WITHOUT_SPEC) {
      it(
        `${weapon.name} (${weapon.id}) has no spec`,
        () => {
          const obj = objTypeLoader.load(weapon.id);
          expect(obj.name).toBe(weapon.name);
          expect(weaponHasSpecialAttack(weapon.id, enumTypeLoader)).toBe(false);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );
    }
  });

  it(
    'lists both Blue Moon spears in enum 906, and offers the control only for the simulated one',
    () => {
      expect(objTypeLoader.load(28988).name).toBe('Blue Moon spear');
      for (const id of [28988, 29849]) expect(getSpecialAttackCost(id, enumTypeLoader)).toBe(50);
      expect(weaponHasSimulatedSpecialAttack(28988, enumTypeLoader)).toBe(true);
      expect(weaponHasSimulatedSpecialAttack(29849, enumTypeLoader)).toBe(false);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    'enum 906 contains many weapons (not just our hardcoded few)',
    () => {
      const specEnum = enumTypeLoader.load(906);
      expect(specEnum.keys.length).toBeGreaterThan(50);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});
