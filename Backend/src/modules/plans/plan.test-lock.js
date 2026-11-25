/*
 * For the integration tests that add and remove rows of the Plan table.
 *
 * `node --test` runs test files side by side, and plan.integration.test.js counts the plans in
 * the database (it must end with exactly the plans it found). A second file creating throwaway
 * plans at the same moment would make that count wrong. Each such file therefore holds one
 * database-wide advisory lock for as long as it runs, so they take turns.
 *
 * The lock lives in a transaction on its own connection: it is released when the returned
 * function is called, when `holdMs` runs out, and by the database itself if the process dies.
 */
const LOCK_ID = 7270011

/** Waits for the turn. Resolves a function that gives the turn up (safe to call twice). */
async function takePlansTurn(prisma, { waitMs = 120000, holdMs = 180000 } = {}) {
  let letGo
  const until = new Promise((resolve) => { letGo = resolve })
  let taken
  let refused
  const ready = new Promise((resolve, reject) => { taken = resolve; refused = reject })
  const held = prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_ID}::bigint)`
    taken()
    await until
  }, { maxWait: waitMs, timeout: holdMs }).catch((err) => { refused(err) })
  await ready
  return async () => { letGo(); await held }
}

module.exports = { takePlansTurn }
