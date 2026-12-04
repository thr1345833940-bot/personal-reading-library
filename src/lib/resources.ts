import catalogData from '@shuyu/catalog'
import type { Book, Catalog, Chapter, GlossaryEntry, SearchPassage } from './content-types'
import { matchPassages } from './search'
import { normalizeSearch } from './text'
import { createSeriesIndex } from './series'

export const catalog: Catalog = catalogData
export const bookIndex = new Map(catalog.books.map((book) => [book.id, book]))
export const seriesIndex = createSeriesIndex(catalog.series, bookIndex)

export function resourceUrl(path: string) {
  return /^https:\/\//i.test(path) ? path : import.meta.env.BASE_URL + path
}

async function loadJson<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(resourceUrl(path), options)
  if (!response.ok) throw new Error(`目前无法载入资料（${response.status}）。`)
  return response.json() as Promise<T>
}

const chapters = new Map<string, Promise<Chapter>>()
let glossaryData: Promise<GlossaryEntry[]> | undefined

export function loadChapter(book: string, chapter: string) {
  const key = `${book}/${chapter}`
  const known = chapters.get(key)
  if (known) return known
  const pending = loadJson<Chapter>(`library/books/${key}.json`).catch((error) => {
    chapters.delete(key)
    throw error
  })
  chapters.set(key, pending)
  return pending
}

export function loadGlossary() {
  glossaryData ??= loadJson<GlossaryEntry[]>('library/glossary.json').catch((error) => {
    glossaryData = undefined
    throw error
  })
  return glossaryData
}

export function bookMatches(book: Book, terms: string[]) {
  const series = book.series ? seriesIndex.byId.get(book.series) : undefined
  const content = normalizeSearch([
    book.title.zh, book.title.ja, book.description.zh, book.description.ja, book.series,
    series?.title.zh, series?.title.ja, ...(series?.aliases ?? []),
    ...book.tags.flatMap((tag) => [tag.label, ...(tag.aliases ?? [])]),
    ...book.chapters.flatMap((chapter) => [chapter.title.zh, chapter.title.ja]),
  ].filter(Boolean).join(' '))
  return terms.every((term) => content.includes(term))
}

export async function searchPassages(terms: string[], options?: RequestInit) {
  const docs = await loadJson<SearchPassage[]>('library/search.json', options)
  return matchPassages(docs, terms)
}

export function searchExcerpt(text: string, terms: string[]) {
  const found = normalizeSearch(text).indexOf(terms[0] ?? '')
  const start = Math.max(0, found - 28)
  const end = start + 108
  return (start > 0 ? '…' : '') + text.slice(start, end) + (text.length > end ? '…' : '')
}
