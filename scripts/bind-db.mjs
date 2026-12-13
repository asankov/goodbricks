import { readFileSync, writeFileSync } from 'node:fs'

const databaseId = process.argv[2]
if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(databaseId)) {
  throw new Error('Invalid D1 ID from Terraform')
}

// Only the disposable runner checkout receives the production database ID.
const path = 'wrangler.jsonc'
const config = JSON.parse(readFileSync(path, 'utf8'))
const binding = config.d1_databases.find(entry => entry.binding === 'DB')
binding.database_id = databaseId
writeFileSync(path, JSON.stringify(config, null, 2) + '\n')
