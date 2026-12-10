// @vitest-environment happy-dom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { LobbyEncounter } from '../../../encounters/lobby/LobbyEncounter';
import { TUTORIAL_PROGRESS_KEY } from '../../persistence';
import { type UseTutorialDirectorParams, useTutorialDirector } from '../useTutorialDirector';

afterEach(() => {
  cleanup();
  localStorage.clear();
  for (const node of document.querySelectorAll('.driver-popover, .driver-overlay')) node.remove();
});

function params(onStart: () => void) {
  const engine = new SimulationEngine({ encounter: new LobbyEncounter(), startPos: [31, 25] });
  return {
    isTouchOnly: false,
    engineRef: { current: engine },
    completionOwnership: 'external-owned',
    setTutorialPaused: vi.fn(),
    setTargetTile: vi.fn(),
    onStart,
  } satisfies UseTutorialDirectorParams;
}

describe('useTutorialDirector runner arbitration', () => {
  it('ends another runner (training) before a tour starts, and not for an unknown tour', () => {
    const onStart = vi.fn();
    const host = params(onStart);
    const { result } = renderHook(() => useTutorialDirector(host));

    act(() => result.current.startTutorial('no-such-tutorial'));
    expect(onStart).not.toHaveBeenCalled();
    expect(host.setTutorialPaused).not.toHaveBeenCalled();

    act(() => result.current.startTutorial('main'));
    expect(onStart).toHaveBeenCalledTimes(1);
    // Before the tour touches the run.
    expect(onStart.mock.invocationCallOrder[0]).toBeLessThan(host.setTutorialPaused.mock.invocationCallOrder[0]);
    act(() => result.current.exitTutorial());
  });

  // A tour started from Settings over Tutorial Mode runs the sim, and leaving Tutorial Mode (which
  // ends any tour first) keeps no walk clicked inside it.
  it('lifts the tutorial hold and drops a queued walk as a tour starts and as it exits', () => {
    const host = params(vi.fn());
    const { result } = renderHook(() => useTutorialDirector(host));

    act(() => result.current.startTutorial('main'));
    expect(host.setTutorialPaused).toHaveBeenCalledExactlyOnceWith(false);
    expect(host.setTargetTile).toHaveBeenCalledExactlyOnceWith(null);

    host.setTutorialPaused.mockClear();
    host.setTargetTile.mockClear();
    act(() => result.current.exitTutorial());
    expect(host.setTutorialPaused).toHaveBeenCalledExactlyOnceWith(false);
    expect(host.setTargetTile).toHaveBeenCalledExactlyOnceWith(null);
    expect(result.current).toMatchObject({ isActive: false, activeTutorialId: null });
  });

  // The released build's Yama walkthrough, retired since: a stored save for it starts nothing.
  it('starts nothing, and saves nothing, for a retired tutorial with progress stored', () => {
    const stored = JSON.stringify({ 'yama-basics': { lastStep: 7, completed: false, completedSteps: [0, 1, 7] } });
    localStorage.setItem(TUTORIAL_PROGRESS_KEY, stored);
    const onStart = vi.fn();
    const host = params(onStart);
    const { result } = renderHook(() => useTutorialDirector(host));

    act(() => result.current.startTutorial('yama-basics'));

    expect(onStart).not.toHaveBeenCalled();
    expect(host.setTutorialPaused).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ isActive: false, spotlightActive: false, activeTutorialId: null });
    expect(localStorage.getItem(TUTORIAL_PROGRESS_KEY)).toBe(stored);
  });

  // The tours' steps were rewritten; a place stored under the earlier steps names other steps now.
  it('starts a tour at its first step, with nothing asked, when the stored place is from earlier steps', () => {
    localStorage.setItem(
      TUTORIAL_PROGRESS_KEY,
      JSON.stringify({
        main: { lastStep: 11, completed: false, completedSteps: [0, 1, 2, 11], contentSignature: 'vt2sbw' },
        advanced: { lastStep: 6, completed: true, completedSteps: [0, 6], contentSignature: '19j7fiv' },
      }),
    );
    const host = params(vi.fn());
    const { result } = renderHook(() => useTutorialDirector(host));

    expect(() => act(() => result.current.startTutorial('main'))).not.toThrow();
    expect(result.current).toMatchObject({ isActive: true, activeTutorialId: 'main' });
    expect(document.querySelector('.driver-popover-title')?.textContent).toBe('The lobby');
    expect(document.querySelector('.tutorial-stepnav-current')?.textContent).toBe('1');
    // Nothing stands between the player and the tour: no question about the old place.
    expect(document.querySelector('[aria-modal="true"], [role="alertdialog"]')).toBeNull();
    act(() => result.current.exitTutorial());

    // A finished tour stays finished, and replays from its first step.
    expect(() => act(() => result.current.startTutorial('advanced'))).not.toThrow();
    expect(result.current).toMatchObject({ isActive: true, activeTutorialId: 'advanced' });
    act(() => result.current.exitTutorial());
    expect(JSON.parse(localStorage.getItem(TUTORIAL_PROGRESS_KEY) ?? '{}').advanced).toMatchObject({ completed: true });
  });
});
