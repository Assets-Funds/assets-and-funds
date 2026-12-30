"use client";

import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "cn";

/** One choice of a {@link Select}. */
export type SelectOption = { value: string; label: string };

/**
 * Dropdown styled with the page tokens (it replaces the native `<select>`). It submits its value
 * under `name` inside a plain GET form, so it works without client-side state. The popup fades and
 * scales in, and the chevron turns while it is open.
 *
 * @param name - Field name in the form.
 * @param options - Choices; the first one is usually the empty "all" choice (`value: ""`).
 * @param defaultValue - Initially selected value.
 * @param onChange - Called with the new value, for selects that act at once instead of in a form.
 * @param id - Id of the button, for a `<label htmlFor>`.
 */
export function Select({
  name,
  options,
  defaultValue = "",
  onChange,
  className,
  id,
  disabled,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
}: {
  name: string;
  options: readonly SelectOption[];
  defaultValue?: string;
  onChange?: (value: string) => void;
  className?: string;
  id?: string;
  disabled?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}): React.JSX.Element {
  return (
    <SelectPrimitive.Root
      name={name}
      items={options}
      defaultValue={defaultValue}
      id={id}
      disabled={disabled}
      onValueChange={(v) => onChange?.(String(v))}
    >
      <SelectPrimitive.Trigger
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className={cn(
          "group border-input bg-background hover:bg-muted focus-ring data-popup-open:border-ring aria-invalid:border-destructive flex h-8 min-w-44 cursor-pointer items-center justify-between gap-2 border px-2 text-left text-sm transition-colors duration-150 outline-none data-disabled:cursor-not-allowed data-disabled:opacity-50",
          className,
        )}
      >
        <SelectPrimitive.Value />
        <SelectPrimitive.Icon className="text-muted-foreground flex size-4 shrink-0 items-center justify-center transition-transform duration-200 group-data-popup-open:rotate-180 motion-reduce:transition-none">
          <ChevronDown className="size-4" aria-hidden />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner
          sideOffset={4}
          alignItemWithTrigger={false}
          className="isolate z-50"
        >
          <SelectPrimitive.Popup className="bg-background text-foreground border-border max-h-72 min-w-(--anchor-width) origin-(--transform-origin) overflow-y-auto border shadow-md transition-[opacity,transform] duration-150 ease-out outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none">
            <SelectPrimitive.List className="flex flex-col py-1">
              {options.map((o) => (
                <SelectPrimitive.Item
                  key={o.value}
                  value={o.value}
                  className="data-highlighted:bg-muted flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm transition-colors duration-100 outline-none select-none"
                >
                  <SelectPrimitive.ItemIndicator className="flex size-4 shrink-0 items-center justify-center">
                    <Check className="size-4" aria-hidden />
                  </SelectPrimitive.ItemIndicator>
                  <SelectPrimitive.ItemText className="col-start-2 data-[selected]:font-medium">
                    {o.label}
                  </SelectPrimitive.ItemText>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
