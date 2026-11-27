const { PrismaClient } = require('@prisma/client')

// Interactive transactions (prisma.$transaction(async (tx) => …)) run several queries on one
// connection. Against a remote database each query carries real network latency, so the default
// 5-second transaction limit is too tight — a multi-query transaction such as sign-up confirm
// would run past it and fail with P2028. These give it room without hiding a genuinely stuck one.
//   maxWait  how long a transaction may wait for a free connection before starting
//   timeout  how long the whole transaction may run once started
const prisma = new PrismaClient({
  transactionOptions: {
    maxWait: 15000,
    timeout: 30000,
  },
})

module.exports = prisma
