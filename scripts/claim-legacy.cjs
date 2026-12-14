const { Client } = require('pg')

async function claim(email) {
  const client = new Client({ connectionTimeoutMillis: 2_000 })
  await client.connect()
  try {
    await client.query('BEGIN')
    const { rows: [organization] } = await client.query(
      'SELECT id, name FROM organizations WHERE legacy_import FOR UPDATE',
    )
    if (!organization) throw new Error('There is no existing inventory to claim.')
    const { rows: [user] } = await client.query('SELECT id FROM users WHERE email = $1', [email])
    if (!user) throw new Error('Create an account with that email first.')
    const { rows: members } = await client.query(
      'SELECT user_id, role FROM organization_members WHERE organization_id = $1',
      [organization.id],
    )
    if (!members.length) {
      await client.query(
        "INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, 'admin')",
        [organization.id, user.id],
      )
    } else if (!members.some((member) => member.user_id === user.id && member.role === 'admin')) {
      throw new Error('The existing inventory already has an admin. Ask an admin for an invitation.')
    }
    await client.query('COMMIT')
    console.log(`"${organization.name}" is available to ${email}.`)
  } finally {
    await client.end()
  }
}

const email = process.argv[2]?.trim().toLowerCase()
if (!email || process.argv.length !== 3) {
  console.error('Usage: npm run db:claim -- owner@example.com')
  process.exitCode = 1
} else {
  claim(email).catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
