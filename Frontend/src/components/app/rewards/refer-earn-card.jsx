import { useEffect, useState } from "react"
import { Check, Copy, Gift, MessageCircle, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { formatDate } from "@/components/app/print/order-status"
import { formatPaisa } from "@/components/app/print/payment"
import { adjustmentNote, copyText, historyLabel, inviteLink, whatsappShareUrl } from "@/components/app/rewards/rewards"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { useRewardsText } from "@/i18n/use-rewards-text"
import { cn } from "@/lib/utils"
import { rewardsApi } from "@/services/saasApi"

function Stat({ label, value }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-muted/50 px-4 py-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
    </div>
  )
}

/**
 * "Refer & Earn": the user's code and invite link, the rule in plain words, the credit
 * balance and where it came from and went. Every button is `type="button"`: the card sits
 * inside the Settings form and must never submit it.
 */
export function ReferEarnCard({ className }) {
  const { t, containerProps, toastOptions } = useRewardsText()
  const [state, setState] = useState({ status: "loading", summary: null, round: 0 })

  useEffect(() => {
    let live = true
    rewardsApi
      .get()
      .then((summary) => { if (live) setState((current) => ({ ...current, status: "ready", summary })) })
      .catch(() => { if (live) setState((current) => ({ ...current, status: "error" })) })
    return () => { live = false }
  }, [state.round])

  const summary = state.summary
  const reward = formatPaisa(summary?.rule?.reward ?? 0)
  const link = inviteLink(summary)

  const copy = async (text, doneKey) => {
    try {
      await copyText(text)
      toast.success(t(doneKey), toastOptions)
    } catch {
      toast.error(t("refer.copyFailed"), toastOptions)
    }
  }

  return (
    <Card className={cn(PANEL, className)} {...containerProps()}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Gift className="size-4 text-signal" aria-hidden="true" />
          {t("refer.title")}
        </CardTitle>
        {state.status === "ready" && <CardDescription>{t("refer.description", { reward })}</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {state.status === "loading" ? (
          <div className="flex flex-col gap-3" role="status" aria-label={t("refer.loading")}>
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-28 rounded-xl" />
          </div>
        ) : state.status === "error" ? (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden="true" />
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              {t("refer.loadFailed")}
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setState((current) => ({ ...current, status: "loading", round: current.round + 1 }))}>
                {t("refer.retry")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <div className="flex flex-col gap-3 rounded-xl border p-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-xs text-muted-foreground">{t("refer.code")}</span>
                  <span className="font-mono text-2xl font-semibold tracking-[0.2em] break-all">{summary.code}</span>
                </div>
                <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => copy(summary.code, "refer.codeCopied")}>
                  <Copy data-icon="inline-start" />
                  {t("refer.copyCode")}
                </Button>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t("refer.link")}</span>
                <span className="rounded-lg bg-muted/50 px-3 py-2 font-mono text-xs break-all select-all">{link}</span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="button" className="h-9 rounded-full px-4" onClick={() => copy(link, "refer.linkCopied")}>
                  <Copy data-icon="inline-start" />
                  {t("refer.copyLink")}
                </Button>
                <Button variant="outline" className="h-9 rounded-full px-4" asChild>
                  <a href={whatsappShareUrl(t("refer.whatsappMessage", { link }))} target="_blank" rel="noopener noreferrer" className="no-underline!">
                    <MessageCircle data-icon="inline-start" />
                    {t("refer.whatsapp")}
                  </a>
                </Button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Stat label={t("refer.balance")} value={formatPaisa(summary.balance)} />
              <Stat label={t("refer.invited")} value={summary.invited_count} />
              <Stat label={t("refer.rewarded")} value={summary.rewarded_count} />
            </div>

            <section className="flex flex-col gap-2">
              <h3 className="font-sans text-sm font-semibold tracking-tight">{t("refer.rules.title")}</h3>
              <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
                {[
                  t("refer.rules.spend"),
                  t("refer.rules.noCash"),
                  t("refer.rules.limits", { count: summary.rule?.max_rewards_per_30_days ?? 0 }),
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
                    <span className="min-w-0 text-pretty">{line}</span>
                  </li>
                ))}
              </ul>
            </section>

            <Separator />

            <section className="flex flex-col gap-2">
              <h3 className="font-sans text-sm font-semibold tracking-tight">{t("refer.history")}</h3>
              {summary.history.length === 0 ? (
                <p className="text-sm text-pretty text-muted-foreground">{t("refer.history.empty")}</p>
              ) : (
                <ul className="flex flex-col divide-y">
                  {summary.history.map((row) => {
                    const label = historyLabel(row)
                    const note = adjustmentNote(row)
                    return (
                      <li key={row.id} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
                        <span className="flex min-w-0 flex-col">
                          <span className="font-medium break-words">{t(label.key, label.vars)}</span>
                          {note && <span className="text-pretty break-words text-muted-foreground">{t("refer.reason.ADMIN.note", { note })}</span>}
                          <span className="text-xs text-muted-foreground tabular-nums">{formatDate(row.created_at)}</span>
                        </span>
                        <span className={cn("shrink-0 font-medium tabular-nums", row.amount > 0 ? "text-signal" : "text-muted-foreground")}>
                          {row.amount > 0 ? "+ " : "− "}{formatPaisa(Math.abs(row.amount))}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </CardContent>
    </Card>
  )
}
