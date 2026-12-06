import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { compileAuthoring } from '../scripts/authoring/compile'
import { parseDraft } from '../scripts/authoring/parse'
import { splitBlocks } from '../scripts/blocks'
import { createCompiler } from '../scripts/markdown'
import { bookSpec, translationSpec } from '../scripts/spec'
import { sourceVersion, translationQueue } from '../scripts/translation'
import { makeAnchor, resolveAnchor } from '../src/lib/anchors'
import { bookProgress } from '../src/lib/personal'
import type { Block, Book } from '../src/lib/content-types'

const read = (file: string) => readFile(file, 'utf8')
const json = async (file: string) => JSON.parse(await read(file))
const check = (content: string) => execFileSync(process.execPath, ['--import', 'tsx', 'scripts/content.ts', 'check', '--content', content],
  { stdio: 'pipe', encoding: 'utf8' })
const fresh = { tags: ['natural-science'], published: '2026-12-05', summary: '资料整理与验收示例。' }

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'shuyu-authoring-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const content = join(dir, 'content')
  await cp('tests/fixtures/content', content, { recursive: true })
  const output = (name: string) => join(dir, name)
  const save = async (name: string, data: unknown) => {
    const path = output(name)
    await writeFile(path, typeof data === 'string' ? data : JSON.stringify(data))
    return path
  }
  return { content, output, save }
}

function resultBook(out: string, book: string | undefined) {
  assert.ok(book)
  return join(out, 'books', book)
}

test('真实地质馆藏示例编译为带媒体、共用 ID、脚注及系列计划位的双语新稿', async (t) => {
  const { content, output, save } = await workspace(t)
  const zh = 'content/examples/authoring-v1.md'
  const ja = 'content/examples/authoring-v1.ja.md'
  const sample = bookSpec.parse(await json('content/books/hadean-zircon-water/book.json'))
  const draft = parseDraft(await read(zh), zh)
  const translation = parseDraft(await read(ja), ja)
  const image = draft.chapters[0]!.blocks[0]!.images[0]!
  const source = sample.sources.find(({ id }) => id === 'jack-hills-location-source')!
  const asset = sample.assets.find(({ id }) => id === 'jack-hills-location')!
  const name = 'test-deep-time'
  await mkdir(join(content, 'series'), { recursive: true })
  const manifest = join(content, 'series', name + '.json')
  await writeFile(manifest, JSON.stringify({
    id: name, title: { zh: draft.meta.series!.title }, description: { zh: '系列测试' },
    entries: [1, 2, 3].map((number) => ({ id: 'slot-' + number, planned: { title: { zh: '计划' + number } } })),
  }))
  const reviewData = {
    ...fresh,
    images: { [image.href]: { credit: asset.credit, sourceUrl: source.url } },
    sources: sample.sources.filter(({ id }) => id === 'wilde-2001' || id === source.id).map(({ id: _id, ...data }) => data),
    japanese: Object.fromEntries(translation.chapters[0]!.blocks.map((block, index) => [block.line, draft.chapters[0]!.blocks[index]!.line])),
    seriesPlacement: 'bind',
  }
  const review = await save('review.json', reviewData)
  const out = output('first')
  const report = await compileAuthoring({ zh, ja, out, content, review })
  assert.deepEqual(report.issues, [])
  const base = resultBook(out, report.book)
  const book = bookSpec.parse(await json(join(base, 'book.json')))
  const chapter = book.chapters[0]!
  const docPath = (language: string) => join(base, 'chapters', chapter.id, language + '.md')
  const chinese = splitBlocks(await read(docPath('zh')), docPath('zh'))
  const japanese = splitBlocks(await read(docPath('ja')), docPath('ja'))
  assert.deepEqual(chinese.blocks.map(({ id }) => id), japanese.blocks.map(({ id }) => id))
  assert.equal(chapter.figures[0]?.block, chinese.blocks[0]?.id)
  assert.ok(book.assets[0]?.alt.ja)
  assert.equal(book.assets[0]?.sourceUrl, source.url)
  assert.equal(chapter.sources.length, 2)
  assert.match(chinese.references, /\[\^study\]/)
  assert.equal(report.series?.changed, true)
  await cp(join(out, 'series', name + '.json'), manifest)
  assert.deepEqual((await json(manifest)).entries[2], { id: 'slot-3', book: book.id })
  await cp(base, join(content, 'books', book.id), { recursive: true })
  assert.match(check(content), /4 个书目，5 章/)

  const again = await compileAuthoring({ zh, ja, out: output('repeat'), content, review, base, state: join(out, 'state.json') })
  assert.deepEqual(again.issues, [])
  assert.deepEqual(again.changes, [])
  assert.deepEqual(again.identity.map((entry) => entry.blocks.map(({ id }) => id)),
    report.identity.map((entry) => entry.blocks.map(({ id }) => id)))
  assert.equal(again.series?.changed, false)
  assert.equal(await read(join(output('repeat'), 'state.json')), await read(join(out, 'state.json')))
  const invalid = await save('bad-alignment.json', { ...reviewData, japanese: {} })
  const incomplete = await compileAuthoring({ zh, ja, out: output('incomplete'), content, review: invalid, base, state: join(out, 'state.json') })
  assert.ok(incomplete.issues.some((item) => item.code === 'translation-alignment'))
  assert.deepEqual(await readdir(output('incomplete')), ['report.json'])
  const withoutMedia = await save('missing-media.json', { ...reviewData, images: { [image.href]: { file: 'missing.jpg' } } })
  const missing = await compileAuthoring({ zh, out: output('missing'), content, review: withoutMedia })
  assert.ok(missing.issues.some((item) => item.code === 'image-file-review'))
  assert.equal(missing.images[0]?.href, image.href)
})

test('已有《海底的互联网》多章修订保留标注、阅读进度和独立译文', async (t) => {
  const { content, output, save } = await workspace(t)
  const base = join(content, 'books', 'subsea-networks')
  const book = bookSpec.parse(await json(join(base, 'book.json')))
  const contents = await Promise.all(book.chapters.map(async ({ id, title }) => {
    const dir = join(base, 'chapters', id)
    const doc = splitBlocks(await read(join(dir, 'zh.md')), id)
    const ja = await read(join(dir, 'ja.md'))
    const meta = translationSpec.parse(await json(join(dir, 'ja.meta.json')))
    meta.source = Object.fromEntries(doc.blocks.map((block) => [block.id, sourceVersion(block.markdown, doc.references)]))
    const stamp = JSON.stringify(meta) + '\n'
    await writeFile(join(dir, 'ja.meta.json'), stamp)
    return { id, title: title.zh, doc, ja, stamp, meta,
      blocks: doc.blocks.map((block) => block.markdown.replace(/^## /gm, '### ')) }
  }))
  const draft = (sections: string[][], refs: string[]) => [
    '---\nstructure: chapters\n---\n\n# ' + book.title.zh,
    ...contents.map(({ title }, i) => ['## ' + title, ...sections[i]!].join('\n\n')),
    ...refs.filter(Boolean),
  ].join('\n\n') + '\n'
  const sections = contents.map(({ blocks }) => blocks)
  const refs = contents.map(({ doc }) => doc.references)
  const first = output('adopt')
  const adopted = await compileAuthoring({ zh: await save('first.md', draft(sections, refs)), out: first, content, base, adopt: true })
  assert.deepEqual(adopted.issues, [])
  assert.deepEqual(adopted.identity.flatMap((item) => item.blocks.map(({ id }) => id)), contents.flatMap(({ doc }) => doc.blocks.map(({ id }) => id)))
  const firstBase = resultBook(first, adopted.book)
  const firstZh = [...sections[0]!]
  const untouched = firstZh[1]!
  const revisedText = untouched.replace('玻璃怎样传递消息', '玻璃如何把消息送过海') + '\n\n这是追加的兼容性测试句。'
  firstZh.splice(1, 1)
  firstZh.splice(2, 0, revisedText, '### 传输设备补记\n\n这里插入一节。')
  const reviewed = await save('reorder.md', draft([firstZh, sections[1]!], refs))
  const editedLine = parseDraft(await read(reviewed), reviewed).chapters[0]!.blocks[2]!.line
  const review = await save('match.json', { blockIds: { [editedLine]: 'glass' } })
  const next = output('revised')
  const state = join(first, 'state.json')
  const revised = await compileAuthoring({ zh: reviewed, out: next, content, base: firstBase, state, review })
  assert.deepEqual(revised.issues, [])
  const nextBase = resultBook(next, revised.book)
  const one = contents[0]!
  const current = join(nextBase, 'chapters', one.id)
  const chinese = splitBlocks(await read(join(current, 'zh.md')), one.id)
  const japanese = splitBlocks(await read(join(current, 'ja.md')), one.id)
  const versions = translationSpec.parse(await json(join(current, 'ja.meta.json')))
  assert.equal(await read(join(current, 'ja.md')), one.ja)
  assert.equal(await read(join(current, 'ja.meta.json')), one.stamp)
  assert.deepEqual(chinese.blocks.filter(({ id }) => !id.startsWith('p-')).map(({ id }) => id),
    ['message', 'route', 'glass', 'time-of-flight', 'coast'])
  assert.deepEqual(translationQueue({ zh: chinese, ja: japanese, meta: versions }).map(({ id, status }) => ({ id, status })),
    [{ id: 'glass', status: 'stale' }, { id: chinese.blocks[3]!.id, status: 'missing' }])
  const sharedChange = translationQueue({ zh: { ...chinese, references: chinese.references + ' 引用补记。' }, ja: japanese, meta: versions })
  assert.equal(sharedChange.filter(({ status }) => status === 'stale').length, japanese.blocks.length)

  const { compile } = await createCompiler({}, false)
  const originalPassage = compile(one.doc.blocks.find(({ id }) => id === 'glass')!, one.doc.references, 'zh', one.id)
  const phrase = '想象同一扇窗里透进几束不同颜色的灯光'
  const from = originalPassage.text.indexOf(phrase)
  assert.notEqual(from, -1)
  const anchor = makeAnchor(book.id, one.id, 'glass', 'zh', originalPassage, from, from + phrase.length, 0.43)
  const compiledBlocks = chinese.blocks.map((block): Block => ({
    id: block.id, zh: compile(block, chinese.references, 'zh', one.id), translation: 'missing', figures: [], links: [], glossaryContext: {},
  }))
  const position = resolveAnchor(compiledBlocks, anchor)
  assert.equal(position?.blockId, anchor.blockId)
  assert.equal(compiledBlocks.find(({ id }) => id === position?.blockId)?.zh.text.slice(position?.start, position?.end), phrase)
  const progress = { id: book.id + '/' + one.id, bookId: book.id, chapterId: one.id, updatedAt: 1,
    percent: 0.43, position: { blockId: anchor.blockId, fraction: anchor.fraction } }
  assert.equal(bookProgress({ progress: [progress], bookState: [] }, book as unknown as Book).latest?.position?.blockId, anchor.blockId)

  const move = await save('move.md', draft([sections[0]!.filter((_, index) => index !== 1), [...sections[1]!, sections[0]![1]!]], refs))
  const blocked = await compileAuthoring({ zh: move, out: output('move'), content, base: firstBase, state })
  assert.ok(blocked.issues.some((issue) => issue.code === 'cross-chapter-move'))
  assert.ok(blocked.issues.some((issue) => issue.code === 'retirement-review'))
  assert.deepEqual(await readdir(output('move')), ['report.json'])

  const jaFile = join(firstBase, 'chapters', one.id, 'ja.md')
  await writeFile(jaFile, (await read(jaFile)) + '\n独立した追記。\n')
  const backfill = output('backfill')
  const carried = await compileAuthoring({ zh: reviewed, out: backfill, content, base: firstBase, state, review })
  assert.deepEqual(carried.issues, [])
  assert.equal(await read(join(resultBook(backfill, carried.book), 'chapters', one.id, 'ja.md')), await read(jaFile))
  const ja = await save('jp.md', '# 未確認の上書き\n')
  const conflict = await compileAuthoring({ zh: reviewed, ja, out: output('ja-conflict'), content, base: firstBase, state, review })
  assert.ok(conflict.issues.some((item) => item.code === 'projection-drift' && item.message.includes('ja.md')))

  await rm(base, { recursive: true })
  await cp(nextBase, base, { recursive: true })
  assert.match(check(content), /3 个书目，4 章/)
})

test('多章新稿保留正文层级、普通引用、脚注与代码内容', async (t) => {
  const { content, output, save } = await workspace(t)
  const body = [
    '---\nstructure: chapters\n---\n\n# 海床上的光缆',
    '## 从陆上向海底\n\n线路经过[登陆站][itu]。',
    '### 设备的独立供电\n\n登陆端提供电力。[^note]\n\n~~~md\n## 文档字面样例\n[^fake]: 示例\n~~~',
    '## 通信网络的恢复\n\n备用容量帮助恢复通信。',
    '### 传播时间\n\n$$\nt = L/v\n$$',
    '[itu]: https://www.itu.int/\n\n[^note]: 这里只说明线路端点附近的约束。',
  ].join('\n\n')
  const zh = await save('multi.md', body)
  const review = await save('multi.json', { ...fresh, tags: ['subsea-cables'],
    sources: [{ title: '国际电信联盟', publisher: 'ITU', url: 'https://www.itu.int/' }] })
  const out = output('new')
  const report = await compileAuthoring({ zh, out, content, review })
  assert.deepEqual(report.issues, [])
  const base = resultBook(out, report.book)
  const book = bookSpec.parse(await json(join(base, 'book.json')))
  assert.equal(book.chapters.length, 2)
  assert.equal(book.chapters[0]?.sources.length, 1)
  assert.equal(book.chapters[1]?.sources.length, 0)
  const chapterFile = join(base, 'chapters', book.chapters[0]!.id, 'zh.md')
  const doc = splitBlocks(await read(chapterFile), chapterFile)
  assert.match(doc.blocks[1]!.markdown, /^## 设备的独立供电/)
  assert.match(doc.blocks[1]!.markdown, /## 文档字面样例/)
  assert.match(doc.references, /\[\^note\]/)
  assert.doesNotMatch(doc.references, /\[\^fake\]/)
  assert.equal(splitBlocks(await read(join(base, 'chapters', book.chapters[1]!.id, 'zh.md')), 'second').references, '')
  await cp(base, join(content, 'books', book.id), { recursive: true })
  assert.match(check(content), /4 个书目，6 章/)
})

test('拆分、合并、歧义及投影冲突可经复核重试，旧输出完整保留', async (t) => {
  const { content, output, save } = await workspace(t)
  const original = '# 潮位记录\n\n## 记录\n\n先记录潮位，再登记地点。\n\n## 独立观测\n\n维护日志。'
  const inputs = await save('notes.md', original)
  const review = await save('notes.json', fresh)
  const options = { zh: inputs, content, review }
  const out = output('original')
  const first = await compileAuthoring({ ...options, out })
  assert.deepEqual(first.issues, [])
  const base = resultBook(out, first.book)
  const state = join(out, 'state.json')
  const chapter = first.identity[0]!
  const [originalSection, independent] = chapter.blocks
  assert.ok(originalSection && independent)
  assert.notEqual(originalSection.id, independent.id)

  const divided = original.replace('先记录潮位，再登记地点。', '先记录潮位。\n\n## 观测位置\n\n再登记地点。')
  await writeFile(inputs, divided)
  const parsed = parseDraft(divided, inputs).chapters[0]!
  const pending = output('pending')
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/compile-authoring.ts', inputs,
    '--content', content, '--out', pending, '--base', base, '--state', state, '--review', review], { encoding: 'utf8' })
  assert.equal(run.status, 2, run.stderr)
  assert.deepEqual(await readdir(pending), ['report.json'])
  assert.ok((await json(join(pending, 'report.json'))).issues.some((item: { code: string }) => item.code === 'identity-review'))
  await writeFile(review, JSON.stringify({ blockIds: { [parsed.blocks[0]!.line]: originalSection.id, [parsed.blocks[1]!.line]: 'new' } }))
  const retried = output('retried')
  const ok = await compileAuthoring({ ...options, out: retried, base, state })
  assert.deepEqual(ok.issues, [])
  const [kept, added, moved] = ok.identity[0]!.blocks
  assert.equal(kept?.id, originalSection.id)
  assert.equal(moved?.id, independent.id)
  assert.notEqual(added?.id, kept?.id)
  const splitBase = resultBook(retried, ok.book)
  const splitState = join(retried, 'state.json')
  const same = await compileAuthoring({ ...options, out: output('repeated-split'), base: splitBase, state: splitState })
  assert.deepEqual(same.issues, [])
  assert.deepEqual(same.changes, [])
  await assert.rejects(compileAuthoring({ ...options, out: retried, base, state }), /输出路径已存在/)

  const joined = original.replace('先记录潮位，再登记地点。', '登记潮位，并在同一张表上写明观测位置。')
  await writeFile(inputs, joined)
  const joinedLine = parseDraft(joined, inputs).chapters[0]!.blocks[0]!.line
  await writeFile(review, JSON.stringify({ blockIds: { [joinedLine]: originalSection.id },
    retire: { [chapter.id + '/' + added!.id]: originalSection.id } }))
  const mergeOut = output('merged')
  const merged = await compileAuthoring({ ...options, out: mergeOut, base: splitBase, state: splitState })
  assert.deepEqual(merged.issues, [])
  assert.deepEqual(merged.lineage, [{ chapter: chapter.id, block: added!.id, replacement: originalSection.id }])
  const mergedBase = resultBook(mergeOut, merged.book)
  const mergedState = join(mergeOut, 'state.json')
  const mergedDoc = join(mergedBase, 'chapters', chapter.id, 'zh.md')
  const independentEdit = '现场数据随后完成复核。'
  await writeFile(mergedDoc, (await read(mergedDoc)).replace('维护日志。', '维护日志。' + independentEdit))
  await writeFile(review, '{}')
  const drift = await compileAuthoring({ ...options, out: output('drift'), base: mergedBase, state: mergedState })
  assert.ok(drift.issues.some((item) => item.code === 'projection-drift'))
  assert.match(await read(mergedDoc), /现场数据随后完成复核。/)
  await writeFile(inputs, joined.replace('维护日志。', '维护日志。' + independentEdit))
  const rebased = output('rebased')
  const approved = await compileAuthoring({ ...options, out: rebased, base: mergedBase, state: mergedState, rebase: true })
  assert.deepEqual(approved.issues, [])
  assert.equal(approved.rebased.length, 1)
  assert.deepEqual((await json(join(rebased, 'state.json'))).lineage, merged.lineage)
})

test('同名重复区块不靠位置猜测，确认删除后记录退役且保护已有入站链接', async (t) => {
  const { content, output, save } = await workspace(t)
  const donor = join(content, 'books', 'subsea-networks', 'book.json')
  const text = '# 重复的观测\n\n## 记录\n\n原始数据。\n\n## 记录\n\n原始数据。'
  const path = await save('dupes.md', text)
  const review = await save('dupes.json', fresh)
  const first = output('initial')
  const created = await compileAuthoring({ zh: path, review, out: first, content })
  assert.deepEqual(created.issues, [])
  const base = resultBook(first, created.book)
  const state = join(first, 'state.json')
  const chapter = created.identity[0]!
  const changed = '# 重复的观测\n\n## 记录\n\n原始数据。'
  await writeFile(path, changed)
  const options = { zh: path, content, base, state, review }
  const ambiguous = await compileAuthoring({ ...options, out: output('ambiguous') })
  assert.deepEqual(ambiguous.issues.find((issue) => issue.code === 'identity-review')?.candidates?.sort(),
    chapter.blocks.map(({ id }) => id).sort())
  const [keep, remove] = chapter.blocks
  const key = chapter.id + '/' + remove!.id
  await writeFile(review, JSON.stringify({ blockIds: { 3: keep!.id }, retire: { [key]: null } }))
  const original = await read(donor)
  const linked = bookSpec.parse(JSON.parse(original))
  linked.chapters[0]!.links.push({ from: 'message', label: '观测记录', book: created.book!, chapter: chapter.id, block: remove!.id })
  await writeFile(donor, JSON.stringify(linked))
  const blocked = await compileAuthoring({ ...options, out: output('linked') })
  assert.ok(blocked.issues.some((issue) => issue.code === 'incoming-block-link' && issue.file === donor))
  await writeFile(donor, original)
  const removal = await compileAuthoring({ ...options, out: output('retired') })
  assert.deepEqual(removal.issues, [])
  assert.deepEqual(removal.lineage, [{ chapter: chapter.id, block: remove!.id, replacement: null }])
})

test('第零篇导读的编译、计划绑定及普通篇编号保持兼容', async (t) => {
  const { content, output, save } = await workspace(t)
  const manifest = join(content, 'series', 'intro-test.json')
  const series = { id: 'intro-test', title: { zh: '导读测试' }, description: { zh: '测试' },
    entries: [{ id: 'first-body', planned: { title: { zh: '第一篇' } } }] }
  await writeFile(manifest, JSON.stringify(series))
  const draft = (order: number, title: string) => '---\nseries:\n  title: 导读测试\n  order: ' + order + '\n---\n\n# ' + title + '\n\n正文。\n'
  const review = await save('intro-review.json', { ...fresh, seriesPlacement: 'insert' })
  const intro = await save('intro.md', draft(0, '导读'))
  assert.equal(parseDraft(await read(intro), intro).meta.series?.order, 0)
  const out = output('intro')
  const report = await compileAuthoring({ zh: intro, out, content, review })
  assert.deepEqual(report.issues, [])
  const next = await json(join(out, 'series', 'intro-test.json'))
  assert.equal(next.entries[0].intro, true)
  assert.equal(next.entries[0].book, report.book)
  assert.deepEqual(next.entries[1], series.entries[0])
  await cp(join(out, 'series', 'intro-test.json'), manifest)
  await cp(resultBook(out, report.book), join(content, 'books', report.book!), { recursive: true })
  const duplicate = await compileAuthoring({ zh: intro, out: output('duplicate-intro'), content, review })
  assert.ok(duplicate.issues.some((item) => item.code === 'series-intro-review'))
  const bind = await save('body-review.json', { ...fresh, seriesPlacement: 'bind' })
  const body = await compileAuthoring({ zh: await save('body.md', draft(1, '第一篇')), out: output('body'), content, review: bind })
  assert.deepEqual(body.issues, [])
  assert.equal((await json(join(output('body'), 'series', 'intro-test.json'))).entries[1].book, body.book)
  await writeFile(manifest, JSON.stringify({ ...series, entries: [{ id: 'guide', intro: true, planned: { title: { zh: '导读' } } }, ...series.entries] }))
  const planned = await compileAuthoring({ zh: intro, out: output('bind-intro'), content, review: bind })
  assert.deepEqual(planned.issues, [])
  assert.deepEqual((await json(join(output('bind-intro'), 'series', 'intro-test.json'))).entries[0], { id: 'guide', book: planned.book, intro: true })
})
