/*
 * The blog's first three articles (English with Nepali translations), so the blog is not empty
 * on day one. Read them here before running; edit them afterwards in the admin panel (Blog).
 *
 *   node prisma/blog-seed.js                               writes through the blog service
 *   BLOG_SEED_API=http://localhost:5001 node prisma/blog-seed.js
 *                                                          writes through that server's admin API
 *                                                          (POST /api/admin/blog, then publish)
 *
 * - Idempotent by slug: a post whose slug already exists is left exactly as it is (it may have
 *   been edited in the admin panel since), whatever its status.
 * - Refuses to run in production (NODE_ENV=production): real articles are written by people.
 * - The author is the seeded admin (admin@qrcard.com), or the oldest active admin account.
 * - No cover images: the site draws a pattern for a post without one.
 *
 * Content rules these articles follow: no invented numbers, no testimonials, and every QRCard
 * feature named here exists in the code (checked against the profile, business, contacts,
 * Event Mode and Share modules). THE NEPALI TEXT NEEDS A NATIVE SPEAKER'S REVIEW before it
 * is relied on.
 */
require('dotenv').config()

const POSTS = [
  {
    slug: 'how-to-make-a-digital-visiting-card-in-nepal',
    tags: ['guides', 'digital visiting card'],
    title: 'How to Make a Digital Visiting Card in Nepal (Step by Step)',
    excerpt:
      'A digital visiting card is a small web page with your details and a QR code that opens it. Here is how to set one up with QRCard, from sign-up to your first scan.',
    body: `A paper visiting card goes out of date the day your phone number or job title changes. A digital visiting card is a small web page with your name, role and contact details, plus a QR code that opens it. When something changes, you edit the page. The link and the QR code stay the same.

This guide walks through making one with QRCard. You need an email address and a phone or a computer. The people you share it with do not need to install anything: the card opens in their browser.

## 1. Create your account

Open [the sign-up page](/register) and register with your email address, or continue with Google. You choose a username while signing up. It becomes the address of your card, which ends in \`/u/\` followed by your username, so pick something short that people will recognise: your own name, or the name of your shop.

## 2. Fill in your profile

Open **My Profile** and add the details you want people to have:

- your full name, job title and company
- a phone number, a public email address and a website
- links to your social profiles
- a short bio and a photo

Every field is optional. Leave out anything you do not want to be public. If the bio is hard to write, the AI bio writer can draft one from your name, title and company, and you can edit what it gives you.

## 3. Check the preview, then publish

Each section is saved to a draft first. Your public page does not change until you publish, so you can look at the preview and fix mistakes before anyone else sees them. Only your photo and uploaded files go live straight away.

## 4. Get your two QR codes

Open **QR & Share**. QRCard gives you two codes, and they do different jobs:

- The **online code** holds a link to your profile. It always shows your latest details, and every scan of it is counted.
- The **offline code** holds your contact itself, written into the code as a vCard. Scanning it offers to save your contact even when the phone has no internet.

One thing to remember about the offline code: because the details are inside the code, a copy you have already printed cannot change. If your number changes, print the new code.

## 5. Share it

There are several ways to hand your card to someone:

- Show the QR code on your phone. You can also download a lock screen image of it, so the code is on screen without opening anything.
- Send your profile link in WhatsApp, Viber, Messenger or an email. It is an ordinary link.
- Add the link to your email signature.
- If you also want paper, design a card in **Card Design** and order printed cards with your QR code on them.

## A few practical tips

- **Test before you print.** Scan both codes with two different phones first.
- **Keep the bio short.** Two or three lines that say what you do are enough.
- **Use a number you answer.** People can call or message you straight from the page.
- **Look at it again every few months.** A card is only useful while it is correct.

Creating a profile and its QR codes is free to start. Printed cards are a paid order, and you can add them whenever you are ready.

Running a shop or a cafe? Read [QR Codes for Small Shops](/blog/qr-codes-for-small-shops-menu-hours-whatsapp-orders) next.`,
    title_ne: 'नेपालमा डिजिटल भिजिटिङ कार्ड कसरी बनाउने (चरण-चरणमा)',
    excerpt_ne:
      'डिजिटल भिजिटिङ कार्ड भनेको तपाईंको विवरण भएको सानो वेब पेज र त्यसलाई खोल्ने QR कोड हो। साइन अपदेखि पहिलो स्क्यानसम्म, QRCard मा यसलाई कसरी तयार गर्ने भनेर यहाँ हेर्नुहोस्।',
    body_ne: `फोन नम्बर वा पद फेरिएको दिनदेखि कागजको भिजिटिङ कार्ड पुरानो हुन्छ। डिजिटल भिजिटिङ कार्ड भनेको तपाईंको नाम, पद र सम्पर्क विवरण भएको सानो वेब पेज र त्यसलाई खोल्ने QR कोड हो। केही फेरियो भने तपाईं पेज सम्पादन गर्नुहुन्छ। लिङ्क र QR कोड उही रहन्छन्।

यो लेखले QRCard मा यस्तो कार्ड बनाउने तरिका क्रमैसँग देखाउँछ। तपाईंलाई एउटा इमेल ठेगाना र फोन वा कम्प्युटर चाहिन्छ। तपाईंले कार्ड दिने मानिसले केही इन्स्टल गर्नु पर्दैन: कार्ड उनीहरूको ब्राउजरमै खुल्छ।

## 1. खाता बनाउनुहोस्

[साइन अप पेज](/register) खोल्नुहोस् र आफ्नो इमेल ठेगानाबाट दर्ता गर्नुहोस्, वा Google बाट अगाडि बढ्नुहोस्। साइन अप गर्दा तपाईंले एउटा username रोज्नुहुन्छ। त्यही तपाईंको कार्डको ठेगाना बन्छ, जुन \`/u/\` र त्यसपछि तपाईंको username मा टुङ्गिन्छ। त्यसैले मानिसले चिन्ने छोटो नाम रोज्नुहोस्: आफ्नै नाम, वा आफ्नो पसलको नाम।

## 2. प्रोफाइल भर्नुहोस्

**मेरो प्रोफाइल** खोल्नुहोस् र मानिसहरूलाई दिन चाहेको विवरण थप्नुहोस्:

- पूरा नाम, पद र संस्था
- फोन नम्बर, सार्वजनिक इमेल ठेगाना र वेबसाइट
- सामाजिक सञ्जालका लिङ्कहरू
- छोटो परिचय र एउटा फोटो

कुनै पनि विवरण अनिवार्य छैन। सार्वजनिक गर्न नचाहेको कुरा खाली छोड्नुहोस्। परिचय लेख्न गाह्रो लाग्यो भने AI bio writer ले तपाईंको नाम, पद र संस्थाबाट एउटा मस्यौदा लेखिदिन्छ, र तपाईं त्यसलाई सम्पादन गर्न सक्नुहुन्छ।

## 3. प्रिभ्यु हेर्नुहोस्, अनि प्रकाशित गर्नुहोस्

हरेक खण्ड पहिले ड्राफ्टमा सेभ हुन्छ। तपाईंले प्रकाशित नगरेसम्म सार्वजनिक पेज फेरिँदैन, त्यसैले अरूले देख्नुअघि प्रिभ्यु हेरेर गल्ती सच्याउन सकिन्छ। तपाईंको फोटो र अपलोड गरिएका फाइल मात्र तुरुन्तै सार्वजनिक हुन्छन्।

## 4. आफ्ना दुई QR कोड लिनुहोस्

**QR र सेयर** खोल्नुहोस्। QRCard ले तपाईंलाई दुई वटा कोड दिन्छ, र तिनको काम फरक छ:

- **अनलाइन कोड** मा तपाईंको प्रोफाइलको लिङ्क हुन्छ। यसले सधैं तपाईंको पछिल्लो विवरण देखाउँछ, र यसको हरेक स्क्यान गनिन्छ।
- **अफलाइन कोड** मा तपाईंको सम्पर्क नै vCard को रूपमा लेखिएको हुन्छ। फोनमा इन्टरनेट नभए पनि यसलाई स्क्यान गर्दा तपाईंको सम्पर्क सेभ गर्न मिल्छ।

अफलाइन कोडबारे एउटा कुरा याद राख्नुहोस्: विवरण कोडभित्रै हुने भएकाले पहिले नै छापिसकेको कोड फेरिन सक्दैन। नम्बर फेरियो भने नयाँ कोड छाप्नुहोस्।

## 5. सेयर गर्नुहोस्

आफ्नो कार्ड कसैलाई दिने धेरै तरिका छन्:

- फोनमा QR कोड देखाउनुहोस्। कोडको लक स्क्रिन तस्बिर पनि डाउनलोड गर्न सकिन्छ, जसले गर्दा केही नखोली कोड स्क्रिनमै देखिन्छ।
- आफ्नो प्रोफाइल लिङ्क WhatsApp, Viber, Messenger वा इमेलमा पठाउनुहोस्। यो एउटा साधारण लिङ्क हो।
- लिङ्कलाई आफ्नो इमेल सिग्नेचरमा थप्नुहोस्।
- कागजको कार्ड पनि चाहिन्छ भने **कार्ड डिजाइन** मा कार्ड डिजाइन गर्नुहोस् र आफ्नो QR कोडसहितको छापिएको कार्ड अर्डर गर्नुहोस्।

## केही व्यावहारिक सुझाव

- **छाप्नुअघि जाँच्नुहोस्।** पहिले दुई फरक फोनबाट दुवै कोड स्क्यान गरेर हेर्नुहोस्।
- **परिचय छोटो राख्नुहोस्।** तपाईं के गर्नुहुन्छ भनेर बताउने दुई-तीन लाइन पुग्छ।
- **आफूले उठाउने नम्बर राख्नुहोस्।** मानिसहरूले पेजबाटै तपाईंलाई फोन वा म्यासेज गर्न सक्छन्।
- **केही महिनामा एकपटक फेरि हेर्नुहोस्।** कार्ड सही हुँदासम्म मात्र काम लाग्छ।

प्रोफाइल र यसका QR कोड बनाउन सुरुमा निःशुल्क छ। छापिएको कार्ड भने शुल्क लाग्ने अर्डर हो, र तपाईं तयार भएपछि जहिले पनि थप्न सक्नुहुन्छ।

पसल वा क्याफे चलाउनुहुन्छ? त्यसपछि [साना पसलका लागि QR कोड](/blog/qr-codes-for-small-shops-menu-hours-whatsapp-orders) पढ्नुहोस्।`,
  },
  {
    slug: 'qr-codes-for-small-shops-menu-hours-whatsapp-orders',
    tags: ['small business', 'qr codes'],
    title: 'QR Codes for Small Shops: Menu, Hours and WhatsApp Orders on One Card',
    excerpt:
      'One QR code on your counter can show your menu or price list, today’s opening hours, your location and an Order on WhatsApp button. Here is how to set it up and where to put it.',
    body: `A customer standing at your counter usually wants to know three things: what you sell, what it costs, and how to reach you later. One QR code can answer all three, and you can change the answers without printing anything again.

This guide is for small shops, cafes, salons, clinics and service businesses using QRCard.

## Switch your profile to Business

In **My Profile**, set **Profile Type** to Business and save it. A Business section then appears in the editor, and its details are shown on your public page while the type stays Business. If you do not have an account yet, [create one first](/register).

## What to put on the page

- **Opening hours.** Set your hours for each day. The page tells visitors whether you are open right now, in Nepal time.
- **Menu, price list or services.** Add your items with a name, a price and a short note. You choose the heading: Menu, Price List or Services. Some items can carry a photo.
- **Order on WhatsApp.** Switch this on and every item gets an Order button. It opens WhatsApp with a message that names the item and its price, sent to the WhatsApp number on your profile.
- **Map link.** Paste the share link of your place from Google Maps so customers can open directions.
- **Guest Wi-Fi.** Show the network name and a password that customers can copy.
- **Review link.** Add your Google review link and the page shows a Leave a Review button.
- **Payment QR.** Upload the QR image your wallet or bank gave you, such as Fonepay, eSewa or Khalti, and customers can scan it with their payment app.

Some extras, such as a brochure PDF or how many gallery photos you can keep, depend on your plan.

## Be clear about what the order button does

An order sent this way is an ordinary WhatsApp message. You confirm it, agree on payment and arrange pick-up or delivery in the chat, exactly as you do today. QRCard does not take payment for these orders. The payment QR is only an image of your own code: QRCard does not process, track or confirm payments.

That is a good fit for a small shop. Customers already use WhatsApp, and you do not have to learn a new ordering system.

## Where to put the code

- **On the counter**, near the till, where people wait. QR & Share can make a printable counter stand on plans that include it.
- **On the door or window**, so your hours and phone number are available when you are closed.
- **On bags, bills and packaging**, so customers can reorder from home.
- **On your Facebook page and Viber or WhatsApp status**, as a link rather than a picture.

Print the code large enough to scan from where the customer stands, and write one line under it that says what they will get, such as "Scan for our menu and prices". A code with no explanation is easy to ignore.

## Keep it honest and current

- Update prices on the page the same day you change them in the shop.
- Remove items you no longer sell.
- Change your hours before a festival or a holiday, not after.
- Scan your own code once a week to see what your customers see.

A page that is out of date is worse than a paper menu, because customers trust it more.

Going to a trade fair or an exhibition soon? Read [Networking at CAN InfoTech and Other Events](/blog/networking-at-can-infotech-and-other-events).`,
    title_ne: 'साना पसलका लागि QR कोड: मेनु, खुल्ने समय र WhatsApp अर्डर एउटै कार्डमा',
    excerpt_ne:
      'काउन्टरमा राखिएको एउटै QR कोडले तपाईंको मेनु वा मूल्य सूची, आजको खुल्ने समय, ठेगाना र WhatsApp मा अर्डर गर्ने बटन देखाउन सक्छ। यसलाई कसरी तयार गर्ने र कहाँ राख्ने भनेर यहाँ हेर्नुहोस्।',
    body_ne: `काउन्टरअगाडि उभिएको ग्राहकले प्रायः तीन कुरा जान्न चाहन्छ: तपाईं के बेच्नुहुन्छ, त्यसको मूल्य कति हो, र पछि तपाईंलाई कसरी सम्पर्क गर्ने। एउटै QR कोडले तीनै प्रश्नको जवाफ दिन सक्छ, र फेरि केही नछापी तपाईं ती जवाफ फेर्न सक्नुहुन्छ।

यो लेख QRCard प्रयोग गर्ने साना पसल, क्याफे, सैलुन, क्लिनिक र सेवा व्यवसायका लागि हो।

## प्रोफाइललाई व्यवसाय (Business) मा फेर्नुहोस्

**मेरो प्रोफाइल** मा **प्रोफाइलको प्रकार** लाई व्यवसाय बनाएर सेभ गर्नुहोस्। त्यसपछि सम्पादकमा व्यवसाय खण्ड देखिन्छ, र प्रकार व्यवसाय रहुन्जेल त्यसको विवरण तपाईंको सार्वजनिक पेजमा देखिन्छ। अहिलेसम्म खाता छैन भने [पहिले खाता बनाउनुहोस्](/register)।

## पेजमा के राख्ने

- **खुल्ने समय।** हरेक दिनको समय राख्नुहोस्। पेजले तपाईंको पसल अहिले खुला छ कि छैन भनेर नेपाली समयअनुसार देखाउँछ।
- **मेनु, मूल्य सूची वा सेवाहरू।** आफ्ना सामानको नाम, मूल्य र छोटो टिप्पणी थप्नुहोस्। शीर्षक तपाईं आफैं रोज्नुहुन्छ: मेनु, मूल्य सूची वा सेवाहरू। केही सामानमा फोटो पनि राख्न सकिन्छ।
- **WhatsApp मा अर्डर।** यो सुविधा खोलेपछि हरेक सामानमा Order बटन आउँछ। त्यसले सामानको नाम र मूल्य लेखिएको म्यासेजसहित WhatsApp खोल्छ, र म्यासेज तपाईंको प्रोफाइलमा भएको WhatsApp नम्बरमा जान्छ।
- **नक्साको लिङ्क।** Google Maps बाट आफ्नो ठाउँको सेयर लिङ्क टाँस्नुहोस्, ताकि ग्राहकले बाटो हेर्न सकून्।
- **ग्राहकका लागि Wi-Fi।** नेटवर्कको नाम र ग्राहकले कपी गर्न मिल्ने पासवर्ड देखाउनुहोस्।
- **रिभ्यु लिङ्क।** आफ्नो Google रिभ्यु लिङ्क थप्नुहोस्, अनि पेजमा "रिभ्यु लेख्नुहोस्" बटन देखिन्छ।
- **भुक्तानी QR।** तपाईंको वालेट वा बैंकले दिएको QR तस्बिर (जस्तै Fonepay, eSewa वा Khalti) अपलोड गर्नुहोस्, अनि ग्राहकले आफ्नो भुक्तानी एपबाट त्यसलाई स्क्यान गर्न सक्छन्।

ब्रोसर PDF वा ग्यालरीमा राख्न मिल्ने फोटोको सङ्ख्या जस्ता केही थप सुविधा तपाईंको प्लानमा भर पर्छन्।

## अर्डर बटनले के गर्छ भन्ने कुरा प्रस्ट पार्नुहोस्

यसरी पठाइएको अर्डर एउटा साधारण WhatsApp म्यासेज हो। तपाईं अहिले जसरी गर्नुहुन्छ, त्यसरी नै च्याटमै अर्डर पक्का गर्नुहुन्छ, भुक्तानीबारे कुरा मिलाउनुहुन्छ र सामान लिने वा पुर्‍याउने व्यवस्था गर्नुहुन्छ। यी अर्डरको भुक्तानी QRCard ले लिँदैन। भुक्तानी QR तपाईंको आफ्नै कोडको तस्बिर मात्र हो: QRCard ले भुक्तानी प्रशोधन गर्दैन, ट्र्याक गर्दैन र पुष्टि पनि गर्दैन।

सानो पसलका लागि यो राम्रो मिल्छ। ग्राहकहरू पहिल्यै WhatsApp चलाउँछन्, र तपाईंले नयाँ अर्डर प्रणाली सिक्नु पर्दैन।

## कोड कहाँ राख्ने

- **काउन्टरमा**, पैसा तिर्ने ठाउँनजिक, जहाँ मानिसहरू पर्खन्छन्। प्लानमा समावेश भएमा QR र सेयर बाट छाप्न मिल्ने काउन्टर स्ट्यान्ड बनाउन सकिन्छ।
- **ढोका वा झ्यालमा**, ताकि पसल बन्द हुँदा पनि तपाईंको खुल्ने समय र फोन नम्बर भेटियोस्।
- **झोला, बिल र प्याकेजिङमा**, ताकि ग्राहकले घरबाटै फेरि अर्डर गर्न सकून्।
- **आफ्नो Facebook पेज र Viber वा WhatsApp स्टाटसमा**, तस्बिरको सट्टा लिङ्कको रूपमा।

ग्राहक उभिने ठाउँबाट स्क्यान गर्न मिल्ने गरी कोड ठूलो छाप्नुहोस्, र त्यसको मुनि उनीहरूले के पाउँछन् भनेर एक लाइन लेख्नुहोस्, जस्तै "हाम्रो मेनु र मूल्य हेर्न स्क्यान गर्नुहोस्"। केही नलेखिएको कोडलाई मानिसले सजिलै बेवास्ता गर्छन्।

## सही र अद्यावधिक राख्नुहोस्

- पसलमा मूल्य फेरेकै दिन पेजमा पनि फेर्नुहोस्।
- अब नबेच्ने सामान हटाउनुहोस्।
- चाडपर्व वा बिदाअघि नै खुल्ने समय फेर्नुहोस्, पछि होइन।
- ग्राहकले के देख्छन् भनेर हेर्न हप्तामा एकपटक आफ्नै कोड स्क्यान गर्नुहोस्।

पुरानो भइसकेको पेज कागजको मेनुभन्दा पनि खराब हुन्छ, किनभने ग्राहकले त्यसमा बढी भरोसा गर्छन्।

छिट्टै कुनै व्यापार मेला वा प्रदर्शनीमा जाँदै हुनुहुन्छ? [CAN InfoTech र अन्य कार्यक्रममा नेटवर्किङ](/blog/networking-at-can-infotech-and-other-events) पढ्नुहोस्।`,
  },
  {
    slug: 'networking-at-can-infotech-and-other-events',
    tags: ['events', 'networking'],
    title: 'Networking at CAN InfoTech and Other Events: Never Lose a Contact Again',
    excerpt:
      'Exhibitions are crowded, mobile data is slow and paper cards get lost. A simple routine with a QR card for before, during and after the event, so the people you meet do not disappear.',
    body: `Large exhibitions such as CAN InfoTech in Kathmandu are some of the best places to meet customers, partners and employers in a single day. They are also where contacts get lost: a pocket full of paper cards, a few names typed in a hurry, and no memory a week later of who asked for what.

Here is a simple routine for before, during and after an event, using a QRCard profile.

## Before the event

- **Check your profile.** Make sure your phone number, job title and company are right, and that your bio says what you do in a line or two. If you do not have a card yet, [make one first](/blog/how-to-make-a-digital-visiting-card-in-nepal).
- **Put the QR code where you can reach it.** From **QR & Share** you can download a lock screen image of your code, so you can show it without unlocking your phone or opening an app.
- **Carry the offline code too.** Halls full of people often have slow mobile data. Your offline code holds your contact inside the code itself, so it can be saved with no internet at all.
- **Set up Event Mode.** Event Mode features one link on your profile for a limited time, for example your product brochure or a booking form, and takes it down again when the event ends.

## During the event

Let the other person scan your code instead of spelling out your number. Then ask them to share their details back. Your profile has a **Share Your Details** form: they type their name and a phone number or an email, add a note if they like, and it arrives in your **Contacts**. Nothing needs to be installed on their phone.

While Event Mode is running, contacts who share their details this way are tagged with the name of the event, so you can find everyone from that day later.

Three habits make the difference:

- **Add a note straight away.** "Wants a quote for 200 cards" is worth more than a name. Do it before you talk to the next person.
- **Still take the paper card.** Many people only carry paper. In Contacts, Scan Paper Card reads the details from a photo of the card. How many you can scan in a month depends on your plan.
- **Do not collect everyone.** Ten conversations you remember are better than a hundred names you do not.

## After the event

Follow up while people still remember you. In Contacts you can:

- filter by the event's tag to see who you met there
- tag people, for example as a lead, a client or a partner
- set a follow-up date and get a reminder in Contacts on that day
- draft a follow-up message with the AI follow-up writer, then edit it so it sounds like you
- export your contacts as a CSV file, on plans that include export

Write to the most important people first, mention what you talked about, and say clearly what happens next: a quote, a meeting, a sample.

## A note on privacy

The people you meet trusted you with their details. Use them for the follow-up they expect, not for bulk messages they never asked for. The same applies to your own page: publish only what you are comfortable handing to a stranger at a stall.

## The short version

1. Fix your profile before you go.
2. Keep both QR codes ready, online and offline.
3. Switch on Event Mode.
4. Ask people to share their details, and add a note.
5. Follow up within a few days.

Running a stall for your shop? See [QR Codes for Small Shops](/blog/qr-codes-for-small-shops-menu-hours-whatsapp-orders) for what to put on your page.`,
    title_ne: 'CAN InfoTech र अन्य कार्यक्रममा नेटवर्किङ: अब कुनै सम्पर्क नहराओस्',
    excerpt_ne:
      'प्रदर्शनीमा भीड हुन्छ, मोबाइल डेटा ढिलो चल्छ र कागजका कार्ड हराउँछन्। भेटेका मानिसहरू नहराऊन् भनेर QR कार्डसँग कार्यक्रमअघि, कार्यक्रमका बेला र कार्यक्रमपछि अपनाउने सजिलो तरिका।',
    body_ne: `काठमाडौँको CAN InfoTech जस्ता ठूला प्रदर्शनीहरू एकै दिनमा ग्राहक, साझेदार र रोजगारदातालाई भेट्ने सबैभन्दा राम्रा ठाउँमध्ये पर्छन्। तर सम्पर्क हराउने ठाउँ पनि यिनै हुन्: खल्तीभरि कागजका कार्ड, हतारमा टिपिएका केही नाम, र एक हप्तापछि कसले के मागेको थियो भन्ने याद नै हुँदैन।

QRCard प्रोफाइल प्रयोग गरेर कार्यक्रमअघि, कार्यक्रमका बेला र कार्यक्रमपछि अपनाउन सकिने एउटा सजिलो तरिका यहाँ छ।

## कार्यक्रमअघि

- **आफ्नो प्रोफाइल जाँच्नुहोस्।** फोन नम्बर, पद र संस्था सही छन् कि छैनन् हेर्नुहोस्, र परिचयले तपाईं के गर्नुहुन्छ भनेर एक-दुई लाइनमा बताओस्। अहिलेसम्म कार्ड छैन भने [पहिले एउटा बनाउनुहोस्](/blog/how-to-make-a-digital-visiting-card-in-nepal)।
- **QR कोड सजिलै भेटिने ठाउँमा राख्नुहोस्।** **QR र सेयर** बाट आफ्नो कोडको लक स्क्रिन तस्बिर डाउनलोड गर्न सकिन्छ, जसले गर्दा फोन अनलक नगरी वा एप नखोली कोड देखाउन मिल्छ।
- **अफलाइन कोड पनि साथमा राख्नुहोस्।** मानिसले भरिएको हलमा मोबाइल डेटा प्रायः ढिलो चल्छ। अफलाइन कोडमा तपाईंको सम्पर्क कोडभित्रै हुन्छ, त्यसैले इन्टरनेट बिनै सेभ गर्न सकिन्छ।
- **कार्यक्रम मोड (Event Mode) तयार गर्नुहोस्।** कार्यक्रम मोडले तपाईंको प्रोफाइलमा सीमित समयका लागि एउटा लिङ्कलाई अगाडि देखाउँछ, जस्तै तपाईंको उत्पादनको ब्रोसर वा बुकिङ फारम, र कार्यक्रम सकिएपछि त्यसलाई हटाउँछ।

## कार्यक्रमका बेला

आफ्नो नम्बर भनेर टिपाउनुको सट्टा अर्को व्यक्तिलाई तपाईंको कोड स्क्यान गर्न दिनुहोस्। त्यसपछि उहाँलाई पनि आफ्नो विवरण पठाउन अनुरोध गर्नुहोस्। तपाईंको प्रोफाइलमा **आफ्नो विवरण पठाउने** फारम हुन्छ: उहाँले आफ्नो नाम र फोन नम्बर वा इमेल लेख्नुहुन्छ, चाहेमा टिप्पणी थप्नुहुन्छ, र त्यो तपाईंको **सम्पर्कहरू** मा आइपुग्छ। उहाँको फोनमा केही इन्स्टल गर्नु पर्दैन।

कार्यक्रम मोड चलिरहेको बेला यसरी विवरण पठाउने सम्पर्कहरूमा कार्यक्रमको नामको ट्याग लाग्छ, त्यसैले त्यो दिन भेटेका सबैलाई पछि सजिलै भेट्टाउन सकिन्छ।

तीन बानीले ठूलो फरक पार्छन्:

- **तुरुन्तै टिप्पणी थप्नुहोस्।** "200 वटा कार्डको कोटेसन चाहियो" भन्ने टिप्पणी नामभन्दा धेरै काम लाग्छ। अर्को व्यक्तिसँग कुरा गर्नुअघि नै लेख्नुहोस्।
- **कागजको कार्ड पनि लिनुहोस्।** धेरै मानिससँग कागजको कार्ड मात्र हुन्छ। सम्पर्कहरूमा रहेको "कागजको कार्ड स्क्यान गर्नुहोस्" ले कार्डको फोटोबाट विवरण पढ्छ। महिनामा कति वटा स्क्यान गर्न मिल्छ भन्ने तपाईंको प्लानमा भर पर्छ।
- **सबैको विवरण नबटुल्नुहोस्।** याद नहुने सय नामभन्दा याद रहने दस कुराकानी राम्रा हुन्छन्।

## कार्यक्रमपछि

मानिसहरूले तपाईंलाई सम्झिरहेकै बेला सम्पर्क गर्नुहोस्। सम्पर्कहरूमा तपाईं यी काम गर्न सक्नुहुन्छ:

- कार्यक्रमको ट्यागबाट फिल्टर गरेर त्यहाँ कसलाई भेट्नुभयो भनेर हेर्ने
- मानिसहरूलाई ट्याग लगाउने, जस्तै लिड, ग्राहक वा साझेदार
- फलो-अपको मिति राख्ने र त्यो दिन सम्पर्कहरूमा रिमाइन्डर पाउने
- AI follow-up writer बाट फलो-अप म्यासेजको मस्यौदा बनाउने, अनि आफ्नै शैलीमा सुनिने गरी सम्पादन गर्ने
- एक्सपोर्ट समावेश भएका प्लानमा आफ्ना सम्पर्कहरू CSV फाइलमा निकाल्ने

सबैभन्दा महत्त्वपूर्ण मानिसहरूलाई पहिले लेख्नुहोस्, के कुरा भएको थियो भनेर उल्लेख गर्नुहोस्, र अब के हुन्छ भनेर प्रस्ट भन्नुहोस्: कोटेसन, भेटघाट वा नमुना।

## गोपनीयताबारे एउटा कुरा

तपाईंले भेटेका मानिसहरूले भरोसा गरेर आफ्नो विवरण दिएका हुन्। त्यसलाई उनीहरूले अपेक्षा गरेको फलो-अपका लागि प्रयोग गर्नुहोस्, उनीहरूले नमागेका सामूहिक म्यासेजका लागि होइन। तपाईंको आफ्नै पेजमा पनि यही लागू हुन्छ: स्टलमा भेटिएको अपरिचित व्यक्तिलाई दिन सहज लाग्ने कुरा मात्र प्रकाशित गर्नुहोस्।

## छोटकरीमा

1. जानुअघि आफ्नो प्रोफाइल मिलाउनुहोस्।
2. अनलाइन र अफलाइन, दुवै QR कोड तयार राख्नुहोस्।
3. कार्यक्रम मोड खोल्नुहोस्।
4. मानिसहरूलाई आफ्नो विवरण पठाउन भन्नुहोस्, र टिप्पणी थप्नुहोस्।
5. केही दिनभित्रै फलो-अप गर्नुहोस्।

आफ्नो पसलको स्टल राख्दै हुनुहुन्छ? पेजमा के राख्ने भनेर [साना पसलका लागि QR कोड](/blog/qr-codes-for-small-shops-menu-hours-whatsapp-orders) हेर्नुहोस्।`,
  },
]

async function findAdmin(prisma) {
  const seeded = await prisma.user.findFirst({ where: { email: 'admin@qrcard.com', role: 'ADMIN', is_active: true } })
  return seeded || prisma.user.findFirst({ where: { role: 'ADMIN', is_active: true }, orderBy: { created_at: 'asc' } })
}

async function throughApi(base, token, post) {
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(`${method} ${path} answered ${res.status}: ${json.message || 'no message'}`)
    return json.data
  }
  const created = await call('POST', '/api/admin/blog', post)
  return call('POST', `/api/admin/blog/${created.id}/publish`)
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('blog-seed.js does not run in production. Write real articles in the admin panel (Blog).')
    process.exitCode = 1
    return
  }

  const prisma = require('../src/config/db')
  const blog = require('../src/modules/blog/blog.service')
  const { createPostSchema, countWords } = require('../src/modules/blog/blog.rules')
  const api = String(process.env.BLOG_SEED_API || '').replace(/\/+$/, '')

  try {
    const admin = await findAdmin(prisma)
    if (!admin) {
      console.error('No active admin account was found. Create one first (prisma/seed.js or prisma/create-admin.js).')
      process.exitCode = 1
      return
    }
    const token = api ? require('../src/utils/jwt').signToken(admin) : null

    for (const post of POSTS) {
      const existing = await prisma.blogPost.findUnique({ where: { slug: post.slug }, select: { status: true } })
      if (existing) {
        console.log(`kept      ${post.slug} (already there, ${existing.status})`)
        continue
      }
      // The same rules the admin panel is held to.
      const input = createPostSchema.parse(post)
      const made = api ? await throughApi(api, token, post) : await blog.publishPost((await blog.createPost(admin.id, input)).id)
      console.log(`published ${made.slug} (${countWords(post.body)} words in English, ${countWords(post.body_ne)} in Nepali)`)
    }
    console.log(`Done${api ? ` through ${api}` : ''}. Author: ${admin.username}. The Nepali text needs a native speaker's review.`)
  } finally {
    await prisma.$disconnect()
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err)
    process.exitCode = 1
  })
}

module.exports = { POSTS }
