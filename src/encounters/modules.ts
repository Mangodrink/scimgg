/**
 * The simulation-side encounter manifest: one entry per encounter, listing everything the
 * SIMULATION needs to know about it.
 *
 * This manifest reaches node-environment consumers — engine tests and anything importing the
 * composition root ({@link ./registry}) — so it must stay free of render and UI imports: one
 * scene-builder import here would pull picogl, which needs a browser global, into all of them.
 *
 * Everything presentational therefore lives outside it. Register the simulation here. Register its
 * render config by base kind in {@link ./renderConfigs}. Add a {@link ./presentationModules} row
 * only for picker art, camera settings, event-audio rules or a custom scene; that manifest expands
 * its variant kinds from the list here.
 *
 * Identity (kind, parent/variant, slug, availability) lives in {@link ./catalog}, and
 * `encounterModules.test.ts` pins this manifest, the presentation manifest, the SEO slugs, and
 * the lobby metadata to it — withholding or shipping an encounter is the catalog flag plus the
 * manifest entries those tests demand, not a hand-walk of four registries.
 */
import { z } from 'zod';
import type { EncounterDescriptor } from '../core/encounters/encounterFactory';
import type { Encounter, EncounterControls, MechanicsToggleInfo } from '../core/encounters/types';
import { COLOSSEUM_DEFAULT_PRESETS } from '../data/playerPresets';
import type { MechanicsConfig } from '../types/simulation';
import { BandosEncounter, parseBandosOptions } from './bandos/BandosEncounter';
import {
  BANDOS_COLLISION_SEED,
  BANDOS_LOC_INTERACTIONS,
  BANDOS_MAP_LEVEL,
  BANDOS_MAP_SQUARE,
  BANDOS_PLAYER_START,
} from './bandos/constants';
import { buildBandosControls } from './bandos/controls';
import { BANDOS_KIND, DUKE_KIND, LEGACY_DUKE_KIND, LEVIATHAN_KIND, VARDORVIS_KIND } from './catalog';
import { colosseumDefaultModifiers } from './colosseum/modifiers/defaults';
import { SOL_WAVE } from './colosseum/waves/waveTable';
import { START_TILE as DUKE_START } from './duke/arena';
import { DUKE_MAP_SQUARE } from './duke/constants';
import { DUKE_CONTROLS } from './duke/controls';
import { DukeEncounter } from './duke/DukeEncounter';
import { OLM_MAP_SQUARE, OLM_PLAYER_START } from './greatOlm/constants';
import { buildGreatOlmControls } from './greatOlm/controls';
import { GreatOlmEncounter } from './greatOlm/GreatOlmEncounter';
import { INFERNO_LANDING_TILE, INFERNO_MAP_SQUARE, INFERNO_MAP_SQUARE_OFFSETS, ZUK_WAVE } from './inferno/constants';
import { buildInfernoControls, INFERNO_START_WAVE_KEY, resolveInfernoRunSetup } from './inferno/controls';
import { InfernoEncounter } from './inferno/InfernoEncounter';
import { INFERNO_PILLAR_COLLISION_LOCS } from './inferno/pillars';
import { START_TILE as LEVIATHAN_START } from './leviathan/arena';
import { LEVIATHAN_MAP_SQUARE } from './leviathan/constants';
import { LEVIATHAN_CONTROLS } from './leviathan/controls';
import { LeviathanEncounter } from './leviathan/LeviathanEncounter';
import { LobbyEncounter } from './lobby/LobbyEncounter';
import { LEGACY_SLUG_TO_KIND } from './slugs';
import { SOL_MAP_SQUARE, SOL_PLAYER_START } from './solHeredit/constants';
import {
  buildSolHereditControls,
  COLOSSEUM_SET_FOLLOWS_SETUP,
  COLOSSEUM_START_WAVE_KEY,
  planColosseumOpening,
  resolveColosseumStartWave,
} from './solHeredit/controls';
import { SOL_HEREDIT_MODIFIERS, SOL_HEREDIT_SETUP_NOTES } from './solHeredit/modifiers';
import { SolHereditEncounter } from './solHeredit/SolHereditEncounter';
import { BESIDE_BOSS_TILE as VARDORVIS_START } from './vardorvis/arena';
import { VARDORVIS_MAP_SQUARE } from './vardorvis/constants';
import { VARDORVIS_CONTROLS } from './vardorvis/controls';
import { VardorvisEncounter } from './vardorvis/VardorvisEncounter';
import {
  BLOODIED_BLOWS_CONFIG,
  DIVINE_SEVERANCE_CONFIG,
  FORFEIT_BREATH_CONFIG,
  GLYPHIC_ATTENUATION_CONFIG,
  SENSORY_CLOUDING_CONFIG,
} from './yamaP3/contractConfig';
import { YAMA_CONTRACTS } from './yamaP3/contracts';
import { buildYamaControls } from './yamaP3/controls';
import { YamaEncounter } from './yamaP3/YamaEncounter';
import { ZUK_EXCLUDED_STATIC_LOC_IDS } from './zuk/constants';
import { ZULRAH_MAP_SQUARE, ZULRAH_MAP_SQUARE_OFFSETS } from './zulrah/constants';
import { buildZulrahControls } from './zulrah/controls';
import { ZULRAH_PLAYER_START, ZulrahEncounter } from './zulrah/ZulrahEncounter';

export interface EncounterCoreModule {
  readonly kind: string;
  readonly factory: (config?: Record<string, unknown>) => Encounter;
  readonly descriptor: EncounterDescriptor;
  /**
   * Extra encounter kinds built from the same class with a different config (Yama's contracts).
   *
   * They get their own factory but deliberately NO descriptor of their own: a variant is
   * selected through its parent, so `getDescriptor(variantKind)` stays undefined while
   * `getDescriptorForKind(variantKind)` resolves to the parent.
   *
   * Both registries derive their variant kinds from this map, so REGISTRATION happens in one
   * place — but the kind string itself also appears in the encounter's `variants` list
   * (`YAMA_CONTRACTS`), which is what the picker reads. `encounterModules.test.ts` pins the
   * two against each other.
   */
  readonly variantFactories?: Readonly<Record<string, () => Encounter>>;
  /** Play the encounter's intro animation when entering it. Defaults to false. */
  readonly enableIntro?: boolean;
  /**
   * Static control surface the UI renders without instantiating a fight. The Infinite Health,
   * Infinite Prayer and Infinite Special Attack aids are appended by
   * {@link encounterControlsForKind}; listing one here again renders it twice.
   */
  readonly controls: EncounterControls;
  /** Per-variant control surfaces; a variant kind absent here inherits {@link controls}. */
  readonly variantControls?: Readonly<Record<string, EncounterControls>>;
  /**
   * Where entering one of this kind's retired kinds (catalog `retiredKinds`) starts: the run setup it
   * stands for, saved over the player's own as a pick in the setup would be. `zuk` is wave 69.
   */
  readonly retiredEntries?: Readonly<Record<string, Readonly<Partial<MechanicsConfig>>>>;
  /**
   * Where entering through one of this kind's former slugs (catalog `legacySlugs`) starts, saved the
   * way a {@link retiredEntries} setup is. `/sol-heredit` is a direct Sol start, wave 12.
   */
  readonly legacySlugEntries?: Readonly<Record<string, Readonly<Partial<MechanicsConfig>>>>;
  /**
   * Opts run setups into walking to their start tile during the fight-start countdown.
   * Encounters without this hook, or whose hook returns false, keep their opening position.
   */
  readonly countdownMovement?: (mechanics: Readonly<Partial<MechanicsConfig>>) => boolean;
  /**
   * Whether a fresh run of this setup (an entry, Restart fight, Ctrl+R, a practice restart) counts
   * down before its first tick, where the fight-start countdown setting is on. Defaults to true. A
   * run that opens on a choice the player must make before anything happens is started by that
   * choice, so it opts out. Restored boundaries (a replay takeover) count down regardless.
   */
  readonly fightStartCountdown?: (mechanics: Readonly<Partial<MechanicsConfig>>) => boolean;
}

/**
 * Options are refused, not ignored the way Yama's factory ignores them: a recorded run whose
 * bootstrap carries options was built by an encounter that read them, so rebuilding it here
 * without them would replay a different fight under the recording's name. The run setup is
 * mechanics and the run seed an encounter seed.
 */
function createInfernoEncounter(options?: Record<string, unknown>): Encounter {
  const unsupported = Object.keys(options ?? {});
  if (unsupported.length > 0) {
    throw new TypeError(`Encounter 'inferno' accepts no constructor options; got: ${unsupported.join(', ')}`);
  }
  return new InfernoEncounter();
}

function createZulrahEncounter(options?: Record<string, unknown>): Encounter {
  const unsupported = Object.keys(options ?? {});
  if (unsupported.length > 0) {
    throw new TypeError(`Encounter 'zulrah' accepts no constructor options; got: ${unsupported.join(', ')}`);
  }
  return new ZulrahEncounter();
}

/**
 * General Graardor reads its own options (`parseBandosOptions`): the respawn lead-in, the
 * sergeants' offset, and the fixture-only pins. Missing or invalid fields default and unknown ones
 * are ignored, as docs/architecture/encounters.md (Determinism and run setup) asks.
 */
function createBandosEncounter(options?: Record<string, unknown>): Encounter {
  return new BandosEncounter(parseBandosOptions(options));
}

function createGreatOlmEncounter(options?: Record<string, unknown>): Encounter {
  const unsupported = Object.keys(options ?? {});
  if (unsupported.length > 0) {
    throw new TypeError(`Encounter 'great_olm' accepts no constructor options; got: ${unsupported.join(', ')}`);
  }
  return new GreatOlmEncounter();
}

/**
 * The run's set source (`ColosseumSetSource`): `modifiers`, the player's own set, checked by the
 * encounter for every start wave alike (`validateColosseumModifierSet`; none: every modifier off), or
 * `modifiersFollowSetup`, the start wave's default (`EncounterDescriptor.defaultModifiers`), which the
 * encounter resolves for every opening and which therefore carries no set.
 */
function createSolHereditEncounter(options?: Record<string, unknown>): Encounter {
  const parsed = solOptionsSchema.parse(options ?? {});
  return new SolHereditEncounter(undefined, parsed.modifiers, { modifiersFollowSetup: parsed.modifiersFollowSetup });
}

const solOptionsSchema = z
  .object({
    modifiers: z.record(z.string(), z.union([z.literal(1), z.literal(2), z.literal(3)])).optional(),
    modifiersFollowSetup: z.literal(true).optional(),
  })
  .strict()
  .refine((options) => options.modifiers === undefined || options.modifiersFollowSetup === undefined, {
    message: 'A set that follows the setup carries no modifiers',
  });

export const ENCOUNTER_CORE_MODULES: readonly EncounterCoreModule[] = [
  {
    kind: 'yama_p3',
    factory: () => new YamaEncounter(),
    enableIntro: true,
    descriptor: {
      kind: 'yama_p3',
      displayName: 'Yama - Phase 3',
      description: 'The Yama boss encounter',
      mapSquare: { x: 23, y: 157 },
      playerStart: [31, 37],
      loadsMapLocs: true,
      variants: YAMA_CONTRACTS,
      variantLabel: 'Contract',
      collision: { mode: 'auto', seed: [32, 30] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'YAMA DEFEATED',
        accent: 'blood',
      },
    },
    variantFactories: {
      yama_p3_divine: () => new YamaEncounter(DIVINE_SEVERANCE_CONFIG),
      yama_p3_forfeit_breath: () => new YamaEncounter(FORFEIT_BREATH_CONFIG),
      yama_p3_sensory: () => new YamaEncounter(SENSORY_CLOUDING_CONFIG),
      yama_p3_bloodied: () => new YamaEncounter(BLOODIED_BLOWS_CONFIG),
      yama_p3_glyphic: () => new YamaEncounter(GLYPHIC_ATTENUATION_CONFIG),
    },
    controls: buildYamaControls(),
    variantControls: {
      yama_p3_divine: buildYamaControls(DIVINE_SEVERANCE_CONFIG),
      yama_p3_forfeit_breath: buildYamaControls(FORFEIT_BREATH_CONFIG),
      yama_p3_sensory: buildYamaControls(SENSORY_CLOUDING_CONFIG),
      yama_p3_bloodied: buildYamaControls(BLOODIED_BLOWS_CONFIG),
      yama_p3_glyphic: buildYamaControls(GLYPHIC_ATTENUATION_CONFIG),
    },
  },
  {
    kind: 'lobby',
    factory: () => new LobbyEncounter(),
    descriptor: {
      kind: 'lobby',
      displayName: 'Lobby',
      description: 'Prifddinas lobby area',
      mapSquare: { x: 25, y: 73 },
      playerStart: [31, 25],
      collision: { mode: 'custom' },
    },
    controls: {
      defaultMechanicsConfig: { infiniteHealth: false },
      mechanicsToggles: [],
      debugActions: [],
    },
  },
  {
    kind: 'sol_heredit',
    factory: createSolHereditEncounter,
    descriptor: {
      kind: 'sol_heredit',
      displayName: 'Fortis Colosseum',
      description:
        'Start from any wave. Each cleared wave offers a choice of modifier and leads into the next, through to Sol Heredit at wave 12.',
      mapSquare: SOL_MAP_SQUARE,
      playerStart: [...SOL_PLAYER_START],
      modifiers: SOL_HEREDIT_MODIFIERS,
      setupNotes: SOL_HEREDIT_SETUP_NOTES,
      // The start wave's suggestion; a direct Sol start (wave 12) keeps Blasphemy III.
      defaultModifiers: (mechanics) => colosseumDefaultModifiers(resolveColosseumStartWave(mechanics)),
      defaultPreset: (mechanics) =>
        resolveColosseumStartWave(mechanics) === SOL_WAVE
          ? COLOSSEUM_DEFAULT_PRESETS.sol
          : COLOSSEUM_DEFAULT_PRESETS.waves,
      loadsMapLocs: true,
      isWorkInProgress: true,
      // The open waves arena; Sol's shield warriors close it from his control tick
      // (`SolHereditEncounter.refineArenaConfig`), at once for a direct wave-12 start.
      collision: { mode: 'auto', seed: [...SOL_PLAYER_START] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'SOL HEREDIT DEFEATED',
        accent: 'gold',
      },
    },
    controls: buildSolHereditControls(),
    legacySlugEntries: { 'sol-heredit': { [COLOSSEUM_START_WAVE_KEY]: String(SOL_WAVE) } },
    // A wave start (1-11, or a Retry of any wave, 12 included) opens on its modifier choice, and the
    // player's Continue starts the wave five ticks later; a direct Sol start opens on the fight itself,
    // so it alone counts down. The set has no say in the stage.
    fightStartCountdown: (mechanics) => planColosseumOpening(mechanics, COLOSSEUM_SET_FOLLOWS_SETUP).stage === 'sol',
  },
  {
    kind: 'inferno',
    factory: createInfernoEncounter,
    // Only a run started on wave 1 has an intro, the landing (`InfernoEncounter.getIntroConfig`).
    enableIntro: true,
    descriptor: {
      kind: 'inferno',
      displayName: 'The Inferno',
      description:
        'Start from any wave. Each cleared wave leads straight into the next, through to TzKal-Zuk at wave 69.',
      mapSquare: INFERNO_MAP_SQUARE,
      mapSquareOffsets: INFERNO_MAP_SQUARE_OFFSETS,
      playerStart: [...INFERNO_LANDING_TILE],
      loadsMapLocs: true,
      // The Rocky supports are packet-added locs: baked in here, opened at runtime as they collapse.
      // The static glyph (north of the arena, outside every wave's reach) is left out, as wave 69
      // replaces it with the moving NPC: the same single loc the scene leaves to its controller.
      collision: {
        mode: 'auto',
        seed: [...INFERNO_LANDING_TILE],
        dynamicLocs: INFERNO_PILLAR_COLLISION_LOCS,
        excludedStaticLocIds: ZUK_EXCLUDED_STATIC_LOC_IDS,
      },
      // The run is won on wave 69.
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'TZKAL-ZUK DEFEATED',
        accent: 'gold',
      },
    },
    controls: buildInfernoControls(),
    retiredEntries: { zuk: { [INFERNO_START_WAVE_KEY]: '69' } },
    // A practice start on waves 2-68 spawns its wave on GO, so the countdown is where the player sets
    // up (behind a pillar, say); wave 1 also gets it after its landing. Wave 69 opens on its fixed
    // start facing Zuk.
    countdownMovement: (mechanics) => resolveInfernoRunSetup(mechanics).startWave !== ZUK_WAVE,
  },
  {
    kind: DUKE_KIND,
    factory: () => new DukeEncounter(),
    descriptor: {
      kind: DUKE_KIND,
      displayName: 'Duke Sucellus',
      description: 'Face Duke Sucellus in Awakened mode from the opening or start at a later phase.',
      mapSquare: DUKE_MAP_SQUARE,
      playerStart: [...DUKE_START],
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'custom' },
      credits: { authors: [{ name: 'drgardner43', github: 'drgardner43' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'DUKE SUCELLUS DEFEATED',
        accent: 'gold',
      },
    },
    controls: DUKE_CONTROLS,
    retiredEntries: { [LEGACY_DUKE_KIND]: {} },
  },
  {
    kind: 'zulrah',
    factory: createZulrahEncounter,
    descriptor: {
      kind: 'zulrah',
      displayName: 'Zulrah',
      description: 'Zulrah at Zul-Andra: all four rotations, with its ranged, magic, jad and tail phases.',
      mapSquare: ZULRAH_MAP_SQUARE,
      mapSquareOffsets: ZULRAH_MAP_SQUARE_OFFSETS,
      playerStart: [...ZULRAH_PLAYER_START],
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'auto', seed: [...ZULRAH_PLAYER_START] },
      credits: { authors: [{ name: 'Fweshie', github: 'fweshcodr' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'ZULRAH DEFEATED',
        accent: 'gold',
      },
    },
    controls: buildZulrahControls(),
  },
  {
    kind: LEVIATHAN_KIND,
    factory: () => new LeviathanEncounter(),
    descriptor: {
      kind: LEVIATHAN_KIND,
      displayName: 'The Leviathan',
      description: 'Face the Leviathan in Awakened mode from the opening or start at its enrage.',
      mapSquare: LEVIATHAN_MAP_SQUARE,
      playerStart: [...LEVIATHAN_START],
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'custom' },
      credits: { authors: [{ name: 'Crecket', github: 'Crecket' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'THE LEVIATHAN DEFEATED',
        accent: 'gold',
      },
    },
    controls: LEVIATHAN_CONTROLS,
  },
  {
    kind: VARDORVIS_KIND,
    factory: () => new VardorvisEncounter(),
    descriptor: {
      kind: VARDORVIS_KIND,
      displayName: 'Vardorvis',
      description: 'Face Vardorvis in Awakened mode from the opening or start at a later phase.',
      mapSquare: VARDORVIS_MAP_SQUARE,
      playerStart: [...VARDORVIS_START],
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'custom' },
      credits: { authors: [{ name: 'Crecket', github: 'Crecket' }], thanks: [{ name: 'Swelly' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'VARDORVIS DEFEATED',
        accent: 'gold',
      },
    },
    controls: VARDORVIS_CONTROLS,
  },
  {
    kind: 'great_olm',
    factory: createGreatOlmEncounter,
    descriptor: {
      kind: 'great_olm',
      displayName: 'Great Olm',
      description: 'Solo the Great Olm in the Chambers of Xeric across all phases.',
      credits: {
        authors: [
          { name: 'Gorzoid', github: 'Gorzoid' },
          { name: 'Mango', github: 'Mangodrink' },
        ],
      },
      mapSquare: OLM_MAP_SQUARE,
      playerStart: [...OLM_PLAYER_START],
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'custom' },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'GREAT OLM DEFEATED',
        accent: 'gold',
      },
    },
    controls: buildGreatOlmControls(),
  },
  {
    kind: BANDOS_KIND,
    factory: createBandosEncounter,
    descriptor: {
      kind: BANDOS_KIND,
      displayName: 'General Graardor',
      description:
        'Solo General Graardor from an in-room respawn: his three sergeants, and the altar-door method on the middle row.',
      mapSquare: BANDOS_MAP_SQUARE,
      mapLevel: BANDOS_MAP_LEVEL,
      playerStart: [...BANDOS_PLAYER_START],
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'auto', seed: [...BANDOS_COLLISION_SEED] },
      credits: { authors: [{ name: 'Mango', github: 'Mangodrink' }] },
      locInteractions: BANDOS_LOC_INTERACTIONS,
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'GENERAL GRAARDOR DEFEATED',
        accent: 'gold',
      },
    },
    controls: buildBandosControls(),
  },
];

/** Every kind a module contributes: its base kind followed by its variant kinds. */
export function encounterKindsOf(module: EncounterCoreModule): readonly string[] {
  return [module.kind, ...Object.keys(module.variantFactories ?? {})];
}

const MODULE_BY_KIND: ReadonlyMap<string, EncounterCoreModule> = new Map(
  ENCOUNTER_CORE_MODULES.flatMap((module) => encounterKindsOf(module).map((kind) => [kind, module] as const)),
);

/** The module owning `kind`, whether `kind` is a base encounter or one of its variants. */
export function encounterModuleForKind(kind: string): EncounterCoreModule | undefined {
  return MODULE_BY_KIND.get(kind);
}

/**
 * Appended to every kind's own list rather than declared beside the other aids in
 * `GLOBAL_MECHANICS_TOGGLES`: in-fight Practice renders the encounter list raw, and only the setup
 * panel splices the globals around it, so a global aid declared only there would vanish
 * mid-fight. Every encounter gets the infinite cheats through this one path.
 */
const INFINITE_HEALTH_TOGGLE: MechanicsToggleInfo = { key: 'infiniteHealth', label: 'Infinite Health', group: 'aid' };
const INFINITE_PRAYER_TOGGLE: MechanicsToggleInfo = { key: 'infinitePrayer', label: 'Infinite Prayer', group: 'aid' };
const INFINITE_SPECIAL_ATTACK_TOGGLE: MechanicsToggleInfo = {
  key: 'infiniteSpecialAttack',
  label: 'Infinite Special Attack',
  group: 'aid',
};

const CONTROLS_BY_KIND: ReadonlyMap<string, EncounterControls> = new Map(
  ENCOUNTER_CORE_MODULES.flatMap((module) =>
    encounterKindsOf(module).map((kind) => {
      const controls = module.variantControls?.[kind] ?? module.controls;
      return [
        kind,
        {
          ...controls,
          mechanicsToggles: [
            ...controls.mechanicsToggles,
            INFINITE_HEALTH_TOGGLE,
            INFINITE_PRAYER_TOGGLE,
            INFINITE_SPECIAL_ATTACK_TOGGLE,
          ],
        },
      ] as const;
    }),
  ),
);

/**
 * The control surface for `kind`: its variant-specific entry, else its base encounter's, with the
 * infinite aids appended. Precomputed because Practice memoizes on the toggle list's identity.
 */
export function encounterControlsForKind(kind: string): EncounterControls | undefined {
  return CONTROLS_BY_KIND.get(kind);
}

/**
 * Whether entering `kind` plays the encounter's intro animation. Variants inherit their parent's
 * setting, which is how all Yama contracts stay in step with the base fight.
 */
export function encounterEnablesIntro(kind: string): boolean {
  return encounterModuleForKind(kind)?.enableIntro === true;
}

/** Whether a `kind` run with `mechanics` offers countdown start positioning without the setting. */
export function encounterOffersCountdownMovement(kind: string, mechanics: Readonly<Partial<MechanicsConfig>>): boolean {
  return encounterModuleForKind(kind)?.countdownMovement?.(mechanics) === true;
}

/** Whether a fresh `kind` run with `mechanics` counts down before it starts (see `fightStartCountdown`). */
export function encounterCountsDownFightStart(kind: string, mechanics: Readonly<Partial<MechanicsConfig>>): boolean {
  return encounterModuleForKind(kind)?.fightStartCountdown?.(mechanics) ?? true;
}

/**
 * Where entering `kind` lands: a live kind enters itself; a retired one (`zuk`) enters the kind that
 * owns it with the run setup it stands for (wave 69). Undefined for a kind nothing registers.
 */
export function resolveEncounterEntry(
  kind: string,
): { readonly kind: string; readonly mechanics: Readonly<Partial<MechanicsConfig>> } | undefined {
  const module = encounterModuleForKind(kind);
  if (module) return { kind, mechanics: {} };
  for (const candidate of ENCOUNTER_CORE_MODULES) {
    const mechanics = candidate.retiredEntries?.[kind];
    if (mechanics) return { kind: candidate.kind, mechanics };
  }
  return undefined;
}

/**
 * Where entering through the former slug `slug` lands: the kind it now routes under, with the run
 * setup its module gives it (`/sol-heredit` is wave 12), or none. Undefined for any other slug.
 */
export function resolveLegacySlugEntry(
  slug: string,
): { readonly kind: string; readonly mechanics: Readonly<Partial<MechanicsConfig>> } | undefined {
  const kind = LEGACY_SLUG_TO_KIND.get(slug);
  if (kind === undefined) return undefined;
  return { kind, mechanics: encounterModuleForKind(kind)?.legacySlugEntries?.[slug] ?? {} };
}
