import { profilePath } from '../src/lib/username'
import { social } from './social'
import { isSnapshot } from '../src/lib/collection'
import { searchLegoSets } from './catalog'
import { authenticate, currentUser, json } from './auth'

async function collection(request: Request, db: D1Database, user: { id: string, username: string }) {
  const owner = 'user:' + user.id
  if (request.method === 'GET') {
    const row = await db.prepare('SELECT revision, data FROM collections WHERE owner = ?')
      .bind(owner).first<{ revision: number, data: string }>()
    return json({ user, snapshot: row
      ? { ...JSON.parse(row.data), revision: row.revision }
      : { revision: 0, builds: [], wishlist: [] } })
  }

  if (request.method !== 'PUT') return json({ error: 'Method not allowed' }, 405)
  if (request.headers.get('X-Account-ID') !== user.id) return json({ error: 'Account changed' }, 401)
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
  async fetch(request, env) {
    try {
      const { pathname: path, searchParams } = new URL(request.url)
      if (profilePath.test(path)) {
        return env.ASSETS.fetch(new Request(new URL('/', request.url), request))
      }
      if (!path.startsWith('/api/')) return env.ASSETS.fetch(request)
      if (request.method !== 'GET' &&
          request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
        return json({ error: 'Expected JSON' }, 415)
      }
      if (path === '/api/catalog' && request.method === 'GET') {
        const query = searchParams.get('q')?.trim() ?? ''
        const offset = Number(searchParams.get('offset'))
        if (query.length < 2 || query.length > 120 || !Number.isInteger(offset) ||
            offset < 0 || offset > 9988) {
          return json({ error: 'Invalid catalog search' }, 400)
        }
        try {
          const page = await searchLegoSets(query, offset)
          return Response.json(page, { headers: { 'Cache-Control': 'public, max-age=300' } })
        } catch (error) {
          console.error(error)
          return json({ error: 'Catalog unavailable' }, 502)
        }
      }
      if (['/api/register', '/api/login', '/api/logout'].includes(path)) {
        return await authenticate(request, env.DB, path)
      }
      const user = await currentUser(request, env.DB)
      if (path !== '/api/collection') return await social(request, env.DB, user)
      if (!user) return json({ error: 'Login required' }, 401)
      return await collection(request, env.DB, user)
    } catch (error) {
      console.error(error)
      return json({ error: 'Tracker unavailable' }, 500)
    }
  },
} satisfies ExportedHandler<Env>
