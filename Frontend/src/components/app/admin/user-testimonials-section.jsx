import { useState } from "react"
import { EyeOff, Star } from "lucide-react"
import { toast } from "sonner"
import { Section } from "@/components/app/admin/sheet-parts"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { longDate } from "@/components/app/admin/users-admin"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { adminFeedbackApi } from "@/services/saasApi"

/**
 * The testimonials on this account's public card (feedback a customer allowed to be shown
 * and the owner chose to show), with the one thing an admin may do: take one down. The
 * feedback itself is not changed or deleted, and the owner is told in the app.
 */
export function UserTestimonialsSection({ userId }) {
  const { data, error, loading, setData } = useAdminResource(adminFeedbackApi.published, userId)
  const [busy, setBusy] = useState("")
  const items = Array.isArray(data?.items) ? data.items : []

  const unpublish = async (id) => {
    setBusy(id)
    try {
      await adminFeedbackApi.unpublish(id)
      setData({ items: items.filter((item) => item.id !== id) })
      toast.success("Testimonial taken down")
    } catch (err) {
      toast.error(err.message || "Could not take the testimonial down")
    } finally {
      setBusy("")
    }
  }

  return (
    <Section
      title="Testimonials on the Public Card"
      description="Feedback the customer allowed to be shown publicly. Taking one down hides it from the card without deleting the customer's private feedback."
    >
      {loading && !data && <Skeleton className="h-16 rounded-xl" />}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {data && items.length === 0 && <p className="text-sm text-muted-foreground">No testimonials are shown on this card.</p>}
      {items.length > 0 && (
        <ul className="flex flex-col divide-y rounded-xl border">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1 font-medium text-foreground tabular-nums">
                  <Star className="size-3.5 fill-signal text-signal" aria-hidden="true" />
                  {item.rating} out of 5
                </span>
                <span>{item.display_name || "A customer"}</span>
                <span className="ml-auto">{longDate(item.created_at)}</span>
              </div>
              {/* A stranger's words: plain text only. */}
              <p className="text-sm break-words whitespace-pre-line">{item.comment}</p>
              <div>
                <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => unpublish(item.id)}>
                  {busy === item.id ? <Spinner data-icon="inline-start" /> : <EyeOff data-icon="inline-start" />}
                  Take Down
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
