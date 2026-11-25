import { TriangleAlert } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { useBizmediaText } from "@/i18n/use-bizmedia-text"

/**
 * The "Order on WhatsApp" switch. It can only be turned on while the profile has a
 * WhatsApp number; one that is already on stays switchable so it can be turned off.
 */
export function OrderSwitch({ checked, hasWhatsapp, onChange }) {
  const { t } = useBizmediaText()
  return (
    <div className="flex flex-col gap-3">
      <Field orientation="horizontal" data-disabled={!hasWhatsapp && !checked ? true : undefined}>
        <FieldContent>
          <FieldLabel htmlFor="dp-order-whatsapp">{t("order.label")}</FieldLabel>
          <FieldDescription>{t("order.help")}</FieldDescription>
        </FieldContent>
        <Switch
          id="dp-order-whatsapp"
          checked={checked}
          onCheckedChange={onChange}
          disabled={!hasWhatsapp && !checked}
          aria-describedby={hasWhatsapp ? undefined : "dp-order-whatsapp-note"}
        />
      </Field>
      {!hasWhatsapp && (
        <Alert id="dp-order-whatsapp-note">
          <TriangleAlert />
          <AlertDescription>{t(checked ? "order.numberRemoved" : "order.needsNumber")}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}
