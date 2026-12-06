import type { Book, Language, LocalizedText, Series } from './content-types'

interface ReadableEntry {
  id: string
  number: number
  book: Book
}

interface PlannedEntry {
  id: string
  number: number
  planned: { title: LocalizedText; description?: LocalizedText }
}

export interface SeriesDirectory extends Omit<Series, 'entries'> {
  entries: (ReadableEntry | PlannedEntry)[]
  total: number
  published: number
}

export interface SeriesPosition {
  series: SeriesDirectory
  current: ReadableEntry
  previous?: ReadableEntry
  next?: ReadableEntry
}

export function createSeriesIndex(definitions: Series[], books: ReadonlyMap<string, Book>) {
  const byId = new Map<string, SeriesDirectory>()
  const byBook = new Map<string, SeriesPosition>()
  for (const definition of definitions) {
    const entries: SeriesDirectory['entries'] = []
    const readable: ReadableEntry[] = []
    for (const [index, entry] of definition.entries.entries()) {
      const number = index + (definition.entries[0]?.intro ? 0 : 1)
      if ('planned' in entry) {
        entries.push({ ...entry, number })
        continue
      }
      const book = books.get(entry.book)
      if (book) {
        const resolved = { id: entry.id, number, book }
        entries.push(resolved)
        readable.push(resolved)
      }
    }
    const series = { ...definition, entries, total: definition.entries.length, published: readable.length }
    byId.set(series.id, series)
    for (const [index, current] of readable.entries()) {
      byBook.set(current.book.id, { series, current, previous: readable[index - 1], next: readable[index + 1] })
    }
  }
  return { byId, byBook }
}

export function localizedSeriesText(value: LocalizedText, language: Language) {
  return value.ja && language === 'ja'
    ? { text: value.ja, lang: 'ja' as const }
    : { text: value.zh, lang: 'zh' as const }
}

export const numberedTitle = (number: number, title: string) => '第 ' + number + ' 篇：' + title
