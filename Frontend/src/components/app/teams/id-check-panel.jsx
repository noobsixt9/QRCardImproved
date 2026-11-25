import { useEffect, useState } from "react"
import { CalendarCheck, Copy, IdCard, Info, MoreHorizontal, RefreshCw, Save, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useIdcheckText } from "@/i18n/use-idcheck-text"
import { idCheckApi } from "@/services/saasApi"
import { IdCardDialog } from "./id-card"

const MEMBER_NO = /^[A-Za-z0-9][A-Za-z0-9 ./_-]{0,39}$/

/**
 * The owner's ID Check tab: the public check's switch, the team's kind, what the check shows,
 * and each member's number, last valid day and code. `teamId` is the owner's own team.
 */
export function IdCheckPanel({ teamId }) {
  const { t, containerProps, toastOptions } = useIdcheckText()
  const [state, setState] = useState({ data: null, failed: false })
  const [busy, setBusy] = useState(false)
  const [bulkDay, setBulkDay] = useState("")
  const [viewing, setViewing] = useState(null)
  const [renewing, setRenewing] = useState(null)

  useEffect(() => {
    let live = true
    idCheckApi.get(teamId)
      .then((data) => { if (live) setState({ data, failed: false }) })
      .catch(() => { if (live) setState({ data: null, failed: true }) })
    return () => { live = false }
  }, [teamId])

  if (state.failed) return <Alert variant="destructive"><AlertDescription>{t("panel.loadFailed")}</AlertDescription></Alert>
  if (!state.data) return <Skeleton className="h-72 w-full rounded-2xl" />

  const data = state.data
  const kind = data.kind === "SCHOOL" ? "SCHOOL" : "BUSINESS"
  const setData = (next) => setState({ data: next, failed: false })
  const setMember = (member) => setData({ ...data, members: data.members.map((row) => (row.id === member.id ? member : row)) })

  // Every change is one request; the server's answer replaces what is shown.
  const run = async (request, done) => {
    try {
      setBusy(true)
      const answer = await request()
      done(answer)
      return true
    } catch {
      toast.error(t("action.failed"), toastOptions)
      return false
    } finally {
      setBusy(false)
    }
  }
  const change = (payload) => run(() => idCheckApi.update(teamId, payload), setData)

  const applyValidity = (day) => run(() => idCheckApi.setValidity(teamId, day), (answer) => {
    const { changed, ...rest } = answer
    setData(rest)
    toast.success(t("bulk.done", { count: changed }), toastOptions)
  })

  const regenerate = async () => {
    const member = renewing
    setRenewing(null)
    if (!member) return
    await run(() => idCheckApi.regenerate(teamId, member.id), (updated) => {
      setMember(updated)
      toast.success(t("regenerate.done", { name: member.name }), toastOptions)
    })
  }

  const copyLink = async (member) => {
    try {
      await navigator.clipboard.writeText(member.url)
      toast.success(t("action.copied"), toastOptions)
    } catch {
      toast.error(t("action.copyFailed"), toastOptions)
    }
  }

  return (
    <div className="flex flex-col gap-5" {...containerProps()}>
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck className="size-5 text-signal" aria-hidden="true" />
            {t("panel.title")}
          </CardTitle>
          <CardDescription>{t(`panel.description.${kind}`)}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="idcheck-on">{t("switch.label")}</FieldLabel>
              </FieldContent>
              <Switch id="idcheck-on" checked={data.public_verify} disabled={busy} onCheckedChange={(on) => change({ public_verify: on })} />
            </Field>

            <Field>
              <FieldTitle id="idcheck-kind">{t("kind.label")}</FieldTitle>
              <ToggleGroup type="single" variant="outline" aria-labelledby="idcheck-kind" value={kind} disabled={busy} onValueChange={(next) => next && next !== kind && change({ kind: next })} className="flex-wrap justify-start">
                <ToggleGroupItem value="BUSINESS" className="px-3">{t("kind.BUSINESS")}</ToggleGroupItem>
                <ToggleGroupItem value="SCHOOL" className="px-3">{t("kind.SCHOOL")}</ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="idcheck-number">{t(`option.showNumber.${kind}`)}</FieldLabel>
              </FieldContent>
              <Switch id="idcheck-number" checked={data.show_member_no} disabled={busy} onCheckedChange={(on) => change({ show_member_no: on })} />
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="idcheck-former">{t("option.hideFormer")}</FieldLabel>
                <FieldDescription>{t(`option.hideFormerHelp.${kind}`)}</FieldDescription>
              </FieldContent>
              <Switch id="idcheck-former" checked={data.hide_former} disabled={busy} onCheckedChange={(on) => change({ hide_former: on })} />
            </Field>
          </FieldGroup>
          {!data.verified && (
            <p className="mt-4 flex items-start gap-2 text-xs text-pretty text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {t("verified.no")}
            </p>
          )}
        </CardContent>
      </Card>

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarCheck className="size-4 text-signal" aria-hidden="true" />
            {t("bulk.title")}
          </CardTitle>
          <CardDescription>{t("bulk.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-2">
            <Field className="w-44">
              <FieldLabel htmlFor="idcheck-bulk-day">{t("bulk.date")}</FieldLabel>
              <Input id="idcheck-bulk-day" type="date" value={bulkDay} onChange={(e) => setBulkDay(e.target.value)} />
            </Field>
            <Button type="button" disabled={busy || !bulkDay} onClick={() => applyValidity(bulkDay)}>{t("bulk.apply")}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => applyValidity(null)}>{t("bulk.clear")}</Button>
          </div>
        </CardContent>
      </Card>

      <div className="overflow-x-auto rounded-2xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("col.member")}</TableHead>
              <TableHead>{t(`col.memberNo.${kind}`)}</TableHead>
              <TableHead>{t("col.validUntil")}</TableHead>
              <TableHead>{t("col.code")}</TableHead>
              <TableHead className="text-right">{t("col.actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.members.map((member) => (
              <MemberRow
                key={`${member.id}:${member.member_no}:${member.valid_until || ""}`}
                member={member}
                teamId={teamId}
                busy={busy}
                onSaved={setMember}
                onView={() => setViewing(member)}
                onRenew={() => setRenewing(member)}
                onCopy={() => copyLink(member)}
              />
            ))}
          </TableBody>
        </Table>
      </div>

      <IdCardDialog teamId={teamId} member={viewing} onOpenChange={(open) => { if (!open) setViewing(null) }} />

      <AlertDialog open={Boolean(renewing)} onOpenChange={(open) => { if (!open) setRenewing(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("regenerate.title", { name: renewing?.name || "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("regenerate.body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={(event) => { event.preventDefault(); regenerate() }}>{t("regenerate.confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** One member: their number and last valid day are edited in place and saved together. */
function MemberRow({ member, teamId, busy, onSaved, onView, onRenew, onCopy }) {
  const { t, toastOptions } = useIdcheckText()
  const [number, setNumber] = useState(member.member_no || "")
  const [day, setDay] = useState(member.valid_until || "")
  const [saving, setSaving] = useState(false)
  const joined = member.status !== "INVITED"
  const dirty = number.trim() !== (member.member_no || "") || day !== (member.valid_until || "")
  const invalid = number.trim() !== "" && !MEMBER_NO.test(number.trim())

  const save = async () => {
    if (invalid) { toast.error(t("member.invalidNumber"), toastOptions); return }
    try {
      setSaving(true)
      onSaved(await idCheckApi.updateMember(teamId, member.id, { member_no: number.trim(), valid_until: day || null }))
      toast.success(t("action.saved"), toastOptions)
    } catch {
      toast.error(t("action.failed"), toastOptions)
    } finally {
      setSaving(false)
    }
  }

  return (
    <TableRow>
      <TableCell>
        <div className="flex min-w-36 flex-col gap-1">
          <span className="font-medium">{member.name}</span>
          {member.job_title && <span className="text-xs text-muted-foreground">{member.job_title}</span>}
          {joined
            ? member.record_status && <Badge variant={member.record_status === "ACTIVE" ? "secondary" : "destructive"} className="w-fit">{t(`member.status.${member.record_status}`)}</Badge>
            : <Badge variant="outline" className="w-fit">{t("member.notJoined")}</Badge>}
        </div>
      </TableCell>
      <TableCell>
        <Input value={number} maxLength={40} onChange={(e) => setNumber(e.target.value)} aria-label={t("member.numberFor", { name: member.name })} aria-invalid={invalid} className="h-8 w-36 font-mono text-xs" lang="en" />
      </TableCell>
      <TableCell>
        <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label={t("member.validFor", { name: member.name })} className="h-8 w-40" />
      </TableCell>
      <TableCell>
        {member.code_text
          ? <span className="font-mono text-xs tracking-wider" lang="en">{member.code_text}</span>
          : <span className="text-xs text-muted-foreground">{joined ? t("member.noCode") : t("member.notJoined")}</span>}
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          <Button type="button" size="sm" variant={dirty ? "default" : "outline"} disabled={!dirty || saving || busy} onClick={save}>
            <Save data-icon="inline-start" />
            {t("action.save")}
          </Button>
          {joined && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`${t("col.actions")}: ${member.name}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuGroup>
                  <DropdownMenuItem onSelect={onView}>
                    <IdCard />
                    {t("action.viewId")}
                  </DropdownMenuItem>
                  {member.url && (
                    <DropdownMenuItem onSelect={onCopy}>
                      <Copy />
                      {t("action.copyLink")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem variant="destructive" onSelect={onRenew}>
                    <RefreshCw />
                    {t("action.newCode")}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </TableCell>
    </TableRow>
  )
}
