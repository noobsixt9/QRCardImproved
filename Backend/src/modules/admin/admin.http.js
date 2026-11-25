/* Small helpers shared by the admin routers in this folder (users, credit, verification, teams). */

/** An error the routes answer with `{ success: false, message, code? }` and this status. */
function fail(status, message, code) {
  const err = new Error(message)
  err.status = status
  if (code) err.adminCode = code
  return err
}

/** Wraps an async route: a refusal made with fail() is answered here, anything else goes to the error handler. */
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (err) {
    if (err.adminCode && err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.adminCode })
    next(err)
  }
}

/**
 * Validates `req[source]` with a zod schema. Like middleware/validate.js, but the 400's
 * `message` is the first problem in plain words (the admin dialogs show it as it is); the
 * full list is still in `errors`.
 */
function validated(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {})
    if (!result.success) {
      const errors = result.error.errors.map((e) => ({ field: e.path.join('.') || source, message: e.message, ...(e.params?.reason ? { reason: e.params.reason } : {}) }))
      return res.status(400).json({ success: false, message: errors[0]?.message || 'Validation failed', errors })
    }
    req[source] = result.data
    next()
  }
}

module.exports = { fail, handle, validated }
