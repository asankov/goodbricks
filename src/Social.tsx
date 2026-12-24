import { usernamePattern } from './lib/username'
import { useEffect, useState } from 'react'
import type { BuildItem, View } from './types'
import type { Session } from './lib/useCollection'
import './Social.css'

export type SocialView = 'friends' | 'timeline' | `@${string}`
type SharedSet = { partner?: string } & Pick<BuildItem, 'productNumber' | 'title' | 'pieceCount' | 'imageUrl' | 'theme'>
type Person = { username: string, relation: 'sent' | 'received' | 'friends' | 'self' | null }
type Profile = Person & { publicSets: boolean, builds: (SharedSet & Pick<BuildItem, 'status'>)[] | null }
type Post = SharedSet & { id: number, username: string, finished: number }
type Feed = { posts: Post[], more: boolean }
type Props = {
  user: Session['user']
  view: SocialView
  builds: BuildItem[]
  navigate: (page: View | SocialView) => void
}

async function api<T>(path: string, account?: string, body?: object): Promise<T> {
  const response = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Account-ID': account ?? '' },
    body: JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Please try again.')
  return data
}

function SetDetails({ item }: { item: SharedSet }) {
  // Collections can be imported. Never load arbitrary tracking images from another account.
  const trusted = /^https:\/\/([a-z0-9-]+\.)*lego\.com\//i.test(item.imageUrl)
  return <>
    {trusted && <img loading="lazy" referrerPolicy="no-referrer" src={item.imageUrl} alt="" />}
    <div>
      <p className="set-number">{item.theme} · #{item.productNumber}</p>
      <h3>{item.title}</h3>
      <p>{item.pieceCount.toLocaleString()} pieces</p>
    </div>
  </>
}

export function Social({ user, view, builds, navigate }: Props) {
  const [profile, setProfile] = useState<Profile>()
  const [people, setPeople] = useState<Person[]>()
  const [feed, setFeed] = useState<Feed>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const path = view.startsWith('@') ? 'profiles/' + view.slice(1) : view
  const restricted = !user && !view.startsWith('@')

  useEffect(() => {
    if (restricted) return
    let active = true
    async function load() {
      try {
        const data = await api<Profile | Person[] | Feed>(path, user?.id)
        if (!active) return
        if (Array.isArray(data)) setPeople(data)
        else if ('posts' in data) setFeed(data)
        else setProfile(data)
      } catch (reason) {
        if (active) setError((reason as Error).message)
      } finally {
        if (active) setBusy(false)
      }
    }
    void load()
    return () => { active = false }
  }, [path, user, restricted, version])

  function refresh() {
    setBusy(true)
    setError('')
    setVersion(v => v + 1)
  }

  async function change(endpoint: string, body: object) {
    setBusy(true)
    setError('')
    try {
      await api(endpoint, user?.id, body)
      refresh()
    } catch (reason) {
      setError((reason as Error).message)
      setBusy(false)
    }
  }

  async function older() {
    if (!feed) return
    setBusy(true)
    setError('')
    try {
      const next = await api<Feed>('timeline?before=' + feed.posts.at(-1)?.id, user?.id)
      setFeed({ posts: [...feed.posts, ...next.posts], more: next.more })
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function controls(person: Person) {
    if (!user) return <p>Log in to send a friend request.</p>
    function action(name: string, label: string) {
      return <button className={'button ' + (['request', 'accept'].includes(name) ? 'button-primary' : 'button-ghost')}
        disabled={busy} onClick={() => change('profiles/' + person.username, { action: name })}>{label}</button>
    }
    switch (person.relation) {
      case 'self': return null
      case 'received': return <>{action('accept', 'Accept')}{action('decline', 'Decline')}</>
      case 'sent': return <>Request sent {action('cancel', 'Cancel request')}</>
      case 'friends': return action('remove', 'Remove friend')
      default: return action('request', 'Add friend')
    }
  }

  function group(title: string, relation: Person['relation']) {
    const rows = people?.filter(person => person.relation === relation)
    if (!rows?.length) return null
    return <section className="friend-group">
      <h3>{title} ({rows.length})</h3>
      {rows.map(person => <div key={person.username} className="friend-row">
        <a href={'/@' + person.username}>@{person.username}</a>
        {controls(person)}
      </div>)}
    </section>
  }

  const own = profile?.relation === 'self'
  const credits = new Map(profile?.builds?.map(item => [item.productNumber, item.partner]))
  const sets = own ? builds.map(item => ({ ...item, partner: credits.get(item.productNumber) })) : profile?.builds
  return <section className={'panel social ' + (view.startsWith('@') ? 'profile' : '')}>
    <header className="panel-header">
      <div>
        <p className="panel-kicker">{view.startsWith('@') ? 'Builder profile' : 'Community'}</p>
        <h1>{view === 'timeline' ? 'Friends’ builds' : view === 'friends' ? 'Friends' : view}</h1>
      </div>
      {!restricted && <div className="panel-actions">
        {profile && controls(profile)}
        {(!profile || error) && <button className="button button-ghost" disabled={busy} onClick={refresh}>Refresh</button>}
      </div>}
    </header>
    {restricted && <p>Log in or create an account to find friends and see their finished builds.</p>}
    {error && <p role="alert">{error}</p>}
    {!restricted && !error && !profile && !people && !feed && <p role="status">Loading…</p>}
    {people && <>
      <form className="find-builder" onSubmit={event => {
        event.preventDefault()
        const name = String(new FormData(event.currentTarget).get('name')).replace(/^@/, '').toLowerCase()
        navigate(`@${name}`)
      }}>
        <input required name="name" className="search-input" autoCapitalize="none" placeholder="@username"
          aria-label="Friend’s username" pattern={'@?' + usernamePattern} />
        <button className="button button-primary">Find builder</button>
      </form>
      {group('Friend requests', 'received')}
      {group('My friends', 'friends')}
      {group('Sent requests', 'sent')}
      {!people.length && <p>Enter a friend’s username to visit their profile and send a request.</p>}
    </>}
    {profile && <>
      {own && <div>
        <label><input type="checkbox" checked={profile.publicSets} disabled={busy}
          onChange={event => change('visibility', { publicSets: event.target.checked })} />
          Show my sets to anyone with my profile link</label>
        <p>{profile.publicSets ? 'Your sets are public.' : 'Only friends can see your sets.'} Notes stay private. Share wishlist sets by invitation.</p>
      </div>}
      {sets ? <>
        <p>{sets.length} sets · {sets.filter(item => item.status === 'done').length} completed · {sets.reduce((n, item) => n + item.pieceCount, 0).toLocaleString()} pieces</p>
        {own && <button className="button button-primary" onClick={() => navigate('board')}>Manage builds</button>}
        <div className="profile-sets">{sets.map(item =>
          <article key={item.productNumber}>
            <span className={'stage ' + item.status}>{{ todo: 'To do', progress: 'In progress', done: 'Done' }[item.status]}</span>
            {item.partner && <p>With <a href={'/@' + item.partner}>@{item.partner}</a></p>}
            <SetDetails item={item} />
          </article>)}</div>
      </> : <p>Only friends can see this builder’s sets.</p>}
    </>}
    {feed && <>
      {!feed.posts.length && <div>
        <p>When friends move a set to Done, it’ll appear here.</p>
        <button className="button button-primary" onClick={() => navigate('friends')}>Find friends</button>
      </div>}
      {feed.posts.map(post => <article key={post.id} className="post">
        <p><a href={'/@' + post.username}>@{post.username}</a> finished a build
          {post.partner && <> with <a href={'/@' + post.partner}>@{post.partner}</a></>}</p>
        <time dateTime={new Date(post.finished * 1000).toISOString()}>
          {new Date(post.finished * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
        </time>
        <SetDetails item={post} />
      </article>)}
      {feed.more && <button className="button button-primary" disabled={busy} onClick={older}>Older builds</button>}
    </>}
  </section>
}
