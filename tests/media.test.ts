import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import sharp from 'sharp'
import { compileAuthoring } from '../scripts/authoring/compile'
import { commonsClient, commonsTitle } from '../scripts/media/commons'
import { maxImageBytes, MediaError } from '../scripts/media/contracts'
import { prepareMedia, registerMedia } from '../scripts/media/pipeline'

const source = 'https://commons.wikimedia.org/wiki/File:Image_test.png'
const original = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Image_test.png'
const thumb = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Image_test.png/2400px-Image_test.png'
const input = { format: 'shuyu-media-requests-v1', images: [{ href: source }] }
const json = async (file: string) => JSON.parse(await readFile(file, 'utf8'))

async function demo(color = '#123456') {
  return sharp({ create: { width: 32, height: 24, channels: 3, background: color } }).png().toBuffer()
}

async function setup(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'shuyu-media-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = (name: string) => join(root, name)
  const put = async (name: string, value: unknown) => {
    const path = file(name)
    await writeFile(path, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value))
    return path
  }
  return { file, put, cache: file('cache') }
}

function wikimedia(bytes: Buffer, change: Record<string, unknown> = {}, revision = 99) {
  return Response.json({ query: { pages: [{
    title: 'File:Image test.png', pageid: 84, lastrevid: revision,
    imageinfo: [{
      url: original + '?utm_source=commons', descriptionurl: source,
      sha1: createHash('sha1').update(bytes).digest('hex'), timestamp: '2020-01-01T03:04:05Z',
      mime: 'image/png', width: 32, height: 24, size: bytes.length, user: 'Uploader',
      extmetadata: {
        Artist: { value: '<b>Example Author</b> <a href="https://example.org/artist">profile</a>', source: 'commons-desc-page' },
        LicenseShortName: { value: 'CC BY 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0/' },
      }, ...change,
    }],
  }] } })
}

function pngResponse(bytes: Buffer) {
  return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } })
}

test('作者稿图片请求经 Commons、版本核对与批准后进入馆藏，同字节可跨稿复用', async (t) => {
  const { file, put, cache } = await setup(t)
  const catalogue = file('content')
  await cp('tests/fixtures/content', catalogue, { recursive: true })
  const draft = await put('draft.md', '# 一个观测例子\n\n这张照片用于核对位置。\n\n![' +
    '图像的替代说明](' + source + ')\n\n*图注：观测位置示意。*\n')
  const editor = await put('review.json', { summary: '用于验证入库。', tags: ['natural-science'], published: '2026-12-05' })
  const pending = file('pending')
  const onHold = await compileAuthoring({ zh: draft, review: editor, out: pending, content: catalogue })
  assert.ok(onHold.issues.some((issue) => issue.code === 'image-file-review'))

  const bytes = await demo()
  const api = async (url: string | URL | Request, init?: RequestInit) => {
    const target = new URL(String(url))
    assert.equal(init?.redirect, 'manual')
    return target.pathname.endsWith('/api.php') ? wikimedia(bytes) : pngResponse(bytes)
  }
  const reportPath = file('report.json')
  const result = await prepareMedia({ input: join(pending, 'report.json'), out: reportPath, cache, fetchImpl: api })
  const [image] = result.items
  assert.equal(image?.status, 'review')
  assert.equal(image!.uses[0]!.line, 5)
  assert.ok(image?.status === 'review' && image.snapshot.origin.provider === 'commons')
  assert.equal(image.snapshot.origin.evidence.Artist?.text, 'Example Author profile')
  assert.deepEqual(image.snapshot.origin.evidence.Artist?.links, ['https://example.org/artist'])
  assert.equal(image.snapshot.origin.originalUrl, original)
  assert.equal(image.snapshot.origin.pageRevision, 99)
  assert.equal(image.snapshot.image.width, 32)

  const empty = await put('no-approvals.json', { format: 'shuyu-media-approvals-v1', images: [] })
  const partial = await registerMedia({ report: reportPath, approvals: empty, cache, out: file('incomplete.json') })
  assert.deepEqual(partial, { status: 'pending', missing: [source], registered: 0 })
  await assert.rejects(readFile(file('incomplete.json')), { code: 'ENOENT' })
  const approvals = await put('approvals.json', { format: 'shuyu-media-approvals-v1', images: [{
    href: source, approval: image.approval, kind: 'documentary', credit: 'Example Author · CC BY 4.0',
  }] })

  await mkdir(file('handoff'))
  const reviewResult = file('handoff/review.json')
  const approved = await registerMedia({ report: reportPath, approvals, cache, review: editor, out: reviewResult })
  assert.deepEqual(approved, { status: 'ready', missing: [], registered: 1 })
  const out = file('accepted')
  const accepted = await compileAuthoring({ zh: draft, review: reviewResult, out, content: catalogue })
  assert.deepEqual(accepted.issues, [])
  const bookDir = join(out, 'books', accepted.book!)
  const book = await json(join(bookDir, 'book.json'))
  assert.equal(book.assets[0].sourceUrl, source)
  assert.equal(book.assets[0].credit, '纪实资料 · Example Author · CC BY 4.0')
  assert.equal(book.chapters[0].figures[0].asset, book.assets[0].id)
  assert.deepEqual(await readFile(join(bookDir, book.assets[0].file)),
    await readFile(join(cache, 'objects', image.snapshot.image.sha256 + '.webp')))
  await cp(bookDir, join(catalogue, 'books', book.id), { recursive: true })
  assert.match(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/content.ts', 'check', '--content', catalogue], {
    stdio: 'pipe', encoding: 'utf8',
  }), /4 个书目，5 章/)

  const called = async () => { throw new Error('Cache should serve the next draft') }
  await prepareMedia({ input: join(pending, 'report.json'), out: file('cached.json'), cache, fetchImpl: called })
  assert.equal(await readFile(file('cached.json'), 'utf8'), await readFile(reportPath, 'utf8'))
  const local = await put('same.png', bytes)
  const attachments = await put('local.json', {
    format: input.format, images: [{ href: 'other-work.png', attachment: 'same.png', sourceUrl: 'https://example.org/archive' }],
  })
  assert.ok(local)
  const second = await prepareMedia({ input: attachments, out: file('local-out.json'), cache, fetchImpl: called })
  const record = second.items[0]
  assert.ok(record?.status === 'review' && record.snapshot.origin.provider === 'local')
  assert.equal(record.snapshot.origin.sourceUrl, 'https://example.org/archive')
  assert.equal(record.snapshot.image.sha256, image.snapshot.image.sha256)
  assert.equal((await readdir(join(cache, 'objects'))).length, 1)
  const credit2 = await put('credits2.json', { format: 'shuyu-media-approvals-v1', images: [{
    href: record.href, approval: record.approval, kind: 'scientific', credit: 'Archive · 已复核使用条件',
  }] })
  await registerMedia({ report: file('local-out.json'), approvals: credit2, cache, out: file('local-review.json') })
  assert.equal((await json(file('local-review.json'))).images['other-work.png'].credit, '科学示意 · Archive · 已复核使用条件')
})

test('高清图片由服务端缩放，刷新后保留上版证据，旧批准不能用于新版本', async (t) => {
  const { file, put, cache } = await setup(t)
  const plan = await put('plan.json', input)
  let bytes = await demo()
  let revision = 99
  const calls: string[] = []
  const fetchImpl = async (url: string | URL | Request) => {
    const target = new URL(String(url))
    calls.push(target.pathname)
    return target.pathname.endsWith('/api.php')
      ? wikimedia(bytes, {
        width: 24_000, height: 11_000, size: maxImageBytes + 1,
        thumburl: thumb, thumbwidth: 2400, thumbheight: 1100, thumbmime: 'image/png',
      }, revision)
      : pngResponse(bytes)
  }
  const first = (await prepareMedia({ input: plan, cache, out: file('first.json'), fetchImpl })).items[0]
  assert.ok(first?.status === 'review' && first.snapshot.origin.provider === 'commons')
  assert.equal(first.snapshot.origin.rendition, 'thumbnail')
  assert.deepEqual(calls, ['/w/api.php', new URL(thumb).pathname, '/w/api.php'])
  const approvals = await put('approval.json', { format: 'shuyu-media-approvals-v1', images: [{
    href: source, approval: first.approval, kind: 'documentary', credit: 'Approved first edition',
  }] })
  calls.length = 0
  await prepareMedia({ input: plan, cache, out: file('same.json'), fetchImpl, refresh: true })
  assert.equal(await readFile(file('same.json'), 'utf8'), await readFile(file('first.json'), 'utf8'))
  assert.deepEqual(calls, ['/w/api.php'])
  bytes = await demo('#ffaa00')
  revision += 1
  const secondFile = file('second.json')
  const newer = (await prepareMedia({ input: plan, cache, out: secondFile, fetchImpl, refresh: true })).items[0]
  assert.ok(newer?.status === 'review' && newer.snapshot.origin.provider === 'commons')
  assert.equal(newer.snapshot.origin.pageRevision, revision)
  assert.notEqual(newer.snapshot.image.sha256, first.snapshot.image.sha256)
  assert.notEqual(newer.approval, first.approval)
  assert.deepEqual(await json(join(cache, 'versions', newer.previous! + '.json')), (await json(file('first.json'))).items[0].snapshot)
  calls.length = 0
  revision += 1
  const metadataOnly = (await prepareMedia({ input: plan, cache, out: file('metadata.json'), fetchImpl, refresh: true })).items[0]
  assert.ok(metadataOnly?.status === 'review')
  assert.equal(metadataOnly.snapshot.image.sha256, newer.snapshot.image.sha256)
  assert.notEqual(metadataOnly.approval, newer.approval)
  assert.deepEqual(calls, ['/w/api.php'])
  await assert.rejects(registerMedia({ report: secondFile, approvals, cache, out: file('wrong.json') }), { code: 'approval-mismatch' })
})

test('拒绝不安全地址、跳转、超额与错误 MIME，检测流中断', async () => {
  for (const url of ['file:///tmp/image.png', 'https://127.0.0.1/wiki/File:A.png', 'https://[::1]/wiki/File:A.png',
    'https://commons.wikimedia.org.evil.test/wiki/File:A.png', 'https://user@commons.wikimedia.org/wiki/File:A.png']) {
    assert.throws(() => commonsTitle(url), { code: 'unsafe-url' })
  }
  assert.throws(() => commonsTitle(source + '?oldid=123'), { code: 'historical-url' })
  assert.equal(commonsTitle('https://commons.wikimedia.org/wiki/Special:FilePath/Image_test.png'), 'File:Image test.png')

  const image = await demo()
  const run = async (body: () => Response) => {
    const client = commonsClient(async (url) => String(url).includes('/api.php') ? wikimedia(image) : body())
    return client.download(await client.resolve('File:Image test.png', 2400))
  }
  await assert.rejects(run(() => new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/latest' } })), { code: 'unsafe-url' })
  await assert.rejects(run(() => new Response(null, { status: 302, headers: { location: original } })), { code: 'redirect-limit' })
  assert.deepEqual(await run(() => pngResponse(image)), image)
  await assert.rejects(run(() => new Response('<html>not an image</html>', { headers: { 'content-type': 'text/html' } })), { code: 'unexpected-mime' })
  await assert.rejects(run(() => new Response('x', { headers: { 'content-type': 'image/png', 'content-length': String(maxImageBytes + 1) } })), { code: 'byte-limit' })
  const tooLarge = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(maxImageBytes + 1)); controller.close() },
  })
  await assert.rejects(run(() => new Response(tooLarge, { headers: { 'content-type': 'image/png' } })), { code: 'byte-limit' })
  const interrupted = new ReadableStream({
    start(controller) { controller.error(new Error('network reset')) },
  })
  await assert.rejects(run(() => new Response(interrupted, { headers: { 'content-type': 'image/png' } })), { code: 'interrupted-download' })
})

test('批量重试沿用成功缓存，缺核心图不能登记，补充图可延后', async (t) => {
  const { file, put, cache } = await setup(t)
  const bytes = await demo()
  const plan = await put('list.json', { format: input.format, images: [
    { href: source }, { href: 'lost.png', attachment: 'lost.png' },
    { href: 'extra.png', attachment: 'extra.png', required: false },
  ] })
  let calls = 0
  const fetchImpl = async (url: string | URL | Request) => {
    calls++
    return String(url).includes('/api.php') ? wikimedia(bytes) : pngResponse(bytes)
  }
  const out = file('first.json')
  const report = await prepareMedia({ input: plan, out, cache, fetchImpl })
  assert.deepEqual(report.items.map((x) => x.status), ['review', 'pending', 'pending'])
  const main = report.items[0]!
  assert.equal(main.status, 'review')
  const planReview = await put('a.json', { format: 'shuyu-media-approvals-v1', images: [{
    href: source, approval: main.approval, kind: 'documentary', credit: '已复核首次图片',
  }] })
  const partial = await registerMedia({ report: out, approvals: planReview, out: file('none.json'), cache })
  assert.deepEqual(partial.missing, ['lost.png'])
  await put('lost.png', bytes)
  const retryPath = file('retry.json')
  const retry = await prepareMedia({ input: plan, out: retryPath, cache, fetchImpl })
  assert.deepEqual(retry.items.map((x) => x.status), ['review', 'review', 'pending'])
  assert.equal(calls, 2)
  const second = retry.items[1]!
  assert.equal(second.status, 'review')
  const approved = await json(planReview)
  approved.images.push({ href: 'lost.png', approval: second.approval, kind: 'reconstruction', credit: '人工复原示意' })
  await writeFile(planReview, JSON.stringify(approved))
  const reviewFile = file('review.json')
  const result = await registerMedia({ report: retryPath, approvals: planReview, out: reviewFile, cache })
  assert.equal(result.registered, 2)
  assert.equal(Object.hasOwn((await json(reviewFile)).images, 'extra.png'), false)
  await assert.rejects(registerMedia({ report: retryPath, approvals: planReview, out: reviewFile, cache }), { code: 'output-exists' })
  await writeFile(join(cache, 'objects', second.snapshot.image.sha256 + '.webp'), 'cache tampered')
  await assert.rejects(registerMedia({ report: retryPath, approvals: planReview, out: file('tampered.json'), cache }), { code: 'missing-cache' })
})

test('附件越界、损坏图片和伪造原图版本均隔离', async (t) => {
  const { file, put, cache } = await setup(t)
  const bytes = await demo()
  await put('outside.png', bytes)
  await mkdir(file('plan'))
  await symlink(file('outside.png'), file('plan/link.png'))
  await put('plan/bad.png', Buffer.concat([bytes.subarray(0, 31), Buffer.alloc(8)]))
  await put('plan/html.png', '<html>renamed source page</html>')
  const plan = await put('plan/input.json', { format: input.format, images: [
    { href: 'outside', attachment: '../outside.png' }, { href: 'link', attachment: 'link.png' },
    { href: 'bad', attachment: 'bad.png' }, { href: 'html', attachment: 'html.png' }, { href: source },
  ] })
  const result = await prepareMedia({ input: plan, out: file('out.json'), cache,
    fetchImpl: async (url) => String(url).includes('/api.php') ? wikimedia(bytes) : pngResponse(await demo('#654321')) })
  assert.deepEqual(result.items.map((item) => item.status === 'review' ? 'ready-to-review' : item.code),
    ['unsafe-path', 'unsafe-path', 'invalid-image', 'invalid-image', 'version-mismatch'])
  assert.equal((await readdir(join(cache, 'objects'))).length, 0)
  await symlink(file('plan'), file('cache-link'))
  await assert.rejects(prepareMedia({ input: plan, out: file('bad-cache.json'), cache: file('cache-link') }),
    (err: unknown) => err instanceof MediaError && err.code === 'unsafe-path')
})
