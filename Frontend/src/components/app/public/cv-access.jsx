import { useState } from "react"
import { CircleCheck, Clock, FileDown, FileLock2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useCareerText } from "@/i18n/use-career-text"
import { usePublicText } from "@/i18n/use-public-text"
import { accessApi } from "@/services/saasApi"
import { isPhoneOrEmail, resolveUploadUrl } from "./helpers"
import { useCvAccess } from "./use-cv-access"

const EMPTY = { name: "", contact: "", message: "" }
const MESSAGE_MAX = 300

/* The generic field labels and errors are the public page's own (the `public` namespace). */
function validate(form, t) {
  const errors = {}
  if (!form.name.trim()) errors.name = t("form.errorName")
  else if (form.name.trim().length > 80) errors.name = t("request.errorNameLong")
  if (!form.contact.trim()) errors.contact = t("request.errorContact")
  else if (!isPhoneOrEmail(form.contact)) errors.contact = t("request.errorContactInvalid")
  if (form.message.trim().length > MESSAGE_MAX) errors.message = t("request.errorMessageLong", { max: MESSAGE_MAX })
  return errors
}

/* Mounted only while the dialog is open, so every opening starts from a clean form. */
function RequestForm({ username, ownerName, onRequested, onClose }) {
  const { t, isNepali, toastOptions } = usePublicText()
  const { t: careerText } = useCareerText()
  const labelClass = isNepali ? "leading-snug" : undefined
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState("")
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)

  const change = (key) => (e) => {
    const value = e.target.value
    setForm((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
    setFormError("")
  }

  const submit = async (e) => {
    e.preventDefault()
    const found = validate(form, t)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    try {
      setSending(true)
      const result = await accessApi.submitPublic(username, {
        kind: "CV",
        name: form.name.trim(),
        contact: form.contact.trim(),
        ...(form.message.trim() ? { message: form.message.trim() } : {}),
      })
      onRequested(result?.token || "")
      setSent(true)
      toast.success(t("request.sentToast"), toastOptions)
    } catch (err) {
      // The server answers in English, so a Nepali reader gets our own wording instead.
      if (isNepali) setFormError(t(err.status === 429 ? "form.tooManyRequests" : "request.failed"))
      else setFormError(err.message || t("request.failed"))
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
        <p className="text-base font-medium">{t("request.sentTitle")}</p>
        <p className="max-w-xs text-sm text-pretty text-muted-foreground">{careerText("public.sentBody", { name: ownerName })}</p>
        <Button className="mt-2 rounded-full px-5" onClick={onClose}>{t("form.done")}</Button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <FieldGroup>
        <Field data-invalid={errors.name ? true : undefined}>
          <FieldLabel htmlFor="cv-name" className={labelClass}>{t("form.name")}</FieldLabel>
          <Input id="cv-name" autoComplete="name" value={form.name} aria-invalid={Boolean(errors.name)} onChange={change("name")} />
          {errors.name && <FieldError>{errors.name}</FieldError>}
        </Field>
        <Field data-invalid={errors.contact ? true : undefined}>
          <FieldLabel htmlFor="cv-contact" className={labelClass}>{t("request.contact")}</FieldLabel>
          <Input
            id="cv-contact"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            value={form.contact}
            aria-invalid={Boolean(errors.contact)}
            onChange={change("contact")}
          />
          {errors.contact
            ? <FieldError>{errors.contact}</FieldError>
            : <FieldDescription>{careerText("public.contactHelp", { name: ownerName })}</FieldDescription>}
        </Field>
        <Field data-invalid={errors.message ? true : undefined}>
          <FieldLabel htmlFor="cv-message" className={labelClass}>{t("request.message")}</FieldLabel>
          <Textarea id="cv-message" rows={2} value={form.message} aria-invalid={Boolean(errors.message)} onChange={change("message")} />
          {errors.message
            ? <FieldError>{errors.message}</FieldError>
            : <FieldDescription>{careerText("public.messageHelp")}</FieldDescription>}
        </Field>
        {formError && <FieldError>{formError}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>{t("form.cancel")}</Button>
        <Button type="submit" className="rounded-full px-5" disabled={sending}>
          {sending ? t("form.sending") : t("request.send")}
        </Button>
      </DialogFooter>
    </form>
  )
}

const BUTTON = "h-11 w-full rounded-full"

/**
 * The CV on a public profile, wherever the Student section does not already show it:
 *   - kept on request: "Request CV", then the state of this visitor's request, and the
 *     download once the owner approved it (the link comes from the server on their token);
 *   - public on a Personal profile that is open to work: the download.
 * A public CV on a Student profile stays in the Student section. Nothing is drawn when the
 * CV is hidden or there is none. In the owner's preview the request button is switched off.
 */
export function CvAccess({ profile, username, ownerName, preview, tone }) {
  const { t, isNepali, containerProps } = useCareerText()
  const [open, setOpen] = useState(false)
  const onRequest = profile.cv_access === "request"
  const access = useCvAccess(username, onRequest && !preview)

  const publicCv = profile.cv_access === "public" && profile.profile_type !== "STUDENT" ? resolveUploadUrl(profile.cv_url) : null
  const grantedCv = onRequest && access.status === "APPROVED" ? resolveUploadUrl(access.url) : null
  const cv = publicCv || grantedCv
  const hint = (key) => (
    <p className="text-center text-xs text-pretty text-muted-foreground" style={tone.muted}>{t(key, { name: ownerName })}</p>
  )

  if (cv) {
    return (
      <div className="flex flex-col gap-2">
        <Button variant="secondary" size="lg" className={BUTTON} style={tone.secondaryButton} asChild>
          <a href={cv} target="_blank" rel="noreferrer noopener" download>
            <FileDown data-icon="inline-start" />
            {t("public.downloadCv")}
          </a>
        </Button>
        {grantedCv && hint("public.approvedHint")}
      </div>
    )
  }
  if (!onRequest) return null

  const waiting = access.status === "PENDING"
  const denied = access.status === "DENIED"
  const Icon = waiting ? Clock : FileLock2

  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        size="lg"
        className={BUTTON}
        style={tone.secondaryButton}
        onClick={() => setOpen(true)}
        disabled={preview || !access.ready || waiting || denied}
      >
        <Icon data-icon="inline-start" />
        {t(waiting ? "public.pending" : "public.requestCv")}
      </Button>
      {hint(preview ? "public.previewOff" : waiting ? "public.pendingHint" : denied ? "public.denied" : "public.requestHint")}
      {/* Stays mounted while the request is pending, so the "Request Sent" note is not cut short. */}
      {!preview && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="font-sans sm:max-w-md" {...containerProps()}>
            <DialogHeader>
              <DialogTitle className={isNepali ? "leading-snug" : undefined}>{t("public.dialogTitle")}</DialogTitle>
              <DialogDescription>{t("public.dialogDescription", { name: ownerName })}</DialogDescription>
            </DialogHeader>
            {open && (
              <RequestForm
                username={username}
                ownerName={ownerName}
                onRequested={access.markRequested}
                onClose={() => setOpen(false)}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
