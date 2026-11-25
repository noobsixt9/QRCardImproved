import { useState } from "react"
import { VerifiedIcon } from "@/components/app/verified-icon"
import { CircleAlert, EyeOff } from "lucide-react"
import { toast } from "sonner"
import { PeopleConfirm } from "@/components/app/admin/people-parts"
import { useLastValue } from "@/components/app/admin/people-use-last-value"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { CHECKED_LABELS, monthYear, VERIFICATION_KINDS } from "@/components/app/admin/users-admin"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { adminUsersApi } from "@/services/saasApi"

const subjectWord = (kind) => (kind === "STUDENT" ? "institution" : "company")

function Line({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="shrink-0 text-xs text-muted-foreground sm:w-32 sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

/** One kind (workplace or education): what is verified now, and the two actions. */
function KindRow({ item, busy, onRevoke, onGrant }) {
  const { kind, verified, subject } = item
  const isManual = verified?.method === "ADMIN"
  return (
    <section className="flex flex-col gap-3 rounded-xl border p-4" aria-label={VERIFICATION_KINDS[kind]}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-sans text-sm font-semibold tracking-tight">{VERIFICATION_KINDS[kind]}</h4>
        {!verified && <Badge variant="outline">Not Verified</Badge>}
        {verified && verified.shown && (
          <Badge variant="secondary">
            <VerifiedIcon data-icon="inline-start" className="text-signal" />
            Shown to Visitors
          </Badge>
        )}
        {verified && !verified.shown && (
          <Badge variant="outline">
            <EyeOff data-icon="inline-start" />
            Hidden
          </Badge>
        )}
        {item.pending_code && <Badge variant="outline">Email Code Pending</Badge>}
      </div>

      <dl className="flex flex-col gap-2">
        <Line label={kind === "STUDENT" ? "Published Institution" : "Published Company"}>
          {subject || <span className="text-muted-foreground">None</span>}
          {item.locked_by && <span className="text-muted-foreground"> (set by the team {item.locked_by})</span>}
        </Line>
        {verified && (
          <>
            <Line label="Method">{isManual ? "Manual (document)" : "Email code"}</Line>
            {isManual
              ? <Line label="Document Checked">{CHECKED_LABELS[verified.checked] || CHECKED_LABELS.OTHER}</Line>
              : <Line label="Email Domain">{verified.domain}</Line>}
            <Line label="Verified For">{verified.for}</Line>
            <Line label="Date">{monthYear(verified.at)}</Line>
            {isManual && <Line label="Granted By">{verified.granted_by ? `@${verified.granted_by}` : "An admin account that no longer exists"}</Line>}
            {isManual && <Line label="Internal Note">{verified.note || "—"}</Line>}
          </>
        )}
      </dl>

      {verified && !verified.shown && (
        <p className="text-sm text-pretty text-muted-foreground">
          Hidden: the published name no longer matches “{verified.for}”.
        </p>
      )}
      {!verified && item.revoked_at && (
        <p className="text-sm text-pretty text-muted-foreground">
          Removed by QRCard, {monthYear(item.revoked_at)}.
        </p>
      )}
      {!verified && !subject && (
        <p className="text-sm text-pretty text-muted-foreground">
          {kind === "STUDENT" && !item.available
            ? "Not a student profile."
            : `No published ${subjectWord(kind)} to verify.`}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" disabled={busy || !subject} onClick={onGrant}>
          {verified ? "Replace With Manual Verification" : "Grant Manually"}
        </Button>
        {(verified || item.pending_code) && (
          <Button type="button" variant="destructive" className="h-9 rounded-full px-4" disabled={busy} onClick={onRevoke}>
            {verified ? "Revoke" : "Cancel Email Code"}
          </Button>
        )}
      </div>
    </section>
  )
}

/**
 * Verifications of one user: what is verified and how, whether visitors see it, Revoke,
 * and Grant Manually for an organisation with no email at its own domain.
 */
export function UserVerificationSection({ userId, username }) {
  const { data, error, loading, reload, setData } = useAdminResource(adminUsersApi.verifications, userId || "")
  const [busy, setBusy] = useState(false)
  const [revokeTarget, setRevokeTarget] = useState(null) // an item
  const [grantTarget, setGrantTarget] = useState(null) // an item
  const [form, setForm] = useState({ checked: "", note: "" })
  const [errors, setErrors] = useState({})
  // Kept while the dialogs animate closed.
  const shownGrant = useLastValue(grantTarget)
  const shownRevoke = useLastValue(revokeTarget)

  const openGrant = (item) => {
    setForm({ checked: item.kind === "STUDENT" ? "STUDENT_ID" : "", note: "" })
    setErrors({})
    setGrantTarget(item)
  }

  const revoke = async () => {
    const item = revokeTarget
    setRevokeTarget(null)
    setBusy(true)
    try {
      setData(await adminUsersApi.revokeVerification(userId, item.kind))
      toast.success(item.verified ? `${VERIFICATION_KINDS[item.kind]} verification of @${username} revoked.` : "Pending email code cancelled.")
    } catch (err) {
      toast.error(err.message)
      reload()
    } finally {
      setBusy(false)
    }
  }

  const grant = async (event) => {
    event.preventDefault()
    const found = {}
    const note = form.note.trim()
    if (!form.checked) found.checked = "Choose what was checked."
    if (note.length < (data?.note_min ?? 3)) found.note = "Write an internal note, such as the document reference."
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      setData(await adminUsersApi.grantVerification(userId, { kind: grantTarget.kind, checked: form.checked, note }))
      toast.success(`${VERIFICATION_KINDS[grantTarget.kind]} of @${username} verified manually.`)
      setGrantTarget(null)
    } catch (err) {
      setErrors({ form: err.message })
    } finally {
      setBusy(false)
    }
  }

  if (!data && loading) {
    return (
      <div className="flex flex-col gap-3" role="status" aria-label="Loading verifications">
        <Skeleton className="h-36 rounded-xl" />
        <Skeleton className="h-36 rounded-xl" />
      </div>
    )
  }
  if (!data) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>Verifications Did Not Load</AlertTitle>
        <AlertDescription>
          <p>{error}</p>
          <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={reload}>Try Again</Button>
        </AlertDescription>
      </Alert>
    )
  }

  const options = data.checked_options || Object.keys(CHECKED_LABELS)
  return (
    <div className="flex flex-col gap-4">
      {data.items.map((item) => (
        <KindRow key={item.kind} item={item} busy={busy} onRevoke={() => setRevokeTarget(item)} onGrant={() => openGrant(item)} />
      ))}

      <PeopleConfirm
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={revoke}
        title={shownRevoke?.verified ? "Revoke Verification" : "Cancel Email Code"}
        description={shownRevoke?.verified
          ? `Removes the “${shownRevoke.verified.for}” verification from @${username}'s profile. They are notified.`
          : "The pending email code stops working."}
        confirmText={shownRevoke?.verified ? "Revoke Verification" : "Cancel Code"}
        destructive
      />

      <Dialog open={Boolean(grantTarget)} onOpenChange={(open) => { if (!open && !busy) setGrantTarget(null) }}>
        <DialogContent className="font-sans sm:max-w-lg">
          {shownGrant && (
            <form onSubmit={grant} noValidate className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle className="font-sans text-xl font-medium tracking-tight">
                  Grant {VERIFICATION_KINDS[shownGrant.kind]} Verification
                </DialogTitle>
                <DialogDescription>
                  For “{shownGrant.subject}”. Grant only after you have seen the document.
                </DialogDescription>
              </DialogHeader>
              <FieldGroup>
                <Field data-invalid={errors.checked ? true : undefined}>
                  <FieldLabel htmlFor="grant-checked">What Was Checked</FieldLabel>
                  <Select value={form.checked} onValueChange={(checked) => setForm((current) => ({ ...current, checked }))}>
                    <SelectTrigger id="grant-checked" className="h-10 w-full" aria-invalid={errors.checked ? true : undefined}>
                      <SelectValue placeholder="Choose a document" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {options.map((value) => <SelectItem key={value} value={value}>{CHECKED_LABELS[value] || value}</SelectItem>)}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FieldDescription>Shown publicly.</FieldDescription>
                  {errors.checked && <FieldError>{errors.checked}</FieldError>}
                </Field>
                <Field data-invalid={errors.note ? true : undefined}>
                  <FieldLabel htmlFor="grant-note">Internal Note</FieldLabel>
                  <Textarea
                    id="grant-note"
                    rows={3}
                    maxLength={data.note_max ?? 300}
                    placeholder="e.g. PAN certificate no. 301234567, seen on a video call on 21 Nov"
                    value={form.note}
                    onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
                    aria-invalid={errors.note ? true : undefined}
                  />
                  <FieldDescription>Admins only.</FieldDescription>
                  {errors.note && <FieldError>{errors.note}</FieldError>}
                </Field>
              </FieldGroup>
              {shownGrant.verified && (
                <p className="text-sm text-pretty text-muted-foreground">
                  This replaces the current {shownGrant.verified.method === "ADMIN" ? "manual" : "email"} verification.
                </p>
              )}
              {errors.form && (
                <Alert variant="destructive">
                  <CircleAlert />
                  <AlertTitle>Verification Was Not Granted</AlertTitle>
                  <AlertDescription>{errors.form}</AlertDescription>
                </Alert>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" className="h-10 rounded-full px-4" disabled={busy} onClick={() => setGrantTarget(null)}>Cancel</Button>
                <Button type="submit" className="h-10 rounded-full px-4" disabled={busy}>
                  {busy && <Spinner data-icon="inline-start" />}
                  Grant Verification
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
