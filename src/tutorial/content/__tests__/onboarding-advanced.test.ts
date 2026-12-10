// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TUTORIAL_REPLAY_ENTERED_EVENT } from '../../events';
import { filterSpotlightSteps } from '../../runtime/SpotlightRunner';
import type { SpotlightStep } from '../../types';
import { NO_RECORDING_NOTE, onboardingAdvancedTutorial } from '../onboarding-advanced';

const steps = onboardingAdvancedTutorial.steps;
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

const shownTitles = (isTouchOnly = false) =>
  filterSpotlightSteps(steps, { isTouchOnly }).filteredSteps.map((candidate) => candidate.popover.title);

const DESKTOP_WITH_RECORDING =
  '<button class="launcher-btn" data-tutorial="replay-launcher">Replay</button>' +
  '<button data-tab="prayer"></button><div data-tutorial="game-panel"></div>';
const MOBILE_TABS =
  '<button class="osm-tools__tab" data-tool-tab="practice">Practice</button>' +
  '<button class="osm-tools__tab" data-tool-tab="replay">Replay</button>';
const mobileReplayPane = (note: string) =>
  `<div class="osm-tools__pane osm-tools__pane--replay" hidden><p class="osm-tools__note">${note}</p></div>`;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('onboardingAdvancedTutorial — only what Getting started does not cover', () => {
  it('is five steps, none of them Practice, Plugins, Settings or the quick search', () => {
    expect(titles).toEqual([
      'Replay',
      'Replay controls',
      'Filter prayers and spells',
      'Move and resize panels',
      'Finished',
    ]);
    for (const candidate of steps) {
      const element = typeof candidate.element === 'string' ? candidate.element : String(candidate.element ?? '');
      expect(element, candidate.popover.title).not.toMatch(/controls-overlay|data-menu-item|plugins|practice/);
    }
  });

  it('shows no line that cannot be read: its gates move on by themselves and have no completed text', () => {
    const gated = steps.filter((candidate) => candidate.action);
    expect(gated.map((candidate) => candidate.popover.title)).toEqual(['Replay', 'Replay controls']);
    for (const candidate of gated) {
      expect(candidate.action?.autoAdvance).toBe(true);
      expect(candidate.action?.completedText).toBeUndefined();
    }
  });
});

describe('onboardingAdvancedTutorial — Replay', () => {
  it('points "Replay" at the Replay launcher on desktop', () => {
    document.body.innerHTML = DESKTOP_WITH_RECORDING;
    expect(target('Replay')).toBe(document.querySelector('[data-tutorial="replay-launcher"]'));
  });

  it('points "Replay" at the Replay tab, which is replay mode in Mobile', () => {
    document.body.innerHTML = MOBILE_TABS + mobileReplayPane('Opening replay');
    expect(target('Replay')?.getAttribute('data-tool-tab')).toBe('replay');
  });

  it('waits for the replay to be playing, not just requested, before pointing at its controls', () => {
    expect(step('Replay').action?.event).toBe(TUTORIAL_REPLAY_ENTERED_EVENT);
  });

  it('points "Replay controls" at the transport\'s box, whose class the bar\'s More cannot rewrite', () => {
    document.body.innerHTML =
      '<div class="osm-tools__transport" data-tutorial="replay-controls"><div class="replay-bar"></div></div>';
    expect(target('Replay controls')).toBe(document.querySelector('.osm-tools__transport'));
    expect(step('Replay controls').resumeGuard?.isReady()).toBe(true);
    expect(step('Replay controls').resumeGuard?.fallbackStep).toBe(indexOf('Replay'));
  });

  it('tells each layout only its own way out', () => {
    const { action, touch } = step('Replay controls');
    expect(action?.waitingText).toBe('Press <kbd class="kbd">Esc</kbd> or <b>Exit</b> to leave');
    expect(touch?.waitingText).toBe('Open <b>More</b>, then <b>Exit</b> to leave');
  });

  // With nothing recorded the desktop launcher is not on screen and the Mobile tab opens a pane that
  // says so: a step asking the player to open Replay could not be done.
  it('leaves both Replay steps out for a player with no recorded fight, on desktop', () => {
    document.body.innerHTML = '<button data-tab="prayer"></button><div data-tutorial="game-panel"></div>';
    expect(target('Replay')).toBeNull();
    expect(shownTitles()).toEqual(['Filter prayers and spells', 'Move and resize panels', 'Finished']);
    document.body.innerHTML = DESKTOP_WITH_RECORDING;
    expect(shownTitles()).toEqual(titles);
  });

  it('leaves both Replay steps out for a player with no recorded fight, in Mobile', () => {
    document.body.innerHTML = `${MOBILE_TABS}${mobileReplayPane(NO_RECORDING_NOTE)}<button data-tab="prayer"></button>`;
    expect(target('Replay')).toBeNull();
    expect(shownTitles(true)).toEqual(['Filter prayers and spells', 'Finished']);
    document.body.innerHTML = `${MOBILE_TABS}${mobileReplayPane('Opening replay')}<button data-tab="prayer"></button>`;
    expect(shownTitles(true)).toEqual(['Replay', 'Replay controls', 'Filter prayers and spells', 'Finished']);
  });

  it('reads the Mobile pane by the words that pane really says', () => {
    const pane = readFileSync(join(__dirname, '../../../components/MobileToolWindow.tsx'), 'utf8');
    expect(pane).toContain(`'${NO_RECORDING_NOTE}'`);
    expect(pane).toMatch(/className="osm-tools__note"/);
    expect(pane).toMatch(/osm-tools__pane--\$\{tab\}/);
  });
});

describe('onboardingAdvancedTutorial — the game panel', () => {
  it('points "Filter prayers and spells" at the Prayer tab, with a hold in place of a right-click on touch', () => {
    document.body.innerHTML = '<button data-tab="prayer"></button>';
    expect(target('Filter prayers and spells')).toBe(document.querySelector('[data-tab="prayer"]'));
    expect(step('Filter prayers and spells').popover.description).toMatch(/^Right-click the/);
    expect(step('Filter prayers and spells').touch?.description).toMatch(/^Press and hold the/);
  });

  it('skips "Move and resize panels" where the layout pins the panel, and on touch', () => {
    // Classic and Modern: free to move.
    document.body.innerHTML = '<div data-tutorial="game-panel"></div>';
    expect(target('Move and resize panels')).not.toBeNull();
    // Fixed and the Mobile layout: pinned, so the step cannot be done.
    document.body.innerHTML = '<div data-tutorial="game-panel" data-locked="true" data-scale-locked="true"></div>';
    expect(target('Move and resize panels')).toBeNull();
    expect(step('Move and resize panels').skipIfMissing).toBe(true);
    expect(step('Move and resize panels').desktopOnly).toBe(true);
  });
});
