import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'

const bundle = await build({
  entryPoints: ['src/lib/useCollection.ts'], bundle: true, write: false,
  format: 'esm', define: { 'process.env.NODE_ENV': '"production"' },
})
const { authenticate, guestSession } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)

const item = {
  id: 'guest', productNumber: '123', title: 'Castle', summary: '', theme: 'City',
  imageUrl: '', secondaryImageUrl: '', launchYear: '2025', pieceCount: 123,
  ageLabel: '8+', notes: 'Guest', addedAt: new Date().toISOString(), priority: 'next-up',
}
const guest = { builds: [], wishlist: [item, { ...item, id: '2', productNumber: '456' }] }
const snapshot = { revision: 3, builds: [], wishlist: [{ ...item, id: 'cloud', notes: 'Cloud' }] }

function setup(t, status = 200) {
  let raw = JSON.stringify(guest)
  const storage = {
    getItem: () => raw,
    removeItem: () => { raw = null },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  t.after(() => { delete globalThis.localStorage })
  const form = new FormData()
  form.set('import', 'on')
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === '/api/login') return Response.json({ accountId: 'account' })
    if (options.method === 'PUT') {
      assert.equal(options.headers['X-Account-ID'], 'account')
      assert.equal(JSON.parse(options.body).revision, 3)
      assert.ok(raw)
      return Response.json({ revision: 4 }, { status })
    }
    return Response.json({ user: { id: 'account' }, snapshot })
  })
  return form
}

for (const choice of ['account', 'guest']) {
  test('merge keeps the selected ' + choice + ' notes and unique sets', async t => {
    const form = setup(t)
    form.set('duplicates', choice)
    const result = await authenticate('login', form)
    assert.equal(result.snapshot.revision, 4)
    assert.deepEqual(result.snapshot.wishlist.map(i => i.notes),
      [choice === 'guest' ? 'Guest' : 'Cloud', 'Guest'])
    assert.equal(guestSession().snapshot.wishlist.length, 0)
  })
}

test('failed import preserves guest data', async t => {
  const form = setup(t, 409)
  await assert.rejects(authenticate('login', form), /Could not import/)
  assert.deepEqual(guestSession().snapshot, { ...guest, revision: 0 })
})
