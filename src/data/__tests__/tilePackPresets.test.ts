import { describe, expect, it } from 'vitest';
import { baseEncounterKind, REGISTERED_CATALOG_KINDS } from '../../encounters/catalog';
import { type RuneLiteGroundMarkerPoint, tileMarkerKey } from '../../types/tileMarkers';
import { exportRuneLiteMarkers, importRuneLiteMarkers } from '../../util/tilePackIO';
import { getAllPresets, getPresetById, getPresetsForEncounter } from '../tilePackPresets';

// The checks every pack must pass; a new pack needs no test of its own to be covered here.
describe('tile pack catalog', () => {
  const presets = getAllPresets();

  it('gives every pack a unique id, since saved pack toggles are keyed by it', () => {
    const ids = presets.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(presets.map((preset) => [preset.id, preset] as const))('%s is a well-formed pack', (_id, preset) => {
    expect(preset.name.trim()).not.toBe('');
    expect(preset.description.trim()).not.toBe('');
    expect(REGISTERED_CATALOG_KINDS).toContain(baseEncounterKind(preset.encounterKind));
    if (preset.link !== undefined) expect(preset.link).toMatch(/^https:\/\//);

    expect(preset.markers.length).toBeGreaterThan(0);
    for (const marker of preset.markers) {
      expect(Number.isInteger(marker.x) && marker.x >= 0, `x of ${tileMarkerKey(marker.x, marker.y)}`).toBe(true);
      expect(Number.isInteger(marker.y) && marker.y >= 0, `y of ${tileMarkerKey(marker.x, marker.y)}`).toBe(true);
      expect(marker.color).toMatch(/^#[0-9A-F]{6}$/);
      expect(marker.opacity).toBeGreaterThanOrEqual(0);
      expect(marker.opacity).toBeLessThanOrEqual(1);
      if (marker.fillOpacity !== undefined) {
        expect(marker.fillOpacity).toBeGreaterThan(0);
        expect(marker.fillOpacity).toBeLessThanOrEqual(1);
      }
      // A transparent border with no fill draws nothing.
      expect(
        marker.opacity > 0 || (marker.fillOpacity ?? 0) > 0,
        `${tileMarkerKey(marker.x, marker.y)} is invisible`,
      ).toBe(true);
    }
    // One marker per tile, as in RuneLite: a second one would draw over the first.
    const tiles = preset.markers.map(({ x, y }) => tileMarkerKey(x, y));
    expect(new Set(tiles).size).toBe(tiles.length);
  });
});

describe('Zuk tile-marker preset', () => {
  it('registers the Zuk Inferno markers with the shared semantic colors', () => {
    const presets = getPresetsForEncounter('zuk');

    const preset = presets.find((candidate) => candidate.id === 'zuk_inferno');

    expect(preset).toBeDefined();
    expect(preset?.description).toBe('Zuk safe columns, danger tiles, and positional references');
    expect(preset?.markers).toHaveLength(14);
    expect(preset?.markers.map(({ x, y }) => [x, y])).toEqual([
      [36, 46],
      [42, 46],
      [26, 46],
      [20, 46],
      [40, 46],
      [39, 46],
      [38, 46],
      [31, 45],
      [23, 46],
      [22, 46],
      [24, 46],
      [33, 43],
      [32, 29],
      [26, 34],
    ]);
    expect(preset?.markers.filter((marker) => marker.color === '#00BFA5')).toHaveLength(4);
    expect(preset?.markers.filter((marker) => marker.color === '#FF6B35')).toHaveLength(7);
    expect(preset?.markers.filter((marker) => marker.color === '#90A4AE')).toHaveLength(3);
    expect(preset?.markers).toContainEqual({ x: 31, y: 45, color: '#FF6B35', opacity: 0.8, label: 'UNSAFE' });
  });
});

describe('Duke tile-marker preset', () => {
  it('offers the supplied route as an opt-in pack with RuneLite-compatible markers', () => {
    const preset = getPresetsForEncounter('duke').find(({ id }) => id === 'duke_tiles');
    expect(preset).toBeDefined();
    expect(preset?.defaultActive).toBeFalsy();

    const exported = exportRuneLiteMarkers(preset?.markers ?? [], 'duke');
    expect(exported).not.toBeNull();
    const points: RuneLiteGroundMarkerPoint[] = JSON.parse(exported ?? '[]');
    expect(points).toHaveLength(25);
    expect(points.every(({ regionId, z }) => regionId === 12132 && z === 0)).toBe(true);
    expect(points.filter(({ label }) => label === 'WAIT')).toEqual([
      { regionId: 12132, regionX: 35, regionY: 49, z: 0, color: '#B51DD362', label: 'WAIT' },
      { regionId: 12132, regionX: 27, regionY: 49, z: 0, color: '#B51DD362', label: 'WAIT' },
    ]);
    expect(points).toContainEqual({ regionId: 12132, regionX: 30, regionY: 50, z: 0, color: '#C700F1FF', label: '1' });
  });
});

describe('Leviathan tile pack', () => {
  it("round-trips the supplied export in the Leviathan's own region", () => {
    const preset = getPresetsForEncounter('leviathan').find(({ id }) => id === 'leviathan_tiles');
    expect(preset).toBeDefined();
    expect(preset?.defaultActive).toBe(true);
    const points: RuneLiteGroundMarkerPoint[] = JSON.parse(
      exportRuneLiteMarkers(preset?.markers ?? [], 'leviathan') ?? '[]',
    );
    expect(points).toHaveLength(95);
    expect(points.every(({ regionId, z }) => regionId === 8291 && z === 0)).toBe(true);
    expect(points).toContainEqual({
      regionId: 8291,
      regionX: 21,
      regionY: 39,
      z: 0,
      color: '#FF0CA596',
      label: 'Lightning',
    });
    // A transparent border keeps its label and gets the stated fill.
    expect(preset?.markers).toContainEqual({
      x: 27,
      y: 39,
      color: '#0BEDAD',
      opacity: 0,
      fillOpacity: 0.2,
      label: 'ww',
    });
  });
});

describe('Colosseum tile-marker preset', () => {
  function colosseumPack() {
    const preset = getPresetsForEncounter('sol_heredit').find((candidate) => candidate.id === 'sol_heredit_colosseum');
    if (!preset) throw new Error('the Colosseum pack is not registered for sol_heredit');
    return preset;
  }

  it('is registered for the Colosseum and on by default', () => {
    expect(colosseumPack()).toMatchObject({
      encounterKind: 'sol_heredit',
      defaultActive: true,
      link: 'https://oldschool.runescape.wiki/w/Guide:Colosseum_tile_markers?oldid=14689691',
    });
  });

  // Wiki revision 14689691: 116 dead-zone, 64 Solarflare-path, 3 start, 4 off-tick/stall and
  // 8 destack/jaguar-trap tiles, each listed once.
  it('carries every tile and label of the Wiki revision, one marker per tile', () => {
    const { markers } = colosseumPack();

    expect(markers).toHaveLength(195);
    expect(new Set(markers.map(({ x, y }) => tileMarkerKey(x, y))).size).toBe(195);
    expect(markers.filter((marker) => marker.color === '#90A4AE')).toHaveLength(116);
    expect(markers.filter((marker) => marker.color === '#FF6B35')).toHaveLength(64);
    expect(markers.filter((marker) => marker.color === '#00BFA5')).toHaveLength(3);
    expect(markers.filter((marker) => marker.color === '#FFAB00')).toHaveLength(4);
    expect(markers.filter((marker) => marker.color === '#9B59B6')).toHaveLength(8);
    expect(markers.filter((marker) => marker.label === 'destack')).toHaveLength(6);
    // Nothing is left at the Wiki's transparent alpha, which would draw no outline.
    expect(markers.every((marker) => marker.opacity > 0)).toBe(true);

    for (const anchor of [
      { x: 23, y: 36, color: '#00BFA5', label: 'start NW' },
      { x: 21, y: 33, color: '#00BFA5', label: 'start SW' },
      { x: 23, y: 43, color: '#FFAB00', label: 'A' },
      { x: 23, y: 42, color: '#FFAB00', label: 'B' },
      { x: 21, y: 43, color: '#FFAB00', label: 'offtick' },
      { x: 21, y: 26, color: '#FFAB00', label: 'stall' },
      { x: 26, y: 50, color: '#9B59B6', label: 'jaguar trap' },
    ]) {
      expect(markers).toContainEqual({ ...anchor, opacity: 0.8 });
    }
  });

  it('lands every marker on a tile the RuneLite importer accepts for the Colosseum', () => {
    const { markers } = colosseumPack();
    const json = exportRuneLiteMarkers(markers, 'sol_heredit');
    if (json === null) throw new Error('export returned null for sol_heredit');

    // Region 7216 is map square 28_48, the encounter's origin, so the Wiki's region-local tiles
    // are the pack's tiles unchanged.
    expect(new Set(JSON.parse(json).map((point: { regionId: number }) => point.regionId))).toEqual(new Set([7216]));
    expect(importRuneLiteMarkers(json, 'sol_heredit')).toEqual(markers);
  });
});

describe('Gnomonofly tile pack', () => {
  it('lists the solo method with its numbered cycle and orb tiles', () => {
    const preset = getPresetsForEncounter('yama_p3').find(({ id }) => id === 'yama_p3_gnomonofly');
    expect(preset).toBeDefined();
    if (!preset) return;

    expect(preset.link).toBe('https://www.youtube.com/watch?v=AyPfaq5Kvnk');
    expect(preset.markers).toHaveLength(14);
    expect(preset.markers.filter(({ color }) => color === '#FFAB00').map(({ label }) => label)).toEqual([
      undefined,
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
    // The guide names the jelly and orb tiles by color, so they keep the export's green and blue.
    expect(preset.markers).toContainEqual({ x: 37, y: 34, color: '#00FF43', opacity: 1, label: 'jelly' });
    expect(preset.markers.filter(({ color }) => color === '#00FAFF').map(({ label }) => label)).toEqual([
      '1',
      '2',
      '3 wait and ember here',
      'After 3rd ember',
    ]);
    expect(preset.markers.some(({ fillOpacity }) => fillOpacity !== undefined)).toBe(false);
  });
});

describe('Godfly tile pack', () => {
  it("carries RedEyeJedi's arena tiles with the tutorial link", () => {
    const preset = getPresetById('yama_p3_godfly');
    expect(preset).toBeDefined();
    if (!preset) return;

    expect(preset.encounterKind).toBe('yama_p3');
    expect(preset.link).toBe('https://www.youtube.com/watch?v=jQhK99clzaA');
    expect(preset.markers).toHaveLength(30);

    // The two numbered step tiles are the only labeled markers in the pack and
    // the only thing naming the method's order.
    expect(preset.markers.filter((m) => m.label)).toEqual([
      { x: 31, y: 32, color: '#FFFFFF', opacity: 0, fillOpacity: 0.2, label: '1' },
      { x: 32, y: 34, color: '#FFFFFF', opacity: 0, fillOpacity: 0.2, label: '2' },
    ]);
  });

  // This pack keeps its author's colors instead of the shared `C` palette,
  // whose entries are all opaque: normalizing it erases the border-alpha
  // hierarchy that is the pack's only distinction between lane and reference.
  it('keeps the source border alphas rather than the shared palette', () => {
    const preset = getPresetById('yama_p3_godfly');
    expect(preset).toBeDefined();
    if (!preset) return;

    expect(new Set(preset.markers.map((m) => m.color))).toEqual(new Set(['#FFFFFF']));
    // RuneLite's fill is a client config no export carries, so the pack must state
    // one itself; without it 24 transparent-bordered tiles render as nothing.
    expect(preset.markers.every((m) => m.fillOpacity === 0.2)).toBe(true);
    expect(preset.markers.filter((m) => m.opacity === 0)).toHaveLength(24);
    expect(preset.markers.filter((m) => m.opacity === 0.1)).toHaveLength(6);
  });
});

describe('RoboSpear tile pack', () => {
  // Module:Tile_markers/Yama_RoboSpear.json, revision 15109750: 37 tiles in region 6045.
  it("carries the wiki module's tiles, labels and colors", () => {
    const preset = getPresetById('yama_p3_robospear');
    expect(preset).toBeDefined();
    if (!preset) return;

    expect(preset.encounterKind).toBe('yama_p3');
    expect(preset.markers).toHaveLength(37);
    expect(preset.markers.every((m) => m.fillOpacity === 0.2)).toBe(true);
    expect(preset.markers.find((m) => m.label === 'P')).toMatchObject({ x: 29, y: 34, color: '#000AFF' });
    const cycle = preset.markers
      .filter((m) => m.color === '#FFFFFF' && m.label !== undefined && /^\d/.test(m.label))
      .map(({ x, y, label }) => [label, x, y]);
    expect(cycle).toEqual(
      expect.arrayContaining([
        ['1', 27, 34],
        ['2', 30, 28],
        ['3', 28, 25],
        ['4', 30, 24],
        ['5', 24, 26],
        ['6', 26, 21],
        ['7 SKIP', 30, 22],
        ['8', 35, 23],
        ['9', 33, 28],
      ]),
    );
    expect(cycle).toHaveLength(9);
    expect(preset.markers.filter((m) => m.color === '#37D0D3')).toHaveLength(17);
  });
});
