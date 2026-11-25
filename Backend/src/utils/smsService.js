/*
 * Sending a text message. One function for the rest of the server (sendSms) and one small
 * interface behind it, so a provider can be swapped without touching the sign-in code.
 *
 * A transport is { name, usable(env) → boolean, send({ to, text }) → { sent, id? } }.
 *
 *   log      The default when no provider is configured. Outside production the message is
 *            written to the server log (the way an unsent email's code is today), so the
 *            flow can be tried locally. In PRODUCTION it is not usable at all: sendSms
 *            refuses with 503 "SMS is not set up" instead of pretending a code went out.
 *   sparrow  Sparrow SMS (Nepal) over HTTPS. SMS_PROVIDER=sparrow, SPARROW_SMS_TOKEN,
 *            SMS_FROM (the sender identity Sparrow gave the account).
 *            NOT TESTED AGAINST THE REAL SERVICE: it is written from Sparrow's published
 *            HTTP API (POST /v2/sms/ with token, from, to, text). Check the endpoint and
 *            the parameter names against their current documentation before going live.
 *
 * Rules kept here: a message is one short line of plain text; it never contains a link;
 * nothing but the `log` transport ever prints a message, and no transport prints the token.
 */
const { isStoredPhone, nationalDigits } = require('./phone')
const { asLanguage, languageOf, currentRequestLanguage, LANG_NE } = require('./language')

const SPARROW_ENDPOINT = 'https://api.sparrowsms.com/v2/sms/'
const SEND_TIMEOUT_MS = 10000
const MAX_LENGTH = 160
// A message with any letter outside the basic SMS alphabet (all Nepali text) is sent as
// Unicode: 70 characters in one part, 67 in each part of a longer one. Two parts at most.
const MAX_UNICODE_LENGTH = 134
// The GSM 7-bit basic alphabet (extension characters such as { } [ ] ~ | \ ^ € are left out:
// none of our texts use them, and treating them as Unicode only ever over-counts).
const GSM_BASIC = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà]*$/

/**
 * How a text travels: { unicode, length, segments }. Plain English is 160 characters a part
 * (153 when it needs more than one); anything else is Unicode, 70 a part (67 when more than one).
 */
function smsSegments(text) {
  const value = String(text ?? '')
  const unicode = !GSM_BASIC.test(value)
  const length = value.length
  const [single, multi] = unicode ? [70, 67] : [160, 153]
  return { unicode, length, segments: length === 0 ? 0 : length <= single ? 1 : Math.ceil(length / multi) }
}

function smsError(status, code, message) {
  const err = new Error(message)
  err.status = status
  err.code = code
  return err
}

/** One line of plain text, or null when the message is empty, too long or carries a link. */
function cleanText(text) {
  const value = String(text ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!value || value.length > MAX_LENGTH) return null
  // A Unicode (Nepali) message is held to two parts.
  if (smsSegments(value).unicode && value.length > MAX_UNICODE_LENGTH) return null
  if (/https?:\/\/|www\./i.test(value)) return null
  return value
}

const logTransport = {
  name: 'log',
  usable: (env) => env.NODE_ENV !== 'production',
  async send({ to, text }, { log = console.warn } = {}) {
    log(`SMS provider not configured — message for ${to}: ${text}`)
    return { sent: true, logged: true }
  },
}

/**
 * Sparrow SMS. `to` goes as the ten national digits, which is how their API takes Nepali
 * numbers. Their answer is JSON with a `response_code` (200 when the message was queued).
 */
function sparrowTransport(env, { fetchImpl = globalThis.fetch } = {}) {
  const token = String(env.SPARROW_SMS_TOKEN || '').trim()
  const from = String(env.SMS_FROM || '').trim()
  const endpoint = String(env.SPARROW_SMS_URL || '').trim() || SPARROW_ENDPOINT
  return {
    name: 'sparrow',
    usable: () => Boolean(token && from) && /^https:\/\//.test(endpoint),
    /** The request this transport makes, without making it (what the unit test reads). */
    request({ to, text }) {
      return {
        url: endpoint,
        options: {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams({ token, from, to: nationalDigits(to), text }).toString(),
        },
      }
    },
    async send({ to, text }) {
      const { url, options } = this.request({ to, text })
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS)
      try {
        const res = await fetchImpl(url, { ...options, signal: controller.signal })
        let body = null
        try { body = await res.json() } catch { /* not JSON */ }
        const code = Number(body?.response_code)
        if (res.ok && (!body || !Number.isFinite(code) || code === 200)) return { sent: true }
        // The provider's own words can name the account; only its code goes to the log.
        return { sent: false, reason: `sparrow_${Number.isFinite(code) ? code : res.status}` }
      } catch (err) {
        return { sent: false, reason: err?.name === 'AbortError' ? 'timeout' : 'network' }
      } finally {
        clearTimeout(timer)
      }
    },
  }
}

/** The transport the environment asks for. An unknown provider name is treated as a mistake, not as `log`. */
function pickTransport(env = process.env, options = {}) {
  const provider = String(env.SMS_PROVIDER || '').trim().toLowerCase()
  if (!provider || provider === 'log') return logTransport
  if (provider === 'sparrow') return sparrowTransport(env, options)
  return { name: provider, usable: () => false, send: async () => ({ sent: false, reason: 'unknown_provider' }) }
}

/**
 * How SMS stands right now: { transport, usable, logged }.
 * `logged` is true when messages only reach the server log (development without a provider).
 */
function smsStatus(env = process.env, options = {}) {
  const transport = pickTransport(env, options)
  const usable = Boolean(transport.usable(env))
  return { transport: transport.name, usable, logged: usable && transport.name === 'log' }
}

/** Throws 503 "SMS is not set up" when no message could be sent. Call it BEFORE storing a code. */
function assertSmsUsable(env = process.env, options = {}) {
  if (!smsStatus(env, options).usable) throw smsError(503, 'SMS_UNAVAILABLE', 'SMS is not set up')
}

/**
 * Sends one message to a stored number (+9779XXXXXXXXX).
 * Resolves { sent: true, logged? } or throws: 503 SMS_UNAVAILABLE when there is no usable
 * transport, 502 SMS_FAILED when the provider did not take the message.
 */
async function sendSms({ to, text }, { env = process.env, fetchImpl, log } = {}) {
  if (!isStoredPhone(to)) throw smsError(400, 'SMS_BAD_NUMBER', 'This number cannot receive a text message')
  const message = cleanText(text)
  if (!message) throw smsError(500, 'SMS_BAD_TEXT', 'The message could not be sent')
  const transport = pickTransport(env, { fetchImpl })
  if (!transport.usable(env)) throw smsError(503, 'SMS_UNAVAILABLE', 'SMS is not set up')
  const result = await transport.send({ to, text: message }, { log })
  if (!result?.sent) {
    console.error(`SMS send failed (${transport.name}): ${result?.reason || 'unknown'}`)
    throw smsError(502, 'SMS_FAILED', 'The text message could not be sent. Please try again.')
  }
  return { sent: true, logged: result.logged === true, transport: transport.name }
}

/*
 * The texts, in both languages. The code comes first and is always in Latin digits (it is put
 * in as given; the callers make it from digits 0-9), so a phone can offer to fill it in.
 * Nepali is sent as Unicode: with a 6-digit code and up to 99 minutes the message below is
 * 65 or 66 characters, one part (the test holds it to 70).
 */
const CODE_MESSAGES = {
  en: (code, minutes) => `${code} is your QRCard code. It expires in ${minutes} minutes. Do not share it with anyone.`,
  ne: (code, minutes) => `${code} तपाईंको QRCard कोड हो। ${minutes} मिनेटसम्म चल्छ। कसैलाई नदिनुहोस्।`,
}

/**
 * The one-line message that carries a code: the product's name, never a link. In the language
 * given, else the language of the page the code was asked from (the person asking is the
 * person texted), else English.
 */
function codeMessage(code, minutes = 5, lang) {
  const chosen = asLanguage(lang) || languageOf(null, currentRequestLanguage())
  return CODE_MESSAGES[chosen === LANG_NE ? 'ne' : 'en'](code, minutes)
}

module.exports = { smsSegments, MAX_UNICODE_LENGTH, sendSms, smsStatus, assertSmsUsable, pickTransport, sparrowTransport, cleanText, codeMessage, SPARROW_ENDPOINT, MAX_LENGTH }
