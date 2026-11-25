import { useState } from "react"
import { CircleCheck } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { usePublicText } from "@/i18n/use-public-text"
import { accessApi } from "@/services/saasApi"
import { isPhoneOrEmail } from "./helpers"

const EMPTY = { name: "", contact: "", message: "" }
const MESSAGE_MAX = 300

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
        <p className="max-w-xs text-sm text-pretty text-muted-foreground">
          {t("request.sentBody", { name: ownerName })}
        </p>
        <Button className="mt-2 rounded-full px-5" onClick={onClose}>{t("form.done")}</Button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <FieldGroup>
        <Field data-invalid={errors.name ? true : undefined}>
          <FieldLabel htmlFor="pr-name" className={labelClass}>{t("form.name")}</FieldLabel>
          <Input
            id="pr-name"
            autoComplete="name"
            value={form.name}
            aria-invalid={Boolean(errors.name)}
            onChange={change("name")}
          />
          {errors.name && <FieldError>{errors.name}</FieldError>}
        </Field>
        <Field data-invalid={errors.contact ? true : undefined}>
          <FieldLabel htmlFor="pr-contact" className={labelClass}>{t("request.contact")}</FieldLabel>
          <Input
            id="pr-contact"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            value={form.contact}
            aria-invalid={Boolean(errors.contact)}
            onChange={change("contact")}
          />
          {errors.contact
            ? <FieldError>{errors.contact}</FieldError>
            : <FieldDescription>{t("request.contactHelp", { name: ownerName })}</FieldDescription>}
        </Field>
        <Field data-invalid={errors.message ? true : undefined}>
          <FieldLabel htmlFor="pr-message" className={labelClass}>{t("request.message")}</FieldLabel>
          <Textarea
            id="pr-message"
            rows={2}
            value={form.message}
            aria-invalid={Boolean(errors.message)}
            onChange={change("message")}
          />
          {errors.message
            ? <FieldError>{errors.message}</FieldError>
            : <FieldDescription>{t("request.messageHelp")}</FieldDescription>}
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

/** Lets a visitor ask the owner for a phone number that is kept on request. */
export function PhoneRequestDialog({ open, onOpenChange, username, ownerName, onRequested }) {
  const { t, isNepali, containerProps } = usePublicText()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="font-sans sm:max-w-md" {...containerProps()}>
        <DialogHeader>
          <DialogTitle className={isNepali ? "leading-snug" : undefined}>{t("request.title")}</DialogTitle>
          <DialogDescription>
            {t("request.description", { name: ownerName })}
          </DialogDescription>
        </DialogHeader>
        <RequestForm
          username={username}
          ownerName={ownerName}
          onRequested={onRequested}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}
