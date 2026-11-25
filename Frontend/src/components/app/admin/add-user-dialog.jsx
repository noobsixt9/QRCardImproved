import { useState } from "react"
import { CircleAlert } from "lucide-react"
import { toast } from "sonner"
import {
  checkNewUser, EMPTY_NEW_USER, newUserErrorField, newUserErrorText, PASSWORD_MIN, USERNAME_MAX,
} from "@/components/app/admin/users-admin"
import { UsernameHint } from "@/components/app/auth/username-hint"
import { useUsernameCheck } from "@/components/app/auth/use-username-check"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import identityText from "@/i18n/identity.en"
import { cleanEmailInput, cleanUsernameInput } from "@/lib/username-rules"
import { adminUsersApi } from "@/services/saasApi"

/**
 * Add User. The username, email and password follow the same rules as public sign-up; the
 * server checks them again and its refusals are shown under the field they belong to.
 */
export function AddUserDialog({ open, onOpenChange, onCreated }) {
  const [form, setForm] = useState(EMPTY_NEW_USER)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  // Reserved names and names already taken, by the same check the server makes on Create.
  const usernameCheck = useUsernameCheck(form.username)

  const set = (name) => (event) => {
    // A username is always lower case: `John` and `john` are one name.
    const value = name === "username" ? cleanUsernameInput(event.target.value) : event.target.value
    setForm((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined, form: undefined }))
  }
  const invalid = (name) => (errors[name] ? true : undefined)

  const close = (next) => {
    if (saving) return
    if (!next) { setForm(EMPTY_NEW_USER); setErrors({}) }
    onOpenChange(next)
  }

  const submit = async (event) => {
    event.preventDefault()
    const found = checkNewUser(form) || (usernameCheck.state === "unavailable" ? { username: identityText[`username.${usernameCheck.reason}`] } : null)
    setErrors(found || {})
    if (found) return
    setSaving(true)
    try {
      const created = await adminUsersApi.create({
        username: form.username.trim(),
        email: cleanEmailInput(form.email),
        password: form.password,
        role: form.role,
      })
      toast.success(`${created.role === "ADMIN" ? "Admin" : "User"} @${created.username} created.`)
      setForm(EMPTY_NEW_USER)
      setErrors({})
      onCreated(created)
    } catch (err) {
      const field = newUserErrorField(err)
      setErrors(field ? { [field]: newUserErrorText(err) } : { form: err.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="font-sans sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-sans text-xl font-medium tracking-tight">Add New User</DialogTitle>
          <DialogDescription>No email is sent. Share the password yourself.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={invalid("username")}>
              <FieldLabel htmlFor="new-user-username">Username</FieldLabel>
              <Input
                id="new-user-username" type="text" className="h-10" placeholder="e.g. john_doe" autoComplete="off"
                autoCapitalize="none" spellCheck={false} maxLength={USERNAME_MAX}
                value={form.username} onChange={set("username")} aria-invalid={invalid("username")}
              />
              <UsernameHint username={form.username} check={usernameCheck} error={errors.username} english />
            </Field>
            <Field data-invalid={invalid("email")}>
              <FieldLabel htmlFor="new-user-email">Email</FieldLabel>
              <Input
                id="new-user-email" type="email" className="h-10" placeholder="user@example.com" autoComplete="off"
                value={form.email} onChange={set("email")} aria-invalid={invalid("email")}
              />
              {errors.email && <FieldError>{errors.email}</FieldError>}
            </Field>
            <Field data-invalid={invalid("password")}>
              <FieldLabel htmlFor="new-user-password">Password</FieldLabel>
              <Input
                id="new-user-password" type="password" className="h-10" placeholder={`Min. ${PASSWORD_MIN} characters`}
                autoComplete="new-password" value={form.password} onChange={set("password")} aria-invalid={invalid("password")}
              />
              {errors.password && <FieldError>{errors.password}</FieldError>}
            </Field>
            <Field data-invalid={invalid("role")}>
              <FieldLabel id="new-user-role-label">Role</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                aria-labelledby="new-user-role-label"
                className="w-full"
                value={form.role}
                onValueChange={(role) => { if (role) setForm((current) => ({ ...current, role })) }}
              >
                <ToggleGroupItem value="USER" className="h-10 flex-1">User</ToggleGroupItem>
                <ToggleGroupItem value="ADMIN" className="h-10 flex-1">Admin</ToggleGroupItem>
              </ToggleGroup>
              {form.role === "ADMIN" && <FieldDescription>An admin can see every user and order and change them.</FieldDescription>}
              {errors.role && <FieldError>{errors.role}</FieldError>}
            </Field>
          </FieldGroup>

          {errors.form && (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <AlertTitle>User Was Not Created</AlertTitle>
              <AlertDescription>{errors.form}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" className="h-10 rounded-full px-4" disabled={saving} onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" className="h-10 rounded-full px-4" disabled={saving}>
              {saving && <Spinner data-icon="inline-start" />}
              {saving ? "Creating…" : "Create User"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
