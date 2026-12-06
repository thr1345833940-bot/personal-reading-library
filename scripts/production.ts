import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { compileAuthoring, reviewSpec } from './authoring/compile'
import { parseDraft } from './authoring/parse'
import { readChapter, readJson } from './content'
import { bookSpec } from './spec'
import { catalogAt, publicReferences, selectSeries, selectWork, targetsFor } from './production/catalog'
import { describe, handoffHeads, handoffIndex, importHandoff, openPrivate, rewriteSpec, writeRewriteSources } from './production/private'
import { productionStatus, translationSummary } from './production/status'

async function main() {
  const { positionals: [command, input, ...extra], values } = parseArgs({ allowPositionals: true, options: {
    series: { type: 'string' }, book: { type: 'string' }, private: { type: 'string' },
    remote: { type: 'string', default: 'origin' }, offline: { type: 'boolean' }, 'git-only': { type: 'boolean' },
    handoff: { type: 'string' }, requirements: { type: 'string' }, out: { type: 'string' },
    draft: { type: 'string' }, state: { type: 'string' }, adopt: { type: 'boolean' }, review: { type: 'string' },
  } })
  if (extra.length) throw new Error('请一次查询或处理一个目标。用法见 content/EDITORIAL.md。')
  const cwd = process.cwd()
  const content = join(cwd, 'content')
  const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))
  if (command === 'references' && !input && values.series && !values.offline) {
    print(publicReferences(cwd, values.remote, values.series))
    return
  }
  const area = values.private ? await openPrivate(cwd, values.private) : undefined
  if (command === 'status' && !input && !(values.book && values.series)) {
    print(await productionStatus({ cwd, catalog: await catalogAt(content), area,
      remote: values.remote, offline: Boolean(values.offline), gitOnly: Boolean(values['git-only']),
      book: values.book, series: values.series }))
  } else if (command === 'import' && area && input) {
    print(await importHandoff(area, input))
  } else if (command === 'rewrite' && area && input && values.requirements && values.out) {
    const { book, slot } = selectWork(await catalogAt(content), input)
    const { index, errors } = await handoffIndex(area)
    const candidates = handoffHeads(index, targetsFor(book, slot))
    const selected = values.handoff ? candidates.find(({ revision }) => revision === values.handoff)
      : candidates.length === 1 ? candidates[0] : undefined
    if (!selected) {
      print({ state: 'unknown', missing: [{ code: candidates.length ? 'handoff-selection' : 'handoff', at: input }],
        candidates: candidates.map(({ revision, record }) => ({ revision, target: record.target })), errors })
      process.exitCode = 2
      return
    }
    const result = await writeRewriteSources(area, selected, book?.input.id, values.requirements, values.out)
    print(result)
    if (result.missing.length) process.exitCode = 2
  } else if (command === 'review' && area && input && values.draft && values.out) {
    const packet = await area.read(input, rewriteSpec)
    const selector = 'book' in packet.target ? packet.target.book : packet.target.series + '/' + packet.target.entry
    const catalog = await catalogAt(content)
    const { book, slot } = selectWork(catalog, selector)
    if (packet.book !== book?.input.id) throw new Error('篇目绑定已变化，请重新导出来源包并核对目标。')
    if (packet.missing.length) throw new Error('来源包仍列有缺项，请先核对、补录并重新导出。')
    const draftPath = await area.location(values.draft)
    const reviewPath = values.review ? await area.location(values.review) : undefined
    if (!book && slot) {
      const requested = parseDraft(await readFile(draftPath, 'utf8'), draftPath).meta.series
      if (!requested || requested.order !== slot.order || selectSeries(catalog.series, requested.title).id !== slot.series) {
        throw new Error('请在编辑稿中填写本次计划篇的系列与篇次：' + slot.series + '/' + slot.order)
      }
      if (!reviewPath || (await area.read(reviewPath, reviewSpec)).seriesPlacement !== 'bind') {
        throw new Error('计划篇的复核配置需要 seriesPlacement: bind，以保留篇目 ID。')
      }
    }
    const out = await area.location(values.out)
    const report = await compileAuthoring({
      zh: draftPath, out, content, base: book?.dir,
      state: values.state ? await area.location(values.state) : undefined, adopt: values.adopt, review: reviewPath,
    })
    if (report.status !== 'ready') {
      print({ state: report.status, report: join(out, 'report.json'), issues: report.issues, identity: report.identity })
      process.exitCode = 2
      return
    }
    const dir = join(out, 'books', report.book!)
    const file = join(dir, 'book.json')
    const draft = await readJson(file, bookSpec)
    const translations = await Promise.all(draft.chapters.map(async (chapter) =>
      ({ chapter: chapter.id, ...translationSummary(await readChapter(dir, file, chapter)) })))
    print({ state: 'ready', report: join(out, 'report.json'), book: report.book,
      identity: report.identity.map(({ id, blocks }) => ({ id, blocks: blocks.map(({ id, status }) => ({ id, status })) })),
      lineage: report.lineage, translations })
  } else {
    throw new Error('用法见 content/EDITORIAL.md。子命令为 status、references、import、rewrite、review。')
  }
}

try { await main() }
catch (error) {
  console.error(describe(error))
  process.exitCode = 1
}
