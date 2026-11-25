import { useState } from "react"
import { CircleCheck, Lock, MessageSquareText, Star } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSeparator, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useFormsText } from "@/i18n/use-forms-text"
import { useRequestsErrorText, useRequestsText } from "@/i18n/use-requests-text"
import { cn } from "@/lib/utils"
import { requestsApi } from "@/services/saasApi"
import { MAX_FEEDBACK_COMMENT, feedbackEnabled } from "./appointment-utils"
import { MAX_DISPLAY_NAME } from "./testimonial-utils"

const RATINGS = [1, 2, 3, 4, 5]
// `mayPublish` is the visitor's own choice and starts unticked: without it the feedback stays private for good.
const EMPTY = { rating: 0, comment: "", name: "", contact: "", mayPublish: false, displayName: "" }

/**
 * One to five stars as a radio group: real radio inputs, so the arrow keys move between
 * them and a screen reader announces "3 stars, 3 of 5". The stars up to the choice fill in.
 */
function StarRating({ value, invalid, onChange }) {
  const { t } = useRequestsText()
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-labelledby="fb-rating-label" aria-invalid={invalid || undefined} aria-required="true">
      {RATINGS.map((rating) => (
        <label
          key={rating}
          className="flex size-11 cursor-pointer items-center justify-center rounded-full outline-none has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
        >
          <input
            type="radio"
            name="fb-rating"
            className="sr-only"
            value={rating}
            checked={value === rating}
            onChange={() => onChange(rating)}
            aria-label={t(rating === 1 ? "feedback.star.one" : "feedback.star.other", { n: rating })}
          />
          <Star
            className={cn("size-7 transition-colors", rating <= value ? "fill-signal text-signal" : "text-muted-foreground/50")}
            aria-hidden="true"
          />
        </label>
      ))}
    </div>
  )
}

/* Mounted only while the dialog is open, so every opening starts from a clean form. */
function FeedbackForm({ username, ownerName, onClose }) {
  const { t, isNepali, toastOptions } = useRequestsText()
  const { t: tf } = useFormsText()
  const errorText = useRequestsErrorText()
  const labelClass = isNepali ? "leading-snug" : undefined
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState("")
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)

  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
    setFormError("")
  }

  const submit = async (e) => {
    e.preventDefault()
    const found = {}
    if (!RATINGS.includes(form.rating)) found.rating = t("feedback.errorRating")
    if (form.comment.trim().length > MAX_FEEDBACK_COMMENT) found.comment = t("feedback.errorCommentLong", { max: MAX_FEEDBACK_COMMENT })
    setErrors(found)
    if (Object.keys(found).length > 0) return
    try {
      setSending(true)
      await requestsApi.submitFeedback(username, {
        rating: form.rating,
        ...(form.comment.trim() ? { comment: form.comment.trim() } : {}),
        ...(form.name.trim() ? { name: form.name.trim() } : {}),
        ...(form.contact.trim() ? { contact: form.contact.trim() } : {}),
        // Sent only when ticked; the name to show travels only together with the tick.
        ...(form.mayPublish ? { may_publish: true, ...(form.displayName.trim() ? { display_name: form.displayName.trim() } : {}) } : {}),
      })
      setSent(true)
      toast.success(t("feedback.sentToast"), toastOptions)
    } catch (err) {
      setFormError(errorText(err, "feedback.failed"))
    } finally {
      setSending(false)
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/15 text-signal">
          <CircleCheck className="size-6" aria-hidden="true" />
        </span>
        <p className="text-base font-medium">{t("feedback.sentTitle")}</p>
        <p className="max-w-xs text-sm text-pretty text-muted-foreground">
          {form.mayPublish && form.comment.trim() ? tf("consent.sentBody", { name: ownerName }) : t("feedback.sentBody", { name: ownerName })}
        </p>
        <Button className="mt-2 rounded-full px-5" onClick={onClose}>{t("form.done")}</Button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <FieldGroup>
        <FieldSet>
          <FieldLegend variant="label" id="fb-rating-label" className={labelClass}>{t("feedback.rating")}</FieldLegend>
          <StarRating value={form.rating} invalid={Boolean(errors.rating)} onChange={(rating) => set("rating", rating)} />
          {errors.rating
            ? <FieldError>{errors.rating}</FieldError>
            : (
              <FieldDescription aria-live="polite">
                {form.rating ? t("feedback.ratingChosen", { n: form.rating }) : t("feedback.ratingHelp")}
              </FieldDescription>
            )}
        </FieldSet>
        <Field data-invalid={errors.comment ? true : undefined}>
          <FieldLabel htmlFor="fb-comment" className={labelClass}>{t("feedback.comment")}</FieldLabel>
          <Textarea
            id="fb-comment"
            rows={3}
            maxLength={MAX_FEEDBACK_COMMENT}
            value={form.comment}
            aria-invalid={Boolean(errors.comment)}
            onChange={(e) => set("comment", e.target.value)}
          />
          {errors.comment
            ? <FieldError>{errors.comment}</FieldError>
            : <FieldDescription className="text-right tabular-nums">{form.comment.length} / {MAX_FEEDBACK_COMMENT}</FieldDescription>}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="fb-name" className={labelClass}>{t("feedback.name")}</FieldLabel>
            <Input id="fb-name" autoComplete="name" maxLength={80} value={form.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="fb-contact" className={labelClass}>{t("feedback.contact")}</FieldLabel>
            <Input id="fb-contact" autoCapitalize="none" autoCorrect="off" maxLength={120} value={form.contact} onChange={(e) => set("contact", e.target.value)} />
          </Field>
        </div>
        <FieldDescription>{t("feedback.contactHelp", { name: ownerName })}</FieldDescription>
        <FieldSeparator />
        <Field orientation="horizontal">
          <Checkbox
            id="fb-may-publish"
            checked={form.mayPublish}
            onCheckedChange={(on) => set("mayPublish", on === true)}
            aria-describedby="fb-may-publish-help"
          />
          <FieldContent>
            <FieldLabel htmlFor="fb-may-publish" className="leading-snug font-normal">{tf("consent.label", { name: ownerName })}</FieldLabel>
            <FieldDescription id="fb-may-publish-help">
              {tf(form.mayPublish && !form.comment.trim() ? "consent.needsComment" : "consent.help", { name: ownerName })}
            </FieldDescription>
          </FieldContent>
        </Field>
        {form.mayPublish && (
          <Field>
            <FieldLabel htmlFor="fb-display-name" className={labelClass}>{tf("consent.nameLabel")}</FieldLabel>
            <Input
              id="fb-display-name"
              maxLength={MAX_DISPLAY_NAME}
              placeholder={tf("consent.namePlaceholder")}
              value={form.displayName}
              aria-describedby="fb-display-name-help"
              onChange={(e) => set("displayName", e.target.value)}
            />
            <FieldDescription id="fb-display-name-help">{tf("consent.nameHelp")}</FieldDescription>
          </Field>
        )}
        {formError && <FieldError>{formError}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>{t("form.cancel")}</Button>
        <Button type="submit" className="rounded-full px-5" disabled={sending}>
          {sending ? t("form.sending") : t("feedback.send")}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * A quiet "Send Feedback" link on a business profile and the dialog behind it. What is sent
 * goes to the owner only, unless the visitor ticks the box that lets the business show it
 * (and the owner then chooses to). It is shown whenever the business switched it on, whatever the
 * visitor would rate, and it never leads to or away from the public Google review button:
 * the two are separate and neither depends on the other.
 */
export function FeedbackLink({ username, business, ownerName, tone = {}, preview = false }) {
  const { t, isNepali, containerProps } = useRequestsText()
  const [open, setOpen] = useState(false)

  if (!feedbackEnabled(business)) return null

  return (
    <div className="flex justify-center" {...containerProps()}>
      <Button
        type="button"
        variant="ghost"
        className="h-10 rounded-full px-4 text-muted-foreground"
        style={tone.muted}
        onClick={() => setOpen(true)}
        disabled={preview}
        title={preview ? t("public.previewOff") : undefined}
      >
        <MessageSquareText data-icon="inline-start" />
        {t("public.sendFeedback")}
      </Button>

      <Dialog open={open && !preview} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92svh] overflow-y-auto font-sans sm:max-w-md" {...containerProps()}>
          <DialogHeader>
            <DialogTitle className={isNepali ? "leading-snug" : undefined}>{t("feedback.title")}</DialogTitle>
            <DialogDescription className="flex items-start gap-1.5">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{t("feedback.private", { name: ownerName })}</span>
            </DialogDescription>
          </DialogHeader>
          {open && <FeedbackForm username={username} ownerName={ownerName} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}
