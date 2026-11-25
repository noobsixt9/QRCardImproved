import { useState } from "react"
import { Link } from "react-router-dom"
import { Check, CircleAlert, KeyRound, Mail, MessageSquare, Phone, RotateCw, ShieldCheck, Trash2, X } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useCareerText } from "@/i18n/use-career-text"
import { useContactsErrorText, useContactsText } from "@/i18n/use-contacts-text"
import { initialsOf } from "./contact-utils"
import { dateTimeText } from "./follow-up"

const STATUS = {
  PENDING: { key: "PENDING", variant: "default" },
  APPROVED: { key: "APPROVED", variant: "secondary" },
  DENIED: { key: "DENIED", variant: "outline" },
}

const whenFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })

/** A link for whatever the visitor left: an email address or a phone number. */
function contactHref(contact) {
  const value = String(contact || "").trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`
  const digits = value.replace(/[^\d+]/g, "")
  return digits.replace(/\D/g, "").length >= 7 ? `tel:${digits}` : undefined
}

/**
 * The "Number Requests" panel: people asking to see a phone number the owner
 * keeps "on request". `requests` comes from useAccessRequests().
 */
export function NumberRequests({ requests }) {
  const { status, items, pending, retry, decide, remove } = requests
  const { t, lang } = useContactsText()
  const errorText = useContactsErrorText()
  // What was asked for (a phone number or the CV) is worded in the `career` namespace.
  const { t: careerText } = useCareerText()
  const [busy, setBusy] = useState(null)

  const formatWhen = (iso) => dateTimeText(iso, t, lang, whenFormat)

  const run = async (id, action, work, done, failedKey) => {
    setBusy({ id, action })
    try {
      await work()
      toast.success(done)
    } catch (err) {
      toast.error(errorText(err, failedKey))
    } finally {
      setBusy(null)
    }
  }

  const approve = (item) =>
    run(item.id, "approve", () => decide(item.id, "APPROVED"), item.kind === "CV" ? careerText("inbox.approvedCv", { name: item.name }) : t("requests.approved", { name: item.name }), "requests.approveFailed")
  const deny = (item) =>
    run(item.id, "deny", () => decide(item.id, "DENIED"), t("requests.denied", { name: item.name }), "requests.denyFailed")
  const discard = (item) =>
    run(item.id, "remove", () => remove(item.id), t("requests.removed", { name: item.name }), "requests.removeFailed")

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {t("requests.title")}
          {pending > 0 && <Badge>{t("requests.pendingBadge", { n: pending })}</Badge>}
        </CardTitle>
        <CardDescription>{t("requests.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {status === "loading" ? (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label={t("requests.loadingAria")}>
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
        ) : status === "error" ? (
          <Empty className="border py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon"><CircleAlert /></EmptyMedia>
              <EmptyTitle>{t("requests.errorTitle")}</EmptyTitle>
              <EmptyDescription>{t("requests.errorBody")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" className="h-9 rounded-full px-4" onClick={retry}>
                <RotateCw data-icon="inline-start" />
                {t("requests.retry")}
              </Button>
            </EmptyContent>
          </Empty>
        ) : items.length === 0 ? (
          <Empty className="border py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon"><KeyRound /></EmptyMedia>
              <EmptyTitle>{t("requests.emptyTitle")}</EmptyTitle>
              <EmptyDescription>{t("requests.emptyBody")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild variant="outline" className="h-9 rounded-full px-4">
                <Link to="/digital-profile">
                  <ShieldCheck data-icon="inline-start" />
                  {t("requests.openProfile")}
                </Link>
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <ul className="flex flex-col divide-y rounded-xl border">
            {items.map((item) => {
              const meta = STATUS[item.status] || STATUS.PENDING
              const href = contactHref(item.contact)
              const working = busy?.id === item.id ? busy.action : null
              const ContactIcon = href?.startsWith("mailto:") ? Mail : Phone
              const decided = item.status !== "PENDING"
              return (
                <li key={item.id} className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-start sm:gap-4">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <Avatar>
                      <AvatarFallback className="text-xs font-medium">{initialsOf(item.name)}</AvatarFallback>
                    </Avatar>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 truncate font-medium">{item.name || t("requests.unnamed")}</span>
                        <Badge variant={meta.variant}>{t(`requests.status.${meta.key}`)}</Badge>
                        <Badge variant="outline">{careerText(`inbox.kind.${item.kind === "CV" ? "CV" : "PHONE"}`)}</Badge>
                      </div>
                      <span className="flex min-w-0 items-center gap-1.5 text-sm">
                        <ContactIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        {href ? (
                          <a href={href} className="truncate underline-offset-4 hover:underline">{item.contact}</a>
                        ) : (
                          <span className="truncate">{item.contact || t("requests.noContact")}</span>
                        )}
                      </span>
                      {item.message && (
                        <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
                          <MessageSquare className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                          <span className="min-w-0 break-words whitespace-pre-line">{item.message}</span>
                        </p>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {decided && item.decided_at
                          ? t(`requests.askedThen.${meta.key}`, { when: formatWhen(item.created_at), decided: formatWhen(item.decided_at) })
                          : t("requests.asked", { when: formatWhen(item.created_at) })}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 pl-11 sm:pl-0">
                    {decided ? (
                      <Button variant="outline" size="sm" disabled={!!working} onClick={() => discard(item)}>
                        {working === "remove" ? <Spinner data-icon="inline-start" /> : <Trash2 data-icon="inline-start" />}
                        {t("requests.remove")}
                      </Button>
                    ) : (
                      <>
                        <Button size="sm" disabled={!!working} onClick={() => approve(item)}>
                          {working === "approve" ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
                          {t("requests.approve")}
                        </Button>
                        <Button variant="outline" size="sm" disabled={!!working} onClick={() => deny(item)}>
                          {working === "deny" ? <Spinner data-icon="inline-start" /> : <X data-icon="inline-start" />}
                          {t("requests.deny")}
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
