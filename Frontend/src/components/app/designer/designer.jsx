import { useCallback, useEffect, useState } from "react"
import {
  ArrowRight, ChevronDown, Download, Eye, Keyboard, Maximize2, Minimize2, Minus, Plus, Redo2, Undo2,
} from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Kbd } from "@/components/ui/kbd"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { SAFE } from "./constants"
import { DesignerEngine } from "./engine"
import { Inspector } from "./inspector"
import { Library } from "./library"
import { downloadDesignPrintFile } from "./print-file"
import { PrintPreview } from "./print-preview"
import { useSnapshot } from "./use-snapshot"

/*
 * The card editor: element library on the left, the card in the middle,
 * properties of the selection on the right.
 *
 * data: { profile, username, qr: { online, offline } } — what linked text and codes draw from.
 */

function download(url, name) {
  const link = document.createElement("a")
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
}

function Toolbar({ engine, snap, guides, onGuides, grid, onGrid, onOrder, ordering, expanded, onExpand }) {
  const [preview, setPreview] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [printing, setPrinting] = useState(false)
  // The same file an order sends to the printer: both sides, bleed and crop marks.
  const savePrintFile = async () => {
    if (printing) return
    setPrinting(true)
    const progress = toast.loading("Preparing the print file…")
    try {
      const front = await engine.renderPrint("front")
      const back = await engine.renderPrint("back")
      await downloadDesignPrintFile({ front, back, corner: snap.corner })
      toast.success("Print PDF downloaded: both sides, with 3 mm bleed and crop marks.", { id: progress })
    } catch (error) {
      toast.error(error?.message || "The print file could not be created.", { id: progress })
    } finally {
      setPrinting(false)
    }
  }
  const save = async (side) => {
    try {
      download(await engine.render(side), `qrcard-${side}.png`)
      toast.success(`${side === "front" ? "Front" : "Back"} downloaded at print size`)
    } catch {
      toast.error("The image could not be created.")
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
      <ToggleGroup type="single" variant="outline" value={snap.side} onValueChange={(side) => side && engine.setSide(side)}>
        <ToggleGroupItem value="front" className="px-3 sm:px-4">Front</ToggleGroupItem>
        <ToggleGroupItem value="back" className="px-3 sm:px-4">Back</ToggleGroupItem>
      </ToggleGroup>
      <div className="flex gap-1.5">
        <Button variant="outline" size="icon" aria-label="Undo" title="Undo" disabled={!snap.canUndo} onClick={() => engine.undo()}><Undo2 /></Button>
        <Button variant="outline" size="icon" aria-label="Redo" title="Redo" disabled={!snap.canRedo} onClick={() => engine.redo()}><Redo2 /></Button>
      </div>
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground sm:gap-2 sm:text-sm">
        <Switch checked={guides} onCheckedChange={onGuides} aria-label="Show safe area" />
        Safe Area
      </label>
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground sm:gap-2 sm:text-sm">
        <Switch checked={grid} onCheckedChange={onGrid} aria-label="Show alignment grid" />
        Grid
      </label>
      <div className="contents sm:ml-auto sm:flex sm:flex-wrap sm:items-center sm:gap-2">
        <Button
          variant="outline"
          size="icon"
          className="hidden sm:inline-flex"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts"
          onClick={() => setShortcutsOpen(true)}
        >
          <Keyboard />
        </Button>
        <Button variant="outline" className="h-8 rounded-full px-3 text-xs sm:h-9 sm:px-4 sm:text-sm" aria-pressed={expanded} onClick={onExpand}>
          {expanded ? <Minimize2 data-icon="inline-start" /> : <Maximize2 data-icon="inline-start" />}
          {expanded ? "Exit Full Screen" : "Full Screen"}
        </Button>
        <Button variant="outline" className="h-8 rounded-full px-3 text-xs sm:h-9 sm:px-4 sm:text-sm" onClick={() => setPreview(true)}>
          <Eye data-icon="inline-start" />
          Preview
        </Button>
        {preview && <PrintPreview engine={engine} corner={snap.corner} onClose={() => setPreview(false)} />}
        {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="h-8 rounded-full px-3 text-xs sm:h-9 sm:px-4 sm:text-sm">
              <Download data-icon="inline-start" />
              Download
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => save("front")}>Front as PNG</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => save("back")}>Back as PNG</DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={printing} onSelect={savePrintFile}>Download Print PDF</DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button className="h-8 rounded-full px-3 text-xs sm:h-9 sm:px-4 sm:text-sm" disabled={ordering} onClick={onOrder}>
          Order Prints
          <ArrowRight data-icon="inline-end" />
        </Button>
      </div>
      <p className={cn("basis-full text-xs text-pretty text-muted-foreground", expanded && "hidden sm:block")}>
        A 3 mm bleed is added automatically when you order or download the print file.
      </p>
    </div>
  )
}

const SHORTCUTS = [
  { keys: ["⌘", "Z"], label: "Undo last change" },
  { keys: ["⇧", "⌘", "Z"], label: "Redo change" },
  { keys: ["⌘", "D"], label: "Duplicate selected element" },
  { keys: ["⌘", "G"], label: "Group selected elements" },
  { keys: ["⇧", "⌘", "G"], label: "Ungroup selected group" },
  { keys: ["⌘", "A"], label: "Select all unlocked elements" },
  { keys: ["↑", "↓", "←", "→"], label: "Nudge selection by 1 px" },
  { keys: ["⇧", "Arrow"], label: "Nudge selection by 10 px" },
  { keys: ["Delete"], label: "Remove selected element" },
  { keys: ["Esc"], label: "Clear selection / finish typing" },
]

function ShortcutsDialog({ onClose }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Studio Keyboard Shortcuts</DialogTitle>
          <DialogDescription>
            Speed up alignment, grouping and precise positioning while designing your card.
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col divide-y rounded-xl border">
          {SHORTCUTS.map((item) => (
            <li key={item.label} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
              <span className="text-muted-foreground">{item.label}</span>
              <span className="flex shrink-0 items-center gap-1">
                {item.keys.map((key) => <Kbd key={key}>{key}</Kbd>)}
              </span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

/* The parts below read the editor's state, so they only render once the engine exists. */

function Top({ engine, guides, onGuides, grid, onGrid, onOrder, expanded, onExpand }) {
  const snap = useSnapshot(engine)
  const [ordering, setOrdering] = useState(false)
  const order = async () => {
    const codes = engine.codesUsed()
    if (!codes.online && !codes.offline) {
      toast.error("Add a QR code to at least one side before ordering. It is what makes the card work.")
      return
    }
    setOrdering(true)
    try {
      const [front, back] = await Promise.all([
        engine.render("front", { format: "jpeg", quality: 0.85, multiplier: 0.6 }),
        engine.render("back", { format: "jpeg", quality: 0.85, multiplier: 0.6 }),
      ])
      // What the printer receives: each side at full size with bleed, plus the design itself.
      const print = { front: await engine.renderPrint("front"), back: await engine.renderPrint("back") }
      onOrder({ front, back, codes, corner: snap.corner, print, doc: engine.document() })
    } catch {
      toast.error("The card could not be prepared for print.")
      setOrdering(false)
    }
  }
  return <Toolbar engine={engine} snap={snap} guides={guides} onGuides={onGuides} grid={grid} onGrid={onGrid} onOrder={order} ordering={ordering} expanded={expanded} onExpand={onExpand} />
}

function Overlays({ engine, guides, grid }) {
  const snap = useSnapshot(engine)
  if (!snap.ready) return <Skeleton className="absolute inset-0" />
  const gridStep = Math.max(12, Math.round(75 * snap.scale))
  const guideX = snap.guides.x !== null && snap.guides.x !== undefined ? snap.guides.x * snap.scale : null
  const guideY = snap.guides.y !== null && snap.guides.y !== undefined ? snap.guides.y * snap.scale : null
  return (
    <>
      {grid && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(14,165,233,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(14,165,233,0.16) 1px, transparent 1px)",
            backgroundSize: `${gridStep}px ${gridStep}px`,
          }}
        />
      )}
      {guides && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-sm border border-dashed border-sky-500/60"
          style={{ inset: SAFE * snap.scale }}
        />
      )}
      {guideX !== null && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 w-px",
            snap.guides.kindX === "center" ? "bg-pink-500" : snap.guides.kindX === "safe" ? "bg-sky-500" : "bg-emerald-500",
          )}
          style={{ left: guideX }}
        />
      )}
      {guideY !== null && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 h-px",
            snap.guides.kindY === "center" ? "bg-pink-500" : snap.guides.kindY === "safe" ? "bg-sky-500" : "bg-emerald-500",
          )}
          style={{ top: guideY }}
        />
      )}
    </>
  )
}

function Caption({ engine, expanded }) {
  const snap = useSnapshot(engine)
  const zoomPercent = Math.round((snap.userZoom || 1) * 100)
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
      <p className="min-w-0 flex-1 text-xs text-pretty text-muted-foreground">
        {snap.side === "front" ? "Front" : "Back"} · 3.5 × 2 in at 300 dpi
        <span className={cn(expanded && "hidden sm:inline")}>
          {" "}· Saved in this browser as you work. Keep text and codes inside the dashed line.
        </span>
      </p>
      <div className="flex shrink-0 items-center gap-1 rounded-full border bg-card px-1.5 py-0.5 shadow-2xs">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="rounded-full"
          aria-label="Zoom out"
          title="Zoom out"
          disabled={zoomPercent <= 75}
          onClick={() => engine.stepZoom(-0.15)}
        >
          <Minus className="size-3.5" />
        </Button>
        <button
          type="button"
          onClick={() => engine.resetZoom()}
          title="Reset zoom to fit"
          className="min-w-12 px-1.5 text-center font-mono text-xs tabular-nums text-muted-foreground transition-colors hover:text-foreground"
        >
          {zoomPercent}%
        </button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="rounded-full"
          aria-label="Zoom in"
          title="Zoom in"
          disabled={zoomPercent >= 175}
          onClick={() => engine.stepZoom(0.15)}
        >
          <Plus className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}

function LibraryPanel({ engine, available, accent }) {
  const snap = useSnapshot(engine)
  return <Library engine={engine} snap={snap} available={available} accent={accent} />
}

function InspectorPanel({ engine, available }) {
  const snap = useSnapshot(engine)
  return <Inspector engine={engine} snap={snap} available={available} />
}

export function Designer({ data, accent, onOrder }) {
  const [engine, setEngine] = useState(null)
  const [guides, setGuides] = useState(true)
  const [grid, setGrid] = useState(false)
  // Full screen: the editor covers the page, like a dedicated design tool. Only class names change,
  // so the canvas stays mounted and nothing is lost when switching.
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (!expanded) return undefined
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => { document.body.style.overflow = previous }
  }, [expanded])
  const available = { online: !!data.qr?.online, offline: !!data.qr?.offline }

  // Runs when the canvas holder mounts: start the editor. The holder never moves in the tree.
  const attach = useCallback((host) => {
    if (!host) return undefined
    const created = new DesignerEngine(host, data)
    created.onMessage = (text) => toast.error(text)
    created.start(accent).catch(() => { if (!created.dead) toast.error("The editor could not open your design.") })
    setEngine(created)
    return () => {
      created.destroy()
      setEngine(null)
    }
  }, [data, accent])

  // Keep the card fitted to the width of the area it sits in.
  const measure = useCallback((frame) => {
    if (!frame || !engine) return undefined
    const fit = () => {
      const styles = window.getComputedStyle(frame)
      const padX = (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0)
      const padY = (parseFloat(styles.paddingTop) || 0) + (parseFloat(styles.paddingBottom) || 0)
      // In full screen on a wide window the card may grow, limited by the height left for it.
      const roomy = expanded && window.innerWidth >= 1024
      engine.fit(frame.clientWidth - padX, roomy ? frame.clientHeight - padY : undefined, roomy ? 1.6 : 1)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [engine, expanded])

  const side = "h-auto min-w-0 overflow-visible rounded-none bg-card py-5 shadow-none ring-0 [--card-spacing:--spacing(5)] lg:h-full lg:min-h-0 lg:overflow-y-auto"

  return (
    <div
      className={cn(
        "grid",
        expanded
          ? "fixed inset-0 z-40 h-dvh w-full auto-rows-max grid-cols-1 content-start overflow-x-hidden overflow-y-auto overscroll-contain bg-background lg:grid-cols-[18rem_minmax(0,1fr)_19rem] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden"
          : "items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_18rem]",
      )}
    >
      <Card className={expanded ? cn(side, "order-2 border-t lg:order-1 lg:border-t-0 lg:border-r") : cn(PANEL, "order-2 min-w-0 lg:sticky lg:top-20 lg:order-1")}>
        <CardContent>
          {engine ? <LibraryPanel engine={engine} available={available} accent={accent} /> : <Skeleton className="h-80" />}
        </CardContent>
      </Card>

      <div
        className={cn(
          "order-1 flex min-w-0 flex-col gap-3 sm:gap-4 lg:order-2",
          expanded && "border-b bg-background/95 p-3 backdrop-blur-md sm:p-4 lg:h-full lg:min-h-0 lg:border-b-0 lg:bg-transparent lg:backdrop-blur-none [@media(min-height:640px)]:sticky [@media(min-height:640px)]:top-0 [@media(min-height:640px)]:z-20",
        )}
      >
        {engine
          ? <Top engine={engine} guides={guides} onGuides={setGuides} grid={grid} onGrid={setGrid} onOrder={onOrder} expanded={expanded} onExpand={() => setExpanded((value) => !value)} />
          : <Skeleton className="h-9 w-72 rounded-full" />}
        <div
          ref={measure}
          className={cn(
            "bg-dots overflow-auto rounded-2xl bg-muted/50 p-3 ring-1 ring-foreground/8 sm:p-8",
            expanded && "lg:flex lg:min-h-0 lg:flex-1 lg:items-center lg:justify-center",
          )}
        >
          <div className="relative mx-auto w-fit">
            {/* The canvas inside is created and sized by the engine. */}
            <div ref={attach} className="overflow-hidden leading-[0] shadow-xl shadow-black/15 ring-1 ring-black/10" />
            {engine && <Overlays engine={engine} guides={guides} grid={grid} />}
          </div>
        </div>
        {engine && <Caption engine={engine} expanded={expanded} />}
      </div>

      <Card className={expanded ? cn(side, "order-3 border-t lg:border-t-0 lg:border-l") : cn(PANEL, "order-3 min-w-0 lg:col-span-2 xl:sticky xl:top-20 xl:col-span-1")}>
        <CardContent>
          {engine ? <InspectorPanel engine={engine} available={available} /> : <Skeleton className="h-64" />}
        </CardContent>
      </Card>
    </div>
  )
}
