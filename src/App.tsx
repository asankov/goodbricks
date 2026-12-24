import {
  startTransition,
  useEffect,
  useRef,
  useState,
  type UIEvent,
} from 'react'
import './App.css'
import { searchLegoSets } from './lib/legoApi'
import type {
  BuildColumnId,
  BuildItem,
  LegoCatalogItem,
  View,
  WishlistItem,
  WishlistPriority,
} from './types'

import { Partners, PartnerPicker } from './Partners'
import { Social, type SocialView } from './Social'
import { AccountBar } from './AccountBar'
import { guestSession, loadCollection, useCollection, type Session } from './lib/useCollection'

const BOARD_CARD_MODE_KEY = 'lego-tracker.board-card-mode'

type BoardCardMode = 'expanded' | 'collapsed'

const BOARD_COLUMNS: Array<{
  id: BuildColumnId
  title: string
  description: string
}> = [
  {
    id: 'todo',
    title: 'To Do',
    description: 'Fresh sets waiting for their first brick.',
  },
  {
    id: 'progress',
    title: 'In Progress',
    description: 'Builds currently taking over the table.',
  },
  {
    id: 'done',
    title: 'Done',
    description: 'Completed builds ready for display duty.',
  },
]

const WISHLIST_PRIORITY_LABELS: Record<WishlistPriority, string> = {
  dreaming: 'Dreaming',
  'next-up': 'Next Up',
  'must-have': 'Must Have',
}

function App() {
  const [initial, setInitial] = useState<Session | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    loadCollection(controller.signal).then(setInitial).catch(() => {
      if (controller.signal.aborted) return
      try {
        setInitial(guestSession())
      } catch {
        // Leave malformed guest storage intact for recovery.
      }
      setFailed(true)
    })
    return () => controller.abort()
  }, [])

  if (failed && !initial) {
    return (
      <main className="app-shell" role="alert">
        Couldn’t load your collection. Check your connection and sign-in.{' '}
        <button className="button button-primary" onClick={() => location.reload()}>Retry</button>
      </main>
    )
  }
  if (!initial) return <main className="app-shell" role="status">Loading your collection…</main>
  return (
    <>
      {failed && <p role="alert" className="save-error">Account unavailable. Using this device’s guest collection.</p>}
      <Tracker key={initial.user?.id ?? 'guest'} initial={initial}
        onChange={session => { setFailed(false); setInitial(session) }} />
    </>
  )
}

function Tracker({ initial, onChange }: { initial: Session, onChange: (session: Session) => void }) {
  const [view, setView] = useState<View | SocialView>(currentView)
  const { builds, wishlist, setBuilds, setWishlist, setRemoteRevision, dirty, error, retry } =
    useCollection(initial)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchTarget, setSearchTarget] = useState<View>('board')
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [boardCardMode, setBoardCardMode] = useState<BoardCardMode>(() =>
    readBoardCardMode(),
  )

  useEffect(() => {
    const sync = () => setView(currentView())
    window.addEventListener('popstate', sync)
    window.addEventListener('hashchange', sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener('hashchange', sync)
    }
  }, [])

  useEffect(() => {
    window.localStorage.setItem(BOARD_CARD_MODE_KEY, boardCardMode)
  }, [boardCardMode])

  const trackedBuildNumbers = new Set(builds.map((item) => item.productNumber))
  const trackedWishlistNumbers = new Set(
    wishlist.map((item) => item.productNumber),
  )

  const totalTrackedSets = builds.length + wishlist.length
  const totalTrackedPieces =
    builds.reduce((sum, item) => sum + item.pieceCount, 0) +
    wishlist.reduce((sum, item) => sum + item.pieceCount, 0)
  const doneCount = builds.filter((item) => item.status === 'done').length
  const inProgressCount = builds.filter((item) => item.status === 'progress').length

  function navigate(nextView: View | SocialView) {
    history.pushState(null, '', nextView.startsWith('@') ? '/' + nextView : '/#' + nextView)
    setView(nextView)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  function openSearch(nextTarget: View) {
    setSearchTarget(nextTarget)
    setSearchOpen(true)
  }

  function exportData() {
    const payload = {
      exportedAt: new Date().toISOString(),
      builds,
      wishlist,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    })
    const downloadUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = downloadUrl
    link.download = `lego-tracker-export-${new Date()
      .toISOString()
      .slice(0, 10)}.json`
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(downloadUrl)
  }

  function addSetToBoard(item: LegoCatalogItem) {
    setBuilds((current) => {
      if (current.some((entry) => entry.productNumber === item.productNumber)) {
        return current
      }

      return [
        createBuildItem(item),
        ...current,
      ]
    })
  }

  function addSetToWishlist(item: LegoCatalogItem) {
    setWishlist((current) => {
      if (current.some((entry) => entry.productNumber === item.productNumber)) {
        return current
      }

      return [
        createWishlistItem(item),
        ...current,
      ]
    })
  }

  function removeBuild(id: string) {
    setBuilds((current) => current.filter((item) => item.id !== id))
  }

  function removeWishlistItem(id: string) {
    setWishlist((current) => current.filter((item) => item.id !== id))
  }

  function updateBuildNotes(id: string, notes: string) {
    setBuilds((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              notes,
              updatedAt: new Date().toISOString(),
            }
          : item,
      ),
    )
  }

  function updateWishlistNotes(id: string, notes: string) {
    setWishlist((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              notes,
            }
          : item,
      ),
    )
  }

  function updateWishlistPriority(id: string, priority: WishlistPriority) {
    setWishlist((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              priority,
            }
          : item,
      ),
    )
  }

  function moveBuildToColumn(id: string, status: BuildColumnId) {
    setBuilds((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              status,
              updatedAt: new Date().toISOString(),
            }
          : item,
      ),
    )
  }

  function sendWishlistItemToBoard(id: string) {
    const wishlistItem = wishlist.find((item) => item.id === id)

    if (!wishlistItem || trackedBuildNumbers.has(wishlistItem.productNumber)) {
      return
    }

    setBuilds((current) => {
      if (current.some((item) => item.productNumber === wishlistItem.productNumber)) {
        return current
      }

      return [
        { ...createBuildItem(wishlistItem), id: wishlistItem.id, notes: wishlistItem.notes },
        ...current,
      ]
    })
    setWishlist((current) => current.filter((item) => item.id !== id))
    navigate('board')
  }

  return (
    <div className="app-shell">
      <AccountBar user={initial.user} hasSets={totalTrackedSets > 0} dirty={dirty} onChange={onChange} />
      {error && (
        <div role="alert" className="save-error">
          {error === 'expired'
            ? 'Your account session changed. Export your edits before reloading and logging in again.'
            : error === 'conflict'
            ? 'Another session saved changes. Export your edits before reloading to see the latest collection.'
            : <>
                {error === 'too-large'
                  ? 'Collection too large to save. Reduce its size and retry.'
                  : initial.user ? 'Changes haven’t been saved. Check your connection.'
                    : 'Could not save on this device. Check your browser storage.'}{' '}
                <button className="button button-secondary" onClick={retry}>Retry</button>
              </>}
          <button className="button button-ghost" onClick={exportData}>Export edits</button>
        </div>
      )}
      <nav className="view-switcher" aria-label="Primary navigation">
        {(['board', 'wishlist', 'timeline', 'friends'] as const).map(page => (
          <button key={page} className={`view-tab ${view === page ? 'is-active' : ''}`}
            aria-current={view === page ? 'page' : undefined} onClick={() => navigate(page)}>
            {{ board: 'Build Board', wishlist: 'Wishlist', timeline: 'Timeline', friends: 'Friends' }[page]}
          </button>
        ))}
        {initial.user && <button className={`view-tab ${view === '@' + initial.user.username ? 'is-active' : ''}`}
          onClick={() => navigate(`@${initial.user!.username}`)}>My profile</button>}
      </nav>
      {(view === 'board' || view === 'wishlist') && <>
      <header className="hero-shell">
        <div className="hero-copy">
          <span className="eyebrow" role="status">
            {error ? 'Unsaved changes' : dirty ? 'Saving…' : 'Brick by brick dashboard'}
          </span>
          <h1>Track every LEGO build in one cheerful place.</h1>
          <p className="hero-text">
            Track your sets, find friends by username and share finished builds on their timelines.
          </p>
          <div className="hero-actions">
            <button
              className="button button-primary"
              type="button"
              onClick={() => openSearch('board')}
            >
              Add a Build
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => openSearch('wishlist')}
            >
              Fill the Wishlist
            </button>
            <button
              className="button button-ghost"
              type="button"
              onClick={exportData}
            >
              Export Data
            </button>
          </div>
        </div>

        <div className="hero-showcase" aria-hidden="true">
          <div className="brick-card brick-card-red">
            <span>To Do</span>
            <strong>{builds.filter((item) => item.status === 'todo').length}</strong>
          </div>
          <div className="brick-card brick-card-yellow">
            <span>In Progress</span>
            <strong>{inProgressCount}</strong>
          </div>
          <div className="brick-card brick-card-blue">
            <span>Wishlist</span>
            <strong>{wishlist.length}</strong>
          </div>
        </div>
      </header>

      <section className="summary-strip" aria-label="Project summary">
        <StatCard label="Tracked sets" value={totalTrackedSets.toString()} />
        <StatCard
          label="Pieces on radar"
          value={new Intl.NumberFormat('en-US').format(totalTrackedPieces)}
        />
        <StatCard label="Currently building" value={inProgressCount.toString()} />
        <StatCard label="Completed" value={doneCount.toString()} />
      </section>

      </>}

      <main className="page-shell">
        {view !== 'board' && view !== 'wishlist' ? (
          <Social key={view} view={view} user={initial.user} builds={builds} navigate={navigate} />
        ) : <Partners onRevision={setRemoteRevision} account={initial.user?.id} dirty={dirty} view={view}>
          {view === 'board' ? (
          <section className="panel">
            <div className="panel-header">
              <div>
                <p className="panel-kicker">Kanban-style build flow</p>
                <h2>Build board</h2>
                <p className="panel-copy">
                  Drag sets across the columns or use the quick actions on each
                  card to mirror how your table really looks.
                </p>
              </div>
              <div className="panel-actions">
                <div className="density-switch" aria-label="Board card density">
                  <button
                    className={`density-option ${
                      boardCardMode === 'expanded' ? 'is-active' : ''
                    }`}
                    type="button"
                    onClick={() => setBoardCardMode('expanded')}
                  >
                    Expanded
                  </button>
                  <button
                    className={`density-option ${
                      boardCardMode === 'collapsed' ? 'is-active' : ''
                    }`}
                    type="button"
                    onClick={() => setBoardCardMode('collapsed')}
                  >
                    Collapsed
                  </button>
                </div>
                <button
                  className="button button-primary"
                  type="button"
                  onClick={() => openSearch('board')}
                >
                  Search LEGO sets
                </button>
              </div>
            </div>

            <div className="board-grid">
              {BOARD_COLUMNS.map((column) => {
                const items = builds.filter((item) => item.status === column.id)
                const pieces = items.reduce((sum, item) => sum + item.pieceCount, 0)

                return (
                  <article
                    key={column.id}
                    className={`board-column ${draggingId ? 'is-droppable' : ''}`}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={() => {
                      if (draggingId) {
                        moveBuildToColumn(draggingId, column.id)
                      }
                      setDraggingId(null)
                    }}
                  >
                    <header className="column-header">
                      <div>
                        <h3>{column.title}</h3>
                        <p>{column.description}</p>
                      </div>
                      <div className="column-stats">
                        <strong>{items.length}</strong>
                        <span>{pieces} pcs</span>
                      </div>
                    </header>

                    {items.length === 0 ? (
                      <div className="column-empty">
                        <p>No sets here yet.</p>
                        <button
                          className="button button-ghost"
                          type="button"
                          onClick={() => openSearch('board')}
                        >
                          Add one
                        </button>
                      </div>
                    ) : (
                      <div className="column-cards">
                        {items.map((item) => (
                          <BuildCard
                            key={item.id}
                            item={item}
                            isCollapsed={boardCardMode === 'collapsed'}
                            onDragStart={() => setDraggingId(item.id)}
                            onDragEnd={() => setDraggingId(null)}
                            onStatusChange={moveBuildToColumn}
                            onNotesChange={updateBuildNotes}
                            onRemove={removeBuild}
                          />
                        ))}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </section>
        ) : (
          <section className="panel">
            <div className="panel-header">
              <div>
                <p className="panel-kicker">Future shelf residents</p>
                <h2>Wishlist</h2>
                <p className="panel-copy">
                  Save the sets you are eyeing, mark the urgent ones, and send
                  them to the board whenever they finally land at home.
                </p>
              </div>
              <button
                className="button button-primary"
                type="button"
                onClick={() => openSearch('wishlist')}
              >
                Add wishlist set
              </button>
            </div>

            {wishlist.length === 0 ? (
              <EmptyState
                title="Your wishlist is wide open."
                copy="Search the LEGO catalog and start collecting ideas for your next build spree."
                actionLabel="Browse LEGO sets"
                onAction={() => openSearch('wishlist')}
              />
            ) : (
              <div className="wishlist-grid">
                {wishlist.map((item) => (
                  <WishlistCard
                    key={item.id}
                    item={item}
                    onPriorityChange={updateWishlistPriority}
                    onNotesChange={updateWishlistNotes}
                    onBoard={trackedBuildNumbers.has(item.productNumber)}
                    onMoveToBoard={sendWishlistItemToBoard}
                    onRemove={removeWishlistItem}
                  />
                ))}
              </div>
            )}
          </section>
          )}
        </Partners>}
      </main>

      <SearchDialog
        isOpen={searchOpen}
        target={searchTarget}
        trackedBuildNumbers={trackedBuildNumbers}
        trackedWishlistNumbers={trackedWishlistNumbers}
        onClose={() => setSearchOpen(false)}
        onAddToBoard={addSetToBoard}
        onAddToWishlist={addSetToWishlist}
      />
    </div>
  )
}

interface BuildCardProps {
  item: BuildItem
  onStatusChange: (id: string, status: BuildColumnId) => void
  isCollapsed: boolean
  onDragStart: () => void
  onDragEnd: () => void
  onNotesChange: (id: string, notes: string) => void
  onRemove: (id: string) => void
}

function BuildCard({
  item,
  isCollapsed,
  onStatusChange,
  onDragStart,
  onDragEnd,
  onNotesChange,
  onRemove,
}: BuildCardProps) {
  return (
    <article
      className={`set-card ${isCollapsed ? 'is-collapsed' : ''}`}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <button
        className="card-dismiss"
        type="button"
        aria-label={`Remove ${item.title}`}
        onClick={() => onRemove(item.id)}
      >
        X
      </button>

      <div className="set-card-image">
        <img src={item.imageUrl} alt={item.title} loading="lazy" />
      </div>

      <div className="set-card-body">
        <div className="set-card-topline">
          <span className="theme-pill">{item.theme}</span>
          <span className="set-number">#{item.productNumber}</span>
        </div>

        <div>
          <h3>{item.title}</h3>
          {isCollapsed ? (
            <div className="compact-meta">
              <span className="compact-stat">{item.pieceCount} pcs</span>
              <span className="compact-stat">{item.ageLabel}</span>
            </div>
          ) : (
            <p className="set-summary">{item.summary}</p>
          )}
        </div>

        <PartnerPicker product={item.productNumber} />
        <select className="build-status" aria-label={`Status of ${item.title}`} value={item.status}
          onChange={event => onStatusChange(item.id, event.target.value as BuildColumnId)}>
          {BOARD_COLUMNS.map(column => <option key={column.id} value={column.id}>{column.title}</option>)}
        </select>
        {isCollapsed ? null : (
          <>
            <dl className="meta-grid">
              <div>
                <dt>Pieces</dt>
                <dd>{item.pieceCount}</dd>
              </div>
              <div>
                <dt>Age</dt>
                <dd>{item.ageLabel}</dd>
              </div>
              <div>
                <dt>Launch</dt>
                <dd>{item.launchYear}</dd>
              </div>
            </dl>

            <label className="notes-field">
              <span>Build notes</span>
              <textarea
                rows={3}
                value={item.notes}
                onChange={(event) => onNotesChange(item.id, event.target.value)}
                placeholder="Ideas, missing pieces, where you paused..."
              />
            </label>
          </>
        )}

      </div>
    </article>
  )
}

interface WishlistCardProps {
  item: WishlistItem
  onPriorityChange: (id: string, priority: WishlistPriority) => void
  onNotesChange: (id: string, notes: string) => void
  onBoard: boolean
  onMoveToBoard: (id: string) => void
  onRemove: (id: string) => void
}

function WishlistCard({
  item,
  onPriorityChange,
  onNotesChange,
  onBoard,
  onMoveToBoard,
  onRemove,
}: WishlistCardProps) {
  return (
    <article className="wishlist-card">
      <div className="wishlist-image">
        <img src={item.secondaryImageUrl} alt={item.title} loading="lazy" />
      </div>

      <div className="wishlist-body">
        <div className="set-card-topline">
          <span className="theme-pill">{item.theme}</span>
          <span className="set-number">#{item.productNumber}</span>
        </div>

        <div>
          <h3>{item.title}</h3>
          <p className="set-summary">{item.summary}</p>
        </div>

        <dl className="meta-grid">
          <div>
            <dt>Pieces</dt>
            <dd>{item.pieceCount}</dd>
          </div>
          <div>
            <dt>Age</dt>
            <dd>{item.ageLabel}</dd>
          </div>
          <div>
            <dt>Launch</dt>
            <dd>{item.launchYear}</dd>
          </div>
        </dl>

        <PartnerPicker product={item.productNumber} />
        <label className="notes-field">
          <span>Priority</span>
          <select
            value={item.priority}
            onChange={(event) =>
              onPriorityChange(item.id, event.target.value as WishlistPriority)
            }
          >
            {Object.entries(WISHLIST_PRIORITY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="notes-field">
          <span>Why it is on the list</span>
          <textarea
            rows={3}
            value={item.notes}
            onChange={(event) => onNotesChange(item.id, event.target.value)}
            placeholder="Gift idea, display plans, waiting for a sale..."
          />
        </label>

        <div className="card-actions">
          <button
            className="button button-secondary"
            type="button"
            disabled={onBoard}
            onClick={() => onMoveToBoard(item.id)}
          >
            {onBoard ? 'Already on board' : 'Move to Board'}
          </button>
          <button
            className="button button-danger"
            type="button"
            onClick={() => onRemove(item.id)}
          >
            Remove
          </button>
        </div>
      </div>
    </article>
  )
}

interface SearchDialogProps {
  isOpen: boolean
  target: View
  trackedBuildNumbers: Set<string>
  trackedWishlistNumbers: Set<string>
  onClose: () => void
  onAddToBoard: (item: LegoCatalogItem) => void
  onAddToWishlist: (item: LegoCatalogItem) => void
}

function SearchDialog({
  isOpen,
  target,
  trackedBuildNumbers,
  trackedWishlistNumbers,
  onClose,
  onAddToBoard,
  onAddToWishlist,
}: SearchDialogProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<LegoCatalogItem[]>([])
  const [loadingPhase, setLoadingPhase] = useState<
    'idle' | 'searching' | 'loading-more'
  >('idle')
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [nextOffset, setNextOffset] = useState(0)
  const [totalResults, setTotalResults] = useState(0)
  const searchTimeoutRef = useRef<number | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  function resetPendingSearch() {
    if (searchTimeoutRef.current) {
      window.clearTimeout(searchTimeoutRef.current)
      searchTimeoutRef.current = null
    }

    abortControllerRef.current?.abort()
    abortControllerRef.current = null
  }

  function handleClose() {
    resetPendingSearch()
    onClose()
  }

  function replaceResults(items: LegoCatalogItem[]) {
    startTransition(() => {
      setResults(items)
    })
  }

  function appendResults(items: LegoCatalogItem[]) {
    startTransition(() => {
      setResults((current) => mergeCatalogItems(current, items))
    })
  }

  function fetchSearchPage(
    searchQuery: string,
    offset: number,
    mode: 'replace' | 'append',
  ) {
    resetPendingSearch()

    const abortController = new AbortController()
    abortControllerRef.current = abortController
    setLoadingPhase(offset === 0 ? 'searching' : 'loading-more')

    if (mode === 'replace') {
      setError('')
    }

    void searchLegoSets(searchQuery, {
      offset,
      signal: abortController.signal,
    })
      .then((page) => {
        if (abortController.signal.aborted) {
          return
        }

        if (mode === 'replace') {
          replaceResults(page.items)
        } else {
          appendResults(page.items)
        }

        setHasMore(page.hasMore)
        setNextOffset(page.nextOffset)
        setTotalResults(page.total)
        setError('')
      })
      .catch((searchError) => {
        if (abortController.signal.aborted) {
          return
        }

        const message =
          searchError instanceof Error
            ? searchError.message
            : 'Could not reach the LEGO catalog right now.'

        setError(message)
      })
      .finally(() => {
        if (!abortController.signal.aborted) {
          setLoadingPhase('idle')
        }
      })
  }

  function queueSearch(nextQuery: string) {
    const trimmedQuery = nextQuery.trim()

    setQuery(nextQuery)
    resetPendingSearch()

    if (trimmedQuery.length < 2) {
      replaceResults([])
      setLoadingPhase('idle')
      setError('')
      setHasMore(false)
      setNextOffset(0)
      setTotalResults(0)
      return
    }

    setLoadingPhase('searching')
    setError('')
    setHasMore(false)
    setNextOffset(0)
    setTotalResults(0)

    searchTimeoutRef.current = window.setTimeout(() => {
      fetchSearchPage(trimmedQuery, 0, 'replace')
    }, 260)
  }

  function loadMoreResults() {
    const trimmedQuery = query.trim()

    if (
      trimmedQuery.length < 2 ||
      !hasMore ||
      loadingPhase !== 'idle' ||
      error
    ) {
      return
    }

    fetchSearchPage(trimmedQuery, nextOffset, 'append')
  }

  function handleResultsScroll(event: UIEvent<HTMLElement>) {
    const element = event.currentTarget
    const distanceFromBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight

    if (distanceFromBottom < 320) {
      loadMoreResults()
    }
  }

  useEffect(() => {
    if (!isOpen) {
      return
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [isOpen, onClose])

  useEffect(() => {
    return () => resetPendingSearch()
  }, [])

  if (!isOpen) {
    return null
  }

  const trimmedQuery = query.trim()
  const resultItems = Array.isArray(results) ? results : []

  return (
    <div className="dialog-backdrop" onClick={handleClose}>
      <section
        className="search-dialog"
        aria-modal="true"
        role="dialog"
        aria-labelledby="search-title"
        onScroll={handleResultsScroll}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dialog-header">
          <div>
            <p className="panel-kicker">
              {target === 'board' ? 'Find a new build' : 'Find a future build'}
            </p>
            <h2 id="search-title">Search the LEGO catalog</h2>
            <p className="panel-copy">
              Search by set name or number. Images and product details come from
              LEGO&apos;s live catalog service.
            </p>
          </div>
          <button className="dialog-close" type="button" onClick={handleClose}>
            Close
          </button>
        </div>

        <div className="search-controls">
          <input
            autoFocus
            className="search-input"
            type="search"
            placeholder="Try 10311, Millennium Falcon, Botanicals..."
            value={query}
            onChange={(event) => queueSearch(event.target.value)}
          />
          <div className="chip-row">
            {['10311', 'Millennium Falcon', 'Botanicals', 'Star Wars'].map(
              (suggestion) => (
                <button
                  key={suggestion}
                  className="chip"
                  type="button"
                  onClick={() => queueSearch(suggestion)}
                >
                  {suggestion}
                </button>
              ),
            )}
          </div>
        </div>

        {trimmedQuery.length >= 2 && totalResults > 0 ? (
          <p className="search-state">
            Showing {resultItems.length} of {totalResults} matching sets.
          </p>
        ) : null}
        {loadingPhase === 'searching' ? (
          <p className="search-state">Loading sets...</p>
        ) : null}
        {error ? <p className="search-state is-error">{error}</p> : null}
        {loadingPhase === 'loading-more' ? (
          <p className="search-state">Loading more sets...</p>
        ) : null}
        {loadingPhase === 'idle' && !error && trimmedQuery.length < 2 ? (
          <p className="search-state">
            Enter at least two characters to search the live LEGO catalog.
          </p>
        ) : null}
        {loadingPhase === 'idle' && !error && trimmedQuery.length >= 2 && resultItems.length === 0 ? (
          <p className="search-state">No matching sets yet. Try a broader name.</p>
        ) : null}

        <div className="search-results">
          {resultItems.map((item) => {
            const onBoard = trackedBuildNumbers.has(item.productNumber)
            const onWishlist = trackedWishlistNumbers.has(item.productNumber)

            return (
              <article key={item.productNumber} className="result-card">
                <div className="result-image">
                  <img src={item.imageUrl} alt={item.title} loading="lazy" />
                </div>
                <div className="result-body">
                  <div className="set-card-topline">
                    <span className="theme-pill">{item.theme}</span>
                    <span className="set-number">#{item.productNumber}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p className="set-summary">{item.summary}</p>
                  <dl className="meta-grid">
                    <div>
                      <dt>Pieces</dt>
                      <dd>{item.pieceCount}</dd>
                    </div>
                    <div>
                      <dt>Age</dt>
                      <dd>{item.ageLabel}</dd>
                    </div>
                    <div>
                      <dt>Launch</dt>
                      <dd>{item.launchYear}</dd>
                    </div>
                  </dl>
                  <div className="card-actions">
                    <button
                      className="button button-primary"
                      type="button"
                      disabled={onBoard}
                      onClick={() => onAddToBoard(item)}
                    >
                      {onBoard ? 'Already on board' : 'Add to board'}
                    </button>
                    <button
                      className="button button-secondary"
                      type="button"
                      disabled={onWishlist}
                      onClick={() => onAddToWishlist(item)}
                    >
                      {onWishlist ? 'Already wished' : 'Add to wishlist'}
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      </section>
    </div>
  )
}

interface EmptyStateProps {
  title: string
  copy: string
  actionLabel: string
  onAction: () => void
}

function EmptyState({ title, copy, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      <p>{copy}</p>
      <button className="button button-primary" type="button" onClick={onAction}>
        {actionLabel}
      </button>
    </div>
  )
}

interface StatCardProps {
  label: string
  value: string
}

function StatCard({ label, value }: StatCardProps) {
  return (
    <article className="stat-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  )
}

function createBuildItem(item: LegoCatalogItem) {
  const timestamp = new Date().toISOString()

  return {
    ...item,
    id: crypto.randomUUID(),
    status: 'todo' as BuildColumnId,
    notes: '',
    addedAt: timestamp,
    updatedAt: timestamp,
  }
}

function createWishlistItem(item: LegoCatalogItem) {
  return {
    ...item,
    id: crypto.randomUUID(),
    priority: 'dreaming' as WishlistPriority,
    notes: '',
    addedAt: new Date().toISOString(),
  }
}

function readBoardCardMode(): BoardCardMode {
  const storedMode = window.localStorage.getItem(BOARD_CARD_MODE_KEY)

  return storedMode === 'collapsed' ? 'collapsed' : 'expanded'
}

function currentView(): View | SocialView {
  const match = location.pathname.match(/^\/@([a-z0-9_-]+)\/?$/i)
  if (match) return `@${match[1].toLowerCase()}`
  if (location.hash === '#timeline') return 'timeline'
  if (location.hash === '#friends') return 'friends'
  return window.location.hash === '#wishlist' ? 'wishlist' : 'board'
}

function mergeCatalogItems(
  current: LegoCatalogItem[],
  incoming: LegoCatalogItem[],
) {
  const mergedItems = new Map(
    current.map((item) => [item.productNumber, item] as const),
  )

  for (const item of incoming) {
    mergedItems.set(item.productNumber, item)
  }

  return Array.from(mergedItems.values())
}

export default App
