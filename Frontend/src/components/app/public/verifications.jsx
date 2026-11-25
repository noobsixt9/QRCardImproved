import { BriefcaseBusiness, GraduationCap, Info } from "lucide-react"
import { VerifiedIcon } from "@/components/app/verified-icon"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"
import { useVerifyText } from "@/i18n/use-verify-text"
import { cn } from "@/lib/utils"
import { activeVerifications, monthYear } from "./verification-utils"

const ROW = {
  work: { icon: BriefcaseBusiness, labelKey: "panel.workplace", methodKey: "panel.workMethod" },
  student: { icon: GraduationCap, labelKey: "panel.education", methodKey: "panel.studentMethod" },
}

/** How one verification was made, in the visitor's words. */
const methodText = (item, t) => (item.method === "ADMIN"
  ? t(`panel.adminMethod.${item.checked}`)
  : t(ROW[item.kind].methodKey, { domain: item.domain }))

/**
 * The statements under the list, one per method that is present. With one method the
 * statement stands alone; with both, each names the organisation it is about.
 */
function disclaimers(items, name, t) {
  const emails = items.filter((item) => item.method !== "ADMIN")
  const documents = items.filter((item) => item.method === "ADMIN")
  if (documents.length === 0) return [{ key: "email", text: t(emails.length > 1 ? "panel.disclaimerMany" : "panel.disclaimer", { name }) }]
  if (emails.length === 0) return [{ key: "admin", text: t(documents.length > 1 ? "panel.disclaimerAdminMany" : "panel.disclaimerAdmin", { name }) }]
  return items.map((item) => ({
    key: item.kind,
    organisation: item.organisation,
    text: t(item.method === "ADMIN" ? "panel.disclaimerAdmin" : "panel.disclaimer", { name }),
  }))
}

/**
 * What the verified icon stands for: one row per verification, then the plain statement of
 * what that does and does not mean. The statement is part of the list, always on screen.
 * A verification here only ever means one of two things: "can receive email at this
 * organisation", or "QRCard looked at a document the owner provided for this organisation".
 */
export function VerificationList({ items, name }) {
  const { t } = useVerifyText()
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y rounded-xl border">
        {items.map((item) => {
          const { icon: Icon, labelKey } = ROW[item.kind]
          const date = monthYear(item.at, t)
          return (
            <li key={item.kind} className="flex items-start gap-3 p-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">{t(labelKey)}</span>
                <span className="text-sm font-medium break-words">{item.organisation}</span>
                <span className="text-xs text-pretty text-muted-foreground [overflow-wrap:anywhere]">
                  {methodText(item, t)}
                </span>
                {date && <span className="text-xs text-muted-foreground">{date}</span>}
              </div>
            </li>
          )
        })}
      </ul>
      <div className="flex items-start gap-2.5 rounded-xl bg-muted/60 p-3">
        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm font-medium">{t("panel.disclaimerTitle")}</p>
          {disclaimers(items, name, t).map((line) => (
            <p key={line.key} className="text-sm leading-relaxed text-pretty break-words text-muted-foreground">
              {line.organisation && <span className="font-medium text-foreground">{line.organisation}: </span>}
              {line.text}
            </p>
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * The verified icon after a person's name on the public profile. It is a button: it opens
 * the "Verifications" panel that says what was verified and what that does not guarantee.
 * Draws nothing unless at least one verification is active. The icon takes the owner's
 * accent colour through `tone`, so it reads on every theme.
 */
export function VerifiedMark({ verification, name, tone, className }) {
  const { t, isNepali, containerProps } = useVerifyText()
  const items = activeVerifications(verification)
  if (items.length === 0) return null
  const label = t("mark.label")

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          title={label}
          aria-label={label}
          className={cn(
            "inline-flex size-7 items-center justify-center rounded-full align-middle text-signal outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50",
            className,
          )}
          style={tone?.accentText}
        >
          <VerifiedIcon className="size-6" />
        </button>
      </DialogTrigger>
      <DialogContent className="font-sans sm:max-w-sm" {...containerProps()}>
        <DialogHeader>
          <DialogTitle className={isNepali ? "leading-snug" : undefined}>{t("panel.title")}</DialogTitle>
          <DialogDescription className="break-words">
            {t(items.some((item) => item.method === "ADMIN") ? "panel.descriptionAny" : "panel.description", { name })}
          </DialogDescription>
        </DialogHeader>
        <VerificationList items={items} name={name} />
      </DialogContent>
    </Dialog>
  )
}
