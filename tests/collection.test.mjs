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
  for (const migration of ['0001_collections', '0002_accounts', '0003_social', '0004_partners']) {
    const sql = await readFile('migrations/' + migration + '.sql', 'utf8')
    await db.batch(sql.split(/;(?=\n+(?:CREATE|ALTER|INSERT|--|$))/).filter(s => s.trim()).map(s => db.prepare(s)))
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

async function api(path, body, status = 200) {
  const response = await mf.dispatchFetch('http://localhost/api/' + path, {
    method: body ? 'POST' : 'GET', headers: { ...headers, cookie, 'X-Account-ID': account },
    body: body && JSON.stringify(body),
  })
  const data = await response.json()
  assert.equal(response.status, status, JSON.stringify(data))
  return data
}

test('friendship permissions, profile privacy and completion history', async () => {
  await auth('register', 'alice')
  await request({ ...empty, builds: [built], wishlist: [wish] })
  await api('profiles/alice', { action: 'request' }, 400)
  await api('profiles/second', { action: 'request' })
  await api('profiles/second', { action: 'accept' }, 409)
  await api('profiles/second', { action: 'cancel' })
  assert.deepEqual(await api('friends'), [])
  await api('profiles/second', { action: 'request' })
  await auth('login', 'second')
  assert.deepEqual(await api('friends'), [{ username: 'alice', relation: 'received' }])
  assert.equal((await api('profiles/alice')).builds, null)
  assert.deepEqual((await api('timeline')).posts, [])
  await api('profiles/alice', { action: 'request' }, 409)
  await api('profiles/alice', { action: 'decline' })
  assert.deepEqual(await api('friends'), [])
  await api('profiles/alice', { action: 'request' })
  await auth('login', 'alice')
  await api('profiles/second', { action: 'accept' })
  await auth('login', 'second')
  const profile = await api('profiles/ALICE')
  assert.equal(profile.builds[0].title, 'Castle')
  assert.ok(!JSON.stringify(profile).includes('Gift') && !('wishlist' in profile))
  const feed = await api('timeline')
  assert.equal(feed.posts[0].username, 'alice')
  assert.ok(!JSON.stringify(feed).includes('Gift'))
  await auth('login', 'alice')
  await request({ ...empty, revision: 1, builds: [{ ...built, notes: 'edited' }] })
  await auth('login', 'second')
  assert.deepEqual(await api('timeline'), feed)
  await auth('login', 'alice')
  await request({ ...empty, revision: 2, builds: [{ ...built, status: 'progress' }] })
  await api('visibility', { publicSets: true })
  await auth('login', 'second')
  assert.deepEqual((await api('timeline')).posts, [])
  await auth('login', 'alice')
  const builds = Array.from({ length: 22 }, (_, i) => ({ ...built, id: String(i), productNumber: String(i) }))
  await request({ ...empty, revision: 3, builds })
  await auth('login', 'second')
  const page = await api('timeline')
  assert.equal(page.more, true)
  assert.equal(page.posts.length, 20)
  const tail = await api('timeline?before=' + page.posts.at(-1).id)
  assert.equal(tail.more, false)
  assert.equal(tail.posts.length, 2)
  assert.equal(new Set([...page.posts, ...tail.posts].map(post => post.id)).size, 22)
  await api('profiles/alice', { action: 'remove' })
  assert.deepEqual((await api('timeline')).posts, [])
  assert.deepEqual(await api('friends'), [])
  await auth('logout')
  account = ''
  assert.equal((await api('profiles/alice')).builds.length, 22)
  await api('timeline', undefined, 401)
})

test('linked wishes become shared builds with limited partner access', async () => {
  await auth('register', 'host')
  await request({ ...empty, wishlist: [wish, { ...wish, id: '2', productNumber: '456', title: 'Secret' }] })
  const invite = { action: 'invite', username: 'second', list: 'wishlist', product: '123' }
  await api('partners', invite, 409)
  await api('profiles/second', { action: 'request' })
  await auth('login', 'second')
  await api('profiles/host', { action: 'accept' })
  await auth('login', 'host')
  await api('partners', { ...invite, product: 'missing' }, 409)
  await api('partners', invite)
  const { links: [link] } = await api('partners')
  const id = link.id
  await api('partners', { action: 'accept', id }, 409)
  await auth('login', 'second')
  const inbox = await api('partners')
  assert.equal(inbox.links[0].title, 'Castle')
  assert.doesNotMatch(JSON.stringify(inbox), /Secret|Gift/)
  const finish = { action: 'status', status: 'done', id }
  await api('partners', finish, 409)
  await api('partners', { action: 'accept', id })
  const accepted = (await api('partners')).links
  assert.deepEqual(accepted, [{
    id, accepted: 1, outgoing: 0, username: 'host', list: 'wishlist', status: null,
    product: '123', title: item.title, imageUrl: item.imageUrl, pieceCount: item.pieceCount,
  }])
  await api('partners', finish, 409)
  await auth('login', 'host')
  await request({ ...empty, revision: 1, builds: [{ ...built, status: 'todo' }] })
  await auth('login', 'second')
  assert.deepEqual((await api('partners')).links, [{ ...accepted[0], list: 'builds', status: 'todo' }])
  await api('partners', finish)
  assert.equal((await api('partners')).links[0].status, 'done')
  assert.equal((await api('timeline')).posts[0].partner, 'second')
  assert.equal((await api('profiles/host')).builds[0].partner, 'second')
  await auth('login', 'host')
  const snapshot = await request()
  assert.equal(snapshot.revision, 3)
  assert.equal(snapshot.builds[0].status, 'done')
  assert.equal(snapshot.builds[0].notes, item.notes)
  assert.equal((await api('partners')).revision, 3)
  await api('partners', { action: 'unlink', id })
  assert.deepEqual((await api('partners')).links, [])
  const boardInvite = { ...invite, list: 'builds' }
  await api('partners', boardInvite)
  await api('partners', boardInvite, 409)
  await request({ ...empty, revision: 3 })
  assert.deepEqual((await api('partners')).links, [])
  await request({ ...empty, revision: 4, builds: [built] })
  await api('partners', boardInvite)
  await api('profiles/second', { action: 'remove' })
  assert.deepEqual((await api('partners')).links, [])
})

test('dotted usernames support registration, login and friend requests', async () => {
  for (const username of ['a..sankova', '.sankova', 'sankova.']) {
    await auth('register', username, undefined, 400)
  }
  await auth('register', 'a.sankova')
  await auth('register', 'v.sankova')
  await api('profiles/a.sankova', { action: 'request' })
  await auth('login', 'A.Sankova')
  assert.equal((await api('profiles/v.sankova')).relation, 'received')
})
