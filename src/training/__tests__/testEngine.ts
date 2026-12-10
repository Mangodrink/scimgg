import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../core/constants';
import type { SimulationEngine } from '../../core/SimulationEngine';
import { createSimulationEngineForNewRun } from '../../encounters/simulationEngineFactory';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import { loadCacheLoaders, skipWithoutRealCache } from '../../test/helpers/real-cache';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { createDefaultStats } from '../../types/playerState';
import { type MechanicsConfig, PrayerType } from '../../types/simulation';
import type { Tech } from '../model';

const BOW_OF_FAERDHINEN = 25865;
const SUPER_RESTORE_4 = 3024;
const ANGLERFISH = 13441;

/**
 * An engine for the Tech's encounter as the screen before might have left it, nothing like the
 * baseline: the player's toggles on, the intro playing, another combat seed and completion owner,
 * a loadout, attack styles and supplies of its own, and inputs still queued. The app builds its
 * engine its own way; only the encounter kind and options have to match.
 */
export function engineFor(tech: Tech, itemStats: ObjTypeLoader | null = null): SimulationEngine {
  const inventory = createEmptyInventory();
  inventory[0] = { id: SUPER_RESTORE_4 };
  inventory[1] = { id: ANGLERFISH };
  const engine = build(tech, itemStats, {
    mechanics: { yamaMelee: true, fireballs: true, voidFlares: true, waves: true, yamaMageRange: true },
    enableIntro: true,
    stats: { ...createDefaultStats(), hitpoints: { current: 50, max: 50 }, ranged: { current: 80, max: 80 } },
    inventory,
    equipment: { weapon: BOW_OF_FAERDHINEN },
    combatSupplies: { ...createEmptyCombatSupplies(), spellbook: 'ancient' },
    attackStylePerCategory: { Bow: 2, Staff: 1 },
    combatSeed: 987654,
  });
  engine.setCompletionOwnership('encounter-owned');
  engine.queueEquipmentSlotClick('head');
  engine.queueInterfaceClick('test', 1);
  engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
  engine.applyAction({ type: 'runToggle' });
  return engine;
}

/** The plainest engine for the Tech's encounter. */
export function plainEngineFor(tech: Tech, itemStats: ObjTypeLoader | null = null): SimulationEngine {
  return build(tech, itemStats, {
    mechanics: {},
    enableIntro: false,
    stats: createDefaultStats(),
    inventory: createEmptyInventory(),
    equipment: {},
    combatSupplies: createEmptyCombatSupplies(),
    attackStylePerCategory: {},
    combatSeed: 1,
  });
}

function build(
  tech: Tech,
  itemStats: ObjTypeLoader | null,
  setup: Omit<Parameters<typeof createSimulationEngineForNewRun>[0], 'encounterConfig'> & {
    readonly mechanics: Partial<MechanicsConfig>;
  },
): SimulationEngine {
  const { situation } = tech;
  const { mechanics, ...rest } = setup;
  return createSimulationEngineForNewRun({
    ...rest,
    objTypeLoader: itemStats,
    encounterConfig: {
      kind: situation.encounter,
      mechanics,
      ...(situation.options === undefined ? {} : { options: { ...situation.options } }),
    },
  });
}

/** Saves the module-global arena config; call the returned function in `afterEach`. */
export function saveArena(): () => void {
  const arena = getArenaConfig();
  const allowUnbounded = getArenaAllowUnboundedFallback();
  clearResolvedArenaConfigs();
  return () => {
    clearResolvedArenaConfigs();
    setArenaConfig(arena, allowUnbounded);
  };
}

/**
 * The game's item stats, as the app loads them: the item loader of the pinned cache that
 * `npm run setup` fetches (`src/test/helpers/real-cache.ts`). Without it every equipment bonus is
 * zero. Whether it is here follows the repo's rule for pinned-cache suites: a visible skip when it is
 * not, a failure under `SCIM_REQUIRE_SETUP=1`; so ask only where a suite needs it.
 */
export function itemStatsAvailable(): boolean {
  return !skipWithoutRealCache('pinned');
}

let itemStats: Promise<ObjTypeLoader> | null = null;

/** The pinned cache's item loader, read once per test file; see {@link itemStatsAvailable}. */
export function loadItemStats(): Promise<ObjTypeLoader> {
  itemStats ??= loadCacheLoaders('pinned').then((loaders) => loaders.objTypeLoader);
  return itemStats;
}

/** Whether a world's take relies on the game's item stats (`Baseline.reliesOnItemStats`). */
export function reliesOnItemStats(tech: Tech): boolean {
  return tech.situation.baseline.reliesOnItemStats === true;
}
