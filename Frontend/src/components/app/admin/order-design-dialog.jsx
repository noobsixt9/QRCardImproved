import { Check, Download } from "lucide-react"
import { PrintOrderStatus } from "@/components/app/admin/print-parts"
import { accentOf, cornerLabel, previewImageRadius, templatePreviewProps } from "@/components/app/admin/order-design"
import { shortId } from "@/components/app/admin/print-status"
import { ScaledCard } from "@/components/app/print/card-thumb"
import { formatDate, parseOrderNotes } from "@/components/app/print/order-status"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

function Detail({ label, full = false, className, children }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", full && "col-span-2")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("text-sm font-medium break-words", className)}>{children}</dd>
    </div>
  )
}

function Side({ label, children }) {
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      {children}
      <figcaption className="text-center text-xs text-muted-foreground">{label}</figcaption>
    </figure>
  )
}

/* Front and back of the card. A custom design shows the previews saved with the order;
   a template order is redrawn from its settings. Also drawn in the order's detail panel. */
export function DesignSides({ order }) {
  const config = order.design_config || {}
  const saved = [
    { label: "Front", src: config.preview_front },
    { label: "Back", src: config.preview_back },
  ].filter((side) => side.src)

  if (saved.length > 0) {
    return (
      <div className="grid gap-4 rounded-xl bg-muted/50 p-4 sm:grid-cols-2">
        {saved.map((side) => (
          <Side key={side.label} label={side.label}>
            <img
              src={side.src}
              alt={`${side.label} of the card for order ${shortId(order.id)}`}
              className="aspect-[7/4] w-full bg-paper object-cover shadow-md ring-1 ring-foreground/10"
              style={{ borderRadius: previewImageRadius(config) }}
            />
          </Side>
        ))}
      </div>
    )
  }

  if (config.custom) {
    return (
      <p className="rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">
        No preview saved. Download the print file.
      </p>
    )
  }

  const card = templatePreviewProps(order)
  return (
    <div className="grid gap-4 rounded-xl bg-muted/50 p-4 sm:grid-cols-2">
      <Side label="Front"><ScaledCard {...card} side="front" /></Side>
      <Side label="Back"><ScaledCard {...card} side="back" /></Side>
    </div>
  )
}

/**
 * The card design of one order: both sides, the settings it was ordered with, the print
 * file download, and Confirm or Cancel while the order is still waiting for review.
 */
export function OrderDesignDialog({ order, open, onOpenChange, onDownload, downloading = false, onConfirm, onCancel }) {
  const config = order?.design_config || {}
  const custom = Boolean(config.custom)
  const details = parseOrderNotes(order?.notes)
  const notes = details ? details.extra : order?.notes

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-medium tracking-tight">
            Card Design for Order {order ? shortId(order.id) : ""}
          </DialogTitle>
          <DialogDescription className="sr-only">Card design and print file.</DialogDescription>
        </DialogHeader>

        {order && (
          <>
            <DesignSides order={order} />

            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Detail label="Customer">{order.user?.username || order.user?.email || "Unknown"}</Detail>
              <Detail label="Design">
                <span className="flex flex-wrap items-center gap-1.5">
                  {config.template || "Minimal"}
                  {custom && <Badge variant="secondary">Custom</Badge>}
                </span>
              </Detail>
              <Detail label="QR Type">{config.card_qr_type || order.qr_type}</Detail>
              <Detail label="Quantity"><span className="tabular-nums">{order.quantity} Cards</span></Detail>
              <Detail label="Corners">{cornerLabel(config)}</Detail>
              <Detail label="Paper">{config.paper_type || "Not Set"}</Detail>
              {!custom && (
                <Detail label="Accent Color">
                  <span className="flex items-center gap-2">
                    <span aria-hidden="true" className="size-4 shrink-0 rounded-full border" style={{ background: accentOf(config) }} />
                    <span className="font-mono text-xs">{accentOf(config)}</span>
                  </span>
                </Detail>
              )}
              <Detail label="Print File">{order.has_print_file ? "Print-Ready File" : "Legacy Layout"}</Detail>
              <Detail label="Vendor">{order.vendor?.name || "Not Assigned"}</Detail>
              <Detail label="Ordered">{formatDate(order.created_at)}</Detail>
              <Detail label="Status" full>
                <PrintOrderStatus status={order.status} className="w-40" />
              </Detail>
              <Detail label="Customer Notes" full className="font-normal whitespace-pre-wrap">{notes || "None"}</Detail>
            </dl>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
              <Button type="button" variant="outline" disabled={downloading} onClick={() => onDownload(order.id)}>
                <Download data-icon="inline-start" />
                {downloading ? "Downloading…" : "Download Print File"}
              </Button>
              {order.status === "PENDING" && (
                <>
                  <Button type="button" variant="destructive" onClick={() => onCancel(order.id)}>Cancel Order</Button>
                  <Button type="button" onClick={() => onConfirm(order.id)}>
                    <Check data-icon="inline-start" />
                    Confirm Order
                  </Button>
                </>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
