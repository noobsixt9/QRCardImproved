const express = require('express')
const { z } = require('zod')
const prisma = require('../../config/db')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const uuidParam = require('../../middleware/uuidParam')
const { linksGuard } = require('../plans/plan.guard')

const router = express.Router()
// The most links one answer carries.
const LINKS_MAX = 500
router.use(auth, requireRole('USER', 'ADMIN'))
// An id that is not a UUID is nobody's record: the same 404 as a record of someone else's.
router.param('id', uuidParam('Link not found'))

function normalizeUrl(raw) {
  const t = String(raw || '').trim()
  if (!t) return ''
  if (/^(https?:\/\/|mailto:|tel:)/i.test(t)) return t
  return `https://${t}`
}

const createLinkSchema = z.object({
  title: z.string().trim().min(1).max(60),
  url: z.string().trim().min(1).max(500),
  icon: z.string().trim().max(30).optional().default('globe'),
  active: z.boolean().optional().default(true),
})

const updateLinkSchema = z.object({
  title: z.string().trim().min(1).max(60).optional(),
  url: z.string().trim().min(1).max(500).optional(),
  icon: z.string().trim().max(30).optional(),
  active: z.boolean().optional(),
})

const reorderSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(LINKS_MAX),
})

router.get('/', async (req, res, next) => {
  try {
    const links = await prisma.profileLink.findMany({
      where: { user_id: req.user.id },
      orderBy: [{ position: 'asc' }, { created_at: 'asc' }],
      take: LINKS_MAX,
    })
    res.json({ success: true, data: links })
  } catch (err) {
    next(err)
  }
})

router.post('/', validate(createLinkSchema), linksGuard, async (req, res, next) => {
  try {
    const count = await prisma.profileLink.count({ where: { user_id: req.user.id } })
    const link = await prisma.profileLink.create({
      data: {
        user_id: req.user.id,
        title: req.body.title,
        url: normalizeUrl(req.body.url),
        icon: req.body.icon || 'globe',
        active: req.body.active !== false,
        position: count,
      },
    })
    res.status(201).json({ success: true, data: link })
  } catch (err) {
    next(err)
  }
})

router.put('/reorder', validate(reorderSchema), async (req, res, next) => {
  try {
    const { ids } = req.body
    await prisma.$transaction(
      ids.map((id, idx) =>
        prisma.profileLink.updateMany({
          where: { id, user_id: req.user.id },
          data: { position: idx },
        })
      )
    )
    const links = await prisma.profileLink.findMany({
      where: { user_id: req.user.id },
      orderBy: [{ position: 'asc' }, { created_at: 'asc' }],
      take: LINKS_MAX,
    })
    res.json({ success: true, data: links })
  } catch (err) {
    next(err)
  }
})

router.put('/:id', validate(updateLinkSchema), async (req, res, next) => {
  try {
    const existing = await prisma.profileLink.findFirst({
      where: { id: req.params.id, user_id: req.user.id },
    })
    if (!existing) return res.status(404).json({ success: false, message: 'Link not found' })

    const data = { ...req.body }
    if (data.url !== undefined) data.url = normalizeUrl(data.url)

    const updated = await prisma.profileLink.update({
      where: { id: existing.id },
      data,
    })
    res.json({ success: true, data: updated })
  } catch (err) {
    next(err)
  }
})

router.delete('/:id', async (req, res, next) => {
  try {
    const deleted = await prisma.profileLink.deleteMany({
      where: { id: req.params.id, user_id: req.user.id },
    })
    if (!deleted.count) return res.status(404).json({ success: false, message: 'Link not found' })
    res.json({ success: true, message: 'Link deleted' })
  } catch (err) {
    next(err)
  }
})

module.exports = router
