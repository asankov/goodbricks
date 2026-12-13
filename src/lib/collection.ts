import type { BuildItem, WishlistItem } from '../types'

export interface Collection {
  builds: BuildItem[]
  wishlist: WishlistItem[]
}

export interface Snapshot extends Collection {
  revision: number
}

function isList(value: unknown, list: keyof Collection) {
  if (!Array.isArray(value)) return false
  const products = new Set<string>()
  const ids = new Set<string>()
  return value.every((item) => {
    if (!item || typeof item !== 'object') return false
    const fields = ['id', 'productNumber', 'title', 'summary', 'theme', 'ageLabel',
      'launchYear', 'imageUrl', 'secondaryImageUrl', 'notes', 'addedAt']
    if (!fields.every((field) => typeof item[field] === 'string')) return false
    if (!item.id || !item.productNumber || ids.has(item.id) || products.has(item.productNumber)) {
      return false
    }
    ids.add(item.id)
    products.add(item.productNumber)
    if (!Number.isSafeInteger(item.pieceCount) || item.pieceCount < 0) return false
    if (!Number.isFinite(Date.parse(item.addedAt))) return false
    return list === 'builds'
      ? ['todo', 'progress', 'done'].includes(item.status) &&
          typeof item.updatedAt === 'string' && Number.isFinite(Date.parse(item.updatedAt))
      : ['dreaming', 'next-up', 'must-have'].includes(item.priority)
  })
}

export function isCollection(value: unknown): value is Collection {
  return !!value && typeof value === 'object' &&
    'builds' in value && isList(value.builds, 'builds') &&
    'wishlist' in value && isList(value.wishlist, 'wishlist')
}

export function isSnapshot(value: unknown): value is Snapshot {
  return isCollection(value) && 'revision' in value && typeof value.revision === 'number' &&
    Number.isSafeInteger(value.revision) && value.revision >= 0
}

export function mergeCollections(account: Snapshot, guest: Collection, preferGuest: boolean): Snapshot {
  function merge<T extends BuildItem | WishlistItem>(remote: T[], local: T[]) {
    const items = new Map(remote.map(item => [item.productNumber, item]))
    const ids = new Set(remote.map(item => item.id))
    for (const item of local) {
      const match = items.get(item.productNumber)
      if (match && !preferGuest) continue
      const id = match?.id ?? (ids.has(item.id) ? crypto.randomUUID() : item.id)
      items.set(item.productNumber, { ...item, id })
      ids.add(id)
    }
    return Array.from(items.values())
  }

  return {
    revision: account.revision,
    builds: merge(account.builds, guest.builds),
    wishlist: merge(account.wishlist, guest.wishlist),
  }
}
