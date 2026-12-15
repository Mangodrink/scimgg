import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { selectSetupToggles } from '../../components/EncounterPanel.helpers';
import type { EncounterCredits } from '../../core/encounters/encounterFactory';
import { resolveEncounterMapFootprint } from '../../core/encounters/mapFootprint';
import { SimulationEngine } from '../../core/SimulationEngine';
import { THRALL_KIND_VISUALS, THRALL_VARIANTS } from '../../core/thralls/thrallData';
import { HEALING_TOTEM_NPC_ID } from '../../npcs/colosseum/constants';
import { ZUK_HEALER_NPC_ID, ZUK_SEQS } from '../../npcs/inferno/constants';
import { getEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import { createSceneBuilderForKind } from '../../render/scene/sceneBuilderFactory';
import { YamaSceneCompositor } from '../../render/scene/YamaSceneCompositor';
import { encounterScene, UNBOOTSTRAPPED_CACHE_MANAGER } from '../../test/helpers/encounterScene';
import { BOOLEAN_MECHANICS_KEY_SET, type MechanicsConfig, mergeMechanicsConfig } from '../../types/simulation';
import {
  BANDOS_KIND,
  baseEncounterKind,
  canonicalEncounterKind,
  ENCOUNTER_CATALOG,
  isEncounterListed,
  LEVIATHAN_KIND,
  REGISTERED_CATALOG_KINDS,
  RETIRED_ENCOUNTER_KINDS,
} from '../catalog';
import { LEVIATHAN_CENTER, START_TILE as LEVIATHAN_START_TILE } from '../leviathan/arena';
import { LOBBY_BOSS_NPCS, LOBBY_NPC_ENCOUNTERS, LOBBY_PORTALS } from '../lobby/metadata';
import {
  ENCOUNTER_CORE_MODULES,
  encounterControlsForKind,
  encounterEnablesIntro,
  encounterKindsOf,
  encounterModuleForKind,
  resolveEncounterEntry,
  resolveLegacySlugEntry,
} from '../modules';
import {
  DEFAULT_ORBIT_PITCH,
  ENCOUNTER_PRESENTATION_MODULES,
  encounterDefaultCamera,
  encounterPresentationModuleForKind,
  FALLBACK_ENCOUNTER_CAMERA,
  orbitYawToward,
} from '../presentationModules';
import { encounterRegistry } from '../registry';
import {
  collectDeclaredNpcSeqIds,
  collectDeclaredSpotAnimIds,
  collectLoadedNpcTypes,
  ENCOUNTER_RENDER_CONFIGS,
} from '../renderConfigs';
import { LEGACY_SLUG_TO_KIND, RETIRED_SLUG_TO_KIND, SLUG_TO_KIND } from '../slugs';
import { YAMA_CONTRACTS } from '../yamaP3/contracts';

/**
 * Registration invariants, asserted against the registries rather than the manifest so a
 * manifest refactor cannot make them vacuous.
 */

const YAMA_BASE_KIND = 'yama_p3';
const YAMA_VARIANT_KINDS = [
  'yama_p3_divine',
  'yama_p3_forfeit_breath',
  'yama_p3_sensory',
  'yama_p3_bloodied',
  'yama_p3_glyphic',
] as const;

/** Every kind that owns a descriptor, i.e. is selectable in the picker in its own right. */
const BASE_KINDS = [
  'yama_p3',
  'lobby',
  'sol_heredit',
  'inferno',
  'duke',
  'zulrah',
  'leviathan',
  'vardorvis',
  'great_olm',
  'bandos',
] as const;
const BETA_ENCOUNTERS = [{ kind: 'sol_heredit', displayName: 'Fortis Colosseum', actorId: 'lobby-npc-2' }] as const;

describe('encounter registration invariants', () => {
  it('registers exactly the expected kinds, with no duplicates', () => {
    const kinds = encounterRegistry.getRegisteredKinds();
    expect(kinds).toEqual([...new Set(kinds)]);
    expect([...kinds].sort()).toEqual([...BASE_KINDS, ...YAMA_VARIANT_KINDS].sort());
  });

  it('retires Zuk into the Inferno: entering it starts wave 69, and its commands reach the Inferno', () => {
    expect(ENCOUNTER_CATALOG.find((entry) => entry.kind === 'zuk')).toBeUndefined();
    expect(ENCOUNTER_CATALOG.find((entry) => entry.kind === 'inferno')?.retiredKinds).toEqual([
      { kind: 'zuk', slug: 'zuk' },
    ]);
    expect(encounterRegistry.hasKind('zuk')).toBe(false);
    expect(canonicalEncounterKind('zuk')).toBe('inferno');
    expect(baseEncounterKind('zuk')).toBe('inferno');
    expect(resolveEncounterEntry('zuk')).toEqual({ kind: 'inferno', mechanics: { infernoStartWave: '69' } });
    expect(resolveEncounterEntry('inferno')).toEqual({ kind: 'inferno', mechanics: {} });
    expect(resolveEncounterEntry('nothing')).toBeUndefined();
    expect(RETIRED_SLUG_TO_KIND).toEqual(new Map([['zuk', 'zuk']]));
    // Every retired kind has somewhere to enter.
    for (const { retired, kind } of RETIRED_ENCOUNTER_KINDS) {
      expect(
        ENCOUNTER_CORE_MODULES.find((module) => module.kind === kind)?.retiredEntries?.[retired.kind],
      ).toBeDefined();
    }
    expect(
      encounterControlsForKind('inferno')
        ?.debugActions.filter(({ command }) => command.encounter === 'zuk')
        .map(({ command, label }) => ({ command, label })),
    ).toEqual([
      { command: { encounter: 'zuk', type: 'spawn-set' }, label: 'Spawn set' },
      { command: { encounter: 'zuk', type: 'spawn-jad' }, label: 'Spawn Jad' },
      { command: { encounter: 'zuk', type: 'spawn-healers' }, label: 'Spawn healers' },
      { command: { encounter: 'zuk', type: 'respawn-glyph' }, label: 'Reset shield' },
      { command: { encounter: 'zuk', type: 'clear-spawns' }, label: 'Clear minions' },
    ]);
    // The Zuk statue still stands in the lobby, and its card enters the Inferno at wave 69.
    expect(LOBBY_NPC_ENCOUNTERS['lobby-npc-0']).toMatchObject({ encounterKind: 'zuk', displayName: 'The Inferno' });
  });

  it('marks exactly the contributed and unfinished encounters with the Beta badge', () => {
    // The Inferno and Yama (with every contract) are out of Beta; dropping or adding a badge is a
    // product decision, so the whole set is pinned.
    const beta = ENCOUNTER_CORE_MODULES.flatMap((module) =>
      module.descriptor.isWorkInProgress ? [module.kind] : [],
    ).sort();
    expect(beta).toEqual(['bandos', 'duke', 'great_olm', 'leviathan', 'sol_heredit', 'vardorvis', 'zulrah']);
    for (const variant of encounterRegistry.getDescriptor(YAMA_BASE_KIND)?.variants ?? []) {
      expect(variant.isWorkInProgress, variant.encounterKind).toBeUndefined();
    }
  });

  it('registers the Inferno as a released encounter routed at /inferno', () => {
    expect(ENCOUNTER_CATALOG.find((entry) => entry.kind === 'inferno')).toMatchObject({
      registered: true,
      slug: 'inferno',
    });
    expect(encounterRegistry.getDescriptor('inferno')?.isWorkInProgress).toBeUndefined();
    expect(encounterRegistry.getDescriptor('inferno')).toMatchObject({
      displayName: 'The Inferno',
      loadsMapLocs: true,
      playerStart: [30, 32],
      collision: { mode: 'auto', seed: [30, 32] },
      victory: { narrative: 'TZKAL-ZUK DEFEATED' },
    });
    expect(encounterRegistry.getDescriptor('inferno')?.collision?.excludedStaticLocIds).toEqual(new Set([30338]));
    expect(encounterRegistry.getDescriptor('inferno')?.collision?.dynamicLocs?.map((loc) => loc.locId)).toEqual([
      30353, 30354, 30355,
    ]);
    expect(SLUG_TO_KIND.get('inferno')).toBe('inferno');
    // No lobby statue: the picker and the route are its entry points.
    const presentation = encounterPresentationModuleForKind('inferno')?.presentation;
    for (const copy of [
      encounterRegistry.getDescriptor('inferno')?.description,
      presentation?.blurb,
      presentation?.tagline,
    ]) {
      expect(copy, String(copy)).toBeTruthy();
      expect(copy, String(copy)).not.toMatch(/evidence|incomplete|capture|packet|provisional|bug/i);
    }
  });

  it('registers General Graardor as a listed beta encounter routed at /bandos, on plane 2 of its square', () => {
    expect(ENCOUNTER_CATALOG.find((entry) => entry.kind === 'bandos')).toEqual({
      kind: 'bandos',
      variantKinds: [],
      slug: 'bandos',
      registered: true,
      replayVersion: 1,
    });
    // Listed: the picker offers it. It has no lobby statue.
    expect(isEncounterListed('bandos')).toBe(true);
    expect(encounterRegistry.getDescriptor('bandos')).toMatchObject({
      displayName: 'General Graardor',
      mapSquare: { x: 44, y: 83 },
      mapLevel: 2,
      playerStart: [54, 42],
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'auto', seed: [54, 46] },
      victory: { narrative: 'GENERAL GRAARDOR DEFEATED' },
    });
    // The renderer stands actors and flies projectiles on the same level as the collision bake.
    expect(getEncounterRenderConfig('bandos')?.arenaLevel).toBe(2);
    // "Built by Mango" under the title: the same display name and profile as the Great Olm credit.
    expect(encounterRegistry.getDescriptor('bandos')?.credits).toEqual({
      authors: [{ name: 'Mango', github: 'Mangodrink' }],
    });
    expect(encounterRegistry.getDescriptor('great_olm')?.credits?.authors).toContainEqual({
      name: 'Mango',
      github: 'Mangodrink',
    });
    expect(SLUG_TO_KIND.get('bandos')).toBe('bandos');
    expect(LOBBY_PORTALS.filter((portal) => portal.encounterKind === 'bandos')).toEqual([]);
    expect(encounterRegistry.getDescriptor('bandos')?.description).not.toMatch(
      /evidence|incomplete|capture|packet|provisional|bug/i,
    );
  });

  it('declares the same usable objects on a descriptor as the live encounter answers with', () => {
    // The viewport reads the descriptor (before and without a fight); the engine reads the encounter.
    const kinds = encounterRegistry.getRegisteredKinds();
    expect(kinds.filter((kind) => encounterRegistry.getDescriptorForKind(kind)?.locInteractions)).toEqual(['bandos']);
    for (const kind of kinds) {
      const live = encounterRegistry.create(kind).getLocInteractionTargets?.() ?? [];
      expect(encounterRegistry.getDescriptorForKind(kind)?.locInteractions ?? [], kind).toEqual(live);
    }
    // Each object is a click target with a menu action and at least one tile to use it from.
    for (const target of encounterRegistry.getDescriptor('bandos')?.locInteractions ?? []) {
      expect(target.name.length, target.key).toBeGreaterThan(0);
      expect(target.option.length, target.key).toBeGreaterThan(0);
      expect(target.approachTiles.length, target.key).toBeGreaterThan(0);
    }
  });

  it('registers Great Olm as an unlisted beta encounter routed at /olm', () => {
    // Unlisted until release: /olm enters it, but no picker, search, lesson or statue offers it.
    expect(ENCOUNTER_CATALOG.find((entry) => entry.kind === 'great_olm')).toMatchObject({
      registered: true,
      unlisted: true,
      slug: 'olm',
    });
    expect(isEncounterListed('great_olm')).toBe(false);
    expect(encounterRegistry.getDescriptor('great_olm')).toMatchObject({
      displayName: 'Great Olm',
      credits: {
        authors: [
          { name: 'Gorzoid', github: 'Gorzoid' },
          { name: 'Mango', github: 'Mangodrink' },
        ],
      },
      isWorkInProgress: true,
      loadsMapLocs: true,
      playerStart: [32, 38],
      collision: { mode: 'custom' },
      victory: { narrative: 'GREAT OLM DEFEATED' },
    });
    expect(SLUG_TO_KIND.get('olm')).toBe('great_olm');
    const presentation = encounterPresentationModuleForKind('great_olm')?.presentation;
    for (const copy of [
      encounterRegistry.getDescriptor('great_olm')?.description,
      presentation?.blurb,
      presentation?.tagline,
    ]) {
      expect(copy, String(copy)).toBeTruthy();
      expect(copy, String(copy)).not.toMatch(/evidence|incomplete|capture|packet|provisional|bug/i);
    }
  });

  it('registers the Leviathan as a listed beta encounter routed at /awakened-leviathan, credited to Crecket', () => {
    expect(ENCOUNTER_CATALOG.find((entry) => entry.kind === LEVIATHAN_KIND)).toMatchObject({
      registered: true,
      slug: 'awakened-leviathan',
    });
    expect(isEncounterListed(LEVIATHAN_KIND)).toBe(true);
    expect(SLUG_TO_KIND.get('awakened-leviathan')).toBe(LEVIATHAN_KIND);
    expect(encounterRegistry.getDescriptor(LEVIATHAN_KIND)).toMatchObject({
      displayName: 'The Leviathan',
      credits: { authors: [{ name: 'Crecket', github: 'Crecket' }] },
      isWorkInProgress: true,
    });
  });

  it.each(BETA_ENCOUNTERS)('marks $displayName with the Beta badge', ({ kind, displayName, actorId }) => {
    // The badge is what marks the fight as not final; dropping it presents it as finished.
    expect(encounterRegistry.getDescriptor(kind)?.isWorkInProgress).toBe(true);
    expect(LOBBY_NPC_ENCOUNTERS[actorId]).toMatchObject({ encounterKind: kind, displayName });
    expect(LOBBY_BOSS_NPCS.find((npc) => npc.actorId === actorId)).toMatchObject({
      actorId,
      available: true,
    });
  });

  it.each(BETA_ENCOUNTERS)('keeps internal build-status prose out of every player-facing $displayName string', ({
    kind,
    actorId,
  }) => {
    // The Beta badge carries maturity in product vocabulary. Evidence and capture talk is
    // development provenance: it belongs in docs/, not in the picker, panel or lobby card.
    const presentation = encounterPresentationModuleForKind(kind)?.presentation;
    const playerCopy = [
      encounterRegistry.getDescriptor(kind)?.description,
      presentation?.blurb,
      presentation?.tagline,
      LOBBY_NPC_ENCOUNTERS[actorId].description,
    ];
    for (const copy of playerCopy) {
      expect(copy, String(copy)).toBeTruthy();
      expect(copy, String(copy)).not.toMatch(/evidence|incomplete|capture|packet|provisional|bug/i);
    }
  });

  it('offers a lobby encounter card only for statues whose encounter is registered', () => {
    // The card is what the statue click opens, so a card naming an unregistered kind is a
    // dead end: re-listing one here without also re-registering its kind puts a portal to
    // nothing back in the lobby.
    for (const [actorId, card] of Object.entries(LOBBY_NPC_ENCOUNTERS)) {
      // A retired kind (the Zuk statue) counts by the encounter it enters.
      const entry = resolveEncounterEntry(card.encounterKind);
      expect(entry && encounterRegistry.hasKind(entry.kind), `'${actorId}' cards an unregistered kind`).toBe(true);
    }

    for (const npc of LOBBY_BOSS_NPCS) {
      expect(Boolean(LOBBY_NPC_ENCOUNTERS[npc.actorId]), `'${npc.actorId}' availability disagrees with its card`).toBe(
        npc.available,
      );
    }
  });

  it.each([
    { kind: 'duke', actorId: 'lobby-npc-4' },
    { kind: 'vardorvis', actorId: 'lobby-npc-5' },
    { kind: LEVIATHAN_KIND, actorId: 'lobby-npc-6' },
    { kind: BANDOS_KIND, actorId: 'lobby-npc-7' },
  ])("words the $kind statue's one card as its encounter's descriptor", ({ kind, actorId }) => {
    const descriptor = encounterRegistry.getDescriptor(kind);
    expect(Object.entries(LOBBY_NPC_ENCOUNTERS).filter(([, card]) => card.encounterKind === kind)).toEqual([
      [actorId, { encounterKind: kind, displayName: descriptor?.displayName, description: descriptor?.description }],
    ]);
    expect(LOBBY_BOSS_NPCS.find((npc) => npc.actorId === actorId)).toMatchObject({ available: true });
  });

  it('sends every lobby portal to a registered encounter', () => {
    for (const portal of LOBBY_PORTALS) {
      expect(encounterRegistry.hasKind(portal.encounterKind), `portal '${portal.displayName}'`).toBe(true);
    }
  });

  it('builds an encounter whose kind matches its registration key', () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      // Yama contract variants intentionally report their own contract kind.
      expect(encounterRegistry.create(kind).kind, `kind mismatch for '${kind}'`).toBe(kind);
    }
  });

  it('gives every base kind a descriptor whose kind agrees with its key', () => {
    for (const kind of BASE_KINDS) {
      const descriptor = encounterRegistry.getDescriptor(kind);
      expect(descriptor, `missing descriptor for '${kind}'`).toBeDefined();
      expect(descriptor?.kind).toBe(kind);
    }
  });

  it('declares each map footprint with one origin entry, no repeated square, and the arena from the origin', () => {
    for (const kind of BASE_KINDS) {
      const descriptor = encounterRegistry.getDescriptor(kind);
      const offsets = descriptor?.mapSquareOffsets ?? [{ dx: 0, dy: 0 }];
      const keys = offsets.map(({ dx, dy }) => `${dx},${dy}`);
      expect(
        keys.filter((key) => key === '0,0'),
        `${kind}: origin entries`,
      ).toHaveLength(1);
      expect(keys, `${kind}: repeated map squares`).toEqual([...new Set(keys)]);
      if (!descriptor) continue;
      // Resolving checks the arena: one square at least, its south-west square the origin.
      const { arenaOffsets } = resolveEncounterMapFootprint(descriptor);
      expect(Math.min(...arenaOffsets.map(({ dx }) => dx)), `${kind}: arena west edge`).toBe(0);
      expect(Math.min(...arenaOffsets.map(({ dy }) => dy)), `${kind}: arena south edge`).toBe(0);
    }
  });

  it("keeps the Inferno's playable arena in its origin square, its four neighbors scenery only", () => {
    const descriptor = encounterRegistry.getDescriptor('inferno');
    if (!descriptor) throw new Error('no Inferno descriptor');
    const footprint = resolveEncounterMapFootprint(descriptor);
    expect(footprint.origin).toEqual({ x: 35, y: 83 });
    // Terrain, locs, the cache trim and the bake still read all five squares.
    expect(footprint.sceneOffsets).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 1, dy: 0 },
      { dx: 0, dy: -1 },
      { dx: -1, dy: 0 },
    ]);
    expect(footprint.arenaOffsets).toEqual([{ dx: 0, dy: 0 }]);
    expect(footprint.arenaTileExtent).toEqual({ width: 64, height: 64 });
    // The render config follows the descriptor: all five drawn, the origin alone composed for actors.
    expect(getEncounterRenderConfig('inferno')).toMatchObject({
      terrainMapSquare: { x: 35, y: 83 },
      mapSquareOffsets: footprint.sceneOffsets,
      arenaMapSquareOffsets: [{ dx: 0, dy: 0 }],
    });
  });

  it("takes every render config's map squares from its descriptor, never the presentation module", () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      const descriptor = encounterRegistry.getDescriptorForKind(kind);
      const config = getEncounterRenderConfig(kind);
      if (!descriptor || !config) continue;
      const footprint = resolveEncounterMapFootprint(descriptor);
      expect(config.terrainMapSquare, kind).toBe(footprint.origin);
      expect(config.mapSquareOffsets, kind).toBe(footprint.sceneOffsets);
      expect(config.arenaMapSquareOffsets, kind).toBe(footprint.arenaOffsets);
    }
  });

  it('gives Yama variants a factory but NO descriptor of their own', () => {
    for (const kind of YAMA_VARIANT_KINDS) {
      expect(encounterRegistry.hasKind(kind), `missing factory for '${kind}'`).toBe(true);
      expect(encounterRegistry.getDescriptor(kind), `unexpected descriptor for '${kind}'`).toBeUndefined();
      expect(encounterRegistry.getDescriptorForKind(kind)?.kind).toBe(YAMA_BASE_KIND);
    }
  });

  it('declares every Yama variant kind in the base descriptor variant list', () => {
    const variants = encounterRegistry.getDescriptor(YAMA_BASE_KIND)?.variants ?? [];
    const declared = variants.map((variant) => variant.encounterKind);
    for (const kind of YAMA_VARIANT_KINDS) {
      expect(declared, `variant '${kind}' not declared on the Yama descriptor`).toContain(kind);
    }
  });

  it('creates a scene for every registered encounter kind', () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      const scene = createSceneBuilderForKind(kind, { cacheManager: UNBOOTSTRAPPED_CACHE_MANAGER });
      expect(scene.isTerrainLoaded(), kind).toBe(false);
      scene.dispose?.();
    }
  });

  it('derives the registry from the manifest, with no duplicate kinds', () => {
    const manifestKinds = ENCOUNTER_CORE_MODULES.flatMap(encounterKindsOf);
    expect(manifestKinds).toEqual([...new Set(manifestKinds)]);
    expect([...manifestKinds].sort()).toEqual([...encounterRegistry.getRegisteredKinds()].sort());
  });

  it('gives the cache-backed combat scenes a render config', () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      if (kind === 'lobby') continue;
      expect(getEncounterRenderConfig(kind), `no render config for '${kind}'`).toBeDefined();
    }
  });

  it("gives Yama variants the base encounter's camera, intro and scene builder", () => {
    const yamaVariants = Object.keys(
      ENCOUNTER_CORE_MODULES.find((module) => module.kind === 'yama_p3')?.variantFactories ?? {},
    );
    expect(yamaVariants.length).toBe(5);
    for (const kind of yamaVariants) {
      expect(encounterDefaultCamera(kind)).toEqual(encounterDefaultCamera('yama_p3'));
      expect(encounterEnablesIntro(kind), `variant '${kind}' lost the intro`).toBe(true);
      expect(getEncounterRenderConfig(kind)).toEqual(getEncounterRenderConfig('yama_p3'));
      encounterScene(kind, YamaSceneCompositor).dispose();
    }
  });

  it('turns an orbit yaw toward a point by the camera’s own convention (0 north, 90 west, 180 south)', () => {
    expect(orbitYawToward([30, 30], [30, 40])).toBe(0);
    expect(orbitYawToward([30, 30], [20, 30])).toBe(90);
    expect(orbitYawToward([30, 30], [30, 20])).toBe(180);
    expect(orbitYawToward([30, 30], [40, 30])).toBe(270);
    // Wave 67: from the default start tile (34,44) to the Jad's center (SW 25,35, size 5: 27,37).
    expect(orbitYawToward([34, 44], [27, 37])).toBe(135);
  });

  it("preserves each encounter's opening camera", () => {
    // Pinned so a manifest edit cannot silently reframe an encounter's entry shot.
    expect(encounterDefaultCamera('lobby')).toEqual({ yaw: 0, pitch: -26.5, zoom: 200 });
    // The Inferno's ordinary waves open facing south, looking down at -50, somewhat zoomed out; wave 1 looks south from the
    // landing tile zoomed well out, wave 67 turns toward its Jad, wave 68 looks south further out over
    // all three, and wave 69 faces Zuk, north of its start tile, as TzKal-Zuk's own entry did.
    const waves = { yaw: 180, pitch: -50, zoom: 300 };
    expect(encounterDefaultCamera('inferno')).toEqual(waves);
    for (const wave of ['2', '30', '66'])
      expect(encounterDefaultCamera('inferno', { infernoStartWave: wave })).toEqual(waves);
    expect(encounterDefaultCamera('inferno', { infernoStartWave: '67' })).toEqual({ ...waves, yaw: 135 });
    expect(encounterDefaultCamera('inferno', { infernoStartWave: '68' })).toEqual({ ...waves, zoom: 220 });
    expect(encounterDefaultCamera('inferno', { infernoStartWave: '1' })).toEqual({
      yaw: 180,
      pitch: DEFAULT_ORBIT_PITCH,
      zoom: 160,
    });
    expect(encounterDefaultCamera('inferno', { infernoStartWave: '69', zukShieldStart: 'left' })).toEqual({
      yaw: 0,
      pitch: -55,
      zoom: 185,
    });
    // A setup camera is the encounter's own: the same mechanics elsewhere change nothing.
    expect(encounterDefaultCamera('yama_p3', { infernoStartWave: '69' })).toEqual(encounterDefaultCamera('yama_p3'));
    expect(encounterDefaultCamera('yama_p3')).toEqual({ yaw: 180, pitch: -62, zoom: 220 });
    // Sol's arena entry runs cam_forceangle(181, 0): north at 181 JAU, zoom left to the player.
    const solView = { yaw: 0, pitch: (-181 * 360) / 2048 };
    expect(encounterDefaultCamera('sol_heredit')).toEqual(solView);
    // A Colosseum wave start looks east from its west-side start tile, somewhat zoomed out; a direct
    // Sol start (12, or a start wave absent or unreadable) keeps his captured view.
    for (const wave of ['1', '6', '11'])
      expect(encounterDefaultCamera('sol_heredit', { colosseumStartWave: wave })).toEqual({
        yaw: 270,
        pitch: -50,
        zoom: 220,
      });
    for (const wave of ['12', 'x', '0', '13'])
      expect(encounterDefaultCamera('sol_heredit', { colosseumStartWave: wave })).toEqual(solView);
    // Great Olm defaults to facing the East wall (yaw 270) and flips to West (yaw 90) when olmSide is 'west'.
    expect(encounterDefaultCamera('great_olm')).toEqual({ yaw: 270, pitch: -52, zoom: 220 });
    expect(encounterDefaultCamera('great_olm', { olmSide: 'west' })).toEqual({ yaw: 90, pitch: -52, zoom: 220 });
    // The Leviathan faces its pool: east-north-east from the start by the west handholds, south-east from the
    // pathfinder's north-west corner where an enraged start puts the player.
    const leviathanView = { pitch: -45, zoom: 260 };
    expect(encounterDefaultCamera(LEVIATHAN_KIND)).toEqual({
      ...leviathanView,
      yaw: orbitYawToward(LEVIATHAN_START_TILE, LEVIATHAN_CENTER),
    });
    expect(encounterDefaultCamera(LEVIATHAN_KIND).yaw).toBeGreaterThan(270);
    expect(encounterDefaultCamera(LEVIATHAN_KIND).yaw).toBeLessThan(315);
    expect(encounterDefaultCamera(LEVIATHAN_KIND, { leviathanStartPhase: 'opening' })).toEqual(
      encounterDefaultCamera(LEVIATHAN_KIND),
    );
    expect(encounterDefaultCamera(LEVIATHAN_KIND, { leviathanStartPhase: 'enrage' })).toEqual({
      ...leviathanView,
      yaw: 225,
    });
    expect(encounterDefaultCamera('unknown_encounter')).toEqual(FALLBACK_ENCOUNTER_CAMERA);
  });

  it('opens a real Leviathan run facing the pool from where each start puts the player', () => {
    for (const leviathanStartPhase of ['opening', 'enrage']) {
      const state = new SimulationEngine({
        encounter: encounterRegistry.create(LEVIATHAN_KIND),
        mechanics: { leviathanStartPhase },
      }).getState();
      const { yaw } = encounterDefaultCamera(state.encounter.kind, state.mechanicsConfig);
      expect(yaw, leviathanStartPhase).toBe(orbitYawToward(state.playerPosition, LEVIATHAN_CENTER));
    }
  });

  it('opens a real Colosseum run on the view of its start, from the snapshot Grid reads at scene entry', () => {
    const run = (mechanics: Partial<MechanicsConfig>) =>
      new SimulationEngine({ encounter: encounterRegistry.create('sol_heredit'), mechanics }).getState();
    const solView = { yaw: 0, pitch: (-181 * 360) / 2048 };
    const wavesView = { yaw: 270, pitch: -50, zoom: 220 };
    // Every start wave the setup offers opens on the waves' view, except Sol's own.
    const choices = encounterControlsForKind('sol_heredit')?.mechanicsToggles.find(
      (toggle) => toggle.key === 'colosseumStartWave',
    )?.choices;
    expect(choices?.map((choice) => choice.value)).toEqual(Array.from({ length: 12 }, (_, index) => String(index + 1)));
    for (const { value } of choices ?? []) {
      const state = run({ colosseumStartWave: value });
      expect(encounterDefaultCamera(state.encounter.kind, state.mechanicsConfig)).toEqual(
        value === '12' ? solView : wavesView,
      );
    }
    // The default start is Sol, so a run with no setup opens on his view.
    const untouched = run({});
    expect(encounterDefaultCamera(untouched.encounter.kind, untouched.mechanicsConfig)).toEqual(solView);
  });

  it('opens a real run started on wave 69 facing Zuk, from the snapshot Grid reads at scene entry', () => {
    const run = (mechanics: Partial<MechanicsConfig>) =>
      new SimulationEngine({ encounter: encounterRegistry.create('inferno'), mechanics }).getState();
    const atZuk = run({ infernoStartWave: '69' });
    expect(encounterDefaultCamera(atZuk.encounter.kind, atZuk.mechanicsConfig)).toEqual({
      yaw: 0,
      pitch: -55,
      zoom: 185,
    });
    // The default start is wave 69, so a run with no setup opens on Zuk's view too.
    const untouched = run({});
    expect(encounterDefaultCamera(untouched.encounter.kind, untouched.mechanicsConfig)).toEqual({
      yaw: 0,
      pitch: -55,
      zoom: 185,
    });
    const waveOne = run({ infernoStartWave: '1' });
    expect(encounterDefaultCamera(waveOne.encounter.kind, waveOne.mechanicsConfig)).toEqual({
      yaw: 180,
      pitch: DEFAULT_ORBIT_PITCH,
      zoom: 160,
    });
    const waves = run({ infernoStartWave: '30' });
    expect(encounterDefaultCamera(waves.encounter.kind, waves.mechanicsConfig)).toEqual({
      yaw: 180,
      pitch: -50,
      zoom: 300,
    });
    const jads = run({ infernoStartWave: '68' });
    expect(encounterDefaultCamera(jads.encounter.kind, jads.mechanicsConfig)).toMatchObject({ yaw: 180, zoom: 220 });
  });

  it('offers every playable encounter a wiki page, and every stated contract its terms', () => {
    // A missing wikiUrl is silent: the panel simply renders no link, so the invariant is
    // asserted here rather than discovered when a player looks for the page and finds nothing.
    for (const kind of ['yama_p3', 'inferno', 'great_olm']) {
      const url = encounterPresentationModuleForKind(kind)?.presentation?.wikiUrl;
      expect(url, `encounter '${kind}' has no wiki page`).toMatch(/^https:\/\/oldschool\.runescape\.wiki\/w\//);
    }

    for (const variant of YAMA_CONTRACTS) {
      if (!variant.terms) continue;
      expect(variant.terms.length, `contract '${variant.id}' states no terms`).toBeGreaterThan(0);
      // A contract that states its terms is quoting a page, so it has to link the page it quotes
      // and name what signing it pays out — the two things the detail pane pins outside the scroll.
      expect(variant.wikiUrl, `contract '${variant.id}' quotes terms with no page`).toMatch(
        /^https:\/\/oldschool\.runescape\.wiki\/w\/Contract_of_/,
      );
      expect(variant.reward, `contract '${variant.id}' states terms but no reward`).toBeTruthy();
    }
  });

  it('credits valid, distinct GitHub accounts on every descriptor that has credits', () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      const credits = encounterRegistry.getDescriptor(kind)?.credits;
      if (credits) expect(encounterCreditProblems(credits), `credits on '${kind}'`).toEqual([]);
    }
  });

  it('rejects malformed credits', () => {
    const problems = encounterCreditProblems;
    expect(
      problems({
        authors: [{ name: 'example-author', github: 'example-author' }],
        thanks: [{ name: 'Example Helper' }],
      }),
    ).toEqual([]);
    // Either list alone is enough; an empty credits block is not.
    expect(problems({ thanks: [{ name: 'example-helper' }] })).toEqual([]);
    expect(problems({})).toEqual(['nobody is credited']);
    expect(problems({ authors: [], thanks: [] })).toEqual(['nobody is credited']);
    expect(problems({ authors: [{ name: ' padded ' }, { name: '' }] })).toEqual([
      "name ' padded ' is empty or untrimmed",
      "name '' is empty or untrimmed",
    ]);
    // Two different people may share a display name.
    expect(problems({ authors: [{ name: 'Alex' }], thanks: [{ name: 'Alex', github: 'example-alex' }] })).toEqual([]);
    // One GitHub account is one person, whatever the case, within or across the lists.
    expect(
      problems({
        authors: [
          { name: 'One', github: 'example-author' },
          { name: 'Two', github: 'Example-Author' },
        ],
      }),
    ).toEqual(["GitHub account 'Example-Author' is credited twice"]);
    expect(
      problems({
        authors: [{ name: 'One', github: 'example-author' }],
        thanks: [{ name: 'Two', github: 'EXAMPLE-AUTHOR' }],
      }),
    ).toEqual(["GitHub account 'EXAMPLE-AUTHOR' is credited twice"]);
    for (const github of ['@example', '-example', 'example-', 'ex--ample', 'ex_ample', 'a'.repeat(40)]) {
      expect(problems({ authors: [{ name: 'Example', github }] })).toEqual([`'${github}' is not a GitHub username`]);
    }
  });
});

const GITHUB_USERNAME = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/**
 * What is wrong with an encounter's credits, if anything: at least one person across the two
 * lists, trimmed non-empty names, valid GitHub usernames, and no GitHub account listed twice
 * (ignoring case) within or across the lists. Display names may repeat: two people can both be
 * called Alex.
 */
function encounterCreditProblems(credits: EncounterCredits): string[] {
  const people = [...(credits.authors ?? []), ...(credits.thanks ?? [])];
  const problems: string[] = [];
  if (people.length === 0) problems.push('nobody is credited');
  const accounts = new Set<string>();
  for (const person of people) {
    if (person.name === '' || person.name !== person.name.trim()) {
      problems.push(`name '${person.name}' is empty or untrimmed`);
    }
    if (person.github === undefined) continue;
    if (!GITHUB_USERNAME.test(person.github)) problems.push(`'${person.github}' is not a GitHub username`);
    const account = person.github.toLowerCase();
    if (accounts.has(account)) problems.push(`GitHub account '${person.github}' is credited twice`);
    accounts.add(account);
  }
  return problems;
}

describe('encounter catalog invariants', () => {
  it('keeps catalog kinds unique across bases and variants', () => {
    const kinds = ENCOUNTER_CATALOG.flatMap((entry) => [entry.kind, ...entry.variantKinds]);
    expect(kinds).toEqual([...new Set(kinds)]);
  });

  it('registers exactly the catalog-registered kinds', () => {
    expect([...encounterRegistry.getRegisteredKinds()].sort()).toEqual([...REGISTERED_CATALOG_KINDS].sort());
  });

  it('withholds every unregistered catalog entry from all product surfaces', () => {
    const unregistered = ENCOUNTER_CATALOG.filter((entry) => !entry.registered);
    for (const entry of unregistered) {
      for (const kind of [entry.kind, ...entry.variantKinds]) {
        expect(encounterRegistry.hasKind(kind), `withheld '${kind}' has a factory`).toBe(false);
        expect(encounterPresentationModuleForKind(kind), `withheld '${kind}' has presentation`).toBeUndefined();
        expect([...SLUG_TO_KIND.values()], `withheld '${kind}' is publicly routed`).not.toContain(kind);
        expect(
          LOBBY_PORTALS.some((portal) => portal.encounterKind === kind),
          `withheld '${kind}' has a lobby portal`,
        ).toBe(false);
        expect(
          Object.values(LOBBY_NPC_ENCOUNTERS).some((card) => card.encounterKind === kind),
          `withheld '${kind}' has a lobby card`,
        ).toBe(false);
      }
    }
  });

  it('keeps every unlisted entry registered and routed, but offered by no lobby statue or portal', () => {
    for (const entry of ENCOUNTER_CATALOG.filter((candidate) => candidate.unlisted)) {
      // Unlisting hides a shipped fight; withholding one is `registered: false`.
      expect(entry.registered, `unlisted '${entry.kind}' is not registered`).toBe(true);
      if (entry.slug !== null) expect(SLUG_TO_KIND.get(entry.slug), entry.slug).toBe(entry.kind);
      for (const kind of [entry.kind, ...entry.variantKinds]) {
        expect(encounterRegistry.hasKind(kind), kind).toBe(true);
        expect(isEncounterListed(kind), kind).toBe(false);
      }
      for (const { kind } of entry.retiredKinds ?? []) expect(isEncounterListed(kind), kind).toBe(false);
      // The lobby's statues and portals are hand-placed, so they are pinned here rather than filtered.
      expect(
        LOBBY_PORTALS.filter((portal) => baseEncounterKind(portal.encounterKind) === entry.kind),
        `unlisted '${entry.kind}' has a lobby portal`,
      ).toEqual([]);
      expect(
        Object.values(LOBBY_NPC_ENCOUNTERS).filter((card) => baseEncounterKind(card.encounterKind) === entry.kind),
        `unlisted '${entry.kind}' has a lobby card`,
      ).toEqual([]);
    }
  });

  it('lists every kind of every other entry, and a kind the catalog does not know', () => {
    for (const entry of ENCOUNTER_CATALOG.filter((candidate) => !candidate.unlisted)) {
      for (const kind of [entry.kind, ...entry.variantKinds, ...(entry.retiredKinds ?? []).map(({ kind }) => kind)]) {
        expect(isEncounterListed(kind), kind).toBe(true);
      }
    }
    expect(isEncounterListed('unknown_kind')).toBe(true);
  });

  it("matches the yama entry to YAMA_CONTRACTS' declared kinds exactly", () => {
    const entry = ENCOUNTER_CATALOG.find((candidate) => candidate.kind === 'yama_p3');
    const catalogKinds = [entry?.kind, ...(entry?.variantKinds ?? [])].sort();
    const contractKinds = [...new Set(YAMA_CONTRACTS.map((contract) => contract.encounterKind))].sort();
    expect(catalogKinds).toEqual(contractKinds);
  });

  it('derives the public slug table from registered catalog entries', () => {
    expect(SLUG_TO_KIND).toEqual(
      new Map([
        ['yama', 'yama_p3'],
        ['colosseum', 'sol_heredit'],
        ['inferno', 'inferno'],
        ['awakened-duke', 'duke'],
        ['zulrah', 'zulrah'],
        ['awakened-leviathan', 'leviathan'],
        ['awakened-vardorvis', 'vardorvis'],
        ['olm', 'great_olm'],
        ['bandos', 'bandos'],
      ]),
    );
  });

  it('routes the Colosseum at /colosseum and enters a direct Sol start from its former /sol-heredit', () => {
    expect(ENCOUNTER_CATALOG.find((entry) => entry.kind === 'sol_heredit')).toMatchObject({
      slug: 'colosseum',
      legacySlugs: ['sol-heredit'],
    });
    expect(LEGACY_SLUG_TO_KIND).toEqual(new Map([['sol-heredit', 'sol_heredit']]));
    // A live kind, not an alias: nothing saved or recorded is re-keyed.
    expect(canonicalEncounterKind('sol_heredit')).toBe('sol_heredit');
    expect(resolveEncounterEntry('sol_heredit')).toEqual({ kind: 'sol_heredit', mechanics: {} });
    expect(resolveLegacySlugEntry('sol-heredit')).toEqual({
      kind: 'sol_heredit',
      mechanics: { colosseumStartWave: '12' },
    });
    expect(resolveLegacySlugEntry('colosseum')).toBeUndefined();
    expect(resolveLegacySlugEntry('zuk')).toBeUndefined();
    // Every legacy slug's module says where it enters.
    for (const [slug, kind] of LEGACY_SLUG_TO_KIND) {
      expect(encounterModuleForKind(kind)?.legacySlugEntries?.[slug], slug).toBeDefined();
    }
  });

  it('agrees between manifest controls defaults and each live encounter', () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      expect(encounterControlsForKind(kind)?.defaultMechanicsConfig, `no controls for '${kind}'`).toEqual(
        encounterRegistry.create(kind).getDefaultMechanicsConfig(),
      );
    }
  });

  it('classifies every checkbox mechanic as boolean while leaving choices string-valued', () => {
    for (const module of ENCOUNTER_CORE_MODULES) {
      const controls = [module.controls, ...Object.values(module.variantControls ?? {})];
      for (const control of controls) {
        for (const toggle of control.mechanicsToggles) {
          expect(
            BOOLEAN_MECHANICS_KEY_SET.has(toggle.key),
            `mechanic '${toggle.key}' has the wrong persisted value kind`,
          ).toBe(toggle.choices === undefined);
        }
      }
    }
  });

  it('scopes every manifest debug command to its owning base encounter', () => {
    for (const module of ENCOUNTER_CORE_MODULES) {
      for (const kind of encounterKindsOf(module)) {
        const controls = encounterControlsForKind(kind);
        expect(controls, `no controls for '${kind}'`).toBeDefined();
        for (const action of controls?.debugActions ?? []) {
          // Zuk's commands keep their `zuk` namespace, which resolves to the Inferno.
          expect(baseEncounterKind(action.command.encounter), `command scope drift for '${kind}'`).toBe(
            baseEncounterKind(kind),
          );
        }
      }
    }
  });

  it('resolves every kind to its owning base kind', () => {
    for (const entry of ENCOUNTER_CATALOG) {
      expect(baseEncounterKind(entry.kind)).toBe(entry.kind);
      for (const variantKind of entry.variantKinds) {
        expect(baseEncounterKind(variantKind)).toBe(entry.kind);
      }
    }
    expect(baseEncounterKind('unknown_kind')).toBe('unknown_kind');
  });

  it('projects both manifests from registered catalog entries exactly', () => {
    const registeredBases = ENCOUNTER_CATALOG.filter((entry) => entry.registered);
    expect(ENCOUNTER_CORE_MODULES.map((module) => module.kind).sort()).toEqual(
      registeredBases.map((entry) => entry.kind).sort(),
    );
    for (const entry of registeredBases) {
      const module = ENCOUNTER_CORE_MODULES.find((candidate) => candidate.kind === entry.kind);
      expect(Object.keys(module?.variantFactories ?? {}).sort(), `variant drift for '${entry.kind}'`).toEqual(
        [...entry.variantKinds].sort(),
      );
    }
    for (const presentation of ENCOUNTER_PRESENTATION_MODULES) {
      expect(
        registeredBases.some((entry) => entry.kind === presentation.kind),
        `presentation entry for unknown or withheld kind '${presentation.kind}'`,
      ).toBe(true);
    }
  });

  it("resolves every registered kind's render config from the one its base kind registers", () => {
    // A config registered under any other key would never be drawn.
    const registeredBases = ENCOUNTER_CATALOG.filter((entry) => entry.registered).map((entry) => entry.kind);
    for (const kind of ENCOUNTER_RENDER_CONFIGS.keys()) {
      expect(registeredBases, `render config for unregistered base kind '${kind}'`).toContain(kind);
    }
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      const authored = ENCOUNTER_RENDER_CONFIGS.get(baseEncounterKind(kind));
      const resolved = getEncounterRenderConfig(kind);
      if (!authored) {
        expect(resolved, kind).toBeUndefined();
        continue;
      }
      for (const [field, value] of Object.entries(authored)) {
        expect(resolved?.[field as keyof typeof authored], `${kind} ${field}`).toBe(value);
      }
    }
  });

  it("draws each boss portrait from an npc and stand clip the encounter's render config keeps in the cache", () => {
    const declaredSeqIds = collectDeclaredNpcSeqIds();
    const portrayed: string[] = [];
    for (const module of ENCOUNTER_PRESENTATION_MODULES) {
      const portrait = module.presentation?.portrait;
      if (!portrait) continue;
      portrayed.push(module.kind);
      expect(Number.isInteger(portrait.npcTypeId) && portrait.npcTypeId >= 0, module.kind).toBe(true);
      // Only the render config's npcs are trimmed into the shipped cache.
      const config = ENCOUNTER_RENDER_CONFIGS.get(module.kind);
      const loadedNpcIds = [config?.primaryNpc?.npcTypeId, ...(config?.preloadNpcTypes ?? []).map((n) => n.npcTypeId)];
      expect(loadedNpcIds, module.kind).toContain(portrait.npcTypeId);
      if (portrait.idleSeqId !== undefined) expect(declaredSeqIds.has(portrait.idleSeqId), module.kind).toBe(true);
      const { yaw, pitch, focusHeight, span } = portrait.framing;
      expect([yaw, pitch, focusHeight, span].every(Number.isFinite), module.kind).toBe(true);
      expect(pitch, module.kind).toBeLessThanOrEqual(0);
      expect(span, module.kind).toBeGreaterThan(0);
    }
    expect(portrayed.sort()).toEqual([
      'bandos',
      'duke',
      'great_olm',
      'inferno',
      'leviathan',
      'sol_heredit',
      'vardorvis',
      'yama_p3',
      'zulrah',
    ]);
  });

  it('collects every npc clip a render config declares', () => {
    const ids = collectDeclaredNpcSeqIds(
      new Map([
        [
          'test',
          {
            primaryNpc: { actorId: 'boss', npcTypeId: 1, basePosition: [0, 0], size: 1, deathSeqId: 10 },
            preloadNpcTypes: [
              // -1 drops the walk clip rather than naming one.
              { npcTypeId: 1, walkSeqId: -1, attackClips: { swing: 11, unused: -1 } },
              { npcTypeId: 2, idleSeqId: 20, walkSeqId: 23, spawnSeqId: 21, deathSeqId: 22 },
            ],
          },
        ],
      ]),
    );
    expect([...ids.keys()].sort((a, b) => a - b)).toEqual([10, 11, 20, 21, 22, 23]);
    expect(ids.get(21)).toBe('test npc 2 spawn');
    expect(ids.get(23)).toBe('test npc 2 walk');
  });

  // Thralls load in every scene, so their assets are declared outside any one encounter's config.
  it("declares every thrall's NPC type, seqs and graphics", () => {
    const visuals = Object.values(THRALL_KIND_VISUALS);
    const seqIds = collectDeclaredNpcSeqIds();
    for (const { spawnSeqId, attackSeqId } of visuals) {
      expect(seqIds.has(spawnSeqId), `seq ${spawnSeqId}`).toBe(true);
      expect(seqIds.has(attackSeqId), `seq ${attackSeqId}`).toBe(true);
    }
    const loaded = collectLoadedNpcTypes().map((type) => type.npcTypeId);
    for (const { npcTypeId } of THRALL_VARIANTS) expect(loaded, `npc ${npcTypeId}`).toContain(npcTypeId);
    const spotAnimIds = collectDeclaredSpotAnimIds();
    const graphics = visuals.flatMap((kind) => [
      kind.playerCastSpotAnimId,
      kind.spawnSpotAnimId,
      ...(kind.projectileId === null ? [] : [kind.projectileId]),
      ...(kind.impactSpotAnimId === null ? [] : [kind.impactSpotAnimId]),
    ]);
    expect(graphics.sort((a, b) => a - b)).toEqual([1873, 1874, 1875, 1903, 1904, 1905, 1906, 1907, 1908]);
    for (const id of graphics) expect(spotAnimIds.has(id), `spotanim ${id}`).toBe(true);
  });

  it('opts only Sol healing totems into a relative transparent depth tolerance', () => {
    const configured = [...ENCOUNTER_RENDER_CONFIGS].flatMap(([kind, config]) =>
      (config.preloadNpcTypes ?? [])
        .filter((type) => type.transparentDepthBiasOffset !== undefined)
        .map((type) => ({
          kind,
          npcTypeId: type.npcTypeId,
          offset: type.transparentDepthBiasOffset,
          base: type.depthBias,
        })),
    );
    expect(configured).toEqual([
      {
        kind: 'sol_heredit',
        npcTypeId: HEALING_TOTEM_NPC_ID,
        offset: (8 * 2) / (2 ** 24 - 1),
        base: undefined,
      },
    ]);
  });

  it('plays the Jal-MejJak spawn clip from the render config spawn tick, not an attack cue', () => {
    const healer = ENCOUNTER_RENDER_CONFIGS.get('inferno')?.preloadNpcTypes?.find(
      (type) => type.npcTypeId === ZUK_HEALER_NPC_ID,
    );
    expect(healer?.spawnSeqId).toBe(ZUK_SEQS.jalMejJak.spawn);
    expect(Object.values(healer?.attackClips ?? {})).not.toContain(ZUK_SEQS.jalMejJak.spawn);
  });

  it('keeps reserved slugs unique across the whole catalog', () => {
    const slugs = ENCOUNTER_CATALOG.flatMap((entry) => (entry.slug === null ? [] : [entry.slug]));
    expect(slugs).toEqual([...new Set(slugs)]);
  });
});

describe('infinite cheat aids', () => {
  const INFINITE_HEALTH_TOGGLE = { key: 'infiniteHealth', label: 'Infinite Health', group: 'aid' };
  const INFINITE_SPECIAL_ATTACK_TOGGLE = {
    key: 'infiniteSpecialAttack',
    label: 'Infinite Special Attack',
    group: 'aid',
  };

  it('gives every registered kind exactly one of each infinite cheat in the HUD list', () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      const toggles = encounterControlsForKind(kind)?.mechanicsToggles ?? [];
      expect(
        toggles.filter((toggle) => toggle.key === 'infiniteHealth'),
        `'${kind}' HUD toggle list`,
      ).toEqual([INFINITE_HEALTH_TOGGLE]);
      expect(
        toggles.filter((toggle) => toggle.key === 'infiniteSpecialAttack'),
        `'${kind}' HUD toggle list`,
      ).toEqual([INFINITE_SPECIAL_ATTACK_TOGGLE]);
    }
  });

  it('lists Infinite Prayer right after Infinite Health for every registered kind', () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      const keys = (encounterControlsForKind(kind)?.mechanicsToggles ?? []).map((toggle) => toggle.key);
      expect(
        keys.filter((key) => key === 'infinitePrayer'),
        `'${kind}' HUD toggle list`,
      ).toHaveLength(1);
      expect(keys[keys.indexOf('infiniteHealth') + 1], `'${kind}' HUD toggle list`).toBe('infinitePrayer');
      expect(
        encounterControlsForKind(kind)?.mechanicsToggles.find((toggle) => toggle.key === 'infinitePrayer'),
      ).toEqual({
        key: 'infinitePrayer',
        label: 'Infinite Prayer',
        group: 'aid',
      });
    }
  });

  it('keeps the infinite cheats out of the pre-fight setup rail', () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      const toggles = encounterControlsForKind(kind)?.mechanicsToggles ?? [];
      const setupKeys = selectSetupToggles(toggles).map((toggle) => toggle.key);
      expect(setupKeys, `'${kind}' setup rail`).not.toContain('infiniteHealth');
      expect(setupKeys, `'${kind}' setup rail`).not.toContain('infiniteSpecialAttack');
      expect(setupKeys, `'${kind}' setup rail`).not.toContain('infinitePrayer');
    }
  });

  it('leaves the infinite cheats off by default for every registered kind', () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      const defaults = encounterControlsForKind(kind)?.defaultMechanicsConfig;
      const merged = mergeMechanicsConfig(defaults);
      expect(merged.infiniteHealth, `'${kind}' starts invulnerable`).toBe(false);
      expect(merged.infiniteSpecialAttack, `'${kind}' starts with infinite special attack`).toBe(false);
      expect(merged.infinitePrayer, `'${kind}' starts with infinite prayer`).toBe(false);
    }
  });

  it('returns the same controls object on every lookup, and none for an unknown kind', () => {
    for (const kind of encounterRegistry.getRegisteredKinds()) {
      expect(encounterControlsForKind(kind), `'${kind}' controls identity`).toBe(encounterControlsForKind(kind));
    }
    expect(encounterControlsForKind('unknown_kind')).toBeUndefined();
  });
});

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts'];

const FORBIDDEN_UI_SEGMENTS = ['/src/render/', '/src/components/', '/src/hooks/', '/src/contexts/'];

function importSpecifiers(content: string, includeTypes = false): string[] {
  const specifiers: string[] = [];
  // Comments are stripped first: a docblock merely CONTAINING the word `import` otherwise
  // starts a match whose body bridges into real code.
  // The `//` strip is line-anchored so a `https://` inside a string survives.
  const code = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
  // Statement-shaped — the body may not cross a semicolon or a quote — so a side-effect
  // `import './x';` cannot make the non-greedy body jump to a later statement's `from`.
  for (const match of code.matchAll(/(?:import|export)\s+(type\s+)?[^;'"]*?from\s*(['"])([^'"]+)\2/g)) {
    if (includeTypes || match[1] === undefined) specifiers.push(match[3]);
  }
  for (const match of content.matchAll(/import\s*(['"])([^'"]+)\1/g)) {
    specifiers.push(match[2]);
  }
  for (const match of content.matchAll(/import\s*\(\s*(['"])([^'"]+)\1\s*\)/g)) {
    specifiers.push(match[2]);
  }
  return specifiers;
}

describe('core import boundary', () => {
  // happy-dom rewrites `import.meta.url` to an http scheme, so anchor on the vitest cwd.
  const srcDir = resolve(process.cwd(), 'src');

  it('keeps src/core free of runtime imports from encounter implementations, render, and UI', () => {
    const coreDir = join(srcDir, 'core');
    const offenders: string[] = [];

    const visit = (dir: string): void => {
      for (const dirent of readdirSync(dir, { withFileTypes: true })) {
        if (dirent.name === '__tests__') continue;
        const filePath = join(dir, dirent.name);
        if (dirent.isDirectory()) {
          visit(filePath);
          continue;
        }
        if (!SOURCE_EXTENSIONS.some((extension) => dirent.name.endsWith(extension))) continue;
        const coreRelative = relative(coreDir, filePath);
        for (const specifier of importSpecifiers(readFileSync(filePath, 'utf8'))) {
          if (!specifier.startsWith('.')) continue;
          const resolved = resolve(dirname(filePath), specifier);
          // The catalog is pure identity data — the one src/encounters module core may use.
          const isEncounterImport =
            resolved.includes('/src/encounters/') && !resolved.endsWith('/src/encounters/catalog');
          if (
            isEncounterImport ||
            resolved.includes('/src/npcs/') ||
            FORBIDDEN_UI_SEGMENTS.some((segment) => resolved.includes(segment))
          ) {
            offenders.push(`${coreRelative} -> ${specifier}`);
          }
        }
      }
    };
    visit(coreDir);

    expect(offenders).toEqual([]);
  });

  it('keeps the catalog itself free of runtime imports', () => {
    const content = readFileSync(join(srcDir, 'encounters', 'catalog.ts'), 'utf8');
    expect(importSpecifiers(content)).toEqual([]);
  });

  it.each([
    { directory: 'core/actors', forbidden: '/src/npcs/' },
    { directory: 'npcs', forbidden: '/src/encounters/' },
  ])('keeps $directory independent of concrete implementation dependencies, including types', ({
    directory,
    forbidden,
  }) => {
    const offenders: string[] = [];
    const visit = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '__tests__') continue;
        const filePath = join(dir, entry.name);
        if (entry.isDirectory()) visit(filePath);
        else if (SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension))) {
          for (const specifier of importSpecifiers(readFileSync(filePath, 'utf8'), true)) {
            if (specifier.startsWith('.') && resolve(dirname(filePath), specifier).includes(forbidden)) {
              offenders.push(`${relative(srcDir, filePath)} -> ${specifier}`);
            }
          }
        }
      }
    };

    visit(join(srcDir, directory));

    expect(offenders).toEqual([]);
  });
});

describe('encounter listing ratchet', () => {
  /**
   * Every runtime module that enumerates the encounters, and why it may. A list a player chooses from
   * must leave unlisted encounters out (`isEncounterListed`); a new enumeration fails here until it is
   * reviewed for that and added.
   */
  const REVIEWED_ENUMERATIONS: Readonly<Record<string, string>> = {
    'components/EncounterPicker.tsx': 'the picker rail (encounterRailDescriptors) leaves unlisted kinds out',
    'components/trainingCourses.ts': 'training courses leave unlisted kinds out',
    'core/encounters/encounterFactory.ts': 'defines getRegisteredKinds',
    'encounters/catalog.ts': 'defines the catalog',
    'encounters/modules.ts': 'defines the core manifest',
    'encounters/presentationModules.ts': 'defines the presentation manifest',
    'encounters/registry.ts': 'builds the registry from the manifest',
    'encounters/routeQuery.ts': 'route query keys, not a list',
    'encounters/slugs.ts': 'routes: an unlisted kind stays routable',
    'harness/ui/UiHarnessApp.tsx': 'dev-only UI harness, never built for production',
    'harness/ui/harnessControls.ts': 'dev-only UI harness, never built for production',
    'hooks/useEncounterEquipment.ts': 'per-kind default presets, not a list',
    'services/AssetPreloader.ts': 'preloads picker art, shows nothing',
  };
  const ENUMERATION =
    /\bgetRegisteredKinds\s*\(|\b(?:ALL_ENCOUNTER_KINDS|ENCOUNTER_CORE_MODULES|ENCOUNTER_PRESENTATION_MODULES|ENCOUNTER_CATALOG|REGISTERED_CATALOG_KINDS)\b/;

  it('enumerates encounters only in modules reviewed for unlisted encounters', () => {
    const srcDir = resolve(process.cwd(), 'src');
    const found: string[] = [];
    const visit = (dir: string): void => {
      for (const dirent of readdirSync(dir, { withFileTypes: true })) {
        if (dirent.name === '__tests__' || dirent.name === 'test') continue;
        const filePath = join(dir, dirent.name);
        if (dirent.isDirectory()) visit(filePath);
        else if (SOURCE_EXTENSIONS.some((extension) => dirent.name.endsWith(extension))) {
          if (ENUMERATION.test(readFileSync(filePath, 'utf8'))) found.push(relative(srcDir, filePath));
        }
      }
    };
    visit(srcDir);
    expect(found.sort()).toEqual(Object.keys(REVIEWED_ENUMERATIONS).sort());
  });
});

describe('encounter command architecture ratchet', () => {
  const rootDir = process.cwd();
  const forbidden = [
    /\bsetOption\s*[?(]/,
    /\btriggerDebugAction\b/,
    /\bsetFirstRangeMageType\b/,
    /type\s*:\s*['"]debugAction['"]/,
    /['"]trigger-debug-action['"]/,
    /['"]set-yama-first-attack['"]/,
  ];

  it('keeps removed string mutation paths out of runtime source', () => {
    const offenders: string[] = [];
    const visit = (dir: string): void => {
      for (const dirent of readdirSync(dir, { withFileTypes: true })) {
        if (dirent.name === '__tests__' || dirent.name === 'test') continue;
        const filePath = join(dir, dirent.name);
        if (dirent.isDirectory()) {
          visit(filePath);
          continue;
        }
        if (!SOURCE_EXTENSIONS.some((extension) => dirent.name.endsWith(extension))) continue;
        const content = readFileSync(filePath, 'utf8');
        if (forbidden.some((pattern) => pattern.test(content))) offenders.push(relative(rootDir, filePath));
      }
    };

    visit(join(rootDir, 'src'));
    expect(offenders).toEqual([]);
  });
});
