import type React from 'react';
import { useMemo } from 'react';
import type { ReplayClickType } from '../../core/ReplayRecorder';
import { getAutocastableSpells, spellIconName } from '../../data/spellCatalog';
import { THEME } from '../../theme';
import type { SpellbookType } from '../../types/spellbook';
import { SPELLBOOK_DISPLAY_NAMES } from '../../types/spellbook';
import { NineSliceBg } from '../NineSliceBg';
import { PixelSprite } from '../PixelSprite';
import { useTooltip } from '../Tooltip';
import { getSpellIconPath, SPELLBOOKS } from './spellbookFilterUtils';

/**
 * OSRS "Select an autocast spell" interface (opened from the Combat tab's
 * Autocast / Def. Autocast button).
 */
interface AutocastSpellPickerProps {
  spellbook: SpellbookType;
  selectedSpell: string | null;
  /** True when opened from the Defensive Autocast button — only changes the heading. */
  defensive?: boolean;
  onSelect: (spellName: string) => void;
  onCancel: () => void;
  onReplayCursorClick?: (clientX: number, clientY: number, type: ReplayClickType, nowMs?: number) => void;
}

const PANEL_INSET = 7;
const PANEL_H = 275;
const CONTENT_W = 190;
const MAX_COLS = 4;
const TITLE_H = 26;
const FOOTER_H = 26;
const CANCEL_W = 56;
const CANCEL_H = 18;
const SHADOW = '1px 1px 0 #000';

const GRID_TOP = PANEL_INSET + TITLE_H;
const CANCEL_TOP = PANEL_H - PANEL_INSET - FOOTER_H;
/** Clear space kept between the lowest spell row and Cancel. */
const MIN_CANCEL_GAP = 6;

/** 40px icons on a 46px row pitch: the layout the smaller books (Ancient, Arceuus) use. */
const LARGE = { slot: 40, rowPitch: 46, icon: 40 } as const;
/**
 * 24px icons in a 1px-bordered slot on the same four columns, used when the large rows would
 * run into Cancel (the standard book's five rows). The game's own standard-book autocast
 * interface lays its long list out the same way: small icons, four columns, tight rows
 * (https://oldschool.runescape.wiki/w/File:Autocast_Interface.png).
 */
const COMPACT = { slot: 26, rowPitch: 28, icon: 24 } as const;

interface AutocastPickerLayout {
  /** Button edge length; the icon is drawn 2px smaller inside the 1px selection border. */
  slotSize: number;
  /** Size passed to `getSpellIconPath`: 40 selects the large art, 24 the small art. */
  iconSize: number;
  /** Top-left of each spell button, in panel pixels, in spell order. */
  slots: readonly { left: number; top: number }[];
  cancel: { left: number; top: number; width: number; height: number };
}

/** Positions for `count` spell buttons and Cancel inside the 204x275 panel. */
function autocastPickerLayout(count: number): AutocastPickerLayout {
  const cols = Math.max(1, Math.min(MAX_COLS, count));
  const rows = Math.ceil(count / cols);
  const cancel = {
    left: PANEL_INSET + Math.floor((CONTENT_W - CANCEL_W) / 2),
    top: CANCEL_TOP,
    width: CANCEL_W,
    height: CANCEL_H,
  };
  const gridBottomLimit = CANCEL_TOP - MIN_CANCEL_GAP;

  // Column centres come from the large layout so both sizes share the same four columns.
  const gapX = cols > 1 ? Math.floor((CONTENT_W - cols * LARGE.slot) / (cols - 1)) : 0;
  const colPitch = LARGE.slot + gapX;
  const gridW = cols * LARGE.slot + (cols - 1) * gapX;
  const firstCentre = PANEL_INSET + Math.floor((CONTENT_W - gridW) / 2) + LARGE.slot / 2;

  const largeFits = rows === 0 || GRID_TOP + (rows - 1) * LARGE.rowPitch + LARGE.slot <= gridBottomLimit;
  const { slot, rowPitch, icon } = largeFits ? LARGE : COMPACT;

  const slots = Array.from({ length: count }, (_, index) => ({
    left: firstCentre + (index % cols) * colPitch - slot / 2,
    top: GRID_TOP + Math.floor(index / cols) * rowPitch,
  }));
  return { slotSize: slot, iconSize: icon, slots, cancel };
}

export const AutocastSpellPicker: React.FC<AutocastSpellPickerProps> = ({
  spellbook,
  selectedSpell,
  defensive = false,
  onSelect,
  onCancel,
  onReplayCursorClick,
}) => {
  const { bindTooltip } = useTooltip();
  const iconDir = SPELLBOOKS[spellbook].iconDir;
  const spells = useMemo(() => getAutocastableSpells(spellbook), [spellbook]);
  const { slotSize, iconSize, slots, cancel } = autocastPickerLayout(spells.length);

  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 3 }}>
      <div
        style={{
          position: 'absolute',
          left: PANEL_INSET,
          top: PANEL_INSET,
          width: CONTENT_W,
          height: TITLE_H,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: '"RuneScape Bold 12", sans-serif',
          fontSize: '16px',
          color: THEME.colors.native.orange,
          textShadow: SHADOW,
          textAlign: 'center',
        }}
      >
        <div>Select an autocast spell</div>
      </div>

      {spells.length === 0 ? (
        <div
          style={{
            position: 'absolute',
            left: PANEL_INSET,
            top: GRID_TOP,
            width: CONTENT_W,
            fontFamily: '"RuneScape Plain 11", sans-serif',
            fontSize: '16px',
            color: THEME.colors.native.orange,
            textShadow: SHADOW,
            textAlign: 'center',
          }}
        >
          No autocast spells on the {SPELLBOOK_DISPLAY_NAMES[spellbook]} spellbook.
        </div>
      ) : (
        spells.map((spell, index) => {
          const isSelected = spell.name === selectedSpell;
          return (
            <button
              key={spell.name}
              type="button"
              data-autocast-spell={spell.name}
              {...bindTooltip({
                lines: [
                  {
                    spans: [
                      { text: defensive ? 'Defensive autocast ' : 'Autocast ', color: '#00ff00' },
                      { text: spell.name, color: THEME.colors.native.info },
                    ],
                  },
                ],
              })}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                onSelect(spell.name);
                onReplayCursorClick?.(e.clientX, e.clientY, 'yellow', e.timeStamp);
              }}
              style={{
                position: 'absolute',
                left: slots[index].left,
                top: slots[index].top,
                width: slotSize,
                height: slotSize,
                padding: 0,
                margin: 0,
                border: isSelected ? `1px solid ${THEME.colors.native.orange}` : '1px solid transparent',
                background: 'transparent',
                cursor: 'default',
                outline: 'none',
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <PixelSprite
                src={getSpellIconPath(iconDir, spellIconName(spell.name), iconSize, true)}
                alt={spell.name}
                style={{
                  width: slotSize - 2,
                  height: slotSize - 2,
                  pointerEvents: 'none',
                  imageRendering: 'pixelated',
                }}
              />
            </button>
          );
        })
      )}

      <button
        type="button"
        onMouseDown={(e) => {
          if (e.button === 0) onCancel();
        }}
        style={{
          position: 'absolute',
          left: cancel.left,
          top: cancel.top,
          width: cancel.width,
          height: cancel.height,
          border: 'none',
          background: 'transparent',
          padding: '1px 0',
          margin: 0,
          cursor: 'default',
          outline: 'none',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: '"RuneScape Bold 12", sans-serif',
          fontSize: '14px',
          color: THEME.colors.native.orange,
          textShadow: SHADOW,
        }}
      >
        <NineSliceBg />
        <span style={{ position: 'relative', zIndex: 1 }}>Cancel</span>
      </button>
    </div>
  );
};
