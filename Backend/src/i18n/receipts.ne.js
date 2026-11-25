/*
 * Nepali text of the payment receipt PDF. Same keys and {placeholders} as receipts.en.js.
 * Digits, "Rs." amounts, receipt and order numbers, QRCard, NFC, QR, PAN, VAT, eSewa, Khalti
 * and Fonepay stay in Latin. Dates are AD and say so.
 *
 * LEGAL: this is a translation of the English receipt, made for convenience. It says the
 * same things and no more: it must never call the document a tax invoice (कर बीजक) except
 * in the one line that says it is not one.
 */
module.exports = {
  'title': 'भुक्तानीको रसिद',
  'info.title': 'भुक्तानीको रसिद {reference}',
  'info.subject': 'अर्डर {order} को भुक्तानीको रसिद',
  'stamp.paid': 'भुक्तानी भयो',
  'stamp.unpaid': 'भुक्तानी बाँकी',

  'meta.receiptNo': 'रसिद नं.',
  'meta.order': 'अर्डर',
  'meta.receiptDate': 'रसिद मिति',
  'meta.orderPlaced': 'अर्डर गरेको मिति',
  'date.ad': '{date} (AD)',

  'buyer.title': 'रकम तिर्ने',
  'buyer.company': 'कम्पनी',
  'buyer.pan': 'PAN / VAT नं.',
  'buyer.phone': 'फोन',
  'delivery.title': 'डेलिभरी गर्ने ठेगाना',
  'delivery.landmark': 'नजिकको चिनारी ठाउँ',
  'delivery.city': 'सहर',
  'delivery.zone': 'डेलिभरी क्षेत्र',
  'block.empty': 'यो अर्डरमा उल्लेख छैन',
  'block.labelled': '{label}: {value}',
  'text.notDrawable': '(यो लिपि छाप्न मिलेन - QRCard मा अर्डर हेर्नुहोस्)',

  'table.item': 'विवरण',
  'table.qty': 'सङ्ख्या',
  'table.unit': 'प्रति कार्ड मूल्य',
  'table.amount': 'रकम',
  'sum.delivery': 'डेलिभरी',
  'sum.deliveryIncluded': 'रकममै समावेश',
  'sum.deliveryFree': 'निःशुल्क',
  'sum.total': 'जम्मा',
  'sum.notRecorded': 'उल्लेख छैन',

  'payment.title': 'भुक्तानी',
  'payment.paid': 'भुक्तानी भइसकेको',
  'payment.paidOn': '{date} मा भुक्तानी भएको',
  'payment.nothing': 'तिर्नुपर्ने केही छैन',
  'payment.nothingOn': 'तिर्नुपर्ने केही छैन ({date})',
  'payment.unpaid': 'भुक्तानी बाँकी — {method}',
  'payment.method': 'भुक्तानीको माध्यम: {method}',
  'payment.due': 'यो अर्डरको भुक्तानी अहिलेसम्म प्राप्त भएको छैन। माथिको रकम तिर्न बाँकी छ।',
  'payment.cancelled': 'यो अर्डर रद्द गरिएको छ।',

  'footer.notInvoice': 'यो भुक्तानीको रसिद हो, कर बीजक (Tax Invoice) होइन।',
  'footer.line': '{reference} · अर्डर {order} · रकम नेपाली रुपैयाँ (NPR) मा · मिति AD (ईस्वी संवत्) अनुसार',

  /* what the receipt says about the order */
  'method.COD': 'क्यास अन डेलिभरी',
  'method.ESEWA': 'eSewa',
  'method.KHALTI': 'Khalti',
  'method.BANK_TRANSFER': 'बैंक ट्रान्सफर / Fonepay',
  'method.none': 'भुक्तानी गर्नु नपर्ने (छुटले पूरै रकम समेटेको)',
  'method.unknown': 'उल्लेख छैन',
  'product.paper': 'छापिएका कागजका भिजिटिङ कार्ड',
  'product.paperOf': 'छापिएका कागजका भिजिटिङ कार्ड - {paper} कागज',
  'product.nfc': 'NFC + QR स्मार्ट कार्ड - {material}',
  'product.nfcDefault': 'स्मार्ट कार्ड',
  'nfc.NFC_PVC': 'म्याट PVC',
  'nfc.NFC_BAMBOO': 'इको बाँस',
  'nfc.NFC_METAL': 'ब्रस्ड मेटल',
  'product.teamOne': '{line} (टिम अर्डर, {count} जना सदस्य)',
  'product.teamMany': '{line} (टिम अर्डर, {count} जना सदस्य)',
  'discount.coupon': 'कुपन',
  'discount.couponCode': 'कुपन {code}',
  'discount.credit': 'रेफरल क्रेडिट',
  'zone.INSIDE_RING_ROAD': 'रिङरोडभित्र (काठमाडौं)',
  'zone.KATHMANDU_VALLEY': 'काठमाडौं उपत्यका (रिङरोडबाहिर)',
  'zone.OUTSIDE_VALLEY': 'उपत्यकाबाहिर',
}
