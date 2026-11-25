/*
 * "Open to Work" and who may have the CV. Everything here is pure (no database), so
 * profile.career.test.js covers it without a connection.
 *
 * Profile.career is { open_to_work, roles: [up to 5, 40 characters each], note (120) }.
 * It belongs to Personal and Student profiles; a Business page never shows it.
 *
 * The CV file follows Profile.privacy.cv, the same mechanism as the phone number:
 *   public   anyone gets the link (how it has always worked)
 *   request  the page offers "Request CV"; the link goes only to a visitor whose own
 *            request (AccessRequest of kind CV) the owner approved
 *   hidden   nobody gets it
 */
const { z } = require('zod')
const { readPrivacy } = require('./profile.privacy')

const CAREER_TYPES = ['PERSONAL', 'STUDENT']
const MAX_ROLES = 5
const ROLE_MAX = 40
const NOTE_MAX = 120
const REQUEST_KINDS = ['PHONE', 'CV']

const profileType = (profile) => profile?.profile_type || 'PERSONAL'

// Roles are trimmed, emptied ones dropped, and repeats (in any letter case) kept once.
const careerSchema = z
  .object({
    open_to_work: z.boolean().optional().default(false),
    roles: z
      .array(z.string().trim().max(ROLE_MAX, `A role must be ${ROLE_MAX} characters or fewer`))
      .optional()
      .default([])
      .transform((list) => {
        const seen = new Set()
        return list.filter((role) => {
          const key = role.toLowerCase()
          if (!role || seen.has(key)) return false
          seen.add(key)
          return true
        })
      })
      .refine((list) => list.length <= MAX_ROLES, { message: `Add up to ${MAX_ROLES} roles` }),
    note: z.string().trim().max(NOTE_MAX, `The note must be ${NOTE_MAX} characters or fewer`).optional().default(''),
  })
  .nullable()
  .optional()

/** What the public page shows: null unless the owner is open to work on a Personal or Student profile. */
function publicCareer(profile) {
  if (!CAREER_TYPES.includes(profileType(profile))) return null
  const stored = profile?.career
  if (!stored || typeof stored !== 'object' || Array.isArray(stored) || stored.open_to_work !== true) return null
  const roles = (Array.isArray(stored.roles) ? stored.roles : [])
    .filter((role) => typeof role === 'string' && role.trim())
    .map((role) => role.trim().slice(0, ROLE_MAX))
    .slice(0, MAX_ROLES)
  const note = typeof stored.note === 'string' ? stored.note.trim().slice(0, NOTE_MAX) : ''
  return { open_to_work: true, roles, note }
}

/**
 * Whether this profile has a CV a visitor could be given at all: a file is uploaded, and the
 * profile is a Student one (as before) or a Personal one that is open to work.
 */
function offersCv(profile) {
  if (!profile?.cv_url) return false
  const type = profileType(profile)
  return type === 'STUDENT' || (type === 'PERSONAL' && Boolean(publicCareer(profile)))
}

/** True for this owner's approved request for the CV. A phone-number request never opens the CV. */
const approvedCvRequest = (request) => Boolean(request) && request.kind === 'CV' && request.status === 'APPROVED'

/**
 * The decision for one viewer. `request` is the AccessRequest found for the token the viewer
 * sent (already scoped to this owner), or null. Returns
 *   cv_url     the link, or null whenever this viewer may not have it
 *   cv_access  null (no CV on offer) | 'public' | 'request' | 'granted' | 'hidden'
 */
function cvForViewer(profile, request = null) {
  if (!offersCv(profile)) return { cv_url: null, cv_access: null }
  const mode = readPrivacy(profile).cv
  if (mode === 'public') return { cv_url: profile.cv_url, cv_access: 'public' }
  if (mode === 'request') {
    return approvedCvRequest(request)
      ? { cv_url: profile.cv_url, cv_access: 'granted' }
      : { cv_url: null, cv_access: 'request' }
  }
  return { cv_url: null, cv_access: 'hidden' }
}

/** True when a visitor can send a "Request CV" request to this profile. */
const takesCvRequests = (profile) => offersCv(profile) && readPrivacy(profile).cv === 'request'

module.exports = {
  CAREER_TYPES, MAX_ROLES, ROLE_MAX, NOTE_MAX, REQUEST_KINDS,
  careerSchema, publicCareer, offersCv, cvForViewer, takesCvRequests,
}
