/*
 * Starter inquiry forms for the kinds of business that ask the same questions every day:
 * education consultancies, real-estate agents, training institutes and colleges, clinics.
 * Each exists in English and in Nepali; the editor loads the one in the owner's interface
 * language, and from then on it is the owner's own content to change.
 * The visitor's name and their phone or email are always asked, so they are not listed here.
 */

const text = (id, label, extra = {}) => ({ id, label, type: "text", ...extra })
const long = (id, label, extra = {}) => ({ id, label, type: "long_text", ...extra })
const choice = (id, label, options, extra = {}) => ({ id, label, type: "choice", options, ...extra })

const en = [
  {
    key: "studyAbroad",
    title: "Study Abroad Inquiry",
    intro: "Tell us about your plans and we will call you back for counselling.",
    fields: [
      choice("country", "Preferred Country", ["Australia", "Canada", "UK", "USA", "Japan", "Other"], { required: true }),
      choice("qualification", "Highest Qualification", ["SEE", "+2 or Equivalent", "Bachelor", "Master or Above"], { required: true }),
      text("score", "GPA or Percentage", { help: "Of the last level you completed." }),
      text("english", "IELTS / PTE Score", { help: "Leave empty if you have not taken the test yet." }),
      text("intake", "Preferred Intake", { help: "For example: July 2027." }),
      long("message", "Anything Else We Should Know"),
    ],
  },
  {
    key: "property",
    title: "Property Inquiry",
    intro: "Tell us what you are looking for and we will get back to you with options.",
    fields: [
      choice("purpose", "I Want To", ["Buy", "Rent"], { required: true }),
      choice("type", "Property Type", ["Land", "House", "Flat or Apartment", "Room", "Shutter or Commercial Space"], { required: true }),
      text("location", "Preferred Location", { required: true, help: "For example: Imadol, Lalitpur." }),
      text("budget", "Budget Range", { help: "For example: Rs. 1.5 to 2 crore, or Rs. 25,000 per month." }),
      choice("when", "When Do You Need It", ["Right Away", "Within 3 Months", "Just Looking for Now"]),
      long("message", "More Details"),
    ],
  },
  {
    key: "admission",
    title: "Course Admission Inquiry",
    intro: "Ask about a course and we will contact you with the fees and the next batch.",
    fields: [
      text("course", "Course You Are Interested In", { required: true }),
      choice("shift", "Preferred Shift", ["Morning", "Day", "Evening"]),
      choice("education", "Previous Education", ["SEE", "+2 or Equivalent", "Bachelor", "Other"], { required: true }),
      text("passed", "Year Passed", { help: "For example: 2081." }),
      long("message", "Your Questions"),
    ],
  },
  {
    key: "clinic",
    title: "Visit Inquiry",
    intro: "Send us your details and we will contact you to arrange the visit. This is not a confirmed booking.",
    fields: [
      text("department", "Department or Doctor", { required: true, help: "For example: Dental, Skin, or the doctor's name." }),
      { id: "date", label: "Preferred Date", type: "date" },
      { id: "first", label: "Is This Your First Visit?", type: "yes_no", required: true },
      long("about", "What Is the Visit About", { help: "A short note is enough. Share only what you are comfortable with." }),
    ],
  },
  {
    key: "general",
    title: "Send an Inquiry",
    intro: "Write to us and we will get back to you.",
    fields: [
      text("subject", "Subject", { required: true }),
      long("message", "Message", { required: true }),
      choice("time", "Best Time to Reach You", ["Morning", "Afternoon", "Evening"]),
    ],
  },
]

const ne = [
  {
    key: "studyAbroad",
    title: "विदेश अध्ययनको जिज्ञासा",
    intro: "आफ्नो योजना बताउनुहोस्, हामी परामर्शका लागि फोन गर्छौं।",
    fields: [
      choice("country", "जान चाहेको देश", ["अस्ट्रेलिया", "क्यानडा", "बेलायत", "अमेरिका", "जापान", "अन्य"], { required: true }),
      choice("qualification", "पछिल्लो शैक्षिक योग्यता", ["SEE", "+2 वा सो सरह", "स्नातक", "स्नातकोत्तर वा माथि"], { required: true }),
      text("score", "GPA वा प्रतिशत", { help: "तपाईंले पछिल्लो पटक पूरा गरेको तहको।" }),
      text("english", "IELTS / PTE स्कोर", { help: "परीक्षा दिनुभएको छैन भने खाली छोड्नुहोस्।" }),
      text("intake", "चाहेको इन्टेक", { help: "जस्तै: July 2027।" }),
      long("message", "हामीले जान्नुपर्ने अरू कुरा"),
    ],
  },
  {
    key: "property",
    title: "घरजग्गाको जिज्ञासा",
    intro: "तपाईं के खोज्दै हुनुहुन्छ बताउनुहोस्, हामी विकल्पसहित सम्पर्क गर्छौं।",
    fields: [
      choice("purpose", "म चाहन्छु", ["किन्न", "भाडामा लिन"], { required: true }),
      choice("type", "सम्पत्तिको किसिम", ["जग्गा", "घर", "फ्ल्याट वा अपार्टमेन्ट", "कोठा", "सटर वा व्यावसायिक ठाउँ"], { required: true }),
      text("location", "चाहेको ठाउँ", { required: true, help: "जस्तै: इमाडोल, ललितपुर।" }),
      text("budget", "बजेट", { help: "जस्तै: रु. 1.5 देखि 2 करोड, वा मासिक रु. 25,000।" }),
      choice("when", "कहिले चाहिन्छ", ["तुरुन्तै", "3 महिनाभित्र", "अहिले हेर्दै मात्र छु"]),
      long("message", "थप विवरण"),
    ],
  },
  {
    key: "admission",
    title: "भर्नाको जिज्ञासा",
    intro: "कोर्सबारे सोध्नुहोस्, हामी शुल्क र आउँदो ब्याचको जानकारीसहित सम्पर्क गर्छौं।",
    fields: [
      text("course", "तपाईंलाई चासो भएको कोर्स", { required: true }),
      choice("shift", "चाहेको समय", ["बिहान", "दिउँसो", "साँझ"]),
      choice("education", "अघिल्लो शिक्षा", ["SEE", "+2 वा सो सरह", "स्नातक", "अन्य"], { required: true }),
      text("passed", "उत्तीर्ण गरेको साल", { help: "जस्तै: 2081।" }),
      long("message", "तपाईंका प्रश्न"),
    ],
  },
  {
    key: "clinic",
    title: "जाँच गराउन आउनेबारे जिज्ञासा",
    intro: "आफ्नो विवरण पठाउनुहोस्, हामी समय मिलाउन सम्पर्क गर्छौं। यो पक्का भएको बुकिङ होइन।",
    fields: [
      text("department", "विभाग वा डाक्टर", { required: true, help: "जस्तै: दन्त, छाला, वा डाक्टरको नाम।" }),
      { id: "date", label: "चाहेको मिति", type: "date" },
      { id: "first", label: "के यो तपाईंको पहिलो पटक हो?", type: "yes_no", required: true },
      long("about", "के कारणले आउन लाग्नुभएको हो", { help: "छोटो टिप्पणी भए पुग्छ। आफूलाई सहज लाग्ने कुरा मात्र लेख्नुहोस्।" }),
    ],
  },
  {
    key: "general",
    title: "जिज्ञासा पठाउनुहोस्",
    intro: "हामीलाई लेख्नुहोस्, हामी तपाईंलाई सम्पर्क गर्छौं।",
    fields: [
      text("subject", "विषय", { required: true }),
      long("message", "सन्देश", { required: true }),
      choice("time", "सम्पर्क गर्न उपयुक्त समय", ["बिहान", "दिउँसो", "साँझ"]),
    ],
  },
]

export const TEMPLATES = { en, ne }
