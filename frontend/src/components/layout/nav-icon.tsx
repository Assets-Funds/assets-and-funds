/*
 * Inline copies of lucide's layout-dashboard, chart-pie, arrow-left-right, file-text and
 * chart-line (ISC), split into parts that globals.css animates when the link is hovered or focused (`.nav-icon`).
 */
const SHAPES: Record<string, React.ReactNode> = {
  "/": (
    <>
      <rect className="dash-top" width="7" height="9" x="3" y="3" rx="1" />
      <rect
        className="dash-top-grow"
        width="7"
        height="5"
        x="14"
        y="3"
        rx="1"
      />
      <rect className="dash-bottom" width="7" height="9" x="14" y="12" rx="1" />
      <rect
        className="dash-bottom-grow"
        width="7"
        height="5"
        x="3"
        y="16"
        rx="1"
      />
    </>
  ),
  "/cartera": (
    <>
      <path
        className="pie-slice"
        d="M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z"
      />
      <path className="pie-rest" d="M21.21 15.89A10 10 0 1 1 8 2.83" />
    </>
  ),
  "/operaciones": (
    <>
      <g className="arrow-down">
        <path d="M8 3 4 7l4 4" />
        <path d="M4 7h16" />
      </g>
      <g className="arrow-up">
        <path d="m16 21 4-4-4-4" />
        <path d="M20 17H4" />
      </g>
    </>
  ),
  "/documentos": (
    <>
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <g className="doc-lines">
        <path d="M10 9H8" />
        <path d="M16 13H8" />
        <path d="M16 17H8" />
      </g>
      <path className="doc-check" pathLength={1} d="m9 15 2 2 4-4" />
    </>
  ),
  "/simulacion": (
    <>
      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
      <path className="chart-trend" d="m19 9-5 5-4-4-3 3" />
    </>
  ),
};

/**
 * Icon of a main section, so the links are told apart at a glance; its parts move when the link
 * is hovered or focused. It is decorative: the link text names the section.
 *
 * @param href - Route of the section.
 */
export function NavIcon({ href }: { href: string }): React.JSX.Element | null {
  const shape = SHAPES[href];
  return shape ? (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="nav-icon size-5 shrink-0"
    >
      {shape}
    </svg>
  ) : null;
}
