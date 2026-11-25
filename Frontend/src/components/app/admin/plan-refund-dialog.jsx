import { useState } from "react"
import { Info } from "lucide-react"
import { toast } from "sonner"
import { rupeesToPaisa } from "@/components/app/admin/users-admin"
import { PasswordInput } from "@/components/app/password-input"
import { refundableAmount, refundFormErrors } from "@/components/app/plans/purchase"
import { shortId } from "@/components/app/print/order-status"
import { formatPaisa } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { adminPurchasesApi } from "@/services/saasApi"

const NOTE_MAX = 200
const rupeesText = (paisa) => (paisa % 100 === 0 ? String(paisa / 100) : (paisa / 100).toFixed(2))
const buyerName = (user) => user?.full_name || user?.username || "Deleted account"

/* The form: mounted fresh for each purchase, so it starts on the full amount still refundable. */
function RefundForm({ purchase, onClose, onDone }) {
  const left = refundableAmount(purchase)
  const [amount, setAmount] = useState(() => rupeesText(left))
  const [note, setNote] = useState("")
  // Null until the admin touches the switch: it then follows the amount (on for a refund of everything left).
  const [endChoice, setEndChoice] = useState(null)
  // "password" for an admin who has one; the server answers USERNAME_REQUIRED for one who only signs in with Google.
  const [mode, setMode] = useState("password")
  const [secret, setSecret] = useState("")
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const byUsername = mode === "username"
  const amountPaisa = rupeesToPaisa(amount)
  const full = amountPaisa === left
  const endPlan = endChoice ?? full
  // A team's purchase puts the plan on the team: ending it is done from the team, not here.
  const canEnd = !purchase.team && !purchase.team_id

  const submit = async (event) => {
    event.preventDefault()
    const found = refundFormErrors(purchase, { amountPaisa, note })
    if (!secret.trim()) found.secret = byUsername ? "Type your own username to confirm." : "Enter your own password to confirm."
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setSaving(true)
    try {
      const saved = await adminPurchasesApi.refund(purchase.id, {
        amount: amountPaisa,
        note: note.trim(),
        end_plan: canEnd && endPlan,
        ...(byUsername ? { username: secret.trim() } : { password: secret }),
      })
      toast.success(`Refund of ${formatPaisa(amountPaisa)} recorded${saved.plan_ended ? " and the plan ended" : ""}. Send the money to the buyer outside the app.`)
      onDone()
    } catch (err) {
      const code = err.body?.code
      if (code === "USERNAME_REQUIRED" || code === "PASSWORD_REQUIRED") {
        setMode(code === "USERNAME_REQUIRED" ? "username" : "password")
        setSecret("")
        setErrors({})
      } else if (["PASSWORD_INCORRECT", "USERNAME_INCORRECT", "TOO_MANY_ATTEMPTS", "REAUTH_FAILED"].includes(code)) {
        setErrors({ secret: err.message })
      } else if (code === "REFUND_TOO_MUCH" || code === "REFUND_AMOUNT") {
        setErrors({ amount: err.message })
      } else {
        setErrors({ form: err.message || "The refund could not be recorded." })
      }
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <Alert>
        <Info aria-hidden="true" />
        <AlertTitle>This Records a Refund. It Moves No Money.</AlertTitle>
        <AlertDescription>Send the money yourself first.</AlertDescription>
      </Alert>

      <FieldGroup>
        <Field data-invalid={Boolean(errors.amount) || undefined}>
          <FieldLabel htmlFor="plan-refund-amount">Amount Refunded (Rs.)</FieldLabel>
          <Input
            id="plan-refund-amount" className="h-10" inputMode="decimal" autoComplete="off" value={amount}
            onChange={(event) => { setAmount(event.target.value); setErrors((prev) => ({ ...prev, amount: undefined })) }}
            aria-invalid={Boolean(errors.amount) || undefined}
          />
          {errors.amount
            ? <FieldError>{errors.amount}</FieldError>
            : (
              <FieldDescription>Up to {formatPaisa(left)}.</FieldDescription>
            )}
        </Field>

        <Field data-invalid={Boolean(errors.note) || undefined}>
          <FieldLabel htmlFor="plan-refund-note">How It Was Sent</FieldLabel>
          <Textarea
            id="plan-refund-note" rows={2} maxLength={NOTE_MAX} value={note} placeholder="e.g. Sent by eSewa to 98XXXXXXXX, ref 000ABC"
            onChange={(event) => { setNote(event.target.value); setErrors((prev) => ({ ...prev, note: undefined })) }}
            aria-invalid={Boolean(errors.note) || undefined}
          />
          {errors.note ? <FieldError>{errors.note}</FieldError> : <FieldDescription>Admins only.</FieldDescription>}
        </Field>

        {canEnd && (
          <Field orientation="horizontal" className="items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <FieldLabel htmlFor="plan-refund-end">End the Plan Now</FieldLabel>
              <FieldDescription>
                {endPlan
                  ? "Moves to the default plan now."
                  : "Plan runs to period end."}
              </FieldDescription>
            </div>
            <Switch id="plan-refund-end" checked={endPlan} onCheckedChange={(value) => setEndChoice(value === true)} />
          </Field>
        )}

        <Field data-invalid={Boolean(errors.secret) || undefined}>
          <FieldLabel htmlFor="plan-refund-confirm">{byUsername ? "Your Username" : "Your Password"}</FieldLabel>
          {byUsername ? (
            <Input
              id="plan-refund-confirm" className="h-10" autoComplete="off" autoCapitalize="none" spellCheck={false} value={secret}
              onChange={(event) => { setSecret(event.target.value); setErrors((prev) => ({ ...prev, secret: undefined })) }} aria-invalid={Boolean(errors.secret) || undefined}
            />
          ) : (
            <PasswordInput
              id="plan-refund-confirm" className="h-10" autoComplete="current-password" value={secret}
              onChange={(event) => { setSecret(event.target.value); setErrors((prev) => ({ ...prev, secret: undefined })) }} aria-invalid={Boolean(errors.secret) || undefined}
            />
          )}
          {errors.secret
            ? <FieldError>{errors.secret}</FieldError>
            : (
              <FieldDescription>
                {byUsername
                  ? "No password on your account. Type your username."
                  : "Your own password."}
              </FieldDescription>
            )}
        </Field>
      </FieldGroup>

      {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}

      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="destructive" disabled={saving}>
          {saving && <Spinner data-icon="inline-start" />}
          {saving ? "Recording…" : "Record Refund"}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Record Refund for a paid plan purchase: the amount (at most what was paid and not yet
 * refunded), how it was sent, whether the plan ends now (on by default for a full refund), and
 * the acting admin's own password. `purchase` is the one being refunded (null while closed);
 * `shown` keeps it drawn while the dialog closes. English only.
 */
export function PlanRefundDialog({ purchase, shown, onClose, onDone }) {
  const drawn = purchase || shown
  return (
    <Dialog open={Boolean(purchase)} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto font-sans sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-sans font-medium tracking-tight">Record Refund</DialogTitle>
          <DialogDescription>
            {drawn ? `${buyerName(drawn.user)} · ${drawn.plan.name} · ${formatPaisa(drawn.amount)} paid · ${shortId(drawn.id)}` : ""}
          </DialogDescription>
        </DialogHeader>
        {purchase && <RefundForm key={purchase.id} purchase={purchase} onClose={onClose} onDone={onDone} />}
      </DialogContent>
    </Dialog>
  )
}
