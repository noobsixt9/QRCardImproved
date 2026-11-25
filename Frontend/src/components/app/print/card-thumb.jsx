import { useEffect, useRef, useState } from "react"
import { CardPreview } from "@/components/app/print/card-preview"
import { cn } from "@/lib/utils"

/**
 * The card preview drawn at its design width and scaled to fit whatever
 * space it is given, so a thumbnail and a large canvas keep the same
 * proportions. Takes the same props as CardPreview.
 */
export function ScaledCard({ className, ...card }) {
  const ref = useRef(null)
  const [box, setBox] = useState(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const wide = window.matchMedia("(min-width: 640px)")
    const observer = new ResizeObserver(([entry]) => {
      // The preview switches to larger type at the sm breakpoint, so its design width follows.
      setBox({ width: entry.contentRect.width, base: wide.matches ? 512 : 300 })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={ref} className={cn("relative aspect-[7/4] w-full", className)}>
      {box && box.width > 0 && (
        <div className="absolute top-0 left-0 origin-top-left" style={{ width: box.base, transform: `scale(${box.width / box.base})` }}>
          <CardPreview {...card} />
        </div>
      )}
    </div>
  )
}
