const profileService = require('./profile.service')
const { extractRequestMeta } = require('../../utils/scanMeta')
const { viewerIdOf, issueOwnerMarker, redeemOwnerMarker } = require('./profile.owner')
const { parseUuid } = require('../../utils/uuid')
const { createTtlCache } = require('../../utils/ttlCache')

// The public profile is read on every QR scan and every visit, and the anonymous response is
// identical for everyone (privacy is already applied). A short-lived cache turns a burst of
// scans on a popular card into one set of queries. PUBLIC_PROFILE_CACHE_MS=0 switches it off;
// an edit shows up within the window (default 45s). Only the no-access-token response is cached:
// a request that unlocks a private phone number must never be shared with the next visitor.
const PUBLIC_PROFILE_CACHE_MS = Number(process.env.PUBLIC_PROFILE_CACHE_MS ?? 45000)
const publicProfileCache =
  PUBLIC_PROFILE_CACHE_MS > 0 ? createTtlCache({ ttlMs: PUBLIC_PROFILE_CACHE_MS, max: 5000 }) : null
const PUBLIC_PROFILE_MAX_AGE = Math.floor(PUBLIC_PROFILE_CACHE_MS / 1000)

// An id that is not a UUID cannot belong to anyone: answer exactly like "not found".
function requestId(req) {
  try {
    return parseUuid(req.params.id, 'request id')
  } catch {
    const err = new Error('Request not found')
    err.status = 404
    throw err
  }
}

async function getProfile(req, res, next) {
  try {
    const profile = await profileService.getOwnProfile(req.user.id)
    res.status(200).json({ success: true, data: profile })
  } catch (err) {
    next(err)
  }
}

async function updateProfile(req, res, next) {
  try {
    const profile = profileService.withDraftInfo(await profileService.updateProfile(req.user.id, req.body))
    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: profile,
    })
  } catch (err) {
    next(err)
  }
}

// Draft fields were validated by the route; anything that cannot be drafted is refused there too.
async function saveDraft(req, res, next) {
  try {
    const profile = await profileService.saveDraft(req.user.id, req.body)
    res.status(200).json({
      success: true,
      message: profile.has_draft ? 'Draft saved' : 'Nothing differs from your live profile, so the draft is empty',
      data: profile,
    })
  } catch (err) {
    next(err)
  }
}

async function discardDraft(req, res, next) {
  try {
    const profile = await profileService.discardDraft(req.user.id)
    res.status(200).json({ success: true, message: 'Draft discarded', data: profile })
  } catch (err) {
    next(err)
  }
}

async function publishDraft(req, res, next) {
  try {
    const profile = await profileService.publishDraft(req.user.id)
    res.status(200).json({ success: true, message: 'Profile published', data: profile })
  } catch (err) {
    next(err)
  }
}

// The owner's own page in the public shape with the draft applied. No scan is recorded.
async function getPreviewProfile(req, res, next) {
  try {
    const profile = await profileService.getPreviewProfile(req.user.id)
    res.set('Cache-Control', 'no-store')
    res.status(200).json({ success: true, data: profile })
  } catch (err) {
    next(err)
  }
}

async function uploadAvatar(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' })
    }

    const profile = profileService.withDraftInfo(await profileService.uploadUserAvatar(req.user.id, req.file))
    res.status(200).json({
      success: true,
      message: 'Avatar uploaded successfully',
      data: profile,
    })
  } catch (err) {
    next(err)
  }
}

async function removeAvatar(req, res, next) {
  try {
    const profile = profileService.withDraftInfo(await profileService.deleteUserAvatar(req.user.id))
    res.status(200).json({
      success: true,
      message: 'Avatar removed successfully',
      data: profile,
    })
  } catch (err) {
    next(err)
  }
}

// Reading a profile records nothing; the site reports the visit with recordView.
async function getPublicProfile(req, res, next) {
  try {
    const accessToken = typeof req.query.access === 'string' ? req.query.access : undefined
    // A token unlocks a private number for this one viewer: that answer is never cached or
    // handed to a shared cache. Everyone else gets the same page, so it can be.
    if (accessToken) {
      res.set('Cache-Control', 'private, no-store')
      const profile = await profileService.getPublicProfile(req.params.username, accessToken)
      return res.status(200).json({ success: true, data: profile })
    }

    const key = String(req.params.username).toLowerCase()
    const cached = publicProfileCache?.get(key)
    if (cached) {
      res.set('Cache-Control', `public, max-age=${PUBLIC_PROFILE_MAX_AGE}`)
      res.set('X-Cache', 'HIT')
      return res.status(200).json({ success: true, data: cached })
    }

    const profile = await profileService.getPublicProfile(req.params.username, undefined)
    publicProfileCache?.set(key, profile)
    if (publicProfileCache) res.set('Cache-Control', `public, max-age=${PUBLIC_PROFILE_MAX_AGE}`)
    res.set('X-Cache', 'MISS')
    res.status(200).json({ success: true, data: profile })
  } catch (err) {
    next(err)
  }
}

// One visit, sent by the site once per page load with { src, vid }.
async function recordView(req, res, next) {
  try {
    const result = await profileService.recordView(req.params.username, extractRequestMeta(req), await viewerIdOf(req))
    res.set('Cache-Control', 'no-store')
    res.status(200).json({ success: true, data: result })
  } catch (err) {
    next(err)
  }
}

async function trackPublicEvent(req, res, next) {
  try {
    const result = await profileService.trackPublicEvent(
      req.params.username,
      req.body || {},
      extractRequestMeta(req),
      await viewerIdOf(req)
    )
    res.status(200).json({ success: true, data: result })
  } catch (err) {
    next(err)
  }
}

// Split mode: the owner's own visits to their public page (profile.owner.js).
function ownerMarker(req, res, next) {
  try {
    res.set('Cache-Control', 'no-store')
    res.status(200).json({ success: true, data: issueOwnerMarker(req.user.id) })
  } catch (err) {
    next(err)
  }
}

async function ownerToken(req, res, next) {
  try {
    const data = await redeemOwnerMarker(req.body?.marker, req.params.username)
    res.set('Cache-Control', 'no-store')
    res.status(200).json({ success: true, data })
  } catch (err) {
    if (err.code === 'OWNER_MARKER_INVALID') return res.status(err.status).json({ success: false, message: err.message, code: err.code })
    next(err)
  }
}

const FILE_LABELS = { 'payment-qr': 'Payment QR', cv: 'CV', brochure: 'Brochure' }

function uploadProfileFile(kind) {
  return async (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No file uploaded' })
      }
      const profile = profileService.withDraftInfo(await profileService.setProfileFile(req.user.id, kind, req.file))
      res.status(200).json({ success: true, message: `${FILE_LABELS[kind]} uploaded successfully`, data: profile })
    } catch (err) {
      next(err)
    }
  }
}

function removeProfileFile(kind) {
  return async (req, res, next) => {
    try {
      const profile = profileService.withDraftInfo(await profileService.removeProfileFile(req.user.id, kind))
      res.status(200).json({ success: true, message: `${FILE_LABELS[kind]} removed successfully`, data: profile })
    } catch (err) {
      next(err)
    }
  }
}

async function getPrintedCard(req, res, next) {
  try {
    const data = await profileService.getPrintedCard(req.user.id)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

async function listAccessRequests(req, res, next) {
  try {
    const data = await profileService.listAccessRequests(req.user.id)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

async function decideAccessRequest(req, res, next) {
  try {
    const data = await profileService.decideAccessRequest(req.user.id, requestId(req), req.body.status)
    res.status(200).json({ success: true, message: 'Request updated', data })
  } catch (err) {
    next(err)
  }
}

async function deleteAccessRequest(req, res, next) {
  try {
    await profileService.deleteAccessRequest(req.user.id, requestId(req))
    res.status(200).json({ success: true, message: 'Request deleted' })
  } catch (err) {
    next(err)
  }
}

async function createAccessRequest(req, res, next) {
  try {
    const data = await profileService.createAccessRequest(req.params.username, req.body)
    res.status(201).json({ success: true, message: 'Request sent', data })
  } catch (err) {
    next(err)
  }
}

async function getAccessRequestStatus(req, res, next) {
  try {
    const data = await profileService.getAccessRequestStatus(req.params.username, req.params.token)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

module.exports = {
  getProfile,
  updateProfile,
  saveDraft,
  discardDraft,
  publishDraft,
  getPreviewProfile,
  uploadAvatar,
  removeAvatar,
  getPublicProfile,
  recordView,
  trackPublicEvent,
  ownerMarker,
  ownerToken,
  uploadProfileFile,
  removeProfileFile,
  getPrintedCard,
  listAccessRequests,
  decideAccessRequest,
  deleteAccessRequest,
  createAccessRequest,
  getAccessRequestStatus,
}
