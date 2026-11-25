import { QrCode } from "lucide-react"
import { cn } from "@/lib/utils"
import { accentOf } from "./card-accent"
import { PUBLIC_HOST } from "./card-utils"

/**
 * A card drawn as a small visiting card. The colours are the card's own
 * accent (user data), so they are set inline rather than from theme tokens.
 */
export function CardFace({ card, className }) {
  const { accent, ink } = accentOf(card)
  const role = [card.title, card.company].filter(Boolean).join(" · ")
  return (
    <div
      className={cn("relative flex aspect-[1.75] w-full flex-col justify-between overflow-hidden rounded-xl p-4 shadow-sm", className)}
      style={{
        color: ink,
        backgroundColor: accent,
        backgroundImage: `linear-gradient(135deg, ${accent}, color-mix(in oklab, ${accent} 70%, black))`,
      }}
      aria-hidden="true"
    >
      {/* A soft ring in the corner, like the foil detail on a printed card. */}
      <span
        className="pointer-events-none absolute -top-10 -right-10 size-36 rounded-full border opacity-20"
        style={{ borderColor: ink, borderWidth: 14 }}
      />
      <div className="relative flex items-start justify-between gap-3">
        <span
          className="max-w-[70%] truncate rounded-full px-2.5 py-0.5 text-[11px] font-medium tracking-wide uppercase"
          style={{ backgroundColor: `color-mix(in oklab, ${ink} 16%, transparent)` }}
        >
          {card.label || "Label"}
        </span>
        <QrCode className="size-7 opacity-90" />
      </div>
      <div className="relative flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-sans text-lg leading-tight font-semibold tracking-tight">{card.name || "Your Name"}</span>
        {role && <span className="truncate text-xs opacity-85">{role}</span>}
        <span className="mt-2 truncate font-mono text-[11px] opacity-80">{PUBLIC_HOST}{card.username || "username"}</span>
      </div>
    </div>
  )
}
