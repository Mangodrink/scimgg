import { baseEncounterKind } from '../encounters/catalog';
import type { TileMarker, TilePackPreset } from '../types/tileMarkers';

/**
 * A RuneLite `#AARRGGBB` marker, whose alpha is the BORDER's. RuneLite's fill is
 * a separate client-wide config that no export carries, so a pack that leans on
 * it has to state one here or it arrives as an invisible border and nothing else.
 */
function rl(x: number, y: number, aarrggbb: string, label?: string, fillOpacity = 0): TileMarker {
  const hex = aarrggbb.startsWith('#') ? aarrggbb.slice(1) : aarrggbb;
  const alpha = parseInt(hex.slice(0, 2), 16);
  const rgb = hex.slice(2);
  return {
    x,
    y,
    color: `#${rgb.toUpperCase()}`,
    opacity: Math.round((alpha / 255) * 100) / 100,
    ...(fillOpacity > 0 ? { fillOpacity } : {}),
    ...(label ? { label } : {}),
  };
}

// Shared colors for packs that use the simulator's palette.
const C = {
  DANGER: '#CCFF6B35', // Hot orange — danger zones, no-fly areas
  SAFE: '#CC00BFA5', // Teal — safe tiles, landing spots
  CYCLE: '#CCFFAB00', // Warm gold — primary numbered cycle tiles
  WAVE: '#CC9B59B6', // Soft purple — wave dodge, early wave positions
  REFERENCE: '#9990A4AE', // Muted gray — faint reference/reset markers
} as const;

// The Yama packs use region-local coordinates (6045).

/**
 * "Yama No Fly" — pack id 66 in the RuneLite Tile Packs plugin (BSD-2-Clause, attributed in
 * scripts/vendoredNotices.ts), recolored onto `C`. Tiles and labels as published at
 * https://github.com/TrevorMDev/tile-packs/blob/fa48c15408c9dc86f1739c8d6def18d7a2fb19a6/src/main/resources/com/tilepacks/tilePacks.jsonc
 */
const YAMA_NO_FLY: TilePackPreset = {
  id: 'yama_p3_no_fly',
  name: 'Nofly',
  description: 'Safe tiles, no-fly zones, and wave dodge sequence (RuneLite Tile Packs)',
  encounterKind: 'yama_p3',
  link: 'https://www.youtube.com/watch?v=N6c-jW0kZC0',
  markers: [
    // Red — no-fly danger corners
    rl(24, 35, C.DANGER),
    rl(24, 34, C.DANGER),
    rl(23, 35, C.DANGER),
    rl(38, 35, C.DANGER),
    rl(38, 34, C.DANGER),
    rl(39, 35, C.DANGER),
    rl(23, 28, C.DANGER),
    rl(22, 28, C.DANGER),
    rl(22, 29, C.DANGER),
    rl(39, 28, C.DANGER),
    rl(40, 28, C.DANGER),
    rl(40, 29, C.DANGER),
    // Black — reference points
    rl(8, 47, C.REFERENCE),
    rl(7, 47, C.REFERENCE),
    rl(6, 47, C.REFERENCE),
    // Green — safe tiles
    rl(30, 35, C.SAFE),
    rl(30, 31, C.SAFE),
    rl(30, 30, C.SAFE),
    // Blue — early skip tiles
    rl(32, 35, C.WAVE, 'early skip'),
    rl(32, 31, C.WAVE),
    rl(32, 30, C.WAVE),
    // Yellow — wave dodge sequence
    rl(27, 33, C.WAVE, '1'),
    rl(28, 32, C.WAVE, '2'),
    rl(28, 31, C.WAVE, '3'),
    // Purple — alternate wave dodge
    rl(30, 33, C.WAVE, '2'),
    rl(29, 33, C.WAVE, '3'),
    rl(30, 34, C.WAVE, '1'),
  ],
};

/**
 * "Donofly" — OSRS Wiki documented advanced melee method.
 */
const YAMA_DONOFLY: TilePackPreset = {
  id: 'yama_p3_donofly',
  name: 'Donofly',
  description: 'Advanced melee P3 method. Avoids waves, crashes, and melee (OSRS Wiki)',
  encounterKind: 'yama_p3',
  link: 'https://oldschool.runescape.wiki/w/Yama/Strategies#Advanced_Yama_Methods',
  markers: [
    rl(30, 38, C.REFERENCE), // Landing/start reference
    rl(30, 34, C.SAFE),
    rl(30, 36, C.SAFE),
    rl(35, 35, C.CYCLE, '1'),
    rl(38, 31, C.CYCLE, '2'),
    rl(29, 33, C.CYCLE, '3'),
    rl(26, 30, C.CYCLE, '4w'),
    rl(32, 33, C.CYCLE, '5'),
  ],
};

/**
 * "Gnomonofly" — Extended Monofly for solo, by Gnomonkey & Monoatomix.
 * Source: https://pastebin.com/MynMZqR9, demonstrated in the `link` video.
 *
 * Recolored onto `C`, except the jelly and orb tiles: the guide names those by
 * color ("green jelly tile", "blue tiles"), so they keep the export's green and
 * blue. The export's three tiles in the map square to the west (region 5789,
 * plane 2) lie outside the arena and are left out.
 */
const YAMA_GNOMONOFLY: TilePackPreset = {
  id: 'yama_p3_gnomonofly',
  name: 'Gnomonofly (Solo)',
  description: 'Extended Monofly for solo: melee cycle plus orb handling (by Gnomonkey & Monoatomix)',
  encounterKind: 'yama_p3',
  link: 'https://www.youtube.com/watch?v=AyPfaq5Kvnk',
  markers: [
    // Main cycle tiles
    rl(30, 39, C.CYCLE), // Start/return position
    rl(32, 33, C.CYCLE, '1'),
    rl(33, 36, C.CYCLE, '2'),
    rl(38, 31, C.CYCLE, '3'),
    rl(29, 33, C.CYCLE, '4'),
    rl(25, 31, C.CYCLE, '5'),
    // Jelly tile: transition between orb and cycle
    rl(37, 34, '#FF00FF43', 'jelly'),
    // Early wave tiles
    rl(30, 35, C.WAVE),
    rl(32, 35, C.WAVE),
    // Orb handling tiles
    rl(32, 36, '#FF00FAFF', '1'),
    rl(32, 37, '#FF00FAFF', '2'),
    rl(30, 33, '#FF00FAFF', '3 wait and ember here'),
    rl(26, 28, '#FF00FAFF', 'After 3rd ember'),
    rl(30, 37, C.REFERENCE), // Return tile
  ],
};

/** RuneLite's own default fill (50/255), which Godfly and RoboSpear were authored against. */
const RUNELITE_DEFAULT_FILL = 0.2;

/**
 * "Godfly" — RedEyeJedi's Phase 3 method.
 * Source: https://pastebin.com/AXCGF6EW, linked from the `link` video's description.
 * The pack carries all 30 of the export's tiles in the arena's map square (region
 * 6045); the export's five tiles in the square to the west (region 5789) are left out.
 *
 * Kept wholly in its author's colors rather than remapped onto `C`.
 * Godfly is entirely white and encodes its hierarchy in RuneLite border alpha
 * instead of hue — a transparent `#00FFFFFF` for the lane it walks, a faint
 * `#19FFFFFF` for the reference tiles. Every entry in `C` is opaque, so
 * remapping flattens the pack into tiles that all read as equally important.
 *
 * Nothing here is visible without a non-zero fill: 24 of the 30 tiles have a
 * fully transparent border.
 */
const YAMA_GODFLY: TilePackPreset = {
  id: 'yama_p3_godfly',
  name: 'Godfly',
  description: 'RedEyeJedi P3 method: the two step tiles, the center lane, and reference tiles',
  encounterKind: 'yama_p3',
  link: 'https://www.youtube.com/watch?v=jQhK99clzaA',
  markers: [
    rl(31, 32, '#00FFFFFF', '1', RUNELITE_DEFAULT_FILL),
    rl(32, 34, '#00FFFFFF', '2', RUNELITE_DEFAULT_FILL),

    rl(30, 20, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 21, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 22, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 23, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 24, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 25, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 26, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 27, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 28, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 29, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 30, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 31, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 32, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 34, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 36, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 37, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(29, 38, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 38, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(31, 38, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 39, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 40, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    // This tile and the last two, (2, 47) and (2, 48), come from the author's export and lie
    // outside the fight arena. They are kept so the pack reproduces the export's arena square.
    rl(57, 46, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),

    rl(30, 33, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 35, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(32, 35, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(37, 40, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(2, 47, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(2, 48, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
  ],
};

/**
 * "Yama Mage Contract" — OSRS Wiki Phase 3 mage strategy tile pack.
 * Tile module: https://oldschool.runescape.wiki/w/Module:Tile_markers/Yama_mage_contract.json
 */
const YAMA_MAGE_CONTRACT: TilePackPreset = {
  id: 'yama_p3_mage_contract',
  name: 'Yama Mage Contract',
  description: 'Phase 3 mage strategy: wave-dodge tile path (OSRS Wiki)',
  encounterKind: 'yama_p3',
  link: 'https://oldschool.runescape.wiki/w/Yama/Strategies',
  markers: [
    // Wiki "solid white" — primary wave-dodge positions
    rl(31, 35, C.CYCLE),
    rl(29, 35, C.CYCLE),
    rl(31, 36, C.CYCLE),
    rl(29, 36, C.CYCLE),
    rl(30, 36, C.CYCLE),
    // Wiki "faint white" — fallback/reference positions
    rl(30, 38, C.REFERENCE),
    rl(31, 38, C.REFERENCE),
    rl(29, 38, C.REFERENCE),
    rl(30, 40, C.REFERENCE),
    // Wiki "green" — sentinel anchor tiles
    rl(29, 34, C.SAFE),
    rl(30, 39, C.SAFE),
  ],
};

/**
 * "RoboSpear": jeremiah855 and Muffyn's phase 3 method, which un-sticks Yama with the Blue Moon
 * spear's Break Shackles and then kites him around these tiles (/w/Yama/Strategies, RoboSpear tab).
 * Tile module: https://oldschool.runescape.wiki/w/Module:Tile_markers/Yama_RoboSpear.json
 * (revision 15109750), carried whole: all 37 tiles, including the four outside the arena.
 *
 * Kept in the module's colors, as Godfly is, rather than remapped onto `C`: the numbered cycle is
 * white, the start tile "P" is blue, the cyan tiles are unlabeled waypoints, and the faint and
 * transparent white tiles are Godfly's reference tiles (its two steps are carried too, in pink).
 * Most borders are translucent or transparent, so the pack states RuneLite's default fill.
 */
const YAMA_ROBOSPEAR: TilePackPreset = {
  id: 'yama_p3_robospear',
  name: 'RoboSpear',
  description: 'Blue Moon spear P3 method: Break Shackles, then kite Yama around the numbered cycle (OSRS Wiki)',
  encounterKind: 'yama_p3',
  link: 'https://www.youtube.com/watch?v=a2NqCpXz-QU',
  markers: [
    rl(29, 34, '#64000AFF', 'P', RUNELITE_DEFAULT_FILL),
    rl(33, 28, '#64FFFFFF', '9', RUNELITE_DEFAULT_FILL),
    rl(30, 28, '#64FFFFFF', '2', RUNELITE_DEFAULT_FILL),
    rl(30, 24, '#64FFFFFF', '4', RUNELITE_DEFAULT_FILL),
    rl(24, 26, '#64FFFFFF', '5', RUNELITE_DEFAULT_FILL),
    rl(28, 25, '#64FFFFFF', '3', RUNELITE_DEFAULT_FILL),
    rl(27, 34, '#64FFFFFF', '1', RUNELITE_DEFAULT_FILL),
    rl(35, 23, '#64FFFFFF', '8', RUNELITE_DEFAULT_FILL),
    rl(28, 27, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(26, 26, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(26, 25, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(27, 25, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(28, 26, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(34, 25, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(35, 25, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(35, 24, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(33, 24, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(33, 23, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(34, 23, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 34, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(29, 35, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 36, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(31, 35, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(31, 36, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(26, 21, '#64FFFFFF', '6', RUNELITE_DEFAULT_FILL),
    rl(27, 27, '#6437D0D3', undefined, RUNELITE_DEFAULT_FILL),
    rl(57, 46, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(37, 40, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(2, 47, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(2, 48, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 33, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(32, 35, '#19FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(30, 22, '#64FFFFFF', '7 SKIP', RUNELITE_DEFAULT_FILL),
    rl(38, 38, '#43FFFFFF', 'RESET', RUNELITE_DEFAULT_FILL),
    rl(24, 38, '#00FFFFFF', undefined, RUNELITE_DEFAULT_FILL),
    rl(31, 32, '#FFCE6F91', 'godfly 1', RUNELITE_DEFAULT_FILL),
    rl(32, 34, '#FFCE6F91', 'godfly 2', RUNELITE_DEFAULT_FILL),
  ],
};

const YAMA_P3_PRESETS: TilePackPreset[] = [
  YAMA_GNOMONOFLY,
  YAMA_DONOFLY,
  YAMA_NO_FLY,
  YAMA_GODFLY,
  YAMA_ROBOSPEAR,
  YAMA_MAGE_CONTRACT,
];

/**
 * Inferno tiles as published by RuneMarkers (MIT; it and its tile credits are attributed in
 * scripts/vendoredNotices.ts), recolored onto `C`. Tiles and the UNSAFE label as at the pinned
 * `link`; the pack's name and description are our own.
 */
const ZUK_INFERNO: TilePackPreset = {
  id: 'zuk_inferno',
  name: 'Zuk Inferno Tiles',
  description: 'Zuk safe columns, danger tiles, and positional references',
  encounterKind: 'zuk',
  link: 'https://github.com/jamiegyoung/runemarkers/blob/b6fb9d0b3aa5706662267c2bdf0b00d4113dd158/entities/inferno.json',
  // Declared here rather than seeded into TILE_MARKER_DEFAULTS.activePresetIds, so
  // a user can switch it off durably.
  defaultActive: true,
  markers: [
    rl(36, 46, C.SAFE),
    rl(42, 46, C.SAFE),
    rl(26, 46, C.SAFE),
    rl(20, 46, C.SAFE),
    rl(40, 46, C.DANGER),
    rl(39, 46, C.DANGER),
    rl(38, 46, C.DANGER),
    rl(31, 45, C.DANGER, 'UNSAFE'),
    rl(23, 46, C.DANGER),
    rl(22, 46, C.DANGER),
    rl(24, 46, C.DANGER),
    rl(33, 43, C.REFERENCE),
    rl(32, 29, C.REFERENCE),
    rl(26, 34, C.REFERENCE),
  ],
};

const ZUK_PRESETS: TilePackPreset[] = [ZUK_INFERNO];

// User-supplied RuneLite export. Region 12132 is Duke's origin square.
const DUKE_TILES: TilePackPreset = {
  id: 'duke_tiles',
  name: 'Duke Tile Pack',
  description: 'Numbered route tiles and WAIT markers',
  encounterKind: 'duke',
  markers: [
    rl(27, 51, '#FF6D2971'),
    rl(29, 47, '#FF6D2971'),
    rl(33, 47, '#FF6D2971'),
    rl(28, 49, '#9EFFA400', '2'),
    rl(30, 49, '#9EFFA400', '2'),
    rl(32, 49, '#9EFFA400', '2'),
    rl(34, 49, '#9EFFA400', '2'),
    rl(33, 50, '#9EFFA400', '4'),
    rl(31, 50, '#9EFFA400', '4'),
    rl(29, 50, '#9EFFA400', '4'),
    rl(29, 51, '#FF6D2971'),
    rl(31, 51, '#FF6D2971'),
    rl(33, 51, '#FF6D2971'),
    rl(35, 51, '#FF6D2971'),
    rl(30, 50, '#C700F1FF', '1'),
    rl(32, 50, '#C700F1FF', '1'),
    rl(29, 49, '#FFF1FF00', '3'),
    rl(31, 49, '#FFF1FF00', '3'),
    rl(33, 49, '#FFF1FF00', '3'),
    rl(28, 50, '#C700F1FF', '1'),
    rl(34, 50, '#C700F1FF', '1'),
    rl(27, 50, '#FFF1FF00', '3'),
    rl(35, 50, '#FFF1FF00', '3'),
    rl(35, 49, '#B51DD362', 'WAIT'),
    rl(27, 49, '#B51DD362', 'WAIT'),
  ],
};

// Crecket's RuneLite export, shared 2026-11-30, all in region 8291, the Leviathan's origin square.
// RuneLite draws a fully transparent marker's fill and label from its client-wide fill setting, which
// no export carries; those 26 markers get a light fill here so their labels show.
const TRANSPARENT_FILL = 0.2;
const LEVIATHAN_TILES: TilePackPreset = {
  id: 'leviathan_tiles',
  name: 'Leviathan Tile Pack',
  description: 'Start, boulder and lightning tiles, with labeled positions around the pool',
  encounterKind: 'leviathan',
  markers: [
    rl(33, 48, '#96D28700', 'boulders'),
    rl(32, 31, '#C8D5D105'),
    rl(38, 35, '#C8D5D105'),
    rl(34, 41, '#C8D5D105'),
    rl(28, 37, '#C8D5D105'),
    rl(35, 43, '#C8000000'),
    rl(21, 39, '#FF0CA596', 'Lightning'),
    rl(42, 42, '#C860FF00'),
    rl(42, 44, '#C860FF00', 'start'),
    rl(36, 41, '#00D0D0D0', 'p', TRANSPARENT_FILL),
    rl(38, 39, '#00D0D0D0', 'p', TRANSPARENT_FILL),
    rl(26, 39, '#0060FF00', 'b', TRANSPARENT_FILL),
    rl(36, 29, '#0060FF00', 'b', TRANSPARENT_FILL),
    rl(26, 33, '#00FFAD00', 'b', TRANSPARENT_FILL),
    rl(36, 43, '#00FFAD00', 'b', TRANSPARENT_FILL),
    rl(24, 30, '#C8A30088'),
    rl(30, 43, '#00A30088', 'b', TRANSPARENT_FILL),
    rl(28, 33, '#00D0D0D0', 'p', TRANSPARENT_FILL),
    rl(30, 31, '#00D0D0D0', 'p', TRANSPARENT_FILL),
    rl(36, 31, '#00D0D0D0', 'p', TRANSPARENT_FILL),
    rl(38, 33, '#00D0D0D0', 'p', TRANSPARENT_FILL),
    rl(42, 34, '#C860FF00'),
    rl(24, 28, '#C8A30088', 'start'),
    rl(24, 38, '#C8A30088'),
    rl(41, 45, '#4B000000', 'start'),
    rl(40, 45, '#4B000000'),
    rl(39, 45, '#4B000000'),
    rl(38, 45, '#4B000000'),
    rl(37, 45, '#4B000000'),
    rl(26, 27, '#4B000000'),
    rl(27, 27, '#4B000000'),
    rl(29, 27, '#4B000000'),
    rl(33, 45, '#4B000000', 'start'),
    rl(32, 45, '#4B000000'),
    rl(31, 45, '#4B000000'),
    rl(30, 45, '#4B000000'),
    rl(29, 45, '#4B000000'),
    rl(42, 38, '#C860FF00'),
    rl(42, 35, '#C860FF00'),
    rl(24, 34, '#C8A30088'),
    rl(24, 37, '#C8A30088'),
    rl(26, 28, '#4B000000', 'start'),
    rl(29, 28, '#4B000000'),
    rl(27, 28, '#4B000000'),
    rl(42, 40, '#C860FF00'),
    rl(42, 33, '#C860FF00'),
    rl(42, 36, '#C860FF00'),
    rl(43, 33, '#C860FF00'),
    rl(40, 28, '#AAFFAD00'),
    rl(38, 28, '#AAFFAD00'),
    rl(34, 28, '#AAFFAD00'),
    rl(35, 28, '#AAFFAD00'),
    rl(36, 28, '#AAFFAD00'),
    rl(24, 32, '#C8A30088'),
    rl(24, 36, '#C8A30088'),
    rl(24, 39, '#C8A30088'),
    rl(23, 39, '#C8A30088'),
    rl(30, 28, '#4B000000'),
    rl(42, 30, '#AAFFAD00', 'start'),
    rl(42, 28, '#AAFFAD00'),
    rl(33, 28, '#AAFFAD00'),
    rl(23, 37, '#00A30088', '1', TRANSPARENT_FILL),
    rl(28, 39, '#00D0D0D0', 'p', TRANSPARENT_FILL),
    rl(30, 41, '#00D0D0D0', 'p', TRANSPARENT_FILL),
    rl(40, 39, '#00000000', 'b', TRANSPARENT_FILL),
    rl(30, 29, '#00000000', 'b', TRANSPARENT_FILL),
    rl(25, 27, '#4B000000', 'start'),
    rl(40, 33, '#00A30088', 'eb', TRANSPARENT_FILL),
    rl(31, 43, '#C8000000'),
    rl(29, 41, '#C8000000'),
    rl(28, 40, '#C8000000'),
    rl(26, 38, '#C8000000'),
    rl(26, 34, '#C8000000'),
    rl(28, 32, '#C8000000'),
    rl(29, 31, '#C8000000'),
    rl(31, 29, '#C8000000'),
    rl(35, 29, '#C8000000'),
    rl(37, 31, '#C8000000'),
    rl(38, 32, '#C8000000'),
    rl(40, 34, '#C8000000'),
    rl(40, 38, '#C8000000'),
    rl(38, 40, '#C8000000'),
    rl(37, 41, '#C8000000'),
    rl(31, 28, '#4B000000'),
    rl(30, 27, '#4B000000'),
    rl(33, 27, '#AAFFAD00'),
    rl(30, 26, '#00FFAD00', '2', TRANSPARENT_FILL),
    rl(44, 34, '#0060FF00', '1', TRANSPARENT_FILL),
    rl(44, 36, '#0060FF00', '2', TRANSPARENT_FILL),
    rl(28, 26, '#00FFAD00', '3', TRANSPARENT_FILL),
    rl(43, 38, '#0060FF00', '3', TRANSPARENT_FILL),
    rl(27, 39, '#000BEDAD', 'ww', TRANSPARENT_FILL),
    rl(22, 36, '#00A30088', '2', TRANSPARENT_FILL),
    rl(23, 34, '#00A30088', '3', TRANSPARENT_FILL),
    rl(31, 27, '#00FFAD00', '1', TRANSPARENT_FILL),
  ],
  // On by default, like Zuk's: the dodge tiles are what the fight is learnt from; switching it off sticks.
  defaultActive: true,
};

function rlTiles(aarrggbb: string, tiles: readonly (readonly [x: number, y: number])[]): TileMarker[] {
  return tiles.map(([x, y]) => rl(x, y, aarrggbb));
}

/**
 * The OSRS Wiki's "Guide:Colosseum tile markers" (CC BY-NC-SA 3.0, attributed in
 * scripts/vendoredNotices.ts), revision 14689691 of 2024-06-29: all 195 tiles and every label
 * of its RuneLite export, recolored onto `C` by the purpose the page gives each group. All are
 * region 7216 (map square 28_48, the encounter's origin), so region-local tiles are sim tiles.
 * The page's colors carry no meaning: 187 tiles are `#00000000` and the destack and jaguar-trap
 * tiles `#7D000000`. RuneLite draws the stored color as the border and label, so there those are
 * only its black fill (GroundMarkerOverlay.drawTile, runelite/runelite@53c583ab); here, with no
 * fill by default, they would draw nothing.
 */
const COLOSSEUM: TilePackPreset = {
  id: 'sol_heredit_colosseum',
  name: 'Colosseum Tiles',
  description: "Wave starts, off-tick, stall and destack tiles, dead zones, and Sol's Solarflare paths (OSRS Wiki)",
  encounterKind: 'sol_heredit',
  link: 'https://oldschool.runescape.wiki/w/Guide:Colosseum_tile_markers?oldid=14689691',
  // On for a first run, which needs it most; declared like Zuk's so switching it off sticks.
  defaultActive: true,
  markers: [
    // Dead zones: the edge of the arena, which the page says you cannot enter. All but four
    // corners, (20,22) (20,47) (45,47) (45,22), lie off the walkable waves floor.
    ...rlTiles(C.REFERENCE, [
      [20, 22],
      [20, 21],
      [20, 20],
      [21, 20],
      [22, 20],
      [22, 19],
      [23, 19],
      [24, 19],
      [24, 18],
      [25, 18],
      [26, 18],
      [27, 18],
      [28, 18],
      [28, 17],
      [29, 17],
      [30, 17],
      [19, 22],
      [18, 23],
      [18, 22],
      [18, 24],
      [17, 24],
      [17, 25],
      [17, 26],
      [16, 26],
      [16, 27],
      [16, 28],
      [16, 29],
      [16, 30],
      [15, 30],
      [15, 31],
      [15, 32],
      [15, 33],
      [15, 36],
      [15, 37],
      [15, 38],
      [15, 39],
      [16, 39],
      [16, 40],
      [16, 41],
      [16, 43],
      [17, 43],
      [17, 44],
      [17, 45],
      [18, 45],
      [18, 46],
      [18, 47],
      [19, 47],
      [20, 47],
      [20, 48],
      [21, 49],
      [20, 49],
      [22, 49],
      [22, 50],
      [23, 50],
      [24, 50],
      [24, 51],
      [25, 51],
      [26, 51],
      [27, 51],
      [28, 51],
      [29, 52],
      [30, 52],
      [28, 52],
      [35, 52],
      [36, 52],
      [37, 52],
      [37, 51],
      [38, 51],
      [39, 51],
      [40, 51],
      [41, 51],
      [41, 50],
      [42, 50],
      [43, 50],
      [43, 49],
      [44, 49],
      [45, 49],
      [45, 48],
      [45, 47],
      [46, 47],
      [47, 47],
      [47, 46],
      [47, 45],
      [48, 45],
      [48, 44],
      [48, 43],
      [49, 42],
      [49, 43],
      [49, 41],
      [49, 28],
      [49, 27],
      [49, 26],
      [48, 26],
      [48, 25],
      [48, 24],
      [47, 24],
      [47, 23],
      [47, 22],
      [46, 22],
      [45, 22],
      [45, 21],
      [45, 20],
      [44, 20],
      [43, 20],
      [43, 19],
      [42, 19],
      [41, 19],
      [41, 18],
      [40, 18],
      [39, 18],
      [38, 18],
      [37, 18],
      [37, 17],
      [36, 17],
      [35, 17],
      [16, 42],
    ]),
    // Solarflare paths for the Sol fight: four side-4 squares, the routes of SOL_SOLARFLARE_ROUTES.
    // The waves' orbs circle outward from these squares' outer corners (WAVE_SOLARFLARE_ROUTES), off these tiles.
    ...rlTiles(C.DANGER, [
      [27, 29],
      [27, 33],
      [31, 33],
      [31, 29],
      [30, 29],
      [29, 29],
      [28, 29],
      [27, 30],
      [27, 32],
      [27, 31],
      [28, 33],
      [29, 33],
      [30, 33],
      [31, 32],
      [31, 31],
      [31, 30],
      [27, 40],
      [27, 39],
      [27, 38],
      [27, 37],
      [27, 36],
      [28, 40],
      [29, 40],
      [30, 40],
      [31, 40],
      [28, 36],
      [29, 36],
      [30, 36],
      [31, 36],
      [31, 37],
      [31, 38],
      [31, 39],
      [38, 40],
      [37, 40],
      [36, 40],
      [35, 40],
      [34, 40],
      [34, 39],
      [34, 38],
      [34, 37],
      [34, 36],
      [35, 36],
      [36, 36],
      [37, 36],
      [38, 37],
      [38, 38],
      [38, 39],
      [38, 36],
      [34, 33],
      [35, 33],
      [36, 33],
      [37, 33],
      [38, 33],
      [38, 32],
      [38, 31],
      [38, 30],
      [38, 29],
      [37, 29],
      [36, 29],
      [35, 29],
      [34, 29],
      [34, 30],
      [34, 31],
      [34, 32],
    ]),
    // Wave starts for both west pillars; the unlabeled tile is the page's start for offticking a
    // shaman and a ranger stacked, in that order.
    rl(21, 33, C.SAFE, 'start SW'),
    rl(23, 36, C.SAFE, 'start NW'),
    rl(26, 44, C.SAFE),
    // Offticking double south spawns, and the reinforcement serpent shamans' offtick (NW) and stall (SW).
    rl(23, 43, C.CYCLE, 'A'),
    rl(23, 42, C.CYCLE, 'B'),
    rl(21, 43, C.CYCLE, 'offtick'),
    rl(21, 26, C.CYCLE, 'stall'),
    // The page's semi-transparent group: NW jaguar trap and destack tiles.
    rl(26, 50, C.WAVE, 'jaguar trap'),
    rl(25, 50, C.WAVE),
    rl(17, 41, C.WAVE, 'destack'),
    rl(16, 38, C.WAVE, 'destack'),
    rl(26, 19, C.WAVE, 'destack'),
    rl(29, 18, C.WAVE, 'destack'),
    rl(17, 28, C.WAVE, 'destack'),
    rl(16, 31, C.WAVE, 'destack'),
  ],
};

const COLOSSEUM_PRESETS: TilePackPreset[] = [COLOSSEUM];

// The Great Olm packs use region-local coordinates (12889, map square 50_89, the Olm room), which
// are the simulator's tiles. Its floor is x 28-37, y 35-52; each wall's long-range alcove, (27, 40)
// west and (38, 48) east, is walkable only while Olm is on the opposite wall.

// The RuneLite Tile Packs plugin's Chambers of Xeric Olm packs (BSD-2-Clause, attributed in
// scripts/vendoredNotices.ts), each covering both walls. Tiles, labels and colors are as published
// at https://github.com/TrevorMDev/tile-packs/blob/3f3f87c7d7b96e20cec644294314d732fdb01b77/src/main/resources/com/tilepacks/tilePacks.jsonc
// They keep the authors' colors, which are what the linked videos show, rather than `C`. Every
// border is visible, so no pack states a fill. Its "CoX crabs" pack (id 5) is a different room and
// is not carried.

/**
 * "CoX Olm Standard", pack id 6: the 3:0 mage hand and 4:1 melee hand tiles on both walls, with no
 * labels and no link. Its colors are serialized Java colors (`{"value":-1,"falpha":0}`): `value` is
 * the ARGB int, so -1 is opaque white and -16777216 opaque black, which marks each wall's thumb
 * tile. `falpha` is unused for a color built from an int.
 */
const OLM_RUNELITE_STANDARD: TilePackPreset = {
  id: 'great_olm_runelite_standard',
  name: 'Standard',
  description: '3:0 mage hand and 4:1 melee hand tiles on both walls, the thumb tiles in black (RuneLite Tile Packs)',
  encounterKind: 'great_olm',
  link: 'https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm',
  // On by default: it is the standard method the default loadout plays, and it covers both walls.
  defaultActive: true,
  markers: [
    rl(37, 43, '#FFFFFFFF'),
    rl(37, 45, '#FFFFFFFF'),
    rl(28, 45, '#FFFFFFFF'),
    rl(28, 43, '#FFFFFFFF'),
    rl(37, 38, '#FFFFFFFF'),
    rl(28, 38, '#FFFFFFFF'),
    rl(37, 41, '#FF000000'),
    rl(37, 50, '#FFFFFFFF'),
    rl(28, 47, '#FF000000'),
    rl(28, 50, '#FFFFFFFF'),
  ],
};

/** "CoX Olm 4:1 melee", pack id 33. */
const OLM_RUNELITE_4_1_MELEE: TilePackPreset = {
  id: 'great_olm_runelite_4_1_melee',
  name: '4:1 Melee',
  description: 'Numbered 4:1 melee hand route on both walls, with the flame skip tiles (RuneLite Tile Packs)',
  encounterKind: 'great_olm',
  link: 'https://www.youtube.com/watch?v=MbxjaO6JX9Y',
  markers: [
    rl(37, 50, '#FFFFFFFF', '6. Mage Side'),
    rl(28, 38, '#FFFFFFFF', '6. Mage Side'),
    rl(28, 43, '#FF2DE3FF', '1 Mid Skip '),
    rl(28, 47, '#FF2DE3FF', '2 Thumb'),
    rl(28, 50, '#FF2DE3FF', '3 Right Side'),
    rl(37, 45, '#FF00DDFF', '1 Mid Skip'),
    rl(37, 41, '#FF00DDFF', '2 Thumb'),
    rl(37, 38, '#FF00DDFF', '3 Right Side'),
    rl(29, 51, '#FFFF0404', 'Flame Skip (4:1)'),
    rl(36, 36, '#FFFF0404', 'Flame Skip (4:1)'),
  ],
};

/** "CoX Olm 3 tick mage(old)", pack id 87. */
const OLM_RUNELITE_3_TICK_MAGE_OLD: TilePackPreset = {
  id: 'great_olm_runelite_3_tick_mage_old',
  name: '3 Tick Mage (Old)',
  description: 'Numbered 3-tick mage hand cycle on both walls, the older version (RuneLite Tile Packs)',
  encounterKind: 'great_olm',
  link: 'https://www.youtube.com/watch?v=pKG7ExkAV3Y',
  markers: [
    rl(31, 38, '#FF26F3FF', '1'),
    rl(34, 50, '#FF26F3FF', '1a'),
    rl(34, 48, '#FF26F3FF', '4a'),
    rl(35, 45, '#FF26F3FF', '2a'),
    rl(34, 46, '#FF26F3FF', '3a'),
    rl(31, 39, '#FF26F3FF', '5a'),
    rl(30, 39, '#FF26F3FF', '2a'),
    rl(31, 41, '#FF26F3FF', '4a'),
    rl(31, 45, '#FF26F3FF', '3a'),
  ],
};

/** "CoX Olm 3 tick mage", pack id 92. */
const OLM_RUNELITE_3_TICK_MAGE: TilePackPreset = {
  id: 'great_olm_runelite_3_tick_mage',
  name: '3 Tick Mage',
  description: 'Numbered 3-tick mage hand cycle on both walls (RuneLite Tile Packs)',
  encounterKind: 'great_olm',
  link: 'https://www.youtube.com/watch?v=uzuZ7vd7rPY',
  markers: [
    rl(30, 38, '#88000AFF', '1'),
    rl(31, 39, '#88000AFF', '4'),
    rl(31, 41, '#88000AFF', '3'),
    rl(31, 45, '#88000AFF', '2'),
    rl(32, 42, '#88000AFF'),
    rl(34, 43, '#88000AFF', '2'),
    rl(33, 46, '#88000AFF'),
    rl(34, 47, '#88000AFF', '3'),
    rl(34, 49, '#88000AFF', '4'),
    rl(35, 50, '#88000AFF', '1'),
  ],
};

/**
 * "CoX Olm 5 tick mage", pack id 88: the 5-tick (Tumeken's shadow) mage hand cycle on both walls.
 * Its two alcove tiles are each walkable only with Olm on the opposite wall: (27, 40) with Olm
 * east and (38, 48) with Olm west.
 */
const OLM_RUNELITE_5_TICK_MAGE: TilePackPreset = {
  id: 'great_olm_runelite_5_tick_mage',
  name: '5 Tick Mage',
  description: '5-tick mage hand cycle on both walls, with the long-range alcove tiles (RuneLite Tile Packs)',
  encounterKind: 'great_olm',
  link: 'https://www.youtube.com/watch?v=oY2DerlrdsE',
  markers: [
    rl(30, 39, '#FF0114FF', '1'),
    rl(33, 50, '#FF0114FF'),
    rl(35, 49, '#FF0114FF', '1'),
    rl(35, 47, '#FF0114FF', '2'),
    rl(35, 45, '#FF0114FF', '3'),
    rl(27, 40, '#FF0114FF', 'LR - 2 - PULL - 3 - 1'),
    rl(38, 48, '#FF0114FF', '1 - LR - TANK'),
    rl(31, 38, '#FF0114FF', 'LR'),
  ],
};

/** "CoX Olm 5:1 4 tick head", pack id 93. */
const OLM_RUNELITE_5_1_HEAD: TilePackPreset = {
  id: 'great_olm_runelite_5_1_head',
  name: '5:1 4 Tick Head',
  description: 'Numbered 5:1 head phase cycle for a 4-tick weapon on both walls (RuneLite Tile Packs)',
  encounterKind: 'great_olm',
  link: 'https://www.youtube.com/watch?v=I6XXj3Pk1Ww',
  markers: [
    rl(37, 50, '#8800FF13', 's'),
    rl(28, 50, '#8800FF13', 's'),
    rl(35, 49, '#8800FF13', '1'),
    rl(30, 49, '#8800FF13', '1'),
    rl(31, 44, '#8800FF13', '4'),
    rl(34, 44, '#8800FF13', '4'),
    rl(35, 43, '#8800FF13', '2'),
    rl(30, 43, '#8800FF13', '2'),
    rl(31, 38, '#8800FF13', '3'),
    rl(34, 38, '#8800FF13', '3'),
    rl(30, 48, '#8800FF13', '5'),
    rl(35, 48, '#8800FF13', '5'),
  ],
};

/**
 * Great Olm solo cycle markers authored for this simulator (`+X` east, `+Y` north; center row
 * `y = 44`), following the solo 3:0 mage, 4:1 melee and 12:0/8:1 Tumeken's shadow methods of
 * https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm. The standard packs are
 * the RuneLite Standard pack's tiles for one wall each, labeled; the shadow pack is tiles of its 5 Tick
 * Mage pack, covering both walls.
 */
const OLM_STANDARD_EAST: TilePackPreset = {
  id: 'great_olm_standard_east',
  name: 'Solo Standard (East)',
  description: '3:0 Mage hand and 4:1 Melee hand cycle markers for East-side Olm',
  encounterKind: 'great_olm',
  link: 'https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm',
  markers: [
    rl(37, 50, C.SAFE, 'Mage Far'),
    rl(37, 45, C.CYCLE, 'Mage Mid / Turn'),
    rl(37, 43, C.SAFE, 'Mage Back'),
    rl(37, 41, C.DANGER, 'Thumb'),
    rl(37, 38, C.DANGER, 'Pinky'),
  ],
};

const OLM_STANDARD_WEST: TilePackPreset = {
  id: 'great_olm_standard_west',
  name: 'Solo Standard (West)',
  description: '3:0 Mage hand and 4:1 Melee hand cycle markers for West-side Olm',
  encounterKind: 'great_olm',
  link: 'https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm',
  markers: [
    rl(28, 38, C.SAFE, 'Mage Far'),
    rl(28, 43, C.CYCLE, 'Mage Mid / Turn'),
    rl(28, 45, C.SAFE, 'Mage Back'),
    rl(28, 47, C.DANGER, 'Thumb'),
    rl(28, 50, C.DANGER, 'Pinky'),
  ],
};

/**
 * Both Tumeken's shadow cycles in one pack, so it stays useful whichever wall Olm takes: 12:0 with Olm
 * East (using the West alcove) and 8:1 with Olm West (using the East alcove). The two sets share no
 * tile; labels carry the cycle so the off-wall set is recognisable.
 */
const OLM_SHADOW: TilePackPreset = {
  id: 'great_olm_shadow',
  name: 'Shadow',
  description:
    "Tumeken's shadow Mage-hand cycles for both walls: 12:0 with Olm East (West alcove 27, 40) and 8:1 with Olm West (East alcove 38, 48)",
  encounterKind: 'great_olm',
  link: 'https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm',
  markers: [
    rl(37, 50, C.WAVE, '12:0 Mage Far'),
    rl(37, 45, C.WAVE, '12:0 Mage Mid'),
    rl(27, 40, C.SAFE, '12:0 LR-PULL'),
    rl(30, 39, C.WAVE, '12:0 1'),
    rl(31, 38, C.SAFE, '12:0 LR'),
    rl(28, 38, C.WAVE, '8:1 Mage Far'),
    rl(28, 43, C.WAVE, '8:1 Mage Mid'),
    rl(38, 48, C.SAFE, '8:1 LR-TANK'),
    rl(33, 50, C.CYCLE, '8:1 Turn'),
    rl(35, 49, C.WAVE, '8:1 1'),
    rl(35, 47, C.WAVE, '8:1 2'),
    rl(35, 45, C.WAVE, '8:1 3'),
  ],
};

const OLM_PRESETS: TilePackPreset[] = [
  OLM_RUNELITE_STANDARD,
  OLM_RUNELITE_4_1_MELEE,
  OLM_RUNELITE_3_TICK_MAGE,
  OLM_RUNELITE_3_TICK_MAGE_OLD,
  OLM_RUNELITE_5_TICK_MAGE,
  OLM_RUNELITE_5_1_HEAD,
  OLM_STANDARD_EAST,
  OLM_STANDARD_WEST,
  OLM_SHADOW,
];

/**
 * "General Graardor altar-door": the middle row of the OSRS Wiki's tile markers for the altar-door
 * method, the row the Wiki uses for every kill after the first. Author: the OSRS Wiki contributors
 * (CC BY-NC-SA 3.0; listed in THIRD_PARTY_NOTICES.md). Source:
 * https://oldschool.runescape.wiki/w/Module:Tile_markers/General_Graardor_altar-door.json as shown
 * on https://oldschool.runescape.wiki/w/General_Graardor/Strategies (retrieved 2026-12-11).
 * Region 11347 is the encounter's origin square, so `x` and `y` are the export's `regionX` and
 * `regionY`; the colors and labels are the export's own. The export's west row (x 48), which the
 * Wiki uses for the first kill only, is left out: the simulator starts from an in-room respawn.
 * `BANDOS_ALTAR_DOOR` below carries both rows.
 */
const BANDOS_ALTAR_DOOR_MIDDLE_ROW: TilePackPreset = {
  id: 'bandos_altar_door_middle_row',
  name: 'Altar-Door Middle Row',
  description: 'The six shooting tiles of the altar-door method, for every kill after the first',
  encounterKind: 'bandos',
  link: 'https://oldschool.runescape.wiki/w/General_Graardor/Strategies',
  defaultActive: true,
  markers: [
    rl(54, 42, '#FFFF0000', 'Shoot-Altar'),
    rl(54, 45, '#FF1DFF00', 'D'),
    rl(54, 48, '#FFFF0000', 'A'),
    rl(54, 51, '#FF1DFF00', 'D'),
    rl(54, 54, '#FFFF0000', 'A'),
    rl(54, 57, '#FF1DFF00', 'Shoot-Door'),
  ],
};

/**
 * All twelve markers of the same module,
 * https://oldschool.runescape.wiki/w/Module:Tile_markers/General_Graardor_altar-door.json?oldid=14994143
 * (its only revision; retrieved 2026-12-14), in the export's order: the west row (x 48), which the
 * Wiki uses for the first kill on entering the room, then the middle row above. The Wiki has no other
 * Graardor tile-marker module. Converted as the middle row is: `x` and `y` are `regionX` and
 * `regionY`. Off by default, as the simulator starts from an in-room respawn; with both packs on,
 * their shared tiles are identical.
 */
const BANDOS_ALTAR_DOOR: TilePackPreset = {
  id: 'bandos_altar_door',
  name: 'Altar-Door Both Rows',
  description: 'The full Wiki altar-door set: the west row for the first kill, the middle row for the rest',
  encounterKind: 'bandos',
  link: 'https://oldschool.runescape.wiki/w/General_Graardor/Strategies',
  markers: [
    rl(48, 42, '#FFFF0000', 'Shoot-Altar'),
    rl(48, 48, '#FFFF0000', 'A'),
    rl(48, 51, '#FF1DFF00', 'D'),
    rl(48, 54, '#FFFF0000', 'A'),
    rl(48, 57, '#FF1DFF00', 'Shoot-Door'),
    rl(48, 45, '#FF1DFF00', 'D'),
    ...BANDOS_ALTAR_DOOR_MIDDLE_ROW.markers,
  ],
};

const PRESETS_BY_ENCOUNTER = new Map<string, TilePackPreset[]>();

function registerPresets(presets: TilePackPreset[]): void {
  for (const preset of presets) {
    // Keyed by the owning kind, so a pack authored for a retired kind (Zuk's) serves the Inferno.
    const kind = baseEncounterKind(preset.encounterKind);
    const existing = PRESETS_BY_ENCOUNTER.get(kind) ?? [];
    existing.push(preset);
    PRESETS_BY_ENCOUNTER.set(kind, existing);
  }
}

registerPresets(YAMA_P3_PRESETS);
registerPresets(ZUK_PRESETS);
registerPresets([DUKE_TILES]);
registerPresets([LEVIATHAN_TILES]);
registerPresets(COLOSSEUM_PRESETS);
registerPresets(OLM_PRESETS);
registerPresets([BANDOS_ALTAR_DOOR_MIDDLE_ROW, BANDOS_ALTAR_DOOR]);

/**
 * A variant kind answers with its parent's packs: Yama's contracts are the same arena and the
 * same movement, so a pack authored for the base fight applies unchanged.
 */
export function getPresetsForEncounter(encounterKind: string): TilePackPreset[] {
  return PRESETS_BY_ENCOUNTER.get(baseEncounterKind(encounterKind)) ?? [];
}

export function getPresetById(presetId: string): TilePackPreset | undefined {
  for (const presets of PRESETS_BY_ENCOUNTER.values()) {
    const found = presets.find((p) => p.id === presetId);
    if (found) return found;
  }
  return undefined;
}

export function getAllPresets(): TilePackPreset[] {
  const all: TilePackPreset[] = [];
  for (const presets of PRESETS_BY_ENCOUNTER.values()) {
    all.push(...presets);
  }
  return all;
}
