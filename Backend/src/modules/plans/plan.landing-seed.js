/*
 * "Create the Landing Page Plans": the six entries the landing page's pricing section showed
 * when it was still written into the page, so the section can be driven from the Plans
 * module from day one. An admin creates them with one action when no plans exist, and edits
 * them freely afterwards.
 *
 * Every English and Nepali string was copied from the `pricing.*` entries of
 * Frontend/src/i18n/landing.en.js and landing.ne.js (the page's built-in fallback still
 * reads those). Prices are in paisa. For the team tiers `price_yearly` is the per-member
 * monthly figure when billed annually: what the page's Annual toggle showed (20% off, rounded).
 * Every button led to sign-up (or the dashboard for someone signed in): cta_href '/register'.
 *
 * ACCOUNT plans carry the monthly AI allowances; every cap is left at the product's ceiling
 * and every switch on. PRODUCT and TEAM entries carry no limits: they are pricing-page entries.
 */
const LANDING_PLANS = [
  {
    key: 'FREE',
    kind: 'ACCOUNT',
    billing: 'FREE',
    name: 'Free',
    description: 'Everything you need for a digital identity.',
    price_monthly: 0,
    price_yearly: 0,
    badge: null,
    show_on_landing: true,
    is_default: true,
    sort_order: 0,
    limits: {
      ai_bio: 10,
      ai_followup: 10,
      card_scan: 5
    },
    features: {},
    marketing: {
      name_ne: 'निःशुल्क',
      description_ne: 'डिजिटल परिचयका लागि चाहिने सबै कुरा।',
      features_en: [
        'Digital profile page',
        'Online QR code',
        'Offline vCard QR code',
        'AI bio writer',
        'Public URL at qrcard.dev/u/you',
        'Card design studio'
      ],
      features_ne: [
        'डिजिटल प्रोफाइल पेज',
        'अनलाइन QR कोड',
        'अफलाइन vCard QR कोड',
        'AI बायो लेखक',
        'qrcard.dev/u/you मा सार्वजनिक लिङ्क',
        'कार्ड डिजाइन स्टुडियो'
      ],
      cta_en: 'Get Started Free',
      cta_ne: 'निःशुल्क सुरु गर्नुहोस्',
      cta_href: '/register'
    }
  },
  {
    key: 'PRINT_PACK',
    kind: 'PRODUCT',
    billing: 'ONE_TIME',
    name: 'Print Pack',
    description: 'Physical cards printed and delivered to your door.',
    price_monthly: 79900,
    price_yearly: 0,
    badge: 'BEST_VALUE',
    show_on_landing: true,
    is_default: false,
    sort_order: 1,
    limits: {},
    features: {},
    marketing: {
      name_ne: 'प्रिन्ट प्याक',
      description_ne: 'कार्ड छापेर तपाईंको घरमै पुर्‍याइन्छ।',
      features_en: [
        '100 premium printed cards',
        'Choice of paper and finish',
        'Both QR types on the card',
        'Design review before print',
        'Doorstep delivery in Nepal',
        'Discounted reorders'
      ],
      features_ne: [
        '100 वटा प्रिमियम छापिएका कार्ड',
        'कागज र फिनिस रोज्न पाइने',
        'कार्डमा दुवै थरी QR कोड',
        'छाप्नुअघि डिजाइन जाँच',
        'नेपालभित्र घरमै डेलिभरी',
        'फेरि अर्डर गर्दा छुट'
      ],
      cta_en: 'Order Cards',
      cta_ne: 'कार्ड अर्डर गर्नुहोस्',
      cta_href: '/register'
    }
  },
  {
    key: 'PRO',
    kind: 'ACCOUNT',
    billing: 'MONTHLY',
    name: 'Pro',
    description: 'For professionals who want to stand out.',
    price_monthly: 19900,
    price_yearly: 0,
    badge: 'COMING_SOON',
    show_on_landing: true,
    is_default: false,
    sort_order: 2,
    limits: {
      ai_bio: 100,
      ai_followup: 200,
      card_scan: 100
    },
    features: {},
    marketing: {
      name_ne: 'Pro',
      description_ne: 'अरूभन्दा फरक देखिन चाहने पेसाकर्मीका लागि।',
      features_en: [
        'Everything in Free',
        'Priority print processing',
        'Custom accent colours and fonts',
        'Profile analytics and scan insights',
        'Multiple card templates',
        'Email and phone support'
      ],
      features_ne: [
        'निःशुल्क प्लानका सबै सुविधा',
        'प्रिन्ट अर्डरमा प्राथमिकता',
        'आफ्नै रोजाइका रङ र फन्ट',
        'प्रोफाइल एनालिटिक्स र स्क्यानको विस्तृत जानकारी',
        'धेरै कार्ड टेम्प्लेट',
        'इमेल र फोनबाट सहयोग'
      ],
      cta_en: 'Start on Free for Now',
      cta_ne: 'अहिलेलाई निःशुल्कबाटै सुरु गर्नुहोस्',
      cta_href: '/register'
    }
  },
  {
    key: 'TEAM_STARTER',
    kind: 'TEAM',
    billing: 'PER_MEMBER',
    name: 'Starter Team',
    description: 'For small teams that hand out cards every week.',
    price_monthly: 14900,
    price_yearly: 11900,
    badge: 'COMING_SOON',
    show_on_landing: true,
    is_default: false,
    sort_order: 3,
    limits: {},
    features: {},
    marketing: {
      name_ne: 'स्टार्टर टिम',
      description_ne: 'हरेक हप्ता कार्ड बाँड्ने साना टिमका लागि।',
      features_en: [
        'Up to 10 members',
        'One shared card design for the team',
        'Central admin dashboard',
        'Add or remove members at any time',
        'Both QR types for every member'
      ],
      features_ne: [
        '10 जनासम्म सदस्य',
        'टिमभरिका लागि एउटै कार्ड डिजाइन',
        'एउटै एडमिन ड्यासबोर्ड',
        'जहिले पनि सदस्य थप्न वा हटाउन मिल्ने',
        'हरेक सदस्यलाई दुवै थरी QR कोड'
      ],
      cta_en: 'Join the Waitlist',
      cta_ne: 'वेटलिस्टमा नाम लेखाउनुहोस्',
      cta_href: '/register'
    }
  },
  {
    key: 'TEAM_GROWTH',
    kind: 'TEAM',
    billing: 'PER_MEMBER',
    name: 'Growth',
    description: 'For growing companies with several departments.',
    price_monthly: 24900,
    price_yearly: 19900,
    badge: 'COMING_SOON',
    show_on_landing: true,
    is_default: false,
    sort_order: 4,
    limits: {},
    features: {},
    marketing: {
      name_ne: 'ग्रोथ',
      description_ne: 'धेरै विभाग भएका, बढ्दै गरेका कम्पनीका लागि।',
      features_en: [
        'Up to 50 members',
        'Everything in Starter Team',
        'Team-wide scan insights',
        'Bulk print orders for the whole team',
        'Priority support'
      ],
      features_ne: [
        '50 जनासम्म सदस्य',
        'स्टार्टर टिमका सबै सुविधा',
        'टिमभरिको स्क्यान जानकारी',
        'पूरै टिमका लागि एकैपटक प्रिन्ट अर्डर',
        'प्राथमिकतासहितको सहयोग'
      ],
      cta_en: 'Join the Waitlist',
      cta_ne: 'वेटलिस्टमा नाम लेखाउनुहोस्',
      cta_href: '/register'
    }
  },
  {
    key: 'TEAM_ENTERPRISE',
    kind: 'TEAM',
    billing: 'CUSTOM',
    name: 'Enterprise',
    description: 'For large organisations with their own requirements.',
    price_monthly: 0,
    price_yearly: 0,
    badge: 'COMING_SOON',
    show_on_landing: true,
    is_default: false,
    sort_order: 5,
    limits: {},
    features: {},
    marketing: {
      name_ne: 'इन्टरप्राइज',
      description_ne: 'आफ्नै खालका आवश्यकता भएका ठूला संस्थाका लागि।',
      features_en: [
        'Unlimited members',
        'Everything in Growth',
        'Custom onboarding for your staff',
        'Invoiced billing',
        'A dedicated contact on our side'
      ],
      features_ne: [
        'असीमित सदस्य',
        'ग्रोथका सबै सुविधा',
        'तपाईंका कर्मचारीका लागि छुट्टै अनबोर्डिङ',
        'इन्भ्वाइसबाट भुक्तानी',
        'हाम्रो तर्फबाट एक जना तोकिएको सम्पर्क व्यक्ति'
      ],
      cta_en: 'Talk to Us',
      cta_ne: 'हामीसँग कुरा गर्नुहोस्',
      cta_href: '/register'
    }
  }
]

module.exports = { LANDING_PLANS }
