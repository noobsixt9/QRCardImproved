const prisma = require('../config/db')
const jwt = require('jsonwebtoken')
const { getAuth } = require('../config/firebase')
const { resolveSession, refusalBody, SESSION_CODES } = require('../utils/session')
const { sessionAcceptedOn } = require('../config/surfaces')
const { adminTwoStepRequired } = require('../modules/account/twostep.service')

/**
 * True when the bearer value can only be a Firebase ID token: those are RS256 and issued by
 * securetoken.google.com. Everything else is ours to judge (or is nothing at all) and is
 * never handed to Firebase.
 */
function looksLikeFirebaseToken(token) {
  const decoded = jwt.decode(token, { complete: true })
  return decoded?.header?.alg === 'RS256' && String(decoded.payload?.iss || '').startsWith('https://securetoken.google.com/')
}

/**
 * REQUIRE_ADMIN_2FA=1: an administrator who has not turned two-step sign-in on is kept out of
 * /api/admin. Everything else still answers them (their own account under /api/auth, where
 * two-step sign-in is turned on), so the panel can send them to its Security page.
 */
const ADMIN_TWO_STEP_BODY = Object.freeze({
  success: false,
  message: 'Administrators must turn on two-step sign-in before using the admin panel. Open Security to set it up.',
  code: 'ADMIN_TWO_STEP_REQUIRED',
})
function adminNeedsTwoStep(role, hasTwoStep, req) {
  if (role !== 'ADMIN' || hasTwoStep || !adminTwoStepRequired()) return false
  const path = `${req.baseUrl || ''}${req.path || ''}`
  return path === '/api/admin' || path.startsWith('/api/admin/')
}

async function auth(req, res, next) {
  const header = req.headers.authorization

  // Whatever the answer, a reply to a request that carried a sign-in is never kept by a
  // browser or a proxy.
  res.setHeader('Cache-Control', 'no-store')

  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Authorization token required',
    })
  }

  const token = header.slice(7)

  const firebaseAuth = looksLikeFirebaseToken(token) ? getAuth() : null
  if (!firebaseAuth) {
    // An app session. utils/session.js checks the token itself (signature, algorithm, issuer,
    // audience, type, expiry) and then the account: active, same token version, same role.
    let session
    try {
      session = await resolveSession(token)
    } catch (err) {
      // A database fault while looking the account up is an error answer, never a request
      // left hanging and never a pass.
      return next(err)
    }
    if (!session.ok) return res.status(session.status).json(refusalBody(session))
    // Split mode: a session belongs to the address it was signed in on. One from the app is
    // refused under /api/admin even for an admin account; one from the admin panel is refused
    // in the user area. The session itself is still good where it belongs, so this is a 403
    // with its own code, not a "session ended".
    if (!sessionAcceptedOn(session.claims.surface, req.method, `${req.baseUrl || ''}${req.path || ''}`)) {
      return res.status(403).json({
        success: false,
        message: 'This sign-in belongs to another part of QRCard. Sign in here to continue.',
        code: SESSION_CODES.WRONG_SURFACE,
      })
    }
    if (adminNeedsTwoStep(session.user.role, session.twoStep, req)) return res.status(403).json(ADMIN_TWO_STEP_BODY)
    req.user = session.user
    // For the routes that re-issue a token for this same session (auth.controller.js).
    req.session = { authTime: session.claims.authTime, exp: session.claims.exp, jti: session.claims.jti, legacy: session.claims.legacy, surface: session.claims.surface || null }
    return next()
  }

  try {
    const decoded = await firebaseAuth.verifyIdToken(token)

    req.firebase = {
      uid: decoded.uid,
      email: decoded.email || null,
      email_verified: decoded.email_verified === true,
      name: decoded.name || null,
      picture: decoded.picture || null,
    }

    const user = await prisma.user.findUnique({
      where: { firebase_uid: decoded.uid },
      select: { id: true, username: true, role: true, is_active: true, totp_enabled_at: true },
    })

    if (user) {
      if (!user.is_active) {
        return res.status(403).json({
          success: false,
          message: 'Account has been deactivated',
          code: SESSION_CODES.DEACTIVATED,
        })
      }

      // A provider token is one step. An account with two-step sign-in is only ever signed in
      // by an app session, which is issued after its code (POST /api/auth/2fa/verify).
      if (user.totp_enabled_at) {
        return res.status(403).json({
          success: false,
          message: 'This account uses two-step sign-in. Sign in with Google or your password and enter your code.',
          code: 'TWO_STEP_REQUIRED',
        })
      }
      if (adminNeedsTwoStep(user.role, false, req)) return res.status(403).json(ADMIN_TWO_STEP_BODY)

      req.user = {
        id: user.id,
        username: user.username,
        role: user.role,
      }
    }

    return next()
  } catch (err) {
    if (err.code === 'auth/id-token-expired') {
      return res.status(401).json({ success: false, message: 'Token has expired', code: SESSION_CODES.EXPIRED })
    }
    return res.status(401).json({ success: false, message: 'Invalid Firebase token', code: SESSION_CODES.INVALID })
  }
}

// Read by utils/routeTable.js: this middleware is the sign-in check.
auth.accessRule = Object.freeze({ kind: 'auth' })

module.exports = auth
