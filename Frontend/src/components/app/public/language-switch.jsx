import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { LANG_EN, LANG_NE, NE_FONT_STYLE } from "@/i18n/language"
import { usePublicText } from "@/i18n/use-public-text"

/** The EN | ने switch in the public profile's top bar. */
export function LanguageSwitch({ tone }) {
  const { lang, setLang, t } = usePublicText()
  // On an owner-chosen theme the selected side takes the theme's accent, so it reads on any surface.
  const itemStyle = (value) => {
    if (!tone.themed) return undefined
    return value === lang ? { ...tone.primaryButton, borderColor: tone.accent } : tone.line
  }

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
    >
      <ToggleGroupItem value={LANG_EN} lang="en" aria-label={t("language.english")} className="px-2 text-xs" style={itemStyle(LANG_EN)}>
        EN
      </ToggleGroupItem>
      <ToggleGroupItem
        value={LANG_NE}
        lang="ne"
        aria-label={t("language.nepali")}
        className="px-2 text-xs"
        style={{ ...NE_FONT_STYLE, ...itemStyle(LANG_NE) }}
      >
        ने
      </ToggleGroupItem>
    </ToggleGroup>
  )
}
