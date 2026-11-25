import { useState } from "react"
import { Eye, EyeOff, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { EditorSection } from "@/components/app/account/editor-section"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { useProfileText } from "@/i18n/use-profile-text"
import { BusinessInfoEditor } from "./business-info-editor"
import { BusinessMediaFields } from "./business-media-fields"
import { HoursEditor } from "./hours-editor"
import { InquiryFormEditor } from "./inquiry-form-editor"
import { ItemsEditor } from "./items-editor"
import { PaymentQrField } from "./payment-qr-field"
import { RequestsSettings } from "./requests-settings"
import { cleanBusiness, MAX_WIFI_NAME, MAX_WIFI_PASSWORD, validateBusiness, withHttps } from "./profile-extras"
import { useProfileSave } from "./use-profile-save"

/**
 * Guest Wi-Fi name and password. The password is public, so it is shown as typed by
 * default; it is never a type="password" field while visible and is marked so that
 * browsers and password managers do not offer to save it.
 */
function WifiFields({ wifi, errors, onChange }) {
  const { t } = useProfileText()
  const [visible, setVisible] = useState(true)
  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-sm font-medium">{t("wifi.title")}</h3>
      <Alert>
        <TriangleAlert />
        <AlertTitle>{t("wifi.cautionTitle")}</AlertTitle>
        <AlertDescription>{t("wifi.caution")}</AlertDescription>
      </Alert>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field data-invalid={errors.wifi_ssid ? true : undefined}>
          <FieldLabel htmlFor="dp-wifi-name">{t("wifi.nameLabel")}</FieldLabel>
          <Input
            id="dp-wifi-name"
            type="text"
            className="h-10"
            value={wifi.ssid}
            onChange={(e) => onChange({ ...wifi, ssid: e.target.value })}
            placeholder={t("wifi.namePlaceholder")}
            maxLength={MAX_WIFI_NAME}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={errors.wifi_ssid ? true : undefined}
          />
          {errors.wifi_ssid && <FieldError>{errors.wifi_ssid}</FieldError>}
        </Field>
        <Field data-invalid={errors.wifi_password ? true : undefined}>
          <FieldLabel htmlFor="dp-wifi-pass">{t("wifi.passwordLabel")}</FieldLabel>
          <InputGroup className="h-10">
            <InputGroupInput
              id="dp-wifi-pass"
              name="guest-wifi-key"
              type={visible ? "text" : "password"}
              className="font-mono"
              value={wifi.password}
              onChange={(e) => onChange({ ...wifi, password: e.target.value })}
              maxLength={MAX_WIFI_PASSWORD}
              autoComplete={visible ? "off" : "new-password"}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              data-1p-ignore
              data-lpignore="true"
              data-bwignore
              data-form-type="other"
              aria-invalid={errors.wifi_password ? true : undefined}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                onClick={() => setVisible((v) => !v)}
                aria-label={visible ? t("wifi.hide") : t("wifi.show")}
                aria-pressed={visible}
              >
                {visible ? <EyeOff /> : <Eye />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          {errors.wifi_password
            ? <FieldError>{errors.wifi_password}</FieldError>
            : <FieldDescription>{t("wifi.passwordHelp")}</FieldDescription>}
        </Field>
      </div>
    </div>
  )
}

/** Opening hours, map and review links, guest Wi-Fi, items and payment QR. Shown while the profile type is Business. */
export function BusinessSection({ value, dirty, pending, typeSaved, onChange, onSaved, paymentQrUrl, onPaymentQrChange, brochureUrl, onBrochureChange, hasWhatsapp }) {
  const { t } = useProfileText()
  const { saving, save } = useProfileSave()
  const [checked, setChecked] = useState(false)
  const errors = checked ? validateBusiness(value, t) : {}
  const set = (patch) => onChange({ ...value, ...patch })

  const submit = async (e) => {
    e.preventDefault()
    setChecked(true)
    if (Object.keys(validateBusiness(value)).length) {
      toast.error(t("section.needsFixing"))
      return
    }
    const clean = cleanBusiness(value)
    const ok = await save(
      { business: clean },
      { message: t("business.saved"), stored: (p) => Boolean(p.business) && typeof p.business === "object" },
    )
    if (ok) { onSaved(clean); setChecked(false) }
  }

  const problems = Object.keys(errors).length > 0

  return (
    <EditorSection
      id="section-business"
      title={t("business.title")}
      description={t("business.description")}
      dirty={dirty}
      pending={pending}
      saving={saving}
      note={
        problems
          ? t("section.fixFields")
          : !typeSaved
            ? t("section.typeNotSaved")
            : undefined
      }
      onSubmit={submit}
    >
      <FieldGroup>
        <HoursEditor
          hours={value.hours}
          errors={errors.hours}
          onChange={(hours) => set({ hours })}
          closures={value.closures}
          closureErrors={errors.info?.closures}
          onClosuresChange={(closures) => set({ closures })}
        />

        <FieldSeparator />

        <BusinessInfoEditor value={value} errors={errors.info} onChange={set} />

        <FieldSeparator />

        <Field data-invalid={errors.map_url ? true : undefined}>
          <FieldLabel htmlFor="dp-map-url">{t("business.mapLabel")}</FieldLabel>
          <Input
            id="dp-map-url"
            type="text"
            inputMode="url"
            className="h-10"
            value={value.map_url}
            onChange={(e) => set({ map_url: e.target.value })}
            onBlur={(e) => set({ map_url: withHttps(e.target.value) })}
            placeholder="https://maps.app.goo.gl/…"
            maxLength={500}
            aria-invalid={errors.map_url ? true : undefined}
          />
          {errors.map_url
            ? <FieldError>{errors.map_url}</FieldError>
            : <FieldDescription>{t("business.mapHelp")}</FieldDescription>}
        </Field>

        <Field data-invalid={errors.review_url ? true : undefined}>
          <FieldLabel htmlFor="dp-review-url">{t("review.label")}</FieldLabel>
          <Input
            id="dp-review-url"
            type="text"
            inputMode="url"
            className="h-10"
            value={value.review_url}
            onChange={(e) => set({ review_url: e.target.value })}
            onBlur={(e) => set({ review_url: withHttps(e.target.value) })}
            placeholder="https://g.page/r/…/review"
            maxLength={500}
            aria-invalid={errors.review_url ? true : undefined}
          />
          {errors.review_url
            ? <FieldError>{errors.review_url}</FieldError>
            : <FieldDescription>{t("review.help")}</FieldDescription>}
        </Field>

        <FieldSeparator />

        <WifiFields wifi={value.wifi} errors={errors} onChange={(wifi) => set({ wifi })} />

        <FieldSeparator />

        <div className="flex flex-col gap-4">
          <h3 className="text-sm font-medium">{t("business.itemsTitle")}</h3>
          <ItemsEditor
            title={value.items_title}
            items={value.items}
            errors={errors.items}
            onTitleChange={(items_title) => set({ items_title })}
            onItemsChange={(items) => set({ items })}
            orderOnWhatsapp={value.order_on_whatsapp}
            onOrderChange={(order_on_whatsapp) => set({ order_on_whatsapp })}
            hasWhatsapp={hasWhatsapp}
          />
        </div>

        <FieldSeparator />

        <BusinessMediaFields value={value} set={set} brochureUrl={brochureUrl} onBrochureChange={onBrochureChange} />

        <PaymentQrField
          url={paymentQrUrl}
          onUrlChange={onPaymentQrChange}
          label={value.payment_label}
          onLabelChange={(payment_label) => set({ payment_label })}
        />

        <FieldSeparator />

        <RequestsSettings value={value} onChange={set} />

        <FieldSeparator />

        <InquiryFormEditor value={value} errors={errors.inquiry_form} onChange={set} />
      </FieldGroup>
    </EditorSection>
  )
}
