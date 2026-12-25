import { useEffect, useState } from 'react'
import type { BuildColumnId, View } from '../types'

type Action =
  | { action: 'invite', product: string, list: Link['list'], username: string }
  | { action: 'accept' | 'unlink', id: number }
  | { action: 'status', id: number, status: BuildColumnId }

export type Link = {
  id: number
  list: 'builds' | 'wishlist'
  product: string
  title: string
  imageUrl: string
  pieceCount: number
  status: BuildColumnId | null
  username: string
  outgoing: number
  accepted: number
}

type Data = { friends: string[], links: Link[] }
export type Controls = Data & { disabled: boolean, send: (action: Action) => void, list: Link['list'] }
export function usePartners(account: string | undefined, dirty: boolean, view: View | undefined, onRevision: (revision: number) => void) {
  const [data, setData] = useState<Data>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const list: Link['list'] = view === 'board' ? 'builds' : 'wishlist'

  useEffect(() => {
    if (!view || !account || dirty || busy) return
    const controller = new AbortController()
    let loading = false
    async function load() {
      if (loading || document.hidden) return
      loading = true
      try {
        const response = await fetch('/api/partners', {
          headers: { 'X-Account-ID': account! }, signal: controller.signal,
        })
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (!controller.signal.aborted) {
          setData(result)
          onRevision(result.revision)
        }
      } catch {
        if (!controller.signal.aborted) setError('Couldn’t load shared sets. Please refresh.')
      } finally {
        loading = false
      }
    }
    const timer = window.setInterval(load, 30000)
    void load()
    window.addEventListener('focus', load)
    return () => {
      window.clearInterval(timer)
      controller.abort()
      window.removeEventListener('focus', load)
    }
  }, [account, busy, dirty, version, view, onRevision])

  async function send(action: Action) {
    if (!account || busy || dirty) return
    setBusy(true)
    setError('')
    try {
      const result = await fetch('/api/partners', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Account-ID': account },
        body: JSON.stringify(action),
      })
      if (!result.ok) throw new Error((await result.json()).error)
      if (action.action === 'accept') {
        setData(current => current && {
          ...current,
          links: current.links.map(link => link.id === action.id ? { ...link, accepted: 1 } : link),
        })
      }
    } catch (reason) {
      setError((reason as Error).message || 'Couldn’t update shared set.')
    } finally {
      setBusy(false)
    }
  }

  const disabled = busy || dirty
  const shared = data?.links.filter(link => !link.outgoing && link.accepted) ?? []
  return {
    controls: data ? { ...data, disabled, send, list } : null,
    builds: shared.filter(link => link.list === 'builds'),
    wishlist: shared.filter(link => link.list === 'wishlist'),
    error,
    refresh: () => { setError(''); setVersion(v => v + 1) },
  }
}
