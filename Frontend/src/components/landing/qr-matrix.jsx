import { useMemo } from "react"
import QRCode from "qrcode"
import { useLandingText } from "@/i18n/use-landing-text"
import { cn } from "@/lib/utils"

/**
 * A real, scannable QR code drawn as SVG: round modules and soft-cornered
 * finder patterns with a coloured centre. With `animate`, the modules pop in
 * from the centre outwards.
 */
export function QrMatrix({ value, level = "M", animate = false, eye = "var(--qr-eye)", className, ...props }) {
  const { t } = useLandingText()
  const { size, cells } = useMemo(() => {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: level })
    const size = modules.size
    const mid = (size - 1) / 2
    // The three 7×7 finder patterns are drawn separately, below.
    const inFinder = (x, y) => (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7)
    const cells = []
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (modules.get(y, x) && !inFinder(x, y)) cells.push({ x, y, d: Math.hypot(x - mid, y - mid) })
      }
    }
    return { size, cells }
  }, [value, level])

  const finders = [[0, 0], [size - 7, 0], [0, size - 7]]

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      fill="currentColor"
      role="img"
      aria-label={t("qr.aria", { value })}
      className={cn("block", className)}
      {...props}
    >
      {cells.map(({ x, y, d }) => (
        <rect
          key={`${x}-${y}`}
          x={x + 0.06}
          y={y + 0.06}
          width="0.88"
          height="0.88"
          rx="0.44"
          className={animate ? "qr-module" : undefined}
          style={animate ? { animationDelay: `${0.3 + d * 0.03}s` } : undefined}
        />
      ))}
      {finders.map(([fx, fy]) => (
        <g key={`${fx}-${fy}`}>
          <rect x={fx + 0.5} y={fy + 0.5} width="6" height="6" rx="1.9" fill="none" stroke="currentColor" strokeWidth="1" />
          <rect x={fx + 2} y={fy + 2} width="3" height="3" rx="1" fill={eye} />
        </g>
      ))}
    </svg>
  )
}
