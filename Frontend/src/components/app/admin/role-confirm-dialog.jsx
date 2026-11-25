import { useState } from "react"
import { PasswordInput } from "@/components/app/password-input"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"

/* The form itself: mounted only while the dialog is open, so it always starts empty. */
function ConfirmForm({ text, onCancel, onSubmit }) {
  // "password" for an admin who has one; the server answers USERNAME_REQUIRED for an admin
  // who only signs in with Google, and the form then asks for their own username instead.
  const [mode, setMode] = useState("password")
  const [value, setValue] = useState("")
  const [error, setError] = useState("")
  const [sending, setSending] = useState(false)
  const byUsername = mode === "username"

  const submit = async (event) => {
    event.preventDefault()
    if (!value.trim()) {
      setError(byUsername ? "Type your own username to confirm." : "Enter your own password to confirm.")
      return
    }
    setSending(true)
    setError("")
    try {
      await onSubmit(byUsername ? { username: value.trim() } : { password: value })
    } catch (err) {
      const code = err.body?.code
      if (code === "USERNAME_REQUIRED") {
        setMode("username")
        setValue("")
        setError("")
      } else if (code === "PASSWORD_REQUIRED") {
        setMode("password")
        setValue("")
        setError("")
      } else {
        // A wrong password, too many attempts, or the server's own reason (the last admin).
        setError(err.message || "The role could not be changed.")
      }
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <FieldGroup>
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="role-confirm">{byUsername ? "Your Username" : "Your Password"}</FieldLabel>
          {byUsername ? (
            <Input
              id="role-confirm" className="h-10" autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false}
              value={value} onChange={(e) => { setValue(e.target.value); setError("") }} aria-invalid={error ? true : undefined}
            />
          ) : (
            <PasswordInput
              id="role-confirm" className="h-10" autoFocus autoComplete="current-password"
              value={value} onChange={(e) => { setValue(e.target.value); setError("") }} aria-invalid={error ? true : undefined}
            />
          )}
          {error
            ? <FieldError>{error}</FieldError>
            : (
              <FieldDescription>
                {byUsername
                  ? "No password on your account. Type your username."
                  : "Your own password, not the user's."}
              </FieldDescription>
            )}
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" className="h-10 rounded-full px-4" disabled={sending} onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant={text.destructive ? "destructive" : "default"} className="h-10 rounded-full px-4" disabled={sending}>
          {sending && <Spinner data-icon="inline-start" />}
          {sending ? "Checking…" : text.confirm}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Confirms a role change with the acting admin's own password. `text` is { title,
 * description, confirm, destructive }; `onSubmit(confirmation)` makes the change with
 * `{ password }` or `{ username }` and must reject with the server's error when refused,
 * so the reason can be shown here without closing the dialog.
 */
export function RoleConfirmDialog({ open, text, onClose, onSubmit }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="font-sans sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-sans font-medium tracking-tight">{text.title}</DialogTitle>
          <DialogDescription>{text.description}</DialogDescription>
        </DialogHeader>
        {open && <ConfirmForm text={text} onCancel={onClose} onSubmit={onSubmit} />}
      </DialogContent>
    </Dialog>
  )
}
