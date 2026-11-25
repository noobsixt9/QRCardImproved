import { useState } from "react"
import { Link } from "react-router-dom"
import { AtSign, CheckCheck, ChevronLeft, ChevronRight, Eye, EyeOff, Info, Lock, MailOpen, MessageSquareText, Quote, Trash2, UserRound } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { formatNepalDay } from "@/components/app/public/appointment-utils"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { useFormsErrorText, useFormsText } from "@/i18n/use-forms-text"
import { useRequestsErrorText, useRequestsText } from "@/i18n/use-requests-text"
import { cn } from "@/lib/utils"
import { RatingStars } from "./rating-stars"
import { RequestsEmpty, RequestsError, RequestsLoading, SETTINGS_PATH } from "./requests-empty"

/** The average over the last 90 days, shown only once there are enough ratings to mean something. */
function FeedbackSummary({ summary, min, days }) {
  const { t } = useRequestsText()
  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="text-base">{t("summary.title", { days })}</CardTitle>
        <CardDescription className="flex items-start gap-1.5">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{t("summary.private")}</span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        {summary ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="text-4xl font-semibold tracking-tight tabular-nums">{Number(summary.average).toFixed(1)}</span>
            <div className="flex flex-col gap-1">
              <RatingStars rating={summary.average} starClassName="size-5" />
              <span className="text-sm text-muted-foreground">
                {t(summary.count === 1 ? "summary.count.one" : "summary.count.other", { n: summary.count, days })}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-sm text-pretty text-muted-foreground">{t("summary.notEnough", { min, days })}</p>
        )}
      </CardContent>
    </Card>
  )
}

/**
 * What may happen to one piece of feedback on the public profile. The customer decides
 * first (their tick when sending); the owner can then only show or hide it, never edit it.
 */
function TestimonialControl({ item, full, disabled, working, onChange }) {
  const { t } = useFormsText()
  if (!item.may_publish) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>{t("owner.privateNote")}</span>
      </p>
    )
  }
  if (!item.can_publish) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>{t("owner.noCommentNote")}</span>
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <Quote className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span className="break-words">
          {item.display_name ? t("owner.allowedNamed", { name: item.display_name }) : t("owner.allowedUnnamed")}
        </span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {item.is_published ? (
          <Button variant="outline" size="sm" disabled={disabled} onClick={() => onChange(false)}>
            {working ? <Spinner data-icon="inline-start" /> : <EyeOff data-icon="inline-start" />}
            {t("owner.hide")}
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled={disabled || full} onClick={() => onChange(true)}>
            {working ? <Spinner data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
            {t("owner.show")}
          </Button>
        )}
        {!item.is_published && full && <span className="text-xs text-muted-foreground">{t("owner.fullHint")}</span>}
      </div>
    </div>
  )
}

/**
 * The Feedback tab: what customers sent privately, newest first, with the unread marker,
 * mark-as-read, delete, and showing on the profile what a customer allowed to be shown.
 * `data` is useFeedback().
 */
export function FeedbackTab({ data }) {
  const {
    status, items, unread, summary, summaryMin, summaryDays, isBusiness, enabled, page, totalPages, total,
    retry, goToPage, markRead, markAllRead, remove, setPublished, publishedCount, publishedMax, testimonialsEnabled,
  } = data
  const { t } = useRequestsText()
  const { t: tf } = useFormsText()
  const errorText = useRequestsErrorText()
  const formsErrorText = useFormsErrorText()
  const [busy, setBusy] = useState(null)
  const [deleting, setDeleting] = useState(null)

  if (status === "loading") return <RequestsLoading label={t("state.loadingFeedback")} />
  if (status === "error") return <RequestsError onRetry={retry} />
  if (total === 0 && items.length === 0) return <RequestsEmpty kind="feedback" isBusiness={isBusiness} enabled={enabled} icon={MessageSquareText} />

  const run = async (id, action, work, doneKey, failedKey) => {
    setBusy({ id, action })
    try {
      await work()
      if (doneKey) toast.success(t(doneKey))
    } catch (err) {
      toast.error(errorText(err, failedKey))
    } finally {
      setBusy(null)
    }
  }

  const publish = async (item, published) => {
    setBusy({ id: item.id, action: "publish" })
    try {
      await setPublished(item.id, published)
      toast.success(tf(published ? (testimonialsEnabled ? "owner.shown" : "owner.shownButOff") : "owner.hidden"))
    } catch (err) {
      toast.error(formsErrorText(err, "owner.failed"))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {publishedCount > 0 && !testimonialsEnabled && (
        <Alert>
          <Info />
          <AlertTitle>{tf("owner.offTitle")}</AlertTitle>
          <AlertDescription>
            {tf("owner.offBody", { n: publishedCount })}{" "}
            <Link to={SETTINGS_PATH} className="font-medium underline underline-offset-4">{t("empty.openProfile")}</Link>
          </AlertDescription>
        </Alert>
      )}
      {!enabled && (
        <Alert>
          <Info />
          <AlertTitle>{t("feedbackList.offTitle")}</AlertTitle>
          <AlertDescription>
            {t("feedbackList.offBody")}{" "}
            <Link to={SETTINGS_PATH} className="font-medium underline underline-offset-4">{t("empty.openProfile")}</Link>
          </AlertDescription>
        </Alert>
      )}

      <FeedbackSummary summary={summary} min={summaryMin} days={summaryDays} />

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            {t("feedbackList.title")}
            {unread > 0 && <Badge className="tabular-nums">{t("feedbackList.unreadBadge", { n: unread })}</Badge>}
            {publishedCount > 0 && (
              <Badge variant="secondary" className="tabular-nums">{tf("owner.countBadge", { n: publishedCount, max: publishedMax })}</Badge>
            )}
          </CardTitle>
          {unread > 0 && (
            <CardAction>
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(busy)}
                onClick={() => run("all", "all", markAllRead, "feedbackList.allRead", "feedbackList.readFailed")}
              >
                {busy?.action === "all" ? <Spinner data-icon="inline-start" /> : <CheckCheck data-icon="inline-start" />}
                {t("feedbackList.markAllRead")}
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <ul className="flex flex-col divide-y rounded-xl border">
            {items.map((item) => {
              const working = busy?.id === item.id ? busy.action : null
              return (
                <li key={item.id} className={cn("flex flex-col gap-3 p-4", !item.is_read && "bg-signal/5")}>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <RatingStars rating={item.rating} />
                      <span className="text-sm font-medium tabular-nums">{t("feedback.outOfFive", { n: item.rating })}</span>
                      {!item.is_read && <Badge>{t("feedbackList.new")}</Badge>}
                      {item.is_published && <Badge variant="secondary">{tf("owner.shownBadge")}</Badge>}
                      <span className="ml-auto text-xs text-muted-foreground">{formatNepalDay(item.created_at, t)}</span>
                    </div>
                    {item.comment
                      ? <p className="text-sm break-words whitespace-pre-line">{item.comment}</p>
                      : <p className="text-sm text-muted-foreground">{t("feedbackList.noComment")}</p>}
                    {(item.name || item.contact) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                        {item.name && (
                          <span className="flex min-w-0 items-center gap-1.5">
                            <UserRound className="size-4 shrink-0" aria-hidden="true" />
                            <span className="break-words">{item.name}</span>
                          </span>
                        )}
                        {item.contact && (
                          <span className="flex min-w-0 items-center gap-1.5">
                            <AtSign className="size-4 shrink-0" aria-hidden="true" />
                            <span className="break-all">{item.contact}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <TestimonialControl
                    item={item}
                    full={publishedCount >= publishedMax}
                    disabled={Boolean(busy)}
                    working={working === "publish"}
                    onChange={(published) => publish(item, published)}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    {!item.is_read && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={Boolean(busy)}
                        onClick={() => run(item.id, "read", () => markRead(item.id), null, "feedbackList.readFailed")}
                      >
                        {working === "read" ? <Spinner data-icon="inline-start" /> : <MailOpen data-icon="inline-start" />}
                        {t("feedbackList.markRead")}
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={Boolean(busy)} onClick={() => setDeleting(item)}>
                      {working === "remove" ? <Spinner data-icon="inline-start" /> : <Trash2 data-icon="inline-start" />}
                      {t("feedbackList.delete")}
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
                <ChevronLeft data-icon="inline-start" />
                {t("feedbackList.previous")}
              </Button>
              <span className="text-sm text-muted-foreground tabular-nums">{t("feedbackList.page", { page, pages: totalPages })}</span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => goToPage(page + 1)}>
                {t("feedbackList.next")}
                <ChevronRight data-icon="inline-end" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open) setDeleting(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("feedbackList.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("feedbackList.deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("form.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = deleting
                run(target.id, "remove", () => remove(target.id), "feedbackList.deleted", "feedbackList.deleteFailed")
              }}
            >
              {t("feedbackList.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
