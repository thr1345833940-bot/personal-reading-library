import { ContentError } from './content-issue'
import type { BookSpec, SeriesSpec } from './spec'

export interface SeriesInput {
  file: string
  input: SeriesSpec
}

interface BookInput {
  file: string
  input: Pick<BookSpec, 'id' | 'series'>
}

export function validateSeries(series: SeriesInput[], books: BookInput[]) {
  const byName = new Map<string, string>()
  const booksById = new Map(books.map((book) => [book.input.id, book]))
  const boundBooks = new Map<string, string>()

  for (const { file, input } of series) {
    if (byName.has(input.id)) {
      throw new ContentError('duplicate-series-id', { file, field: 'id' }, '系列 ID ' + input.id + ' 重复。')
    }
    byName.set(input.id, input.id)
  }
  for (const { file, input } of series) {
    for (const [index, alias] of (input.aliases ?? []).entries()) {
      const owner = byName.get(alias)
      if (owner !== undefined) {
        throw new ContentError('duplicate-series-alias', { file, field: 'aliases[' + index + ']' },
          '别名「' + alias + '」已由系列 ' + owner + ' 使用。')
      }
      byName.set(alias, input.id)
    }
    const entryIds = new Set<string>()
    for (const [index, entry] of input.entries.entries()) {
      const field = 'entries[' + index + ']'
      if (entryIds.has(entry.id)) {
        throw new ContentError('duplicate-series-entry', { file, field: field + '.id' },
          '篇目 ID ' + entry.id + ' 在同一系列中重复。')
      }
      entryIds.add(entry.id)
      if (entry.intro && index !== 0) {
        throw new ContentError('series-intro-position', { file, field: field + '.intro' },
          '系列只能有一个导读，必须位于清单首项（第 0 篇）。')
      }
      if (!('book' in entry)) continue
      if (!booksById.has(entry.book)) {
        throw new ContentError('unknown-series-book', { file, field: field + '.book' },
          '找不到作品 ' + entry.book + '。请核对书籍 ID，或明确登记为计划篇。')
      }
      const owner = boundBooks.get(entry.book)
      if (owner !== undefined) {
        throw new ContentError('duplicate-series-book', { file, field: field + '.book' },
          '作品 ' + entry.book + ' 已登记在系列 ' + owner + ' 的篇目清单中。')
      }
      boundBooks.set(entry.book, input.id)
    }
  }
  const legacy = new Map<string, number>()
  for (const { file, input } of books) {
    const registered = input.series === undefined ? undefined : byName.get(input.series)
    const bound = boundBooks.get(input.id)
    if (registered !== bound) {
      const message = bound === undefined
        ? '本书标记属于系列 ' + registered + '，请在其篇目清单中登记本书。'
        : '篇目清单把本书登记在系列 ' + bound + '，请在本书的 series 字段填写该 ID 或其别名。'
      throw new ContentError('series-book-mismatch', { file, field: 'series' }, message)
    }
    if (input.series !== undefined && registered === undefined) {
      legacy.set(input.series, (legacy.get(input.series) ?? 0) + 1)
    }
  }
  return { definitions: series.map(({ input }) => input), boundBooks, legacy }
}
