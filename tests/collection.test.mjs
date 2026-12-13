import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { build } from 'esbuild'
import { Miniflare } from 'miniflare'

const bundle = await build({
  entryPoints: ['worker/index.ts'], bundle: true, external: ['node:*'], write: false, format: 'esm',
})
function runtime() {
  const config = {
    name: 'tracker-test',
    compatibilityDate: '2026-11-04',
    manifest: {
      mainModule: 'index.js',
      modules: { 'index.js': { type: 'esm', contents: bundle.outputFiles[0].text } },
    },
    env: { DB: { type: 'd1', id: 'tracker' } },
    compatibilityFlags: ['nodejs_compat'],
  }
  return new Miniflare({ workers: [{ config }] })
}

const mf = runtime()
let cookie, account
const headers = { 'Content-Type': 'application/json' }
async function auth(path, username, password = 'a test password', status = 200) {
  const response = await mf.dispatchFetch('http://localhost/api/' + path, {
    method: 'POST', headers: { ...headers, cookie: cookie || '' },
    body: JSON.stringify({ username, password }),
  })
  assert.equal(response.status, status, await response.text())
  if (status !== 200) return
  const value = response.headers.get('set-cookie')
  assert.match(value, /HttpOnly; Secure; SameSite=Lax/)
  cookie = value.split(';')[0]
  if (path !== 'logout') {
    const data = await (await mf.dispatchFetch(url, { headers: { cookie } })).json()
    account = data.user.id
    assert.equal(data.user.username, username.toLowerCase())
  }
}
before(async () => {
  const db = await mf.getD1Database('DB')
  for (const migration of ['0001_collections', '0002_accounts']) {
    const sql = await readFile('migrations/' + migration + '.sql', 'utf8')
    await db.batch(sql.split(';').filter(s => s.trim()).map(s => db.prepare(s)))
  }
  await auth('register', 'Builder')
})
after(() => mf.dispose())

const url = 'http://localhost/api/collection'
const empty = { builds: [], wishlist: [], revision: 0 }
const item = {
  id: '1', productNumber: '123', title: 'Castle', summary: '', theme: 'City',
  imageUrl: 'https://example.com/image', secondaryImageUrl: '', launchYear: '2025',
  pieceCount: 123, ageLabel: '8+', notes: 'Gift 🎁', addedAt: new Date().toISOString(),
}
const wish = { ...item, priority: 'next-up' }
const built = { ...item, updatedAt: item.addedAt, status: 'done' }

async function request(body, status = 200) {
  const response = await mf.dispatchFetch(url, body === undefined ? { headers: { cookie } } : {
    method: 'PUT', headers: { ...headers, cookie, 'X-Account-ID': account }, body: JSON.stringify(body),
  })
  const data = await response.json()
  assert.equal(response.status, status, JSON.stringify(data))
  assert.equal(response.headers.get('cache-control'), 'no-store')
  return data.snapshot ?? data
}

test('forged headers cannot read or replace a collection', async () => {
  for (const method of ['GET', 'PUT']) {
    const response = await mf.dispatchFetch(url, {
      method, headers: { ...headers, 'cf-access-authenticated-user-email': 'test@example.invalid' },
    })
    assert.equal(response.status, 401)
    await response.text()
  }
})

test('collections are private and every replacement checks the last saved revision', async () => {
  const db = await mf.getD1Database('DB')
  await db.prepare('INSERT INTO collections VALUES (?, ?, ?)')
    .bind('someone@example.invalid', 9, JSON.stringify({ builds: [built], wishlist: [] })).run()
  assert.deepEqual(await request(), empty)
  const first = { ...empty, wishlist: [wish] }
  assert.deepEqual(await request(first), { revision: 1 })
  await request(empty, 409)
  assert.deepEqual(await request(), { ...first, revision: 1 })

  const moved = { revision: 1, builds: [built], wishlist: [] }
  assert.deepEqual(await request(moved), { revision: 2 })
  await request({ ...empty, revision: 1 }, 409)
  assert.deepEqual(await request(), { ...moved, revision: 2 })
  await request({ ...empty, revision: 2 })
  assert.deepEqual(await request(), { ...empty, revision: 3 })
  assert.equal((await db.prepare('SELECT revision FROM collections WHERE owner = ?')
    .bind('someone@example.invalid').first()).revision, 9)
})

test('invalid collections are rejected before writing', async () => {
  for (const body of [
    {}, { ...empty, revision: -1 }, { ...empty, builds: [wish] },
    { ...empty, wishlist: [wish, wish] }, { ...empty, wishlist: [{ ...wish, notes: 1 }] },
  ]) await request(body, 400)
})

test('login, logout, session revocation and account isolation', async () => {
  const original = cookie
  const originalId = account
  await auth('logout')
  assert.equal((await mf.dispatchFetch(url, { headers: { cookie: original } })).status, 401)
  await auth('login', 'builder', 'wrong password', 401)
  await auth('register', 'BUILDER', undefined, 409)
  await auth('register', 'second')
  assert.deepEqual(await request(), empty)
  const stale = await mf.dispatchFetch(url, {
    method: 'PUT', headers: { ...headers, cookie, 'X-Account-ID': originalId },
    body: JSON.stringify(empty),
  })
  assert.equal(stale.status, 401)
  await auth('login', 'builder')
  assert.equal(account, originalId)
  assert.equal((await request()).revision, 3)
})

test('cross-origin simple form submissions are rejected', async () => {
  const response = await mf.dispatchFetch('http://localhost/api/logout', { method: 'POST' })
  assert.equal(response.status, 415)
})

test('public catalog search rejects malformed queries before fetching', async () => {
  for (const query of ['q=a', 'q=castle&offset=-1', 'q=castle&offset=0.1']) {
    const response = await mf.dispatchFetch('http://localhost/api/catalog?' + query)
    assert.equal(response.status, 400)
  }
})
