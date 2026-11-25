import {
  AlignCenter, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart,
  AlignHorizontalSpaceBetween, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart, AlignVerticalSpaceBetween, ArrowDown, ArrowLeftRight, ArrowUp,
  Bold, BringToFront, Copy, Group as GroupIcon, Italic, Languages, Link2, Lock, LockOpen, MousePointerClick,
  SendToBack, Trash2, TriangleAlert, Underline, Ungroup, Unlink,
} from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { bindingLabel, CORNERS, DEVANAGARI_FONT, FONTS, hasDevanagari, isDevanagariFont, PALETTES, QR_MIN } from "./constants"
import { ColorPicker, Group, NumberBox, Range, Row } from "./controls"

/* The right-hand panel: properties of whatever is selected on the card. */

const WEIGHTS = [
  { value: "400", label: "Regular" },
  { value: "500", label: "Medium" },
  { value: "600", label: "Semibold" },
  { value: "700", label: "Bold" },
]

function IconButton({ label, onClick, disabled, children }) {
  return (
    <Button type="button" variant="outline" size="icon-sm" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </Button>
  )
}

function Arrange({ engine, single = true, count = 1 }) {
  return (
    <Group title="Arrange">
      <Row label="Align">
        <IconButton label="Align Left" onClick={() => engine.align("left")}><AlignHorizontalJustifyStart /></IconButton>
        <IconButton label="Center Horizontally" onClick={() => engine.align("center")}><AlignHorizontalJustifyCenter /></IconButton>
        <IconButton label="Align Right" onClick={() => engine.align("right")}><AlignHorizontalJustifyEnd /></IconButton>
      </Row>
      <Row label="">
        <IconButton label="Align Top" onClick={() => engine.align("top")}><AlignVerticalJustifyStart /></IconButton>
        <IconButton label="Center Vertically" onClick={() => engine.align("middle")}><AlignVerticalJustifyCenter /></IconButton>
        <IconButton label="Align Bottom" onClick={() => engine.align("bottom")}><AlignVerticalJustifyEnd /></IconButton>
      </Row>
      {count >= 3 && (
        <Row label="Distribute">
          <IconButton label="Distribute Horizontally" onClick={() => engine.distribute("horizontal")}><AlignHorizontalSpaceBetween /></IconButton>
          <IconButton label="Distribute Vertically" onClick={() => engine.distribute("vertical")}><AlignVerticalSpaceBetween /></IconButton>
        </Row>
      )}
      {single && (
        <Row label="Layer">
          <IconButton label="Bring to Front" onClick={() => engine.order("front")}><BringToFront /></IconButton>
          <IconButton label="Bring Forward" onClick={() => engine.order("forward")}><ArrowUp /></IconButton>
          <IconButton label="Send Backward" onClick={() => engine.order("backward")}><ArrowDown /></IconButton>
          <IconButton label="Send to Back" onClick={() => engine.order("back")}><SendToBack /></IconButton>
        </Row>
      )}
    </Group>
  )
}

function TextProps({ engine, s }) {
  return (
    <>
      {s.bind && (
        <Alert>
          <Link2 aria-hidden="true" />
          <AlertTitle>Linked to Your {bindingLabel(s.bind)}</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            This text follows your profile, so it stays right when your details change. Unlink it to type something else.
            <Button variant="outline" size="sm" onClick={() => engine.unlink()}>
              <Unlink data-icon="inline-start" />
              Unlink
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <Group title="Type">
        <Select value={s.fontFamily} onValueChange={(fontFamily) => engine.update({ fontFamily })}>
          <SelectTrigger className="w-full" aria-label="Font"><SelectValue placeholder="Font" /></SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {FONTS.map((font) => (
                <SelectItem key={font.value} value={font.value}>
                  <span style={{ fontFamily: `"${font.value}"` }}>{font.label}</span>
                  {font.devanagari && <span lang="ne" className="text-xs text-muted-foreground" style={{ fontFamily: `"${font.value}"` }}>नेपाली</span>}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {hasDevanagari(s.text) && !isDevanagariFont(s.fontFamily) && (
          <Alert>
            <Languages aria-hidden="true" />
            <AlertDescription className="flex flex-col items-start gap-2">
              This font has no Nepali letters, so a substitute is used.
              <Button type="button" variant="outline" size="sm" onClick={() => engine.update({ fontFamily: DEVANAGARI_FONT })}>
                Use a Nepali Font
              </Button>
            </AlertDescription>
          </Alert>
        )}
        <Row label="Size">
          <NumberBox label="Font size" value={s.fontSize} min={8} max={400} onCommit={(fontSize) => engine.update({ fontSize })} />
        </Row>
        <Row label="Weight">
          <Select value={String(WEIGHTS.some((w) => Number(w.value) === s.fontWeight) ? s.fontWeight : 400)} onValueChange={(weight) => engine.update({ fontWeight: Number(weight) })}>
            <SelectTrigger className="w-32" aria-label="Font weight"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {WEIGHTS.map((weight) => <SelectItem key={weight.value} value={weight.value}>{weight.label}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Row>
        <Row label="Style">
          <Toggle size="sm" variant="outline" aria-label="Bold" pressed={s.fontWeight >= 600} onPressedChange={(on) => engine.update({ fontWeight: on ? 700 : 400 })}><Bold /></Toggle>
          <Toggle size="sm" variant="outline" aria-label="Italic" pressed={s.italic} onPressedChange={(italic) => engine.update({ italic })}><Italic /></Toggle>
          <Toggle size="sm" variant="outline" aria-label="Underline" pressed={s.underline} onPressedChange={(underline) => engine.update({ underline })}><Underline /></Toggle>
        </Row>
        <Row label="Align">
          <ToggleGroup type="single" size="sm" variant="outline" value={s.textAlign} onValueChange={(textAlign) => textAlign && engine.update({ textAlign })}>
            <ToggleGroupItem value="left" aria-label="Align text left"><AlignLeft /></ToggleGroupItem>
            <ToggleGroupItem value="center" aria-label="Center text"><AlignCenter /></ToggleGroupItem>
            <ToggleGroupItem value="right" aria-label="Align text right"><AlignRight /></ToggleGroupItem>
          </ToggleGroup>
        </Row>
        <Row label="Case">
          <div className="flex items-center gap-1">
            <Button type="button" variant="outline" size="xs" className="h-7 px-2 font-mono text-xs" title="UPPERCASE" onClick={() => engine.transformTextCase("upper")}>AA</Button>
            <Button type="button" variant="outline" size="xs" className="h-7 px-2 font-mono text-xs" title="Title Case" onClick={() => engine.transformTextCase("title")}>Aa</Button>
            <Button type="button" variant="outline" size="xs" className="h-7 px-2 font-mono text-xs" title="lowercase" onClick={() => engine.transformTextCase("lower")}>aa</Button>
          </div>
        </Row>
        <Range
          label="Letter Spacing" value={s.charSpacing} min={-50} max={600} step={10}
          onLive={(charSpacing) => engine.update({ charSpacing }, { live: true })}
          onCommit={(charSpacing) => engine.update({ charSpacing })}
        />
        <Range
          label="Line Height" value={Number(s.lineHeight.toFixed(2))} min={0.8} max={2.4} step={0.05} format={(v) => v.toFixed(2)}
          onLive={(lineHeight) => engine.update({ lineHeight }, { live: true })}
          onCommit={(lineHeight) => engine.update({ lineHeight })}
        />
      </Group>
      <Separator />
      <Group title="Colour">
        <ColorPicker label="Text colour" value={s.fill} onChange={(fill) => engine.update({ fill })} onLive={(fill) => engine.update({ fill }, { live: true })} />
      </Group>
    </>
  )
}

function ShapeProps({ engine, s }) {
  return (
    <>
      <Group title="Fill">
        <ColorPicker label="Fill colour" value={s.fill} onChange={(fill) => engine.update({ fill })} onLive={(fill) => engine.update({ fill }, { live: true })} />
      </Group>
      <Separator />
      <Group title="Outline">
        <Row label="Width">
          <NumberBox label="Outline width" value={s.strokeWidth} min={0} max={60} onCommit={(strokeWidth) => engine.update({ strokeWidth })} />
        </Row>
        {s.strokeWidth > 0 && (
          <ColorPicker label="Outline colour" value={s.stroke} onChange={(stroke) => engine.update({ stroke })} onLive={(stroke) => engine.update({ stroke }, { live: true })} />
        )}
        {s.radius !== null && (
          <Range
            label="Corner Radius" value={s.radius} min={0} max={150}
            onLive={(radius) => engine.update({ radius }, { live: true })}
            onCommit={(radius) => engine.update({ radius })}
          />
        )}
      </Group>
    </>
  )
}

function LineProps({ engine, s }) {
  return (
    <Group title="Line">
      <Row label="Thickness">
        <NumberBox label="Line thickness" value={s.strokeWidth} min={1} max={60} onCommit={(strokeWidth) => engine.update({ strokeWidth })} />
      </Row>
      <ColorPicker label="Line colour" value={s.stroke} onChange={(stroke) => engine.update({ stroke })} onLive={(stroke) => engine.update({ stroke }, { live: true })} />
    </Group>
  )
}

function CodeProps({ engine, s, available }) {
  return (
    <>
      <Group title="Which Code">
        <ToggleGroup type="single" variant="outline" className="w-full" value={s.qr} onValueChange={(code) => code && engine.setCode(code)}>
          <ToggleGroupItem value="online" className="flex-1" disabled={!available.online}>Online</ToggleGroupItem>
          <ToggleGroupItem value="offline" className="flex-1" disabled={!available.offline}>vCard</ToggleGroupItem>
        </ToggleGroup>
        <p className="text-xs text-pretty text-muted-foreground">
          {s.qr === "offline"
            ? "Saves your contact straight to the phone, with no internet. Regenerate it after you edit your profile."
            : "Opens your live profile, so the printed card stays current. Scans are counted."}
        </p>
      </Group>
      <Group title="Size">
        <Row label="Width">
          <NumberBox label="Code width" value={s.width} min={QR_MIN} max={600} onCommit={(size) => engine.setSize(size)} />
        </Row>
        <p className="text-xs text-pretty text-muted-foreground">
          {(s.width / 300).toFixed(2)} in on the printed card. A code cannot go below {(QR_MIN / 300).toFixed(1)} in, be rotated or
          stretched, so it always scans. Keep it on a light, plain area.
        </p>
      </Group>
    </>
  )
}

export function Inspector({ engine, snap, available }) {
  const s = snap.selection

  if (!s) {
    return (
      <div className="flex flex-col gap-5">
        <Group title="Color Palette">
          <div className="grid grid-cols-2 gap-2">
            {PALETTES.map((palette) => (
              <button
                key={palette.id}
                type="button"
                onClick={() => {
                  engine.applyPalette(palette)
                  toast.success(`Applied ${palette.name} palette`)
                }}
                className="flex items-center gap-2 rounded-lg border bg-background px-2.5 py-2 text-left text-xs font-medium transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring outline-none"
              >
                <span className="flex shrink-0 -space-x-1">
                  <span className="size-3.5 rounded-full ring-1 ring-foreground/15" style={{ backgroundColor: palette.background }} />
                  <span className="size-3.5 rounded-full ring-1 ring-foreground/15" style={{ backgroundColor: palette.ink }} />
                  <span className="size-3.5 rounded-full ring-1 ring-foreground/15" style={{ backgroundColor: palette.accent }} />
                </span>
                <span className="truncate">{palette.name}</span>
              </button>
            ))}
          </div>
          <p className="text-xs text-pretty text-muted-foreground">
            Recolors this side’s background, text hierarchy and accent shapes together.
          </p>
        </Group>
        <Separator />
        <Group title="Card Background">
          <ColorPicker
            label="Background colour" value={snap.background}
            onChange={(color) => engine.setBackground(color)}
            onLive={(color) => engine.setBackground(color, { live: true })}
          />
        </Group>
        <Separator />
        <Group title="Card Corners">
          <ToggleGroup type="single" variant="outline" size="sm" className="w-full" value={snap.corner} onValueChange={(corner) => corner && engine.setCorner(corner)}>
            {CORNERS.map((corner) => (
              <ToggleGroupItem key={corner.value} value={corner.value} className="flex-1">{corner.label}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p className="text-xs text-pretty text-muted-foreground">
            How the printer cuts the corners. Downloaded images stay rectangular; the cut is made at the press.
          </p>
        </Group>
        <Separator />
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center">
          <MousePointerClick className="size-5 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-pretty text-muted-foreground">
            Select anything on the card to change it. Double-click text to type.
          </p>
        </div>
        {snap.outside > 0 && (
          <Alert>
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>Close to the Edge</AlertTitle>
            <AlertDescription>
              {snap.outside === 1 ? "One text or code element sits" : `${snap.outside} text or code elements sit`} outside the dashed
              safe area on this side and may be trimmed when the card is cut.
            </AlertDescription>
          </Alert>
        )}
      </div>
    )
  }

  if (s.kind === "many") {
    return (
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{s.count} elements selected.</p>
        <Button variant="outline" onClick={() => engine.group()}>
          <GroupIcon data-icon="inline-start" />
          Group
        </Button>
        <p className="-mt-3 text-xs text-pretty text-muted-foreground">
          Grouped elements move, resize and rotate as one.{s.hasCode ? " QR codes are left out of groups so they always scan." : ""}
        </p>
        <Arrange engine={engine} single={false} count={s.count} />
        <Button variant="destructive" onClick={() => engine.remove()}>
          <Trash2 data-icon="inline-start" />
          Delete Selected
        </Button>
      </div>
    )
  }

  const otherSideLabel = snap.side === "front" ? "Back" : "Front"

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">{s.name}</span>
          {s.locked && <Badge variant="outline">Locked</Badge>}
        </div>
        <div className="flex shrink-0 gap-1.5">
          <IconButton
            label={`Copy to ${otherSideLabel}`}
            onClick={async () => {
              const target = await engine.copyToOtherSide()
              if (target) toast.success(`Copied to ${target === "back" ? "Back" : "Front"} side`)
            }}
          >
            <ArrowLeftRight />
          </IconButton>
          <IconButton label="Duplicate" onClick={() => engine.duplicate()}><Copy /></IconButton>
          <IconButton label={s.locked ? "Unlock" : "Lock"} onClick={() => engine.toggleLock()}>{s.locked ? <LockOpen /> : <Lock />}</IconButton>
          <IconButton label="Delete" onClick={() => engine.remove()}><Trash2 /></IconButton>
        </div>
      </div>

      {s.kind === "group" && (
        <Group title="Group">
          <Button variant="outline" onClick={() => engine.ungroup()}>
            <Ungroup data-icon="inline-start" />
            Ungroup
          </Button>
          <p className="text-xs text-pretty text-muted-foreground">Ungroup to edit, restyle or relink one element on its own.</p>
        </Group>
      )}
      {s.kind === "text" && <TextProps engine={engine} s={s} />}
      {s.kind === "shape" && <ShapeProps engine={engine} s={s} />}
      {s.kind === "line" && <LineProps engine={engine} s={s} />}
      {s.kind === "qr" && <CodeProps engine={engine} s={s} available={available} />}

      {s.kind !== "qr" && (
        <>
          <Separator />
          <Group title="Appearance">
            <Range
              label="Opacity" value={Math.round(s.opacity * 100)} min={10} max={100} step={5} format={(v) => `${v}%`}
              onLive={(v) => engine.update({ opacity: v / 100 }, { live: true })}
              onCommit={(v) => engine.update({ opacity: v / 100 })}
            />
          </Group>
        </>
      )}

      <Separator />
      <Arrange engine={engine} />

      <Group title="Position">
        <Row label="X / Y">
          <NumberBox label="Left" value={s.left} onCommit={(left) => engine.update({ left })} />
          <NumberBox label="Top" value={s.top} onCommit={(top) => engine.update({ top })} />
        </Row>
        {s.kind !== "qr" && s.kind !== "text" && (
          <Row label="Rotate">
            <NumberBox label="Rotation in degrees" value={s.angle} min={-360} max={360} onCommit={(angle) => engine.update({ angle })} />
          </Row>
        )}
        <p className="text-xs text-muted-foreground">
          {s.width} × {s.height} px at print size ({(s.width / 300).toFixed(2)} × {(s.height / 300).toFixed(2)} in).
        </p>
      </Group>
    </div>
  )
}
