import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { closureStatus } from "@/components/app/public/business-days"
import { useBizinfoText } from "@/i18n/use-bizinfo-text"
import { BsDateField } from "./bs-date-field"
import { MAX_CLOSURES, MAX_REASON, blankClosure, useNepalToday } from "./business-info"
import { StatusBadge } from "./status-badge"

/**
 * Holiday closures: ranges of days the business is closed whatever its weekly hours say.
 * Shown under the opening hours. `errors` is keyed by row index and holds a code.
 */
export function ClosuresEditor({ closures, errors = {}, onChange }) {
  const { t } = useBizinfoText()
  const today = useNepalToday()
  const full = closures.length >= MAX_CLOSURES
  const past = closures.filter((c) => closureStatus(c, today) === "ended")
  const setClosure = (index, patch) => onChange(closures.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  const remove = (index) => onChange(closures.filter((_, i) => i !== index))
  const add = () => { if (!full) onChange([...closures, blankClosure()]) }
  // Choosing the first day of a one-day closure fills in the last day too.
  const setFrom = (index, from) => {
    const current = closures[index]
    setClosure(index, { from, to: !current.to || (from && current.to < from) ? from : current.to })
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-sm font-medium">{t("closures.title")}</h3>
          <p className="text-sm text-pretty text-muted-foreground">{t("closures.help")}</p>
        </div>
        {past.length > 0 && (
          <Button
            type="button"
            variant="outline"
            className="h-9 shrink-0 self-start rounded-full px-4"
            onClick={() => onChange(closures.filter((c) => closureStatus(c, today) !== "ended"))}
          >
            <Trash2 data-icon="inline-start" />
            {t("closures.removePast", { count: past.length })}
          </Button>
        )}
      </div>

      {closures.length > 0 && (
        <ul className="flex flex-col gap-3">
          {closures.map((closure, index) => {
            const n = index + 1
            const error = errors[index]
            const base = `dp-closure-${index}`
            return (
              <li key={index} data-invalid={error ? true : undefined} className="flex flex-col gap-3 rounded-xl border p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{t("closure.heading", { n })}</span>
                    <StatusBadge status={closureStatus(closure, today)} />
                  </div>
                  <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0" onClick={() => remove(index)} aria-label={t("closure.removeAria", { n })}>
                    <Trash2 />
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <BsDateField
                    id={`${base}-from`}
                    label={t("closure.fromLabel")}
                    value={closure.from}
                    onChange={(from) => setFrom(index, from)}
                  />
                  <BsDateField
                    id={`${base}-to`}
                    label={t("closure.toLabel")}
                    value={closure.to}
                    min={closure.from}
                    onChange={(to) => setClosure(index, { to })}
                  />
                </div>
                <Field>
                  <FieldLabel htmlFor={`${base}-reason`}>{t("closure.reasonLabel")}</FieldLabel>
                  <Input
                    id={`${base}-reason`}
                    type="text"
                    className="h-10"
                    value={closure.reason}
                    onChange={(e) => setClosure(index, { reason: e.target.value })}
                    placeholder={t("closure.reasonPlaceholder")}
                    maxLength={MAX_REASON}
                  />
                </Field>
                {error && <FieldError>{t(error)}</FieldError>}
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" className="h-9 self-start rounded-full px-4" onClick={add} disabled={full}>
          <Plus data-icon="inline-start" />
          {t("closures.add")}
        </Button>
        <p className="text-xs text-muted-foreground">{t("closures.limit", { max: MAX_CLOSURES })}</p>
      </div>
    </div>
  )
}
