import { type RefObject, useLayoutEffect } from 'react';
import { protectedPlayArea } from '../../layout/chromeBreakpoints';
import { cueSlot } from './cueSlot';

/** The painted roots, not the workspace-sized transparent hosts around them. DraggablePanel
 * supplies one marker for every moved, locked, plugin and native panel in every layout. The FPS
 * readout is painted from its own body portal, not as a launcher item. */
const CHROME = [
  '[data-hud-panel]',
  '.top-chrome__item',
  '.fps-overlay',
  '.chatbox',
  '.controls-overlay',
  '.plugins-overlay',
  '.osm-tools__window',
  '.osm-tools__dock',
  '.osm-menu',
  '.mobile-entry-scrim',
  // A native OSRS context menu is painted over its target. Its full-window input catcher
  // is not chrome geometry: let the native menu occlude only what it actually paints.
  '[role="dialog"]:not([data-context-menu-input-catcher])',
  '[aria-modal="true"]',
].join(',');
const GEOMETRY = 'transform translate scale left top right bottom width height max-height'.split(' ');

/** Geometry changes, not session ticks, place the book. Never compete with a moving panel:
 * yield for the drag/slide and solve once it rests. No polling or animation-frame sampling. */
export function useCueDock(ref: RefObject<HTMLElement | null>, mobile: boolean): void {
  useLayoutEffect(() => {
    const book = ref.current;
    if (!book) return;
    const root = document.documentElement;
    let scene: Element | null;
    let chrome: Element[] = [];
    const watched = new Set<Element>();
    const moving = new Map<Element, Set<string>>();
    function yieldBook(yielded: boolean) {
      if (!book || yielded === book.hidden) return;
      book.hidden = yielded;
    }
    function place() {
      if (!book) return;
      if (root.hasAttribute('data-panel-dragging') || moving.size > 0) {
        yieldBook(true);
        return;
      }
      const style = getComputedStyle(root);
      const px = (key: string) => Number.parseFloat(style.getPropertyValue(key)) || 0;
      const left = Math.max(px('--ui-inset-left'), px('--safe-left'));
      const right = window.innerWidth - Math.max(px('--ui-inset-right'), px('--safe-right'));
      const box = scene?.getBoundingClientRect();
      const sceneLeft = Math.max(left, box?.left ?? 0);
      const floor = protectedPlayArea({
        x: sceneLeft,
        y: box?.top ?? 0,
        width: Math.min(right, box?.right ?? right) - sceneLeft,
        height: box?.height ?? window.innerHeight,
      });
      const obstacles = [];
      for (const el of chrome) {
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height || getComputedStyle(el).visibility === 'hidden') continue;
        if (el.matches('[aria-modal="true"], .mobile-entry-scrim')) {
          yieldBook(true);
          return;
        }
        obstacles.push(rect);
      }
      const slot = cueSlot(
        {
          left: Math.ceil(left) + 4,
          right: Math.floor(right) - 4,
          top: Math.ceil(px('--safe-top')) + 4,
          bottom: window.innerHeight - Math.ceil(px('--safe-bottom')) - 4,
        },
        floor,
        obstacles,
        mobile,
      );
      yieldBook(!slot);
      if (!slot) return;
      book.style.setProperty('--ts-left', `${slot.left}px`);
      book.style.setProperty('--ts-top', `${slot.top}px`);
      book.style.setProperty('--ts-bottom', `${window.innerHeight - slot.top - slot.height}px`);
      book.style.setProperty('--ts-width', `${slot.width}px`);
      book.style.setProperty('--ts-room', `${slot.height}px`);
      book.toggleAttribute('data-tight', slot.height < 320);
    }
    const sizes = new ResizeObserver(place);
    const moves = new MutationObserver(place);
    function collect() {
      scene = document.querySelector('.scene-viewport');
      chrome = [...document.querySelectorAll(CHROME)].filter((el) => !book?.contains(el));
      watched.clear();
      sizes.disconnect();
      moves.disconnect();
      // The frame itself can move or scale without its children resizing.
      for (const el of [...chrome, scene, root]) {
        for (let owner = el; owner && !watched.has(owner); owner = owner.parentElement) {
          watched.add(owner);
          moves.observe(owner, {
            attributes: true,
            // `data-tucked` hides a launcher item without resizing it.
            attributeFilter: [
              'style',
              'class',
              'hidden',
              'data-panel-dragging',
              'aria-modal',
              'data-tucked',
              'data-mobile-ui',
            ],
          });
        }
        if (el) sizes.observe(el);
      }
      for (const el of moving.keys()) if (!watched.has(el)) moving.delete(el);
      place();
    }
    const membership = new MutationObserver((records) => {
      const relevant = (node: Node) =>
        node instanceof Element &&
        (node.matches(CHROME) || node.matches('.scene-viewport') || node.querySelector(CHROME) !== null);
      if (
        records.some(
          (r) => !book.contains(r.target) && ([...r.addedNodes].some(relevant) || [...r.removedNodes].some(relevant)),
        )
      )
        collect();
    });
    const transition = (e: TransitionEvent) => {
      if (!(e.target instanceof Element) || !watched.has(e.target) || !GEOMETRY.includes(e.propertyName)) return;
      const props = moving.get(e.target) ?? new Set<string>();
      if (e.type === 'transitionrun') props.add(e.propertyName);
      else props.delete(e.propertyName);
      if (props.size) moving.set(e.target, props);
      else moving.delete(e.target);
      place();
    };
    collect();
    membership.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', place);
    for (const type of ['transitionrun', 'transitionend', 'transitioncancel'] as const)
      document.addEventListener(type, transition, true);
    return () => {
      sizes.disconnect();
      moves.disconnect();
      membership.disconnect();
      window.removeEventListener('resize', place);
      for (const type of ['transitionrun', 'transitionend', 'transitioncancel'] as const)
        document.removeEventListener(type, transition, true);
    };
  }, [ref, mobile]);
}
