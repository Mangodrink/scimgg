import { GRAARDOR_NPC_ID } from '../../npcs/bandos/constants';
import { SOL_NPC_ID } from '../../npcs/colosseum/constants';
import { DUKE_NPC_ID } from '../../npcs/duke/duke';
import { LEVIATHAN_NPC_ID } from '../../npcs/leviathan/leviathan';
import { VARDORVIS_NPC_ID } from '../../npcs/vardorvis/vardorvis';
import { ZULRAH_RANGED_NPC_ID } from '../../npcs/zulrah/constants';
import { BANDOS_KIND, LEVIATHAN_KIND, VARDORVIS_KIND } from '../catalog';

export interface PortalDefinition {
  position: [number, number];
  encounterKind: string;
  displayName: string;
  locId: number;
}

export interface LobbyEncounterCard {
  encounterKind: string;
  displayName: string;
  description: string;
}

/** What a statue is: everything but where it stands, which the gallery layout derives from its place in the roster. */
interface LobbyStatue {
  /** Stable identity: hit testing and the card lookup key on it, so it never follows the statue's place in the roster. */
  actorId: `lobby-npc-${number}`;
  npcTypeId: number;
  /** What clicking the statue opens. A statue without one stands as an unavailable, shaded silhouette. */
  card?: LobbyEncounterCard;
  /** Scales the drawn statue only; its tile footprint and center stay fixed. */
  displaySize?: number;
  /** Optional optical focus of the light, in tiles forward from the footprint; does not move the NPC. */
  beamFocusForward?: number;
  /**
   * Model-space depth, in OSRS units below the model origin (model space is `+Y` down), past which
   * the NPC's geometry is hidden in game. The statue stands on the floor by its lowest geometry
   * above this depth instead of its lowest geometry overall.
   */
  hiddenBelowModelY?: number;
}

export interface LobbyBossNpcDefinition extends Omit<LobbyStatue, 'card'> {
  /** Southwest tile of the statue's `LOBBY_STATUE_SIZE` square footprint. */
  position: [number, number];
  /** OSRS angle (0 south, 512 west, 1024 north, 1536 east); every statue faces the lobby center. */
  facingAngle: number;
  /** Whether the statue has a card to open. */
  available: boolean;
}

/** The lobby's center: the middle of the arrival tile (31, 25). */
export const LOBBY_CENTER = { x: 31.5, y: 25.5 } as const;
/** The floor is every tile whose center lies within this many tiles of `LOBBY_CENTER`. */
export const LOBBY_FLOOR_RADIUS = 16;
/** Every statue blocks, and is centered on, a square footprint this many tiles wide. */
export const LOBBY_STATUE_SIZE = 3;

// The gallery: statues stand on one arc around the lobby center, facing it, symmetric about north, and snapped to
// whole tiles. Its ends keep the end statues' idle poses clear of the edges of the default camera's view down to
// 512x334 (lobbyBossModels.test.ts), so every statue fits in the same arc and another one closes up the ordinary
// spacing; the aisles keep theirs. Snapping makes the tiles sensitive to these two numbers: LobbyEncounter.test.ts
// pins the tiles, and checks the layout of one statue fewer than the lobby has, which is full at eight.
const GALLERY_RADIUS = 13.4;
/** End to end, in radians. */
const GALLERY_ARC = (133 / 180) * Math.PI;
/** Tiles between the centers of the statues either side of an aisle: the gap between their blockers is a tile wide. */
const AISLE_SPACING = 6;
/** At eight, the closest footprints meet at a corner; nine would overlap. */
const GALLERY_MAX_STATUES = 8;

/**
 * Whether the route north passes through gap `k` (between stations `k` and `k + 1` of `count`): the central gap
 * of an even roster, or the two gaps beside an odd roster's center statue, so the route splits around it rather
 * than ending at it.
 */
function isAisleGap(k: number, count: number): boolean {
  return Math.abs(k + 0.5 - (count - 1) / 2) < 1;
}

/** Rounds half away from zero, so stations mirrored about north snap to mirrored tiles. */
function roundSymmetric(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

/** Where each of `count` statues stands, west to east. Throws for counts this arc cannot hold apart. */
export function lobbyGalleryLayout(count: number): {
  stations: Array<{ position: [number, number]; facingAngle: number }>;
} {
  if (!Number.isInteger(count) || count < 0 || count > GALLERY_MAX_STATUES) {
    throw new RangeError(
      `The lobby gallery holds 0 to ${GALLERY_MAX_STATUES} statues, not ${count}; a larger gallery needs a new layout.`,
    );
  }
  if (count === 0) return { stations: [] };
  const aisles = Array.from({ length: count - 1 }, (_, k) => isAisleGap(k, count));
  const aisleCount = aisles.filter(Boolean).length;
  const ordinaryCount = aisles.length - aisleCount;
  // The ordinary gaps, if any (up to three statues have only aisles), share what the aisles leave of the arc.
  const gaps = aisles.map(
    (aisle) =>
      (aisle ? AISLE_SPACING : (GALLERY_ARC * GALLERY_RADIUS - aisleCount * AISLE_SPACING) / ordinaryCount) /
      GALLERY_RADIUS,
  );

  const bearings = [Math.PI / 2 + gaps.reduce((sum, gap) => sum + gap, 0) / 2];
  for (const gap of gaps) bearings.push(bearings[bearings.length - 1] - gap);

  const stations = bearings.map((bearing) => {
    const offsetX = roundSymmetric(GALLERY_RADIUS * Math.cos(bearing));
    const offsetY = Math.round(GALLERY_RADIUS * Math.sin(bearing));
    const half = LOBBY_STATUE_SIZE / 2;
    // Facing the center points back along the statue's (snapped) offset from it: atan2(east, north) is the
    // OSRS angle of that offset, as 0 south, 512 west.
    const facing = Math.round((Math.atan2(offsetX, offsetY) / (2 * Math.PI)) * 2048);
    return {
      position: [LOBBY_CENTER.x - half + offsetX, LOBBY_CENTER.y - half + offsetY] as [number, number],
      facingAngle: ((facing % 2048) + 2048) % 2048,
    };
  });
  return { stations };
}

/**
 * The statues, west to east. The three Awakened fights stand together in the west, then Yama and Zuk either side
 * of the aisle north, the Colosseum, General Graardor and Zulrah in the east. The narrow serpents take the ends,
 * where the default camera has the least room. The gallery is full: a ninth statue needs a new layout. Give a new
 * statue the next unused `actorId`.
 */
const LOBBY_STATUES: readonly LobbyStatue[] = [
  {
    actorId: 'lobby-npc-6',
    npcTypeId: LEVIATHAN_NPC_ID,
    card: {
      encounterKind: LEVIATHAN_KIND,
      displayName: 'The Leviathan',
      description: 'Face the Leviathan in Awakened mode from the opening or start at its enrage.',
    },
    // Its idle (seq 10276, pinned cache) is one continuous body about 780 model units tall, 380 wide and 830 deep,
    // including the part below its origin that its lake hides in game; the lobby floor hides nothing, so it stands
    // on that. At this size it stands about 2.9 tiles tall, as Zuk and Zulrah do.
    displaySize: 3.3,
  },
  {
    actorId: 'lobby-npc-4',
    npcTypeId: DUKE_NPC_ID,
    card: {
      encounterKind: 'duke',
      displayName: 'Duke Sucellus',
      description: 'Face Duke Sucellus in Awakened mode from the opening or start at a later phase.',
    },
    displaySize: 2.15,
    // Idle 10175 includes the ice alcove: the exposed face is about 185 model units
    // in front of the ground-slab center, or 0.44 tile at this statue's scale.
    beamFocusForward: 0.44,
  },
  {
    actorId: 'lobby-npc-5',
    npcTypeId: VARDORVIS_NPC_ID,
    // At the default display size his idle (seq 10337, pinned cache) stands about 2.8 tiles tall, as Zuk and Zulrah do.
    card: {
      encounterKind: VARDORVIS_KIND,
      displayName: 'Vardorvis',
      description: 'Face Vardorvis in Awakened mode from the opening or start at a later phase.',
    },
  },
  {
    actorId: 'lobby-npc-1',
    npcTypeId: 14176, // Yama
    card: {
      encounterKind: 'yama_p3',
      displayName: 'Yama (Phase 3)',
      description: 'The third and final phase of the Yama fight.',
    },
  },
  {
    actorId: 'lobby-npc-0',
    npcTypeId: 7706, // TzKal-Zuk
    // The Zuk statue opens the whole Inferno, set to start at wave 69 (its retired `zuk` kind).
    card: {
      encounterKind: 'zuk',
      displayName: 'The Inferno',
      description:
        'Start from any wave. Each cleared wave leads straight into the next, through to TzKal-Zuk at wave 69.',
    },
    displaySize: 3.4,
  },
  {
    actorId: 'lobby-npc-2',
    npcTypeId: SOL_NPC_ID,
    card: {
      encounterKind: 'sol_heredit',
      displayName: 'Fortis Colosseum',
      description:
        'Start from any wave. Each cleared wave offers a choice of modifier and leads into the next, through to Sol Heredit at wave 12.',
    },
  },
  {
    actorId: 'lobby-npc-7',
    npcTypeId: GRAARDOR_NPC_ID,
    card: {
      encounterKind: BANDOS_KIND,
      displayName: 'General Graardor',
      description: 'Solo General Graardor and his three sergeants from an in-room respawn.',
    },
    // His idle (seq 7017, pinned cache) stands about 2.7 tiles tall at the default display size; this sets him
    // about 2.85 tall, as Zuk, Zulrah and the Leviathan stand.
    displaySize: 3.15,
  },
  {
    actorId: 'lobby-npc-3',
    npcTypeId: ZULRAH_RANGED_NPC_ID,
    card: {
      encounterKind: 'zulrah',
      displayName: 'Zulrah',
      description: 'Zulrah at Zul-Andra: all four rotations, with its ranged, magic, jad and tail phases.',
    },
    displaySize: 2.7,
    // Zulrah rises from water at its model origin. In its idle (seq 5070, pinned cache), its body
    // reaches about 180 units below that, and a small near-black piece the water hides sits apart
    // at about 565-660 units. Standing on that piece left the visible body about 2 tiles up.
    hiddenBelowModelY: 384,
  },
];

const GALLERY = lobbyGalleryLayout(LOBBY_STATUES.length);

/** The statues, west to east, each standing at its gallery station. */
export const LOBBY_BOSS_NPCS: LobbyBossNpcDefinition[] = LOBBY_STATUES.map(({ card, ...statue }, index) => ({
  ...statue,
  ...GALLERY.stations[index],
  available: card !== undefined,
}));

export const LOBBY_PORTALS: PortalDefinition[] = [
  {
    position: [5, 6],
    encounterKind: 'yama_p3',
    displayName: 'Yama - Phase 3',
    locId: 11833,
  },
];

/** Each available statue's card, by its `actorId`. */
export const LOBBY_NPC_ENCOUNTERS: Record<string, LobbyEncounterCard> = Object.fromEntries(
  LOBBY_STATUES.flatMap((statue) => (statue.card ? [[statue.actorId, statue.card] as const] : [])),
);
