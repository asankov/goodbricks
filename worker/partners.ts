import { json } from './auth'

const friends = `SELECT u.username, u.id FROM friendships f
  JOIN users u ON u.id = CASE WHEN f.sender = ?1 THEN f.recipient ELSE f.sender END
  WHERE f.accepted AND (f.sender = ?1 OR f.recipient = ?1)`

export async function partners(request: Request, db: D1Database, userId: string) {
  if (request.method === 'GET') {
    const [people, links, collection] = await db.batch<Record<string, unknown>>([
      db.prepare(`SELECT username FROM (${friends}) ORDER BY username`).bind(userId),
      db.prepare(`SELECT p.id, p.list, p.product, p.accepted, p.host = ?1 AS outgoing,
          u.username, item.value ->> '$.title' AS title,
          item.value ->> '$.imageUrl' AS imageUrl, item.value ->> '$.pieceCount' AS pieceCount,
          CASE WHEN p.list = 'builds' THEN item.value ->> '$.status' END AS status
        FROM partners p JOIN users u ON u.id = CASE WHEN p.host = ?1 THEN p.guest ELSE p.host END
        JOIN collections c ON c.owner = 'user:' || p.host
        JOIN json_each(c.data, '$.' || p.list) item ON item.value ->> '$.productNumber' = p.product
        WHERE p.host = ?1 OR p.guest = ?1 ORDER BY p.id DESC`).bind(userId),
      db.prepare("SELECT revision FROM collections WHERE owner = 'user:' || ?").bind(userId),
    ])
    return json({ revision: collection.results[0]?.revision ?? 0, friends: people.results.map(row => row.username), links: links.results })
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  if (request.headers.get('X-Account-ID') !== userId) return json({ error: 'Account changed. Reload.' }, 401)
  const body = await request.json<Record<string, unknown>>().catch(() => null)
  const { action, username, list, product, id, status } = body ?? {}
  let statement: D1PreparedStatement
  if (action === 'invite' && typeof username === 'string' && typeof product === 'string'
      && (list === 'wishlist' || list === 'builds')) {
    statement = db.prepare(`INSERT INTO partners(host, guest, list, product)
      SELECT ?1, id, ?3, ?4 FROM (${friends}) WHERE username = ?2 AND EXISTS (
        SELECT 1 FROM collections c, json_each(c.data, '$.' || ?3) item
        WHERE c.owner = 'user:' || ?1 AND item.value ->> '$.productNumber' = ?4
      ) ON CONFLICT DO NOTHING`).bind(userId, username, list, product)
  } else if (typeof id !== 'number' || !Number.isSafeInteger(id)) {
    return json({ error: 'Invalid invitation.' }, 400)
  } else if (action === 'accept') {
    statement = db.prepare('UPDATE partners SET accepted = 1 WHERE id = ? AND guest = ? AND accepted = 0')
      .bind(id, userId)
  } else if (action === 'unlink') {
    statement = db.prepare('DELETE FROM partners WHERE id = ?1 AND (host = ?2 OR guest = ?2)').bind(id, userId)
  } else if (action === 'status' && typeof status === 'string' && ['todo', 'progress', 'done'].includes(status)) {
    // Derive the array index from the current snapshot inside the authorized write.
    statement = db.prepare(`UPDATE collections AS c SET revision = c.revision + 1,
      data = json_set(c.data, '$.builds[' || item.key || '].status', ?3,
        '$.builds[' || item.key || '].updatedAt', ?4)
      FROM partners p JOIN collections source ON source.owner = 'user:' || p.host
      JOIN json_each(source.data, '$.builds') item ON item.value ->> '$.productNumber' = p.product
      WHERE c.owner = source.owner AND p.id = ?1 AND p.guest = ?2 AND p.accepted AND p.list = 'builds'`)
      .bind(id, userId, status, new Date().toISOString())
  } else {
    return json({ error: 'Invalid action.' }, 400)
  }
  const result = await statement.run()
  return result.meta.changes ? json({ ok: true }) : json({ error: 'Set or friendship changed. Refresh and try again.' }, 409)
}
