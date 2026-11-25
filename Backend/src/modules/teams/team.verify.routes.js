/*
 * The public ID check: routes. Mounted by teams.routes.js, the public router before the
 * sign-in wall and the signed-in router after it. Rules: team.verify.rules.js.
 *
 *   GET   /api/teams/verify/:code                              public   the check itself
 *   GET   /api/teams/membership/id                             member   the caller's own ID, code and QR
 *   GET   /api/teams/:id/verify                                owner    settings and every member's code
 *   PATCH /api/teams/:id/verify                                owner    switch, kind, the two choices
 *   POST  /api/teams/:id/verify/validity                       owner    one last valid day for everyone
 *   PATCH /api/teams/:id/verify/members/:memberId              owner    staff number, last valid day
 *   POST  /api/teams/:id/verify/members/:memberId/regenerate   owner    a new code; the old one stops working
 *   GET   /api/teams/:id/verify/members/:memberId/card         owner    one member's ID with its QR
 */
const express = require('express')
const rateLimit = require('express-rate-limit')
const { z } = require('zod')
const prisma = require('../../config/db')
const validate = require('../../middleware/validate')
const rules = require('./team.verify.rules')
const service = require('./team.verify.service')
const teamCards = require('./team.public')

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (err) {
    if (err?.status && err.status < 500) {
      return res.status(err.status).json({ success: false, message: err.message, ...(err.code ? { code: err.code } : {}) })
    }
    next(err)
  }
}

function httpError(status, message, code) {
  const err = new Error(message)
  err.status = status
  if (code) err.code = code
  return err
}

/*
 * The public lookup. Counted per network address, hits and misses alike (a guesser must not
 * get free tries, and counting only misses would tell them apart). 30 in 10 minutes is far
 * more than someone checking the person at their door needs; the arithmetic of what it
 * leaves a guesser is at the top of team.verify.rules.js.
 */
const checkLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many checks from this connection. Please try again in a few minutes' },
})

// The owner's changes, per signed-in account.
const ownerLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { success: false, message: 'Too many changes. Please try again in a few minutes' },
})

/* ── Public ──────────────────────────────────────────────────────────────── */

const publicRouter = express.Router()

publicRouter.get('/verify/:code', checkLimiter, handle(async (req, res) => {
  // Never stored by a browser or a proxy: the answer changes the moment an owner switches someone off.
  res.set('Cache-Control', 'no-store')
  res.set('X-Robots-Tag', 'noindex, nofollow')
  const record = await service.lookup(req.params.code)
  // One answer for every reason there is nothing to show; nothing the visitor sent is repeated.
  if (!record) return res.status(rules.NOT_FOUND.status).json(rules.NOT_FOUND.body)
  res.json({ success: true, data: { ...record, checked_at: new Date().toISOString() } })
}))

/* ── Signed in ───────────────────────────────────────────────────────────── */

const day = z.string().trim().refine((value) => rules.dayEnd(value) !== undefined, 'Enter a date as YYYY-MM-DD').nullable()

const settingsSchema = z
  .object({
    public_verify: z.boolean().optional(),
    kind: z.enum(rules.KINDS).optional(),
    show_member_no: z.boolean().optional(),
    hide_former: z.boolean().optional(),
  })
  .strict()

const memberSchema = z
  .object({
    member_no: z.string().trim().max(40).refine((value) => value === '' || rules.MEMBER_NO.test(value), 'Use letters, digits, spaces and . / _ - only, starting with a letter or a digit').optional(),
    valid_until: day.optional(),
  })
  .strict()

const validitySchema = z.object({ valid_until: day }).strict()

/** The team in the address, only when the signed-in account owns it. Anyone else: 404. */
async function ownedTeam(req) {
  const team = UUID.test(req.params.id) ? await prisma.team.findFirst({ where: { id: req.params.id, owner_id: req.user.id } }) : null
  if (!team) throw httpError(404, 'Team workspace not found')
  return team
}

const memberIdOf = (req) => {
  if (!UUID.test(req.params.memberId)) throw httpError(404, 'Member not found')
  return req.params.memberId
}

const signedInRouter = express.Router()

// The caller's own ID: found by the caller's id, never by an id in the request.
signedInRouter.get('/membership/id', handle(async (req, res) => {
  const member = await teamCards.loadMembership(req.user.id)
  res.set('Cache-Control', 'no-store')
  if (!member) return res.json({ success: true, data: null })
  if (member.team.public_verify && !member.verify_code) await service.assignCode(member.id)
  res.json({ success: true, data: await service.idCard(member, member.team) })
}))

signedInRouter.get('/:id/verify', handle(async (req, res) => {
  const team = await ownedTeam(req)
  res.set('Cache-Control', 'no-store')
  res.json({ success: true, data: await service.ownerView(team) })
}))

signedInRouter.patch('/:id/verify', ownerLimiter, validate(settingsSchema), handle(async (req, res) => {
  const team = await ownedTeam(req)
  res.json({ success: true, data: await service.updateSettings(team, req.body) })
}))

signedInRouter.post('/:id/verify/validity', ownerLimiter, validate(validitySchema), handle(async (req, res) => {
  const team = await ownedTeam(req)
  const changed = await service.setValidityForAll(team, req.body.valid_until)
  res.json({ success: true, data: { changed, ...(await service.ownerView(team)) } })
}))

signedInRouter.patch('/:id/verify/members/:memberId', ownerLimiter, validate(memberSchema), handle(async (req, res) => {
  const team = await ownedTeam(req)
  res.json({ success: true, data: await service.updateMember(team, memberIdOf(req), req.body) })
}))

signedInRouter.post('/:id/verify/members/:memberId/regenerate', ownerLimiter, handle(async (req, res) => {
  const team = await ownedTeam(req)
  res.json({ success: true, data: await service.regenerate(team, memberIdOf(req)) })
}))

signedInRouter.get('/:id/verify/members/:memberId/card', ownerLimiter, handle(async (req, res) => {
  const team = await ownedTeam(req)
  const member = await prisma.teamMember.findFirst({ where: { id: memberIdOf(req), team_id: team.id } })
  if (!member) throw httpError(404, 'Member not found')
  res.set('Cache-Control', 'no-store')
  res.json({ success: true, data: await service.idCard(member, team) })
}))

module.exports = { publicRouter, signedInRouter, memberSchema }
