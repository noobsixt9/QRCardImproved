/*
 * English interface text for an order's history, shown to the customer on their order
 * (components/app/print/order-history-list.jsx). timeline.ne.js has the same keys.
 * The `line.<CODE>` keys follow the codes of Backend/src/modules/orders/order.events.js.
 */
export default {
  "title": "Order History",
  "loading": "Loading the order history",
  "error": "The order history could not be loaded.",
  "retry": "Try Again",
  "empty": "Nothing has been recorded for this order yet.",

  /* who did it */
  "by.you": "You",
  "by.qrcard": "QRCard",

  /* one line for each kind of event */
  "line.ORDER_PLACED": "Order placed",
  "line.PAYMENT_NOT_NEEDED": "Nothing to pay",
  "line.PAYMENT_STARTED": "Payment started",
  "line.PAYMENT_RECEIVED": "Payment received",
  "line.PAYMENT_FAILED": "Payment did not go through",
  "line.PROOF_UPLOADED": "Transfer slip uploaded",
  "line.PROOF_REPLACED": "Transfer slip replaced",
  "line.PROOF_REJECTED": "A new transfer slip is needed",
  "line.STATUS_CHANGED": "Order updated",
  "line.STATUS.PENDING": "Order waiting to be confirmed",
  "line.STATUS.CONFIRMED": "Order confirmed",
  "line.STATUS.PROCESSING": "Production started",
  "line.STATUS.DELIVERED": "Order delivered",
  "line.STATUS.COMPLETED": "Order completed",
  "line.ORDER_CANCELLED": "Order cancelled",
  "line.REFUND_RECORDED": "Refund sent",
  "line.TRACKING_ADDED": "Handed to the courier",
  "line.NOTE": "Note from QRCard",

  /* the smaller line under it */
  "detail.PAYMENT_NOT_NEEDED": "Your discounts covered the whole amount.",
  "detail.paidWith": "{amount} · {method}",
  "detail.method": "With {method}",
  "detail.failed.CANCELLED": "You can pay again.",
  "detail.failed.EXPIRED": "You can pay again.",
  "detail.failed.FAILED": "You can pay again.",
  "detail.PROOF_REJECTED": "Please upload a clear photo of the slip showing the full amount.",
  "detail.refund": "{amount} was sent back to you.",
  "detail.tracking": "{courier} · Tracking number {number}",
  "detail.trackingCourier": "Courier: {courier}",
  "detail.trackingNumber": "Tracking number {number}",

  /* payment methods */
  "method.COD": "Cash on Delivery",
  "method.ESEWA": "eSewa",
  "method.KHALTI": "Khalti",
  "method.BANK_TRANSFER": "Bank Transfer",

  /* lines rebuilt for orders placed before history was kept */
  "reconstructed.badge": "Rebuilt",
  "reconstructed.note": "Some times are approximate.",
}
