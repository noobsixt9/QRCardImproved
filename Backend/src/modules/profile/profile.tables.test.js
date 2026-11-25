// Run with: node --test src/modules/profile/profile.tables.test.js
// Table QR codes: the `tables` key of a Business profile's `business` JSON.
const test = require('node:test')
const assert = require('node:assert/strict')
const { updateProfileSchema, draftProfileSchema } = require('./profile.schema')
const { publicBusiness } = require('./profile.bizinfo')

const parse = (tables, schema = updateProfileSchema) => schema.safeParse({ business: { tables } })

test('tables are kept as { id, label }, trimmed, in order', () => {
  const result = parse([{ id: 't1', label: ' Table 1 ' }, { id: 'roof-2', label: 'Rooftop 2' }, { id: 'a_B9', label: 'टेबल ३' }])
  assert.equal(result.success, true)
  assert.deepEqual(result.data.business.tables, [{ id: 't1', label: 'Table 1' }, { id: 'roof-2', label: 'Rooftop 2' }, { id: 'a_B9', label: 'टेबल ३' }])
  assert.equal(parse([{ id: 't1', label: 'Table 1' }], draftProfileSchema).success, true, 'the list goes through the draft like the rest of the business details')
})

test('no tables: the key is not stored at all', () => {
  for (const tables of [[], null, undefined]) {
    const result = parse(tables)
    assert.equal(result.success, true)
    assert.equal('tables' in result.data.business, false)
  }
})

test('limits: 60 tables, a label of 20 characters, ids that are safe in an address, no repeats, no extra keys', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}`, label: `Table ${i + 1}` }))
  assert.equal(parse(many(60)).success, true)
  assert.equal(parse(many(61)).success, false)
  assert.equal(parse([{ id: 't1', label: 'x'.repeat(20) }]).success, true)
  assert.equal(parse([{ id: 't1', label: 'x'.repeat(21) }]).success, false)
  assert.equal(parse([{ id: 't1', label: '   ' }]).success, false)
  for (const id of ['', 't 1', 't/1', 't?1', '<b>', 'x'.repeat(25)]) assert.equal(parse([{ id, label: 'Table' }]).success, false, id)
  assert.equal(parse([{ id: 't1', label: 'A' }, { id: 't1', label: 'B' }]).success, false)
  assert.equal(parse([{ id: 't1', label: 'A', seats: 4 }]).success, false)
  assert.equal(parse('Table 1').success, false)
})

test('the published list is part of the public business details, so the profile can check a scanned table', () => {
  const stored = parse([{ id: 't4', label: 'Table 4' }]).data.business
  assert.deepEqual(publicBusiness(stored).tables, [{ id: 't4', label: 'Table 4' }])
})
