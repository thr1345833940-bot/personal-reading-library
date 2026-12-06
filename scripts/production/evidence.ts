import { join, dirname, resolve } from 'node:path'
import { z } from 'zod'
import { reviewSpec, stateSpec } from '../authoring/compile'
import { authoringImages, digest, maxImageBytes, reportSpec } from '../media/contracts'
import { approvalFor } from '../media/pipeline'
import { readLimited } from '../media/storage'
import { githubRepo, publicationFromHeads, readPlan, validatePlan, workflowStage } from '../publishing/batch'
import { bookPath } from '../publishing/bundles'
import { ancestor, commitSha, git, hasCommit, remoteHeads, stagingHeads } from '../publishing/git'
import { id } from '../spec'
import { describe, isMissing } from './private'
import type { PrivateArea } from './private'
import type { BookInput } from './catalog'

export const unknown = (reason: string) => ({ state: 'unknown' as const, reason })

async function optional<T>(area: PrivateArea, path: string, schema: z.ZodType<T>) {
  try { return { data: await area.read(path, schema) } }
  catch (error) {
    return { issue: isMissing(error) ? area.relative(path) + ' 不存在' : area.relative(path) + '：' + describe(error) }
  }
}

export async function privateBook(area: PrivateArea, { dir, input }: BookInput) {
  const book = input.id
  const folder = join(area.root, 'books', book)
  const [identity, authoring, media, review] = await Promise.all([
    optional(area, join(folder, 'state.json'), stateSpec),
    optional(area, join(folder, 'authoring-report.json'), authoringImages),
    optional(area, join(folder, 'media-report.json'), reportSpec),
    optional(area, join(folder, 'media-review.json'), reviewSpec),
  ])
  const changes = []
  if (identity.data?.book === book) {
    const snapshot = identity.data.files
    const current = ['book.json', ...input.assets.map(({ file }) => file),
      ...input.chapters.flatMap(({ id }) => ['zh.md', 'ja.md', 'ja.meta.json'].map((file) => 'chapters/' + id + '/' + file))]
    for (const path of new Set([...Object.keys(snapshot), ...current])) {
      if (!bookPath('content/books/' + book + '/' + path, book)) continue
      try {
        const actual = digest(await readLimited(join(dir, path), maxImageBytes))
        if (actual !== snapshot[path]) changes.push({ path, state: snapshot[path] ? 'changed' : 'added' })
      } catch (error) {
        if (!isMissing(error)) changes.push({ path, state: 'unknown' })
        else if (snapshot[path]) changes.push({ path, state: 'missing' })
      }
    }
  }
  const reports = new Map(media.data?.items.map((item) => [item.href, item]))
  const requests = [...new Set([...(authoring.data?.images.map(({ href }) => href) ?? []), ...reports.keys()])]
  const mediaRequests = await Promise.all(requests.map(async (href) => {
    const item = reports.get(href)
    if (!item) return { href, state: 'unprocessed' }
    const basis = { href, required: item.required }
    const uses = authoring.data?.images.flatMap(({ href: name, ...use }) => name === href ? [use] : []) ?? []
    if (uses.length && JSON.stringify(uses) !== JSON.stringify(item.uses)) {
      return { ...basis, state: 'request-changed', reason: '媒体报告所记录的图注或放置位置与编译报告不同。' }
    }
    if (item.status !== 'review') return { ...basis, state: item.status, code: item.code, reason: item.message }
    if (approvalFor(item, item.snapshot) !== item.approval) return { ...basis, ...unknown('媒体报告与版本摘要不符。') }
    const approval = review.data?.images[href]
    if (!approval?.file || !approval.credit) return { ...basis, state: 'needs-review' }
    const file = resolve(folder, approval.file)
    try {
      const bytes = await readLimited(await area.location(file), maxImageBytes)
      return { ...basis, state: digest(bytes) === item.snapshot.image.sha256 ? 'registered-candidate' : 'changed-file' }
    } catch (error) { return { ...basis, state: isMissing(error) ? 'missing-file' : 'unknown', reason: describe(error) } }
  }))
  return {
    identity: identity.data?.book === book
      ? { state: 'snapshot-found', master: identity.data.master, sources: identity.data.sources,
        chapters: identity.data.identity.map(({ id, blocks }) => ({ id, blocks: blocks.map((block) => block.id) })),
        changedFiles: changes }
      : unknown(identity.issue ?? '身份快照属于其他书籍'),
    mediaRequests: authoring.data || media.data
      ? { state: 'reports-found', items: mediaRequests, missingEvidence: [authoring.issue, media.issue, review.issue].filter(Boolean) }
      : unknown([authoring.issue, media.issue].join('；')),
  }
}

const researchExport = z.object({
  format: z.literal('shuyu-research-tasks'), version: z.literal(1),
  tasks: z.array(z.object({
    id: z.string().min(1), category: z.string().min(1), updatedAt: z.number().int(),
    anchor: z.object({ bookId: id, chapterId: id, blockId: id.optional() }),
    researchResult: z.object({ summary: z.string() }).optional(),
  })),
})
type Research = { file: string; task: z.infer<typeof researchExport>['tasks'][number] }

export async function researchIndex(area: PrivateArea) {
  const tasks = new Map<string, Research>()
  const errors = []
  for (const path of await area.files('research')) {
    const file = area.relative(path)
    const result = await optional(area, path, researchExport)
    if (!result.data) { errors.push({ file, reason: result.issue }); continue }
    for (const task of result.data.tasks) {
      const existing = tasks.get(task.id)
      if (!existing || task.updatedAt > existing.task.updatedAt) tasks.set(task.id, { file, task })
    }
  }
  return { tasks: [...tasks.values()], errors }
}

export function localBookGit(cwd: string, book: string, main?: string) {
  const path = 'content/books/' + book
  try {
    const head = commitSha(cwd, 'HEAD')
    const commit = git(cwd, ['log', '-1', '--format=%H', '--', path]) || null
    const dirty = Boolean(git(cwd, ['status', '--porcelain', '--', path]))
    if (!main || !hasCommit(cwd, main)) return { head, commit, dirty, main: unknown('主线提交对象不可用。') }
    const tree = (ref: string) => git(cwd, ['rev-parse', '--verify', ref + ':' + path])
    try {
      const published = tree(main)
      return { head, commit, dirty, main: { state: tree(head) === published && !dirty ? 'matches' : 'different', commit: main } }
    } catch {
      const exists = Boolean(git(cwd, ['ls-tree', main, '--', path]))
      return { head, commit, dirty, main: { state: exists ? 'different' : 'absent', commit: main } }
    }
  } catch (error) { return unknown(describe(error)) }
}

export function publicationHeads(cwd: string, remote: string, offline: boolean) {
  if (offline) return { issue: '已选择离线查询。' }
  try {
    const heads = remoteHeads(cwd, remote)
    return { heads, staging: stagingHeads(cwd, remote, heads.main) }
  }
  catch (error) { return { issue: describe(error) } }
}

export function publishHead(cwd: string, heads: ReturnType<typeof remoteHeads>) {
  const { publish, main } = heads
  if (!publish) return { state: 'absent' }
  if (publish === main) return { state: 'included', commit: publish }
  if (!hasCommit(cwd, publish) || !hasCommit(cwd, main)) return { ...unknown('需要本地 Git 对象判断 publish 是否已归集。'), commit: publish }
  return { state: ancestor(cwd, publish, main) ? 'included' : 'needs-review', commit: publish }
}

export async function publicationBatches(cwd: string, area: PrivateArea, remote: string,
  heads: ReturnType<typeof remoteHeads> | undefined, gitOnly: boolean, selected: Set<string> | undefined) {
  const batches = []
  for (const path of await area.files('plans')) {
    const file = area.relative(path)
    try {
      const plan = await readPlan(await area.location(path))
      const books = plan.books.map(({ book, source }) => ({ book, source }))
      if (selected && !books.some(({ book }) => selected.has(book))) continue
      const details = { file, target: plan.target, base: plan.main, recovered: plan.recovered, books }
      if (plan.remote !== remote || !heads) {
        batches.push({ ...details, ...unknown('当前未核对计划所用远端 ' + plan.remote) })
        continue
      }
      if (!hasCommit(cwd, plan.target) || !hasCommit(cwd, plan.main) || !hasCommit(cwd, heads.main)) {
        const stage = heads.main === plan.target ? 'at-main-head' : heads.publish === plan.target ? 'at-publish-head'
          : heads.main === plan.main ? 'not-pushed' : 'unknown'
        batches.push({ ...details, gitStage: stage, ...unknown('缺少批次或主线的 Git 对象，无法核对候选内容。') })
        continue
      }
      validatePlan(cwd, plan)
      const evidence = publicationFromHeads(cwd, plan, heads, true)
      if (gitOnly || evidence.stage !== 'recorded') batches.push({ ...details, ...evidence })
      else {
        try { batches.push({ ...details, ...publicationFromHeads(cwd, plan, heads) }) }
        catch {
          try { batches.push({ ...details, ...await publicWorkflow(cwd, remote, plan.target) }) }
          catch (error) { batches.push({ ...details, gitStage: evidence.stage, ...unknown(describe(error)) }) }
        }
      }
    } catch (error) { batches.push({ file, ...unknown(describe(error)) }) }
  }
  return batches
}

const jobState = z.object({ name: z.string(), status: z.string(), conclusion: z.string().nullish() })
const runs = z.object({ workflow_runs: z.array(z.object({
  id: z.number().int(), head_sha: z.string(), html_url: z.url(), status: z.string(), conclusion: z.string().nullish(),
})) })

async function publicWorkflow(cwd: string, remote: string, target: string) {
  const base = 'https://api.github.com/repos/' + githubRepo(cwd, remote) + '/actions/'
  async function read<T>(path: string, spec: z.ZodType<T>) {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/vnd.github+json' } })
    if (!response.ok) throw new Error('GitHub Actions 查询 HTTP ' + response.status)
    return spec.parse(await response.json())
  }
  const { workflow_runs } = await read('workflows/pages.yml/runs?branch=main&per_page=10&head_sha=' + target, runs)
  const run = workflow_runs.find(({ head_sha }) => head_sha === target)
  if (!run) return { stage: 'awaiting-ci' }
  const { jobs } = await read('runs/' + run.id + '/jobs?per_page=100', z.object({ jobs: z.array(jobState) }))
  return { stage: workflowStage(run, jobs), run: { databaseId: run.id, headSha: run.head_sha,
    url: run.html_url, status: run.status, conclusion: run.conclusion }, jobs }
}
