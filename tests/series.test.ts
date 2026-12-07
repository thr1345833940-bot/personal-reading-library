import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seriesSpec } from '../scripts/spec'
import type { SeriesSpec } from '../scripts/spec'
import { validateSeries } from '../scripts/series'
import type { Book } from '../src/lib/content-types'
import { createSeriesIndex } from '../src/lib/series'
import { readRoute, seriesLink } from '../src/lib/routes'

const titles = { zh: '系列' }
const definition = (id: string, entries: SeriesSpec['entries'], aliases?: string[]) => ({
  file: 'content/series/' + id + '.json', input: { id, title: titles, description: titles, entries, aliases },
})
const sourceBook = (id: string, series?: string) => ({
  file: 'content/books/' + id + '/book.json', input: { id, series },
})
const bound = (book: string, id = book) => ({ id, book })
const planned = { id: 'planned-topic', planned: { title: { zh: '计划中的专题' } } }
const publishedBook = (id: string): Book => ({
  id, title: { zh: id }, description: titles, series: 'example', published: '2026-12-04', featured: false, tags: [],
  chapters: [{ id: 'main', title: titles, description: '介绍', count: 1, characters: 100, minutes: 1, hasJapanese: false }],
})

test('series validation connects old exact aliases and new IDs while retaining other legacy groups', () => {
  const info = validateSeries([definition('example', [bound('first'), bound('third')], ['旧系列'])], [
    sourceBook('first', '旧系列'), sourceBook('third', 'example'), sourceBook('another', '旧系列·专题'), sourceBook('standalone'),
  ])
  assert.deepEqual([...info.boundBooks], [['first', 'example'], ['third', 'example']])
  assert.deepEqual([...info.legacy], [['旧系列·专题', 1]])
  assert.equal(seriesSpec.safeParse(definition('example', []).input).success, true)
  assert.equal(seriesSpec.safeParse({ ...definition('example', []).input, entries: [{ ...planned, book: 'first' }] }).success, false)
})

test('series validation reports the location of duplicate IDs, aliases, bindings and missing books', () => {
  const one = sourceBook('first', 'example')
  const first = definition('example', [bound('first')], ['旧系列'])
  assert.throws(() => validateSeries([first, first], [one]), { code: 'duplicate-series-id' })
  for (const alias of ['旧系列', 'example']) {
    assert.throws(() => validateSeries([first, definition('other', [], [alias])], [one]), {
      code: 'duplicate-series-alias', location: { file: 'content/series/other.json', field: 'aliases[0]' },
    })
  }
  assert.throws(() => validateSeries([definition('example', [planned, planned])], []), { code: 'duplicate-series-entry' })
  assert.throws(() => validateSeries([first, definition('other', [bound('first')])], [one]), { code: 'duplicate-series-book' })
  assert.throws(() => validateSeries([first], []), {
    code: 'unknown-series-book', location: { file: first.file, field: 'entries[0].book' },
  })
  for (const [series, book] of [[first, sourceBook('first', 'unrelated')], [definition('example', []), one]] as const) {
    assert.throws(() => validateSeries([series], [book]), {
      code: 'series-book-mismatch', location: { file: one.file, field: 'series' },
    })
  }
})

test('series navigation skips planned entries and recalculates numbering on insert, promotion and reorder', () => {
  const books = new Map(['first', 'second', 'third'].map((id) => [id, publishedBook(id)]))
  const index = (entries: SeriesSpec['entries']) => createSeriesIndex([definition('example', entries).input], books)
  const initial = index([bound('first'), planned, bound('third')])
  const first = initial.byBook.get('first')!
  const third = initial.byBook.get('third')!
  assert.equal(first.previous, undefined)
  assert.equal(first.next?.book.id, 'third')
  assert.equal(first.next?.number, 3)
  assert.equal(third.previous?.book.id, 'first')
  assert.equal(third.next, undefined)
  assert.equal(first.series.published, 2)
  assert.equal(first.series.total, 3)

  const moved = index([bound('third'), { id: 'added-topic', planned: planned.planned }, bound('second', planned.id), bound('first')])
  const second = moved.byBook.get('second')!
  assert.equal(second.current.id, planned.id)
  assert.equal(second.current.number, 3)
  assert.equal(second.previous?.book.id, 'third')
  assert.equal(second.next?.number, 4)
  assert.equal(moved.byBook.get('first')?.current.id, first.current.id)

  assert.equal(index([]).byId.get('example')?.published, 0)
  assert.equal(index([planned]).byBook.size, 0)
  const sole = index([planned, bound('first')]).byBook.get('first')!
  assert.equal(sole.current.number, 2)
  assert.equal(sole.previous, undefined)
  assert.equal(sole.next, undefined)
  assert.equal(index([bound('absent'), bound('first')]).byBook.get('first')?.current.number, 2)
})

test('series route round trips without changing reader chapter and block links', () => {
  assert.deepEqual(readRoute(seriesLink('example', 'ja')), { name: 'series', series: 'example', language: 'ja' })
  assert.deepEqual(readRoute('#/series/example/extra'), { name: 'missing' })
  const old = readRoute('#/read/first/main/opening?lang=ja')
  assert.equal(old.name, 'reader')
  if (old.name === 'reader') assert.equal(old.block, 'opening')
})

test('explicit introduction is episode zero and preserves numbered body and navigation', () => {
  const books = new Map(['intro', 'first', 'third'].map((id) => [id, publishedBook(id)]))
  const guide = { ...bound('intro'), intro: true as const }
  const series = definition('example', [guide, bound('first'), planned, bound('third')])
  assert.equal(seriesSpec.safeParse(series.input).success, true)
  validateSeries([series], ['intro', 'first', 'third'].map((id) => sourceBook(id, 'example')))
  const index = createSeriesIndex([series.input], books)
  assert.deepEqual(index.byId.get('example')?.entries.map(({ number }) => number), [0, 1, 2, 3])
  assert.equal(index.byBook.get('first')?.previous?.number, 0)
  assert.equal(index.byBook.get('intro')?.next?.number, 1)
  assert.equal(index.byBook.get('first')?.next?.number, 3)
  const plannedIntro = { ...planned, intro: true as const }
  assert.equal(createSeriesIndex([definition('example', [plannedIntro, bound('first')]).input], books).byBook.get('first')?.current.number, 1)
  assert.throws(() => validateSeries([definition('example', [bound('first'), guide])], ['intro', 'first'].map((id) => sourceBook(id, 'example'))), { code: 'series-intro-position' })
  assert.throws(() => validateSeries([definition('example', [guide, { ...bound('first'), intro: true }])], ['intro', 'first'].map((id) => sourceBook(id, 'example'))), { code: 'series-intro-position' })
})
