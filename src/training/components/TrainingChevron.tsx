/** A five-pixel navigation mark. The game fonts have no left or right chevron. */
export function TrainingChevron({ back = false }: { back?: boolean }) {
  return (
    <svg width="5" height="7" viewBox="0 0 5 7" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        transform={back ? 'translate(5 0) scale(-1 1)' : undefined}
        d="M0 0h2v1h1v1h1v1h1v1H4v1H3v1H2v1H0V6h1V5h1V4h1V3H2V2H1V1H0z"
      />
    </svg>
  );
}
