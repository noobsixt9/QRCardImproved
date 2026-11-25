/*
 * The Audit Log page's rules, with no database in them: the filter the page may send, the
 * Prisma `where` it becomes, how a line is presented and the CSV export's columns.
 */
const { z } = require('zod')
const { uuidSchema } = require('../../utils/uuid')

const isUuid = (value) => uuidSchema.safeParse(value).success
const { csvLine, nepalTime } = require('./admin.orders.rules')

const EXPORT_MAX_ROWS = 10000
const NEPAL_OFFSET = '+05:45'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates are written YYYY-MM-DD').refine((value) => !Number.isNaN(new Date(`${value}T00:00:00${NEPAL_OFFSET}`).getTime()), 'That is not a real date')
const word = (max) => z.string().trim().min(1).max(max)

const filterShape = {
  // An admin's id, or part of their address.
  actor: word(254).optional(),
  action: word(60).regex(/^[A-Za-z0-9_]+$/, 'An action is letters, digits and underscores').optional(),
  target_type: word(30).regex(/^[A-Za-z0-9_]+$/, 'A target type is letters, digits and underscores').optional(),
  target_id: word(80).optional(),
  from: day.optional(),
  to: day.optional(),
  q: word(100).optional(),
}
const filterSchema = z.object(filterShape).strict()
  .refine((value) => !value.from || !value.to || value.from <= value.to, { message: 'The start date is after the end date', path: ['from'] })
const listQuerySchema = z.object({
  ...filterShape,
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}).strict()
  .refine((value) => !value.from || !value.to || value.from <= value.to, { message: 'The start date is after the end date', path: ['from'] })

const contains = (value) => ({ contains: value, mode: 'insensitive' })

/** The Prisma `where` for a filter that has been through filterSchema. Days are Nepal days. */
function auditWhere(filters = {}) {
  const and = []
  if (filters.actor) and.push(isUuid(filters.actor) ? { actor_id: filters.actor } : { actor_email: contains(filters.actor) })
  if (filters.action) and.push({ action: filters.action.toUpperCase() })
  if (filters.target_type) and.push({ target_type: filters.target_type.toUpperCase() })
  if (filters.target_id) and.push({ target_id: filters.target_id })
  if (filters.from || filters.to) {
    const range = {}
    if (filters.from) range.gte = new Date(`${filters.from}T00:00:00.000${NEPAL_OFFSET}`)
    if (filters.to) range.lt = new Date(new Date(`${filters.to}T00:00:00.000${NEPAL_OFFSET}`).getTime() + 24 * 60 * 60 * 1000)
    and.push({ created_at: range })
  }
  if (filters.q) {
    const q = filters.q
    and.push({
      OR: [
        { summary: contains(q) },
        { actor_email: contains(q) },
        { action: contains(q.replace(/\s+/g, '_')) },
        { target_id: contains(q) },
        { ip: contains(q) },
      ],
    })
  }
  return and.length ? { AND: and } : {}
}

const ENTRY_KEYS = ['id', 'at', 'actor_id', 'actor_email', 'action', 'target_type', 'target_id', 'summary', 'ip', 'user_agent', 'detail']

/** One line as the page gets it. The list leaves `detail` out (withDetail false). */
function presentEntry(row, { withDetail = true } = {}) {
  return {
    id: row.id,
    at: row.created_at,
    actor_id: row.actor_id || null,
    actor_email: row.actor_email || null,
    action: row.action,
    target_type: row.target_type || null,
    target_id: row.target_id || null,
    summary: row.summary,
    ip: row.ip || null,
    user_agent: row.user_agent || null,
    ...(withDetail ? { detail: row.detail && typeof row.detail === 'object' ? row.detail : null } : { has_detail: Boolean(row.detail) }),
  }
}

const CSV_COLUMNS = ['Time (Nepal)', 'Admin', 'Admin ID', 'Action', 'Target Type', 'Target ID', 'Summary', 'IP Address', 'Browser', 'Detail']

function csvRow(row) {
  let detail = ''
  try { detail = row.detail ? JSON.stringify(row.detail) : '' } catch { detail = '' }
  return [
    nepalTime(row.created_at), row.actor_email || '', row.actor_id || '', row.action, row.target_type || '', row.target_id || '',
    row.summary, row.ip || '', row.user_agent || '', detail,
  ]
}

module.exports = { EXPORT_MAX_ROWS, filterSchema, listQuerySchema, auditWhere, presentEntry, ENTRY_KEYS, CSV_COLUMNS, csvRow, csvLine, nepalTime }
