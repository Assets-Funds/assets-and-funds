import Link from "next/link";

/**
 * Brand mark: the light tile in the light theme, the dark one in the dark theme.
 *
 * @param className - Size classes; `size-8` when omitted.
 */
export function Logo({ className }: { className?: string }): React.JSX.Element {
  const size = `shrink-0 rounded-sm ${className ?? "size-8"}`;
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

/**
 * App name linking home, at the top of the menu (the logo stays in the header). Its bottom border
 * is the separator between the app title and the menu options.
 *
 * @param className - Extra classes, e.g. the height that lines the border up with the header.
 * @param onClick - Called on click, e.g. to close the mobile menu when already home.
 */
export function BrandLink({
  className,
  onClick,
}: {
  className?: string;
  onClick?: () => void;
}): React.JSX.Element {
  return (
    <Link
      href="/"
      onClick={onClick}
      className={`flex items-center border-b font-serif text-xl leading-none tracking-tight whitespace-nowrap no-underline ${className ?? ""}`}
    >
      Assets &amp; Funds
    </Link>
  );
}
