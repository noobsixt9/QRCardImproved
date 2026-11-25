/*
 * The server's one master secret (JWT_SECRET) and the keys made from it.
 *
 * Nothing signs or hashes with JWT_SECRET itself any more. Each use gets its own key, derived
 * with HKDF-SHA256 and a label, so a key that leaks through one use (a visitor-key hash, a
 * stored code hash) says nothing about the key that signs sessions, and the other way round.
 *
 *   deriveKey('session')            signs sign-in tokens (utils/jwt.js)
 *   deriveKey('visitor-key')        visitor counting (utils/visitTracking.js)
 *   deriveKey('verification-code')  emailed verification codes (modules/verification)
 *   deriveKey('otp-code')           sign-in / password-reset codes (modules/auth)
 *   deriveKey('signup-link')        the token in an email sign-up's confirmation link (modules/auth/signup.link.js)
 *
 * The one exception is the transition rule in utils/jwt.js: tokens issued before this change
 * were signed with JWT_SECRET directly and are still read that way until they expire.
 *
 * checkJwtSecret() is a pure function (tested in secrets.test.js). assertJwtSecret() is what
 * the app calls when it loads: in production a missing, short or placeholder secret stops the
 * server from starting; anywhere else it prints one loud warning.
 */
const crypto = require('crypto')

const MIN_SECRET_LENGTH = 32

// Values that are published or guessable: the one in .env.example and the usual dev strings.
// Compared without case, spaces, dashes or underscores.
const PLACEHOLDER_SECRETS = [
  'your_super_secret_key_minimum_32_characters',
  'your_jwt_secret',
  'your_secret_key',
  'jwt_secret',
  'jwtsecret',
  'secret',
  'supersecret',
  'super_secret_key',
  'changeme',
  'change_me_please',
  'change_this_secret',
  'dev_secret',
  'development_secret',
  'test_secret',
  'password',
  'qrcard',
  'qrcard_secret',
  'qrcard_salt',
]

const squash = (value) => String(value).toLowerCase().replace(/[\s_-]+/g, '')
const PLACEHOLDER_SET = new Set(PLACEHOLDER_SECRETS.map(squash))
// A placeholder padded or repeated to reach the length is still a placeholder.
const PLACEHOLDER_SHAPE = /^(?:your|change|replace|example|placeholder|sample|insert|todo|xxx+)|(?:secret|changeme|password|example)(?:key)?\d*$/

/**
 * Whether `secret` is fit to sign sessions with.
 * Returns { ok, problems } where problems are plain sentences (never the secret itself).
 */
function checkJwtSecret(secret) {
  const problems = []
  if (typeof secret !== 'string' || secret.length === 0) {
    return { ok: false, problems: ['JWT_SECRET is not set'] }
  }
  if (secret !== secret.trim()) problems.push('JWT_SECRET starts or ends with a space')
  if (secret.length < MIN_SECRET_LENGTH) {
    problems.push(`JWT_SECRET is ${secret.length} characters long; it must be at least ${MIN_SECRET_LENGTH}`)
  }
  const squashed = squash(secret)
  if (PLACEHOLDER_SET.has(squashed) || PLACEHOLDER_SHAPE.test(squashed)) {
    problems.push('JWT_SECRET is a placeholder or a well-known example value')
  }
  // "aaaaaaaa…" or "abababab…" is long but holds almost nothing.
  if (new Set(secret).size < 10) problems.push('JWT_SECRET repeats a handful of characters; use a random value')
  return { ok: problems.length === 0, problems }
}

const HOW_TO_FIX =
  'Generate one with:  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64url\'))"  and set it as JWT_SECRET.'

let warned = false

/**
 * Called once when the app loads. Throws in production when the secret is unfit, so the
 * server refuses to start instead of signing sessions anyone could forge.
 */
function assertJwtSecret({ secret = process.env.JWT_SECRET, env = process.env.NODE_ENV, warn = console.warn } = {}) {
  const verdict = checkJwtSecret(secret)
  if (verdict.ok) return verdict
  const summary = verdict.problems.join('; ')
  if (env === 'production') {
    const err = new Error(`Refusing to start: ${summary}. ${HOW_TO_FIX}`)
    err.code = 'WEAK_JWT_SECRET'
    throw err
  }
  if (!warned) {
    warned = true
    warn(
      [
        '',
        '!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!',
        `!! WEAK JWT_SECRET: ${summary}.`,
        '!! Anyone who can guess it can sign in as any account, admins included.',
        '!! This is tolerated outside production only; with NODE_ENV=production the',
        '!! server will not start.',
        `!! ${HOW_TO_FIX}`,
        '!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!',
        '',
      ].join('\n'),
    )
  }
  return verdict
}

const HKDF_SALT = Buffer.from('qrcard/key-derivation/v1')
const derived = new Map()

/**
 * A 32-byte key for one named purpose. Different purposes give unrelated keys; the same
 * purpose always gives the same key for the same secret. There is no fallback: with no
 * secret this throws, it never signs with a built-in value.
 */
function deriveKey(purpose, secret = process.env.JWT_SECRET) {
  if (typeof purpose !== 'string' || !purpose) throw new Error('deriveKey needs a purpose')
  if (typeof secret !== 'string' || secret.length === 0) {
    const err = new Error('JWT_SECRET is not set: the server cannot sign or check anything without it')
    err.code = 'MISSING_JWT_SECRET'
    throw err
  }
  const cacheKey = `${purpose}\u0000${secret}`
  let key = derived.get(cacheKey)
  if (!key) {
    key = Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret, 'utf8'), HKDF_SALT, Buffer.from(`qrcard:${purpose}`, 'utf8'), 32))
    derived.set(cacheKey, key)
  }
  return key
}

module.exports = { MIN_SECRET_LENGTH, PLACEHOLDER_SECRETS, checkJwtSecret, assertJwtSecret, deriveKey }
