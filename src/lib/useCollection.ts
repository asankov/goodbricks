import { useEffect, useState } from 'react'
import { isCollection, isSnapshot, type Collection, type Snapshot } from './collection'

const endpoint = '/api/collection'

export async function loadCollection(signal: AbortSignal): Promise<Snapshot> {
  const response = await fetch(endpoint, { signal })
  if (!response.ok) throw new Error('Load failed')
  const snapshot = await response.json()
  if (!isSnapshot(snapshot)) throw new Error('Invalid collection')
  return snapshot
}

function readLegacyCollection() {
  const raw = localStorage.getItem('lego-tracker.v1')
  if (!raw) return null
  try {
    const data = JSON.parse(raw)
    if (isCollection(data) && (data.builds.length || data.wishlist.length)) return data
  } catch {
    // Preserve the original value for recovery.
  }
  return null
}

async function saveCollection(snapshot: Snapshot) {
  const response = await fetch(endpoint, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  })
  if (response.status === 409) return 'conflict'
  if (response.status === 413) return 'too-large'
  if (!response.ok || (await response.json()).revision !== snapshot.revision + 1) {
    throw new Error('Save failed')
  }
  return 'saved'
}

export function useCollection(initial: Snapshot) {
  const [saved, setSaved] = useState(initial)
  const [builds, setBuilds] = useState(initial.builds)
  const [wishlist, setWishlist] = useState(initial.wishlist)
  const [legacy, setLegacy] = useState<Collection | null>(() =>
    initial.revision === 0 ? readLegacyCollection() : null,
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<'conflict' | 'too-large' | 'failed' | null>(null)
  const dirty = saved.builds !== builds || saved.wishlist !== wishlist

  useEffect(() => {
    if (!dirty) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Debounce typing and wait for each revision before sending newer edits.
  useEffect(() => {
    if (!dirty || saving || error) return
    const timer = window.setTimeout(async () => {
      setSaving(true)
      try {
        const result = await saveCollection({ builds, wishlist, revision: saved.revision })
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
  }, [builds, wishlist, saved, dirty, saving, error])

  function importLegacy() {
    if (!legacy || dirty || saved.revision !== 0) return
    setBuilds(legacy.builds)
    setWishlist(legacy.wishlist)
    setLegacy(null)
  }

  return {
    builds, wishlist, setBuilds, setWishlist, dirty, error,
    retry: () => setError(null),
    importLegacy: legacy && !dirty && saved.revision === 0 ? importLegacy : null,
  }
}
