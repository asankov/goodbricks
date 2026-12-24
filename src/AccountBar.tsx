import { usernamePattern } from './lib/username'
import { useRef, useState, type FormEvent } from 'react'
import { authenticate, type Session } from './lib/useCollection'

interface Props {
  user: Session['user']
  hasSets: boolean
  dirty: boolean
  onChange: (session: Session) => void
}

export function AccountBar({ user, hasSets, dirty, onChange }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [signup, setSignup] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [includeGuest, setIncludeGuest] = useState(true)

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    if (busy || dirty) return
    const form = event && new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const session = await authenticate(user ? 'logout' : signup ? 'register' : 'login', form)
      onChange(session)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="account-bar">
      <strong>Goodbricks</strong>
      <span>{user ? <a href={'/@' + user.username}>@{user.username}</a> : 'Saved on this device'}</span>
      {user ? (
        <>
          {error && <span role="alert">{error}</span>}
          <button className="button button-ghost" disabled={dirty || busy} onClick={() => submit()}>
            Log out
          </button>
        </>
      ) : (
        <>
          <button className="button button-ghost" disabled={dirty}
            onClick={() => { setSignup(false); dialog.current?.showModal() }}>Log in</button>
          <button className="button button-primary" disabled={dirty}
            onClick={() => { setSignup(true); dialog.current?.showModal() }}>Create account</button>
          <dialog ref={dialog} className="account-dialog" aria-labelledby="account-title"
            onCancel={event => { if (busy) event.preventDefault() }}>
            <form onSubmit={submit}>
              <div className="dialog-header">
                <h2 id="account-title">{signup ? 'Create account' : 'Log in'}</h2>
                <button type="button" className="dialog-close" disabled={busy}
                  onClick={() => dialog.current?.close()} aria-label="Close">×</button>
              </div>
              <p>Friends can see your build board and finished sets. Notes stay private. Share wishlist sets by invitation.</p>
              <label className="notes-field">
                Username
                <input className="search-input" name="username" required autoComplete="username"
                  pattern={usernamePattern} maxLength={32} autoCapitalize="none" />
                {signup && <small>3–32 letters, numbers, underscores or hyphens. Single dots are allowed between characters.</small>}
              </label>
              <label className="notes-field">
                Password
                <input className="search-input" type="password" name="password" required
                  minLength={12} maxLength={128} autoComplete={signup ? 'new-password' : 'current-password'} />
                {signup && <small>12–128 characters. Keep it safe, there’s no password reset yet.</small>}
              </label>
              {hasSets && (
                <label>
                  <input type="checkbox" name="import" checked={includeGuest}
                    onChange={event => setIncludeGuest(event.target.checked)} />
                  {' '}Move this device’s guest sets into my account
                </label>
              )}
              {hasSets && includeGuest && !signup && (
                <label className="notes-field">
                  If a set is already in the same list
                  <select name="duplicates">
                    <option value="account">Keep the account version and notes</option>
                    <option value="guest">Use this device’s version and notes</option>
                  </select>
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <button className="button button-primary" disabled={busy}>
                {busy ? 'Please wait…' : signup ? 'Create account' : 'Log in'}
              </button>
              <button className="button button-ghost" type="button" disabled={busy}
                onClick={() => { setSignup(!signup); setError('') }}>
                {signup ? 'Already registered? Log in' : 'Create an account'}
              </button>
            </form>
          </dialog>
        </>
      )}
    </div>
  )
}
