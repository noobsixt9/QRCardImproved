import { Info } from "lucide-react"
import { Link } from "react-router-dom"
import { EditorSection } from "@/components/app/account/editor-section"
import { SettingList, SettingRow } from "@/components/app/account/setting-row"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useProfileText } from "@/i18n/use-profile-text"
import { useProfileSave } from "./use-profile-save"

/* Dictionary keys: the text is looked up when the section is drawn. */
const LABEL_KEYS = { public: "privacy.option.public", request: "privacy.option.request", hidden: "privacy.option.hidden" }

const ROWS = [
  { key: "phone", titleKey: "privacy.phone", options: ["public", "request", "hidden"], descriptionKey: "privacy.phoneHelp" },
  { key: "public_email", titleKey: "privacy.email", options: ["public", "hidden"] },
  { key: "website", titleKey: "privacy.website", options: ["public", "hidden"] },
  { key: "address", titleKey: "privacy.address", options: ["public", "hidden"] },
]

/** Who sees each contact detail on the public profile. */
export function PrivacySection({ value, dirty, pending, onChange, onSaved }) {
  const { t } = useProfileText()
  const { saving, save } = useProfileSave()

  const submit = async (e) => {
    e.preventDefault()
    const ok = await save(
      { privacy: value },
      // A profile that never set privacy has no object at all, which means everything is public.
      { message: t("privacy.saved"), stored: (p) => (p.privacy?.phone || "public") === value.phone },
    )
    if (ok) onSaved(value)
  }

  return (
    <EditorSection
      id="section-privacy"
      title={t("privacy.title")}
      description={t("privacy.description")}
      dirty={dirty}
      pending={pending}
      saving={saving}
      onSubmit={submit}
    >
      <div className="flex flex-col gap-5">
        <SettingList>
          {ROWS.map(({ key, titleKey, options, descriptionKey }) => (
            <SettingRow key={key} title={t(titleKey)} description={descriptionKey ? t(descriptionKey) : undefined} labelId={`dp-privacy-${key}-label`}>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                aria-labelledby={`dp-privacy-${key}-label`}
                value={value[key]}
                onValueChange={(next) => next && onChange({ ...value, [key]: next })}
              >
                {options.map((option) => (
                  <ToggleGroupItem key={option} value={option}>{t(LABEL_KEYS[option])}</ToggleGroupItem>
                ))}
              </ToggleGroup>
            </SettingRow>
          ))}
        </SettingList>

        {value.phone !== "public" && (
          <Alert>
            <Info />
            <AlertTitle>{t("privacy.offlineTitle")}</AlertTitle>
            <AlertDescription>
              <p className="text-pretty">
                {t("privacy.offlineBody")}{" "}
                <Link to="/qr-codes" className="font-medium text-foreground underline underline-offset-4">{t("privacy.reviewQr")}</Link>
              </p>
            </AlertDescription>
          </Alert>
        )}
      </div>
    </EditorSection>
  )
}
