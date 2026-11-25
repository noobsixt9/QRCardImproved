/*
 * Two-step sign-in: what is stored and how. Pure functions (twostep.codes.test.js); the
 * database side is twostep.service.js, the codes themselves are utils/totp.js.
 *
 *   The secret        20 random bytes. Stored only encrypted (User.totp_secret_enc):
 *                     AES-256-GCM under a key of its own (config/secrets.js, label
 *                     "totp-secret"), with the account id as associated data, so a stored
 *                     value copied onto another account's row does not decrypt there.
 *   Recovery codes    10 per account, each 10 characters (50 random bits) shown once as
 *                     "abcde-fghij". Stored only as HMAC-SHA256 under the key "totp-recovery",
 *                     bound to the account id. Each works once.
 *   Challenge token   what a sign-in gets INSTEAD of a session when the account has two-step
 *                     sign-in: 32 random bytes, stored only as an HMAC under the key
 *                     "twostep-challenge". It is not a JWT and no route accepts it as a session.
 */
const crypto = require('crypto')
const { deriveKey } = require('../../config/secrets')
const totp = require('../../utils/totp')

const RECOVERY_CODE_COUNT = 10
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789' // no i, l, o, 0, 1: nothing to misread
const RECOVERY_LENGTH = 10
const CHALLENGE_TTL_SECONDS = 5 * 60
const CHALLENGE_SHAPE = /^[A-Za-z0-9_-]{43}$/

const aad = (userId) => Buffer.from(`qrcard:totp:${userId}`, 'utf8')

/** Buffer → the text kept in User.totp_secret_enc. */
function encryptSecret(secret, userId) {
  if (!Buffer.isBuffer(secret) || !userId) throw new Error('encryptSecret needs a secret and an account')
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey('totp-secret'), iv)
  cipher.setAAD(aad(userId))
  const body = Buffer.concat([cipher.update(secret), cipher.final()])
  return ['v1', iv.toString('base64url'), body.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.')
}

/** The stored text → Buffer, or null when it is missing, altered, or another account's. */
function decryptSecret(stored, userId) {
  if (typeof stored !== 'string' || !userId) return null
  const [version, iv, body, tag] = stored.split('.')
  if (version !== 'v1' || !iv || !body || !tag) return null
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey('totp-secret'), Buffer.from(iv, 'base64url'))
    decipher.setAAD(aad(userId))
    decipher.setAuthTag(Buffer.from(tag, 'base64url'))
    const secret = Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()])
    return secret.length === totp.SECRET_BYTES ? secret : null
  } catch {
    return null
  }
}

/** One new recovery code, as shown to its owner. */
function newRecoveryCode() {
  let code = ''
  for (let i = 0; i < RECOVERY_LENGTH; i += 1) code += RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)]
  return `${code.slice(0, 5)}-${code.slice(5)}`
}

const newRecoveryCodes = () => Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode)

/** A typed recovery code in the one shape it is hashed in, or null when it is not one. */
function cleanRecoveryCode(input) {
  if (typeof input !== 'string' || input.length > 40) return null
  const code = input.replace(/[\s-]/g, '').toLowerCase()
  return code.length === RECOVERY_LENGTH && [...code].every((char) => RECOVERY_ALPHABET.includes(char)) ? code : null
}

function hashRecoveryCode(userId, code) {
  return crypto.createHmac('sha256', deriveKey('totp-recovery')).update(`${userId}|${cleanRecoveryCode(code) || ''}`).digest('hex')
}

/** Constant-time comparison of two stored hashes (hex, 64 characters). */
function sameHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !/^[0-9a-f]{64}$/.test(a) || !/^[0-9a-f]{64}$/.test(b)) return false
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
}

/**
 * Looks a typed recovery code up in the stored hashes. Every stored hash is compared, so the
 * time taken does not say which one matched. → the index, or -1.
 */
function findRecoveryCode(userId, stored, input) {
  if (!cleanRecoveryCode(input) || !Array.isArray(stored)) return -1
  const wanted = hashRecoveryCode(userId, input)
  let found = -1
  stored.forEach((hash, index) => { if (sameHash(hash, wanted) && found === -1) found = index })
  return found
}

/** Which of the two a typed value could be: "totp" (six digits), "recovery", or null. */
function codeKind(input) {
  if (totp.cleanCode(input)) return 'totp'
  if (cleanRecoveryCode(input)) return 'recovery'
  return null
}

const newChallenge = () => crypto.randomBytes(32).toString('base64url')
const isChallengeShaped = (value) => typeof value === 'string' && CHALLENGE_SHAPE.test(value)
const hashChallenge = (token) => crypto.createHmac('sha256', deriveKey('twostep-challenge')).update(String(token)).digest('hex')

/**
 * How long an account waits after `failures` wrong answers in a row: nothing for the first
 * four, then 30 s, 1, 2, 4, 8 minutes and 15 minutes from the tenth on. Seconds.
 */
function lockoutSeconds(failures) {
  if (!Number.isInteger(failures) || failures < 5) return 0
  return Math.min(30 * 2 ** (failures - 5), 15 * 60)
}

module.exports = {
  RECOVERY_CODE_COUNT,
  CHALLENGE_TTL_SECONDS,
  encryptSecret,
  decryptSecret,
  newRecoveryCode,
  newRecoveryCodes,
  cleanRecoveryCode,
  hashRecoveryCode,
  sameHash,
  findRecoveryCode,
  codeKind,
  newChallenge,
  isChallengeShaped,
  hashChallenge,
  lockoutSeconds,
}
