/*
 * Nepali text for the public profile page. Same keys as public.en.js; a key missing
 * here falls back to English. Digits stay Latin, as Nepali apps show them.
 * Kept as they are: QR, QRCard, WhatsApp, Viber, CV.
 */
export default {
  /* language switch */
  "language.label": "Language / भाषा",
  "language.english": "English",
  "language.nepali": "नेपाली",

  /* page states */
  "state.loading": "प्रोफाइल लोड हुँदै छ",
  "state.notFoundTitle": "प्रोफाइल भेटिएन",
  "state.notFoundBody": "यो प्रोफाइल छैन वा हटाइएको छ।",
  "state.notFoundShort": "प्रोफाइल भेटिएन",
  "state.tooManyRequests": "धेरै पटक प्रयास भयो। केही बेरपछि फेरि प्रयास गर्नुहोस्।",
  "state.loadFailed": "प्रोफाइल लोड हुन सकेन। फेरि प्रयास गर्नुहोस्।",
  "state.backHome": "QRCard मा फर्कनुहोस्",
  "state.ownView": "तपाईं आफ्नै प्रोफाइल हेर्दै हुनुहुन्छ — यो भ्रमण गनिँदैन",

  /* owner preview */
  "notice.previewSignIn": "प्रकाशित नगरिएका परिवर्तन हेर्न प्रोफाइलको मालिकको रूपमा साइन इन गर्नुहोस्। यो अहिले सबैले देख्ने प्रोफाइल हो।",
  "notice.previewNotOwner": "तपाईं आफ्नै प्रोफाइलको मात्र प्रिभ्यु हेर्न सक्नुहुन्छ। यो अहिले सबैले देख्ने प्रोफाइल हो।",
  "notice.previewFailed": "प्रिभ्यु लोड हुन सकेन। यो अहिले सबैले देख्ने प्रोफाइल हो।",
  "preview.title": "प्रिभ्यु — तपाईंले मात्र देख्न सक्नुहुन्छ",
  "preview.back": "सम्पादनमा फर्कनुहोस्",
  "preview.withDraft": "प्रकाशित नगरिएका परिवर्तनसहितको तपाईंको प्रोफाइल। अरूले भने अझै पहिलेकै प्रोफाइल देख्छन्।",
  "preview.noDraft": "प्रकाशित नगरिएको कुनै परिवर्तन छैन, त्यसैले यो सबैले देख्ने प्रोफाइलजस्तै छ।",
  "preview.off": "यहाँ विवरण पठाउने, नम्बर माग्ने र ट्र्याकिङ बन्द छन्।",
  "preview.switchedOff": "प्रिभ्युमा बन्द छ",

  /* top bar and main actions */
  "action.showQr": "QR कोड देखाउनुहोस्",
  "action.share": "प्रोफाइल सेयर गर्नुहोस्",
  "action.saveContact": "सम्पर्क सेभ गर्नुहोस्",
  "action.exchangeContact": "आफ्नो विवरण पठाउनुहोस्",
  "action.messageOnWhatsApp": "{name}लाई WhatsApp मा म्यासेज गर्नुहोस्",
  "action.messageOnViber": "{name}लाई Viber मा म्यासेज गर्नुहोस्",
  "action.viberTitle": "यो डिभाइसमा Viber छ भने मात्र खुल्छ",
  "action.viberNote": "यो डिभाइसमा Viber एप छ भने मात्र खुल्छ।",
  "whatsapp.greeting": "नमस्ते {name}, तपाईंको QRCard बाट सम्पर्क गरेको हुँ।",

  /* contact rows */
  "contact.phone": "फोन नम्बर",
  "contact.email": "इमेल",
  "contact.website": "वेबसाइट",
  "contact.address": "ठेगाना",
  "contact.profileLink": "प्रोफाइल लिङ्क",
  "contact.copy": "{label} कपी गर्नुहोस्",
  "contact.opensInMaps": "नक्सामा खुल्छ",
  "contact.viewOnMap": "नक्सामा हेर्नुहोस्",
  "toast.copied": "{label} कपी भयो",
  "toast.copyFailed": "कपी गर्न सकिएन",
  "toast.contactDownloaded": "सम्पर्क डाउनलोड भयो",

  /* phone number on request */
  "phone.onRequest": "फोन नम्बर अनुरोध गरेपछि मात्र",
  "phone.pending": "अनुरोध पठाइयो — स्वीकृतिको प्रतीक्षामा",
  "phone.denied": "अनुरोध अस्वीकार भयो — उहाँले यो नम्बर दिन चाहनुभएन।",
  "phone.approved": "अनुरोध स्वीकृत भयो — नम्बर हेर्न यो पेज रिफ्रेस गर्नुहोस्।",
  "phone.request": "नम्बर माग्नुहोस्",
  "request.title": "फोन नम्बर माग्नुहोस्",
  "request.description": "{name}ले यो नम्बर अनुरोध गरेपछि मात्र दिनुहुन्छ। आफ्नो विवरण पठाउनुहोस्, उहाँले स्वीकृत गरेपछि नम्बर देखिन्छ।",
  "request.contact": "तपाईंको फोन नम्बर वा इमेल *",
  "request.contactHelp": "कसले नम्बर माग्दै छ भनेर {name}लाई थाहा होस्।",
  "request.message": "सन्देश",
  "request.messageHelp": "ऐच्छिक। नम्बर किन चाहिएको हो, लेख्न सक्नुहुन्छ।",
  "request.send": "अनुरोध पठाउनुहोस्",
  "request.sentTitle": "अनुरोध पठाइयो",
  "request.sentBody": "{name}ले तपाईंको अनुरोध देख्नुहुनेछ। स्वीकृत भयो कि भएन भनेर हेर्न यही डिभाइसमा यो पेज फेरि खोल्नुहोस्।",
  "request.sentToast": "अनुरोध पठाइयो",
  "request.failed": "अहिले तपाईंको अनुरोध पठाउन सकिएन।",
  "request.errorNameLong": "नाम 80 अक्षरभन्दा छोटो राख्नुहोस्।",
  "request.errorContact": "आफ्नो फोन नम्बर वा इमेल लेख्नुहोस्।",
  "request.errorContactInvalid": "सही फोन नम्बर वा इमेल लेख्नुहोस्।",
  "request.errorMessageLong": "सन्देश {max} अक्षरभन्दा छोटो राख्नुहोस्।",

  /* shared form text */
  "form.name": "तपाईंको नाम *",
  "form.errorName": "कृपया आफ्नो नाम लेख्नुहोस्।",
  "form.cancel": "रद्द गर्नुहोस्",
  "form.sending": "पठाउँदै…",
  "form.done": "ठिक छ",
  "form.tooManyRequests": "धेरै पटक प्रयास भयो। केही बेरपछि फेरि प्रयास गर्नुहोस्।",

  /* exchange contact */
  "exchange.title": "{name}लाई आफ्नो विवरण पठाउनुहोस्",
  "exchange.description": "आफ्नो सम्पर्क विवरण छोड्नुहोस्, उहाँले तपाईंलाई तुरुन्तै सम्पर्क गर्न सक्नुहुन्छ।",
  "exchange.email": "इमेल",
  "exchange.phone": "फोन नम्बर",
  "exchange.role": "पद",
  "exchange.company": "कम्पनी",
  "exchange.note": "नोट",
  "exchange.namePlaceholder": "सीता गुरुङ",
  "exchange.emailPlaceholder": "you@company.com",
  "exchange.phonePlaceholder": "+977 980 000 0000",
  "exchange.rolePlaceholder": "प्रोडक्ट म्यानेजर",
  "exchange.companyPlaceholder": "हिमाल क्रिएटिभ",
  "exchange.notePlaceholder": "कार्यक्रममा भेट्दा खुसी लाग्यो!",
  "exchange.send": "विवरण पठाउनुहोस्",
  "exchange.errorContact": "उहाँले सम्पर्क गर्न सक्ने गरी इमेल वा फोन नम्बर लेख्नुहोस्।",
  "exchange.failed": "अहिले तपाईंको विवरण पठाउन सकिएन।",
  "exchange.sentToast": "{name}लाई विवरण पठाइयो",
  "exchange.sentTitle": "विवरण पठाइयो",
  "exchange.sentBody": "तपाईंको सम्पर्क विवरण सिधै {name}लाई पठाइएको छ।",
  "exchange.sayHi": "WhatsApp मा नमस्ते भन्नुहोस्",
  "exchange.sayHiMessage": "नमस्ते {name}, मैले भर्खरै QRCard मा तपाईंलाई आफ्नो विवरण पठाएको छु।",
  "exchange.getCard": "आफ्नै कार्ड बनाउनुहोस्",

  /* profile QR dialog */
  "qr.description": "यो कार्ड खोल्न जुनसुकै फोनको क्यामेराले स्क्यान गर्नुहोस्।",
  "qr.alt": "{name}को QR कोड",
  "qr.copyLink": "प्रोफाइल लिङ्क कपी गर्नुहोस्",

  /* event banner */
  "event.aria": "विशेष कार्यक्रम",
  "event.label": "विशेष कार्यक्रम",
  "event.until": "{when} सम्म",
  "event.openLink": "लिङ्क खोल्नुहोस्",

  /* business */
  "business.directions": "बाटो हेर्नुहोस्",
  "business.payByQr": "QR बाट भुक्तानी गर्नुहोस्",
  "business.payDescription": "{name}लाई भुक्तानी गर्न आफ्नो पेमेन्ट एपबाट यो QR स्क्यान गर्नुहोस्।",
  "business.payFailed": "भुक्तानी QR लोड हुन सकेन।",
  "business.payAlt": "भुक्तानी QR कोड",
  "business.payAltLabelled": "भुक्तानी QR कोड: {label}",
  "business.payScreenshot": "भुक्तानी गर्ने फोनमै यो हेर्दै हुनुहुन्छ? स्क्रिनसट लिनुहोस्, अनि पेमेन्ट एपको स्क्यानरमा ग्यालरीबाट त्यो फोटो छान्नुहोस्।",
  "business.items": "मूल्य सूची",
  "business.showLess": "कम देखाउनुहोस्",
  "business.showAll": "सबै {count} देखाउनुहोस्",
  "business.review": "रिभ्यु लेख्नुहोस्",
  "business.reviewHint": "Google नयाँ ट्याबमा खुल्छ",
  "wifi.title": "ग्राहकका लागि Wi-Fi",
  "wifi.network": "नेटवर्क",
  "wifi.password": "पासवर्ड",
  "wifi.copyPassword": "पासवर्ड कपी गर्नुहोस्",
  "wifi.copied": "कपी भयो",
  "wifi.passwordCopied": "Wi-Fi को पासवर्ड कपी भयो",
  "wifi.open": "खुला नेटवर्क — पासवर्ड चाहिँदैन",
  "price.rupees": "रु. {amount}",

  /* opening hours */
  "hours.aria": "खुल्ने समय",
  "hours.title": "खुल्ने समय",
  "hours.openNow": "अहिले खुला छ",
  "hours.closedNow": "अहिले बन्द छ",
  "hours.today": "आज",
  "hours.closed": "बन्द",
  "hours.allDay": "24 सै घण्टा खुला",
  "hours.nepalTime": "समय नेपालको समय अनुसार देखाइएको छ।",
  "hours.range": "{from} – {to}",

  /* days */
  "day.sunday": "आइतबार",
  "day.monday": "सोमबार",
  "day.tuesday": "मङ्गलबार",
  "day.wednesday": "बुधबार",
  "day.thursday": "बिहीबार",
  "day.friday": "शुक्रबार",
  "day.saturday": "शनिबार",

  /* clock: the part of the day goes before the time, e.g. "बिहान 10:00", "बेलुका 6:00" */
  "time.clock": "{period} {time}",
  "time.lateNight": "राति",
  "time.morning": "बिहान",
  "time.afternoon": "दिउँसो",
  "time.evening": "बेलुका",
  "time.night": "राति",

  /* dates */
  "date.monthDay": "{month} {day}",
  "date.dateTime": "{date}, {time}",
  "month.1": "जनवरी",
  "month.2": "फेब्रुअरी",
  "month.3": "मार्च",
  "month.4": "अप्रिल",
  "month.5": "मे",
  "month.6": "जुन",
  "month.7": "जुलाई",
  "month.8": "अगस्ट",
  "month.9": "सेप्टेम्बर",
  "month.10": "अक्टोबर",
  "month.11": "नोभेम्बर",
  "month.12": "डिसेम्बर",

  /* student */
  "student.education": "शिक्षा",
  "student.institution": "शैक्षिक संस्था",
  "student.program": "कोर्स",
  "student.graduationYear": "पढाइ सकिने वर्ष",
  "student.skills": "सीपहरू",
  "student.projects": "प्रोजेक्टहरू",
  "student.downloadCv": "CV डाउनलोड गर्नुहोस्",

  /* footer */
  "footer.create": "30 सेकेन्डमै आफ्नै निःशुल्क QRCard बनाउनुहोस्",
  "footer.poweredBy": "{brand} द्वारा सञ्चालित",
}
