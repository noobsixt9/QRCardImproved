function requireUser(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required',
    })
  }
  next()
}

requireUser.accessRule = Object.freeze({ kind: 'account' })

module.exports = requireUser
