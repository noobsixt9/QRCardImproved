import { useState } from "react"
import { Check } from "lucide-react"
import { UsernameHint } from "@/components/app/auth/username-hint"
import { useUsernameCheck } from "@/components/app/auth/use-username-check"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { THEMES } from "@/data/sample"
import { useLinks } from "@/data/store"
import { useCardsText } from "@/i18n/use-cards-text"
import { useIdentityText } from "@/i18n/use-identity-text"
import { cleanUsernameInput } from "@/lib/username-rules"
import { accentChoices, accentName, accentOf, nextAccent } from "./card-accent"
import { CardFace } from "./card-face"
import { CardPreview } from "./card-preview"
import { PUBLIC_HOST, SHOW_KEYS, cardPayload, formValues, suggestUsername, validateCard } from "./card-utils"
import { useCardPreview } from "./use-card-preview"

/**
 * Create or edit a card. `card` is the one being edited, or null for a new one; `template`
 * (the primary card) supplies the starting name, title and company for a new card.
 * `onSave(payload)` resolves when saved, or rejects with the request's error.
 */
export function CardDialog({ open, onOpenChange, card, template, cards, onSave }) {
  const { t, containerProps } = useCardsText()
  const primary = Boolean(card?.primary)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl" {...containerProps()}>
        <DialogHeader>
          <DialogTitle>{primary ? t("editor.primaryTitle") : card ? t("editor.editTitle", { card: card.label }) : t("editor.newTitle")}</DialogTitle>
          <DialogDescription className={primary ? "sr-only" : undefined}>{primary ? t("editor.primaryTitle") : t("editor.description")}</DialogDescription>
        </DialogHeader>
        {/* The form mounts with the dialog, so it starts fresh every time it opens. */}
        <CardForm key={card?.id || "new"} card={card} template={template} cardCount={cards.length} onSave={onSave} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function CardForm({ card, template, cardCount, onSave, onCancel }) {
  const { t } = useCardsText()
  const { t: ti } = useIdentityText()
  const primary = Boolean(card?.primary)
  const [values, setValues] = useState(() => formValues(card, template, nextAccent(cardCount)))
  // On a new card the address follows the label until the owner types their own.
  const [usernameTouched, setUsernameTouched] = useState(Boolean(card))
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState("basics")
  const [links] = useLinks()

  // The card's own current address needs no "is it free" check.
  const ownAddress = Boolean(card) && values.username === card.username
  const check = useUsernameCheck(primary || ownAddress ? "" : values.username)
  const preview = useCardPreview(values, !primary)

  const set = (key, value) => {
    setValues((v) => ({
      ...v,
      [key]: value,
      ...(key === "label" && !usernameTouched ? { username: suggestUsername(template?.username, value) } : null),
    }))
    if (Object.keys(errors).length) setErrors({})
    if (serverError) setServerError(null)
  }
  const setShow = (key, shown) => set("show", { ...values.show, [key]: shown })

  const message = (key) => (key ? (key.startsWith("username.") ? ti(key) : t(key)) : "")

  const submit = async (event) => {
    event.preventDefault()
    const found = validateCard(values, { primary })
    if (!primary && !ownAddress && check.state === "unavailable") found.username = `username.${check.reason}`
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) {
      setTab(["bio", "phone", "email", "website", "address"].includes(first) ? "content" : "basics")
      return
    }
    try {
      setSaving(true)
      await onSave(cardPayload(values, { primary }))
    } catch (err) {
      const code = err?.body?.code
      if (code === "USERNAME_TAKEN" || code === "USERNAME_INVALID") {
        setServerError({ field: "username", text: err.body.reason ? ti(`username.${err.body.reason}`) : t(`error.${code}`) })
        setTab("basics")
      }
    } finally {
      setSaving(false)
    }
  }

  const text = (key, label, props = {}, help) => (
    <Field data-invalid={Boolean(errors[key])}>
      <FieldLabel htmlFor={`card-${key}`}>{label}</FieldLabel>
      <Input
        id={`card-${key}`}
        name={key}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
        autoComplete="off"
        aria-invalid={Boolean(errors[key])}
        {...props}
      />
      {errors[key] ? <FieldError>{message(errors[key])}</FieldError> : help ? <FieldDescription>{help}</FieldDescription> : null}
    </Field>
  )

  const footer = (
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>{t("action.cancel")}</Button>
      <Button type="submit" disabled={saving}>{saving ? t("editor.saving") : card ? t("editor.save") : t("editor.create")}</Button>
    </DialogFooter>
  )

  if (primary) {
    return (
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FieldGroup>{text("label", t("field.label"), { maxLength: 30, required: true }, t("field.labelHelp"))}</FieldGroup>
        {footer}
      </form>
    )
  }

  const usernameError = serverError?.field === "username" ? serverError.text : errors.username ? message(errors.username) : ""
  const pickLinks = Array.isArray(values.link_ids)

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_17rem]">
        <Tabs value={tab} onValueChange={setTab} className="min-w-0 gap-4">
          <TabsList className="h-auto w-full flex-wrap justify-start sm:w-fit">
            <TabsTrigger value="basics">{t("editor.tab.basics")}</TabsTrigger>
            <TabsTrigger value="content">{t("editor.tab.content")}</TabsTrigger>
            <TabsTrigger value="preview" className="md:hidden">{t("editor.tab.preview")}</TabsTrigger>
          </TabsList>

          <TabsContent value="basics">
            <FieldGroup>
              <div className="grid gap-5 sm:grid-cols-2">
                {text("label", t("field.label"), { placeholder: t("field.labelPlaceholder"), maxLength: 30, required: true }, t("field.labelHelp"))}
                {text("name", t("field.name"), { maxLength: 100, required: true })}
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                {text("title", t("field.title"), { maxLength: 100 }, t("field.optional"))}
                {text("company", t("field.company"), { maxLength: 100 }, t("field.optional"))}
              </div>

              <Field data-invalid={Boolean(usernameError)}>
                <FieldLabel htmlFor="card-username">{t("field.username")}</FieldLabel>
                <InputGroup>
                  <InputGroupAddon>
                    <InputGroupText>{PUBLIC_HOST}</InputGroupText>
                  </InputGroupAddon>
                  <InputGroupInput
                    id="card-username"
                    name="username"
                    lang="en"
                    value={values.username}
                    onChange={(e) => { setUsernameTouched(true); set("username", cleanUsernameInput(e.target.value)) }}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={20}
                    aria-invalid={Boolean(usernameError)}
                  />
                </InputGroup>
                {!ownAddress && <UsernameHint username={values.username} check={check} error={usernameError} />}
                <FieldDescription>{t("field.usernameHelp")}</FieldDescription>
              </Field>

              <Field>
                <FieldTitle id="card-theme-label">{t("field.theme")}</FieldTitle>
                <ToggleGroup type="single" variant="outline" aria-labelledby="card-theme-label" value={values.theme} onValueChange={(theme) => theme && set("theme", theme)} className="flex-wrap justify-start">
                  {THEMES.map((theme) => (
                    <ToggleGroupItem key={theme.id} value={theme.id} className="gap-2 px-3">
                      <span className="size-4 rounded-full border" style={{ backgroundColor: theme.background }} aria-hidden="true" />
                      {theme.name}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Field>

              <Field>
                <FieldTitle id="card-accent-label">{t("field.accent")}</FieldTitle>
                <ToggleGroup type="single" aria-labelledby="card-accent-label" value={values.accent} onValueChange={(accent) => accent && set("accent", accent)} className="flex-wrap justify-start">
                  {accentChoices(card?.accent).map((hex) => {
                    const { ink } = accentOf({ accent: hex })
                    return (
                      <ToggleGroupItem
                        key={hex}
                        value={hex}
                        aria-label={t("field.accentChoice", { colour: accentName(hex) })}
                        title={accentName(hex)}
                        className="size-9 min-w-9 rounded-full p-0 ring-offset-2 ring-offset-popover data-[state=on]:ring-2 data-[state=on]:ring-ring"
                      >
                        {/* The swatch is the card's own colour, so it is set inline. */}
                        <span className="flex size-7 items-center justify-center rounded-full border" style={{ backgroundColor: hex, color: ink }}>
                          {values.accent === hex && <Check className="size-3.5" />}
                        </span>
                      </ToggleGroupItem>
                    )
                  })}
                </ToggleGroup>
              </Field>
            </FieldGroup>
          </TabsContent>

          <TabsContent value="content">
            <FieldGroup>
              <Field data-invalid={Boolean(errors.bio)}>
                <FieldLabel htmlFor="card-bio">{t("content.bio")}</FieldLabel>
                <Textarea id="card-bio" value={values.bio} maxLength={500} rows={3} onChange={(e) => set("bio", e.target.value)} aria-invalid={Boolean(errors.bio)} />
                {errors.bio && <FieldError>{message(errors.bio)}</FieldError>}
              </Field>
              <div className="grid gap-5 sm:grid-cols-2">
                {text("phone", t("content.phone"), { maxLength: 30, inputMode: "tel" }, t("content.phoneHelp"))}
                {text("email", t("content.email"), { maxLength: 254, inputMode: "email", autoCapitalize: "none" })}
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                {text("website", t("content.website"), { maxLength: 200, inputMode: "url", autoCapitalize: "none", placeholder: "https://" })}
                {text("address", t("content.address"), { maxLength: 200 })}
              </div>

              <FieldSet>
                <FieldLegend variant="label">{t("show.title")}</FieldLegend>
                <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  {SHOW_KEYS.map((key) => (
                    <Field key={key} orientation="horizontal" className={key === "details" ? "sm:col-span-2" : undefined}>
                      <FieldLabel htmlFor={`card-show-${key}`} className="flex-1 font-normal">{t(`show.${key}`)}</FieldLabel>
                      <Switch id={`card-show-${key}`} checked={values.show[key] !== false} onCheckedChange={(shown) => setShow(key, shown)} />
                    </Field>
                  ))}
                </div>
              </FieldSet>

              {values.show.links !== false && (
                <FieldSet>
                  <FieldLegend variant="label">{t("links.title")}</FieldLegend>
                  {links.length === 0 ? (
                    <FieldDescription>{t("links.none")}</FieldDescription>
                  ) : (
                    <>
                      <ToggleGroup
                        type="single"
                        variant="outline"
                        value={pickLinks ? "pick" : "all"}
                        onValueChange={(mode) => mode && set("link_ids", mode === "pick" ? links.filter((link) => link.active !== false).map((link) => link.id) : null)}
                        className="flex-wrap justify-start"
                      >
                        <ToggleGroupItem value="all" className="px-3">{t("links.all")}</ToggleGroupItem>
                        <ToggleGroupItem value="pick" className="px-3">{t("links.pick")}</ToggleGroupItem>
                      </ToggleGroup>
                      {pickLinks && (
                        <div className="flex flex-col gap-2.5">
                          {links.filter((link) => link.active !== false).map((link) => (
                            <Field key={link.id} orientation="horizontal">
                              <Checkbox
                                id={`card-link-${link.id}`}
                                checked={values.link_ids.includes(link.id)}
                                onCheckedChange={(checked) => set("link_ids", checked ? [...values.link_ids, link.id] : values.link_ids.filter((id) => id !== link.id))}
                              />
                              <FieldLabel htmlFor={`card-link-${link.id}`} className="min-w-0 flex-1 truncate font-normal">{link.title}</FieldLabel>
                            </Field>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </FieldSet>
              )}
            </FieldGroup>
          </TabsContent>

          <TabsContent value="preview" className="md:hidden">
            <PreviewPanel values={values} preview={preview} />
          </TabsContent>
        </Tabs>

        <aside className="hidden md:block">
          <PreviewPanel values={values} preview={preview} />
        </aside>
      </div>
      {footer}
    </form>
  )
}

function PreviewPanel({ values, preview }) {
  const { t } = useCardsText()
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">{t("preview.title")}</p>
      <CardFace card={values} />
      <CardPreview data={preview.data} username={values.username} loading={preview.loading} failed={preview.failed} />
    </div>
  )
}
