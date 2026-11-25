import { OrderDesignDialog } from "@/components/app/admin/order-design-dialog"
import { OrderVendorDialog } from "@/components/app/admin/order-vendor-dialog"
import { PrintConfirm } from "@/components/app/admin/print-parts"
import { shortId } from "@/components/app/admin/print-status"
import { RefundDialog } from "@/components/app/admin/refund-dialog"
import { TeamOrderDialog } from "@/components/app/admin/team-order-dialog"
import { MarkPaidConfirm, ProofDialog, TrackingDialog } from "@/components/app/print/admin-order-parts"

/**
 * Every dialog of the admin Orders page, mounted once. A table row and the order's detail
 * panel both open them through useOrderActions, so there is one of each and one behaviour.
 * `dialogs` is the `dialogs` part of that hook; `changed` is told the server's answer.
 */
export function OrderDialogs({ dialogs, vendors, changed }) {
  const closer = (kind) => (open) => { if (!open) dialogs.hide(kind) }
  const cancelOrder = dialogs.order("cancel")
  const cancelId = dialogs.openId("cancel")

  return (
    <>
      <OrderVendorDialog
        order={dialogs.order("vendor")}
        vendors={vendors}
        open={dialogs.isOpen("vendor")}
        onOpenChange={closer("vendor")}
        onSent={changed}
      />

      <OrderDesignDialog
        order={dialogs.order("design")}
        open={dialogs.isOpen("design")}
        onOpenChange={closer("design")}
        onDownload={dialogs.downloadPrintFile}
        downloading={dialogs.downloading}
        onConfirm={(id) => dialogs.setStatus(id, "CONFIRMED")}
        onCancel={(id) => dialogs.show("cancel", id)}
      />

      <TeamOrderDialog
        order={dialogs.order("team")}
        open={dialogs.isOpen("team")}
        onOpenChange={closer("team")}
        onSaved={changed}
      />

      <RefundDialog
        order={dialogs.order("refund")}
        open={dialogs.isOpen("refund")}
        onOpenChange={closer("refund")}
        onSaved={changed}
      />

      <TrackingDialog
        order={dialogs.order("tracking")}
        open={dialogs.isOpen("tracking")}
        onOpenChange={closer("tracking")}
        onSaved={changed}
      />

      <ProofDialog
        order={dialogs.order("proof")}
        open={dialogs.isOpen("proof")}
        onOpenChange={closer("proof")}
        onMarkPaid={(order) => dialogs.show("paid", order.id)}
        onRejected={(updated) => { changed(updated); dialogs.hide("proof") }}
      />

      <MarkPaidConfirm
        order={dialogs.order("paid")}
        open={dialogs.isOpen("paid")}
        onOpenChange={(open) => { if (!open && !dialogs.markingPaid) dialogs.hide("paid") }}
        onConfirm={() => dialogs.markPaid(dialogs.openId("paid"))}
      />

      <PrintConfirm
        open={dialogs.isOpen("cancel")}
        onOpenChange={closer("cancel")}
        title={`Cancel Order ${cancelOrder ? shortId(cancelOrder.id) : ""}`}
        description={cancelOrder?.payment_status === "PAID" && cancelOrder?.total_amount !== 0
          ? "This order is paid and will need a refund. Cancelling cannot be reversed."
          : "Cancelling cannot be reversed."}
        actionLabel="Cancel Order"
        onConfirm={() => { dialogs.setStatus(cancelId, "CANCELLED"); dialogs.hide("cancel") }}
      />
    </>
  )
}
