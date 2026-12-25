import { createContext, useContext, type ReactNode } from 'react'
import type { Controls, Link } from './lib/usePartners'
import type { BuildColumnId } from './types'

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

type Props = { controls: Controls | null, error: string, refresh: () => void, children: ReactNode }

export function Partners({ controls, error, refresh, children }: Props) {
  const incoming = controls?.links.filter(link => !link.outgoing && !link.accepted) ?? []
  return <PartnerContext.Provider value={controls}>
    {(error || incoming.length > 0) && <section className="panel shared-sets">
      <div className="panel-header">
        <h3>Build together</h3>
        <button className="button button-ghost" disabled={controls?.disabled}
          onClick={refresh}>Refresh</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {incoming.map(link => <div key={link.id} className="friend-row">
        <div>
          <strong>{link.title} · #{link.product}</strong>
          <p>{link.list === 'wishlist' ? 'Wishlist' : 'Build'} invitation from{' '}
            <a href={'/@' + link.username}>@{link.username}</a></p>
          <small>Joining gives you shared status controls on the board and credits you to their friends.</small>
        </div>
        <button className="button button-primary" disabled={controls?.disabled}
          onClick={() => controls?.send({ action: 'accept', id: link.id })}>Accept</button>
        <button className="button button-ghost" disabled={controls?.disabled}
          onClick={() => controls?.send({ action: 'unlink', id: link.id })}>Decline</button>
      </div>)}
    </section>}
    {children}
  </PartnerContext.Provider>
}

export function SharedCard({ link, collapsed }: { link: Link, collapsed?: boolean }) {
  const controls = useContext(PartnerContext)
  if (!controls) return null
  const { disabled, send } = controls
  const build = link.list === 'builds'
  return <article className={build ? 'set-card' + (collapsed ? ' is-collapsed' : '') : 'wishlist-card'}>
    <div className={build ? 'set-card-image' : 'wishlist-image'}>
      <img src={link.imageUrl} alt={link.title} loading="lazy" />
    </div>
    <div className={build ? 'set-card-body' : 'wishlist-body'}>
      <div className="set-card-topline">
        <span className="theme-pill">{link.pieceCount} pcs</span>
        <span className="set-number">#{link.product}</span>
      </div>
      <h3>{link.title}</h3>
      <div className="partner-link">
        <span>Shared by <a href={'/@' + link.username}>@{link.username}</a></span>
        <button className="button button-ghost" disabled={disabled}
          onClick={() => send({ action: 'unlink', id: link.id })}>Leave</button>
      </div>
      {link.status && <select aria-label={'Shared status of ' + link.title} className="build-status"
        disabled={disabled} value={link.status}
        onChange={event => send({ action: 'status', id: link.id, status: event.target.value as BuildColumnId })}>
        <option value="todo">To Do</option>
        <option value="progress">In Progress</option>
        <option value="done">Done</option>
      </select>}
    </div>
  </article>
}
