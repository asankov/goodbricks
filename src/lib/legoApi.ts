import type { LegoCatalogItem } from '../types'

interface SearchLegoSetsOptions {
  offset?: number
  signal?: AbortSignal
}

export interface LegoSearchPage {
  items: LegoCatalogItem[]
  hasMore: boolean
  nextOffset: number
  total: number
}

export async function searchLegoSets(
  query: string,
  options: SearchLegoSetsOptions = {},
): Promise<LegoSearchPage> {
  const params = new URLSearchParams({ q: query.trim(), offset: String(options.offset ?? 0) })
  const response = await fetch('/api/catalog?' + params, { signal: options.signal })
  if (!response.ok) throw new Error('Could not search the LEGO catalog. Please try again.')
  return response.json()
}
