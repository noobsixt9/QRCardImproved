require('dotenv').config()

const app = require('./src/app')
const prisma = require('./src/config/db')
const { startNotificationJob } = require('./src/modules/notifications/notification.job')
const { startPaymentReconciliation } = require('./src/modules/payments/payment.reconcile')

const PORT = process.env.PORT || 5000

const server = app.listen(PORT, () => {
  console.log(`QRCard API running on http://localhost:${PORT}`)
  // Follow-up reminders and daily visit summaries: hourly, and once shortly after start.
  startNotificationJob()
  startPaymentReconciliation()
  // With plan limits enforced: one warning line per limit or switch no plan sets. Never stops the server.
  require('./src/modules/plans/plan.readiness').logSelfCheck()
})

// A host (Render, Railway, Docker, Kubernetes) stops a container by sending SIGTERM, then kills
// it after a grace period. Draining here means in-flight requests finish, no new ones are taken,
// and the database pool is closed cleanly, instead of the process being cut off mid-request on
// every deploy. The forced exit is a safety net for a connection that never drains.
let shuttingDown = false
async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`${signal} received: draining and shutting down`)
  const forced = setTimeout(() => {
    console.error('Shutdown timed out; exiting now')
    process.exit(1)
  }, 10000)
  forced.unref()
  server.close(async () => {
    try {
      await prisma.$disconnect()
    } catch (err) {
      console.error('Error disconnecting the database:', err)
    }
    clearTimeout(forced)
    console.log('HTTP server closed and database disconnected')
    process.exit(0)
  })
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

// A rejected promise nobody handled is a bug, but it must not silently take the API down: log it
// (for the monitoring to pick up) and keep serving.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason)
})
// An uncaught exception leaves the process in an undefined state. Log it and drain: the host
// restarts a clean one, which is safer than serving further requests from a corrupt process.
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err)
  shutdown('uncaughtException')
})
