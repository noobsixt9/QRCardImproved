/*
 * Nepali text for business info. Same keys as bizinfo.en.js. Brand names, QR, URLs and
 * digits stay Latin; BS month names come from src/lib/bs-date.js.
 */
export default {
  /* ── how a date is written ── */
  "date.ad": "{month} {day}",
  "date.adYear": "{date}, {year}",
  "date.bs": "{month} {day}",
  "date.bsYear": "{date}, {year}",
  "date.both": "{bs} ({ad})",
  "date.range": "{from} – {to}",
  "ad.month.1": "जनवरी",
  "ad.month.2": "फेब्रुअरी",
  "ad.month.3": "मार्च",
  "ad.month.4": "अप्रिल",
  "ad.month.5": "मे",
  "ad.month.6": "जुन",
  "ad.month.7": "जुलाई",
  "ad.month.8": "अगस्ट",
  "ad.month.9": "सेप्टेम्बर",
  "ad.month.10": "अक्टोबर",
  "ad.month.11": "नोभेम्बर",
  "ad.month.12": "डिसेम्बर",

  /* ── public page: offers and notices ── */
  "notices.aria": "अफर र सूचनाहरू",
  "notice.offer": "अफर",
  "notice.notice": "सूचना",
  "notice.until": "{date} सम्म",

  /* ── public page: closures and the next opening ── */
  "closure.today": "आज बन्द छ",
  "closure.todayReason": "आज बन्द छ — {reason}",
  "closure.upcoming": "{dates} बन्द रहनेछ",
  "closure.upcomingReason": "{dates} बन्द रहनेछ — {reason}",
  "closure.upcomingAria": "आउँदा बन्द हुने दिनहरू",
  "open.at": "{when} {time} मा खुल्छ",
  "open.on": "{when} खुल्छ",
  "when.today": "आज",
  "when.tomorrow": "भोलि",

  /* ── public page: branches ── */
  "branches.title": "शाखाहरू",
  "branch.callAria": "{name} मा फोन गर्नुहोस्",
  "branch.directions": "बाटो हेर्नुहोस्",
  "branch.directionsAria": "{name} सम्मको बाटो हेर्नुहोस्",
  "branch.open": "अहिले खुला छ",
  "branch.closed": "अहिले बन्द छ",
  "branch.today": "आज: {hours}",
  "branch.showAll": "सबै {count} हेर्नुहोस्",
  "branch.showLess": "कम देखाउनुहोस्",

  /* ── editor: date style ── */
  "dateStyle.title": "मितिको ढाँचा",
  "dateStyle.BOTH": "दुवै",
  "dateStyle.BS": "विक्रम संवत्",
  "dateStyle.AD": "अङ्ग्रेजी (AD)",
  "dateStyle.example": "आजको मिति यसरी देखिन्छ: {date}",
  "hint.bs": "वि.सं. {date}",
  "hint.noBs": "यो दिनको विक्रम संवत् मिति अहिले उपलब्ध छैन, त्यसैले AD मा देखाइन्छ।",

  /* ── editor: statuses ── */
  "status.active": "चालु",
  "status.scheduled": "तय गरिएको",
  "status.ended": "सकिएको",
  "status.incomplete": "अधुरो",

  /* ── editor: offers and notices ── */
  "notices.title": "अफर र सूचना",
  "notices.help": "तपाईंको पेजको माथि देखिने ब्यानरहरू।",
  "notices.add": "सूचना थप्नुहोस्",
  "notices.limit": "एक पटकमा {max} वटासम्म राख्न सकिन्छ।",
  "notices.removeEnded": "सकिएका हटाउनुहोस् ({count})",
  "notices.none": "अहिलेसम्म केही थपिएको छैन।",
  "notice.heading": "सूचना {n}",
  "notice.kindLabel": "प्रकार",
  "notice.titleLabel": "शीर्षक",
  "notice.titlePlaceholder": "दसैँ अफर",
  "notice.textLabel": "विवरण (ऐच्छिक)",
  "notice.textPlaceholder": "टीकासम्म सबै सामानमा 15% छुट",
  "notice.startsLabel": "सुरु हुने मिति (ऐच्छिक)",
  "notice.endsLabel": "सकिने मिति",
  "notice.remove": "हटाउनुहोस्",
  "notice.removeAria": "सूचना {n} हटाउनुहोस्",

  /* ── editor: holiday closures ── */
  "closures.title": "बिदामा बन्द हुने दिन",
  "closures.help": "नियमित साप्ताहिक समयअनुसार खुला भए पनि विशेष बिदाका कारण बन्द हुने मितिहरू।",
  "closures.add": "बन्द हुने दिन थप्नुहोस्",
  "closures.limit": "{max} वटासम्म राख्न सकिन्छ।",
  "closures.removePast": "बितेका हटाउनुहोस् ({count})",
  "closure.heading": "बिदा {n}",
  "closure.fromLabel": "बन्द हुने पहिलो दिन",
  "closure.toLabel": "बन्द हुने अन्तिम दिन",
  "closure.reasonLabel": "कारण (ऐच्छिक)",
  "closure.reasonPlaceholder": "तिहार",
  "closure.removeAria": "बिदा {n} हटाउनुहोस्",

  /* ── editor: branches ── */
  "branches.help": "आफ्नै ठेगाना, फोन नम्बर, नक्सा लिङ्क र खुल्ने समयसहित अन्य शाखाहरू थप्नुहोस्।",
  "branches.add": "शाखा थप्नुहोस्",
  "branches.limit": "{max} वटासम्म शाखा थप्न सकिन्छ।",
  "branch.heading": "शाखा {n}",
  "branch.nameLabel": "शाखाको नाम",
  "branch.namePlaceholder": "पाटन शाखा",
  "branch.addressLabel": "ठेगाना",
  "branch.addressPlaceholder": "पुल्चोक, ललितपुर",
  "branch.phoneLabel": "फोन (ऐच्छिक)",
  "branch.mapLabel": "Google Maps लिङ्क (ऐच्छिक)",
  "branch.ownHours": "फरक समय राख्नुहोस्",
  "branch.removeAria": "शाखा {n} हटाउनुहोस्",

  /* ── editor: problems ── */
  "error.titleRequired": "शीर्षक लेख्नुहोस्।",
  "error.endRequired": "सकिने मिति छान्नुहोस्।",
  "error.dateOrder": "सकिने मिति सुरु हुने मितिभन्दा अगाडि हुन सक्दैन।",
  "error.closureDates": "बन्द हुने पहिलो र अन्तिम दिन छान्नुहोस्।",
  "error.closureOrder": "अन्तिम दिन पहिलो दिनभन्दा अगाडि हुन सक्दैन।",
  "error.branchName": "शाखाको नाम लेख्नुहोस्।",
  "error.branchAddress": "शाखाको ठेगाना लेख्नुहोस्।",
  "error.branchPhone": "7 देखि 15 अङ्कको फोन नम्बर लेख्नुहोस्।",
  "error.branchMap": "Google Maps को लिङ्क राख्नुहोस्, जस्तै त्यो ठाउँको Share लिङ्क।",
  "error.hoursTimes": "खुल्ने र बन्द हुने दुवै समय राख्नुहोस्, वा त्यो दिनलाई बन्द भनी चिनो लगाउनुहोस्।",
  "error.hoursSame": "खुल्ने र बन्द हुने समय एउटै हुन सक्दैन।",
}
