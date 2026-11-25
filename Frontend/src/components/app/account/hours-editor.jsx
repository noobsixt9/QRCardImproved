import { Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { useProfileText } from "@/i18n/use-profile-text"
import { ClosuresEditor } from "./closures-editor"
import { DAY_KEYS } from "./profile-extras"

/**
 * Opening hours for the seven days, Sunday first. `errors` is keyed by day number.
 * With `onClosuresChange` the holiday closures are edited beneath the hours
 * (`closures`, and `closureErrors` keyed by row). `bare` leaves out the title and help
 * text, for the hours of a single branch.
 */
export function HoursEditor({ hours, errors = {}, onChange, bare = false, closures, closureErrors, onClosuresChange }) {
  const { t } = useProfileText()
  const setDay = (day, patch) => onChange(hours.map((h) => (h.day === day ? { ...h, ...patch } : h)))
  const copyFirst = () => {
    const first = hours[0]
    if (!first) return
    onChange(hours.map((h) => ({ ...h, closed: first.closed, open: first.open, close: first.close })))
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {!bare && (
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="text-sm font-medium">{t("hours.title")}</h3>
            <p className="text-sm text-pretty text-muted-foreground">{t("hours.help")}</p>
          </div>
        )}
        <Button type="button" variant="outline" className="h-9 shrink-0 self-start rounded-full px-4" onClick={copyFirst}>
          <Copy data-icon="inline-start" />
          {t("hours.copyAll")}
        </Button>
      </div>

      <div className="flex flex-col divide-y rounded-xl border">
        {hours.map((h) => {
          const name = t(DAY_KEYS[h.day])
          const error = errors[h.day]
          return (
            <div key={h.day} role="group" aria-label={name} data-invalid={error ? true : undefined} className="flex flex-col gap-2 px-3 py-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="flex items-center justify-between gap-3 sm:w-52 sm:shrink-0">
                  <span className="text-sm font-medium">{name}</span>
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    {t("hours.closed")}
                    <Switch
                      checked={h.closed}
                      onCheckedChange={(closed) => setDay(h.day, { closed })}
                      aria-label={t("hours.closedAria", { day: name })}
                    />
                  </label>
                </div>
                {!h.closed && (
                  <div className="grid min-w-0 grid-cols-2 gap-2 sm:flex-1">
                    <Input
                      type="time"
                      className="h-10 min-w-0"
                      value={h.open}
                      onChange={(e) => setDay(h.day, { open: e.target.value })}
                      aria-label={t("hours.openAria", { day: name })}
                      aria-invalid={error ? true : undefined}
                    />
                    <Input
                      type="time"
                      className="h-10 min-w-0"
                      value={h.close}
                      onChange={(e) => setDay(h.day, { close: e.target.value })}
                      aria-label={t("hours.closeAria", { day: name })}
                      aria-invalid={error ? true : undefined}
                    />
                  </div>
                )}
              </div>
              {error && <FieldError>{error}</FieldError>}
            </div>
          )
        })}
      </div>

      {onClosuresChange && (
        <div className="pt-3">
          <ClosuresEditor closures={closures || []} errors={closureErrors} onChange={onClosuresChange} />
        </div>
      )}
    </div>
  )
}
