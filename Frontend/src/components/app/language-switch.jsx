import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { LANG_EN, LANG_NE, NE_FONT_STYLE } from "@/i18n/language"
import { useCommonText } from "@/i18n/use-common-text"

/** The EN | ने switch for the landing page header and the signed-in app's top bar. */
export function LanguageSwitch({ className }) {
  const { lang, setLang, t } = useCommonText()

  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      spacing={0}
      value={lang}
      // Radix sends "" when the selected side is pressed again; one language always stays chosen.
      onValueChange={(value) => { if (value) setLang(value) }}
      aria-label={t("language.label")}
      className={className}
    >
      <ToggleGroupItem value={LANG_EN} lang="en" aria-label={t("language.english")} className="px-2 text-xs">
        EN
      </ToggleGroupItem>
      <ToggleGroupItem value={LANG_NE} lang="ne" aria-label={t("language.nepali")} className="px-2 text-xs" style={NE_FONT_STYLE}>
        ने
      </ToggleGroupItem>
    </ToggleGroup>
  )
}
