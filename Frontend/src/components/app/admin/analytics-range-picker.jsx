import { useState } from "react"
import { CalendarRange } from "lucide-react"
import { RangeTabs } from "@/components/app/analytics/range-tabs"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { FALLBACK_LIMITS, daysBetween, defaultCustom, formatSpan, presets, validateRange } from "./analytics-range"

/**
 * The From / To form inside the Custom popover. Mounted only while the popover is open, so
 * it always starts from the range on screen (or today and 30 days earlier).
 */
function CustomRangeForm({ selection, today, limits, onApply }) {
  const [draft, setDraft] = useState(() => (selection.kind === "custom" ? { from: selection.from, to: selection.to } : defaultCustom(today)))
  const errors = validateRange(draft, today, limits) || {}
  const valid = !errors.from && !errors.to
  const set = (key) => (event) => setDraft((prev) => ({ ...prev, [key]: event.target.value }))
  const minFrom = limits?.min_from || FALLBACK_LIMITS.min_from

  const submit = (event) => {
    event.preventDefault()
    if (valid) onApply(draft)
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Quick custom ranges">
        {presets(today).map((preset) => (
          <Button
            key={preset.key}
            type="button"
            variant={draft.from === preset.from && draft.to === preset.to ? "secondary" : "outline"}
            size="sm"
            className="rounded-full"
            onClick={() => onApply({ from: preset.from, to: preset.to })}
          >
            {preset.label}
          </Button>
        ))}
      </div>
      <FieldGroup className="gap-3">
        <div className="grid grid-cols-2 gap-2">
          <Field data-invalid={errors.from ? true : undefined}>
            <FieldLabel htmlFor="analytics-from">From</FieldLabel>
            <Input
              id="analytics-from" type="date" className="h-10 min-w-0" min={minFrom} max={draft.to && draft.to <= today ? draft.to : today}
              value={draft.from} onChange={set("from")} aria-invalid={errors.from ? true : undefined} aria-describedby={errors.from ? "analytics-from-error" : undefined}
            />
          </Field>
          <Field data-invalid={errors.to ? true : undefined}>
            <FieldLabel htmlFor="analytics-to">To</FieldLabel>
            <Input
              id="analytics-to" type="date" className="h-10 min-w-0" min={draft.from && draft.from >= minFrom ? draft.from : minFrom} max={today}
              value={draft.to} onChange={set("to")} aria-invalid={errors.to ? true : undefined} aria-describedby={errors.to ? "analytics-to-error" : undefined}
            />
          </Field>
        </div>
        {errors.from && <FieldError id="analytics-from-error">{errors.from}</FieldError>}
        {errors.to && <FieldError id="analytics-to-error">{errors.to}</FieldError>}
        {valid && (
          <p className="text-xs text-muted-foreground tabular-nums">
            {daysBetween(draft.from, draft.to)} {daysBetween(draft.from, draft.to) === 1 ? "day" : "days"} · Nepal time
          </p>
        )}
      </FieldGroup>
      <Button type="submit" className="rounded-full" disabled={!valid}>Apply</Button>
    </form>
  )
}

/**
 * The range control of the admin Analytics page: the 7 / 30 / 90 day tabs and a Custom
 * button that opens From and To dates with a few shortcuts. `selection` is
 * { kind: "range", range } or { kind: "custom", from, to }; `onChange` gets the next one.
 */
export function AnalyticsRangePicker({ selection, today, limits, onChange }) {
  const [open, setOpen] = useState(false)
  const custom = selection.kind === "custom"

  return (
    <div className="flex flex-wrap items-center gap-2">
      <RangeTabs value={custom ? "custom" : selection.range} onChange={(range) => onChange({ kind: "range", range })} />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant={custom ? "default" : "outline"} className="h-9 max-w-full rounded-full px-4" aria-pressed={custom}>
            <CalendarRange data-icon="inline-start" />
            <span className="truncate tabular-nums">{custom ? formatSpan(selection.from, selection.to) : "Custom"}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" collisionPadding={16} className="w-[min(22rem,calc(100vw-2rem))] gap-4 p-4 font-sans">
          <PopoverHeader>
            <PopoverTitle>Custom Date Range</PopoverTitle>
            <PopoverDescription className="sr-only">Pick the first and last day.</PopoverDescription>
          </PopoverHeader>
          <CustomRangeForm
            selection={selection}
            today={today}
            limits={limits}
            onApply={(pair) => {
              setOpen(false)
              onChange({ kind: "custom", ...pair })
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
