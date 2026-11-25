import { useState } from "react"
import {
  Building2, CalendarDays, Copy, ExternalLink, Mail, MapPin, MessageSquare, Pencil, Phone, Smartphone, Sparkles, Trash2,
} from "lucide-react"
import { toast } from "sonner"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { CONTACT_TAGS } from "@/data/sample"
import { useContactsErrorText, useContactsText } from "@/i18n/use-contacts-text"
import { aiApi } from "@/services/saasApi"
import { PlanRemaining } from "@/components/app/plans/plan-remaining"
import { usePlanLimit } from "@/components/app/plans/use-plan-limit"
import { formatDayText } from "./follow-up"
import { FollowUpBlock } from "./follow-up-block"
import {
  SOURCE_ICONS, addedDateText, addedText, copyText, downloadVCard, initialsOf, roleLineText, sourceText, tagText,
} from "./contact-utils"
import { LiveCardLink } from "./live-card-link"

const NOTE_LIMIT = 500

/**
 * The side panel for one contact: details, tags, private note,
 * AI Follow-Up Copilot, and "Save to Phone".
 */
export function ContactSheet({ open, onOpenChange, contact, onUpdate, onEdit, onDelete }) {
  const { t } = useContactsText()
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        {contact ? (
          <ContactPanel contact={contact} onUpdate={onUpdate} onEdit={onEdit} onDelete={onDelete} />
        ) : (
          <SheetHeader>
            <SheetTitle>{t("sheet.title")}</SheetTitle>
            <SheetDescription>{t("sheet.unavailable")}</SheetDescription>
          </SheetHeader>
        )}
      </SheetContent>
    </Sheet>
  )
}

function ContactPanel({ contact, onUpdate, onEdit, onDelete }) {
  const { t, lang } = useContactsText()
  const errorText = useContactsErrorText()
  const [draft, setDraft] = useState(contact.note || "")
  const [base, setBase] = useState(`${contact.id}:${contact.note || ""}`)
  const [channel, setChannel] = useState("whatsapp")
  const [aiDraft, setAiDraft] = useState({ subject: "", message: "" })
  const [aiLoading, setAiLoading] = useState(false)
  const followUpPlan = usePlanLimit("ai_followup")

  const current = `${contact.id}:${contact.note || ""}`
  if (base !== current) {
    setBase(current)
    setDraft(contact.note || "")
    setAiDraft({ subject: "", message: "" })
  }

  const dirty = draft.trim() !== (contact.note || "")
  const SourceIcon = SOURCE_ICONS[contact.source]
  const subtitle = roleLineText(contact, t)

  // `kind` is what was copied: email | phone | company | followUp | followUpMessage.
  const copy = async (kind, value) => {
    if (await copyText(value)) toast.success(t(`toast.copied.${kind}`))
    else toast.error(t(`toast.copyFailed.${kind}`))
  }

  const saveNote = () => {
    onUpdate({ note: draft.trim() })
    toast.success(draft.trim() ? t("toast.noteSaved") : t("toast.noteCleared"))
  }

  const setTags = (next) => {
    const tags = CONTACT_TAGS.filter((tag) => next.includes(tag))
    const added = tags.find((tag) => !contact.tags.includes(tag))
    const removed = contact.tags.find((tag) => !tags.includes(tag))
    onUpdate({ tags })
    if (added) toast.success(t("toast.tagged", { name: contact.name, tag: tagText(added, t) }))
    else if (removed) toast.success(t("toast.untagged", { name: contact.name, tag: tagText(removed, t) }))
  }

  const saveToPhone = () => {
    downloadVCard(contact)
    toast.success(t("toast.vcardDownloaded"))
  }

  const draftFollowUp = async () => {
    try {
      setAiLoading(true)
      const res = await aiApi.generateFollowUp({
        name: contact.name,
        role: contact.role,
        company: contact.company,
        note: draft.trim() || contact.note,
        channel,
      })
      setAiDraft({ subject: res.subject || "", message: res.message || "" })
      // Over the month's plan allowance the server sends its standard message instead, and says so.
      if (res.plan_limit) followUpPlan.notify(res.plan_limit)
      else { toast.success(t("toast.drafted")); followUpPlan.refresh() }
    } catch (err) {
      toast.error(errorText(err, "toast.draftFailed"))
    } finally {
      setAiLoading(false)
    }
  }

  const openDirect = () => {
    if (!aiDraft.message) return
    if (channel === "whatsapp") {
      const digits = (contact.phone || "").replace(/\D/g, "")
      const url = digits
        ? `https://wa.me/${digits}?text=${encodeURIComponent(aiDraft.message)}`
        : `https://wa.me/?text=${encodeURIComponent(aiDraft.message)}`
      window.open(url, "_blank", "noopener")
    } else if (channel === "email") {
      const subject = encodeURIComponent(aiDraft.subject || `Great connecting, ${contact.name}`)
      const body = encodeURIComponent(aiDraft.message)
      window.location.href = `mailto:${contact.email || ""}?subject=${subject}&body=${body}`
    } else {
      copy("followUpMessage", aiDraft.message)
    }
  }

  return (
    <>
      <SheetHeader className="gap-4 pr-12">
        <div className="flex items-center gap-3">
          <Avatar size="lg">
            <AvatarFallback className="font-medium">{initialsOf(contact.name)}</AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col gap-0.5">
            <SheetTitle className="truncate font-sans text-lg font-semibold tracking-tight">{contact.name}</SheetTitle>
            <SheetDescription className="truncate">{subtitle || t("sheet.noRole")}</SheetDescription>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline">
            {SourceIcon && <SourceIcon data-icon="inline-start" />}
            {sourceText(contact.source, t)}
          </Badge>
          <Badge variant="outline">
            <CalendarDays data-icon="inline-start" />
            {addedText(contact, t, lang)}
          </Badge>
          <LiveCardLink contact={contact} className="h-6 rounded-full px-2.5" />
        </div>
      </SheetHeader>

      <Separator />

      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
        <section aria-labelledby="contact-details-heading" className="flex flex-col gap-2">
          <h3 id="contact-details-heading" className="font-sans text-sm font-medium tracking-tight">{t("sheet.details")}</h3>
          <dl className="flex flex-col divide-y rounded-xl border">
            <Detail icon={Mail} label={t("sheet.email")} value={contact.email} href={contact.email ? `mailto:${contact.email}` : undefined} empty={t("sheet.notGiven")} copyLabel={t("sheet.copyEmail")} onCopy={() => copy("email", contact.email)} />
            <Detail icon={Phone} label={t("sheet.phone")} value={contact.phone} href={contact.phone ? `tel:${contact.phone.replace(/[^\d+]/g, "")}` : undefined} empty={t("sheet.notGiven")} copyLabel={t("sheet.copyPhone")} onCopy={() => copy("phone", contact.phone)} />
            <Detail icon={Building2} label={t("sheet.company")} value={contact.company} empty={t("sheet.notGiven")} copyLabel={t("sheet.copyCompany")} onCopy={() => copy("company", contact.company)} />
            <Detail icon={CalendarDays} label={t("sheet.added")} value={addedDateText(contact, t, lang)} empty={t("sheet.notGiven")} />
          </dl>
        </section>

        <section aria-labelledby="contact-met-heading" className="flex flex-col gap-2">
          <h3 id="contact-met-heading" className="font-sans text-sm font-medium tracking-tight">{t("sheet.whereMet")}</h3>
          <dl className="flex flex-col divide-y rounded-xl border">
            <Detail icon={MapPin} label={t("sheet.metAt")} value={contact.metAt} empty={t("sheet.notRecorded")} />
            <Detail icon={CalendarDays} label={t("sheet.metOn")} value={formatDayText(contact.metOn, t, lang)} empty={t("sheet.notRecorded")} />
          </dl>
        </section>

        {/* Keyed by contact so a half-picked date never carries over to the next person. */}
        <FollowUpBlock key={contact.id} contact={contact} onUpdate={onUpdate} />

        {/* AI Follow-Up Copilot */}
        <section aria-labelledby="ai-followup-heading" className="flex flex-col gap-3 rounded-xl border border-signal/25 bg-muted/35 p-3.5">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <h3 id="ai-followup-heading" className="flex items-center gap-1.5 font-sans text-sm font-medium tracking-tight">
                <Sparkles className="size-3.5 text-signal" aria-hidden="true" />
                {t("ai.title")}
              </h3>
              <Badge variant="secondary" className="text-[11px]">Groq AI</Badge>
            </div>
            <p className="text-xs text-pretty text-muted-foreground">{t("ai.description")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={channel}
              onValueChange={(v) => v && setChannel(v)}
            >
              <ToggleGroupItem value="whatsapp" className="px-2.5 text-xs">WhatsApp</ToggleGroupItem>
              <ToggleGroupItem value="email" className="px-2.5 text-xs">{t("ai.email")}</ToggleGroupItem>
              <ToggleGroupItem value="linkedin" className="px-2.5 text-xs">LinkedIn</ToggleGroupItem>
            </ToggleGroup>
            <Button type="button" size="sm" className="ml-auto rounded-full px-3 text-xs" onClick={draftFollowUp} disabled={aiLoading}>
              {aiLoading ? <Spinner data-icon="inline-start" /> : <Sparkles data-icon="inline-start" />}
              {aiLoading ? t("ai.drafting") : t("ai.draft")}
            </Button>
            <PlanRemaining feature="ai_followup" className="w-full text-right" />
          </div>

          {aiDraft.message && (
            <div className="flex flex-col gap-2">
              {aiDraft.subject && (
                <p className="rounded-lg border bg-background px-2.5 py-1.5 text-xs font-medium">
                  {t("ai.subject", { subject: aiDraft.subject })}
                </p>
              )}
              <Textarea
                rows={4}
                value={aiDraft.message}
                onChange={(e) => setAiDraft((prev) => ({ ...prev, message: e.target.value }))}
                className="bg-background text-xs leading-relaxed"
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" className="flex-1 rounded-full text-xs" onClick={() => copy("followUp", aiDraft.message)}>
                  <Copy data-icon="inline-start" />
                  {t("ai.copy")}
                </Button>
                <Button type="button" size="sm" className="flex-1 rounded-full text-xs" onClick={openDirect}>
                  {channel === "whatsapp" ? <MessageSquare data-icon="inline-start" /> : <ExternalLink data-icon="inline-start" />}
                  {channel === "whatsapp" ? t("ai.openWhatsApp") : channel === "email" ? t("ai.openMail") : t("ai.copyForLinkedIn")}
                </Button>
              </div>
            </div>
          )}
        </section>

        <FieldGroup>
          <Field>
            <FieldLabel id="sheet-tags-label">{t("sheet.tags")}</FieldLabel>
            <ToggleGroup
              type="multiple"
              variant="outline"
              aria-labelledby="sheet-tags-label"
              value={contact.tags}
              onValueChange={setTags}
              className="flex-wrap"
            >
              {CONTACT_TAGS.map((tag) => (
                <ToggleGroupItem key={tag} value={tag}>{tagText(tag, t)}</ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>

          <Field>
            <FieldLabel htmlFor="sheet-note">{t("sheet.note")}</FieldLabel>
            <Textarea
              id="sheet-note"
              rows={4}
              maxLength={NOTE_LIMIT}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t("sheet.notePlaceholder")}
            />
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <FieldDescription className="tabular-nums">
                {t(dirty ? "sheet.noteUnsaved" : "sheet.notePrivate", { count: draft.length, limit: NOTE_LIMIT })}
              </FieldDescription>
              <div className="flex shrink-0 items-center gap-2">
                {dirty && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(contact.note || "")}>{t("sheet.discard")}</Button>
                )}
                <Button type="button" size="sm" disabled={!dirty} onClick={saveNote}>{t("sheet.saveNote")}</Button>
              </div>
            </div>
          </Field>
        </FieldGroup>
      </div>

      <SheetFooter className="border-t">
        <Button onClick={saveToPhone}>
          <Smartphone data-icon="inline-start" />
          {t("sheet.saveToPhone")}
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={onEdit}>
            <Pencil data-icon="inline-start" />
            {t("sheet.edit")}
          </Button>
          <Button variant="destructive" onClick={onDelete}>
            <Trash2 data-icon="inline-start" />
            {t("sheet.delete")}
          </Button>
        </div>
      </SheetFooter>
    </>
  )
}

function Detail({ icon: Icon, label, value, href, onCopy, copyLabel, empty }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="truncate text-sm">
          {!value ? (
            <span className="text-muted-foreground">{empty}</span>
          ) : href ? (
            <a href={href} className="underline-offset-4 hover:underline">{value}</a>
          ) : value}
        </dd>
      </div>
      {value && onCopy && (
        <Button variant="ghost" size="icon-sm" onClick={onCopy} aria-label={copyLabel}>
          <Copy />
        </Button>
      )}
    </div>
  )
}
