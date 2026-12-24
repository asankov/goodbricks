import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { BuildColumnId, View } from './types'

type Link = {
  id: number
  list: 'builds' | 'wishlist'
  product: string
  title: string
  status: BuildColumnId | null
  username: string
  outgoing: number
  accepted: number
}

type Data = { friends: string[], links: Link[] }
type Controls = Data & { disabled: boolean, send: (action: object) => void, list: Link['list'] }
const PartnerContext = createContext<Controls | null>(null)

export function PartnerPicker({ product }: { product: string }) {
  const context = useContext(PartnerContext)
  if (!context) return null
  const { friends, links, disabled, send, list } = context
  const link = links.find(entry => entry.outgoing && entry.list === list && entry.product === product)
  if (link) return <div className="partner-link">
    <span>{link.accepted ? 'Building with' : 'Invited'} <a href={'/@' + link.username}>@{link.username}</a></span>
    <button className="button button-ghost" disabled={disabled}
      onClick={() => send({ action: 'unlink', id: link.id })}>{link.accepted ? 'Unlink' : 'Cancel invite'}</button>
  </div>
  if (!friends.length) return <a href="/#friends">Find a friend to build with</a>
  return <label className="notes-field">
    Build together
    <select value="" disabled={disabled} onChange={event => send({
      action: 'invite', product, list, username: event.target.value,
    })}>
      <option value="" disabled>Invite a friend…</option>
      {friends.map(name => <option key={name} value={name}>@{name}</option>)}
    </select>
    {list === 'wishlist' && <small>Your friend will see this set. Notes stay private.</small>}
  </label>
}

type Props = { onRevision: (revision: number) => void, account?: string, dirty: boolean, view: View, children: ReactNode }

export function Partners({ onRevision, account, dirty, view, children }: Props) {
  const [data, setData] = useState<Data>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const list = view === 'board' ? 'builds' : 'wishlist'

  useEffect(() => {
    if (!account || dirty || busy) return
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

  async function send(action: object) {
    if (!account || busy || dirty) return
    setBusy(true)
    setError('')
    try {
      const result = await fetch('/api/partners', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Account-ID': account },
        body: JSON.stringify(action),
      })
      if (!result.ok) throw new Error((await result.json()).error)
    } catch (reason) {
      setError((reason as Error).message || 'Couldn’t update shared set.')
    } finally {
      setBusy(false)
    }
  }

  const disabled = busy || dirty
  const incoming = data?.links.filter(link => !link.outgoing && (!link.accepted || link.list === list)) ?? []
  return <PartnerContext.Provider value={data ? { ...data, disabled, send, list } : null}>
    {(error || incoming.length > 0) && <section className="panel shared-sets">
      <div className="panel-header">
        <h3>Build together</h3>
        <button className="button button-ghost" disabled={disabled}
          onClick={() => { setError(''); setVersion(v => v + 1) }}>Refresh</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {incoming.map(link => <div key={link.id} className="friend-row">
        <div>
          <strong>{link.title} · #{link.product}</strong>
          <p>{link.list === 'wishlist' ? 'Wishlist' : 'Build'} {link.accepted ? 'with' : 'invitation from'}{' '}
            <a href={'/@' + link.username}>@{link.username}</a></p>
          {!link.accepted && <small>Joining gives you shared status controls on the board and credits you to their friends.</small>}
        </div>
        {!link.accepted ? <button className="button button-primary" disabled={disabled}
          onClick={() => send({ action: 'accept', id: link.id })}>Accept</button>
          : link.status && <select aria-label={'Shared status of ' + link.title} className="build-status"
            disabled={disabled} value={link.status}
            onChange={event => send({ action: 'status', id: link.id, status: event.target.value })}>
            <option value="todo">To Do</option>
            <option value="progress">In Progress</option>
            <option value="done">Done</option>
          </select>}
        <button className="button button-ghost" disabled={disabled}
          onClick={() => send({ action: 'unlink', id: link.id })}>{link.accepted ? 'Leave' : 'Decline'}</button>
      </div>)}
    </section>}
    {children}
  </PartnerContext.Provider>
}
