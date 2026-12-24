import { profileApiPath } from '../src/lib/username'
import { partners } from './partners'
import { json } from './auth'
import type { BuildItem } from '../src/types'

type User = { id: string, username: string }

const relationships = `SELECT CASE WHEN sender = ?1 THEN recipient ELSE sender END AS other,
  CASE WHEN accepted THEN 'friends' WHEN sender = ?1 THEN 'sent' ELSE 'received' END AS relation
  FROM friendships WHERE sender = ?1 OR recipient = ?1`

export async function social(request: Request, db: D1Database, user: User | null) {
  const { pathname, searchParams } = new URL(request.url)
  const profile = pathname.match(profileApiPath)
  const read = request.method === 'GET'
  const account = request.headers.get('X-Account-ID')
  if (account !== null && account !== (user?.id ?? '')) return json({ error: 'Account changed. Reload.' }, 401)
  if (read && profile) {
    const row = await db.prepare(`WITH links AS (${relationships})
      SELECT username, public_sets, CASE WHEN users.id = ?1 THEN 'self' ELSE relation END AS relation,
        CASE WHEN public_sets OR users.id = ?1 OR relation = 'friends' THEN data END AS data
      FROM users LEFT JOIN links ON other = users.id
      LEFT JOIN collections ON owner = 'user:' || users.id WHERE username = ?2`)
      .bind(user?.id ?? null, profile[1].toLowerCase())
      .first<{ username: string, public_sets: number, relation: string | null, data: string | null }>()
    if (!row) return json({ error: 'Builder not found.' }, 404)
    const visible = row.public_sets || row.relation === 'self' || row.relation === 'friends'
    const builds: BuildItem[] = row.data ? JSON.parse(row.data).builds : []
    const credits = new Map<string, string>()
    if (visible && builds.length && (row.relation === 'friends' || row.relation === 'self')) {
      const { results } = await db.prepare(`SELECT product, guest.username AS partner FROM partners p
        JOIN users host ON host.id = p.host JOIN users guest ON guest.id = p.guest
        WHERE host.username = ? AND p.list = 'builds' AND p.accepted`)
        .bind(row.username).all<{ product: string, partner: string }>()
      for (const entry of results) credits.set(entry.product, entry.partner)
    }
    return json({
      username: row.username, relation: row.relation, publicSets: !!row.public_sets,
      builds: visible ? builds.map(({ productNumber, title, theme, pieceCount, imageUrl, status }) =>
        ({ productNumber, title, theme, pieceCount, imageUrl, status, partner: credits.get(productNumber) })) : null,
    })
  }
  if (!user) return json({ error: 'Log in to continue.' }, 401)
  if (pathname === '/api/partners') return partners(request, db, user.id)
  if (read && pathname === '/api/friends') {
    const { results } = await db.prepare(`WITH links AS (${relationships})
      SELECT username, relation FROM links JOIN users ON users.id = other ORDER BY username`)
      .bind(user.id).all()
    return json(results)
  }
  if (read && pathname === '/api/timeline') {
    const before = Number(searchParams.get('before') ?? Number.MAX_SAFE_INTEGER)
    if (!Number.isSafeInteger(before) || before < 1) return json({ error: 'Invalid cursor' }, 400)
    const { results } = await db.prepare(`WITH links AS (${relationships})
      SELECT c.id, u.username, c.product AS productNumber, title, theme, pieces AS pieceCount,
        image AS imageUrl, finished, partner.username AS partner
      FROM links JOIN users u ON u.id = other JOIN completions c ON c.user_id = u.id
      LEFT JOIN partners p ON p.host = u.id AND p.list = 'builds' AND p.product = c.product AND p.accepted
      LEFT JOIN users partner ON partner.id = p.guest
      WHERE relation = 'friends' AND c.id < ?2 ORDER BY c.id DESC LIMIT 21`)
      .bind(user.id, before).all()
    return json({ posts: results.slice(0, 20), more: results.length > 20 })
  }
  if (request.method !== 'POST') return json({ error: 'Not found' }, 404)
  if (!account) return json({ error: 'Account changed. Reload.' }, 401)
  const body = await request.json<{ action?: string, publicSets?: boolean }>().catch(() => null)
  if (pathname === '/api/visibility' && typeof body?.publicSets === 'boolean') {
    await db.prepare('UPDATE users SET public_sets = ? WHERE id = ?').bind(+body.publicSets, user.id).run()
    return json({ ok: true })
  }
  if (!profile) return json({ error: 'Not found' }, 404)
  const target = await db.prepare('SELECT id FROM users WHERE username = ?')
    .bind(profile[1].toLowerCase()).first<{ id: string }>()
  if (!target || target.id === user.id) return json({ error: 'Invalid builder.' }, 400)
  const statements = new Map([
    ['request', 'INSERT INTO friendships(sender, recipient) VALUES (?1, ?2) ON CONFLICT DO NOTHING'],
    ['accept', 'UPDATE friendships SET accepted = 1 WHERE recipient = ?1 AND sender = ?2 AND accepted = 0'],
    ['decline', 'DELETE FROM friendships WHERE recipient = ?1 AND sender = ?2 AND accepted = 0'],
    ['cancel', 'DELETE FROM friendships WHERE sender = ?1 AND recipient = ?2 AND accepted = 0'],
    ['remove', `DELETE FROM friendships WHERE accepted = 1 AND
      ((sender = ?1 AND recipient = ?2) OR (sender = ?2 AND recipient = ?1))`],
  ])
  const sql = statements.get(body?.action ?? '')
  if (!sql) return json({ error: 'Invalid action.' }, 400)
  const result = await db.prepare(sql).bind(user.id, target.id).run()
  return result.meta.changes ? json({ ok: true }) : json({ error: 'Friendship changed. Refresh to see updates.' }, 409)
}
