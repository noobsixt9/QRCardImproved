/*
 * English text of the payment receipt PDF for a print order (modules/orders/order.receipt.js,
 * drawn by utils/pdf.js). receipts.ne.js carries the same keys and {placeholders}.
 *
 * LEGAL: this document is a payment receipt. No text here may call it a tax invoice or a VAT
 * invoice; the one line that names a tax invoice ('footer.notInvoice') says it is not one.
 */
module.exports = {
  'title': 'Payment Receipt',
  'info.title': 'Payment Receipt {reference}',
  'info.subject': 'Payment receipt for order {order}',
  'stamp.paid': 'PAID',
  'stamp.unpaid': 'UNPAID',

  'meta.receiptNo': 'Receipt No.',
  'meta.order': 'Order',
  'meta.receiptDate': 'Receipt Date',
  'meta.orderPlaced': 'Order Placed',
  'date.ad': '{date} (AD)',

  'buyer.title': 'Received From',
  'buyer.company': 'Company',
  'buyer.pan': 'PAN / VAT No.',
  'buyer.phone': 'Phone',
  'delivery.title': 'Deliver To',
  'delivery.landmark': 'Landmark',
  'delivery.city': 'City',
  'delivery.zone': 'Zone',
  'block.empty': 'Not recorded on this order',
  'block.labelled': '{label}: {value}',
  'text.notDrawable': '(Not in Latin script - see the order in QRCard)',

  'table.item': 'ITEM',
  'table.qty': 'QTY',
  'table.unit': 'UNIT PRICE',
  'table.amount': 'AMOUNT',
  'sum.delivery': 'Delivery',
  'sum.deliveryIncluded': 'Included in Amount',
  'sum.deliveryFree': 'Free',
  'sum.total': 'Total',
  'sum.notRecorded': 'Not Recorded',

  'payment.title': 'PAYMENT',
  'payment.paid': 'Paid',
  'payment.paidOn': 'Paid on {date}',
  'payment.nothing': 'Nothing to Pay',
  'payment.nothingOn': 'Nothing to Pay on {date}',
  'payment.unpaid': 'Unpaid — {method}',
  'payment.method': 'Payment Method: {method}',
  'payment.due': 'No payment has been received for this order yet. The amount above is still due.',
  'payment.cancelled': 'This order was cancelled.',

  'footer.notInvoice': 'This is a payment receipt, not a tax invoice.',
  'footer.line': '{reference} · Order {order} · Amounts in Nepalese Rupees (NPR) · Dates in AD',

  /* what the receipt says about the order (order.receipt.js) */
  'method.COD': 'Cash on Delivery',
  'method.ESEWA': 'eSewa',
  'method.KHALTI': 'Khalti',
  'method.BANK_TRANSFER': 'Bank Transfer / Fonepay',
  'method.none': 'No Payment Needed (Covered by Discounts)',
  'method.unknown': 'Not Recorded',
  'product.paper': 'Printed Paper Visiting Cards',
  'product.paperOf': 'Printed Paper Visiting Cards - {paper} Paper',
  'product.nfc': 'NFC + QR Smart Card - {material}',
  'product.nfcDefault': 'Smart Card',
  'nfc.NFC_PVC': 'Matte PVC',
  'nfc.NFC_BAMBOO': 'Eco Bamboo',
  'nfc.NFC_METAL': 'Brushed Metal',
  'product.teamOne': '{line} (Team Order, {count} Member)',
  'product.teamMany': '{line} (Team Order, {count} Members)',
  'discount.coupon': 'Coupon',
  'discount.couponCode': 'Coupon {code}',
  'discount.credit': 'Referral Credit',
  'zone.INSIDE_RING_ROAD': 'Inside Ring Road (Kathmandu)',
  'zone.KATHMANDU_VALLEY': 'Kathmandu Valley (Outside Ring Road)',
  'zone.OUTSIDE_VALLEY': 'Outside Valley',
}
