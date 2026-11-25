import { useState } from "react"
import { ShieldOff } from "lucide-react"
import { toast } from "sonner"
import { RoleConfirmDialog } from "@/components/app/admin/role-confirm-dialog"
import { Section } from "@/components/app/admin/sheet-parts"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatDate } from "@/components/app/print/order-status"
import { adminUsersApi } from "@/services/saasApi"

/**
 * The user sheet's "Two-Step Sign-In" block: whether the account has it on, and "Reset
 * Two-Step Sign-In" for an owner who lost their device AND their recovery codes. The acting
 * admin confirms with their own password; the account is signed out everywhere and its owner
 * is told by email. Check who is asking before using it: this removes their second step.
 */
export function UserTwoStepSection({ user, onReset }) {
  const [open, setOpen] = useState(false)
  const on = Boolean(user?.sign_in?.two_step)

  const reset = async (confirmation) => {
    const result = await adminUsersApi.resetTwoStep(user.id, confirmation)
    setOpen(false)
    toast.success(result?.changed ? `Two-step sign-in was turned off for @${user.username}. Every device was signed out and the owner was told.` : "Two-step sign-in is not on for this account.")
    onReset?.()
  }

  return (
    <Section
      title="Two-Step Sign-In"
      description="Verify the account owner's identity before resetting two-step sign-in."
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-sm">
        <span className="flex flex-wrap items-center gap-2">
          <Badge variant={on ? "secondary" : "outline"}>{on ? "On" : "Off"}</Badge>
          {on && user.sign_in.two_step_since && <span className="text-muted-foreground">Since {formatDate(user.sign_in.two_step_since)}</span>}
        </span>
        {on && (
          <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => setOpen(true)}>
            <ShieldOff data-icon="inline-start" />
            Reset Two-Step Sign-In
          </Button>
        )}
      </div>
      <RoleConfirmDialog
        open={open}
        text={{
          title: "Reset Two-Step Sign-In",
          description: `Signs @${user.username} out everywhere and emails them. Verify the owner first.`,
          confirm: "Reset Two-Step Sign-In",
          destructive: true,
        }}
        onClose={() => setOpen(false)}
        onSubmit={reset}
      />
    </Section>
  )
}
