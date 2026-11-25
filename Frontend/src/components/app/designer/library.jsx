import { useEffect, useRef, useState } from "react"
import {
  ArrowDown, ArrowUp, Circle, Eye, EyeOff, Heading, ImagePlus, Link2, Lock, LockOpen, Minus, QrCode, Shapes, Square, SquareRoundCorner, Triangle, Type,
} from "lucide-react"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { BINDINGS, SWATCHES } from "./constants"
import { Group } from "./controls"
import { DESIGN_IMAGE_FILE } from "./engine"
import { TEMPLATES } from "./templates"

/* The left-hand panel: starter templates, things to add, and the layer list. */

const ACCENTS = SWATCHES.filter((color) => !["#ffffff", "#f4f1ea", "#6b7280"].includes(color))

function AddButton({ icon: Icon, children, ...props }) {
  return (
    <Button type="button" variant="outline" className="h-9 justify-start" {...props}>
      <Icon data-icon="inline-start" />
      {children}
    </Button>
  )
}

function TemplateTile({ engine, template, accent, onPick }) {
  const [image, setImage] = useState(null)
  useEffect(() => {
    let live = true
    engine.thumb(template.id, accent).then((url) => { if (live) setImage({ url, accent }) }).catch(() => {})
    return () => { live = false }
  }, [engine, template.id, accent])
  return (
    <button
      type="button"
      onClick={() => onPick(template)}
      className="group flex flex-col gap-1.5 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="block aspect-[7/4] w-full overflow-hidden rounded-lg ring-1 ring-foreground/10 transition-shadow group-hover:ring-2 group-hover:ring-primary">
        {image ? <img src={image.url} alt="" className="size-full object-cover" /> : <Skeleton className="size-full rounded-none" />}
      </span>
      <span className="text-xs font-medium">{template.name}</span>
    </button>
  )
}

function Templates({ engine, startAccent }) {
  const [accent, setAccent] = useState(startAccent)
  const [pending, setPending] = useState(null)
  return (
    <div className="flex flex-col gap-4">
      <Group title="Accent">
        <div className="flex flex-wrap gap-1.5">
          {ACCENTS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`Template accent ${color}`}
              aria-pressed={accent === color}
              onClick={() => setAccent(color)}
              className={cn(
                "size-6 rounded-full ring-1 ring-foreground/15 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                accent === color && "ring-2 ring-foreground ring-offset-2 ring-offset-card",
              )}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
      </Group>
      <div className="grid grid-cols-2 gap-3">
        {TEMPLATES.map((template) => (
          <TemplateTile key={template.id} engine={engine} template={template} accent={accent} onPick={setPending} />
        ))}
      </div>
      <p className="text-xs text-pretty text-muted-foreground">
        A template is a starting point. Every element on it can be moved, restyled or removed.
      </p>

      <AlertDialog open={!!pending} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start From {pending?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This replaces what is on both sides of your card. You can bring your current design back with Undo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep My Design</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (pending) engine.applyTemplate(pending?.id, accent); setPending(null) }}>
              Use Template
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function Elements({ engine, available }) {
  const file = useRef(null)
  return (
    <div className="flex flex-col gap-5">
      <Group title="Text">
        <div className="grid gap-2">
          <AddButton icon={Heading} onClick={() => engine.addText("heading")}>Heading</AddButton>
          <AddButton icon={Type} onClick={() => engine.addText("subheading")}>Subheading</AddButton>
          <AddButton icon={Type} onClick={() => engine.addText("body")}>Body Text</AddButton>
        </div>
      </Group>
      <Group title="From Your Profile">
        <div className="flex flex-wrap gap-1.5">
          {BINDINGS.map((item) => (
            <Button key={item.value} type="button" variant="outline" size="sm" className="rounded-full" onClick={() => engine.addLinked(item.value)}>
              <Link2 data-icon="inline-start" />
              {item.label}
            </Button>
          ))}
        </div>
        <p className="text-xs text-pretty text-muted-foreground">These follow your profile, so the card updates when your details do.</p>
      </Group>
      <Group title="QR Codes">
        <div className="grid grid-cols-2 gap-2">
          <AddButton icon={QrCode} disabled={!available.online} onClick={() => engine.addCode("online")}>Online</AddButton>
          <AddButton icon={QrCode} disabled={!available.offline} onClick={() => engine.addCode("offline")}>vCard</AddButton>
        </div>
        {(!available.online || !available.offline) && (
          <p className="text-xs text-pretty text-muted-foreground">A code that is greyed out has not been generated yet. Do that on the QR Codes page.</p>
        )}
      </Group>
      <Group title="Shapes">
        <div className="grid grid-cols-5 gap-2">
          {[
            ["rect", Square, "Rectangle"], ["rounded", SquareRoundCorner, "Rounded Rectangle"], ["circle", Circle, "Circle"],
            ["triangle", Triangle, "Triangle"], ["line", Minus, "Line"],
          ].map(([kind, Icon, label]) => (
            <Button key={kind} type="button" variant="outline" size="icon" className="w-full" aria-label={`Add ${label}`} title={label} onClick={() => engine.addShape(kind)}>
              <Icon />
            </Button>
          ))}
        </div>
      </Group>
      <Group title="Images">
        <AddButton icon={ImagePlus} onClick={() => file.current?.click()}>Upload Logo or Image</AddButton>
        <input
          ref={file}
          type="file"
          accept={DESIGN_IMAGE_FILE.rule.accept}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const picked = event.target.files?.[0]
            if (picked) engine.addImageFile(picked)
            event.target.value = ""
          }}
        />
        <p className="text-xs text-pretty text-muted-foreground">PNG, JPG, SVG or WebP. Large images are scaled down to keep the design light.</p>
      </Group>
    </div>
  )
}

const LAYER_ICON = { text: Type, qr: QrCode, image: ImagePlus, shape: Shapes, line: Minus, group: Shapes }

function Layers({ engine, snap }) {
  if (!snap.layers.length) {
    return <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">This side is empty. Add something from Elements.</p>
  }
  return (
    <ul className="flex flex-col gap-1">
      {snap.layers.map((layer, index) => {
        const Icon = LAYER_ICON[layer.kind] || Shapes
        const isFirst = index === 0
        const isLast = index === snap.layers.length - 1
        return (
          <li
            key={layer.id}
            className={cn(
              "group flex items-center gap-0.5 rounded-lg pr-1 transition-colors",
              layer.selected ? "bg-muted" : "hover:bg-muted/60",
              !layer.visible && "opacity-55",
            )}
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => engine.select(layer.id)}
            >
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{layer.name}</span>
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
              disabled={isFirst}
              aria-label={`Move ${layer.name} up`}
              title="Move layer up"
              onClick={() => engine.moveLayer(layer.id, "up")}
            >
              <ArrowUp className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
              disabled={isLast}
              aria-label={`Move ${layer.name} down`}
              title="Move layer down"
              onClick={() => engine.moveLayer(layer.id, "down")}
            >
              <ArrowDown className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
              title={layer.visible ? "Hide layer" : "Show layer"}
              onClick={() => engine.toggleVisible(layer.id)}
            >
              {layer.visible ? <Eye className="size-3.5 opacity-45 group-hover:opacity-90" /> : <EyeOff className="size-3.5 text-muted-foreground" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
              title={layer.locked ? "Unlock layer" : "Lock layer"}
              onClick={() => engine.toggleLock(layer.id)}
            >
              {layer.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5 opacity-40 group-hover:opacity-90" />}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}

export function Library({ engine, snap, available, accent }) {
  return (
    <Tabs defaultValue="elements" className="gap-4">
      <TabsList className="w-full">
        <TabsTrigger value="templates">Templates</TabsTrigger>
        <TabsTrigger value="elements">Elements</TabsTrigger>
        <TabsTrigger value="layers">Layers</TabsTrigger>
      </TabsList>
      <TabsContent value="templates"><Templates engine={engine} startAccent={accent} /></TabsContent>
      <TabsContent value="elements"><Elements engine={engine} available={available} /></TabsContent>
      <TabsContent value="layers"><Layers engine={engine} snap={snap} /></TabsContent>
    </Tabs>
  )
}
