import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import { cn } from "@/lib/utils"
import { SWATCHES } from "./constants"

/* Small form controls shared by the editor's panels. */

export function Group({ title, children, className }) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      <h3 className="font-sans text-xs font-medium tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

export function Row({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="shrink-0 text-sm text-muted-foreground">{label}</span>
      <div className="flex min-w-0 items-center justify-end gap-1.5">{children}</div>
    </div>
  )
}

/** A number box that applies its value on Enter or when focus leaves. */
export function NumberBox({ value, onCommit, min, max, label, className }) {
  const [draft, setDraft] = useState(null)
  const apply = () => {
    if (draft === null) return
    const number = Number(draft)
    if (draft !== "" && Number.isFinite(number)) onCommit(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number)))
    setDraft(null)
  }
  return (
    <Input
      type="number"
      inputMode="numeric"
      aria-label={label}
      className={cn("h-8 w-20 text-right tabular-nums", className)}
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={apply}
      onKeyDown={(event) => { if (event.key === "Enter") { apply(); event.currentTarget.blur() } }}
    />
  )
}

/** Swatches plus a free colour picker. The colour is the user's own choice, hence inline styles. */
export function ColorPicker({ value, onChange, onLive, label, allowNone = false }) {
  const current = typeof value === "string" ? value.toLowerCase() : ""
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {SWATCHES.map((color) => (
          <button
            key={color}
            type="button"
            aria-label={`${label} ${color}`}
            aria-pressed={current === color}
            onClick={() => onChange(color)}
            className={cn(
              "size-6 rounded-full ring-1 ring-foreground/15 transition-transform outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring",
              current === color && "ring-2 ring-foreground ring-offset-2 ring-offset-card",
            )}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <label className="relative flex h-8 flex-1 cursor-pointer items-center gap-2 rounded-lg border bg-background px-2 text-sm">
          <span className="size-4 shrink-0 rounded-full ring-1 ring-foreground/15" style={{ backgroundColor: current || "transparent" }} />
          <span className="font-mono text-xs uppercase text-muted-foreground">{current || "None"}</span>
          <input
            type="color"
            aria-label={`${label}, custom colour`}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            value={/^#[0-9a-f]{6}$/.test(current) ? current : "#000000"}
            onInput={(event) => (onLive || onChange)(event.target.value)}
            onChange={(event) => onChange(event.target.value)}
          />
        </label>
        {allowNone && (
          <button type="button" className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => onChange(null)}>
            None
          </button>
        )}
      </div>
    </div>
  )
}

/** A slider that previews while dragging and records one undo step on release. */
export function Range({ label, value, min, max, step = 1, format = (v) => v, onLive, onCommit }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">{format(value)}</span>
      </div>
      <Slider
        aria-label={label}
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={([next]) => onLive(next)}
        onValueCommit={([next]) => onCommit(next)}
      />
    </div>
  )
}
