/**
 * Creates (or resets) the admin account with email/password login.
 * Usage: node prisma/create-admin.js
 *
 * Reads ADMIN_EMAIL and ADMIN_PASSWORD from .env, or falls back to defaults.
 */

require('dotenv').config()
const { PrismaClient } = require('@prisma/client')
const bcrypt = require('bcrypt')

const prisma = new PrismaClient()

async function main() {
  const password = process.env.ADMIN_PASSWORD || 'Admin@123456'
  // Stored like every other account: lower case (src/utils/identity.js). This script is the one
  // place a reserved name such as "admin" is given out, so only the shape is checked here.
  const identity = require('../src/utils/identity')
  const parsedEmail = identity.normalizeEmail(process.env.ADMIN_EMAIL || 'admin@qrcard.com')
  const parsedName = identity.normalizeUsername(process.env.ADMIN_USERNAME || 'admin')
  if (!parsedEmail.ok) throw new Error(`ADMIN_EMAIL: ${parsedEmail.message}`)
  if (!parsedName.ok) throw new Error(`ADMIN_USERNAME: ${parsedName.message}`)
  const email = parsedEmail.email
  const username = parsedName.username

  const password_hash = await bcrypt.hash(password, 12)

  const admin = await prisma.user.upsert({
    where: { username },
    update: {
      email,
      email_key: identity.emailIdentityKey(email),
      password_hash,
      role:        'ADMIN',
      is_active:   true,
      is_verified: true,
    },
    create: {
      email,
      email_key: identity.emailIdentityKey(email),
      username,
      password_hash,
      role:        'ADMIN',
      is_active:   true,
      is_verified: true,
    },
  })

  console.log('✅ Admin account ready')
  console.log(`   Email   : ${admin.email}`)
  console.log(`   Username: ${admin.username}`)
  console.log(`   Role    : ${admin.role}`)
  console.log(`   Active  : ${admin.is_active}`)
  console.log('')
  console.log('Login at: http://localhost:5173/admin')
}

main()
  .catch((err) => {
    console.error('❌ Failed: ', err.message)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
