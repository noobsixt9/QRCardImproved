import { useState } from "react"
import { toast } from "sonner"
import { saveDraft } from "@/data/draft-store"
import { useProfileErrorText, useProfileText } from "@/i18n/use-profile-text"

/**
 * Saves part of the profile to the draft (PUT /profile/draft); nothing reaches
 * the public page until the owner publishes. `stored(profile)` receives the
 * profile as it will be once published (live with the draft on top) and checks
 * it really carries what was sent, so a server that ignores a field is reported
 * instead of being shown as saved. Resolves true when it was saved.
 */
export function useProfileSave() {
  const [saving, setSaving] = useState(false)
  const { t } = useProfileText()
  const errorText = useProfileErrorText()

  const save = async (payload, { message, stored }) => {
    setSaving(true)
    try {
      const profile = await saveDraft(payload)
      const pending = { ...(profile || {}), ...(profile?.draft || {}) }
      if (stored && !stored(pending)) {
        toast.error(t("save.notStored"))
        return false
      }
      toast.success(message)
      return true
    } catch (err) {
      // A refusal because of the plan (a cap, a switch) has already been explained by the upgrade prompt.
      if (!err?.planRefusal) toast.error(errorText(err, "save.failed"))
      return false
    } finally {
      setSaving(false)
    }
  }

  return { saving, save }
}
