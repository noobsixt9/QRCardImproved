import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"

/**
 * Pick exactly one of a few fixed options. A second press on the chosen
 * option does nothing, so there is always a value.
 * `options` is a list of { value, label, icon?, disabled? }.
 */
export function Choice({ value, onChange, options, labelledBy, className, itemClassName }) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      value={value}
      onValueChange={(next) => next && onChange(next)}
      aria-labelledby={labelledBy}
      className={cn("w-full flex-wrap", className)}
    >
      {options.map(({ value: optionValue, label, icon: Icon, disabled }) => (
        <ToggleGroupItem
          key={optionValue}
          value={optionValue}
          disabled={disabled}
          className={cn("h-9 px-4 data-[state=on]:border-signal data-[state=on]:bg-muted", itemClassName)}
        >
          {Icon && <Icon data-icon="inline-start" aria-hidden="true" />}
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
