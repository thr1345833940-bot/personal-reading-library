import catalogData from '@shuyu/catalog'
import type { Book, Catalog, Chapter, GlossaryEntry, SearchPassage } from './content-types'
import { normalizeSearch } from './text'

export const catalog: Catalog = catalogData
export const bookIndex = new Map(catalog.books.map((book) => [book.id, book]))

export function resourceUrl(path: string) {
  return /^https:\/\//i.test(path) ? path : import.meta.env.BASE_URL + path
}

async function loadJson<T>(path: string): Promise<T> {
  const response = await fetch(resourceUrl(path))
  if (!response.ok) throw new Error(`目前无法载入资料（${response.status}）。`)
  return response.json() as Promise<T>
}

const chapters = new Map<string, Promise<Chapter>>()
let searchData: Promise<SearchPassage[]> | undefined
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
  const content = normalizeSearch([
    book.title.zh, book.title.ja, book.description.zh, book.description.ja, book.series,
    ...book.tags.flatMap((tag) => [tag.label, ...(tag.aliases ?? [])]),
    ...book.chapters.flatMap((chapter) => [chapter.title.zh, chapter.title.ja]),
  ].filter(Boolean).join(' '))
  return terms.every((term) => content.includes(term))
}

export async function searchPassages(terms: string[]) {
  searchData ??= loadJson<SearchPassage[]>('library/search.json').catch((error) => {
    searchData = undefined
    throw error
  })
  const docs = await searchData
  return docs.filter((passage) => {
    const text = normalizeSearch(passage.text)
    return terms.every((term) => text.includes(term))
  }).sort((a, b) => {
    const weight = (passage: SearchPassage) => terms.filter((term) => normalizeSearch(passage.heading).includes(term)).length
    return weight(b) - weight(a)
  }).slice(0, 24)
}

export function searchExcerpt(text: string, terms: string[]) {
  const found = normalizeSearch(text).indexOf(terms[0] ?? '')
  const start = Math.max(0, found - 28)
  const end = start + 108
  return (start > 0 ? '…' : '') + text.slice(start, end) + (text.length > end ? '…' : '')
}
