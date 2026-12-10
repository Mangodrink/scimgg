// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { TUTORIAL_HUD_OPENED_EVENT, TUTORIAL_QUICK_SEARCH_OPENED_EVENT } from '../../events';
import { filterSpotlightSteps } from '../../runtime/SpotlightRunner';
import type { SpotlightStep } from '../../types';
import { onboardingMainTutorial } from '../onboarding-main';

const steps = onboardingMainTutorial.steps;
const titles = steps.map((candidate) => candidate.popover.title);
const indexOf = (title: string) => titles.indexOf(title);

function step(title: string): SpotlightStep {
  const found = steps.find((candidate) => candidate.popover.title === title);
  if (!found) throw new Error(`no "${title}" step`);
  return found;
}

const target = (title: string): Element | null => {
  const { element } = step(title);
  if (typeof element === 'function') return element();
  return element ? document.querySelector(element) : null;
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('onboardingMainTutorial — a short way into a first fight', () => {
  it('runs from the lobby to the lobby, in the order a newcomer needs', () => {
    expect(titles).toEqual([
      'The lobby',
      'Encounters',
      'Practice',
      'Setup and stats',
      'Keybindings and audio',
      'Back to the lobby',
      'Open Settings',
      'Settings',
      'Close Settings',
      'Plugins',
      'Quick search',
      'Your first fight',
    ]);
    // The step list shows titles alone, so no two steps share one.
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('leaves out on touch the steps that need desktop chrome or a keyboard', () => {
    const touch = steps.filter((candidate) => !candidate.desktopOnly).map((candidate) => candidate.popover.title);
    expect(touch).toEqual([
      'The lobby',
      'Encounters',
      'Setup and stats',
      'Back to the lobby',
      'Open Settings',
      'Settings',
      'Close Settings',
      'Plugins',
      'Your first fight',
    ]);
  });

  it('waits only where the next step needs what the player opens, and shows no line that cannot be read', () => {
    const gated = steps.filter((candidate) => candidate.action).map((candidate) => candidate.popover.title);
    expect(gated).toEqual(['Practice', 'Open Settings', 'Close Settings', 'Quick search']);
    for (const candidate of steps) {
      if (!candidate.action) continue;
      // Each moves on by itself, so a completed line would show for one frame.
      expect(candidate.action.autoAdvance, candidate.popover.title).toBe(true);
      expect(candidate.action.completedText, candidate.popover.title).toBeUndefined();
    }
  });

  it('ends on the lobby, and is over once the player opens something from it', () => {
    const last = steps[steps.length - 1];
    expect(last.popover.title).toBe('Your first fight');
    expect(last.element).toBe('.grid-panel');
    expect(last.endsWhenLayerOpens).toBe(true);
    expect(steps.filter((candidate) => candidate.endsWhenLayerOpens)).toEqual([last]);
  });
});

describe('onboardingMainTutorial — targets in either layout', () => {
  it('points "Encounters" at the menu entry', () => {
    document.body.innerHTML = '<button data-tutorial="encounters-button">Encounters</button>';
    expect(target('Encounters')?.textContent).toBe('Encounters');
    expect(step('Encounters').skipIfMissing).toBe(true);
  });

  it('points "Practice" at the Practice launcher, which only desktop has', () => {
    document.body.innerHTML = '<button class="launcher-btn" data-tutorial="practice-launcher">Practice</button>';
    expect(target('Practice')?.textContent).toBe('Practice');
    // The Mobile layout has no launcher, and its next step opens Practice by pointing into it.
    document.body.innerHTML = '<button class="osm-tools__tab" data-tool-tab="practice">Practice</button>';
    expect(target('Practice')).toBeNull();
    expect(step('Practice').desktopOnly).toBe(true);
    expect(step('Practice').action?.event).toBe(TUTORIAL_HUD_OPENED_EVENT);
  });

  it('points "Setup and stats" at the Practice pane, never at the button that opens it', () => {
    // Desktop: the Practice pane, with its launcher beside it.
    document.body.innerHTML =
      '<button data-tutorial="practice-launcher">Practice</button><div class="launcher-pane" data-tutorial="practice-pane"></div>';
    expect(target('Setup and stats')).toBe(document.querySelector('.launcher-pane'));
    // Mobile: the tool window's Practice pane, mounted (hidden) while another tab shows.
    document.body.innerHTML =
      '<div class="osm-tools__pane osm-tools__pane--practice" data-tutorial="mobile-practice" hidden></div>' +
      '<button class="osm-tools__tab" data-tool-tab="practice">Practice</button>';
    expect(target('Setup and stats')).toBe(document.querySelector('.osm-tools__pane--practice'));
    expect(step('Setup and stats').resumeGuard?.isReady()).toBe(true);
    expect(step('Setup and stats').resumeGuard?.fallbackStep).toBe(indexOf('Practice'));
  });

  it('says only what each layout shows in "Setup and stats"', () => {
    const { popover, touch } = step('Setup and stats');
    // Desktop: both tabs, and nothing of the Mobile tool window.
    expect(popover.description).toMatch(/<b>Setup<\/b>.*<b>Stats<\/b>/);
    expect(popover.description).not.toMatch(/Mobile|Tools|Tap/);
    // Mobile: the setup alone (it has no Stats), under the name its tab carries.
    expect(touch?.title).toBe('Practice');
    expect(touch?.description).toMatch(/<b>Tools<\/b>/);
    expect(touch?.description).not.toMatch(/Stats|DPS|max hit|desktop/);
  });

  it('points "Keybindings and audio" at the wrench in every layout, never a tab row without it', () => {
    // Fixed and Classic: `tab-bar` is the upper row; the wrench is in the lower one.
    document.body.innerHTML =
      '<div data-tutorial="game-panel"><div data-tutorial="tab-bar"><button data-tab="prayer"></button></div>' +
      '<div><button data-tab="settings"></button></div></div>';
    expect(target('Keybindings and audio')).toBe(document.querySelector('[data-tab="settings"]'));
    // Modern: one bar holding every tab.
    document.body.innerHTML =
      '<div data-tutorial="tab-bar"><button data-tab="prayer"></button><button data-tab="settings"></button></div>';
    expect(target('Keybindings and audio')).toBe(document.querySelector('[data-tab="settings"]'));
    // It names the tabs by their own labels.
    expect(step('Keybindings and audio').popover.description).toMatch(/<b>Keybindings<\/b> and <b>Audio<\/b>/);
  });

  it('points "Open Settings" at the menu\'s Settings row, desktop or Mobile, never a hidden one', () => {
    const pane = (tucked: boolean) =>
      `<div class="top-chrome__item launcher-pane" data-tucked="${tucked}"><div class="launcher-menu"><button data-menu-item="settings">Settings</button></div></div>`;
    document.body.innerHTML = pane(false);
    expect(target('Open Settings')?.textContent).toBe('Settings');
    document.body.innerHTML = pane(true);
    expect(target('Open Settings')).toBeNull();
    const entries =
      '<button class="controls-toggle-open" data-tutorial="encounters-button">Encounters</button>' +
      '<button class="controls-toggle-open" data-menu-item="settings">Settings</button>';
    document.body.innerHTML = `<nav class="sidebar-nav sidebar-nav--tools">${entries}</nav>`;
    expect(target('Open Settings')?.textContent).toBe('Settings');
    document.body.innerHTML = `<nav class="sidebar-nav sidebar-nav--tools sidebar-nav--tucked">${entries}</nav>`;
    expect(target('Open Settings')).toBeNull();
  });

  it('points "Plugins" at its button in either layout, without asking for it to be opened', () => {
    document.body.innerHTML =
      '<nav class="sidebar-nav sidebar-nav--tools"><button class="controls-toggle-open">Settings</button>' +
      '<button class="controls-toggle-open" data-tutorial="plugins-button">Plugins</button></nav>';
    expect(target('Plugins')?.getAttribute('data-tutorial')).toBe('plugins-button');
    document.body.innerHTML =
      '<div class="top-chrome__item" data-tucked="false"><button class="launcher-btn" data-tutorial="plugins-button">Plugins</button></div>';
    expect(target('Plugins')?.closest('.top-chrome__item')).not.toBeNull();
    expect(step('Plugins').action).toBeUndefined();
  });
});

describe('onboardingMainTutorial — Settings, opened, read and closed', () => {
  it('sends a Settings step that finds the panel closed back to the step that opens it', () => {
    expect(step('Settings').resumeGuard?.fallbackStep).toBe(indexOf('Open Settings'));
    document.body.innerHTML = '<aside class="controls-overlay"></aside>';
    expect(step('Settings').resumeGuard?.isReady()).toBe(false);
    document.body.innerHTML = '<aside class="controls-overlay open"></aside>';
    expect(step('Settings').resumeGuard?.isReady()).toBe(true);
  });

  it('moves a closed Settings panel on to the step after "Close Settings"', () => {
    expect(step('Close Settings').resumeGuard?.fallbackStep).toBe(indexOf('Close Settings') + 1);
    document.body.innerHTML = '<aside class="controls-overlay"></aside>';
    expect(step('Close Settings').action?.validate?.(undefined)).toBe(true);
    document.body.innerHTML = '<aside class="controls-overlay open"></aside>';
    expect(step('Close Settings').action?.validate?.(undefined)).toBe(false);
  });

  it('names what Settings has, and nothing it does not', () => {
    const { description } = step('Settings').popover;
    expect(description).not.toMatch(/mechanics|theme/i);
    expect(description).toMatch(/Under <b>Interface<\/b>, <b>Game window<\/b> sets the resolution/);
  });

  it('leaves Game window out on phones and tablets, whose Settings hide it', () => {
    document.body.innerHTML = '<aside class="controls-overlay open"></aside>';
    const shown = (touch: boolean) =>
      filterSpotlightSteps([step('Settings')], { isTouchOnly: touch }).filteredSteps[0]?.popover.description;
    expect(shown(false)).toMatch(/Game window/);
    expect(shown(true)).not.toMatch(/Game window/);
    expect(shown(true)).toMatch(/<b>magnifier<\/b>/);
  });

  it('draws the close X it tells the player to press, and names Esc only where there is a keyboard', () => {
    const { popover, touch } = step('Close Settings');
    expect(popover.description).toContain('data-glyph="close"');
    expect(popover.description).toContain('<kbd class="kbd">Esc</kbd>');
    expect(touch?.description).toContain('data-glyph="close"');
    expect(touch?.description).not.toMatch(/Esc/);
  });
});

describe('onboardingMainTutorial — quick search', () => {
  it('teaches Ctrl + K on desktop, moving on once the quick search opens', () => {
    const quick = step('Quick search');
    expect(quick.desktopOnly).toBe(true);
    expect(quick.element).toBeUndefined();
    expect(quick.popover.description).toBe(
      'Press <kbd class="kbd">Ctrl + K</kbd> anywhere to search encounters, settings, plugins and keybinds. Typos are fine.',
    );
    expect(quick.action?.event).toBe(TUTORIAL_QUICK_SEARCH_OPENED_EVENT);
    expect(quick.action?.validate).toBeUndefined();
  });
});

describe('tour text — only characters the pixel fonts have', () => {
  // Measured in the app: these are missing from RuneScape Bold 12, Plain 12 and Plain 11 and are
  // drawn by whatever fallback font the machine has. The ellipsis is drawn wrongly.
  const MISSING = /[’‘“”‹›→←▸✕…]/;

  it('uses none in a title, a sentence or a gate line', () => {
    for (const candidate of steps) {
      const texts = [
        candidate.popover.title,
        candidate.popover.description,
        candidate.action?.waitingText,
        candidate.action?.completedText,
        candidate.touch?.title,
        candidate.touch?.description,
        candidate.touch?.waitingText,
      ];
      for (const text of texts) expect(text ?? '', candidate.popover.title).not.toMatch(MISSING);
    }
  });
});
