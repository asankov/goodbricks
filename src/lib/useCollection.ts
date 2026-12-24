import { useEffect, useState } from 'react'
import { isCollection, isSnapshot, mergeCollections, type Snapshot } from './collection'

const endpoint = '/api/collection'
const guestKey = 'lego-tracker.v1'

export interface Session {
  user: { id: string, username: string } | null
  snapshot: Snapshot
}

export function guestSession(): Session {
  const raw = localStorage.getItem(guestKey)
  const data = raw ? JSON.parse(raw) : { builds: [], wishlist: [] }
  if (!isCollection(data)) throw new Error('Invalid local collection')
  return { user: null, snapshot: { ...data, revision: 0 } }
}

export async function loadCollection(signal?: AbortSignal): Promise<Session> {
  const response = await fetch(endpoint, { signal })
  if (response.status === 401) return guestSession()
  if (!response.ok) throw new Error('Could not load your account.')
  const session = await response.json()
  if (!session.user?.id || !isSnapshot(session.snapshot)) throw new Error('Invalid collection')
  return session
}

async function saveCollection(snapshot: Snapshot, accountId: string) {
  const response = await fetch(endpoint, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Account-ID': accountId },
    body: JSON.stringify(snapshot),
  })
  if (response.status === 409) return 'conflict'
  if (response.status === 413) return 'too-large'
  if (response.status === 401) return 'expired'
  if (!response.ok || (await response.json()).revision !== snapshot.revision + 1) {
    throw new Error('Save failed')
  }
  return 'saved'
}

export async function authenticate(action: 'login' | 'register' | 'logout', form?: FormData) {
  const response = await fetch('/api/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: form?.get('username'), password: form?.get('password') }),
  })
  if (!response.ok) throw new Error((await response.json()).error || 'Login failed.')
  if (action === 'logout') return guestSession()

  const { accountId } = await response.json()
  const session = await loadCollection()
  if (!session.user || session.user.id !== accountId) {
    throw new Error('Could not confirm your session. Check your cookies and log in again.')
  }
  const raw = localStorage.getItem(guestKey)
  if (raw && form?.has('import')) {
    const guest = guestSession().snapshot
    const merged = mergeCollections(session.snapshot, guest, form.get('duplicates') === 'guest')
    const result = await saveCollection(merged, session.user.id)
    if (result !== 'saved') {
      throw new Error('Could not import your sets. They are still on this device. Log in again to retry.')
    }
    session.snapshot = { ...merged, revision: merged.revision + 1 }
    // Never discard another tab's changes or clear data before D1 acknowledges it.
    if (localStorage.getItem(guestKey) === raw) localStorage.removeItem(guestKey)
  }
  return session
}

export function useCollection({ user, snapshot }: Session) {
  const [remoteRevision, setRemoteRevision] = useState(snapshot.revision)
  const [saved, setSaved] = useState(snapshot)
  const [builds, setBuilds] = useState(snapshot.builds)
  const [wishlist, setWishlist] = useState(snapshot.wishlist)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<'conflict' | 'too-large' | 'failed' | 'expired' | null>(null)
  const dirty = saved.builds !== builds || saved.wishlist !== wishlist

  // Partner status changes advance the owner's revision. Never replace local edits.
  useEffect(() => {
    if (!user || dirty || saving || error || remoteRevision <= saved.revision) return
    const controller = new AbortController()
    loadCollection(controller.signal).then(latest => {
      if (controller.signal.aborted) return
      if (latest.user?.id !== user.id) return setError('expired')
      setSaved(latest.snapshot)
      setBuilds(latest.snapshot.builds)
      setWishlist(latest.snapshot.wishlist)
    }).catch(() => {
      if (!controller.signal.aborted) setError('failed')
    })
    return () => controller.abort()
  }, [dirty, saving, error, remoteRevision, saved.revision, user])

  useEffect(() => {
    if (!dirty) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  useEffect(() => {
    if (!dirty || saving || error) return
    if (!user) {
      try {
        localStorage.setItem(guestKey, JSON.stringify({ builds, wishlist }))
        queueMicrotask(() => setSaved({ builds, wishlist, revision: 0 }))
      } catch {
        queueMicrotask(() => setError('failed'))
      }
      return
    }

    // Debounce typing and serialize writes against the last confirmed revision.
    const timer = window.setTimeout(async () => {
      setSaving(true)
      try {
        const result = await saveCollection({ builds, wishlist, revision: saved.revision }, user.id)
        if (result === 'saved') {
          setSaved({ builds, wishlist, revision: saved.revision + 1 })
        } else {
          setError(result)
        }
      } catch {
        setError('failed')
      } finally {
        setSaving(false)
      }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [builds, wishlist, saved, dirty, saving, error, user])

  return { builds, wishlist, setRemoteRevision, setBuilds, setWishlist, dirty, error, retry: () => setError(null) }
}
