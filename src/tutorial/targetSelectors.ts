import type { GamePanelTab } from '../hooks/keybindStore';
import type { PrayerType } from '../types/simulation';

/**
 * The DOM contract between tutorial targeting and live UI. Producers set these
 * `data-*` attributes (the game-panel tab buttons in GamePanel, the prayer
 * buttons in PrayerContent, and the controls below); consumers query them (the
 * Driver.js onboarding spotlight steps, and training's pointer,
 * `hooks/trainingPointer.ts`). Centralized so
 * a rename can't silently desync producer and consumer, and so onboarding gets
 * type-checked tab names instead of raw selector strings.
 *
 * Types only, no DOM/React imports, so both the component and content layers
 * can import it.
 */
export const TUTORIAL_TARGET_ATTR = {
  panelTab: 'data-tab',
  prayer: 'data-prayer',
  active: 'data-active',
  /**
   * On the menu's entries (App.tsx `navItems`), in the desktop Menu pane and the Mobile Menu tab
   * alike.
   */
  menuItem: 'data-menu-item',
  /** Each inventory slot's button (InventoryContent), by slot index. */
  inventorySlot: 'data-inventory-slot',
  /** Each worn-equipment slot (EquipmentContent), by its click slot (`head`, `ammo`, `quiver-ammo`, ...). */
  equipmentSlot: 'data-equipment-slot',
  /** Each spell's button in the spellbook (SpellbookContent), by the spell's name. */
  spellName: 'data-spell-name',
  /** Each attack-style button on the combat tab (CombatContent), autocast ones included, by style index. */
  attackStyle: 'data-attack-style',
  /** The combat tab's Autocast buttons (CombatContent): `normal`, or `defensive` for Def. Autocast. */
  autocast: 'data-autocast',
  /** Each spell in the open autocast picker (AutocastSpellPicker), by the spell's name. */
  autocastSpell: 'data-autocast-spell',
  /** The circle of each minimap orb (MinimapOrbs), by {@link MinimapOrbTarget}. */
  orb: 'data-orb',
} as const;

/** The minimap orbs a target can name. */
export type MinimapOrbTarget = 'hitpoints' | 'prayer' | 'run' | 'special';

/** A quoted attribute value: names are free text (spell names), so quotes and backslashes are escaped. */
const quoted = (value: string | number): string => `"${String(value).replace(/["\\]/g, '\\$&')}"`;

/**
 * What opens Settings: the menu's first row, in the desktop top chrome's Menu pane (a tour pins
 * it open) or the Mobile Menu tab. Never a control tucked away under an open drawer.
 */
export const settingsButtonSelector = (): string =>
  [
    `.top-chrome__item:not([data-tucked="true"]) .launcher-menu [${TUTORIAL_TARGET_ATTR.menuItem}="settings"]`,
    `.sidebar-nav:not(.sidebar-nav--tucked) [${TUTORIAL_TARGET_ATTR.menuItem}="settings"]`,
  ].join(', ');

export const panelTabSelector = (tab: GamePanelTab): string => `[${TUTORIAL_TARGET_ATTR.panelTab}="${tab}"]`;

export const prayerSelector = (prayer: PrayerType): string => `[${TUTORIAL_TARGET_ATTR.prayer}="${prayer}"]`;

export const inventorySlotSelector = (slot: number): string =>
  `[${TUTORIAL_TARGET_ATTR.inventorySlot}=${quoted(slot)}]`;

export const equipmentSlotSelector = (slot: string): string =>
  `[${TUTORIAL_TARGET_ATTR.equipmentSlot}=${quoted(slot)}]`;

export const spellSelector = (spellName: string): string => `[${TUTORIAL_TARGET_ATTR.spellName}=${quoted(spellName)}]`;

export const attackStyleSelector = (index: number): string => `[${TUTORIAL_TARGET_ATTR.attackStyle}=${quoted(index)}]`;

export const autocastButtonSelector = (kind: 'normal' | 'defensive'): string =>
  `[${TUTORIAL_TARGET_ATTR.autocast}=${quoted(kind)}]`;

export const autocastSpellSelector = (spellName: string): string =>
  `[${TUTORIAL_TARGET_ATTR.autocastSpell}=${quoted(spellName)}]`;

export const orbSelector = (orb: MinimapOrbTarget): string => `[${TUTORIAL_TARGET_ATTR.orb}=${quoted(orb)}]`;
