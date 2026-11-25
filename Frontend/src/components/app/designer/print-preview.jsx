import { useEffect, useState } from "react"
import { Columns2, Orbit, RefreshCw } from "lucide-react"
import { motion, useMotionTemplate, useMotionValue, useSpring, useTransform } from "motion/react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { CARD_H, CARD_W, cornerRadius, PAPER_FINISHES } from "./constants"

/*
 * Shows the card as a physical object: cut corners, paper edge, light moving
 * across it as it tilts, and a flip to the other side, or side-by-side proof.
 */

/* 3.5 inches at the 96 CSS pixels per inch that browsers assume. */
const ACTUAL_WIDTH = 336

function Face({ src, radius, back = false, glare, finish, standalone = false }) {
  return (
    <div
      className={standalone ? "relative aspect-[7/4] w-full overflow-hidden bg-white" : "backface-hidden absolute inset-0 overflow-hidden bg-white"}
      style={{
        borderRadius: radius,
        transform: !standalone && back ? "rotateY(180deg)" : undefined,
        // A thin stack of offset shadows reads as the thickness of the card stock.
        boxShadow: "0 1px 0 rgba(0,0,0,0.10), 0 2px 0 rgba(0,0,0,0.07), 0 3px 1px rgba(0,0,0,0.05)",
      }}
    >
      <img src={src} alt={back ? "Back of the card" : "Front of the card"} className="size-full select-none" draggable={false} />
      {/* Paper grain and the sheen of the selected paper finish. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 mix-blend-multiply"
        style={{
          opacity: finish.grainOpacity,
          backgroundImage: "radial-gradient(rgba(0,0,0,0.9) 0.5px, transparent 0.6px)",
          backgroundSize: finish.grainSize,
        }}
      />
      {glare && <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: glare }} />}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ borderRadius: radius, boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.06)" }} />
    </div>
  )
}

export function PrintPreview({ engine, corner, onClose }) {
  const [images, setImages] = useState(null)
  const [failed, setFailed] = useState(false)
  const [flipped, setFlipped] = useState(false)
  const [size, setSize] = useState("fit")
  const [viewMode, setViewMode] = useState("3d")
  const [finishId, setFinishId] = useState("matte")

  const finish = PAPER_FINISHES.find((item) => item.id === finishId) || PAPER_FINISHES[0]

  useEffect(() => {
    let live = true
    Promise.all([engine.render("front"), engine.render("back")])
      .then(([front, back]) => { if (live) setImages({ front, back }) })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [engine])

  // Tilt follows the pointer; the highlight slides the opposite way, as light does on paper.
  const px = useMotionValue(0.5)
  const py = useMotionValue(0.5)
  const sx = useSpring(px, { stiffness: 160, damping: 20 })
  const sy = useSpring(py, { stiffness: 160, damping: 20 })
  const rotateY = useTransform(sx, [0, 1], [-16, 16])
  const rotateX = useTransform(sy, [0, 1], [12, -12])
  const gx = useTransform(sx, [0, 1], [85, 15])
  const gy = useTransform(sy, [0, 1], [80, 20])
  const glare = useMotionTemplate`radial-gradient(circle at ${gx}% ${gy}%, rgba(255,255,255,${finish.glareOpacity}), rgba(255,255,255,0) 55%)`
  const shadowX = useTransform(sx, [0, 1], [18, -18])

  const move = (event) => {
    const box = event.currentTarget.getBoundingClientRect()
    px.set((event.clientX - box.left) / box.width)
    py.set((event.clientY - box.top) / box.height)
  }
  const rest = () => { px.set(0.5); py.set(0.5) }

  const r = cornerRadius(corner)
  const radius = `${(r / CARD_W) * 100}% / ${(r / CARD_H) * 100}%`

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Print Preview</DialogTitle>
          <DialogDescription>
            Your card as it comes off the press, with the corners cut. Move the pointer over it to tilt it, or compare both sides side by side.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup type="single" variant="outline" size="sm" value={viewMode} onValueChange={(value) => value && setViewMode(value)}>
            <ToggleGroupItem value="3d" className="gap-1.5 px-3">
              <Orbit className="size-3.5" aria-hidden="true" />
              3D Card
            </ToggleGroupItem>
            <ToggleGroupItem value="both" className="gap-1.5 px-3">
              <Columns2 className="size-3.5" aria-hidden="true" />
              Both Sides
            </ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup type="single" variant="outline" size="sm" className="max-w-full overflow-x-auto" value={finishId} onValueChange={(value) => value && setFinishId(value)}>
            {PAPER_FINISHES.map((item) => (
              <ToggleGroupItem key={item.id} value={item.id} className="px-2.5 text-xs">
                {item.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <div
          className="relative flex min-h-80 items-center justify-center overflow-hidden rounded-xl bg-muted px-4 py-10 sm:min-h-96"
          style={{ perspective: 1400 }}
          onPointerMove={move}
          onPointerLeave={rest}
        >
          {failed && <p className="text-sm text-muted-foreground">The preview could not be drawn. Close this and try again.</p>}
          {!images && !failed && <Skeleton className="aspect-[7/4] w-full max-w-lg" />}
          {images && viewMode === "3d" && (
            <div className="relative w-full" style={{ maxWidth: size === "actual" ? ACTUAL_WIDTH : 520 }}>
              {/* The shadow the card throws on the table. */}
              <motion.div
                aria-hidden="true"
                className="absolute inset-x-6 -bottom-7 h-10 rounded-[50%] bg-black/30 blur-xl"
                style={{ x: shadowX }}
              />
              <motion.div className="relative aspect-[7/4] w-full" style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}>
                <motion.button
                  type="button"
                  aria-label={flipped ? "Showing the back. Flip to the front" : "Showing the front. Flip to the back"}
                  className="absolute inset-0 cursor-pointer outline-none"
                  style={{ transformStyle: "preserve-3d" }}
                  animate={{ rotateY: flipped ? 180 : 0 }}
                  transition={{ type: "spring", stiffness: 120, damping: 18 }}
                  onClick={() => setFlipped((value) => !value)}
                >
                  <Face src={images.front} radius={radius} glare={glare} finish={finish} />
                  <Face src={images.back} radius={radius} glare={glare} finish={finish} back />
                </motion.button>
              </motion.div>
            </div>
          )}
          {images && viewMode === "both" && (
            <div className="grid w-full gap-6 sm:grid-cols-2">
              <div className="flex flex-col items-center gap-2">
                <div className="w-full shadow-lg shadow-black/15" style={{ borderRadius: radius }}>
                  <Face src={images.front} radius={radius} glare={glare} finish={finish} standalone />
                </div>
                <span className="font-mono text-xs text-muted-foreground uppercase">Front</span>
              </div>
              <div className="flex flex-col items-center gap-2">
                <div className="w-full shadow-lg shadow-black/15" style={{ borderRadius: radius }}>
                  <Face src={images.back} radius={radius} glare={glare} finish={finish} back standalone />
                </div>
                <span className="font-mono text-xs text-muted-foreground uppercase">Back</span>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {viewMode === "3d" ? (
            <>
              <ToggleGroup type="single" variant="outline" size="sm" value={size} onValueChange={(value) => value && setSize(value)}>
                <ToggleGroupItem value="fit" className="px-3">Enlarged</ToggleGroupItem>
                <ToggleGroupItem value="actual" className="px-3">Actual Size</ToggleGroupItem>
              </ToggleGroup>
              <Button variant="outline" className="h-9 rounded-full px-4" onClick={() => setFlipped((value) => !value)}>
                <RefreshCw data-icon="inline-start" />
                {flipped ? "Show Front" : "Show Back"}
              </Button>
            </>
          ) : (
            <span className="text-xs text-muted-foreground">Showing both sides with {finish.label.toLowerCase()} finish.</span>
          )}
        </div>
        <p className="text-xs text-pretty text-muted-foreground">
          {viewMode === "3d" && size === "actual"
            ? "About 3.5 × 2 in on most screens. Screens differ, so hold a real card against it to be sure."
            : "Shown larger than life. Colours on paper come out slightly less bright than on a screen."}
        </p>
      </DialogContent>
    </Dialog>
  )
}
