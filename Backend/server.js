require('dotenv').config()

const app = require('./src/app')
const { startNotificationJob } = require('./src/modules/notifications/notification.job')
const { startPaymentReconciliation } = require('./src/modules/payments/payment.reconcile')

const PORT = process.env.PORT || 5000

app.listen(PORT, () => {
  console.log(`QRCard API running on http://localhost:${PORT}`)
  // Follow-up reminders and daily visit summaries: hourly, and once shortly after start.
  startNotificationJob()
  startPaymentReconciliation()
  // With plan limits enforced: one warning line per limit or switch no plan sets. Never stops the server.
  require('./src/modules/plans/plan.readiness').logSelfCheck()
})
