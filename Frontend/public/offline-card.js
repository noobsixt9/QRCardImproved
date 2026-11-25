/*
 * The offline page (offline-card.html): shown by the service worker when a signed-in app
 * page cannot be loaded because there is no connection. It shows the card the owner chose to
 * save for offline use ("Make My Card Available Offline" on the QR & Share page), with its
 * two QR codes and Save Contact, so the card can be presented with no signal.
 *
 * Self-contained on purpose (no bundle, no framework): it must work when nothing else can
 * be fetched. The saved card is read from Cache Storage, where the app wrote it; it holds
 * only what the card's public page shows. Everything is put on the page as text, never as
 * HTML, and an image is shown only when it is a saved data: image.
 */
(function () {
  'use strict'

  var SNAPSHOT_CACHE = 'qrcard-offline-card'
  var SNAPSHOT_URL = '/__offline-card/snapshot.json'

  var TEXT = {
    en: {
      title: 'QRCard — Offline',
      offline: 'You Are Offline',
      savedOn: 'Offline copy saved on {date}. It may be older than your live card.',
      none: 'No Card Saved For Offline Use',
      noneBody: 'When you are back online, open QR & Share and switch on "Make My Card Available Offline". Your card and its QR codes will then be here whenever you have no signal.',
      online: 'Profile QR',
      onlineHint: 'Opens your card. The other person needs internet.',
      offlineCode: 'Contact QR',
      offlineHint: 'Saves your contact on their phone. Works with no internet at all.',
      save: 'Save Contact',
      retry: 'Try Again',
      phone: 'Phone',
      email: 'Email',
      website: 'Website',
    },
    ne: {
      title: 'QRCard — अफलाइन',
      offline: 'तपाईं अफलाइन हुनुहुन्छ',
      savedOn: 'अफलाइन प्रति {date} मा सेभ गरिएको हो। यो तपाईंको अहिलेको कार्डभन्दा पुरानो हुन सक्छ।',
      none: 'अफलाइनका लागि कुनै कार्ड सेभ गरिएको छैन',
      noneBody: 'इन्टरनेट आएपछि QR र सेयर पेज खोलेर "मेरो कार्ड अफलाइन उपलब्ध गराउनुहोस्" अन गर्नुहोस्। त्यसपछि नेटवर्क नहुँदा पनि तपाईंको कार्ड र QR कोडहरू यहाँ देखिनेछन्।',
      online: 'प्रोफाइल QR',
      onlineHint: 'तपाईंको कार्ड खोल्छ। अर्को व्यक्तिसँग इन्टरनेट हुनुपर्छ।',
      offlineCode: 'सम्पर्क QR',
      offlineHint: 'उहाँको फोनमा तपाईंको सम्पर्क सेभ गर्छ। इन्टरनेट बिना पनि चल्छ।',
      save: 'सम्पर्क सेभ गर्नुहोस्',
      retry: 'फेरि प्रयास गर्नुहोस्',
      phone: 'फोन',
      email: 'इमेल',
      website: 'वेबसाइट',
    },
  }

  var app = document.getElementById('app')

  function el(tag, className, text) {
    var node = document.createElement(tag)
    if (className) node.className = className
    if (text !== undefined && text !== null) node.textContent = String(text)
    return node
  }

  var isText = function (value, max) { return typeof value === 'string' && value.length > 0 && value.length <= max }
  var isImage = function (value) { return typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value) && value.length < 1500000 }

  function readSnapshot() {
    if (!('caches' in window)) return Promise.resolve(null)
    return caches.open(SNAPSHOT_CACHE)
      .then(function (cache) { return cache.match(SNAPSHOT_URL) })
      .then(function (response) { return response ? response.json() : null })
      .then(function (data) { return data && typeof data === 'object' && data.v === 1 && data.card && typeof data.card === 'object' ? data : null })
      .catch(function () { return null })
  }

  function savedDate(iso, lang) {
    var date = new Date(iso)
    if (isNaN(date.getTime())) return ''
    try {
      return new Intl.DateTimeFormat(lang === 'ne' ? 'ne-NP-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
    } catch {
      return date.toISOString().slice(0, 16).replace('T', ' ')
    }
  }

  function saveContact(vcard, name) {
    var blob = new Blob([vcard], { type: 'text/vcard;charset=utf-8' })
    var link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    // A fixed-shape file name: letters, digits and hyphens of the name, or "contact".
    link.download = (String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'contact') + '.vcf'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(function () { URL.revokeObjectURL(link.href) }, 4000)
  }

  function retryButton(t) {
    var button = el('button', '', t.retry)
    button.type = 'button'
    // The address is still the page the person was opening: loading it again is the retry.
    button.addEventListener('click', function () {
      if (window.location.pathname === '/offline-card.html') window.location.replace('/dashboard')
      else window.location.reload()
    })
    return button
  }

  function codeBlock(title, hint, image, alt) {
    var block = el('section', 'code')
    block.appendChild(el('h2', '', title))
    var img = el('img')
    img.src = image
    img.alt = alt
    img.width = 300
    img.height = 300
    block.appendChild(img)
    block.appendChild(el('p', 'small', hint))
    return block
  }

  function render(snapshot) {
    var lang = snapshot && snapshot.lang === 'ne' ? 'ne' : (navigator.language || '').toLowerCase().indexOf('ne') === 0 && !snapshot ? 'ne' : 'en'
    var t = TEXT[lang]
    document.documentElement.lang = lang
    document.title = t.title
    app.textContent = ''

    var banner = el('div', 'banner')
    banner.appendChild(el('strong', '', t.offline))
    app.appendChild(banner)

    if (!snapshot) {
      var empty = el('section', 'card')
      empty.appendChild(el('h1', '', t.none))
      empty.appendChild(el('p', 'muted', t.noneBody))
      app.appendChild(empty)
      var only = el('div', 'actions')
      only.appendChild(retryButton(t))
      app.appendChild(only)
      return
    }

    var card = snapshot.card
    banner.appendChild(el('span', '', t.savedOn.replace('{date}', savedDate(snapshot.saved_at, lang))))

    var face = el('section', 'card')
    if (isImage(snapshot.avatar)) {
      var avatar = el('img', 'avatar')
      avatar.src = snapshot.avatar
      avatar.alt = ''
      face.appendChild(avatar)
    }
    var name = isText(card.full_name, 200) ? card.full_name : isText(card.username, 60) ? card.username : 'QRCard'
    face.appendChild(el('h1', '', name))
    var line = [card.job_title, card.company].filter(function (part) { return isText(part, 200) }).join(' · ')
    if (line) face.appendChild(el('p', 'muted', line))
    var rows = el('div', 'rows')
    ;[['phone', card.phone], ['email', card.public_email], ['website', card.website]].forEach(function (row) {
      if (isText(row[1], 300)) rows.appendChild(el('p', '', t[row[0]] + ': ' + row[1]))
    })
    if (isText(snapshot.url, 300)) rows.appendChild(el('p', 'small', snapshot.url))
    if (rows.childNodes.length) face.appendChild(rows)
    app.appendChild(face)

    var codes = el('div', 'codes')
    if (isImage(snapshot.qr && snapshot.qr.offline)) codes.appendChild(codeBlock(t.offlineCode, t.offlineHint, snapshot.qr.offline, t.offlineCode))
    if (isImage(snapshot.qr && snapshot.qr.online)) codes.appendChild(codeBlock(t.online, t.onlineHint, snapshot.qr.online, t.online))
    if (codes.childNodes.length) app.appendChild(codes)

    var actions = el('div', 'actions')
    if (isText(snapshot.vcard, 6000) && snapshot.vcard.indexOf('BEGIN:VCARD') === 0) {
      var save = el('button', 'primary', t.save)
      save.type = 'button'
      save.addEventListener('click', function () { saveContact(snapshot.vcard, name) })
      actions.appendChild(save)
    }
    actions.appendChild(retryButton(t))
    app.appendChild(actions)
  }

  readSnapshot().then(render)
  // Back online: go where the person was going.
  window.addEventListener('online', function () { window.location.reload() })
})()
