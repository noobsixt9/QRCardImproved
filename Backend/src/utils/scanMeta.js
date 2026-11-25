const { deriveVisitorKey, normaliseSource } = require('./visitTracking')

function detectDevice(ua = '') {
  const s = String(ua).toLowerCase()
  if (/iphone|ipad|ipod/.test(s)) return 'iPhone'
  if (/android/.test(s)) return 'Android'
  return 'Desktop'
}

function safeDecode(value) {
  try { return decodeURIComponent(value) } catch { return value }
}

// req.ip follows the app's "trust proxy" setting, so a forwarded address is only believed
// when it comes from the host's own proxy, never from a header a visitor typed themselves.
function requestIp(req) {
  return req.ip || req.socket?.remoteAddress || ''
}

/**
 * What is kept about a tracked request. The IP address and the browser's visitor ID
 * are used here to work out `visitor_key` and go no further: neither is returned.
 */
function extractRequestMeta(req) {
  const ua = req.headers['user-agent'] || ''
  const city =
    req.headers['x-vercel-ip-city'] ||
    req.headers['cf-ipcity'] ||
    req.headers['x-city'] ||
    ''
  const body = req.body && typeof req.body === 'object' ? req.body : {}

  return {
    method: req.method,
    device: detectDevice(ua),
    // Left empty when the host does not tell us; never guessed.
    city: safeDecode(String(city)).slice(0, 60) || null,
    visitor_key: deriveVisitorKey({ vid: body.vid, ip: requestIp(req), userAgent: ua }),
    user_agent: ua.slice(0, 240),
    source: normaliseSource(req.query?.src || body.src),
  }
}

// "Who is signed in, if anyone" for the public tracking routes is utils/session.js
// (optionalUserId): it checks the session against the account, so a revoked token or a
// deactivated account is a visitor like any other.

module.exports = { detectDevice, extractRequestMeta }
