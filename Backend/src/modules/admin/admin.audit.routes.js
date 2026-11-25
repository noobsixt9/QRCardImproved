/*
 * The Audit Log page. Mounted under /api/admin/audit-log (admin only: the parent router has
 * already checked that).
 *
 *   GET /             one page of lines, newest first, filtered by the database
 *   GET /facets       what the filters can offer: the actions, target types and admins seen
 *   GET /export.csv   every line matching the filters, as CSV (the export is itself logged)
 *   GET /:id          one line with its detail
 *
 * READ ONLY. There is deliberately no POST, PUT, PATCH or DELETE here, and nothing in the
 * code updates or deletes an AdminAuditLog row (admin.audit.coverage.test.js holds both).
 * Lines are written only by admin.audit.js.
 */
const express = require('express')
const prisma = require('../../config/db')
const { parseUuid } = require('../../utils/uuid')
const { paginationMeta } = require('../../utils/pagination')
const { fail, handle, validated } = require('./admin.http')
const { KNOWN_ACTIONS, TARGET_TYPES } = require('./admin.audit')
const rules = require('./admin.audit.rules')

const ORDER_BY = [{ created_at: 'desc' }, { id: 'desc' }]
const EXPORT_BATCH = 500

async function listEntries(query) {
  const { page, limit, ...filters } = query
  const where = rules.auditWhere(filters)
  const [rows, total] = await Promise.all([
    prisma.adminAuditLog.findMany({ where, orderBy: ORDER_BY, skip: (page - 1) * limit, take: limit }),
    prisma.adminAuditLog.count({ where }),
  ])
  return { entries: rows.map((row) => rules.presentEntry(row, { withDetail: false })), meta: paginationMeta(total, page, limit) }
}

async function getFacets() {
  const [actions, types, actors] = await Promise.all([
    prisma.adminAuditLog.findMany({ distinct: ['action'], select: { action: true }, take: 300 }),
    prisma.adminAuditLog.findMany({ distinct: ['target_type'], select: { target_type: true }, take: 100 }),
    prisma.adminAuditLog.findMany({ where: { actor_id: { not: null } }, distinct: ['actor_id'], select: { actor_id: true, actor_email: true }, orderBy: [{ actor_id: 'asc' }, { created_at: 'desc' }], take: 200 }),
  ])
  return {
    actions: [...new Set([...KNOWN_ACTIONS, ...actions.map((row) => row.action)])].sort(),
    target_types: [...new Set([...TARGET_TYPES, ...types.map((row) => row.target_type).filter(Boolean)])].sort(),
    actors: actors.map((row) => ({ id: row.actor_id, email: row.actor_email || null })),
  }
}

/** Every line matching the filters as CSV text, newest first, up to EXPORT_MAX_ROWS. */
async function exportCsv(filters) {
  const where = rules.auditWhere(filters)
  const total = await prisma.adminAuditLog.count({ where })
  const lines = [rules.csvLine(rules.CSV_COLUMNS)]
  let cursor = null
  let rows = 0
  while (rows < rules.EXPORT_MAX_ROWS) {
    const batch = await prisma.adminAuditLog.findMany({
      where,
      take: Math.min(EXPORT_BATCH, rules.EXPORT_MAX_ROWS - rows),
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: ORDER_BY,
    })
    if (batch.length === 0) break
    for (const row of batch) lines.push(rules.csvLine(rules.csvRow(row)))
    rows += batch.length
    cursor = batch[batch.length - 1].id
    if (batch.length < EXPORT_BATCH) break
  }
  // A byte order mark, so Excel reads it as UTF-8.
  return { csv: `﻿${lines.join('\r\n')}\r\n`, rows, total, truncated: total > rows }
}

const router = express.Router()

router.get('/', validated(rules.listQuerySchema, 'query'), handle(async (req, res) => {
  const { entries, meta } = await listEntries(req.query)
  res.status(200).json({ success: true, data: entries, meta })
}))

router.get('/facets', handle(async (_req, res) => {
  res.status(200).json({ success: true, data: await getFacets() })
}))

router.get('/export.csv', validated(rules.filterSchema, 'query'), handle(async (req, res) => {
  const { csv, rows, total, truncated } = await exportCsv(req.query)
  const body = Buffer.from(csv, 'utf-8')
  const stamp = rules.nepalTime(new Date()).slice(0, 10)
  res.status(200).set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Length': body.length,
    'Content-Disposition': `attachment; filename="qrcard-audit-log-${stamp}.csv"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Export-Rows': String(rows),
    'X-Export-Total': String(total),
    'X-Export-Truncated': truncated ? '1' : '0',
    'Access-Control-Expose-Headers': 'X-Export-Rows, X-Export-Total, X-Export-Truncated, Content-Disposition',
  })
  // The filter and the count, never the rows themselves.
  req.audit?.set({ summary: `Audit log exported to CSV: ${rows} of ${total} lines`, detail: { filter: req.query, rows, total, truncated } })
  res.end(body)
}))

router.get('/:id', handle(async (req, res) => {
  const id = parseUuid(req.params.id, 'audit entry id')
  const row = await prisma.adminAuditLog.findUnique({ where: { id } })
  if (!row) throw fail(404, 'Audit entry not found', 'NOT_FOUND')
  res.status(200).json({ success: true, data: rules.presentEntry(row) })
}))

module.exports = router
module.exports.listEntries = listEntries
module.exports.getFacets = getFacets
module.exports.exportCsv = exportCsv
