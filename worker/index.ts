import { isSnapshot } from '../src/lib/collection'

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function collection(request: Request, db: D1Database, owner: string) {
  if (request.method === 'GET') {
    const row = await db.prepare('SELECT revision, data FROM collections WHERE owner = ?')
      .bind(owner).first<{ revision: number, data: string }>()
    return json(row
      ? { ...JSON.parse(row.data), revision: row.revision }
      : { revision: 0, builds: [], wishlist: [] })
  }

  if (request.method !== 'PUT') return json({ error: 'Method not allowed' }, 405)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return json({ error: 'Expected JSON' }, 415)
  }
  // Leave room for D1 row overhead.
  const limit = 1_900_000
  if (Number(request.headers.get('content-length')) > limit) return json({ error: 'Collection too large' }, 413)
  const body = await request.json().catch(() => null)
  if (!isSnapshot(body)) return json({ error: 'Invalid collection' }, 400)
  const { builds, wishlist, revision } = body
  const data = JSON.stringify({ builds, wishlist })
  if (new TextEncoder().encode(data).length > limit) return json({ error: 'Collection too large' }, 413)

  // Both creation and replacement must compare revisions atomically.
  const result = revision === 0
    ? await db.prepare('INSERT INTO collections (owner, revision, data) VALUES (?, 1, ?) ON CONFLICT DO NOTHING')
        .bind(owner, data).run()
    : await db.prepare('UPDATE collections SET data = ?, revision = revision + 1 WHERE owner = ? AND revision = ?')
        .bind(data, owner, revision).run()
  if (!result.meta.changes) return json({ error: 'Collection has changed' }, 409)
  return json({ revision: revision + 1 })
}

export default {
  async fetch(request, env, ctx) {
    try {
      const identity = await ctx.access?.getIdentity()
      const owner = identity?.email?.trim().toLowerCase()
      if (!owner) return json({ error: 'Cloudflare Access login required' }, 403)
      const path = new URL(request.url).pathname
      if (path === '/api/collection') return await collection(request, env.DB, owner)
      if (path.startsWith('/api/')) return json({ error: 'Not found' }, 404)
      return env.ASSETS.fetch(request)
    } catch (error) {
      console.error(error)
      return json({ error: 'Tracker unavailable' }, 500)
    }
  },
} satisfies ExportedHandler<Env>
