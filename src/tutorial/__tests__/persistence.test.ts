// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest';
import {
  hasOpenedTutorialPicker,
  loadTutorialProgress,
  markTutorialPickerOpened,
  resetTutorialProgress,
  saveTutorialProgress,
} from '../persistence';

const TUTORIAL_PROGRESS_KEY = 'osrs-tutorial-progress';

function writeProgress(value: Record<string, unknown>): void {
  localStorage.setItem(TUTORIAL_PROGRESS_KEY, JSON.stringify(value));
}

function readProgress(): Record<string, unknown> | null {
  const raw = localStorage.getItem(TUTORIAL_PROGRESS_KEY);
  if (raw === null || raw === '') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

describe('hasOpenedTutorialPicker / markTutorialPickerOpened', () => {
  beforeEach(() => {
    localStorage.removeItem(TUTORIAL_PROGRESS_KEY);
  });

  it('returns false by default when nothing is persisted', () => {
    expect(hasOpenedTutorialPicker()).toBe(false);
  });

  it('returns true after markTutorialPickerOpened() and roundtrips through localStorage', () => {
    markTutorialPickerOpened();

    expect(hasOpenedTutorialPicker()).toBe(true);

    const stored = readProgress();
    expect(stored).not.toBeNull();
    expect(stored?._pickerSeen).toBe(true);
  });

  it('reads only the picker-seen flag, not tutorial progress', () => {
    writeProgress({ main: { lastStep: 0, completed: false } });

    expect(hasOpenedTutorialPicker()).toBe(false);
  });

  it('leaves existing per-tutorial progress untouched when marked', () => {
    writeProgress({
      main: { lastStep: 2, completed: false },
      advanced: { lastStep: 1, completed: false },
    });

    markTutorialPickerOpened();

    // Read raw: these unsigned spotlight entries would load as stale content.
    expect(readProgress()?.main).toEqual({ lastStep: 2, completed: false });
    expect(readProgress()?.advanced).toEqual({ lastStep: 1, completed: false });
    expect(hasOpenedTutorialPicker()).toBe(true);
  });

  it('survives across an unrelated resetTutorialProgress call', () => {
    writeProgress({
      main: { lastStep: 2, completed: false },
    });
    markTutorialPickerOpened();

    resetTutorialProgress('main');

    expect(hasOpenedTutorialPicker()).toBe(true);
    expect(loadTutorialProgress('main')).toBeNull();
  });
});

describe('saveTutorialProgress completed stickiness', () => {
  beforeEach(() => {
    localStorage.removeItem(TUTORIAL_PROGRESS_KEY);
  });

  it('keeps completed=true when a replay saves completed=false', () => {
    saveTutorialProgress('advanced', { lastStep: 9, completed: true, completedSteps: [0, 1, 2] });

    // Replaying from step 0 persists in-progress saves with completed: false.
    saveTutorialProgress('advanced', { lastStep: 0, completed: false, completedSteps: [0] });

    const progress = loadTutorialProgress('advanced');
    expect(progress?.completed).toBe(true);
    expect(progress?.lastStep).toBe(0);
    expect(progress?.completedSteps).toEqual([0]);
  });

  it('does not invent completion for never-completed tutorials', () => {
    saveTutorialProgress('plugins', { lastStep: 2, completed: false });
    expect(loadTutorialProgress('plugins')?.completed).toBe(false);
  });

  it('resetTutorialProgress clears stickiness (explicit restart)', () => {
    saveTutorialProgress('advanced', { lastStep: 9, completed: true });
    resetTutorialProgress('advanced');
    saveTutorialProgress('advanced', { lastStep: 1, completed: false });

    expect(loadTutorialProgress('advanced')?.completed).toBe(false);
  });
});

// Saved step indices only mean the same steps under the content they were saved with.
describe('spotlight progress saved under other content', () => {
  beforeEach(() => {
    localStorage.removeItem(TUTORIAL_PROGRESS_KEY);
  });

  it('drops an unfinished tour saved without a signature', () => {
    writeProgress({ main: { lastStep: 5, completed: false, completedSteps: [0, 1, 2, 3, 4, 5] } });

    expect(loadTutorialProgress('main')).toBeNull();
  });

  it('keeps an earned completion, without its bookmark or visited steps', () => {
    writeProgress({ advanced: { lastStep: 9, completed: true, completedSteps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] } });

    expect(loadTutorialProgress('advanced')).toEqual({ lastStep: -1, completed: true, completedSteps: [] });
  });

  // Each tour's real signature, written onto the other tour: both are signatures current code
  // produces, but each names other content.
  it('drops a save signed for other content once, keeping its completion', () => {
    saveTutorialProgress('main', { lastStep: 5, completed: false, completedSteps: [0, 5] });
    saveTutorialProgress('advanced', { lastStep: 3, completed: true, completedSteps: [0, 3] });
    const stored = readProgress() as Record<string, { contentSignature: string }>;
    const mainSignature = stored.main.contentSignature;
    const advancedSignature = stored.advanced.contentSignature;
    expect(mainSignature).not.toBe(advancedSignature);
    writeProgress({
      main: { lastStep: 5, completed: false, completedSteps: [0, 5], contentSignature: advancedSignature },
      advanced: { lastStep: 3, completed: true, completedSteps: [0, 3], contentSignature: mainSignature },
    });

    expect(loadTutorialProgress('main')).toBeNull();
    expect(loadTutorialProgress('advanced')).toEqual({ lastStep: -1, completed: true, completedSteps: [] });
    // Saved again, it reads back.
    saveTutorialProgress('main', { lastStep: 5, completed: false, completedSteps: [0, 5] });
    expect(loadTutorialProgress('main')).toMatchObject({ lastStep: 5, completedSteps: [0, 5] });
  });

  it('drops progress whose signature names other content', () => {
    writeProgress({
      plugins: { lastStep: 3, completed: false, completedSteps: [0, 1, 2, 3], contentSignature: 'stale' },
    });

    expect(loadTutorialProgress('plugins')).toBeNull();
  });

  // The signatures the three tours had before their steps were rewritten: a player may have a place
  // stored under each. A place in other steps starts the tour again; a finished tour stays finished.
  it.each([
    ['main', 'vt2sbw', 11],
    ['advanced', '19j7fiv', 6],
    ['plugins', '1pr2ftd', 20],
  ])("starts %s over from a place saved in the tour's earlier steps", (id, signature, lastStep) => {
    const completedSteps = Array.from({ length: lastStep + 1 }, (_, index) => index);
    writeProgress({ [id]: { lastStep, completed: false, completedSteps, contentSignature: signature } });

    expect(loadTutorialProgress(id)).toBeNull();
  });

  it.each([
    ['main', 'vt2sbw'],
    ['advanced', '19j7fiv'],
    ['plugins', '1pr2ftd'],
  ])("keeps %s finished when it was finished under the tour's earlier steps", (id, signature) => {
    writeProgress({
      [id]: { lastStep: 3, completed: true, completedSteps: [0, 1, 2, 3], contentSignature: signature },
    });

    expect(loadTutorialProgress(id)).toEqual({ lastStep: -1, completed: true, completedSteps: [] });
    // A later save from a replay does not undo it.
    saveTutorialProgress(id, { lastStep: 0, completed: false, completedSteps: [0] });
    expect(loadTutorialProgress(id)).toMatchObject({ completed: true });
  });

  it('round-trips progress saved under the current content', () => {
    saveTutorialProgress('main', { lastStep: 5, completed: false, completedSteps: [0, 5] });

    expect(loadTutorialProgress('main')).toMatchObject({ lastStep: 5, completed: false, completedSteps: [0, 5] });
  });
});

// The released build's Yama walkthrough, since retired: a player may have its progress stored.
describe('progress for a tutorial that no longer exists', () => {
  beforeEach(() => {
    localStorage.removeItem(TUTORIAL_PROGRESS_KEY);
  });

  it('loads as nothing in progress, finished or not, beside the rest of the store', () => {
    writeProgress({
      'yama-basics': { lastStep: 7, completed: false, completedSteps: [0, 1, 2, 3, 4, 5, 6, 7] },
      'retired-before-step-lists': { lastStep: 3, completed: true },
      _pickerSeen: true,
      _firstRunMenuShown: true,
    });
    saveTutorialProgress('main', { lastStep: 5, completed: false, completedSteps: [0, 5] });

    expect(loadTutorialProgress('yama-basics')).toBeNull();
    expect(loadTutorialProgress('retired-before-step-lists')).toBeNull();
    // The store's own flags are not tutorials either.
    expect(loadTutorialProgress('_pickerSeen')).toBeNull();
    expect(hasOpenedTutorialPicker()).toBe(true);
    expect(loadTutorialProgress('main')).toMatchObject({ lastStep: 5, completedSteps: [0, 5] });
    // Read only: the stored entry is left as it was.
    expect(readProgress()?.['yama-basics']).toEqual({
      lastStep: 7,
      completed: false,
      completedSteps: [0, 1, 2, 3, 4, 5, 6, 7],
    });
  });
});
