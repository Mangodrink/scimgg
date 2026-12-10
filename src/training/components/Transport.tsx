import { useRef } from 'react';
import { HoverHintButton } from '../../components/ui/HoverHintControl';
import type { TransportView } from '../sessionView';
import { StripGlyphIcon } from './stripGlyphs';
import { transportReadout } from './stripModel';

export interface TransportControls {
  readonly pause: () => void;
  readonly play: () => void;
  readonly step: (delta: -1 | 1) => void;
  readonly seek: (position: number) => void;
}

/**
 * The scrubber: a pointer-only track (no focus, no arrow keys; DESIGN.md, Keyboard and focus
 * policy). A press or drag seeks to the frame under the pointer, within the frames captured so
 * far: Watch captures them as the demonstration plays.
 */
export function Scrubber({
  transport,
  onSeek,
}: {
  readonly transport: TransportView;
  readonly onSeek: (n: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const lastSought = useRef<number | null>(null);
  const span = Math.max(transport.length - 1, 1);
  const captured = Math.min(transport.captured, transport.length);

  const seekAt = (clientX: number) => {
    const track = trackRef.current;
    if (track === null || captured === 0) return;
    const box = track.getBoundingClientRect();
    const ratio = box.width > 0 ? (clientX - box.left) / box.width : 0;
    const position = Math.min(Math.max(Math.round(ratio * span), 0), captured - 1);
    if (position === lastSought.current) return;
    lastSought.current = position;
    onSeek(position);
  };

  return (
    // biome-ignore lint/a11y/useFocusableInteractive: pointer-only by policy (docs/agent-reference.md, Keyboard and focus policy).
    <div
      ref={trackRef}
      className="ts-scrub"
      role="slider"
      aria-label="Playback position"
      aria-valuemin={1}
      aria-valuemax={Math.max(transport.length, 1)}
      aria-valuenow={transport.position + 1}
      aria-valuetext={transportReadout(transport.position, transport.length)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        lastSought.current = null;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        seekAt(event.clientX);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) seekAt(event.clientX);
      }}
      onPointerUp={(event) => event.currentTarget.releasePointerCapture?.(event.pointerId)}
    >
      <span className="ts-scrub__rail" aria-hidden="true">
        <span className="ts-scrub__captured" style={{ width: `${(Math.max(captured - 1, 0) / span) * 100}%` }} />
        <span className="ts-scrub__thumb" style={{ left: `${(transport.position / span) * 100}%` }} />
      </span>
    </div>
  );
}

/** One working transport row, including on Fixed. The scrubber names its frame.
 * Play from the start is in the controls page; the ended rail offers it directly. */
export function Transport({
  transport,
  controls,
}: {
  readonly transport: TransportView;
  readonly controls: TransportControls;
}) {
  return (
    <div className="ts-transport">
      <HoverHintButton
        type="button"
        tabIndex={-1}
        className="ts-icon-btn"
        aria-label={transport.playing ? 'Pause' : 'Play'}
        onClick={transport.playing ? controls.pause : controls.play}
      >
        <StripGlyphIcon glyph={transport.playing ? 'pause' : 'play'} />
      </HoverHintButton>
      <HoverHintButton
        type="button"
        className="ts-icon-btn"
        aria-label="Back one tick"
        tabIndex={-1}
        disabled={transport.position <= 0}
        onClick={() => controls.step(-1)}
      >
        <StripGlyphIcon glyph="stepBack" />
      </HoverHintButton>
      <Scrubber transport={transport} onSeek={controls.seek} />
      <HoverHintButton
        type="button"
        className="ts-icon-btn"
        aria-label="Forward one tick"
        tabIndex={-1}
        disabled={transport.ended && transport.position >= transport.captured - 1}
        onClick={() => controls.step(1)}
      >
        <StripGlyphIcon glyph="stepForward" />
      </HoverHintButton>
    </div>
  );
}
