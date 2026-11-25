/*
 * Google reCAPTCHA on sign-in, sign-up and password reset.
 *
 * The key pair decides the kind. With a v3 key (what the site uses now) Google's answer
 * carries a score from 0.0 (a bot) to 1.0 (a person) and the action the token was made for:
 * judgeRecaptcha() accepts it only when Google says it is genuine, the score is at least
 * RECAPTCHA_MIN_SCORE (default 0.5) and the action is the one the route expects. A v2 key
 * (checkbox or invisible) gives no score; "genuine" is then the whole answer, as before.
 *
 * Without RECAPTCHA_SITE_KEY and RECAPTCHA_SECRET_KEY the check is skipped (local work, tests).
 */
const DEFAULT_MIN_SCORE = 0.5

function isRecaptchaConfigured() {
  return Boolean(process.env.RECAPTCHA_SITE_KEY && process.env.RECAPTCHA_SECRET_KEY)
}

/** RECAPTCHA_MIN_SCORE as a number from 0 to 1; anything else is the default. */
function minScore(env = process.env) {
  const raw = String(env.RECAPTCHA_MIN_SCORE ?? '').trim()
  if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(raw)) return DEFAULT_MIN_SCORE
  return Number(raw)
}

/**
 * What Google's siteverify answer means. Pure, so it can be tested.
 *   data             the JSON Google returned
 *   expectedAction   the action the route expects ("LOGIN"); only v3 tokens carry one
 * Returns { valid, version, score, action, hostname, challenge_ts, reason }.
 */
function judgeRecaptcha(data, expectedAction, env = process.env) {
  const answer = data && typeof data === 'object' ? data : {}
  const isV3 = typeof answer.score === 'number'
  const base = {
    version: isV3 ? 'v3' : 'v2',
    score: isV3 ? answer.score : null,
    action: typeof answer.action === 'string' ? answer.action : null,
    hostname: answer.hostname || null,
    challenge_ts: answer.challenge_ts || null,
  }
  if (answer.success !== true) {
    return { ...base, valid: false, reason: Array.isArray(answer['error-codes']) ? answer['error-codes'].join(', ') : 'not verified' }
  }
  if (isV3) {
    if (expectedAction && base.action !== expectedAction) return { ...base, valid: false, reason: 'action mismatch' }
    if (!(answer.score >= minScore(env))) return { ...base, valid: false, reason: 'low score' }
  }
  return { ...base, valid: true, reason: null }
}

async function verifyRecaptchaToken(token, expectedAction) {
  if (!isRecaptchaConfigured()) {
    return { skipped: true }
  }

  const params = new URLSearchParams({
    secret: process.env.RECAPTCHA_SECRET_KEY,
    response: token,
  })

  const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  })

  if (!response.ok) {
    throw new Error(`reCAPTCHA verify failed with status ${response.status}`)
  }

  return judgeRecaptcha(await response.json(), expectedAction)
}

module.exports = {
  isRecaptchaConfigured,
  verifyRecaptchaToken,
  judgeRecaptcha,
  minScore,
  DEFAULT_MIN_SCORE,
}
