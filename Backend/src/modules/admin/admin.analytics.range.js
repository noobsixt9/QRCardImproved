/*
 * Which days the admin Platform Analytics page may ask for (GET /api/admin/analytics).
 *
 *   ?range=7|30|90                    the quick ranges: that many days ending today. Anything
 *                                     else falls back to 30, as it always has.
 *   ?from=YYYY-MM-DD&to=YYYY-MM-DD    a custom range of whole calendar days in Nepal time,
 *                                     both days included.
 *
 * When `from` or `to` is present the custom dates win and `range` is ignored; a custom range
 * needs both of them. The rules are below; a refusal is a 400 with the reason in plain words.
 */
const { z } = require('zod')
const { readRange, zoneToday, daysBetween } = require('../analytics/analytics.queries')

// Nothing was recorded before the product existed; a typo such as year 0202 stops here.
const MIN_FROM = '2020-01-01'
// A full year including a leap day.
const MAX_DAYS = 366
// Up to this many days the chart shows one point per day; longer ranges also get weeks.
const DAILY_CHART_DAYS = 92

function isRealDay(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const date = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
}

const day = (name) => z
  .string({ required_error: `Choose a ${name} date`, invalid_type_error: `Give one ${name} date` })
  .trim()
  .refine(isRealDay, `The ${name} date must be a real date written as YYYY-MM-DD`)

/** The custom range rules, for "today" at `now`. */
function customRangeSchema(now = new Date()) {
  const today = zoneToday(now)
  return z.object({ from: day('From'), to: day('To') }).superRefine(({ from, to }, ctx) => {
    const refuse = (path, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message })
    if (from > to) return refuse('from', 'The From date must be on or before the To date')
    if (to > today) return refuse('to', `The To date cannot be after today (${today} in Nepal)`)
    if (from < MIN_FROM) return refuse('from', `The From date cannot be before ${MIN_FROM}`)
    if (daysBetween(from, to) > MAX_DAYS) return refuse('to', `A custom range can cover at most ${MAX_DAYS} days`)
  })
}

/**
 * Reads the query string. Returns { ok: true, selection } where selection is
 * { range } or { from, to }, or { ok: false, message, errors } for a 400.
 */
function readSelection(query = {}, now = new Date()) {
  if (query.from === undefined && query.to === undefined) return { ok: true, selection: { range: readRange(query.range) } }
  const result = customRangeSchema(now).safeParse({ from: query.from, to: query.to })
  if (result.success) return { ok: true, selection: result.data }
  const errors = result.error.errors.map((e) => ({ field: e.path.join('.') || 'query', message: e.message }))
  return { ok: false, message: errors[0]?.message || 'Validation failed', errors }
}

/** The rules as the page needs them, to set its date inputs. */
const limits = (now = new Date()) => ({ min_from: MIN_FROM, max_to: zoneToday(now), max_days: MAX_DAYS, daily_chart_days: DAILY_CHART_DAYS })

module.exports = { MIN_FROM, MAX_DAYS, DAILY_CHART_DAYS, isRealDay, customRangeSchema, readSelection, limits }
