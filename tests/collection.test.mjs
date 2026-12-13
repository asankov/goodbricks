import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, test } from 'node:test'
import { build } from 'esbuild'
import { Miniflare } from 'miniflare'

const bundle = await build({
  entryPoints: ['worker/index.ts'], bundle: true, write: false, format: 'esm',
})
function runtime(email) {
  const config = {
    name: 'tracker-test',
    compatibilityDate: '2026-11-04',
    manifest: {
      mainModule: 'index.js',
      modules: { 'index.js': { type: 'esm', contents: bundle.outputFiles[0].text } },
    },
    env: { DB: { type: 'd1', id: 'tracker' } },
    access: email ? { dev: { aud: 'test', identity: { email } } } : undefined,
  }
  return new Miniflare({ workers: [{ config }] })
}

const mf = runtime('test@example.invalid')
const anonymous = runtime()
after(() => Promise.all([mf.dispose(), anonymous.dispose()]))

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
  const response = await mf.dispatchFetch(url, body === undefined ? {} : {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const data = await response.json()
  assert.equal(response.status, status, JSON.stringify(data))
  assert.equal(response.headers.get('cache-control'), 'no-store')
  return data
}

test('forged headers cannot read or replace a collection', async () => {
  for (const method of ['GET', 'PUT']) {
    const response = await anonymous.dispatchFetch(url, {
      method, headers: { 'cf-access-authenticated-user-email': 'test@example.invalid' },
    })
    assert.equal(response.status, 403)
    await response.text()
  }
})

test('collections are private and every replacement checks the last saved revision', async () => {
  const db = await mf.getD1Database('DB')
  await db.prepare(await readFile('migrations/0001_collections.sql', 'utf8')).run()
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
