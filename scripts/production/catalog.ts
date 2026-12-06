import { join } from 'node:path'
import { bookInputs, seriesInputs } from '../content'
import { git, hasCommit, remoteHeads } from '../publishing/git'
import { validateSeries } from '../series'
import { bookSpec, id, seriesSpec } from '../spec'
import type { BookSpec, SeriesSpec } from '../spec'
import type { Target } from './private'

export type BookInput = Awaited<ReturnType<typeof bookInputs>>[number]
export type Slot = { series: string; entry: string; order: number; item: SeriesSpec['entries'][number] }

export async function catalogAt(content: string) {
  const [books, series] = await Promise.all([bookInputs(join(content, 'books')), seriesInputs(content)])
  return { books, series: validateSeries(series, books).definitions }
}

export type ProductionCatalog = Awaited<ReturnType<typeof catalogAt>>

export function selectSeries(items: SeriesSpec[], name: string) {
  const matches = items.filter(({ title, aliases }) => title.zh === name || title.ja === name || aliases?.includes(name))
  const series = items.find(({ id }) => id === name) ?? (matches.length === 1 ? matches[0] : undefined)
  if (!series) throw new Error(matches.length ? '系列重名，请使用系列 ID：' + name : '找不到已登记的系列：' + name)
  return series
}

export const slotsFor = (series: SeriesSpec): Slot[] => series.entries.map((item, index) =>
  ({ series: series.id, entry: item.id, order: index + (series.entries[0]?.intro ? 0 : 1), item }))

export function targetsFor(book?: BookInput, slot?: Slot): Target[] {
  const targets: Target[] = []
  if (book) targets.push({ book: book.input.id })
  if (slot) targets.push({ series: slot.series, entry: slot.entry })
  return targets
}

export function selectWork(catalog: ProductionCatalog, name: string): { book?: BookInput; slot?: Slot } {
  const slots = catalog.series.flatMap(slotsFor)
  if (name.includes('/')) {
    const slot = slots.find(({ series, entry }) => series + '/' + entry === name)
    if (!slot) throw new Error('找不到系列篇目：' + name)
    const bookId = 'book' in slot.item ? slot.item.book : undefined
    return { book: catalog.books.find(({ input }) => input.id === bookId), slot }
  }
  const matches = catalog.books.filter(({ input }) => input.title.zh === name || input.title.ja === name)
  const book = catalog.books.find(({ input }) => input.id === name) ?? (matches.length === 1 ? matches[0] : undefined)
  if (!book) throw new Error(matches.length ? '书名重名，请使用书籍 ID：' + name : '找不到书籍：' + name)
  return { book, slot: slots.find(({ item }) => 'book' in item && item.book === book.input.id) }
}

export function publicReferences(cwd: string, remote: string, name: string) {
  const { main } = remoteHeads(cwd, remote)
  if (!hasCommit(cwd, main)) throw new Error('本地尚无远端 main 的对象，请先获取该版本。')
  const read = (path: string): unknown => JSON.parse(git(cwd, ['show', main + ':' + path]))
  const seriesFiles = git(cwd, ['ls-tree', '--name-only', main, 'content/series/']).split('\n').filter((path) => path.endsWith('.json'))
  const series = selectSeries(seriesFiles.map((path) => seriesSpec.parse(read(path))), name)
  const sources = new Map<string, { url: string; uses: {
    book: string; entry: string; source: Omit<BookSpec['sources'][number], 'url'>; chapters: string[]
  }[] }>()
  for (const { item } of slotsFor(series)) {
    if (!('book' in item)) continue
    const book = bookSpec.parse(read('content/books/' + id.parse(item.book) + '/book.json'))
    for (const { url, ...source } of book.sources) {
      const row = sources.get(url) ?? { url, uses: [] }
      row.uses.push({ book: book.id, entry: item.id, source,
        chapters: book.chapters.filter((chapter) => chapter.sources.includes(source.id)).map(({ id }) => id) })
      sources.set(url, row)
    }
  }
  return { format: 'shuyu-public-series-references-v1', remote, commit: main,
    series: { id: series.id, title: series.title }, sources: [...sources.values()] }
}
