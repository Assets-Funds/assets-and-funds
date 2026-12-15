/** Brand mark: the light tile in the light theme, the dark one in the dark theme. */
export function Logo({ className }: { className?: string }): React.JSX.Element {
  const size = `size-8 shrink-0 rounded-sm ${className ?? ""}`;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- static SVG, nothing to optimise */}
      <img
        src="/brand/logo-light.svg"
        alt=""
        aria-hidden
        className={`${size} dark:hidden`}
      />
      {/* eslint-disable-next-line @next/next/no-img-element -- static SVG, nothing to optimise */}
      <img
        src="/brand/logo-dark.svg"
        alt=""
        aria-hidden
        className={`${size} hidden dark:block`}
      />
    </>
  );
}
