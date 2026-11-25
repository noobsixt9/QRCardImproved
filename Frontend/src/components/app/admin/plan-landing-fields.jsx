import { useState } from "react"
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react"
import { CUSTOM_TARGET, MARKETING_MAX, previewPlan } from "@/components/app/admin/plan-admin"
import { PricingCard } from "@/components/landing/pricing-card"
import { hasAnnualPrice } from "@/components/landing/pricing-plans"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { LANG_NE, languageProps, translate } from "@/i18n/language"
import landingEn from "@/i18n/landing.en"
import landingNe from "@/i18n/landing.ne"

const LANDING_TEXT = { en: landingEn, ne: landingNe }
const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "ne", name: "Nepali" },
]

/** The feature lines of one language: add, remove, and move a line up or down. */
function FeatureLines({ lang, name, lines, max, error, onChange }) {
  const id = `plan-features-${lang}`
  const set = (index, value) => onChange(lines.map((line, i) => (i === index ? value : line)))
  const remove = (index) => onChange(lines.filter((_, i) => i !== index))
  const move = (index, step) => {
    const next = [...lines]
    const [line] = next.splice(index, 1)
    next.splice(index + step, 0, line)
    onChange(next)
  }

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel id={`${id}-label`}>Feature Lines ({name})</FieldLabel>
      <ul className="flex flex-col gap-2" aria-labelledby={`${id}-label`}>
        {lines.map((line, index) => (
          // Lines have no identity of their own: the position is the key, and each input is controlled.
          <li key={index} className="flex items-center gap-1">
            <Input
              className="h-9 min-w-0 flex-1" maxLength={max.feature} value={line} lang={lang}
              aria-label={`${name} feature line ${index + 1}`}
              onChange={(event) => set(index, event.target.value)}
            />
            <Button type="button" variant="ghost" size="icon-sm" disabled={index === 0} aria-label={`Move ${name} line ${index + 1} up`} onClick={() => move(index, -1)}>
              <ArrowUp />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" disabled={index === lines.length - 1} aria-label={`Move ${name} line ${index + 1} down`} onClick={() => move(index, 1)}>
              <ArrowDown />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${name} line ${index + 1}`} onClick={() => remove(index)}>
              <X />
            </Button>
          </li>
        ))}
      </ul>
      <Button type="button" variant="outline" size="sm" className="w-fit rounded-full" disabled={lines.length >= max.features} onClick={() => onChange([...lines, ""])}>
        <Plus data-icon="inline-start" />
        Add Line
      </Button>
      {error
        ? <FieldError>{error}</FieldError>
        : <FieldDescription>Up to {max.features} lines, {max.feature} characters each.</FieldDescription>}
    </Field>
  )
}

/** The pricing card exactly as the landing page draws it, from the form as it stands. */
function LandingPreview({ form }) {
  const [lang, setLang] = useState("en")
  const [annual, setAnnual] = useState(false)
  const plan = previewPlan(form)
  const yearly = hasAnnualPrice(plan)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-sans text-sm font-semibold tracking-tight">Preview</h4>
        <div className="flex flex-wrap items-center gap-2">
          {yearly && (
            <ToggleGroup type="single" variant="outline" size="sm" value={annual ? "annual" : "monthly"} onValueChange={(v) => v && setAnnual(v === "annual")} aria-label="Preview billing period">
              <ToggleGroupItem value="monthly" className="px-2.5 text-xs">Monthly</ToggleGroupItem>
              <ToggleGroupItem value="annual" className="px-2.5 text-xs">Annual</ToggleGroupItem>
            </ToggleGroup>
          )}
          <ToggleGroup type="single" variant="outline" size="sm" value={lang} onValueChange={(v) => v && setLang(v)} aria-label="Preview language">
            <ToggleGroupItem value="en" className="px-2.5 text-xs">EN</ToggleGroupItem>
            <ToggleGroupItem value="ne" className="px-2.5 text-xs" aria-label="Nepali">ने</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>
      <div {...languageProps(lang)}>
        <PricingCard
          plan={plan}
          featured={plan.badge === "BEST_VALUE"}
          annual={annual && yearly}
          t={(key) => translate(LANDING_TEXT, lang, key)}
          isNepali={lang === LANG_NE}
          preview
        />
      </div>
      {!form.show_on_landing && (
        <p className="text-xs text-pretty text-muted-foreground">Not shown on the landing page.</p>
      )}
    </div>
  )
}

/**
 * The "Landing Page Text" part of the plan dialog: Nepali name, both descriptions, feature
 * lines and button label per language, the button's target, and the live preview.
 * `set(name, value)` changes one form field; the English name is the plan's own name, above.
 */
export function PlanLandingFields({ form, config, errors, set }) {
  const max = config.marketing_max || MARKETING_MAX
  const targets = config.cta_targets || []
  const invalid = (name) => (errors[name] ? true : undefined)
  const targetValue = form.cta_custom ? CUSTOM_TARGET : form.cta_href

  const chooseTarget = (value) => {
    if (value === CUSTOM_TARGET) set("cta_custom", true)
    else { set("cta_custom", false); set("cta_href", value) }
  }

  return (
    <FieldSet>
      <FieldLegend>Landing Page Text</FieldLegend>
      <FieldDescription>Empty Nepali fields fall back to English.</FieldDescription>
      <div className="flex flex-col gap-6">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="grid gap-5 sm:grid-cols-2">
            {LANGUAGES.map(({ code, name }) => {
              const ne = code === "ne"
              const descriptionKey = ne ? "description_ne" : "description"
              return (
                <FieldGroup key={code} className="gap-4">
                  <h4 className="font-sans text-sm font-semibold tracking-tight">{name}</h4>
                  {ne && (
                    <Field data-invalid={invalid("name_ne")}>
                      <FieldLabel htmlFor="plan-name-ne">Name (Nepali)</FieldLabel>
                      <Input id="plan-name-ne" className="h-10" lang="ne" maxLength={max.name} value={form.name_ne} onChange={(event) => set("name_ne", event.target.value)} aria-invalid={invalid("name_ne")} />
                      {errors.name_ne && <FieldError>{errors.name_ne}</FieldError>}
                    </Field>
                  )}
                  <Field data-invalid={invalid(descriptionKey)}>
                    <FieldLabel htmlFor={`plan-description-${code}`}>Description ({name})</FieldLabel>
                    <Textarea
                      id={`plan-description-${code}`} rows={3} lang={code} maxLength={max.description}
                      placeholder={ne ? undefined : "One sentence under the price"}
                      value={form[descriptionKey]} onChange={(event) => set(descriptionKey, event.target.value)} aria-invalid={invalid(descriptionKey)}
                    />
                    {errors[descriptionKey] && <FieldError>{errors[descriptionKey]}</FieldError>}
                  </Field>
                  <FeatureLines
                    lang={code} name={name} lines={form[`features_${code}`]} max={max} error={errors[`features_${code}`]}
                    onChange={(lines) => set(`features_${code}`, lines)}
                  />
                  <Field data-invalid={invalid(`cta_${code}`)}>
                    <FieldLabel htmlFor={`plan-cta-${code}`}>Button Label ({name})</FieldLabel>
                    <Input
                      id={`plan-cta-${code}`} className="h-10" lang={code} maxLength={max.cta} placeholder={ne ? undefined : "e.g. Get Started Free"}
                      value={form[`cta_${code}`]} onChange={(event) => set(`cta_${code}`, event.target.value)} aria-invalid={invalid(`cta_${code}`)}
                    />
                    {errors[`cta_${code}`] && <FieldError>{errors[`cta_${code}`]}</FieldError>}
                  </Field>
                </FieldGroup>
              )
            })}
          </div>

          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="plan-cta-target">Button Target</FieldLabel>
              <Select value={targetValue} onValueChange={chooseTarget}>
                <SelectTrigger id="plan-cta-target" className="h-10 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {targets.map((target) => <SelectItem key={target.href} value={target.href}>{target.label} ({target.href})</SelectItem>)}
                    <SelectItem value={CUSTOM_TARGET}>Another In-App Path</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            {form.cta_custom && (
              <Field data-invalid={invalid("cta_href")}>
                <FieldLabel htmlFor="plan-cta-href">In-App Path</FieldLabel>
                <Input
                  id="plan-cta-href" className="h-10 font-mono" placeholder="/card-design" maxLength={max.href} spellCheck={false} autoCapitalize="none"
                  value={form.cta_href} onChange={(event) => set("cta_href", event.target.value)} aria-invalid={invalid("cta_href")}
                />
                {errors.cta_href
                  ? <FieldError>{errors.cta_href}</FieldError>
                  : <FieldDescription>Starts with a single &quot;/&quot;. Links to other sites are not allowed.</FieldDescription>}
              </Field>
            )}
          </FieldGroup>
        </div>

        <LandingPreview form={form} />
      </div>
    </FieldSet>
  )
}
