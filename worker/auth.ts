import { validUsername } from '../src/lib/username'
import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'

const cookieName = '__Host-goodbricks'
const lifetime = 60 * 60 * 24 * 30

export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

function sessionHash(request: Request) {
  const token = request.headers.get('Cookie')?.split(';')
    .map(part => part.trim()).find(part => part.startsWith(cookieName + '='))
  return token ? digest(token.slice(cookieName.length + 1)) : null
}

function sessionResponse(token: string, accountId?: string) {
  const response = json({ ok: true, accountId })
  response.headers.set('Set-Cookie',
    `${cookieName}=${token}; Path=/; Max-Age=${token ? lifetime : 0}; HttpOnly; Secure; SameSite=Lax`)
  return response
}

export async function currentUser(request: Request, db: D1Database) {
  const hash = sessionHash(request)
  if (!hash) return null
  return db.prepare(`SELECT users.id, username FROM sessions JOIN users ON user_id = users.id
    WHERE token_hash = ? AND expires > unixepoch()`).bind(hash)
    .first<{ id: string, username: string }>()
}

async function allowAttempt(db: D1Database, ip: string, username: string) {
  const keys = [digest('ip:' + ip), digest('name:' + username)]
  const increment = db.prepare(`INSERT INTO auth_attempts VALUES (?, unixepoch() + 300, 1)
    ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1 RETURNING attempts`)
  const results = await db.batch<{ attempts: number }>([
    db.prepare('DELETE FROM auth_attempts WHERE expires <= unixepoch()'),
    db.prepare('DELETE FROM sessions WHERE expires <= unixepoch()'),
    ...keys.map(key => increment.bind(key)),
  ])
  return results[2].results[0].attempts <= 30 && results[3].results[0].attempts <= 10
}

export async function authenticate(request: Request, db: D1Database, path: string) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const previous = sessionHash(request)
  if (path === '/api/logout') {
    if (previous) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(previous).run()
    return sessionResponse('')
  }

  if (Number(request.headers.get('content-length')) > 4096) return json({ error: 'Request too large' }, 413)
  const body = await request.json<{ username?: string, password?: string }>().catch(() => null)
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
  const password = body?.password
  if (!validUsername.test(username) || typeof password !== 'string' ||
      password.length < 12 || password.length > 128) {
    return json({ error: 'Use a valid username and a password of 12–128 characters.' }, 400)
  }
  if (!await allowAttempt(db, request.headers.get('CF-Connecting-IP') || 'local', username)) {
    return json({ error: 'Too many attempts. Try again in five minutes.' }, 429)
  }

  const register = path === '/api/register'
  const user = register ? null : await db.prepare('SELECT * FROM users WHERE username = ?')
    .bind(username).first<{ id: string, salt: string, password_hash: string }>()
  const salt = user?.salt ?? randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 32, { N: 16384, r: 8, p: 5 })
  const id = user?.id ?? crypto.randomUUID()
  if (register) {
    const result = await db.prepare(`INSERT INTO users (id, username, salt, password_hash)
      VALUES (?, ?, ?, ?) ON CONFLICT(username) DO NOTHING`)
      .bind(id, username, salt, hash.toString('hex')).run()
    if (!result.meta.changes) return json({ error: 'That username is taken.' }, 409)
  } else if (!user || !timingSafeEqual(hash, Buffer.from(user.password_hash, 'hex'))) {
    return json({ error: 'Incorrect username or password.' }, 401)
  }

  const token = randomBytes(32).toString('hex')
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(previous),
    db.prepare('INSERT INTO sessions VALUES (?, ?, unixepoch() + ?)').bind(digest(token), id, lifetime),
  ])
  return sessionResponse(token, id)
}
