import { useState } from "react"
import { Save } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { adminVendorsApi } from "@/services/saasApi"
import { buildVendorPayload, vendorErrorField, vendorFormFrom } from "./vendors"

/** The five vendor fields, shared by Add Vendor and Edit Vendor. `prefix` keeps the input ids apart. */
export function VendorFields({ prefix, form, errors, disabled, onChange, phoneRequired = false, withNotes = true }) {
  const set = (name) => (event) => onChange({ ...form, [name]: event.target.value })
  const invalid = (name) => (errors[name] ? true : undefined)
  return (
    <FieldGroup className="grid gap-5 md:grid-cols-2">
      <Field data-invalid={invalid("name")}>
        <FieldLabel htmlFor={`${prefix}-name`}>Vendor Name</FieldLabel>
        <Input id={`${prefix}-name`} type="text" maxLength={120} value={form.name} onChange={set("name")} aria-invalid={invalid("name")} disabled={disabled} required />
        {errors.name && <FieldError>{errors.name}</FieldError>}
      </Field>

      <Field data-invalid={invalid("email")}>
        <FieldLabel htmlFor={`${prefix}-email`}>Email Address</FieldLabel>
        <Input id={`${prefix}-email`} type="email" maxLength={254} value={form.email} onChange={set("email")} aria-invalid={invalid("email")} disabled={disabled} required />
        {errors.email ? <FieldError>{errors.email}</FieldError> : <FieldDescription>Print jobs are emailed to this address.</FieldDescription>}
      </Field>

      <Field data-invalid={invalid("phone")}>
        <FieldLabel htmlFor={`${prefix}-phone`}>Phone Number</FieldLabel>
        <Input id={`${prefix}-phone`} type="tel" inputMode="tel" maxLength={30} value={form.phone} onChange={set("phone")} aria-invalid={invalid("phone")} disabled={disabled} required={phoneRequired} />
        {errors.phone && <FieldError>{errors.phone}</FieldError>}
      </Field>

      <Field data-invalid={invalid("address")}>
        <FieldLabel htmlFor={`${prefix}-address`}>Location / Address</FieldLabel>
        <Input id={`${prefix}-address`} type="text" maxLength={255} value={form.address} onChange={set("address")} aria-invalid={invalid("address")} disabled={disabled} />
        {errors.address && <FieldError>{errors.address}</FieldError>}
      </Field>

      {withNotes && (
        <Field className="md:col-span-2" data-invalid={invalid("notes")}>
          <FieldLabel htmlFor={`${prefix}-notes`}>Notes</FieldLabel>
          <Textarea id={`${prefix}-notes`} rows={3} maxLength={500} value={form.notes} onChange={set("notes")} placeholder="What they print, turnaround, who to ask for" aria-invalid={invalid("notes")} disabled={disabled} />
          {errors.notes && <FieldError>{errors.notes}</FieldError>}
        </Field>
      )}
    </FieldGroup>
  )
}

/* Mounted fresh for each vendor, so the form starts from that vendor's own details. */
function EditForm({ vendor, onSaved, onClose }) {
  const [form, setForm] = useState(() => vendorFormFrom(vendor))
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  const save = async (event) => {
    event.preventDefault()
    const built = buildVendorPayload(form)
    setErrors(built.errors || {})
    if (built.errors) return
    setSaving(true)
    try {
      const updated = await adminVendorsApi.update(vendor.id, built.payload)
      toast.success(`${updated.name} updated.`)
      onSaved?.(updated)
      onClose()
    } catch (err) {
      const field = vendorErrorField(err)
      if (field) setErrors({ [field]: err.message })
      else toast.error(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-6" noValidate>
      <VendorFields prefix="edit-vendor" form={form} errors={errors} disabled={saving} onChange={setForm} />
      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={saving}>
          {saving ? <Spinner data-icon="inline-start" /> : <Save data-icon="inline-start" />}
          {saving ? "Saving…" : "Save Changes"}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Edits a vendor's name, phone, email, address and notes. */
export function VendorEditDialog({ vendor, open, onOpenChange, onSaved }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-medium tracking-tight">Edit Vendor</DialogTitle>
          <DialogDescription className="sr-only">Edit vendor details</DialogDescription>
        </DialogHeader>
        {vendor && <EditForm key={vendor.id} vendor={vendor} onSaved={onSaved} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}
