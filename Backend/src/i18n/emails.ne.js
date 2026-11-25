/*
 * Nepali text of every email (utils/emailTemplates.js). Same keys and the same
 * {placeholders} as emails.en.js; a key missing here is sent in English.
 *
 * House rules: polite everyday Nepali (-नुहोस्), sentences end with "।"; QRCard, QR, SMS,
 * OTP, PDF, NFC, CV and every digit stay in Latin. Plain text only: the layout escapes it.
 *
 * Not here on purpose: the emails to print vendors and to the QRCard team inbox
 * (vendorOrder.*, vendorWithdrawn.*, siteMessage.*) are always English.
 */
module.exports = {
  /* the shared layout */
  'layout.button': 'QRCard खोल्नुहोस्',
  'layout.buttonFallback': 'बटनले काम गरेन भने यो लिङ्क खोल्नुहोस्:',
  'layout.why': 'तपाईंको खातामा यो इमेल खुला राखिएकाले तपाईंले यो पाउनुभएको हो।',
  'layout.settingsBefore': 'कुन-कुन इमेल पाउने भन्ने तपाईं ',
  'layout.settingsLink': 'सेटिङ',
  'layout.settingsAfter': 'मा छान्न सक्नुहुन्छ।',
  'layout.tagline': 'नेपालका लागि डिजिटल भिजिटिङ कार्ड',

  /* words several emails share */
  'common.hello': 'नमस्ते {name}। ',
  'common.validMinutes': '{minutes} मिनेटसम्म चल्छ',
  'common.cards': '{count} वटा कार्ड',
  'common.qrOnline': 'अनलाइन',
  'common.qrOffline': 'अफलाइन',
  'common.none': 'छैन',
  'common.notGiven': 'दिइएको छैन',
  'common.default': 'डिफल्ट',
  'row.order': 'अर्डर',
  'row.quantity': 'सङ्ख्या',
  'row.qrType': 'QR को प्रकार',
  'row.status': 'अवस्था',
  'row.amount': 'तिर्नुपर्ने रकम',
  'row.username': 'युजरनेम',
  'status.PENDING': 'पुष्टि हुन बाँकी',
  'status.CONFIRMED': 'पुष्टि भयो',
  'status.PROCESSING': 'छापिँदै छ',
  'status.DELIVERED': 'डेलिभर भयो',
  'status.COMPLETED': 'पूरा भयो',
  'status.CANCELLED': 'रद्द भयो',

  /* print order: to the customer */
  'orderReceipt.subject': 'QRCard अर्डर पुष्टि भयो #{id}',
  'orderReceipt.eyebrow': 'प्रिन्ट अर्डर',
  'orderReceipt.heading': 'अर्डर {ref} पुष्टि भयो',
  'orderReceipt.body': 'नमस्ते {name}। तपाईंको प्रिन्ट अर्डर हामीले पाएका छौँ। काम अगाडि बढ्दै जाँदा हामी तपाईंलाई जानकारी दिन्छौँ।',
  'orderReceipt.after': 'भुक्तानीको रसिद उपलब्ध भएमा यसै इमेलमा संलग्न हुन्छ।',
  'orderReceipt.footer': 'तपाईंले QRCard मा प्रिन्ट अर्डर गर्नुभएकाले यो इमेल पाउनुभएको हो।',

  /* sign-up and password */
  'signupOtp.subject': 'तपाईंको QRCard साइन अप पुष्टि गर्ने कोड',
  'signupOtp.eyebrow': 'स्वागत छ',
  'signupOtp.heading': 'आफ्नो इमेल पुष्टि गर्नुहोस्',
  'signupOtp.body': 'खाता बनाइसक्न यो कोड QRCard मा राख्नुहोस्।',
  'signupOtp.after': 'तपाईंले QRCard खाता बनाउन खोज्नुभएको होइन भने यो इमेललाई बेवास्ता गर्नुहोस्। कोडबिना कुनै खाता बन्दैन।',
  'signupOtp.footer': 'यो ठेगाना प्रयोग गरेर QRCard मा साइन अप गरिएकाले तपाईंले यो इमेल पाउनुभएको हो।',
  'signupOtp.preheader': 'तपाईंको QRCard पुष्टि गर्ने कोड',

  'signupConfirm.subject': 'आफ्नो QRCard खाता पुष्टि गर्नुहोस्',
  'signupConfirm.eyebrow': 'स्वागत छ',
  'signupConfirm.heading': 'आफ्नो खाता पुष्टि गर्नुहोस्',
  'signupConfirm.body': 'QRCard मा साइन अप गर्नुभएकोमा धन्यवाद। खाता बनाइसक्न यो इमेल ठेगाना तपाईंकै हो भनी पुष्टि गर्नुहोस्।',
  'signupConfirm.button': 'खाता पुष्टि गर्नुहोस्',
  'signupConfirm.expiry': 'यो लिङ्क एक पटक मात्र चल्छ र {hours} घण्टामा यसको म्याद सकिन्छ।',
  'signupConfirm.ignore': 'तपाईंले QRCard मा साइन अप गर्नुभएको होइन भने यो इमेललाई बेवास्ता गर्नुहोस्। लिङ्क खोलेर पुष्टि नगरेसम्म कुनै खाता बन्दैन।',
  'signupConfirm.footer': 'यो ठेगाना प्रयोग गरेर QRCard मा साइन अप गरिएकाले तपाईंले यो इमेल पाउनुभएको हो।',
  'signupConfirm.preheader': 'QRCard खाता बनाइसक्न आफ्नो इमेल ठेगाना पुष्टि गर्नुहोस्',

  'passwordReset.subject': 'QRCard - पासवर्ड रिसेट गर्ने OTP',
  'passwordReset.eyebrow': 'सुरक्षा',
  'passwordReset.heading': 'आफ्नो पासवर्ड रिसेट गर्नुहोस्',
  'passwordReset.body': 'तपाईंको QRCard खाताको पासवर्ड रिसेट गर्न अनुरोध आएको छ। नयाँ पासवर्ड राख्न यो कोड प्रयोग गर्नुहोस्।',
  'passwordReset.after': 'यो अनुरोध तपाईंले गर्नुभएको होइन भने यो इमेललाई बेवास्ता गर्नुहोस् र कोड कसैलाई नदिनुहोस्। तपाईंको पासवर्ड जस्ताको तस्तै रहन्छ।',
  'passwordReset.footer': 'यो ठेगानाका लागि पासवर्ड रिसेट गर्न अनुरोध गरिएकाले तपाईंले यो इमेल पाउनुभएको हो।',
  'passwordReset.preheader': 'तपाईंको QRCard पासवर्ड रिसेट गर्ने कोड',

  /* notifications */
  'newContact.subject': 'कसैले तपाईंलाई आफ्नो विवरण पठाउनुभएको छ',
  'newContact.eyebrow': 'नयाँ सम्पर्क',
  'newContact.button': 'सम्पर्क हेर्नुहोस्',

  'numberRequest.subject': 'फोन नम्बरका लागि नयाँ अनुरोध',
  'numberRequest.subjectCv': 'CV का लागि नयाँ अनुरोध',
  'numberRequest.body': 'कसैले तपाईंको कार्डमा भएको फोन नम्बर हेर्न अनुरोध गर्नुभएको छ। तपाईंले स्वीकृत गरेपछि मात्र उहाँले नम्बर पाउनुहुन्छ।',
  'numberRequest.bodyCv': 'कसैले तपाईंको कार्डमा भएको CV माग्नुभएको छ। तपाईंले स्वीकृत गरेपछि मात्र उहाँले CV पाउनुहुन्छ।',
  'numberRequest.eyebrow': 'विवरणको अनुरोध',
  'numberRequest.button': 'अनुरोध हेर्नुहोस्',

  'orderUpdate.eyebrow': 'प्रिन्ट अर्डर',
  'orderUpdate.button': 'अर्डर हेर्नुहोस्',

  'plan.eyebrow': 'प्लान र बिलिङ',
  'plan.button': 'प्लान र बिलिङ खोल्नुहोस्',
  'plan.renewButton': 'प्लान नवीकरण गर्नुहोस्',

  'payment.subject': 'भुक्तानी प्राप्त भयो',
  'payment.eyebrow': 'भुक्तानी',
  'payment.button': 'अर्डर हेर्नुहोस्',

  'followUps.headingOne': '1 जनालाई फलो-अप गर्ने बेला भयो',
  'followUps.headingMany': '{count} जनालाई फलो-अप गर्ने बेला भयो',
  'followUps.bodyOne': 'यो सम्पर्कलाई फेरि सम्झने बेला भयो:',
  'followUps.bodyMany': 'यी सम्पर्कहरूलाई फेरि सम्झने बेला भयो:',
  'followUps.eyebrow': 'फलो-अप',
  'followUps.button': 'फलो-अप खोल्नुहोस्',
  'followUps.item': '{name} (मिति: {day})',
  'followUps.itemPlace': '{name}, {place} मा भेट भएको (मिति: {day})',
  'followUps.aContact': 'एक जना सम्पर्क',

  'summary.eyebrow': 'दैनिक सारांश',
  'summary.button': 'एनालिटिक्स खोल्नुहोस्',

  'team.eyebrow': 'टिम',
  'team.button': 'टिम खोल्नुहोस्',

  'security.subject': 'QRCard: {title}',
  'security.eyebrow': 'खाताको सुरक्षा',
  'security.button': 'सेटिङ खोल्नुहोस्',
  'security.footer': 'तपाईंको QRCard खाताको साइन इन विवरण बदलिएकाले यो इमेल पठाइएको हो। सुरक्षासम्बन्धी सूचना सधैँ पठाइन्छ।',

  /* changing the account's email address: to the NEW address */
  'emailChange.subject': 'आफ्नो नयाँ QRCard इमेल ठेगाना पुष्टि गर्नुहोस्',
  'emailChange.heading': 'आफ्नो नयाँ इमेल ठेगाना पुष्टि गर्नुहोस्',
  'emailChange.body': 'एउटा QRCard खाताले अबदेखि यो इमेल ठेगाना प्रयोग गर्न अनुरोध गरेको छ। परिवर्तन गर्न यो ठेगाना तपाईंकै हो भनी पुष्टि गर्नुहोस्।',
  'emailChange.button': 'इमेल ठेगाना पुष्टि गर्नुहोस्',
  'emailChange.signedOut': 'तपाईंले पुष्टि गरेपछि खाता सबै डिभाइसबाट साइन आउट हुन्छ, र त्यसपछि यही ठेगानाबाट साइन इन गर्नुपर्छ।',
  'emailChange.ignore': 'यो अनुरोध तपाईंले गर्नुभएको होइन भने यो इमेललाई बेवास्ता गर्नुहोस्। लिङ्क खोलेर पुष्टि नगरेसम्म केही बदलिँदैन।',
  'emailChange.footer': 'यो ठेगाना एउटा QRCard खाताको नयाँ इमेल ठेगानाका रूपमा राखिएकाले तपाईंले यो इमेल पाउनुभएको हो।',
  'emailChange.preheader': 'QRCard इमेल बदल्ने काम पूरा गर्न यो ठेगाना पुष्टि गर्नुहोस्',

  /* team invitation */
  'teamInvite.subject': 'तपाईंलाई QRCard मा एउटा टिममा सामेल हुन निम्तो आएको छ',
  'teamInvite.heading': 'QRCard मा {team} टिममा सामेल हुनुहोस्',
  'teamInvite.intro': '{inviter} ले तपाईंलाई QRCard मा {team} टिममा सामेल हुन निम्तो दिनुभएको छ। QRCard डिजिटल भिजिटिङ कार्डको सेवा हो।',
  'teamInvite.meaning': 'तपाईंले स्वीकार गर्नुभयो भने तपाईंको QRCard कार्डमा {team} को नाम र ब्रान्डिङ देखिन्छ, र {team} ले त्यो कार्ड बन्द गर्न सक्छ, जस्तै तपाईंले कम्पनी छोड्नुभयो भने। तपाईं आफैँ जुनसुकै बेला टिम छोड्न सक्नुहुन्छ, त्यसपछि तपाईंको कार्ड फेरि व्यक्तिगत कार्ड बन्छ।',
  'teamInvite.expiry': 'यो निम्तो {days} दिनसम्म चल्छ। विवरण पढेर स्वीकार वा अस्वीकार गर्न यसलाई खोल्नुहोस्। तपाईं आफ्नो पुरानै QRCard खाता प्रयोग गर्न वा नयाँ खाता बनाउन सक्नुहुन्छ।',
  'teamInvite.eyebrow': 'टिमको निम्तो',
  'teamInvite.button': 'निम्तो हेर्नुहोस्',
  'teamInvite.footer': 'कसैले तपाईंको ठेगाना टिमको सदस्यका रूपमा राखेकाले तपाईंले यो इमेल पाउनुभएको हो। उहाँलाई चिन्नुहुन्न भने बेवास्ता गर्नुहोस्। तपाईंले स्वीकार नगरेसम्म केही बदलिँदैन।',

  /* verified email badge */
  'badge.subject': 'तपाईंको QRCard इमेल पुष्टि गर्ने कोड',
  'badge.eyebrow': 'पुष्टि',
  'badge.heading': 'यो इमेल ठेगाना पुष्टि गर्नुहोस्',
  'badge.body': 'QRCard खाता {username} ले {domain} मा इमेल पाउन सक्छ भनी देखाउन अनुरोध गरेको छ। पुष्टि गर्न यो कोड QRCard मा राख्नुहोस्।',
  'badge.after': 'पुष्टि भएपछि सार्वजनिक कार्डमा नामको छेउमा पुष्टि भएको चिह्न देखिन्छ, र कार्डको मालिकले {domain} मा इमेल पाउन सक्छ भन्ने जानकारी पनि। तपाईंको पूरा ठेगाना कहिल्यै देखाइँदैन।',
  'badge.ignore': 'यो अनुरोध तपाईंले गर्नुभएको होइन भने यो इमेललाई बेवास्ता गर्नुहोस् र कोड कसैलाई नदिनुहोस्। कोडबिना केही बदलिँदैन।',
  'badge.footer': 'यो ठेगाना QRCard मा पुष्टि गर्नका लागि राखिएकाले तपाईंले यो इमेल पाउनुभएको हो।',
  'badge.preheader': 'तपाईंको QRCard इमेल पुष्टि गर्ने कोड',

  /* appointments, feedback, inquiries: to the owner */
  'appointment.subject': 'भेटघाटको समयको अनुरोधबारे नयाँ जानकारी',
  'appointment.eyebrow': 'भेटघाटको समय',
  'appointment.button': 'अनुरोधहरू खोल्नुहोस्',

  'feedback.subject': 'नयाँ निजी प्रतिक्रिया',
  'feedback.body': 'एक जना ग्राहकले तपाईंको QRCard पेजबाट निजी प्रतिक्रिया पठाउनुभएको छ। यो तपाईंले मात्र देख्न सक्नुहुन्छ। यो सार्वजनिक रिभ्यु होइन।',
  'feedback.eyebrow': 'निजी प्रतिक्रिया',
  'feedback.button': 'प्रतिक्रिया पढ्नुहोस्',

  'inquiry.subject': 'तपाईंको QRCard पेजबाट नयाँ जिज्ञासा',
  'inquiry.body': 'कसैले तपाईंको QRCard पेजको जिज्ञासा फारम भर्नुभएको छ। उहाँका जवाफ तल छन्।',
  'inquiry.bodyKind': 'कसैले तपाईंको QRCard पेजमा "{kind}" फारम भर्नुभएको छ। उहाँका जवाफ तल छन्।',
  'inquiry.reply': 'उहाँले दिनुभएको सम्पर्कमा जवाफ पठाउनुहोस्।',
  'inquiry.eyebrow': 'जिज्ञासा',
  'inquiry.button': 'जिज्ञासा खोल्नुहोस्',

  /* appointments: to the visitor */
  'visitor.business': 'यो व्यवसाय',
  'visitor.footer': 'QRCard मा {business} लाई पठाइएको भेटघाटको समयको अनुरोधमा यो ठेगाना राखिएकाले तपाईंले यो इमेल पाउनुभएको हो। त्यो अनुरोध तपाईंले गर्नुभएको होइन भने बेवास्ता गर्नुहोस्।',
  'visitor.note': 'व्यवसायको सन्देश',
  'visitor.service': 'सेवा',
  'visitor.when': 'समय',
  'visitor.asked': 'तपाईंले माग्नुभएको समय',
  'visitor.suggested': 'सुझाइएको समय',
  'visitor.eyebrow': 'भेटघाटको समय',
  'visitor.confirmed.subject': 'तपाईंको भेटघाटको समय पुष्टि भयो',
  'visitor.confirmed.heading': '{business} ले तपाईंको भेटघाटको समय पुष्टि गर्‍यो',
  'visitor.confirmed.body': '{business} ले तपाईंको भेटघाटको समय पुष्टि गरेको छ। आउन नसक्ने भएमा कृपया उहाँहरूलाई सिधै सम्पर्क गर्नुहोस्।',
  'visitor.confirmed.button': 'भेटघाटको समय हेर्नुहोस्',
  'visitor.proposed.subject': 'तपाईंको भेटघाटका लागि अर्को समय सुझाइएको छ',
  'visitor.proposed.heading': '{business} ले अर्को समय सुझायो',
  'visitor.proposed.body': '{business} ले तपाईंले माग्नुभएको समयमा भेट्न नसक्ने भएकाले अर्को समय सुझाएको छ। तपाईंले स्वीकार नगरेसम्म भेटघाटको समय पुष्टि हुँदैन।',
  'visitor.proposed.button': 'स्वीकार वा अस्वीकार गर्नुहोस्',
  'visitor.declined.subject': 'तपाईंको भेटघाटको समयको अनुरोध अस्वीकार भयो',
  'visitor.declined.heading': '{business} ले तपाईंलाई भेटघाटको समय दिन सकेन',
  'visitor.declined.body': '{business} ले तपाईंको भेटघाटको समयको अनुरोध अस्वीकार गरेको छ। तपाईं उहाँहरूको पेजबाट अर्को समयका लागि नयाँ अनुरोध पठाउन सक्नुहुन्छ।',
  'visitor.declined.button': 'उहाँहरूको पेज खोल्नुहोस्',
}
