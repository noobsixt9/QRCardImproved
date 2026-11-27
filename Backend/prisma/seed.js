const { PrismaClient } = require('@prisma/client')
const bcrypt = require('bcrypt')
const identity = require('../src/utils/identity')

const prisma = new PrismaClient()

// The first admin of a new installation, with email + password sign-in. Override with
// ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_USERNAME in .env. (prisma/create-admin.js does the same.)
async function main() {
  const parsedEmail = identity.normalizeEmail(process.env.ADMIN_EMAIL || 'admin@qrcard.com')
  if (!parsedEmail.ok) throw new Error(`ADMIN_EMAIL: ${parsedEmail.message}`)
  const parsedName = identity.normalizeUsername(process.env.ADMIN_USERNAME || 'admin')
  if (!parsedName.ok) throw new Error(`ADMIN_USERNAME: ${parsedName.message}`)

  const email = parsedEmail.email
  const username = parsedName.username
  const password = process.env.ADMIN_PASSWORD || 'Admin@123456'
  const password_hash = await bcrypt.hash(password, 12)

  const admin = await prisma.user.upsert({
    where: { username },
    update: {
      email,
      email_key: identity.emailIdentityKey(email),
      password_hash,
      role: 'ADMIN',
      is_active: true,
      is_verified: true,
    },
    create: {
      email,
      email_key: identity.emailIdentityKey(email),
      username,
      password_hash,
      role: 'ADMIN',
      is_active: true,
      is_verified: true,
      profile: {
        create: {
          full_name: 'QRCard Admin',
          job_title: 'Administrator',
          company: 'QRCard Nepal',
        },
      },
    },
    include: { profile: true },
  })

  console.log('Seeded admin user:', admin.email, '(email + password sign-in)')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
