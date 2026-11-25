/*
 * Nepali text of the in-app notifications. Same keys and {placeholders} as
 * notifications.en.js; a key missing here is shown in English.
 *
 * House rules: polite everyday Nepali, sentences end with "।"; QRCard, QR, NFC, CV, eSewa,
 * Khalti and every digit stay in Latin. A person's name is followed directly by ले / लाई.
 */
module.exports = {
  /* labels of the details panel in the email */
  'row.name': 'नाम',
  'row.role': 'पद',
  'row.company': 'कम्पनी',
  'row.email': 'इमेल',
  'row.phone': 'फोन',
  'row.theirContact': 'उहाँको सम्पर्क',
  'row.service': 'सेवा',
  'row.preferredTime': 'रोजेको समय',
  'row.time': 'समय',
  'row.rating': 'रेटिङ',
  'row.courier': 'कुरियर',
  'row.tracking': 'ट्र्याकिङ नम्बर',

  /* someone shared their details */
  'contact.title': '{name}ले आफ्नो विवरण पठाउनुभयो',
  'contact.titleAnon': 'कसैले आफ्नो विवरण पठाउनुभयो',
  'contact.body': '{from}।',
  'contact.bodyAt': '{from}, {event} मा।',
  'source.card': 'तपाईंको छापिएको कार्डबाट',
  'source.nfc': 'NFC ट्यापबाट',
  'source.signature': 'तपाईंको इमेल सिग्नेचरबाट',
  'source.link': 'तपाईंले सेयर गरेको लिङ्कबाट',
  'source.other': 'स्रोत: {source}',
  'source.unknown': 'थाहा छैन',

  /* requests for a hidden phone number or CV */
  'number.title': '{name}ले तपाईंको नम्बर माग्नुभयो',
  'number.titleAnon': 'कसैले तपाईंको नम्बर माग्नुभयो',
  'cv.title': '{name}ले तपाईंको CV माग्नुभयो',
  'cv.titleAnon': 'कसैले तपाईंको CV माग्नुभयो',
  'request.wrote': 'उहाँले लेख्नुभएको: {message}',
  'request.decide': 'सम्पर्कहरूमा गएर अनुरोध स्वीकृत वा अस्वीकृत गर्नुहोस्।',

  /* print orders */
  'cards.one': '{count} वटा कार्ड',
  'cards.many': '{count} वटा कार्ड',
  'order.CONFIRMED.title': 'अर्डर #{ref} पुष्टि भयो',
  'order.CONFIRMED.body': 'तपाईंको {cards}को अर्डर हामीले पुष्टि गरेका छौँ। छपाइ चाँडै सुरु हुन्छ।',
  'order.PROCESSING.title': 'अर्डर #{ref} छापिँदै छ',
  'order.PROCESSING.body': 'तपाईंका {cards} अहिले छापाखानामा पुगेका छन्।',
  'order.DELIVERED.title': 'अर्डर #{ref} डेलिभर भयो',
  'order.DELIVERED.body': 'तपाईंका {cards} डेलिभर भएको जनाइएको छ।',
  'order.COMPLETED.title': 'अर्डर #{ref} पूरा भयो',
  'order.COMPLETED.body': 'यो अर्डर सकियो। QRCard बाट कार्ड छाप्नुभएकोमा धन्यवाद।',
  'order.CANCELLED.title': 'अर्डर #{ref} रद्द भयो',
  'order.CANCELLED.body': 'यो अर्डर रद्द गरिएको छ। तपाईंलाई यो अनपेक्षित लागेको भए सपोर्टमा सम्पर्क गर्नुहोस्।',
  'shipped.title': 'अर्डर #{ref} बाटोमा छ',
  'shipped.body': 'ट्र्याकिङ नम्बर: {tracking}।',
  'shipped.bodyCourier': '{courier} बाट पठाइएको छ। ट्र्याकिङ नम्बर: {tracking}।',

  /* payments */
  'provider.ESEWA': 'eSewa',
  'provider.KHALTI': 'Khalti',
  'provider.BANK_TRANSFER': 'बैंक ट्रान्सफर',
  'provider.COD': 'क्यास अन डेलिभरी',
  'provider.other': 'अनलाइन भुक्तानी',
  'payment.title': 'भुक्तानी प्राप्त भयो',
  'payment.body': 'अर्डर #{ref} का लागि {provider} बाट {amount} प्राप्त भयो।',
  'refund.title': 'रकम फिर्ता पठाइयो',
  'refund.body': 'रद्द भएको अर्डर #{ref} को {amount} फिर्ता गरिएको छ। तपाईंको खातामा आइपुग्न केही दिन लाग्न सक्छ।',
  'referral.title': 'रेफरल क्रेडिट पाउनुभयो',
  'referral.body': 'तपाईंले निम्तो दिएको व्यक्तिले आफ्नो पहिलो प्रिन्ट अर्डरको भुक्तानी गर्नुभएकाले तपाईंको खातामा {amount} क्रेडिट थपिएको छ। अर्को अर्डरको चेकआउटमा यो प्रयोग गर्नुहोस्।',

  /* follow-ups and the daily summary */
  'followUp.title': '{name}लाई फलो-अप गर्नुहोस्',
  'followUp.titleAnon': 'एक जना सम्पर्कलाई फलो-अप गर्नुहोस्',
  'followUp.body': 'फलो-अपको मिति {day} राखिएको थियो।',
  'followUp.bodyPlace': 'तपाईंहरूको भेट {place} मा भएको थियो। फलो-अपको मिति {day} राखिएको थियो।',
  'summary.titleOne': 'हिजो तपाईंको कार्ड {count} पटक हेरियो',
  'summary.titleMany': 'हिजो तपाईंको कार्ड {count} पटक हेरियो',
  'summary.body': 'त्यो {day} को कुरा हो। भिजिटहरू कहाँबाट आए भनेर हेर्न एनालिटिक्स खोल्नुहोस्।',

  /* teams */
  'team.fallbackTeam': 'तपाईंको टिम',
  'team.fallbackMember': 'एक जना सदस्य',
  'team.accepted.title': '{member} {team} मा सामेल हुनुभयो',
  'team.accepted.body': 'उहाँले निम्तो स्वीकार गर्नुभयो। अब उहाँको कार्डमा टिमको लक गरिएको ब्रान्डिङ देखिन्छ।',
  'team.declined.title': '{member}ले निम्तो अस्वीकार गर्नुभयो',
  'team.declined.body': 'उहाँले {team} मा सामेल नहुने निर्णय गर्नुभयो। उहाँको कम्पनी कार्ड अब देखिँदैन।',
  'team.left.title': '{member}ले {team} छोड्नुभयो',
  'team.left.body': 'उहाँको कार्ड फेरि टिमको ब्रान्डिङबिनाको व्यक्तिगत कार्ड भएको छ।',
  'team.deactivated.title': '{team} ले तपाईंको कार्ड बन्द गर्‍यो',
  'team.deactivated.body': 'अब भिजिटरले तपाईंको कार्ड सक्रिय छैन भन्ने देख्छन्। व्यक्तिगत कार्ड फिर्ता पाउन तपाईं टिम छोड्न सक्नुहुन्छ।',
  'team.reactivated.title': '{team} ले तपाईंको कार्ड फेरि खोल्यो',
  'team.reactivated.body': 'तपाईंको कार्ड टिमको ब्रान्डिङसहित फेरि चालु भएको छ।',
  'team.removed.title': 'तपाईंलाई {team} बाट हटाइयो',
  'team.removed.body': 'तपाईंको कार्ड फेरि टिमको ब्रान्डिङबिनाको व्यक्तिगत कार्ड भएको छ।',

  /* appointments */
  'appointment.requested.title': '{name}ले भेटघाटको समय माग्नुभयो',
  'appointment.requested.titleAnon': 'कसैले भेटघाटको समय माग्नुभयो',
  'appointment.requested.body': '{when}। अनुरोधहरूमा गएर यसलाई पुष्टि वा अस्वीकार गर्नुहोस्, वा अर्को समय सुझाउनुहोस्।',
  'appointment.requested.bodyService': '{service}, {when}। अनुरोधहरूमा गएर यसलाई पुष्टि वा अस्वीकार गर्नुहोस्, वा अर्को समय सुझाउनुहोस्।',
  'appointment.customer': 'एक जना ग्राहक',
  'appointment.accepted.title': '{name}ले तपाईंले सुझाएको समय स्वीकार गर्नुभयो',
  'appointment.accepted.body': 'भेटघाट {when} का लागि पुष्टि भयो।',
  'appointment.declined.title': '{name}ले तपाईंले सुझाएको समय अस्वीकार गर्नुभयो',
  'appointment.declined.body': 'यो अनुरोध बन्द भयो। अर्को समय दिन चाहनुहुन्छ भने उहाँलाई सम्पर्क गर्नुहोस्।',
  'appointment.cancelled.title': '{name}ले आफ्नो भेटघाटको समयको अनुरोध रद्द गर्नुभयो',
  'appointment.cancelled.body': 'त्यो {when} का लागि थियो। तपाईंले अब केही गर्नुपर्दैन।',

  /* private feedback */
  'feedback.title': 'नयाँ निजी प्रतिक्रिया: 5 मा {rating}',
  'feedback.rating': '5 मा {rating}',
  'feedback.wrote': 'उहाँले लेख्नुभएको: {comment}',
  'feedback.noComment': 'कुनै टिप्पणी लेखिएको छैन। हेर्न अनुरोधहरू खोल्नुहोस्।',

  /* inquiry forms */
  'inquiry.title': '{name}ले जिज्ञासा पठाउनुभयो',
  'inquiry.titleAnon': 'कसैले जिज्ञासा पठाउनुभयो',
  'inquiry.body': '{label}: {answer}। जवाफ दिन अनुरोधहरू खोल्नुहोस्।',
  'inquiry.bodyMore': '{label}: {answer} (र अरू {more} वटा)। जवाफ दिन अनुरोधहरू खोल्नुहोस्।',
  'inquiry.bodyEmpty': 'हेर्न र जवाफ दिन अनुरोधहरू खोल्नुहोस्।',
}
