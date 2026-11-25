import { SurfaceLink } from "@/components/surface/surface-link"
import { useState } from "react"
import { CircleCheck, MessageCircle } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { usePublicText } from "@/i18n/use-public-text"
import { contactsApi } from "@/services/saasApi"
import { whatsappUrl } from "./helpers"
import { getVisitorId } from "./visit"

const EMPTY_EXCHANGE = { name: "", email: "", phone: "", role: "", company: "", note: "" }

/* Mounted only while the dialog is open, so every opening starts from a clean form. */
function ExchangeForm({ username, src, ownerName, firstName, whatsapp, onClose }) {
  const { t, isNepali, toastOptions } = usePublicText()
  const labelClass = isNepali ? "leading-snug" : undefined
  const [exchange, setExchange] = useState(EMPTY_EXCHANGE)
  const [exchangeError, setExchangeError] = useState("")
  const [exchanging, setExchanging] = useState(false)
  const [exchanged, setExchanged] = useState(false)
  // The name the visitor sent, kept for the WhatsApp greeting after the form is cleared
  const [sentName, setSentName] = useState("")

  const submitExchange = async (e) => {
    e.preventDefault()
    if (!exchange.name.trim()) {
      setExchangeError(t("form.errorName"))
      return
    }
    if (!exchange.email.trim() && !exchange.phone.trim()) {
      setExchangeError(t("exchange.errorContact"))
      return
    }
    setExchangeError("")
    try {
      setExchanging(true)
      await contactsApi.submitPublic(
        username,
        {
          name: exchange.name.trim(),
          role: exchange.role.trim(),
          company: exchange.company.trim(),
          email: exchange.email.trim(),
          phone: exchange.phone.trim(),
          note: exchange.note.trim(),
          vid: getVisitorId() || undefined,
        },
        src || "link",
      )
      setSentName(exchange.name.trim())
      setExchanged(true)
      setExchange(EMPTY_EXCHANGE)
      toast.success(t("exchange.sentToast", { name: ownerName }), toastOptions)
    } catch (err) {
      // The server answers in English, so a Nepali reader gets our own wording instead.
      if (isNepali) setExchangeError(t(err.status === 429 ? "form.tooManyRequests" : "exchange.failed"))
      else setExchangeError(err.message || t("exchange.failed"))
    } finally {
      setExchanging(false)
    }
  }

  if (exchanged) {
    const sayHiHref = whatsappUrl(
      whatsapp,
      `${t("exchange.sayHiMessage", { name: firstName || ownerName })}${sentName ? ` — ${sentName}` : ""}`,
    )
    return (
      <div className="flex flex-col items-center gap-3 py-6 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/15 text-signal">
          <CircleCheck className="size-6" aria-hidden="true" />
        </span>
        <p className="text-base font-medium">{t("exchange.sentTitle")}</p>
        <p className="max-w-xs text-sm text-pretty text-muted-foreground">
          {t("exchange.sentBody", { name: ownerName })}
        </p>
        {sayHiHref && (
          <Button className="mt-2 rounded-full px-5" asChild>
            <a href={sayHiHref} target="_blank" rel="noreferrer noopener">
              <MessageCircle data-icon="inline-start" />
              {t("exchange.sayHi")}
            </a>
          </Button>
        )}
        <div className={sayHiHref ? "flex flex-wrap justify-center gap-2" : "mt-2 flex flex-wrap justify-center gap-2"}>
          <Button variant={sayHiHref ? "outline" : "default"} className="rounded-full px-5" onClick={onClose}>{t("form.done")}</Button>
          <Button variant="outline" className="rounded-full px-4" asChild>
            <SurfaceLink surface="app" to="/register">{t("exchange.getCard")}</SurfaceLink>
          </Button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={submitExchange} className="flex flex-col gap-4" noValidate>
      <FieldGroup>
        <Field data-invalid={exchangeError && !exchange.name.trim() ? true : undefined}>
          <FieldLabel htmlFor="ex-name" className={labelClass}>{t("form.name")}</FieldLabel>
          <Input
            id="ex-name"
            placeholder={t("exchange.namePlaceholder")}
            value={exchange.name}
            aria-invalid={Boolean(exchangeError && !exchange.name.trim())}
            onChange={(e) => { setExchange((p) => ({ ...p, name: e.target.value })); setExchangeError("") }}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="ex-email" className={labelClass}>{t("exchange.email")}</FieldLabel>
            <Input
              id="ex-email"
              type="email"
              placeholder={t("exchange.emailPlaceholder")}
              value={exchange.email}
              onChange={(e) => { setExchange((p) => ({ ...p, email: e.target.value })); setExchangeError("") }}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="ex-phone" className={labelClass}>{t("exchange.phone")}</FieldLabel>
            <Input
              id="ex-phone"
              type="tel"
              placeholder={t("exchange.phonePlaceholder")}
              value={exchange.phone}
              onChange={(e) => { setExchange((p) => ({ ...p, phone: e.target.value })); setExchangeError("") }}
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="ex-role" className={labelClass}>{t("exchange.role")}</FieldLabel>
            <Input
              id="ex-role"
              placeholder={t("exchange.rolePlaceholder")}
              value={exchange.role}
              onChange={(e) => setExchange((p) => ({ ...p, role: e.target.value }))}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="ex-company" className={labelClass}>{t("exchange.company")}</FieldLabel>
            <Input
              id="ex-company"
              placeholder={t("exchange.companyPlaceholder")}
              value={exchange.company}
              onChange={(e) => setExchange((p) => ({ ...p, company: e.target.value }))}
            />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="ex-note" className={labelClass}>{t("exchange.note")}</FieldLabel>
          <Textarea
            id="ex-note"
            rows={2}
            placeholder={t("exchange.notePlaceholder")}
            value={exchange.note}
            onChange={(e) => setExchange((p) => ({ ...p, note: e.target.value }))}
          />
        </Field>
        {exchangeError && <FieldError>{exchangeError}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>{t("form.cancel")}</Button>
        <Button type="submit" className="rounded-full px-5" disabled={exchanging}>
          {exchanging ? t("form.sending") : t("exchange.send")}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** The visitor leaves their own details for the card owner. */
export function ExchangeDialog({ open, onOpenChange, username, src, ownerName, firstName, whatsapp }) {
  const { t, isNepali, containerProps } = usePublicText()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="font-sans sm:max-w-md" {...containerProps()}>
        <DialogHeader>
          <DialogTitle className={isNepali ? "leading-snug" : undefined}>{t("exchange.title", { name: firstName })}</DialogTitle>
          <DialogDescription>
            {t("exchange.description")}
          </DialogDescription>
        </DialogHeader>
        <ExchangeForm username={username} src={src} ownerName={ownerName} firstName={firstName} whatsapp={whatsapp} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
