import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { digest, stringify } from '../media/contracts'
import { id } from '../spec'
import { allowedPath, bookPath, bytes, checksum, loadBundle, mergeTags, privateOutput, readData, same, sha, tagsPath } from './bundles'
import { ancestor, blob, changed, commitSha, git, remoteHeads, run } from './git'

const project = fileURLToPath(new URL('../../', import.meta.url))
const planPayload = z.strictObject({
  format: z.literal('shuyu-publish-plan-v1'), remote: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/i),
  main: sha, publish: sha.nullable(), target: sha, recovered: sha.optional(),
  books: z.array(z.strictObject({ book: id, bundle: checksum, source: sha, sourceVerified: z.boolean() })).min(1).max(50),
  changes: z.array(z.strictObject({ path: z.string(), before: checksum.nullable(), after: checksum.nullable() })),
})
const planSpec = planPayload.extend({ approval: checksum })
export type Plan = z.infer<typeof planSpec>

function refresh(cwd: string, remote: string) {
  const refs = remoteHeads(cwd, remote)
  git(cwd, ['fetch', '--no-tags', remote, 'refs/heads/main', ...(refs.publish ? ['refs/heads/publish'] : [])])
  commitSha(cwd, refs.main)
  if (refs.publish) commitSha(cwd, refs.publish)
  return refs
}

export async function makePlan(cwd: string, remote: string, inputs: string[], out: string, resume?: Plan) {
  if (!inputs.length || inputs.length > 50) throw new Error('每次请选择 1 到 50 个稿件包。')
  const heads = refresh(cwd, remote)
  const pending = heads.publish && !ancestor(cwd, heads.publish, heads.main) ? heads.publish : undefined
  if (pending && (resume?.target !== pending || resume.remote !== remote || !ancestor(cwd, resume.main, heads.main))) {
    throw new Error('publish 含尚未进入 main 的提交。请用原批次和原稿件包恢复。')
  }
  const byBook = new Map<string, Awaited<ReturnType<typeof loadBundle>>>()
  for (const path of inputs) {
    const pack = await loadBundle(cwd, path)
    if (!ancestor(cwd, pack.bundle.base, heads.main)) throw new Error('稿件基线已经脱离主线：' + pack.bundle.book)
    const old = byBook.get(pack.bundle.book)
    if (old && stringify(old.bundle.changes) !== stringify(pack.bundle.changes)) throw new Error('同书存在不同待发版本：' + pack.bundle.book)
    if (!old) byBook.set(pack.bundle.book, pack)
  }
  const books = [...byBook.values()].sort((left, right) => left.bundle.book.localeCompare(right.bundle.book, 'en'))
  const current = new Map<string, Buffer | null>()
  for (const pack of books) {
    for (const { path, before, after } of pack.changes) {
      const present = current.has(path) ? current.get(path)! : blob(cwd, heads.main, path)
      if (same(present, after)) continue
      if (path === tagsPath) current.set(path, mergeTags(before, after, present, pack.metadata.tags))
      else if (same(before, present)) current.set(path, after)
      else throw new Error('源文件或系列清单有并发改动，需合并复核：' + path)
    }
  }
  const files = [...current].flatMap(([path, data]) => {
    const before = blob(cwd, heads.main, path)
    return same(before, data) ? [] : [{ path, before: bytes(before), after: bytes(data), data }]
  }).sort((a, b) => a.path.localeCompare(b.path, 'en'))
  const specified = books.map(({ bundle, sourceVerified }) => ({ book: bundle.book, bundle: digest(stringify(bundle)), source: bundle.source, sourceVerified }))
  if (pending && stringify(resume?.books.map(({ book, bundle }) => [book, bundle])) !== stringify(specified.map(({ book, bundle }) => [book, bundle]))) {
    throw new Error('恢复计划需使用原批次的同一份稿件包。')
  }
  const root = await mkdtemp(join(tmpdir(), 'shuyu-publish-'))
  let target = heads.main
  try {
    if (files.length || pending) {
      const env = { GIT_INDEX_FILE: join(root, 'index') }
      git(cwd, ['read-tree', heads.main], undefined, env)
      const info = files.map(({ path, data }) => data === null
        ? '0 ' + '0'.repeat(40) + '\t' + path + '\0'
        : '100644 ' + git(cwd, ['hash-object', '-w', '--stdin'], data) + '\t' + path + '\0').join('')
      git(cwd, ['update-index', '-z', '--index-info'], info, env)
      const tree = git(cwd, ['write-tree'], undefined, env)
      const editDate = git(cwd, ['show', '-s', '--format=%cI', heads.main])
      const message = 'Publish manuscript batch\n\n' + specified.map((book) => book.book + ' ' + book.bundle).join('\n') + '\n'
      target = git(cwd, ['commit-tree', tree, '-p', heads.main, ...(pending ? ['-p', pending] : [])], message,
        { GIT_AUTHOR_DATE: editDate, GIT_COMMITTER_DATE: editDate })
      const candidate = join(root, 'candidate')
      git(cwd, ['worktree', 'add', '--detach', candidate, target])
      try {
        await mkdir(join(candidate, 'content'), { recursive: true })
        run(process.execPath, ['--import', 'tsx', 'scripts/content.ts', 'check', '--content', join(candidate, 'content')], { cwd: project })
      } finally { git(cwd, ['worktree', 'remove', '--force', candidate]) }
    }
    const payload: z.infer<typeof planPayload> = { format: 'shuyu-publish-plan-v1', remote, ...heads, target, recovered: pending, books: specified,
      changes: files.map(({ data: _data, ...file }) => file) }
    const plan = { ...payload, approval: digest(stringify(payload)) }
    // Keep candidate objects reachable if local Git runs maintenance before approval.
    if (target !== heads.main) git(cwd, ['update-ref', 'refs/shuyu/plans/' + plan.approval, target])
    await privateOutput(out, plan)
    return plan
  } finally { await rm(root, { force: true, recursive: true }) }
}

export async function readPlan(file: string) {
  const plan = planSpec.parse(await readData(file, 2 * 1024 * 1024))
  const { approval, ...payload } = plan
  if (digest(stringify(payload)) !== approval) throw new Error('计划内容与批准摘要不符。')
  return plan
}

export async function loadPlan(cwd: string, file: string) {
  return validatePlan(cwd, await readPlan(file))
}

export function validatePlan(cwd: string, plan: Plan) {
  if (plan.target === plan.main) {
    if (plan.changes.length) throw new Error('无变动批次不能包含文件。')
    return plan
  }
  const expectedParents = [plan.target, plan.main, ...(plan.recovered ? [plan.recovered] : [])].join(' ')
  if ((plan.recovered && plan.recovered !== plan.publish) || git(cwd, ['rev-list', '--parents', '-n', '1', plan.target]) !== expectedParents) {
    throw new Error('候选提交与计划基线不符。')
  }
  const paths = changed(cwd, plan.main, plan.target)
  if (paths.length !== plan.changes.length || new Set(plan.changes.map(({ path }) => path)).size !== paths.length) {
    throw new Error('候选提交含未审核路径。')
  }
  for (const entry of plan.changes) {
    if (!paths.includes(entry.path) || !plan.books.some(({ book }) => allowedPath(entry.path, book)) ||
      bytes(blob(cwd, plan.main, entry.path)) !== entry.before || bytes(blob(cwd, plan.target, entry.path)) !== entry.after) {
      throw new Error('候选差异与计划不符：' + entry.path)
    }
  }
  return plan
}

function advance(cwd: string, remote: string, branch: 'main' | 'publish', expected: string | null, target: string) {
  if (expected && !ancestor(cwd, expected, target)) throw new Error('拒绝非快进更新 ' + branch)
  const ref = 'refs/heads/' + branch
  git(cwd, ['push', '--force-with-lease=' + ref + ':' + (expected ?? ''), remote, target + ':' + ref])
}

export function importPlan(cwd: string, plan: Plan, approval: string) {
  if (plan.approval !== approval || plan.books.length !== 1) throw new Error('导入要求批准单篇计划。')
  const ref = 'refs/heads/staging/' + plan.books[0]!.book
  const prior = git(cwd, ['for-each-ref', '--format=%(objectname)', ref]).split('\n').filter(Boolean)
  if (prior.length > 1 || (prior[0] && !ancestor(cwd, prior[0], plan.target))) throw new Error('本地 staging 含独立修订，请先合并。')
  git(cwd, ['update-ref', ref, plan.target, prior[0] ?? '0'.repeat(40)])
  return { ref, target: plan.target }
}

export function applyPlan(cwd: string, plan: Plan, approval: string) {
  if (plan.approval !== approval) throw new Error('请传入已核对的批次批准摘要。')
  const live = refresh(cwd, plan.remote)
  if (plan.target === plan.main || live.main === plan.target || ancestor(cwd, plan.target, live.main)) {
    return { status: plan.target === plan.main ? 'already-present' : 'recorded', sha: plan.target, main: live.main }
  }
  if (live.main !== plan.main) throw new Error('main 已前移，请基于最新主线重新规划。')
  if (live.publish !== plan.target) {
    if (live.publish !== plan.publish) throw new Error('publish 已前移，请核对待发批次。')
    advance(cwd, plan.remote, 'publish', plan.publish, plan.target)
  }
  if (remoteHeads(cwd, plan.remote).publish !== plan.target) throw new Error('待发分支在确认期间发生变化。')
  advance(cwd, plan.remote, 'main', plan.main, plan.target)
  return { status: 'recorded', sha: plan.target, main: plan.target }
}

export function githubRepo(cwd: string, remote: string) {
  const url = git(cwd, ['config', '--get', 'remote.' + remote + '.url'])
  const repo = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([a-z0-9_.-]+\/[a-z0-9_.-]+?)(?:\.git)?$/i.exec(url)?.[1]
  if (!repo) throw new Error('GitHub Actions 查询需使用 GitHub 远端。')
  return repo
}

const readGh = (cwd: string, args: string[]) => JSON.parse(run('gh', args, { cwd }).toString('utf8'))
const ghJobs = z.array(z.object({ name: z.string(), status: z.string(), conclusion: z.string().nullable().optional() }))
const ghRuns = z.array(z.object({
  databaseId: z.number().int().positive(), status: z.string(), conclusion: z.string().nullable().optional(), url: z.url(), headSha: sha,
}))
const ghRun = z.object({ jobs: ghJobs })

export function publicationState(cwd: string, plan: Plan, gitOnly = false) {
  return publicationFromHeads(cwd, plan, refresh(cwd, plan.remote), gitOnly)
}

export function publicationFromHeads(cwd: string, plan: Plan, heads: ReturnType<typeof remoteHeads>, gitOnly = false) {
  const selected = plan.books.map(({ book }) => book)
  if (plan.target === plan.main) return { stage: 'already-present', heads, selected }
  if (heads.main !== plan.target && !ancestor(cwd, plan.target, heads.main)) {
    return { stage: heads.publish === plan.target ? 'publish-only' : 'not-pushed', heads, selected }
  }
  if (gitOnly) return { stage: 'recorded', heads, selected }
  const repo = githubRepo(cwd, plan.remote)
  const runs = ghRuns.parse(readGh(cwd, ['run', 'list', '--repo', repo, '--workflow', 'pages.yml', '--branch', 'main', '--commit', plan.target,
    '--limit', '10', '--json', 'databaseId,status,conclusion,url,headSha']))
  const runInfo = runs.find((item) => item.headSha === plan.target)
  if (!runInfo) return { stage: 'awaiting-ci', heads, selected }
  const { jobs } = ghRun.parse(readGh(cwd, ['run', 'view', String(runInfo.databaseId), '--repo', repo, '--json', 'jobs']))
  return { stage: workflowStage(runInfo, jobs), heads, selected, run: runInfo, jobs }
}

export function workflowStage(runInfo: { status: string; conclusion?: string | null }, jobs: z.infer<typeof ghJobs>) {
  const failed = jobs.find((job) => ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure', 'stale'].includes(job.conclusion ?? ''))
  if (failed) return failed.name + '-failed'
  if (runInfo.status !== 'completed') return 'running'
  return runInfo.conclusion === 'success' && ['build', 'deploy', 'verify'].every((name) =>
    jobs.some((job) => job.name === name && job.conclusion === 'success')) ? 'verified' : 'incomplete'
}

export function retryPublication(cwd: string, plan: Plan, approval: string) {
  if (plan.approval !== approval) throw new Error('请传入原批次的批准摘要。')
  const state = publicationState(cwd, plan)
  if (state.stage === 'publish-only' || state.stage === 'not-pushed') return applyPlan(cwd, plan, approval)
  if (state.stage === 'verified' || state.stage === 'running' || state.stage === 'already-present') return state
  if (state.heads.main !== plan.target) throw new Error('main 已部署或包含更新版本，不能重新上线指定旧提交。')
  if (state.run && state.stage.endsWith('-failed')) {
    run('gh', ['run', 'rerun', String(state.run.databaseId), '--repo', githubRepo(cwd, plan.remote), '--failed'], { cwd })
    return { ...state, retried: 'failed-jobs' }
  }
  if (state.stage === 'awaiting-ci' || state.stage === 'incomplete') {
    run('gh', ['workflow', 'run', 'pages.yml', '--repo', githubRepo(cwd, plan.remote), '--ref', 'main', '-f', 'expected_sha=' + plan.target,
      '-f', 'books=' + state.selected.join(' ')], { cwd })
    return { ...state, retried: 'dispatch' }
  }
  return state
}
