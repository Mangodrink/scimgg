// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorldToClient } from '../../render/components/worldToClient';
import { pointerFrameAt, pointerSchedule } from '../../training/components/pointerModel';
import type { Tile } from '../../training/model';
import type { PointerCue, PointerTarget } from '../../training/pointer';
import type { ExampleTrack } from '../../training/track';
import type { SimulationState } from '../../types/simulation';
import { PrayerType } from '../../types/simulation';
import { createPointerTargetResolver, displayedTickOf } from '../trainingPointer';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** A control on screen at `rect` (left, top, width, height), carrying `attributes`. */
function control(attributes: Record<string, string>, rect: [number, number, number, number] = [10, 20, 30, 40]) {
  const element = document.createElement('button');
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(...rect));
  document.body.append(element);
  return element;
}

const CENTER = { x: 25, y: 40 };

function resolver(options: { project?: WorldToClient | null; state?: Partial<SimulationState> | null } = {}) {
  return createPointerTargetResolver({
    worldToClient: () => options.project ?? null,
    sceneState: () => (options.state ?? null) as SimulationState | null,
    root: document,
  });
}

describe('world targets', () => {
  /** A projection that puts the world on a 10 px grid, and nothing west of x = 0 on the canvas. */
  const project: WorldToClient = (x, y) => (x < 0 ? null : { x: x * 10, y: 1000 - y * 10 });

  it("resolve a tile's center through the world view's projection, and null off the canvas", () => {
    const resolve = resolver({ project });
    expect(resolve({ kind: 'tile', tile: [3, 4] })).toEqual({ x: 35, y: 955 });
    expect(resolve({ kind: 'tile', tile: [-2, 4] })).toBeNull();
    // No world view mounted.
    expect(resolver()({ kind: 'tile', tile: [3, 4] })).toBeNull();
  });

  it("resolve an NPC at its footprint's center on the shown frame, and a ground item on its tile", () => {
    const state = {
      npcs: [
        { id: 'yama', alive: true, position: [10, 20], size: 5 },
        { id: 'dead', alive: false, position: [0, 0], size: 1 },
        { id: 'hidden', alive: true, hidden: true, position: [0, 0], size: 1 },
      ],
      groundItems: [{ id: 'pile', position: [7, 8] }],
    } as unknown as SimulationState;
    const resolve = resolver({ project, state });
    expect(resolve({ kind: 'npc', actorId: 'yama' })).toEqual({ x: 125, y: 775 });
    expect(resolve({ kind: 'npc', actorId: 'dead' })).toBeNull();
    expect(resolve({ kind: 'npc', actorId: 'hidden' })).toBeNull();
    expect(resolve({ kind: 'npc', actorId: 'gone' })).toBeNull();
    expect(resolve({ kind: 'ground-item', groundItemId: 'pile' })).toEqual({ x: 75, y: 915 });
    expect(resolve({ kind: 'ground-item', groundItemId: 'taken' })).toBeNull();
  });
});

describe('HUD targets', () => {
  const cases: readonly [string, PointerTarget, Record<string, string>][] = [
    ['prayer', { kind: 'prayer', panel: 'prayer', prayer: PrayerType.ProtectRange }, { 'data-prayer': 'ProtectRange' }],
    ['quick-prayer orb', { kind: 'quick-prayer-orb' }, { 'data-orb': 'prayer' }],
    ['run orb', { kind: 'run-orb' }, { 'data-orb': 'run' }],
    ['special attack orb', { kind: 'special-attack', control: 'orb' }, { 'data-orb': 'special' }],
    [
      'inventory slot',
      { kind: 'inventory-slot', panel: 'inventory', slot: 4, item: 385 },
      { 'data-inventory-slot': '4' },
    ],
    [
      'inventory drag, from its first slot',
      { kind: 'inventory-drag', panel: 'inventory', from: 2, to: 9, item: 385 },
      { 'data-inventory-slot': '2' },
    ],
    [
      'equipment slot',
      { kind: 'equipment-slot', panel: 'equipment', slot: 'quiver-ammo' },
      { 'data-equipment-slot': 'quiver-ammo' },
    ],
    [
      'spell',
      { kind: 'spell', panel: 'spellbook', spell: 'Death Charge', on: null },
      { 'data-spell-name': 'Death Charge' },
    ],
    [
      'autocast spell, picker open',
      { kind: 'autocast', panel: 'combat', spell: 'Fire Surge' },
      { 'data-autocast-spell': 'Fire Surge' },
    ],
    [
      'autocast spell, picker closed: its Autocast button',
      { kind: 'autocast', panel: 'combat', spell: 'Fire Surge' },
      { 'data-attack-style': '4', 'data-autocast': 'normal' },
    ],
    ['attack style', { kind: 'attack-style', panel: 'combat', index: 1 }, { 'data-attack-style': '1' }],
    ['panel tab', { kind: 'panel-tab', panel: 'spellbook' }, { 'data-tab': 'spellbook' }],
  ];

  it.each(cases)("resolves a %s to its control's center", (_name, target, attributes) => {
    // A look-alike first: another slot, another prayer.
    control({ 'data-inventory-slot': '0', 'data-prayer': 'ProtectMagic', 'data-orb': 'hitpoints' }, [500, 500, 4, 4]);
    control(attributes);
    expect(resolver()(target)).toEqual(CENTER);
  });

  it('resolves nothing for a control whose panel is closed, and never opens it', () => {
    const tab = control({ 'data-tab': 'prayer' }, [300, 300, 10, 10]);
    const opened = vi.fn();
    tab.addEventListener('mousedown', opened);
    tab.addEventListener('click', opened);
    const resolve = resolver();
    // The prayer book is not mounted while another tab shows.
    expect(resolve({ kind: 'prayer', panel: 'prayer', prayer: PrayerType.ProtectRange })).toBeNull();
    expect(resolve({ kind: 'inventory-slot', panel: 'inventory', slot: 0, item: null })).toBeNull();
    // Mounted but collapsed (no box), or hidden.
    control({ 'data-equipment-slot': 'head' }, [0, 0, 0, 0]);
    expect(resolve({ kind: 'equipment-slot', panel: 'equipment', slot: 'head' })).toBeNull();
    const hidden = control({ 'data-spell-name': 'Death Charge' });
    hidden.checkVisibility = () => false;
    expect(resolve({ kind: 'spell', panel: 'spellbook', spell: 'Death Charge', on: null })).toBeNull();
    expect(opened).not.toHaveBeenCalled();
  });

  it('resolves nothing for a control scrolled out of a clipping list', () => {
    const list = document.createElement('div');
    list.style.overflowY = 'auto';
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
    // Overflowing sideways from a box that clips only vertically is still shown.
    const shown = control({ 'data-spell-name': 'Fire Surge' }, [150, 20, 30, 40]);
    const below = control({ 'data-spell-name': 'Death Charge' }, [10, 200, 30, 40]);
    list.append(shown, below);
    document.body.append(list);
    const resolve = resolver();
    expect(resolve({ kind: 'spell', panel: 'spellbook', spell: 'Fire Surge', on: null })).toEqual({ x: 165, y: 40 });
    expect(resolve({ kind: 'spell', panel: 'spellbook', spell: 'Death Charge', on: null })).toBeNull();
  });

  it('takes the first one on screen when the layouts both render one', () => {
    control({ 'data-tab': 'inventory' }, [0, 0, 0, 0]);
    control({ 'data-tab': 'inventory' });
    expect(resolver()({ kind: 'panel-tab', panel: 'inventory' })).toEqual(CENTER);
  });

  it('resolves nothing for an input with no control of its own', () => {
    expect(resolver()({ kind: 'none', why: 'no control' })).toBeNull();
  });
});

describe('the displayed tick', () => {
  it("is the shown tick with the render loop's progress past it, kept within the tick", () => {
    expect(displayedTickOf(20, 20.25)).toBe(20.25);
    // A loop that has finished the tick's movement and waits for the next: the tick completes, and
    // its time never becomes the next one's.
    expect(displayedTickOf(20, 21)).toBeGreaterThan(20.99);
    expect(Math.floor(displayedTickOf(20, 21)!)).toBe(20);
    // A loop a frame behind or ahead of the shown tick.
    expect(displayedTickOf(20, 19.8)).toBe(20);
    expect(Math.floor(displayedTickOf(20, 23.5)!)).toBe(20);
    expect(displayedTickOf(null, 20)).toBeNull();
  });

  it('never shows the next cue pressed while a tick is held, however long the hold', () => {
    const cue = (tick: number, tile: Tile, prompt: string): PointerCue => ({
      tick,
      tellTick: tick - 1,
      input: { kind: 'walk', to: tile },
      target: { kind: 'tile', tile },
      prompt,
    });
    // Adjacent cues: one answering the tell on 19, the next the tell on 20.
    const cues = [cue(20, [1, 1], 'First.'), cue(21, [2, 2], 'Second.')];
    const track: ExampleTrack = {
      attempt: 1,
      frames: [],
      cues,
      alignment: { learnerTick: 0, exampleTick: 0, sectionId: null, cycle: null },
      leadTicks: 2,
      comparable: true,
      reason: null,
      ghost: false,
      pointer: true,
    };
    const at = (tickTime: number | null) =>
      pointerFrameAt({
        track,
        tickTime,
        schedule: pointerSchedule(cues),
        resolve: (target) => (target.kind === 'tile' ? { x: target.tile[0] * 100, y: target.tile[0] * 100 } : null),
        viewport: { width: 1000, height: 800 },
      });
    // The first press shows within the held tick.
    expect(at(displayedTickOf(19, 19.4))).toMatchObject({ pressed: { step: 0 }, press: expect.any(Number) });
    // Held on 19 (a Guided hold, a paused transport) while the render loop runs on.
    for (const loop of [20, 20.4, 25, 19 + 500]) {
      const shown = displayedTickOf(19, loop)!;
      expect(Math.floor(shown)).toBe(19);
      expect(at(shown).press).toBeNull();
      expect(at(shown).pressed?.step).toBe(0);
    }
  });
});
