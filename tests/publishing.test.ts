import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { promisify } from 'node:util'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { applyPlan, importPlan, loadPlan, makePlan, publicationState, retryPublication } from '../scripts/publishing/batch'
import { exportBundle, loadBundle } from '../scripts/publishing/bundles'
import { changed, git, remoteHeads } from '../scripts/publishing/git'
import { bookVersion, editionName, matchedEdition } from '../scripts/epub-version'
import type { Book, Chapter } from '../src/lib/content-types'

const standard = 'standard-time'
const subsea = 'subsea-networks'
const catalogue = (id: string) => 'content/books/' + id + '/book.json'
const json = async (path: string) => JSON.parse(await readFile(path, 'utf8'))
const publishRepo = 'https://github.com/example/isolated-shuyu.git'

async function setup(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'shuyu-batch-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const local = join(root, 'local')
  const remote = join(root, 'remote.git')
  await mkdir(local)
  await mkdir(remote)
  await cp('tests/fixtures/content', join(local, 'content'), { recursive: true })
  git(remote, ['init', '--bare', '-b', 'main'])
  git(local, ['init', '-b', 'main'])
  git(local, ['config', 'user.name', 'Publisher Test'])
  git(local, ['config', 'user.email', 'publisher@example.org'])
  git(local, ['config', 'url.' + remote + '.insteadOf', publishRepo])
  git(local, ['remote', 'add', 'origin', publishRepo])
  git(local, ['add', '.'])
  git(local, ['commit', '-m', 'Fixture catalogue'])
  const base = git(local, ['rev-parse', 'HEAD'])
  git(local, ['push', 'origin', 'main', 'main:publish'])
  const out = (file: string) => join(root, file)
  async function modify(book: string, title: string, alias: string, foreign?: string) {
    git(local, ['switch', '--detach', base])
    const path = join(local, catalogue(book))
    const data = await json(path)
    data.title.zh += title
    if (data.category) {
      delete data.category
      data.tags = ['standard-time', 'railways', 'institutions']
    }
    data.tags.push('test-batch')
    await writeFile(path, JSON.stringify(data))
    const tagPath = join(local, 'content/tags.json')
    const tags = await json(tagPath)
    tags.push({ id: 'test-batch', label: '同批标签', parent: 'technology', aliases: [alias] })
    await writeFile(tagPath, JSON.stringify(tags))
    if (foreign) await writeFile(join(local, foreign), 'private extra file')
    git(local, ['add', '.'])
    git(local, ['commit', '-m', 'Revise ' + book])
    return git(local, ['rev-parse', 'HEAD'])
  }
  const exportOne = async (book: string, source: string, filename: string) => {
    const path = out(filename)
    await exportBundle(local, book, base, source, path)
    return path
  }
  return { local, remote, out, base, modify, exportOne }
}

test('两篇稿件一次快进，标签确定性合并，重复执行与导入不重复写入', async (t) => {
  const { local, out, base, modify, exportOne } = await setup(t)
  const first = await exportOne(standard, await modify(standard, '（新）', '时钟来源'), 'standard.json')
  const second = await exportOne(subsea, await modify(subsea, '（另版）', '海缆来源'), 'subsea.json')
  const single = await makePlan(local, 'origin', [first], out('one.json'))
  assert.equal(importPlan(local, single, single.approval).target, single.target)
  assert.equal(remoteHeads(local, 'origin').main, base)
  const plan = await makePlan(local, 'origin', [second, first, first], out('plan.json'))
  assert.deepEqual(plan.books.map(({ book }) => book), [standard, subsea])
  assert.throws(() => applyPlan(local, plan, 'wrong'), /批准摘要/)
  assert.equal(publicationState(local, plan, true).stage, 'not-pushed')
  assert.equal(applyPlan(local, plan, plan.approval).main, plan.target)
  assert.equal(applyPlan(local, await loadPlan(local, out('plan.json')), plan.approval).main, plan.target)
  assert.equal(git(local, ['rev-list', '--count', base + '..' + plan.target]), '1')
  assert.deepEqual(new Set(changed(local, base, plan.target)), new Set([catalogue(standard), catalogue(subsea), 'content/tags.json']))
  const rows = JSON.parse(git(local, ['show', plan.target + ':content/tags.json']))
  assert.deepEqual(rows.find((item: { id: string }) => item.id === 'test-batch').aliases, ['时钟来源', '海缆来源'])
  const again = await makePlan(local, 'origin', [first, second], out('again.json'))
  assert.equal(again.main, plan.target)
  assert.equal(again.target, plan.target)
  assert.equal(applyPlan(local, again, again.approval).status, 'already-present')
})

test('确认部分推送、main 并发前移和恢复批次，档案越界及同书冲突停止', async (t) => {
  const { local, remote, out, base, modify, exportOne } = await setup(t)
  const first = await exportOne(standard, await modify(standard, '（新）', '时钟数据'), 'first.json')
  const conflict = await exportOne(standard, await modify(standard, '（另一版）', '时钟数据'), 'conflict.json')
  await assert.rejects(makePlan(local, 'origin', [first, conflict], out('bad-plan.json')), /同书/)
  const unsafeSource = await modify(subsea, '（新）', '海缆资料', 'private.txt')
  await assert.rejects(exportOne(subsea, unsafeSource, 'unsafe.json'), /其他变动/)
  const invalid = await json(first)
  invalid.changes[0].path = 'content/books/standard-time/media/../../private.txt'
  await writeFile(out('malicious.json'), JSON.stringify(invalid))
  await assert.rejects(loadBundle(local, out('malicious.json')), /越界/)
  const plan = await makePlan(local, 'origin', [first], out('plan.json'))
  const hook = join(remote, 'hooks/update')
  await writeFile(hook, '#!/bin/sh\n[ "$1" != refs/heads/main ]\n', { mode: 0o755 })
  assert.throws(() => applyPlan(local, plan, plan.approval), /failed|rejected/i)
  assert.equal(publicationState(local, plan, true).stage, 'publish-only')
  assert.equal(remoteHeads(local, 'origin').main, base)
  await rm(hook)
  git(local, ['switch', '--detach', base])
  await writeFile(join(local, 'CONCURRENT.md'), 'A different approved update\n')
  git(local, ['add', 'CONCURRENT.md'])
  git(local, ['commit', '-m', 'Advance main independently'])
  const moved = git(local, ['rev-parse', 'HEAD'])
  git(local, ['push', 'origin', 'HEAD:main'])
  assert.throws(() => applyPlan(local, plan, plan.approval), /main 已前移/)
  const recovered = await makePlan(local, 'origin', [first], out('resumed.json'), plan)
  assert.equal(recovered.recovered, plan.target)
  assert.equal(recovered.main, moved)
  assert.deepEqual(new Set(changed(local, moved, recovered.target)), new Set([catalogue(standard), 'content/tags.json']))
  assert.equal(applyPlan(local, recovered, recovered.approval).main, recovered.target)
  assert.equal(git(local, ['show', recovered.target + ':CONCURRENT.md']), 'A different approved update')
})

test('按构建、部署与验收阶段报告状态并只重试原运行的失败任务', async (t) => {
  const { local, out, modify, exportOne } = await setup(t)
  const input = await exportOne(standard, await modify(standard, '（新）', '时钟资料'), 'book.json')
  const plan = await makePlan(local, 'origin', [input], out('plan.json'))
  applyPlan(local, plan, plan.approval)
  const bin = out('bin')
  await mkdir(bin)
  const path = process.env.PATH
  process.env.PATH = bin + ':' + path
  t.after(() => { process.env.PATH = path })
  await writeFile(join(bin, 'gh'), `#!/usr/bin/env node
const fs = require('fs');
const root = ${JSON.stringify(out(''))};
const args = process.argv.slice(2);
if (args[0] === 'run' && args[1] === 'list') {
  console.log(JSON.stringify([{ databaseId: 123, status: 'completed', conclusion: 'failure',
    headSha: ${JSON.stringify(plan.target)}, url: 'https://example.org/run/123' }]));
} else if (args[0] === 'run' && args[1] === 'view') {
  const phase = fs.readFileSync(root + '/phase', 'utf8');
  console.log(JSON.stringify({ jobs: ['build', 'deploy', 'verify'].map(name =>
    ({ name, status: 'completed', conclusion: name === phase ? 'failure' : 'success' })) }));
} else fs.writeFileSync(root + '/arguments', JSON.stringify(args));
`, { mode: 0o755 })
  for (const stage of ['build', 'deploy', 'verify']) {
    await writeFile(out('phase'), stage)
    assert.equal(publicationState(local, plan).stage, stage + '-failed')
    const retried = retryPublication(local, plan, plan.approval)
    assert.ok('retried' in retried && retried.retried === 'failed-jobs')
    assert.deepEqual(await json(out('arguments')), ['run', 'rerun', '123', '--repo', 'example/isolated-shuyu', '--failed'])
  }
  assert.equal(remoteHeads(local, 'origin').main, plan.target)
})

test('Pages 验证比较实际线上资源字节，目录 SHA 相同也能发现正文不一致', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'shuyu-verify-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const revision = 'a'.repeat(40)
  const catalog = JSON.stringify({ revision, books: [] })
  const original = JSON.stringify({ text: '正确正文' })
  let chapter = original
  const server = createServer((request, response) => {
    response.end(request.url?.startsWith('/library/catalog.json') ? catalog : chapter)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close() })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const files = [['library/catalog.json', catalog], ['library/books/demo/body.json', original]].map(([path, body]) => ({
    path, bytes: Buffer.byteLength(body!), sha256: createHash('sha256').update(body!).digest('hex'),
  }))
  const manifest = join(root, 'manifest.json')
  await writeFile(manifest, JSON.stringify({ revision, books: ['demo'], files }))
  const verify = () => promisify(execFile)(process.execPath, ['scripts/verify-publication.mjs',
    'http://127.0.0.1:' + address.port, revision, '--manifest', manifest], { timeout: 5000 })
  assert.match((await verify()).stdout, /实际资源字节/)
  chapter = JSON.stringify({ text: '错版正文' })
  await assert.rejects(verify(), /线上文件和该 SHA 构建产物不一致/)
})

test('EPUB 版本身份同时受正文和图像字节影响', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'shuyu-edition-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const cover = { id: 'cover', src: 'cover.webp', small: 'cover-small.webp', width: 10, height: 10,
    alt: { zh: '封面' }, caption: { zh: '示意' }, credit: '演练' }
  const book: Book = { id: 'demo', title: { zh: '版本验证' }, description: { zh: '演练' }, published: '2026-12-05',
    tags: [], featured: false, chapters: [], cover }
  const chapter: Chapter = { id: 'body', bookId: book.id, title: book.title, description: '', sources: [],
    blocks: [{ id: 'one', zh: { html: '<p>原稿。</p>', text: '原稿。', heading: null, version: 'one' },
      translation: 'missing', figures: [], links: [], glossaryContext: {} }] }
  await writeFile(join(root, cover.src), 'first cover')
  const version = await bookVersion(root, book, [chapter])
  const sha256 = 'a'.repeat(64)
  const entry = { source: version, sourceCommit: 'b'.repeat(40),
    editions: { zh: { name: editionName(book.id, 'zh', version, sha256), bytes: 11, sha256 } } }
  assert.equal(matchedEdition(book.id, version, entry), entry)
  await writeFile(join(root, cover.src), 'changed cover')
  assert.equal(matchedEdition(book.id, await bookVersion(root, book, [chapter]), entry), undefined)
  await writeFile(join(root, cover.src), 'first cover')
  chapter.blocks[0]!.zh.html = '<p>正文已变。</p>'
  assert.equal(matchedEdition(book.id, await bookVersion(root, book, [chapter]), entry), undefined)
})
