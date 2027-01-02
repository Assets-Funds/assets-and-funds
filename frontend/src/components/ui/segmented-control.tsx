import { useId } from "react";

/** One choice of a {@link SegmentedControl}. */
export type SegmentedOption<V extends string> = { value: V; label: string };

/** The group is named by its own text or by a visible element. */
type SegmentedName =
  { label: string; labelledBy?: never } | { labelledBy: string; label?: never };

/** Props of a {@link SegmentedControl}. */
export type SegmentedControlProps<V extends string> = SegmentedName & {
  id: string;
  /** Form field name; without it the radios get a unique one of their own. */
  name?: string;
  options: readonly SegmentedOption<V>[];
  /** Checked option; an empty string checks none. */
  value: V | "";
  onChange: (value: V) => void;
  size?: "default" | "sm";
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
};

const SIZES = {
  default: "min-h-9.5 px-2 text-[13px]",
  sm: "min-h-7.5 px-2.5 text-xs",
};

/**
 * Row of joined cells that picks one option. They are native radios, so the arrow keys move and
 * pick. The group can take the focus, to send it to a rejected value.
 */
export function SegmentedControl<V extends string>({
  id,
  label,
  labelledBy,
  name,
  options,
  value,
  onChange,
  size = "default",
  invalid,
  describedBy,
  disabled,
}: SegmentedControlProps<V>): React.JSX.Element {
  const ownName = useId();
  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={invalid ? true : undefined}
      tabIndex={-1}
      className="border-input bg-background focus-ring aria-invalid:border-destructive flex w-full border"
    >
      {options.map((o) => (
        <label
          key={o.value}
          className="relative flex flex-auto not-first:border-l"
        >
          <input
            type="radio"
            name={name ?? ownName}
            value={o.value}
            checked={o.value === value}
            disabled={disabled}
            onChange={() => {
              onChange(o.value);
            }}
            className="peer absolute inset-0 cursor-pointer appearance-none disabled:cursor-not-allowed"
          />
          {/* the radio lies under the text, which lets the pointer through to it */}
          <span
            className={`peer-checked:bg-foreground peer-checked:text-background peer-focus-visible:outline-ring peer-[:enabled:hover:not(:checked)]:bg-muted pointer-events-none relative flex flex-1 items-center justify-center text-center leading-tight transition-colors peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-4 peer-disabled:opacity-50 ${SIZES[size]}`}
          >
            {o.label}
          </span>
        </label>
      ))}
    </div>
  );
}
