// The returned middleware is named and carries `accessRule`, so the route table
// (utils/routeTable.js) and the access policy check can see which roles a route lets in.
function requireRole(...roles) {
  const requireRoleGuard = (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authorization token required',
      })
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden',
      })
    }

    next()
  }
  requireRoleGuard.accessRule = Object.freeze({ kind: 'role', roles: Object.freeze([...roles]) })
  return requireRoleGuard
}

module.exports = requireRole
