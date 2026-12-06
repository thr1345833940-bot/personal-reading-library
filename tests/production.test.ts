import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { epubSourceReader, readBookAsset, readChapter } from '../scripts/content'
import { editionName } from '../scripts/epub-version'
import { prepareMedia, registerMedia } from '../scripts/media/pipeline'
import { catalogAt } from '../scripts/production/catalog'
import { makePlan, applyPlan } from '../scripts/publishing/batch'
import { exportBundle } from '../scripts/publishing/bundles'
import { git } from '../scripts/publishing/git'
import { applyTranslationChapter, translationQueue } from '../scripts/translation'

const project = resolve('.')
const read = (file: string) => readFile(file, 'utf8')
const json = async (file: string) => JSON.parse(await read(file))
const series = 'invisible-infrastructure'
const subsea = 'subsea-networks'
const heat = 'urban-heat'

async function setup(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'shuyu-production-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const cwd = join(root, 'catalog')
  const area = join(root, 'private')
  const remote = join(root, 'remote.git')
  await Promise.all([mkdir(cwd), mkdir(area), mkdir(remote)])
  const content = join(cwd, 'content')
  await cp('tests/fixtures/content', content, { recursive: true })
  git(remote, ['init', '--bare', '-b', 'main'])
  git(cwd, ['init', '-b', 'main'])
  git(cwd, ['config', 'user.name', 'Shuyu Production Test'])
  git(cwd, ['config', 'user.email', 'shuyu@example.org'])
  git(cwd, ['remote', 'add', 'origin', remote])
  git(cwd, ['add', 'content'])
  git(cwd, ['commit', '-m', 'Fixture catalog'])
  git(cwd, ['push', 'origin', 'main', 'main:publish'])
  const base = git(cwd, ['rev-parse', 'HEAD'])
  const save = async (path: string, data: unknown) => {
    const file = join(area, path)
    await writeFile(file, typeof data === 'string' ? data : JSON.stringify(data))
    return file
  }
  const command = (...args: string[]) => spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'),
    join(project, 'scripts/production.ts'), ...args], { cwd, encoding: 'utf8' })
  const cli = (...args: string[]) => {
    const result = command(...args)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  return { cwd, area, remote, content, base, save, command, cli }
}

test('统一查询按正文、译文、配图和已登记 EPUB 源版本刷新', async (t) => {
  const { cli, content } = await setup(t)
  const { books } = await catalogAt(content)
  const { dir, file, input } = books.find(({ input }) => input.id === subsea)!
  const records = await Promise.all(input.chapters.map((chapter) => readChapter(dir, file, chapter)))
  const assets = await Promise.all(input.assets.map((asset, index) => readBookAsset(dir, file, asset, index)))
  const initial = await epubSourceReader(content)(input, assets, records)
  const sha256 = 'a'.repeat(64)
  await writeFile(join(content, 'epub-releases.json'), JSON.stringify({
    [subsea]: { source: initial, sourceCommit: 'b'.repeat(40), editions: {
      zh: { name: editionName(subsea, 'zh', initial, sha256), sha256, bytes: 1 },
    } },
  }))
  const status = () => cli('status', '--book', subsea, '--offline').books[0]
  assert.equal(status().epub.state, 'current')
  assert.equal(status().epub.artifacts[0].state, 'unknown')
  const record = records[0]!
  const original = await read(record.zhFile)
  const revised = original.replace(record.zh.blocks[0]!.markdown, record.zh.blocks[0]!.markdown + '\n\n补记：压力测试。')
    .replace('<!-- references -->', '<!-- block: new-section -->\n\n这一段仍待翻译。\n\n<!-- references -->')
  assert.notEqual(original, revised)
  await writeFile(record.zhFile, revised)
  const meta = structuredClone(record.meta)
  const untracked = record.zh.blocks[1]!.id
  delete meta.source[untracked]
  await writeFile(record.metaFile, JSON.stringify(meta))
  const changed = status()
  assert.ok(changed.translations[0].stale.includes(record.zh.blocks[0]!.id))
  assert.ok(changed.translations[0].untracked.includes(untracked))
  assert.deepEqual(changed.translations[0].missing, ['new-section'])
  assert.equal(changed.epub.state, 'stale')
  const latest = await readChapter(dir, file, input.chapters[0]!)
  const patch = applyTranslationChapter(latest, { chapter: subsea + '/' + input.chapters[0]!.id,
    blocks: translationQueue(latest).map(({ id, sourceHash, previousJapanese }) =>
      ({ id, sourceHash, previousJapaneseHash: previousJapanese?.hash ?? null, markdown: '試験用の訳文。' })),
  })
  await writeFile(record.jaFile, patch.markdown)
  await writeFile(record.metaFile, JSON.stringify(patch.meta))
  assert.deepEqual(status().translations[0].stale, [])
  assert.deepEqual(status().translations[0].missing, [])
  assert.deepEqual(status().translations[0].untracked, [])
  await rm(record.jaFile)
  const deleted = status()
  assert.ok(deleted.translations[0].missing.includes(untracked))
  assert.equal(deleted.translations[0].issues[0].code, 'orphan-translation-metadata')
  assert.equal(deleted.epub.state, 'unknown')
  await writeFile(record.jaFile, patch.markdown)
  await rm(assets[0]!.path)
  const missing = status()
  assert.equal(missing.media.assets[0].state, 'missing')
  assert.equal(missing.epub.state, 'unknown')
})

test('公开研究索引固定到远端 main，私有交接重复导入与恢复保留逐字原文', async (t) => {
  const { cli, command, area, content, base, save } = await setup(t)
  const bookPath = join(content, 'books', heat, 'book.json')
  const changed = await json(bookPath)
  changed.sources.push({ id: 'private-local', title: '未审核资料', publisher: '私人', url: 'https://example.org/unapproved' })
  await writeFile(bookPath, JSON.stringify(changed))
  const reference = cli('references', '--series', series)
  assert.equal(reference.commit, base)
  assert.ok(reference.sources.some(({ uses }: { uses: { book: string }[] }) => uses.some(({ book }) => book === heat)))
  assert.doesNotMatch(JSON.stringify(reference), /private-local|未审核资料/)
  const work = series + '/planned-third-topic'
  const exact = '  来源对话原文。\n\n行内标点和空白  \n'
  const lead = '  逐字线索：保留出处和页号。  '
  const incomplete = { format: 'shuyu-handoff-v1', target: { series, entry: 'planned-third-topic' },
    conversations: [{ id: 'source', title: '验收用讨论', conversationId: 'sample-id', excerpts: [
      { at: '消息 2', kind: 'discussion' }, { at: '消息 3', kind: 'draft', text: '旧成稿禁止出现在初稿包' },
    ] }],
    leads: [{ id: 'lead', kind: 'user', origin: { title: '验收用讨论', conversation: 'source', at: '消息 2' }, text: lead }],
  }
  const input = await save('handoff.json', incomplete)
  const first = cli('import', input, '--private', area)
  assert.equal(cli('import', input, '--private', area).state, 'already-present')
  const requirements = await save('request.md', '从测量过程展开。\n')
  const packet = join(area, 'writer.json')
  const args = ['rewrite', work, '--private', area, '--requirements', requirements]
  const missing = command(...args, '--out', join(area, 'incomplete.json'))
  assert.equal(missing.status, 2)
  assert.deepEqual(JSON.parse(missing.stdout).missing, [{ code: 'verbatim-excerpt', at: 'source/消息 2' }])
  incomplete.conversations[0]!.excerpts[0]!.text = exact
  const addition = await save('corrected.json', { ...incomplete, previous: first.revision })
  const accepted = cli('import', addition, '--private', area)
  assert.equal(cli(...args, '--out', packet).handoff, accepted.revision)
  assert.equal(cli(...args, '--out', packet).state, 'already-present')
  const data = await json(packet)
  assert.equal(data.conversations[0].excerpts[0].text, exact)
  assert.equal(data.leads[0].text, lead)
  assert.equal(data.requirements, '从测量过程展开。\n')
  assert.doesNotMatch(await read(packet), /旧成稿/)
  assert.deepEqual(data.missing, [])
  assert.equal((await json(join(area, 'handoffs', first.revision + '.json'))).conversations[0].excerpts[0].text, undefined)
  const plan = cli('status', '--series', series, '--private', area, '--offline').series[0]
  assert.deepEqual(plan.entries.map(({ state }: { state: string }) => state), ['bound', 'planned', 'bound'])
  assert.equal(plan.entries[1].continuation.records[0].revision, accepted.revision)
  const wrong = await save('wrong-series.md', '# 无法定位计划位\n\n校验用内容。\n')
  const plannedReview = await save('planned-review.json', { tags: ['technology'], published: '2026-12-06',
    summary: '测试系列绑定。', seriesPlacement: 'bind' })
  const reviewArgs = ['review', packet, '--private', area, '--review', plannedReview]
  assert.match(command(...reviewArgs, '--draft', wrong, '--out', join(area, 'wrong-candidate')).stderr, /系列与篇次/)
  const draft = await save('planned-draft.md', '---\nseries:\n  title: invisible-infrastructure\n  order: 2\n---\n\n# 计划篇新稿\n\n这是计划篇的独立正文。\n')
  const ready = join(area, 'planned-candidate')
  const reviewed = cli(...reviewArgs, '--draft', draft, '--out', ready)
  assert.equal(reviewed.state, 'ready')
  const revisedSeries = await json(join(ready, 'series', series + '.json'))
  assert.deepEqual(revisedSeries.entries[1], { id: 'planned-third-topic', book: reviewed.book })
  const escaped = join(area, 'escape')
  await symlink(content, escaped)
  assert.equal(command(...args, '--out', join(escaped, 'private.json')).status, 1)
})

test('媒体审批与缓存缺失、真实部分推送和批次恢复进入同一查询', async (t) => {
  const { cli, area, cwd, remote, base, content, save } = await setup(t)
  const bookFolder = join(area, 'books', heat)
  await mkdir(bookFolder, { recursive: true })
  const cache = join(area, 'cache')
  const image = 'street.webp'
  await cp(join(content, 'books', heat, 'media', 'tree-lined-street.webp'), join(area, image))
  const request = await save('images.json', { format: 'shuyu-media-requests-v1', images: [{ href: image, attachment: image, kind: 'generated' }] })
  const path = join(bookFolder, 'media-report.json')
  const { items } = await prepareMedia({ input: request, out: path, cache })
  const item = items[0]!
  assert.equal(item.status, 'review')
  if (item.status !== 'review') throw new Error('Missing media evidence')
  const status = (...args: string[]) => cli('status', '--book', heat, '--private', area, '--git-only', ...args)
  assert.equal(status().books[0].editorial.mediaRequests.items[0].state, 'needs-review')
  const approvals = await save('approval.json', { format: 'shuyu-media-approvals-v1',
    images: [{ href: image, approval: item.approval, kind: 'generated', credit: '已公开的场景示意' }] })
  const review = join(bookFolder, 'media-review.json')
  await registerMedia({ report: path, approvals, out: review, cache })
  assert.equal(status().books[0].editorial.mediaRequests.items[0].state, 'registered-candidate')
  await rm(join(bookFolder, (await json(review)).images[image].file))
  assert.equal(status().books[0].editorial.mediaRequests.items[0].state, 'missing-file')

  const work = join(content, 'books', heat, 'book.json')
  const book = await json(work)
  book.title.zh += '（验收副本）'
  await writeFile(work, JSON.stringify(book))
  git(cwd, ['switch', '-c', 'staging/' + heat])
  git(cwd, ['add', 'content'])
  git(cwd, ['commit', '-m', 'Test publishing content'])
  git(cwd, ['push', 'origin', 'HEAD'])
  const bundle = join(area, 'manuscript.json')
  await exportBundle(cwd, heat, base, 'HEAD', bundle)
  const plans = join(area, 'plans')
  await mkdir(plans)
  const plan = await makePlan(cwd, 'origin', [bundle], join(plans, 'batch.json'))
  assert.equal(status().publication.batches[0].stage, 'not-pushed')
  const hook = join(remote, 'hooks/update')
  await writeFile(hook, '#!/bin/sh\n[ "$1" != refs/heads/main ]\n', { mode: 0o755 })
  assert.throws(() => applyPlan(cwd, plan, plan.approval))
  assert.equal(status().publication.batches[0].stage, 'publish-only')
  await rm(hook)
  assert.equal(applyPlan(cwd, plan, plan.approval).sha, plan.target)
  assert.equal(status().publication.batches[0].stage, 'recorded')
  const source = execFileSync('git', ['show', plan.target + ':content/books/' + heat + '/book.json'],
    { cwd, encoding: 'utf8' })
  assert.match(source, /验收副本/)
})
