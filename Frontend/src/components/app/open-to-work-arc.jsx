import { useId } from "react"
import { cn } from "@/lib/utils"

/**
 * "Open to Work" written in a curve around the upper right of a profile photo, just outside the
 * photo's ring. Sits absolutely inside a `relative` wrapper that is exactly the avatar's size;
 * it is drawn larger than the avatar and centred on it, so it scales with any avatar size.
 * The curved words stay in Latin letters in every language (curved Devanagari does not set
 * well); `label` is what a screen reader says. Coloured by the current text colour.
 */
export function OpenToWorkArc({ label, className, style }) {
  const id = useId()
  return (
    <svg
      viewBox="0 0 140 140"
      role="img"
      aria-label={label}
      className={cn("pointer-events-none absolute top-1/2 left-1/2 size-[146%] -translate-x-1/2 -translate-y-1/2 text-signal", className)}
      style={style}
    >
      <defs>
        {/* Clockwise over the upper right, outside the ring (the avatar is the circle of radius 48 at the centre). */}
        <path id={id} d="M 59.93 12.88 A 58 58 0 0 1 127.12 80.07" />
      </defs>
      <text fill="currentColor" fontSize="10" fontWeight="800" letterSpacing="1.8" textAnchor="middle" style={{ fontFamily: "var(--font-sans)" }}>
        <textPath href={`#${id}`} startOffset="50%">#OPENTOWORK</textPath>
      </text>
    </svg>
  )
}
