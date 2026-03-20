export type View = 'board' | 'wishlist'

export type BuildColumnId = 'todo' | 'progress' | 'done'

export type WishlistPriority = 'dreaming' | 'next-up' | 'must-have'

export interface LegoCatalogItem {
  productNumber: string
  title: string
  summary: string
  theme: string
  pieceCount: number
  ageLabel: string
  launchYear: string
  imageUrl: string
  secondaryImageUrl: string
}

export interface BuildItem extends LegoCatalogItem {
  id: string
  status: BuildColumnId
  notes: string
  addedAt: string
  updatedAt: string
}

export interface WishlistItem extends LegoCatalogItem {
  id: string
  priority: WishlistPriority
  notes: string
  addedAt: string
}
