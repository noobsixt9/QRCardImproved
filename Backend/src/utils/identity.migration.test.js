/*
 * prisma/normalize-identities.js: what it would change, decided by its pure plan(). No database.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { plan } = require('../../prisma/normalize-identities')

const pick = (changes, table, field) => changes.filter((c) => c.table === table && c.field === field).map((c) => [c.id, c.to])

test('lower-cases names and addresses that collide with nothing', () => {
  const result = plan({
    users: [
      { id: 'u1', username: 'Aarav', email: 'Aarav@Example.com' },
      { id: 'u2', username: 'sita', email: 'sita@example.com' },
      { id: 'u3', username: 'PhoneOnly', email: null },
    ],
    members: [{ id: 'm1', team_id: 't1', user_id: 'u1', email: 'Aarav@Example.com', card_slug: 'Aarav' }, { id: 'm2', team_id: 't1', user_id: null, email: 'New@Example.com', card_slug: 'new_person' }],
    pending: [{ id: 'p1', email: 'Wait@Example.com', username: 'Waiting' }, { id: 'p2', email: null, username: 'byphone' }],
    codes: [{ id: 'o1', email: 'Aarav@Example.com' }],
    cards: [{ id: 'c1', user_id: 'u1', username: 'Aarav' }, { id: 'c2', user_id: 'u1', username: 'Other Label' }, { id: 'c3', user_id: 'u2', username: 'sita' }],
  })
  assert.deepEqual(pick(result.changes, 'User', 'username'), [['u1', 'aarav'], ['u3', 'phoneonly']])
  assert.deepEqual(pick(result.changes, 'User', 'email'), [['u1', 'aarav@example.com']])
  assert.deepEqual(pick(result.changes, 'TeamMember', 'email'), [['m1', 'aarav@example.com'], ['m2', 'new@example.com']])
  assert.deepEqual(pick(result.changes, 'TeamMember', 'card_slug'), [['m1', 'aarav']])
  assert.deepEqual(pick(result.changes, 'SignupVerification', 'email'), [['p1', 'wait@example.com']])
  assert.deepEqual(pick(result.changes, 'SignupVerification', 'username'), [['p1', 'waiting']])
  assert.deepEqual(pick(result.changes, 'OTP', 'email'), [['o1', 'aarav@example.com']])
  assert.deepEqual(pick(result.changes, 'UserCard', 'username'), [['c1', 'aarav']])
  assert.deepEqual(result.collisions, [])
  assert.deepEqual(result.unusable, [])
})

test('running it again on its own result changes nothing', () => {
  const rows = {
    users: [{ id: 'u1', username: 'Aarav', email: 'Aarav@Example.com' }],
    members: [{ id: 'm1', team_id: 't1', user_id: 'u1', email: 'Aarav@Example.com', card_slug: 'Aarav' }],
    pending: [], codes: [], cards: [{ id: 'c1', user_id: 'u1', username: 'Aarav' }],
  }
  const tables = { User: 'users', TeamMember: 'members', UserCard: 'cards' }
  for (const c of plan(rows).changes) rows[tables[c.table]].find((row) => row.id === c.id)[c.field] = c.to
  assert.deepEqual(plan(rows).changes, [])
})

test('two accounts that would become one are BOTH left alone and reported', () => {
  const result = plan({
    users: [
      { id: 'a1', username: 'Admin', email: 'one@example.com' },
      { id: 'a2', username: 'admin', email: 'two@example.com' },
      { id: 'e1', username: 'ram', email: 'Ram.Thapa@gmail.com' },
      { id: 'e2', username: 'ram2', email: 'ramthapa+x@googlemail.com' },
      { id: 'e3', username: 'Hari', email: 'Hari@Example.com' },
      { id: 'e4', username: 'hari2', email: 'hari@example.com' },
      { id: 'ok', username: 'Fine', email: 'Fine@Example.com' },
    ],
  })
  assert.deepEqual(pick(result.changes, 'User', 'username'), [['e3', 'hari'], ['ok', 'fine']], 'neither Admin nor admin is renamed')
  assert.deepEqual(pick(result.changes, 'User', 'email'), [['ok', 'fine@example.com']], 'no address in a shared mailbox is touched')
  assert.deepEqual(result.collisions.map((c) => [c.kind, c.key, c.rows.map((r) => r.id)]), [
    ['username', 'admin', ['a1', 'a2']],
    ['email', 'ramthapa@gmail.com', ['e1', 'e2']],
    ['email', 'hari@example.com', ['e3', 'e4']],
  ])
})

test('a name that is a team\'s card address for someone else, and values the rules refuse, are left alone', () => {
  const result = plan({
    users: [{ id: 'u1', username: 'Nabin', email: 'nabin@example.com' }, { id: 'u2', username: 'odd', email: 'O\'Brien@Example.com' }, { id: 'u3', username: 'ok_name', email: 'ñ@example.com' }],
    members: [
      { id: 'm1', team_id: 't1', user_id: null, email: 'someone@example.com', card_slug: 'nabin' },
      { id: 'm2', team_id: 't1', user_id: null, email: 'Dup@Example.com', card_slug: 'dup_one' },
      { id: 'm3', team_id: 't1', user_id: null, email: 'dup@example.com', card_slug: 'dup_two' },
      { id: 'm4', team_id: 't2', user_id: null, email: 'dup@example.com', card_slug: 'Shared' },
      { id: 'm5', team_id: 't3', user_id: null, email: 'x@example.com', card_slug: 'shared' },
    ],
  })
  assert.deepEqual(pick(result.changes, 'User', 'username'), [])
  assert.deepEqual(result.unusable.map((u) => [u.id, u.field]), [['u2', 'email'], ['u3', 'email']])
  assert.deepEqual(pick(result.changes, 'User', 'email'), [])
  assert.deepEqual(pick(result.changes, 'TeamMember', 'email'), [], 'the two invitations of one team that would become the same are both kept')
  assert.deepEqual(pick(result.changes, 'TeamMember', 'card_slug'), [])
  assert.deepEqual(result.collisions.map((c) => c.kind).sort(), ['card-address', 'team-member-email', 'username-vs-card-address'])
})
