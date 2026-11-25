import { Download } from "lucide-react"
import { toast } from "sonner"
import { shortId } from "@/components/app/admin/print-status"
import { TeamArtwork } from "@/components/app/admin/team-artwork"
import { downloadTeamOrderCsv, teamOrderMembers } from "@/components/app/admin/team-order"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

/**
 * The members of a team order, for whoever prepares the artwork: each member's name, job
 * title, the address their QR code opens and how many cards they get, with the team's
 * branding. No print file is made for these orders: an admin uploads the finished PDF
 * here, and from then on the order is sent to a vendor like any other.
 */
export function TeamOrderDialog({ order, open, onOpenChange, onSaved }) {
  const members = teamOrderMembers(order)
  const config = order?.design_config || {}
  const total = members.reduce((sum, member) => sum + member.quantity, 0)

  const exportCsv = () => {
    try {
      downloadTeamOrderCsv(order)
      toast.success("Member list downloaded.")
    } catch {
      toast.error("The member list could not be downloaded.")
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-medium tracking-tight">
            Team Order {order ? shortId(order.id) : ""}
          </DialogTitle>
          <DialogDescription className="sr-only">Team order members and artwork.</DialogDescription>
        </DialogHeader>

        {order && (
          <>
            <TeamArtwork key={order.id} order={order} onSaved={onSaved} />

            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-xs text-muted-foreground">Company</dt>
                <dd className="text-sm font-medium break-words">{config.company || config.team_name || "Not Set"}</dd>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-xs text-muted-foreground">Brand Colour</dt>
                <dd className="flex items-center gap-2 text-sm font-medium">
                  <span aria-hidden="true" className="size-4 shrink-0 rounded-full border" style={{ background: config.primary_color || "transparent" }} />
                  <span className="font-mono text-xs">{config.primary_color || "Not Set"}</span>
                </dd>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-xs text-muted-foreground">Theme</dt>
                <dd className="text-sm font-medium break-words">{config.theme_id || "Not Set"}</dd>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-xs text-muted-foreground">Stock</dt>
                <dd className="text-sm font-medium break-words">{config.paper_type || "Not Set"}</dd>
              </div>
              <div className="col-span-2 flex min-w-0 flex-col gap-1 sm:col-span-4">
                <dt className="text-xs text-muted-foreground">Vendor</dt>
                <dd className="text-sm font-medium break-words">{order.vendor?.name || "Not Assigned"}</dd>
              </div>
              <div className="col-span-2 flex min-w-0 flex-col gap-1 sm:col-span-4">
                <dt className="text-xs text-muted-foreground">Logo</dt>
                <dd className="text-sm font-medium break-all">
                  {config.logo_url
                    ? <a href={config.logo_url} target="_blank" rel="noreferrer" className="underline underline-offset-4">{config.logo_url}</a>
                    : "No Logo on the Team"}
                </dd>
              </div>
            </dl>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Job Title</TableHead>
                  <TableHead>Card Address</TableHead>
                  <TableHead className="text-right">Cards</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <TableRow key={member.id || member.name}>
                    <TableCell className="font-medium whitespace-normal">{member.name}</TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground">{member.jobTitle || "None"}</TableCell>
                    <TableCell className="font-mono text-xs">{member.cardSlug ? `/u/${member.cardSlug}` : "None"}</TableCell>
                    <TableCell className="text-right tabular-nums">{member.quantity}</TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell colSpan={3} className="font-medium">{members.length} Members</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{total}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button type="button" disabled={!order || members.length === 0} onClick={exportCsv}>
            <Download data-icon="inline-start" />
            Export CSV
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
