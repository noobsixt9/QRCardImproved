import { useState } from "react"
import { Copy, Info, Send, Upload } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { usePlansText } from "@/i18n/use-plans-text"
import { useTeamsText } from "@/i18n/use-teams-text"
import { teamsApi } from "@/services/saasApi"
import { BULK_LIMIT, copyText, inviteUrl, parseMemberList } from "./team-utils"
import { useTeamActionErrorText } from "./use-team-plan-text"

const EMPTY_MEMBER = { name: "", email: "", job_title: "", role: "MEMBER" }

/** Invites one person. `onInvited({ member, invite_token, email_sent })`. */
export function AddMemberDialog({ open, onOpenChange, teamId, onInvited }) {
  const { t } = useTeamsText()
  const errorText = useTeamActionErrorText()
  const [form, setForm] = useState(EMPTY_MEMBER)
  const [saving, setSaving] = useState(false)
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }))

  const submit = async (event) => {
    event.preventDefault()
    if (!form.name.trim() || !form.email.trim()) {
      toast.error(t("add.required"))
      return
    }
    try {
      setSaving(true)
      const result = await teamsApi.addMember(teamId, form)
      setForm(EMPTY_MEMBER)
      onOpenChange(false)
      onInvited(result)
    } catch (err) {
      toast.error(errorText(err, "add.failed"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("add.title")}</DialogTitle>
          <DialogDescription>{t("add.description")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="tm-name">{t("add.name")}</FieldLabel>
              <Input id="tm-name" required maxLength={100} value={form.name} onChange={set("name")} placeholder={t("add.namePlaceholder")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="tm-email">{t("add.email")}</FieldLabel>
              <Input id="tm-email" type="email" required maxLength={120} value={form.email} onChange={set("email")} placeholder={t("add.emailPlaceholder")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="tm-title">{t("add.jobTitle")}</FieldLabel>
                <Input id="tm-title" maxLength={100} value={form.job_title} onChange={set("job_title")} placeholder={t("add.jobTitlePlaceholder")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="tm-role">{t("add.role")}</FieldLabel>
                <Select value={form.role} onValueChange={(role) => setForm((current) => ({ ...current, role }))}>
                  <SelectTrigger id="tm-role"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MEMBER">{t("role.MEMBER")}</SelectItem>
                    <SelectItem value="ADMIN">{t("role.ADMIN")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-full" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
            <Button type="submit" className="rounded-full px-5" disabled={saving}>
              <Send data-icon="inline-start" />
              {saving ? t("add.submitting") : t("add.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Invites a pasted list. `onImported({ team, invited, skipped, email_configured })`. */
export function BulkImportDialog({ open, onOpenChange, teamId, onImported }) {
  const { t } = useTeamsText()
  const errorText = useTeamActionErrorText()
  const [text, setText] = useState("")
  const [saving, setSaving] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    const members = parseMemberList(text)
    if (!members.length) {
      toast.error(t("bulk.invalid"))
      return
    }
    if (members.length > BULK_LIMIT) {
      toast.error(t("bulk.tooMany"))
      return
    }
    try {
      setSaving(true)
      const result = await teamsApi.bulkMembers(teamId, members)
      setText("")
      onOpenChange(false)
      onImported(result)
    } catch (err) {
      toast.error(errorText(err, "bulk.failed"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("bulk.title")}</DialogTitle>
          <DialogDescription>{t("bulk.description")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Textarea
            rows={6}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t("bulk.placeholder")}
            aria-label={t("bulk.title")}
            className="font-mono text-xs"
          />
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-full" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
            <Button type="submit" className="rounded-full px-5" disabled={saving}>
              <Upload data-icon="inline-start" />
              {saving ? t("bulk.submitting") : t("bulk.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Shows the invitation links the server has just handed over, which it does only once.
 * `result`: { invited: [{ name, email, token }], emailSent?: boolean, emailConfigured?: boolean, skipped?: number,
 * noSeat?: number, seatLimit?: { used, limit, source } } (`noSeat`: left out because the team had no free seat).
 */
export function InviteLinksDialog({ result, onClose }) {
  const { t } = useTeamsText()
  const { t: planText } = usePlansText()
  const invited = result?.invited || []
  const single = invited.length === 1 ? invited[0] : null
  const emailed = single ? result.emailSent === true : result?.emailConfigured === true

  const copy = async (value, doneKey) => {
    if (await copyText(value)) toast.success(t(doneKey))
    else toast.error(t("members.copyFailed"))
  }
  const allLinks = invited.map((person) => `${person.name} <${person.email}>: ${inviteUrl(person.token)}`).join("\n")

  return (
    <Dialog open={Boolean(result)} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{single ? t("invited.title") : t("invited.titleMany", { count: invited.length })}</DialogTitle>
          <DialogDescription>
            {single
              ? t(emailed ? "invited.emailSent" : "invited.emailNotSent", { email: single.email })
              : t(emailed ? "invited.manyEmail" : "invited.manyNoEmail")}
          </DialogDescription>
        </DialogHeader>

        {single ? (
          <Field>
            <FieldLabel htmlFor="tm-invite-link">{t("invited.linkLabel")}</FieldLabel>
            <div className="flex gap-2">
              <Input id="tm-invite-link" readOnly value={inviteUrl(single.token)} className="font-mono text-xs" onFocus={(event) => event.target.select()} />
              <Button type="button" variant="outline" className="shrink-0 rounded-full" onClick={() => copy(inviteUrl(single.token), "members.inviteCopied")}>
                <Copy data-icon="inline-start" />
                {t("common.copy")}
              </Button>
            </div>
          </Field>
        ) : invited.length > 0 ? (
          <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-lg border p-2 text-sm">
            {invited.map((person) => (
              <li key={person.email} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{person.name} <span className="text-muted-foreground">· {person.email}</span></span>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`${t("members.copyInvite")}: ${person.name}`} onClick={() => copy(inviteUrl(person.token), "members.inviteCopied")}>
                  <Copy />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}

        {result?.skipped > 0 && <p className="text-sm text-muted-foreground">{t("invited.skipped", { count: result.skipped })}</p>}
        {result?.noSeat > 0 && (
          <p className="text-sm font-medium text-pretty text-destructive">
            {planText(result.seatLimit?.source === "plan" ? "teamplan.bulk.noSeat.plan" : "teamplan.bulk.noSeat.free", { count: result.noSeat, limit: result.seatLimit?.limit ?? "" })}
          </p>
        )}

        <Alert>
          <Info />
          <AlertDescription>{t("invited.once")}</AlertDescription>
        </Alert>

        <DialogFooter>
          {!single && invited.length > 0 && (
            <Button type="button" variant="outline" className="rounded-full" onClick={() => copy(allLinks, "invited.allCopied")}>
              <Copy data-icon="inline-start" />
              {t("invited.copyAll")}
            </Button>
          )}
          <Button type="button" className="rounded-full px-5" onClick={onClose}>{t("common.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
