import { Check } from "lucide-react"
import { readableOn } from "@/data/theme"
import { useProfileText } from "@/i18n/use-profile-text"
import { cn } from "@/lib/utils"

/**
 * One theme in the gallery: a miniature of the public profile drawn in the
 * theme's own colours. Those colours are user data, so they are inline styles.
 */
export function ThemeCard({ theme, selected, onSelect }) {
  const { t, tOr } = useProfileText()
  const onAccent = readableOn(theme.accent)
  const button =
    theme.button === "outline"
      ? { border: `1.5px solid ${theme.accent}`, background: "transparent" }
      : theme.button === "soft"
        ? { background: theme.surface, border: `1px solid ${theme.muted}33` }
        : { background: theme.accent, border: "1.5px solid transparent" }
  const line = theme.button === "filled" ? onAccent : theme.text

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(theme)}
      className={cn(
        "group flex flex-col gap-2.5 rounded-xl border bg-card p-2 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        selected && "border-foreground/60 ring-1 ring-foreground/60",
      )}
    >
      <span
        className="relative flex h-32 w-full flex-col items-center gap-2 overflow-hidden rounded-lg px-4 pt-4 ring-1 ring-foreground/10"
        style={{ background: theme.background }}
        aria-hidden="true"
      >
        <span className="size-7 shrink-0 rounded-full" style={{ background: theme.accent }} />
        <span className="h-1.5 w-14 rounded-full" style={{ background: theme.text }} />
        <span className="h-1 w-20 rounded-full" style={{ background: theme.muted, opacity: 0.7 }} />
        <span className="mt-1 flex w-full flex-col gap-1.5">
          {[0, 1].map((i) => (
            <span key={i} className="flex h-5 w-full items-center justify-center rounded-md" style={button}>
              <span className="h-1 w-10 rounded-full" style={{ background: line, opacity: 0.85 }} />
            </span>
          ))}
        </span>
        {selected && (
          <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full" style={{ background: theme.accent, color: onAccent }}>
            <Check className="size-3" strokeWidth={3} />
          </span>
        )}
      </span>
      <span className="flex items-center justify-between gap-2 px-1 pb-0.5">
        <span className="truncate text-sm font-medium">{tOr(`theme.${theme.id}`, theme.name)}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{selected ? t("appearance.current") : tOr(`appearance.style.${theme.button}`, <span className="capitalize">{theme.button}</span>)}</span>
      </span>
    </button>
  )
}
