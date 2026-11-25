import { useState } from "react"
import { Send, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { shortId } from "@/components/app/admin/print-status"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { adminOrderDeskApi } from "@/services/saasApi"
import { needsArtwork } from "./orders-desk"

/* Mounted fresh for each order, so the choice starts empty. */
function VendorForm({ order, vendors, onSent, onClose }) {
  const current = order.vendor || null
  const [vendorId, setVendorId] = useState("")
  const [notify, setNotify] = useState(true)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState("")

  const noArtwork = needsArtwork(order)
  const chosen = vendors.find((vendor) => vendor.id === vendorId) || null
  const again = Boolean(current && chosen && chosen.id === current.id)
  const moving = Boolean(current && chosen && chosen.id !== current.id)

  const send = async () => {
    if (!chosen || sending) return
    setSending(true)
    setProblem("")
    try {
      const result = await adminOrderDeskApi.sendToVendor(order.id, chosen.id, moving && notify)
      // The server's own sentence says who was emailed and who was not.
      const quiet = result.meta?.vendor_emailed === false || (result.meta?.action === "reassign" && !result.meta?.previous_vendor_notified)
      if (quiet) toast.warning(result.message, { duration: 12000 })
      else toast.success(result.message)
      onSent?.(result.data)
      onClose()
    } catch (err) {
      setProblem(err.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {current && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-4 py-3">
          <span className="text-sm text-muted-foreground">Current Vendor</span>
          <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
            <span className="truncate">{current.name}</span>
            {current.is_active === false && <Badge variant="destructive">Blocked</Badge>}
          </span>
        </div>
      )}

      {noArtwork ? (
        <Alert>
          <TriangleAlert />
          <AlertTitle>Artwork Needed First</AlertTitle>
          <AlertDescription>Upload the print PDF in Members &amp; Artwork first.</AlertDescription>
        </Alert>
      ) : (
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="vendor-select">{current ? "Send To" : "Vendor"}</FieldLabel>
            <Select value={vendorId} onValueChange={setVendorId} disabled={vendors.length === 0 || sending}>
              <SelectTrigger id="vendor-select" className="w-full">
                <SelectValue placeholder="Select Vendor" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {vendors.map((vendor) => (
                    <SelectItem key={vendor.id} value={vendor.id}>
                      {vendor.name}{vendor.phone ? ` (${vendor.phone})` : ""}{current?.id === vendor.id ? " · Current" : ""}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            {vendors.length === 0 && (
              <FieldDescription>No active vendors. Add or activate one on the Vendors page first.</FieldDescription>
            )}
          </Field>

          {moving && (
            <Field orientation="horizontal">
              <Checkbox id="vendor-notify" checked={notify} disabled={sending} onCheckedChange={(value) => setNotify(value === true)} />
              <FieldContent>
                <FieldLabel htmlFor="vendor-notify">Email {current.name} a Notice Not to Print</FieldLabel>
              </FieldContent>
            </Field>
          )}
        </FieldGroup>
      )}

      {moving && !notify && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>{current.name} Will Not Be Told</AlertTitle>
          <AlertDescription>They still have the file and may print it.</AlertDescription>
        </Alert>
      )}

      {again && (
        <p className="text-sm text-muted-foreground">
          {current.name} already has this order and will be emailed again.
        </p>
      )}

      {problem && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Order Not Sent</AlertTitle>
          <AlertDescription>{problem}</AlertDescription>
        </Alert>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" disabled={sending} onClick={onClose}>Cancel</Button>
        {!noArtwork && (
          <Button type="button" disabled={!chosen || sending} onClick={send}>
            {sending ? <Spinner data-icon="inline-start" /> : <Send data-icon="inline-start" />}
            {sending ? "Sending…" : again ? "Send Again" : moving ? "Move to This Vendor" : "Send to Vendor"}
          </Button>
        )}
      </DialogFooter>
    </div>
  )
}

/**
 * Sends an order to a print vendor, or moves it to another one while it is confirmed or
 * being printed. Nothing is sent until the button is pressed.
 */
export function OrderVendorDialog({ order, vendors, open, onOpenChange, onSent }) {
  const reassign = Boolean(order?.vendor)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-medium tracking-tight">
            {reassign ? "Reassign" : "Send"} Order {order ? shortId(order.id) : ""}{reassign ? "" : " to a Vendor"}
          </DialogTitle>
          <DialogDescription className={reassign ? "sr-only" : undefined}>
            {reassign ? "Reassign this order." : "The vendor is emailed the job."}
          </DialogDescription>
        </DialogHeader>
        {order && <VendorForm key={order.id} order={order} vendors={vendors} onSent={onSent} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}
