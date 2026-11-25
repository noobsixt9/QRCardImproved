function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source])

    if (!result.success) {
      const errors = result.error.errors.map((e) => ({
        field: e.path.join('.') || source,
        message: e.message,
        // Which rule refused it, where the field has reason codes (utils/identityFields.js).
        ...(e.params?.reason ? { reason: e.params.reason } : {}),
      }))

      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors,
      })
    }

    req[source] = result.data
    next()
  }
}

module.exports = validate
