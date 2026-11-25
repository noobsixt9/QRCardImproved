import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { noticeStatus } from "@/components/app/public/business-days"
import { useBizinfoText } from "@/i18n/use-bizinfo-text"
import { BsDateField } from "./bs-date-field"
import { MAX_NOTICE_TEXT, MAX_NOTICE_TITLE, MAX_NOTICES, NOTICE_KINDS, blankNotice, useNepalToday } from "./business-info"
import { StatusBadge } from "./status-badge"

const KIND_KEYS = { OFFER: "notice.offer", NOTICE: "notice.notice" }

/**
 * Offers and notices: up to three short banners with an end date. Each one is marked
 * Active, Scheduled or Ended by today's date in Nepal, and ended ones can be removed
 * one by one or all together. `errors` is keyed by notice id: { title, ends_on } codes.
 */
export function NoticesEditor({ notices, errors = {}, onChange }) {
  const { t } = useBizinfoText()
  const today = useNepalToday()
  const full = notices.length >= MAX_NOTICES
  const ended = notices.filter((n) => noticeStatus(n, today) === "ended")
  const setNotice = (id, patch) => onChange(notices.map((n) => (n.id === id ? { ...n, ...patch } : n)))
  const remove = (id) => onChange(notices.filter((n) => n.id !== id))
  const add = () => { if (!full) onChange([...notices, blankNotice()]) }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-sm font-medium">{t("notices.title")}</h3>
          <p className="text-sm text-pretty text-muted-foreground">{t("notices.help")}</p>
        </div>
        {ended.length > 0 && (
          <Button
            type="button"
            variant="outline"
            className="h-9 shrink-0 self-start rounded-full px-4"
            onClick={() => onChange(notices.filter((n) => noticeStatus(n, today) !== "ended"))}
          >
            <Trash2 data-icon="inline-start" />
            {t("notices.removeEnded", { count: ended.length })}
          </Button>
        )}
      </div>

      {notices.length > 0 && (
        <ul className="flex flex-col gap-3">
          {notices.map((notice, index) => {
            const n = index + 1
            const error = errors[notice.id] || {}
            const status = noticeStatus(notice, today)
            const base = `dp-notice-${notice.id}`
            return (
              <li key={notice.id} className="flex flex-col gap-3 rounded-xl border p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{t("notice.heading", { n })}</span>
                    <StatusBadge status={status} />
                  </div>
                  {status === "ended" ? (
                    <Button type="button" variant="outline" className="h-9 shrink-0 rounded-full px-3" onClick={() => remove(notice.id)} aria-label={t("notice.removeAria", { n })}>
                      <Trash2 data-icon="inline-start" />
                      {t("notice.remove")}
                    </Button>
                  ) : (
                    <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0" onClick={() => remove(notice.id)} aria-label={t("notice.removeAria", { n })}>
                      <Trash2 />
                    </Button>
                  )}
                </div>

                <Field>
                  <FieldLabel id={`${base}-kind`}>{t("notice.kindLabel")}</FieldLabel>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    aria-labelledby={`${base}-kind`}
                    value={notice.kind}
                    onValueChange={(kind) => kind && setNotice(notice.id, { kind })}
                  >
                    {NOTICE_KINDS.map((kind) => (
                      <ToggleGroupItem key={kind} value={kind}>{t(KIND_KEYS[kind])}</ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </Field>

                <Field data-invalid={error.title ? true : undefined}>
                  <FieldLabel htmlFor={`${base}-title`}>{t("notice.titleLabel")}</FieldLabel>
                  <Input
                    id={`${base}-title`}
                    type="text"
                    className="h-10"
                    value={notice.title}
                    onChange={(e) => setNotice(notice.id, { title: e.target.value })}
                    placeholder={t("notice.titlePlaceholder")}
                    maxLength={MAX_NOTICE_TITLE}
                    aria-invalid={error.title ? true : undefined}
                  />
                  {error.title && <FieldError>{t(error.title)}</FieldError>}
                </Field>

                <Field>
                  <FieldLabel htmlFor={`${base}-text`}>{t("notice.textLabel")}</FieldLabel>
                  <Textarea
                    id={`${base}-text`}
                    value={notice.text}
                    onChange={(e) => setNotice(notice.id, { text: e.target.value })}
                    placeholder={t("notice.textPlaceholder")}
                    maxLength={MAX_NOTICE_TEXT}
                    rows={2}
                  />
                </Field>

                <div className="grid gap-3 sm:grid-cols-2">
                  <BsDateField
                    id={`${base}-starts`}
                    label={t("notice.startsLabel")}
                    value={notice.starts_on}
                    onChange={(starts_on) => setNotice(notice.id, { starts_on })}
                  />
                  <BsDateField
                    id={`${base}-ends`}
                    label={t("notice.endsLabel")}
                    value={notice.ends_on}
                    min={notice.starts_on}
                    onChange={(ends_on) => setNotice(notice.id, { ends_on })}
                    error={error.ends_on ? t(error.ends_on) : ""}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" className="h-9 self-start rounded-full px-4" onClick={add} disabled={full}>
          <Plus data-icon="inline-start" />
          {t("notices.add")}
        </Button>
        <p className="text-xs text-muted-foreground">{t("notices.limit", { max: MAX_NOTICES })}</p>
      </div>
    </div>
  )
}
