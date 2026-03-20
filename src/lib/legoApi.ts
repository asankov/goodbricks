import type { LegoCatalogItem } from '../types'

interface SearchLegoSetsOptions {
  limit?: number
  offset?: number
  signal?: AbortSignal
}

export interface LegoSearchPage {
  items: LegoCatalogItem[]
  hasMore: boolean
  nextOffset: number
  total: number
}

const LEGO_SEARCH_ENDPOINT =
  'https://services.slingshot.lego.com/api/v4/lego_historic_product_read/_search'

// This key is exposed by lego.com for public catalog reads and currently accepts
// browser requests with CORS. If LEGO changes that behavior, the UI will fail
// gracefully and can be swapped to a proxy without changing the rest of the app.
const LEGO_API_KEY = 'p0OKLXd8US1YsquudM1Ov9Ja7H91jhamak9EMrRB'

interface LegoSearchResponse {
  hits?: {
    total?: {
      value?: number
    }
    hits?: Array<{
      _source?: LegoSource
    }>
  }
}

interface LegoSource {
  product_number?: string
  piece_count?: number
  type?: string
  assets?: LegoAsset[]
  market?: {
    us?: {
      availability?: Array<{
        launchDate?: string
      }>
    }
  }
  suitability?: {
    age?: {
      description?: string
    }
  }
  themes?: Array<{
    title?: string
    locale?: {
      'en-us'?: {
        display_title?: string
      }
    }
  }>
  locale?: {
    'en-us'?: {
      title?: string
      headline?: string
      one_liner?: string
      features?: string[]
      additional_data?: {
        box_image?: {
          url?: string
        }
        primary_image_grownups?: {
          url?: string
        }
        additional_images?: Array<Record<string, LegoAdditionalImage>>
      }
    }
  }
}

interface LegoAsset {
  type?: string
  assetFiles?: Array<{
    type?: string
    url?: string
  }>
}

interface LegoAdditionalImage {
  image?: {
    url?: string
  }
}

export async function searchLegoSets(
  query: string,
  options: SearchLegoSetsOptions = {},
): Promise<LegoSearchPage> {
  const normalizedQuery = query.trim()
  const themeFriendlyQuery = normalizedQuery.replace(/^lego\s+/i, '').trim()
  const limit = options.limit ?? 12
  const offset = options.offset ?? 0

  if (normalizedQuery.length < 2) {
    return {
      items: [],
      hasMore: false,
      nextOffset: 0,
      total: 0,
    }
  }

  const response = await fetch(LEGO_SEARCH_ENDPOINT, {
    method: 'POST',
    signal: options.signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': LEGO_API_KEY,
    },
    body: JSON.stringify({
      _source: [
        'product_number',
        'piece_count',
        'type',
        'market.us.availability',
        'suitability.age',
        'themes.title',
        'themes.locale.en-us.display_title',
        'locale.en-us.title',
        'locale.en-us.headline',
        'locale.en-us.one_liner',
        'locale.en-us.features',
        'locale.en-us.additional_data.box_image',
        'locale.en-us.additional_data.primary_image_grownups',
        'locale.en-us.additional_data.additional_images',
        'assets',
      ],
      from: offset,
      size: limit,
      query: {
        bool: {
          should: [
            {
              term: {
                product_number: {
                  value: normalizedQuery,
                  boost: 12,
                },
              },
            },
            {
              multi_match: {
                query: normalizedQuery,
                fields: [
                  'product_number^8',
                  'locale.en-us.title^6',
                  'locale.en-us.headline^2',
                  'locale.en-us.one_liner^2',
                  'themes.title^2',
                  'themes.locale.en-us.display_title^2',
                ],
                operator: 'and',
              },
            },
            {
              multi_match: {
                query: themeFriendlyQuery,
                fields: ['themes.title^6', 'themes.locale.en-us.display_title^6'],
                operator: 'or',
              },
            },
            {
              match_phrase: {
                'themes.title': {
                  query: themeFriendlyQuery,
                  boost: 10,
                },
              },
            },
            {
              match_phrase: {
                'themes.locale.en-us.display_title': {
                  query: themeFriendlyQuery,
                  boost: 10,
                },
              },
            },
          ],
          minimum_should_match: 1,
          filter: [
            {
              range: {
                piece_count: {
                  gte: 1,
                },
              },
            },
          ],
        },
      },
      sort: [{ _score: 'desc' }, { piece_count: 'desc' }],
    }),
  })

  if (!response.ok) {
    throw new Error(`LEGO catalog search failed with status ${response.status}`)
  }

  const payload = (await response.json()) as LegoSearchResponse
  const uniqueResults = new Map<string, LegoCatalogItem>()
  const hits = payload.hits?.hits ?? []
  const total = payload.hits?.total?.value ?? 0

  for (const hit of hits) {
    const item = mapSourceToCatalogItem(hit._source)

    if (item) {
      uniqueResults.set(item.productNumber, item)
    }
  }

  return {
    items: Array.from(uniqueResults.values()),
    hasMore: offset + hits.length < total,
    nextOffset: offset + hits.length,
    total,
  }
}

function mapSourceToCatalogItem(source?: LegoSource): LegoCatalogItem | null {
  if (!source?.product_number || !source.locale?.['en-us']?.title) {
    return null
  }

  const englishContent = source.locale['en-us']
  const title = englishContent.title
  const primaryImage =
    englishContent.additional_data?.primary_image_grownups?.url ??
    getAssetImage(source.assets) ??
    englishContent.additional_data?.box_image?.url

  if (!primaryImage || !title) {
    return null
  }

  return {
    productNumber: source.product_number,
    title,
    summary:
      englishContent.one_liner ??
      englishContent.headline ??
      englishContent.features?.[1] ??
      'A cheerful LEGO set ready for your shelf.',
    theme:
      source.themes?.[0]?.locale?.['en-us']?.display_title ??
      source.themes?.[0]?.title ??
      'LEGO collection',
    pieceCount: source.piece_count ?? 0,
    ageLabel: source.suitability?.age?.description ?? 'Builders of all ages',
    launchYear: getLaunchYear(source),
    imageUrl: primaryImage,
    secondaryImageUrl:
      getAdditionalImage(englishContent.additional_data?.additional_images) ??
      englishContent.additional_data?.box_image?.url ??
      primaryImage,
  }
}

function getAssetImage(assets?: LegoAsset[]) {
  for (const asset of assets ?? []) {
    for (const file of asset.assetFiles ?? []) {
      if (file.type === 'product.img.pri' && file.url) {
        return file.url
      }
    }

    if (asset.type === 'product.img.pri') {
      const fallback = asset.assetFiles?.find((file) => file.url)?.url

      if (fallback) {
        return fallback
      }
    }
  }

  return undefined
}

function getAdditionalImage(
  imageGroups?: Array<Record<string, LegoAdditionalImage>>,
) {
  for (const imageGroup of imageGroups ?? []) {
    for (const entry of Object.values(imageGroup)) {
      const imageUrl = entry.image?.url

      if (imageUrl) {
        return imageUrl
      }
    }
  }

  return undefined
}

function getLaunchYear(source: LegoSource) {
  const launchDate = source.market?.us?.availability?.[0]?.launchDate

  if (!launchDate) {
    return 'Unknown year'
  }

  return new Date(launchDate).getFullYear().toString()
}
