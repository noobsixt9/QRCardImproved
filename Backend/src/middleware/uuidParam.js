const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * For router.param(): an id in the address that is not a UUID cannot be anyone's record, so it
 * is answered exactly like a record that does not exist (404), before any handler or query runs.
 *
 *   router.param('id', uuidParam('Link not found'))
 */
function uuidParam(message = 'Not found') {
  return function uuidParamGuard(_req, res, next, value) {
    if (typeof value === 'string' && UUID.test(value)) return next()
    return res.status(404).json({ success: false, message })
  }
}

module.exports = uuidParam
