import { cn } from "cn";
import { User } from "lucide-react";
import { initials } from "@/lib/avatar";

/**
 * Round profile picture; falls back to the initials, then to a user icon.
 *
 * @param name - Name of the user.
 * @param image - Picture (data URL), if any.
 * @param className - Size classes; the default is `size-8`.
 */
export function UserAvatar({
  name,
  image,
  className = "size-8",
}: {
  name: string;
  image?: string | null;
  className?: string;
}): React.JSX.Element {
  const letters = initials(name);
  return (
    <span
      aria-hidden
      // merged, so a text size in `className` replaces the default one
      className={cn(
        "bg-primary-soft text-link inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-medium",
        className,
      )}
    >
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- small data URL, nothing to optimise
        <img src={image} alt="" className="size-full object-cover" />
      ) : letters ? (
        letters
      ) : (
        <User className="size-1/2" />
      )}
    </span>
  );
}
