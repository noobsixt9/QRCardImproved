import { Check, CircleSlash, Clock, Copy, Phone } from "lucide-react"
import { Button } from "@/components/ui/button"
import { usePublicText } from "@/i18n/use-public-text"

const ROW = "flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5"

/** Stands in for the phone row while the number is only shared on request. */
function PhoneOnRequestRow({ status, tone, onRequest, disabled }) {
  const { t } = usePublicText()
  return (
    <li className="flex items-start gap-3 px-4 py-3.5" style={tone.line}>
      <Phone className="mt-0.5 size-4 shrink-0 text-signal" style={tone.accentText} aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <span className="text-sm">{t("phone.onRequest")}</span>
        {status === "PENDING" && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground" style={tone.muted} role="status">
            <Clock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("phone.pending")}</span>
          </p>
        )}
        {status === "DENIED" && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground" style={tone.muted} role="status">
            <CircleSlash className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("phone.denied")}</span>
          </p>
        )}
        {status === "APPROVED" && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground" style={tone.muted} role="status">
            <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("phone.approved")}</span>
          </p>
        )}
        {status === "NONE" && (
          <Button type="button" size="sm" className="rounded-full px-3" style={tone.primaryButton} onClick={onRequest} disabled={disabled}>
            {t("phone.request")}
          </Button>
        )}
      </div>
    </li>
  )
}

/**
 * The tappable contact list. `phoneRequest` is null when the phone row is a
 * normal one (or absent), otherwise the state of the visitor's request.
 * `requestDisabled` switches the request button off (the owner's own preview).
 */
export function ContactRows({ contacts, phoneRequest, copiedKey, onCopy, onRequestPhone, requestDisabled = false, tone }) {
  const { t } = usePublicText()
  return (
    <ul className="flex flex-col divide-y overflow-hidden rounded-2xl border bg-background" style={tone.panel}>
      {phoneRequest && <PhoneOnRequestRow status={phoneRequest} tone={tone} onRequest={onRequestPhone} disabled={requestDisabled} />}
      {contacts.map((c) => (
        <li key={c.key} className="flex items-center gap-2 pr-2 transition-colors hover:bg-muted/30" style={tone.line}>
          {c.href ? (
            <a href={c.href} {...(c.external ? { target: "_blank", rel: "noreferrer noopener" } : {})} className={ROW} title={c.hint}>
              <c.icon className="size-4 shrink-0 text-signal" style={tone.accentText} aria-hidden="true" />
              <span className="truncate text-sm">{c.text}</span>
              {c.hint && <span className="sr-only">({c.hint})</span>}
            </a>
          ) : (
            <div className={ROW}>
              <c.icon className="size-4 shrink-0 text-signal" style={tone.accentText} aria-hidden="true" />
              <span className="truncate text-sm">{c.text}</span>
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0 rounded-full opacity-70 hover:opacity-100"
            onClick={() => onCopy(c.key, c.raw, c.label)}
            aria-label={t("contact.copy", { label: c.label })}
          >
            {copiedKey === c.key ? <Check /> : <Copy />}
          </Button>
        </li>
      ))}
    </ul>
  )
}
