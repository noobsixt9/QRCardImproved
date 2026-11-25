import { Mail, Smartphone } from "lucide-react"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { usePhoneText } from "@/i18n/use-phone-text"

/** "Email | Phone": which of the two the form on this page asks for. `value` is "email" or "phone". */
export function AuthMethodSwitch({ value, onChange, disabled = false }) {
  const { t, containerProps } = usePhoneText()
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      spacing={0}
      value={value}
      // Radix sends "" when the selected side is pressed again; one of the two always stays chosen.
      onValueChange={(next) => { if (next) onChange(next) }}
      aria-label={t("method.label")}
      disabled={disabled}
      className="w-full"
      {...containerProps()}
    >
      <ToggleGroupItem value="email" className="h-10 flex-1">
        <Mail data-icon="inline-start" />
        {t("method.email")}
      </ToggleGroupItem>
      <ToggleGroupItem value="phone" className="h-10 flex-1">
        <Smartphone data-icon="inline-start" />
        {t("method.phone")}
      </ToggleGroupItem>
    </ToggleGroup>
  )
}
