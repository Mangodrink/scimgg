/**
 * The presentation-side encounter manifest: what the renderer and UI need beyond an encounter's
 * render config. A row is optional: an encounter without one gets the common scene, the default
 * camera and no encounter-specific event rules (core events and frame-embedded sounds need no row).
 *
 * Sibling of {@link ./modules}, which carries the simulation side. The split exists because
 * the core manifest reaches node-environment consumers through the composition root
 * ({@link ./registry}), and everything below reaches into the render layer — so it lives here
 * instead.
 *
 * Variant kinds are expanded from the core manifest, so Yama's contracts inherit this
 * entry's scene builder, camera, and audio without being listed again. Render configs are
 * registered in `ENCOUNTER_RENDER_CONFIGS`, not here.
 *
 */
import type { ComponentType } from 'react';
import { dukeAudioRules } from '../audio/dukeAudio';
import type { SoundRules } from '../audio/EventAudioPlayer';
import { leviathanAudioRules } from '../audio/leviathanAudioRules';
import { olmAudioRules } from '../audio/olmAudioRules';
import { solHereditAudioRules } from '../audio/solHereditAudioRules';
import { vardorvisAudioRules } from '../audio/vardorvisAudioRules';
import { yamaAudioRules } from '../audio/yamaAudioRules';
import { zukAudioRules } from '../audio/zukAudioRules';
import type { EncounterSnapshot } from '../core/encounters/snapshot';
import type { InterfacePress } from '../core/encounters/types';
import type { EmittableGameEvent } from '../core/events/TickEvents';
import type { InterfaceClearArea } from '../layout/interfaceClearArea';
import { GRAARDOR_NPC_ID, GRAARDOR_SEQS } from '../npcs/bandos/constants';
import { SOL_NPC_ID } from '../npcs/colosseum/constants';
import { DUKE_NPC_ID } from '../npcs/duke/duke';
import { ZUK_NPC_ID, ZUK_SEQS } from '../npcs/inferno/constants';
import { LEVIATHAN_NPC_ID } from '../npcs/leviathan/leviathan';
import { OLMLET_NPC_ID } from '../npcs/olm/constants';
import { VARDORVIS_NPC_ID } from '../npcs/vardorvis/vardorvis';
import { ZULRAH_RANGED_NPC_ID, ZULRAH_SEQS } from '../npcs/zulrah/constants';
import type { BossPortraitConfig } from '../render/preview/bossPortraitFraming';
import { OSRS_DEFAULT_PITCH } from '../render/projections/Projection3D';
import { createDukeSceneBuilder, DUKE_ASLEEP_MENU_TYPE } from '../render/scene/dukeSceneBuilder';
import { createLeviathanSceneBuilder } from '../render/scene/leviathanSceneBuilder';
import { createLobbySceneBuilder } from '../render/scene/lobbySceneBuilder';
import { createOlmSceneBuilder } from '../render/scene/olmSceneBuilder';
import type { SceneBuilderFactory } from '../render/scene/sceneBuilderFactory';
import { createSolHereditSceneBuilder } from '../render/scene/solHereditSceneBuilder';
import { createYamaSceneBuilder } from '../render/scene/yamaSceneBuilder';
import { createZukSceneBuilder } from '../render/scene/zukSceneBuilder';
import type { WidgetModelSource } from '../render/widgetModel/widgetModelPoser';
import type { NpcType } from '../rs/config/npctype/NpcType';
import { YAMA_NPC_ID } from '../rs/model/NpcModelLoader';
import type { SceneNpcHighlight } from '../types/npcHighlight';
import type { Coordinate, MechanicsConfig } from '../types/simulation';
import { BANDOS_KIND, DUKE_KIND, LEVIATHAN_KIND, VARDORVIS_KIND } from './catalog';
import { FIRST_COLOSSEUM_WAVE, LAST_COLOSSEUM_WAVE } from './colosseum/waves/waveTable';
import { DUKE_SEQS } from './duke/constants';
import { OLM_SIDE_KEY } from './greatOlm/controls';
import { FIRST_INFERNO_WAVE, INFERNO_PRACTICE_START_TILE, WAVE_67_JAD_TILE, ZUK_WAVE } from './inferno/constants';
import { INFERNO_START_WAVE_KEY } from './inferno/controls';
import { LEVIATHAN_CENTER, START_TILE as LEVIATHAN_START_TILE } from './leviathan/arena';
import { LEVIATHAN_SEQS } from './leviathan/constants';
import { LEVIATHAN_START_PHASE_KEY } from './leviathan/controls';
import { PATHFINDER_CORNERS } from './leviathan/pathfinder';
import { ENCOUNTER_CORE_MODULES, encounterKindsOf } from './modules';
import { COLOSSEUM_START_WAVE_KEY } from './solHeredit/controls';
import { vardorvisNpcHighlights } from './vardorvis/axeTrueTiles';
import { StrangleOverlay } from './vardorvis/StrangleOverlay';
import { strangleBlocksGameView } from './vardorvis/strangleInterface';

/** Orbit camera the scene opens on. Omit to accept the default south-facing view. */
export interface EncounterCameraConfig {
  readonly yaw: number;
  readonly pitch: number;
  /**
   * Opening zoom, in the client's fov units — the value the scroll wheel moves, 128 (out) to
   * 896 (in). Omit for the game's default 512. An encounter frames a large boss by opening
   * zoomed out, never by moving the camera: its distance always follows pitch as in the game.
   */
  readonly zoom?: number;
}

/** Display-only chrome for the encounter picker (hero art, thumbnails, taglines). */
export interface EncounterPresentation {
  /** Short title for the rail entry and detail headline (falls back to descriptor displayName). */
  readonly title?: string;
  /** Full hero render (transparent PNG), shown in the detail pane. */
  readonly heroArt?: string;
  /** When true, render the hero as a full standing figure anchored right (vs. a centered bust). */
  readonly heroArtFull?: boolean;
  readonly thumb?: string;
  /** How the thumbnail fills its frame: a chathead is contained, a splash is cover-cropped. */
  readonly thumbFit?: 'contain' | 'cover';
  /** Kicker under the detail headline, e.g. "Phase 3 · The Judge of the Dead". */
  readonly tagline?: string;
  /** Short phase/wave identity retained when setup hides the descriptive copy. */
  readonly setupContext?: string;
  /** The picker's name for the one row of an encounter without contracts. Defaults to "Standard Fight". */
  readonly entryName?: string;
  /** One short sentence in the detail hero. */
  readonly blurb?: string;
  /** Wiki page for the fight, offered from the encounter panel. Prefer the strategy guide. */
  readonly wikiUrl?: string;
  /**
   * The live model `BossPortrait` draws in place of {@link thumb}. Its NPC must be one the
   * encounter's render config loads, and an `idleSeqId` one it declares, so the trimmed cache
   * keeps both (`encounterModules.test.ts`).
   */
  readonly portrait?: BossPortraitConfig;
}

/** An opening view for runs whose setup has every one of `mechanics`' values. */
export interface EncounterSetupCamera {
  readonly mechanics: Readonly<Partial<MechanicsConfig>>;
  readonly camera: EncounterCameraConfig;
}

/**
 * What an encounter's on-screen interface ({@link EncounterPresentationModule.interfaceOverlay}) receives.
 * Grid mounts it once over the visible game viewport, above the scene and below the HUD panels, menus and tooltips.
 */
export interface EncounterInterfaceOverlayProps {
  /** The displayed encounter's snapshot, the replayed one while replaying. */
  readonly snapshot: EncounterSnapshot;
  /**
   * Client cycles (20 ms, 30 per tick) since tick 0, fractional: the render loop's interpolated tick times 30, never behind the committed tick. It advances every animation frame, freezes while paused and follows the speed multiplier, so fades timed in client cycles run smoothly. It is not monotonic across a backward replay seek, and right after one it can briefly show a stale larger value (the render loop's last interpolated tick) until the loop catches up, so a fade must derive its progress from the cycle and the snapshot, never from cycles it remembered.
   */
  readonly cycle: number;
  /**
   * The engine's committed tick, which can trail `cycle` by up to a tick while the tick timer runs late. Gate anything the engine also gates (a click it will accept or refuse) on this, not on `cycle`. When it is left out, the tick `cycle` shows is used.
   */
  readonly currentTick?: number;
  /**
   * The visible game view the overlay is centred in, in the overlay's own layout pixels (interface pixels: the slot's box divided by the game interface scale), so an interface can cover the share of the view it does in the client. Null when the host gives no size; draw at the overlay's own size then.
   */
  readonly viewSize?: { readonly width: number; readonly height: number } | null;
  /**
   * The part of the view the client's chrome leaves clear, in the same pixels and view-local (`InterfaceClearArea`): the whole view on desktop, the gameframe less the native chrome in the Mobile layout. Decoration may cover the whole view; interactive content goes where `placeInterfaceContent` puts it in this area, so every part of it can be pressed. Null when the host gives none; centre on the view then.
   */
  readonly clearArea?: InterfaceClearArea | null;
  /** The cache loaders to draw interface models from, null until the cache has loaded (and always in the UI harness). */
  readonly models?: WidgetModelSource | null;
  /**
   * The player's presses on the interface, each at the client cycle it was made on: this session's while playing, the recording's while replaying (`InterfacePress`). The client answers a press itself from the next cycle, before the server sees the click, so an overlay draws that answer from these rather than from the snapshot, which learns of the click only when it lands. Empty when the host keeps none.
   */
  readonly presses?: readonly InterfacePress[];
  /**
   * Clicks component `component` of interface `interfaceId`: the host keeps the press at the cycle shown and sends the click through the input lag. False when the engine refuses the click, or while replaying.
   */
  readonly onClick: (interfaceId: string, component: number) => boolean;
  /**
   * Plays sounds the client makes on its own, such as a press's, as events the displayed encounter's audio rules resolve. The overlay calls it as the cycle shown reaches the sound, live and in replay, and not again for the same press.
   */
  readonly onSounds?: (events: readonly EmittableGameEvent[]) => void;
}

export interface EncounterPresentationModule {
  readonly kind: string;
  /** A scene of its own, for presentation the common `SceneCompositor` lacks. Omit for that scene. */
  readonly sceneBuilder?: SceneBuilderFactory;
  /** Encounter-supplied NPC interaction data, such as the Feed action on sleeping Duke. */
  readonly localNpcTypes?: ReadonlyMap<number, NpcType>;
  readonly defaultCamera?: EncounterCameraConfig;
  /**
   * Opening views for particular run setups, tried in order before {@link defaultCamera}: an
   * encounter whose start setup puts the player somewhere else (the Inferno started on wave 69)
   * opens on that start's view. Applied at scene entry and when a restart's opening view differs from
   * the last one applied; a run that reaches the same stage mid-fight, or restarts on the same view,
   * keeps the player's camera.
   */
  readonly setupCameras?: readonly EncounterSetupCamera[];
  /** Sounds for the encounter's own events, dispatched only while it is displayed (before core's). */
  readonly audioRules?: SoundRules;
  readonly presentation?: EncounterPresentation;
  /**
   * The encounter's clickable on-screen interface, drawn from its snapshot. The slot around it is always click-through, so the overlay sets `pointer-events: auto` on its own hit targets only; presses elsewhere reach the viewport, which refuses them as scene input while {@link interfaceBlocksGameView} says the interface blocks the game view. Pointer and touch only: no tab stops, focus moves or key handlers (AGENTS.md, UI Safeguards); the slot already keeps clicks from focusing its buttons.
   */
  readonly interfaceOverlay?: ComponentType<EncounterInterfaceOverlayProps>;
  /**
   * Whether {@link interfaceOverlay} is open over the game view in `snapshot` and blocks the game behind it, as a full-view game interface does: while true the scene takes no left click (no walk, attack or click cross), no right-click menu or long press, and no hover. The side panels, the minimap, the camera and a menu opened before it stay usable. Omit for an interface the scene can be clicked through.
   */
  readonly interfaceBlocksGameView?: (snapshot: EncounterSnapshot) => boolean;
  /**
   * NPC highlights the encounter's own display options call for, from the saved setup. The scene draws them beside the player's NPC Highlights entries without storing them, so the player's tags are never added to or removed (`sceneNpcHighlights`).
   */
  readonly npcHighlights?: (mechanics: Readonly<Partial<MechanicsConfig>>) => readonly SceneNpcHighlight[];
  /** Leave the encounter's NPCs untagged at first sight instead of giving each a true tile outline (`useSeedBossHighlights`), where the outline tells the player nothing. */
  readonly noDefaultNpcHighlights?: boolean;
}

/**
 * Orbit pitch every encounter camera opens at unless it overrides it. The value itself lives
 * with the rest of the OSRS camera constants in the render layer — this manifest may import
 * from there, but not the other way round.
 */
export const DEFAULT_ORBIT_PITCH = OSRS_DEFAULT_PITCH;

/**
 * The orbit yaw that looks from tile `from` toward point `to`. The orbit camera sits at
 * target + d·(sin yaw, −cos yaw) (`Projection3D.getOrbitCameraWorldPosition`), so it looks along
 * (−sin yaw, cos yaw): 0 faces north, 90 west, 180 south, 270 east.
 */
export function orbitYawToward(from: Readonly<Coordinate>, to: Readonly<Coordinate>): number {
  const yaw = (Math.atan2(-(to[0] - from[0]), to[1] - from[1]) * 180) / Math.PI;
  // Rounded past float noise, so a diagonal reads as the whole angle it is.
  return Math.round((((yaw % 360) + 360) % 360) * 1e6) / 1e6;
}

/** The center of a `size`-tile footprint whose SW tile is `sw`. */
function footprintCentre(sw: Readonly<Coordinate>, size: number): Coordinate {
  return [sw[0] + (size - 1) / 2, sw[1] + (size - 1) / 2];
}

/** JalTok-Jad's footprint (`src/npcs/inferno/actors.ts`: size 5). */
const JAD_SIZE = 5;
/** The ordinary waves' opening zoom, in fov units (128 out to 896 in; the game opens at 512). */
const INFERNO_WAVES_ZOOM = 300;
/** The ordinary waves' opening pitch: about halfway between the game's level default and top-down. */
export const INFERNO_WAVES_PITCH = -50;

/** The Fortis Colosseum waves' opening view: east (yaw 270), at the Inferno waves' pitch. */
const COLOSSEUM_WAVES_CAMERA: EncounterCameraConfig = { yaw: 270, pitch: INFERNO_WAVES_PITCH, zoom: 220 };

/** The view an encounter opens on when it declares no camera of its own. */
export const FALLBACK_ENCOUNTER_CAMERA: EncounterCameraConfig = { yaw: 180, pitch: DEFAULT_ORBIT_PITCH };

/**
 * Event audio dispatches through the displayed encounter's rules, then the engine's own core rules
 * (`eventAudioRulesFor`), so one encounter's rules never answer another's events.
 */
export const ENCOUNTER_PRESENTATION_MODULES: readonly EncounterPresentationModule[] = [
  {
    kind: 'yama_p3',
    sceneBuilder: (opts) => createYamaSceneBuilder(opts),
    audioRules: yamaAudioRules,
    defaultCamera: { yaw: 180, pitch: -62, zoom: 220 },
    presentation: {
      title: 'Yama',
      tagline: 'Phase 3 · The Judge of the Dead',
      setupContext: 'Phase 3',
      blurb: 'Face Yama in the final phase of the fight.',
      wikiUrl: 'https://oldschool.runescape.wiki/w/Yama/Strategies',
      // Negative yaw orbits the camera west of the NPC's southward facing, which turns the face
      // toward screen right, into the header's text rather than off the card's left edge, and
      // keeps the silhouette narrower than the mirrored angle does. focusHeight is each boss's
      // head height (horns, crests and pits make it differ), and span fits head and shoulders.
      // Yama's horns need headroom; the tighter span keeps his face readable beside the wings.
      portrait: { npcTypeId: YAMA_NPC_ID, framing: { yaw: -30, pitch: -12, focusHeight: 0.73, span: 0.58 } },
    },
  },
  {
    kind: 'lobby',
    sceneBuilder: (opts) => createLobbySceneBuilder(opts),
    defaultCamera: { yaw: 0, pitch: -26.5, zoom: 200 },
  },
  {
    kind: 'sol_heredit',
    sceneBuilder: (opts) => createSolHereditSceneBuilder(opts),
    audioRules: solHereditAudioRules,
    // The server runs `cam_forceangle(181, 0)` (pitch, yaw in JAU) as the player lands in the
    // arena (capture colosseum-sol-heredit-packet-data-2.txt, tick 7301). It sets no zoom,
    // so the player's own zoom carries over; we open at the game's default.
    defaultCamera: { yaw: 0, pitch: (-181 * 360) / 2048 },
    // A wave start opens looking east across the arena from its west-side start tile, somewhat zoomed
    // out (docs/encounters/fortis-colosseum-policy.md). One entry per wave rather than a waves
    // default, so a start wave that is absent or unreadable (a direct Sol start) keeps Sol's view.
    setupCameras: Array.from({ length: LAST_COLOSSEUM_WAVE - FIRST_COLOSSEUM_WAVE + 1 }, (_, index) => ({
      mechanics: { [COLOSSEUM_START_WAVE_KEY]: String(FIRST_COLOSSEUM_WAVE + index) },
      camera: COLOSSEUM_WAVES_CAMERA,
    })),
    presentation: {
      // The whole Colosseum; Sol Heredit is its wave 12 and stays the portrait. The tagline's parts
      // are the quick search's words for it, so "sol" still finds it.
      title: 'Fortis Colosseum',
      tagline: 'Colosseum · Waves 1–11 · Sol Heredit',
      setupContext: 'Waves 1–12',
      blurb: 'Practice the Fortis Colosseum from any wave, or go straight to Sol Heredit at wave 12.',
      wikiUrl: 'https://oldschool.runescape.wiki/w/Fortis_Colosseum/Strategies',
      // Include the tall crest while centering the face and shoulders, not the helmet alone.
      portrait: { npcTypeId: SOL_NPC_ID, framing: { yaw: -30, pitch: -12, focusHeight: 0.74, span: 0.58 } },
    },
  },
  {
    kind: 'inferno',
    // One scene for waves 1-69: the stage-dependent scenery is the render config's scene controller.
    sceneBuilder: (opts) => createZukSceneBuilder(opts),
    // Every Inferno NPC's sounds, the ordinary waves' and wave 69's.
    audioRules: zukAudioRules,
    // Waves 2-66 open facing south over the arena from the practice start tile, somewhat zoomed out
    // (docs/encounters/inferno-policy.md).
    defaultCamera: { yaw: 180, pitch: INFERNO_WAVES_PITCH, zoom: INFERNO_WAVES_ZOOM },
    // A run started on wave 69 opens facing Zuk, north of its start tile, as TzKal-Zuk's own entry
    // did. One started on wave 1 opens facing south (yaw 180) from the landing tile, zoomed well out
    // over the arena. Wave 67 turns from the default start tile toward its Jad; wave
    // 68 looks south, further out, to hold all three Jads (all south of that tile). The Jad views
    // assume the default start tile: a moved one keeps the same view.
    setupCameras: [
      { mechanics: { [INFERNO_START_WAVE_KEY]: String(ZUK_WAVE) }, camera: { yaw: 0, pitch: -55, zoom: 185 } },
      {
        mechanics: { [INFERNO_START_WAVE_KEY]: String(FIRST_INFERNO_WAVE) },
        camera: { yaw: 180, pitch: DEFAULT_ORBIT_PITCH, zoom: 160 },
      },
      {
        mechanics: { [INFERNO_START_WAVE_KEY]: '67' },
        camera: {
          yaw: orbitYawToward(INFERNO_PRACTICE_START_TILE, footprintCentre(WAVE_67_JAD_TILE, JAD_SIZE)),
          pitch: INFERNO_WAVES_PITCH,
          zoom: INFERNO_WAVES_ZOOM,
        },
      },
      { mechanics: { [INFERNO_START_WAVE_KEY]: '68' }, camera: { yaw: 180, pitch: INFERNO_WAVES_PITCH, zoom: 220 } },
    ],
    presentation: {
      title: 'The Inferno',
      // Its parts are the quick search's words for it, so "zuk" finds the Inferno.
      tagline: 'Inferno · Waves 1–68 · TzKal-Zuk',
      setupContext: 'Waves 1–69',
      blurb: 'Practice the Inferno from any wave, or go straight to TzKal-Zuk at wave 69.',
      wikiUrl: 'https://oldschool.runescape.wiki/w/Inferno',
      // TzKal-Zuk stays the encounter's face. The idle is the one the render config loads, named so
      // the portrait cannot drift from it.
      portrait: {
        npcTypeId: ZUK_NPC_ID,
        idleSeqId: ZUK_SEQS.zuk.idle,
        // Raise the bust out of the bottom fade, with headroom for the idle's upward movement.
        framing: { yaw: -30, pitch: -12, focusHeight: 0.79, span: 0.58 },
      },
    },
  },
  {
    kind: DUKE_KIND,
    sceneBuilder: createDukeSceneBuilder,
    localNpcTypes: new Map([[DUKE_ASLEEP_MENU_TYPE.id, DUKE_ASLEEP_MENU_TYPE]]),
    audioRules: dukeAudioRules,
    defaultCamera: { yaw: 0, pitch: -57, zoom: 235 },
    presentation: {
      title: 'Duke Sucellus',
      tagline: 'Duke Sucellus · Awakened',
      // Awakened is the only mode the simulator plays, so it names the picker's one row and the
      // configurer's context, where the other modes would be offered beside it.
      setupContext: 'Awakened',
      entryName: 'Awakened',
      blurb: 'Start at full health or jump straight to vents, bile, orbs, or enrage.',
      wikiUrl: 'https://oldschool.runescape.wiki/w/Duke_Sucellus/Strategies#Awakened_mode',
      // The awake form, with the stand clip its render config loads. Its model carries the ice
      // alcove over its head, so the face sits low in the pose: the crop centers the mouth with
      // the alcove's lip as headroom, wide enough that the breathing jaw clears the fade.
      portrait: {
        npcTypeId: DUKE_NPC_ID,
        idleSeqId: DUKE_SEQS.awake,
        framing: { yaw: -30, pitch: -12, focusHeight: 0.38, span: 0.78 },
      },
    },
  },
  {
    // The common scene: the room, the four NPCs and their cues all come from the render config
    // (`encounters/renderConfigs.ts`). No audio rules: the attack clips carry their own frame sounds.
    kind: BANDOS_KIND,
    // Facing north up the middle row from Shoot-Altar, the altar ahead and the door to the left.
    // Simulator policy.
    defaultCamera: { yaw: 0, pitch: -55, zoom: 190 },
    presentation: {
      title: 'General Graardor',
      tagline: "God Wars Dungeon · Bandos' Stronghold",
      setupContext: 'Solo · in-room respawn',
      entryName: 'Middle-row respawn',
      blurb:
        'General Graardor and his three sergeants from an in-room respawn, with the altar-door route marked on the middle row.',
      wikiUrl: 'https://oldschool.runescape.wiki/w/General_Graardor/Strategies',
      portrait: {
        npcTypeId: GRAARDOR_NPC_ID,
        idleSeqId: GRAARDOR_SEQS.idle,
        // Head and shoulders of the standing pose, turned a little off the camera.
        framing: { yaw: -25, pitch: -8, focusHeight: 0.8, span: 0.45 },
      },
    },
  },
  {
    // The common scene: the cues are `encounter_visual`, and the render config (`encounters/renderConfigs.ts`)
    // brings the forms' clips and the cloud locs.
    kind: 'zulrah',
    // Facing north from the island's base, toward Zulrah's middle spot. Simulator policy.
    defaultCamera: { yaw: 0, pitch: -40, zoom: 200 },
    presentation: {
      title: 'Zulrah',
      tagline: "Zul-Andra · Zulrah's Shrine",
      setupContext: 'Rotations 1–4',
      blurb: 'Zulrah at Zul-Andra: all four rotations, with its ranged, magic, jad and tail phases.',
      wikiUrl: 'https://oldschool.runescape.wiki/w/Zulrah/Strategies',
      portrait: {
        npcTypeId: ZULRAH_RANGED_NPC_ID,
        idleSeqId: ZULRAH_SEQS.idle,
        // The model reaches five tiles below the water it surfaces from, more than half its
        // height, so the head is near the top of the pose: aim just under it, with the wings'
        // roots as shoulders and the neck running into the fade.
        framing: { yaw: -30, pitch: -12, focusHeight: 0.88, span: 0.36 },
      },
    },
  },
  {
    // The common scene plus the pathfinder's glow on the player: orbs, the roar and the stun are `encounter_visual`
    // cues, and the render config brings the clips and the rubble locs.
    kind: LEVIATHAN_KIND,
    noDefaultNpcHighlights: true,
    audioRules: leviathanAudioRules,
    sceneBuilder: createLeviathanSceneBuilder,
    // Facing the pool, east-north-east, from the start by the west handholds. Simulator policy.
    defaultCamera: { yaw: orbitYawToward(LEVIATHAN_START_TILE, LEVIATHAN_CENTER), pitch: -45, zoom: 260 },
    // An enraged start puts the player on the pathfinder's north-west corner, so it faces the pool south-east from there.
    setupCameras: [
      {
        mechanics: { [LEVIATHAN_START_PHASE_KEY]: 'enrage' },
        camera: { yaw: orbitYawToward(PATHFINDER_CORNERS[0], LEVIATHAN_CENTER), pitch: -45, zoom: 260 },
      },
    ],
    presentation: {
      title: 'The Leviathan',
      tagline: 'The Leviathan · Awakened',
      setupContext: 'Awakened',
      entryName: 'Awakened',
      blurb: 'Start at full health or jump straight to enrage.',
      wikiUrl: 'https://oldschool.runescape.wiki/w/The_Leviathan/Strategies#Awakened_mode',
      // Framing not yet tuned: the model rises about nine tiles out of the pool.
      portrait: {
        npcTypeId: LEVIATHAN_NPC_ID,
        idleSeqId: LEVIATHAN_SEQS.idle,
        framing: { yaw: -30, pitch: -12, focusHeight: 0.85, span: 0.35 },
      },
    },
  },
  {
    kind: VARDORVIS_KIND,
    audioRules: vardorvisAudioRules,
    // Looking south, toward him from the run's start north-west of him (`RUN_START_TILE`).
    defaultCamera: { yaw: 180, pitch: -57, zoom: 235 },
    presentation: {
      title: 'Vardorvis',
      tagline: 'Vardorvis · Awakened',
      // Awakened is the only mode the simulator plays, so it names the picker's one row and the
      // configurer's context, where the other modes would be offered beside it.
      setupContext: 'Awakened',
      entryName: 'Awakened',
      blurb: 'Start at full health or jump straight to heads, head pairs, or enrage.',
      wikiUrl: 'https://oldschool.runescape.wiki/w/Vardorvis/Strategies#Awakened_mode',
      // No idleSeqId: his render config plays the cache NPC definition's own stand clip, which the
      // portrait falls back to as well, so the two cannot drift apart.
      portrait: {
        npcTypeId: VARDORVIS_NPC_ID,
        // The tendrils on his back rise above his head and outweigh it at head height, which
        // pulls the orbit off his face. Aiming at the neck instead centers the head, set high
        // with the tendrils fanning behind it as a crown, and the chest running into the fade.
        framing: { yaw: -30, pitch: -12, focusHeight: 0.72, span: 0.6 },
      },
    },
    // The Strangle's spores (interface 833), which block the game view while open.
    interfaceOverlay: StrangleOverlay,
    interfaceBlocksGameView: strangleBlocksGameView,
    // The Axe true tiles option.
    npcHighlights: vardorvisNpcHighlights,
  },
  {
    kind: 'great_olm',
    sceneBuilder: (opts) => createOlmSceneBuilder(opts),
    audioRules: olmAudioRules,
    // Default start is East wall: face east (yaw 270) across the arena from the southern entrance.
    defaultCamera: { yaw: 270, pitch: -52, zoom: 220 },
    setupCameras: [{ mechanics: { [OLM_SIDE_KEY]: 'west' }, camera: { yaw: 90, pitch: -52, zoom: 220 } }],
    presentation: {
      title: 'Great Olm',
      tagline: 'Chambers of Xeric · Final Boss',
      setupContext: 'Chambers of Xeric',
      blurb: 'Face the Great Olm across all three phases and the head phase.',
      wikiUrl: 'https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm',
      // Great Olm's combat NPCs (7553-7555) are invisible clickbox dummies whose visible body lives
      // on wall LOCs, so Olmlet (7520) stands in for the picker portrait; centered on its head and
      // upper chest with clearance above the fade.
      portrait: { npcTypeId: OLMLET_NPC_ID, framing: { yaw: -30, pitch: -12, focusHeight: 0.55, span: 0.65 } },
    },
  },
];

const MODULE_BY_KIND: ReadonlyMap<string, EncounterPresentationModule> = new Map(
  ENCOUNTER_PRESENTATION_MODULES.flatMap((presentation) => {
    const core = ENCOUNTER_CORE_MODULES.find((module) => module.kind === presentation.kind);
    const kinds = core ? encounterKindsOf(core) : [presentation.kind];
    return kinds.map((kind) => [kind, presentation] as const);
  }),
);

/** The presentation module for `kind`, resolving variant kinds to their parent's entry. */
export function encounterPresentationModuleForKind(kind: string): EncounterPresentationModule | undefined {
  return MODULE_BY_KIND.get(kind);
}

/** Every encounter's audio rules, in manifest order: the sounds the app's event-audio player preloads. */
export function encounterAudioRules(): readonly SoundRules[] {
  return ENCOUNTER_PRESENTATION_MODULES.flatMap((module) => (module.audioRules ? [module.audioRules] : []));
}

/**
 * The orbit view `kind` opens on for a run with `mechanics`: the first of its setup cameras that
 * setup matches, else its default, else the default south-facing view.
 */
export function encounterDefaultCamera(
  kind: string,
  mechanics: Readonly<Partial<MechanicsConfig>> = {},
): EncounterCameraConfig {
  const presentation = encounterPresentationModuleForKind(kind);
  const setup = presentation?.setupCameras?.find((entry) =>
    Object.entries(entry.mechanics).every(([key, value]) => mechanics[key] === value),
  );
  return setup?.camera ?? presentation?.defaultCamera ?? FALLBACK_ENCOUNTER_CAMERA;
}
