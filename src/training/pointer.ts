import type { ActorId } from '../core/actors/types';
import type { EquipmentClickSlot } from '../core/encounters/types';
import type { PrayerType } from '../types/simulation';
import type { TakeInput, Tech, Tile } from './model';
import type { ActorFrame, Performance } from './performance';
import { spokenTicks } from './reading';
import { variationsOf } from './tech';

/** A side-panel tab a control lives on; the presenter opens it first when it is closed. */
export type PointerPanel = 'combat' | 'inventory' | 'equipment' | 'prayer' | 'spellbook';

/**
 * Where on screen an example input is made, as a semantic target the UI resolves when it presents
 * it. Where the input does not say which control was used, one instructional default per input kind
 * applies (see {@link pointerTarget}); nothing is guessed silently.
 */
export type PointerTarget =
  /** A ground click on a world tile. */
  | { readonly kind: 'tile'; readonly tile: Tile }
  /** A click on an NPC (attack, interact). */
  | { readonly kind: 'npc'; readonly actorId: ActorId }
  /** A prayer's icon in the prayer book. */
  | { readonly kind: 'prayer'; readonly panel: 'prayer'; readonly prayer: PrayerType }
  /** The quick-prayer orb. */
  | { readonly kind: 'quick-prayer-orb' }
  /** An inventory slot, with the item expected in it then (null when the example's slot was empty). */
  | {
      readonly kind: 'inventory-slot';
      readonly panel: 'inventory';
      readonly slot: number;
      readonly item: number | null;
    }
  /** A drag from one inventory slot to another. */
  | {
      readonly kind: 'inventory-drag';
      readonly panel: 'inventory';
      readonly from: number;
      readonly to: number;
      readonly item: number | null;
    }
  /** A worn-equipment slot. */
  | { readonly kind: 'equipment-slot'; readonly panel: 'equipment'; readonly slot: EquipmentClickSlot }
  /** A spell in the spellbook, cast on `on` when it targets an NPC. */
  | { readonly kind: 'spell'; readonly panel: 'spellbook'; readonly spell: string; readonly on: ActorId | null }
  /** An autocast choice on the combat tab. */
  | { readonly kind: 'autocast'; readonly panel: 'combat'; readonly spell: string }
  /** An attack style button on the combat tab, by index. */
  | { readonly kind: 'attack-style'; readonly panel: 'combat'; readonly index: number }
  /** The special attack: the minimap orb (the instructional default) or the combat tab's bar. */
  | { readonly kind: 'special-attack'; readonly control: 'orb' }
  /** The run orb. */
  | { readonly kind: 'run-orb' }
  /** A tab itself, when the input is a whole-panel choice with no single control (turning every boost prayer off). */
  | { readonly kind: 'panel-tab'; readonly panel: PointerPanel }
  /** An item on the ground. */
  | { readonly kind: 'ground-item'; readonly groundItemId: string }
  /** No control on screen makes this input alone (an attack target dropped without a click elsewhere). */
  | { readonly kind: 'none'; readonly why: string };

/**
 * One example input for the pointer to show, in the example's own ticks (map a displayed tick with
 * the example track's alignment). The pointer illustrates and never clicks: nothing here dispatches.
 */
export interface PointerCue {
  /** The input lands before advancing this tick. */
  readonly tick: number;
  /** The committed sample the input answers: the last shown before it lands (`tick - 1`). */
  readonly tellTick: number;
  readonly input: TakeInput;
  readonly target: PointerTarget;
  /** The decision beat's prompt when the input is one; null for a supporting input. */
  readonly prompt: string | null;
  /**
   * The line the example's figure would say for it: the decision's own (`OffsetInput.say`), else its
   * prompt; null for a supporting input and for a decision that says nothing. `pointerCues` always
   * sets this and the two below; they are optional only so hand-built cues compile.
   */
  readonly say?: string | null;
  /** The decision is one the lesson this one builds on already has (by its prompt): see {@link spokenLines}. */
  readonly inherited?: boolean;
  /**
   * When `say` is on screen over the example's figure, in example ticks: from `tick` for `ticks`,
   * long enough to read. Null when it is not said: a supporting input, a decision that says nothing,
   * or one that gave way to another line ({@link spokenLines}). The pointer performs it all the same.
   */
  readonly spoken?: { readonly tick: number; readonly ticks: number } | null;
}

/**
 * Which lines are said over the example's figure, and for how long: the reading rule for prompts.
 * The fight is never slowed for a line, so a line is said only if it can stay up for its reading
 * time (`spokenTicks`: its words' time, the learner is already looking there), from the tick that
 * shows its tell; it stays at least until its input lands.
 * Two lines whose times overlap cannot both be read, so one is said and the other is not:
 * - a decision new in this lesson is said before one it inherits from the lesson it builds on, which
 *   the learner has met;
 * - between equals, the earlier one.
 * The same line again while it is up is not a second line: it stays up for both.
 */
export function spokenLines(
  lines: readonly Pick<PointerCue, 'tellTick' | 'tick' | 'say' | 'inherited'>[],
): ({ readonly tick: number; readonly ticks: number } | null)[] {
  const spoken: ({ tick: number; ticks: number } | null)[] = lines.map(() => null);
  const taken: { from: number; to: number; text: string; index: number }[] = [];
  for (const inherited of [false, true]) {
    for (const [index, line] of lines.entries()) {
      if (line.say === null || line.say === undefined || (line.inherited === true) !== inherited) continue;
      const from = line.tellTick;
      const to = from + Math.max(spokenTicks(line.say), line.tick - line.tellTick + 1);
      const overlapping = taken.filter((other) => from < other.to && other.from < to);
      if (overlapping.length === 0) {
        taken.push({ from, to, text: line.say, index });
        spoken[index] = { tick: from, ticks: to - from };
        continue;
      }
      // The same words, already up when this one's tell comes: one line for both, up long enough for this one too.
      const [same] = overlapping;
      if (overlapping.length === 1 && same.text === line.say && same.from <= from) {
        same.to = Math.max(same.to, to);
        spoken[same.index] = { tick: same.from, ticks: same.to - same.from };
        spoken[index] = spoken[same.index];
      }
    }
  }
  return spoken;
}

/**
 * Every input of the performance as a pointer cue, in order. The prompt comes from the take: an
 * input belongs to the latest cycle the example opened before it (inputs are only ever made inside
 * one), at the offset its tick gives, and is matched to the take's inputs there in authored order.
 */
export function pointerCues(tech: Tech, performance: Performance, builtOn: Tech | null = null): readonly PointerCue[] {
  const met = promptsOf(builtOn);
  const frameByTick = new Map(performance.frames.map((frame) => [frame.tick, frame]));
  const examples = new Map<string, Tech['sections'][number]['example']>();
  if (tech.entry) examples.set('entry', tech.entry.example);
  for (const section of tech.sections) examples.set(section.id, section.example);

  const cues: PointerCue[] = [];
  let index = 0;
  while (index < performance.intents.length) {
    const tick = performance.intents[index].beforeTick;
    const atTick = [];
    while (performance.intents[index]?.beforeTick === tick) atTick.push(performance.intents[index++].input);
    const cycle = lastOf(performance.cycles, (candidate) => candidate.startTick < tick);
    const authored =
      cycle === undefined
        ? []
        : (examples.get(cycle.sectionId) ?? []).filter((input) => input.beforeOffset === tick - cycle.startTick);
    // The state before the input: the sample it answers.
    const before = frameByTick.get(tick - 1) ?? null;
    for (const [order, input] of atTick.entries()) {
      const prompt = authored[order]?.decision ?? null;
      const say = authored[order]?.say;
      cues.push({
        tick,
        tellTick: tick - 1,
        input,
        target: pointerTarget(input, before),
        prompt,
        say: prompt === null ? null : say === undefined ? prompt : say,
        inherited: prompt !== null && met.has(prompt),
      });
    }
  }
  const spoken = spokenLines(cues);
  return cues.map((cue, at) => ({ ...cue, spoken: spoken[at] }));
}

/**
 * Every decision prompt of `tech`, in every world: what a lesson built on it inherits. A decision is
 * the same one when its prompt is the same words, wherever in the fight it falls.
 */
function promptsOf(tech: Tech | null): ReadonlySet<string> {
  const prompts = new Set<string>();
  if (tech === null) return prompts;
  for (const world of variationsOf(tech)) {
    for (const example of [world.entry?.example ?? [], ...world.sections.map((section) => section.example)]) {
      for (const input of example) if (input.decision !== undefined) prompts.add(input.decision);
    }
  }
  return prompts;
}

/**
 * The on-screen target of one input. Instructional defaults, where the input names no control:
 * - A protection or boost prayer turned on is its icon in the prayer book (not the quick-prayer orb).
 *   Protection turned off (`prayer: null`) is the icon of the protection active before it; every boost
 *   turned off is the prayer tab itself.
 * - The special attack is the minimap orb, not the combat tab's bar.
 * - Equipping, using or dropping an item is its inventory slot (not a right-click menu option).
 * - Mark of Darkness, Death Charge and thralls are their spellbook icons.
 */
export function pointerTarget(input: TakeInput, before: ActorFrame | null): PointerTarget {
  if (input.kind === 'walk') return { kind: 'tile', tile: input.to };
  const { action } = input;
  const itemIn = (slot: number): number | null => before?.inventory[slot]?.id ?? null;
  switch (action.type) {
    case 'protectionPrayer': {
      const prayer = action.prayer ?? before?.prayers.protection ?? null;
      return prayer === null ? { kind: 'panel-tab', panel: 'prayer' } : { kind: 'prayer', panel: 'prayer', prayer };
    }
    case 'offensivePrayer':
      return action.prayer === null
        ? { kind: 'panel-tab', panel: 'prayer' }
        : { kind: 'prayer', panel: 'prayer', prayer: action.prayer };
    case 'independentPrayer':
      return { kind: 'prayer', panel: 'prayer', prayer: action.prayer };
    case 'quickPrayerToggle':
      return { kind: 'quick-prayer-orb' };
    case 'equipFromInventory':
    case 'equipAmmoFromInventory':
      return { kind: 'inventory-slot', panel: 'inventory', slot: action.inventoryIndex, item: action.itemId };
    case 'itemAction':
    case 'dropItem':
      return {
        kind: 'inventory-slot',
        panel: 'inventory',
        slot: action.inventoryIndex,
        item: itemIn(action.inventoryIndex),
      };
    case 'swapInventory':
      return {
        kind: 'inventory-drag',
        panel: 'inventory',
        from: action.from,
        to: action.to,
        item: itemIn(action.from),
      };
    case 'unequip':
      return { kind: 'equipment-slot', panel: 'equipment', slot: action.slot };
    case 'unequipAmmo':
      return { kind: 'equipment-slot', panel: 'equipment', slot: 'ammo' };
    case 'unequipQuiverAmmo':
      return { kind: 'equipment-slot', panel: 'equipment', slot: 'quiver-ammo' };
    case 'equipmentSlotClick':
      return { kind: 'equipment-slot', panel: 'equipment', slot: action.slot };
    case 'specialAttackToggle':
      return { kind: 'special-attack', control: 'orb' };
    case 'runToggle':
      return { kind: 'run-orb' };
    case 'castMarkOfDarkness':
      return { kind: 'spell', panel: 'spellbook', spell: 'Mark of Darkness', on: null };
    case 'castDeathCharge':
      return { kind: 'spell', panel: 'spellbook', spell: 'Death Charge', on: null };
    case 'castThrall':
      return { kind: 'spell', panel: 'spellbook', spell: action.spellName, on: null };
    case 'manualCast':
      return { kind: 'spell', panel: 'spellbook', spell: action.spellName, on: action.targetId };
    case 'attackTarget':
      return action.targetId === null
        ? { kind: 'none', why: 'Dropping the attack target has no control of its own: a ground click does it.' }
        : { kind: 'npc', actorId: action.targetId };
    case 'npcInteraction':
      return { kind: 'npc', actorId: action.targetId };
    case 'attackStyleChange':
      return { kind: 'attack-style', panel: 'combat', index: action.index };
    case 'selectedSpellChange':
      return { kind: 'autocast', panel: 'combat', spell: action.spellName };
    case 'pickupGroundItem':
      return { kind: 'ground-item', groundItemId: action.groundItemId };
  }
}

/** The last element matching `test` (`Array.prototype.findLast` is past this project's library target). */
export function lastOf<T>(items: readonly T[], test: (item: T) => boolean): T | undefined {
  for (let index = items.length - 1; index >= 0; index--) if (test(items[index])) return items[index];
  return undefined;
}
