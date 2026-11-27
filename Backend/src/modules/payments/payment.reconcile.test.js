const test = require('node:test')
const assert = require('node:assert/strict')
const { runOnce, startPaymentReconciliation } = require('./payment.reconcile')

test('reconciliation checks only eligible open attempts and keeps going after one provider failure', async () => {
  const seen = []
  const db = { payment: { findMany: async (query) => {
    assert.equal(query.where.status, 'INITIATED')
    assert.equal(query.where.created_at.lte.toISOString(), '2026-11-26T09:58:00.000Z')
    assert.equal(query.take, 25)
    return [{ id: 'first', reference: 'one' }, { id: 'second', reference: 'two' }]
  } } }
  const result = await runOnce({
    db,
    now: new Date('2026-11-26T10:00:00.000Z'),
    recheck: async (reference) => {
      seen.push(reference)
      if (reference === 'one') throw new Error('provider unavailable')
    },
  })
  assert.deepEqual(seen, ['one', 'two'])
  assert.deepEqual(result, { checked: 1, failed: 1 })
})

test('test processes do not start a payment timer', () => {
  assert.equal(startPaymentReconciliation(), false)
})
