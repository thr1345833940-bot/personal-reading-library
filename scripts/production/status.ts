import { join, relative } from 'node:path'
import { z } from 'zod'
import { chapterPassages, epubSourceReader, readBookAsset, readChapter, readJson } from '../content'
import { ContentError } from '../content-issue'
import { epubRegistry, matchedEdition } from '../epub-version'
import { imageInput } from '../image-input'
import { githubRepo } from '../publishing/batch'
import { selectSeries, selectWork, slotsFor, targetsFor } from './catalog'
import type { BookInput, ProductionCatalog, Slot } from './catalog'
import { localBookGit, privateBook, publicationBatches, publicationHeads, publishHead, researchIndex, unknown } from './evidence'
import { describe, handoffHeads, handoffIndex, sourceGaps } from './private'
import type { PrivateArea } from './private'

const releasedAssets = z.object({ assets: z.array(z.object({
  name: z.string(), size: z.number(), state: z.string(), digest: z.string().nullish(),
})) })

async function releaseEvidence(cwd: string, remote: string) {
  try {
    const repo = githubRepo(cwd, remote)
    const response = await fetch('https://api.github.com/repos/' + repo + '/releases/tags/epub-latest',
      { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/vnd.github+json' } })
    if (!response.ok) return { issue: 'GitHub Release 查询 HTTP ' + response.status }
    return { assets: new Map(releasedAssets.parse(await response.json()).assets.map((asset) => [asset.name, asset])) }
  } catch (error) { return { issue: describe(error) } }
}

function diagnostic(cwd: string, error: unknown): { code?: string; file?: string; line?: number; block?: string; field?: string; reason: string } {
  return error instanceof ContentError
    ? { code: error.code, ...error.location, file: relative(cwd, error.location.file), reason: error.message }
    : { reason: describe(error) }
}

export function translationSummary(record: Awaited<ReturnType<typeof readChapter>>) {
  const result = { current: 0, missing: [] as string[], stale: [] as string[], untracked: [] as string[] }
  for (const { zh, status } of chapterPassages(record)) {
    if (status === 'current') result.current += 1
    else result[status].push(zh.id)
  }
  return result
}

async function inspectBook(cwd: string, book: BookInput, readEpubSource: ReturnType<typeof epubSourceReader>,
  registry: Awaited<ReturnType<typeof readRegistry>>, release: Awaited<ReturnType<typeof releaseEvidence>>) {
  const { input, file, dir } = book
  const [chapters, assets] = await Promise.all([
    Promise.all(input.chapters.map(async (chapter) => {
      const issues: ReturnType<typeof diagnostic>[] = []
      try {
        const record = await readChapter(dir, file, chapter, (error) => issues.push(diagnostic(cwd, error)))
        return { chapter: chapter.id, record, issues }
      }
      catch (error) { return { chapter: chapter.id, issue: diagnostic(cwd, error) } }
    })),
    Promise.all(input.assets.map(async (row, index) => {
      try {
        const asset = await readBookAsset(dir, file, row, index)
        await imageInput(asset.path).stats()
        return { id: row.id, file: row.file, asset }
      } catch (error) { return { id: row.id, file: row.file, issue: diagnostic(cwd, error) } }
    })),
  ])
  const translations = chapters.map(({ chapter, record, issues, issue }) => record
    ? { chapter, state: 'read', ...translationSummary(record), issues }
    : { chapter, state: 'unknown', issue })
  const missing = new Set([input.cover, ...input.chapters.flatMap(({ figures }) => figures.map(({ asset }) => asset))]
    .filter((id) => id && !input.assets.some((asset) => asset.id === id)))
  const media = {
    assets: assets.map(({ id, file, asset, issue }) => ({ id, file,
      state: asset ? 'present' : issue?.code === 'missing-image' ? 'missing' : issue?.code ? 'invalid' : 'unreadable', issue })),
    unregistered: [...missing],
  }
  const edition = registry.data?.[input.id]
  let epub
  if (registry.issue) epub = unknown(registry.issue)
  else if (!edition) epub = { state: 'unregistered' }
  else {
    const registered = { source: edition.source, commit: edition.sourceCommit }
    const artifacts = Object.entries(edition.editions).map(([language, asset]) => {
      const actual = release.assets?.get(asset.name)
      if (!release.assets) return { language, name: asset.name, ...unknown(release.issue ?? '没有 Release 证据。') }
      const state = !actual || actual.state !== 'uploaded' ? 'missing'
        : actual.size !== asset.bytes || (actual.digest && actual.digest !== 'sha256:' + asset.sha256) ? 'mismatch'
        : actual.digest ? 'matches' : 'unknown'
      return { language, name: asset.name, state, reason: state === 'unknown' ? 'Release 未提供字节摘要。' : undefined }
    })
    try {
      matchedEdition(input.id, edition.source, edition)
      if (chapters.some(({ record, issues }) => !record || issues?.length) || assets.some(({ asset }) => !asset) || missing.size) {
        throw new Error('正文或媒体输入不完整，无法核对当前 EPUB 版本。')
      }
      const source = await readEpubSource(input, assets.map(({ asset }) => asset!), chapters.map(({ record }) => record!))
      epub = { state: source === edition.source ? 'current' : 'stale', source, registered, artifacts }
    } catch (error) { epub = { ...unknown(describe(error)), registered, artifacts } }
  }
  return { translations, media, epub }
}

async function readRegistry(content: string) {
  try { return { data: await readJson(join(content, 'epub-releases.json'), epubRegistry, {}) } }
  catch (error) { return { issue: describe(error) } }
}

export async function productionStatus(options: {
  cwd: string; catalog: ProductionCatalog; area?: PrivateArea; remote: string; offline: boolean; gitOnly: boolean;
  book?: string; series?: string;
}) {
  const { cwd, catalog, area, remote, offline, gitOnly } = options
  const content = join(cwd, 'content')
  const series = options.series ? [selectSeries(catalog.series, options.series)] : catalog.series
  const allSlots = series.flatMap(slotsFor)
  const selectedWork = options.book ? selectWork(catalog, options.book) : undefined
  const slots = selectedWork ? (selectedWork.slot ? [selectedWork.slot] : []) : allSlots
  const inSlots = new Set(slots.flatMap(({ item }) => 'book' in item ? [item.book] : []))
  const books = selectedWork ? (selectedWork.book ? [selectedWork.book] : [])
    : options.series ? catalog.books.filter(({ input }) => inSlots.has(input.id)) : catalog.books
  const selected = [...books.map(({ input }) => input.id), ...slots.map(({ entry }) => entry)]
  const filter = options.book || options.series ? new Set(selected) : undefined
  const gitState = publicationHeads(cwd, remote, offline)
  const [registry, handoffs, research, batches] = await Promise.all([
    readRegistry(content),
    area ? handoffIndex(area) : undefined,
    area ? researchIndex(area) : undefined,
    area ? publicationBatches(cwd, area, remote, gitState.heads, gitOnly, filter) : undefined,
  ])
  const release = !offline && !gitOnly && books.some(({ input }) => registry.data?.[input.id])
    ? await releaseEvidence(cwd, remote) : { issue: '未查询 GitHub Release。' }
  function continuation(book?: BookInput, slot?: Slot) {
    if (!handoffs) return unknown('未指定私有工作目录。')
    const heads = handoffHeads(handoffs.index, targetsFor(book, slot))
    if (!heads.length) return { ...unknown('缺少作品交接'), missing: [{ code: 'handoff', at: book?.input.id ?? slot?.entry }] }
    return { state: heads.length === 1 ? 'found' : 'needs-selection',
      records: heads.map(({ revision, record }) => ({ revision, target: record.target,
        next: record.next, missing: sourceGaps(record),
        conversations: record.conversations.map(({ id, title, conversationId, url, excerpts }) =>
          ({ id, title, conversationId, url, locators: excerpts.filter(({ kind }) => kind === 'discussion').map(({ at }) => at) })),
        leads: record.leads.map(({ id, origin, outcome }) => ({ id, origin, state: outcome ? 'has-outcome' : 'open' })),
      })) }
  }
  const readEpubSource = epubSourceReader(content)
  const details = []
  for (const book of books) {
    const { id, title } = book.input
    const [observed, editorial] = await Promise.all([
      inspectBook(cwd, book, readEpubSource, registry, release),
      area ? privateBook(area, book) : undefined,
    ])
    const tasks = research?.tasks.filter(({ task }) => task.anchor.bookId === id)
    const slot = slots.find(({ item }) => 'book' in item && item.book === id)
    details.push({ id, title, git: localBookGit(cwd, id, gitState.heads?.main), ...observed, editorial,
      continuation: continuation(book, slot),
      research: tasks?.length
        ? { state: 'exported-open', tasks: tasks.map(({ file, task }) => ({
          id: task.id, file, category: task.category, anchor: task.anchor, updatedAt: task.updatedAt,
          hasResult: Boolean(task.researchResult),
        })) }
        : unknown(area ? '当前导出中没有本书待处理任务的证据。' : '未提供私人研究任务导出。'),
    })
  }
  const plans = series.filter(({ id }) => !selectedWork || selectedWork.slot?.series === id)
    .map(({ id, title }) => ({
      id, title, entries: slots.filter((slot) => slot.series === id).map((slot) =>
        'book' in slot.item ? { id: slot.entry, order: slot.order, state: 'bound', book: slot.item.book }
          : { id: slot.entry, order: slot.order, state: 'planned', ...slot.item.planned, continuation: continuation(undefined, slot) }),
    }))
  return { format: 'shuyu-production-status-v1', series: plans, books: details,
    publication: {
      remote, main: gitState.heads?.main,
      publish: gitState.heads ? publishHead(cwd, gitState.heads) : unknown(gitState.issue ?? '未取得远端引用。'),
      staging: gitState.staging?.filter(({ book }) => !filter || filter.has(book)) ?? unknown(gitState.issue ?? '未取得远端引用。'),
      batches: batches?.length ? batches : unknown(area ? '私有工作目录未提供所查范围的批次计划。' : '未提供私有批次计划。'),
    },
    privateIssues: [...(handoffs?.errors ?? []), ...(research?.errors ?? [])],
  }
}
