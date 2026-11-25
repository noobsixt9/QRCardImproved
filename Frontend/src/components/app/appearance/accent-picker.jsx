import { Check } from "lucide-react"
import { ACCENTS } from "@/data/sample"
import { readableOn } from "@/data/theme"
import { useProfileText } from "@/i18n/use-profile-text"
import { cn } from "@/lib/utils"
import { accentKey } from "./colour"

function Swatch({ hex, label, selected, onSelect }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={label}
      title={label}
      onClick={onSelect}
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-full outline-none ring-1 ring-foreground/15 transition-shadow focus-visible:ring-3 focus-visible:ring-ring/50",
        selected && "ring-2 ring-foreground ring-offset-2 ring-offset-card",
      )}
      style={{ background: hex, color: readableOn(hex) }}
    >
      {selected && <Check className="size-4" strokeWidth={3} aria-hidden="true" />}
    </button>
  )
}

/**
 * Accent choice: the theme's own accent, or one of ACCENTS.
 * `value` is null for the theme default. Swatch colours are user data (inline).
 */
export function AccentPicker({ value, themeAccent, themeName, onChange, labelledBy }) {
  const { t, tOr } = useProfileText()
  return (
    <div role="group" aria-labelledby={labelledBy} className="flex flex-wrap items-center gap-x-3 gap-y-3">
      <button
        type="button"
        aria-pressed={!value}
        onClick={() => onChange(null)}
        className={cn(
          "flex min-h-9 items-center gap-2 rounded-full border py-1 pr-3.5 pl-1.5 text-left text-sm font-medium outline-none transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
          !value && "border-foreground/60 bg-muted ring-1 ring-foreground/60",
        )}
      >
        <span className="size-6 shrink-0 rounded-full ring-1 ring-foreground/15" style={{ background: themeAccent }} aria-hidden="true" />
        {t("appearance.themeDefault", { theme: themeName })}
      </button>
      <span className="hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
      <div className="flex flex-wrap gap-3">
        {ACCENTS.map((hex) => (
          <Swatch key={hex} hex={hex} label={tOr(accentKey(hex), hex)} selected={value === hex} onSelect={() => onChange(hex)} />
        ))}
      </div>
    </div>
  )
}
