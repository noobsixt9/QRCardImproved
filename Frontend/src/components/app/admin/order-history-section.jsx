import { useState } from "react"
import { CircleAlert, Eye, EyeOff, StickyNote } from "lucide-react"
import { toast } from "sonner"
import { nepalDateTime } from "@/components/app/admin/order-detail-view"
import { Section } from "@/components/app/admin/sheet-parts"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { orderHistoryApi } from "@/services/saasApi"

const NOTE_MAX = 1000
// The key is "<order id>|<what changed>": the history is loaded again after every action on the order.
const fetchHistory = (key) => orderHistoryApi.all(key.split("|")[0])

const ACTOR_WORDS = { ADMIN: "Admin", CUSTOMER: "Customer", VENDOR: "Vendor", SYSTEM: "System" }

/** Who did a line, for admins: the role and the account's username when it is known. */
function actorText(event) {
  const role = ACTOR_WORDS[event.actor_type] || "System"
  if (event.actor_name) return `${role} @${event.actor_name}`
  if (event.actor_type === "SYSTEM") return "System"
  return event.actor_id ? `${role} (deleted)` : role
}

/** The box for a new note. Private unless "Show to Customer" is ticked. Mounted per order. */
function AddNote({ orderId, onAdded }) {
  const [text, setText] = useState("")
  const [isPublic, setIsPublic] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const submit = async (event) => {
    event.preventDefault()
    const clean = text.trim()
    if (!clean) { setError("Write the note first."); return }
    if (saving) return
    setSaving(true)
    setError("")
    try {
      onAdded(await orderHistoryApi.addNote(orderId, { text: clean, is_public: isPublic }))
      setText("")
      setIsPublic(false)
      toast.success(isPublic ? "Note added. The customer can see it on their order." : "Private note added.")
    } catch (err) {
      setError(err.body?.errors?.[0]?.message || err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border p-3" noValidate>
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor="order-note">Add Note</FieldLabel>
        <Textarea
          id="order-note"
          rows={3}
          maxLength={NOTE_MAX}
          value={text}
          onChange={(e) => { setText(e.target.value); if (error) setError("") }}
          placeholder="What was agreed, what the vendor said, what to do next"
          aria-invalid={error ? true : undefined}
          disabled={saving}
        />
        {error
          ? <FieldError>{error}</FieldError>
          : <FieldDescription>A note cannot be edited or removed afterwards.</FieldDescription>}
      </Field>
      <Field orientation="horizontal">
        <Checkbox id="order-note-public" checked={isPublic} disabled={saving} onCheckedChange={(value) => setIsPublic(value === true)} />
        <FieldContent>
          <FieldLabel htmlFor="order-note-public">Show to Customer</FieldLabel>
          {isPublic && (
            <FieldDescription>Shown to the customer as “QRCard”.</FieldDescription>
          )}
        </FieldContent>
      </Field>
      <Button type="submit" variant={isPublic ? "default" : "outline"} className="h-9 w-fit rounded-full px-4" disabled={saving || !text.trim()}>
        {saving ? <Spinner data-icon="inline-start" /> : <StickyNote data-icon="inline-start" />}
        {saving ? "Adding…" : isPublic ? "Add Note for Customer" : "Add Private Note"}
      </Button>
    </form>
  )
}

/**
 * The order's whole history for admins: every line, public and private, with who did it,
 * newest last (Nepal time), and the box for adding a note. `order` is the detail panel's order.
 */
export function OrderHistorySection({ order }) {
  const key = [order.id, order.status, order.payment_status, order.vendor?.id || "", order.tracking_number || "", order.refund?.refunded_at || "", order.has_payment_proof ? 1 : 0, order.has_print_file ? 1 : 0, order.updated_at || ""].join("|")
  const history = useAdminResource(fetchHistory, key)
  const events = Array.isArray(history.data) ? history.data : null

  return (
    <Section title="History" description="Oldest first · Nepal time">
      {history.error && !events ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription className="flex flex-col items-start gap-3">
            {history.error}
            <Button variant="outline" size="sm" onClick={history.reload}>Try Again</Button>
          </AlertDescription>
        </Alert>
      ) : !events ? (
        <div role="status" aria-label="Loading the order history" className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}
        </div>
      ) : events.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing has been recorded for this order yet.</p>
      ) : (
        <ol className="flex flex-col divide-y rounded-xl bg-muted/50 px-4 py-1" aria-busy={history.loading || undefined}>
          {events.map((event) => (
            <li key={event.id} className="flex flex-col gap-1 py-2.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {event.is_public
                  ? <Badge variant="secondary"><Eye aria-hidden="true" />Customer Sees</Badge>
                  : <Badge variant="outline" className="text-muted-foreground"><EyeOff aria-hidden="true" />Private</Badge>}
                {event.reconstructed && <Badge variant="outline" className="text-muted-foreground">Rebuilt</Badge>}
              </div>
              <p className="text-sm font-medium whitespace-pre-wrap [overflow-wrap:anywhere]">{event.summary}</p>
              <p className="text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere]">{nepalDateTime(event.at)} · {actorText(event)}</p>
            </li>
          ))}
        </ol>
      )}
      <AddNote key={order.id} orderId={order.id} onAdded={history.setData} />
    </Section>
  )
}
