import { tmpdir } from 'node:os'
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { imageInput } from './image-input'
import type { ZodType } from 'zod'
import { contentHash, splitBlocks } from './blocks'
import { ContentError, reportContentIssue } from './content-issue'
import type { ContentLocation } from './content-issue'
import { applyTranslationChapter, sourceVersion, translationBatch, translationQueue, translationStatus } from './translation'
import { createCompiler } from './markdown'
import { writeEpubs } from './epub'
import { bookVersion, editionName, epubRegistry, matchedEdition } from './epub-version'
import type { EditionAsset, VersionedEdition } from './epub-version'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { bookSpec, japaneseSpec, seriesSpec, tagSpec, translationSpec } from './spec'
import type { BookSpec } from './spec'
import { validateSeries } from './series'
import { createTagIndex } from './tags'
import type { Block, Book, Catalog, Chapter, Media, SearchPassage, Tag } from '../src/lib/content-types'
import { cleanText, countBodyCharacters } from '../src/lib/text'
import { chapterSearchPassages } from '../src/lib/search'
import { latestPublicationDate } from './publication-date'

const root = fileURLToPath(new URL('../', import.meta.url))
const epubReleaseBase = 'https://github.com/thr1345833940-bot/personal-reading-library/releases/download/epub-latest/'

function readSource(file: string): Promise<string>
function readSource(file: string, allowMissing: true): Promise<string | undefined>
async function readSource(file: string, allowMissing = false) {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (allowMissing && code === 'ENOENT') return
    throw new ContentError('unreadable-input', { file }, `无法读取文件（${code ?? '读入失败'}）。请核对文件名并补齐源文件。`)
  }
}

export async function readJson<T>(file: string, schema: ZodType<T>, fallback?: unknown): Promise<T> {
  const source = fallback === undefined ? await readSource(file) : await readSource(file, true)
  let input: unknown = fallback
  if (source !== undefined) {
    try { input = JSON.parse(source) }
    catch (error) {
      throw new ContentError('invalid-json', { file }, '请修正 JSON 语法。' + (error as Error).message)
    }
  }
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    const issues = parsed.error.issues
    throw new ContentError('invalid-metadata', { file, field: issues[0]?.path.join('.') },
      issues.map((issue) => `${issue.path.join('.') || 'JSON'} ${issue.message}`).join(' / '))
  }
  return parsed.data
}

function unique<K, T>(items: T[], key: (item: T) => K, location: ContentLocation): Map<K, T> {
  const index = new Map<K, T>()
  for (const item of items) {
    const id = key(item)
    if (index.has(id)) {
      throw new ContentError('duplicate-id', location, `ID ${id} 重复，请为不同记录使用唯一 ID。`)
    }
    index.set(id, item)
  }
  return index
}

function lookup<K, T>(map: Map<K, T>, key: K, location: ContentLocation): T {
  const result = map.get(key)
  if (result === undefined) {
    throw new ContentError('unknown-id', location, `找不到 ID ${key}。请登记目标或修正引用。`)
  }
  return result
}

export async function bookInputs(booksDir: string) {
  const entries = (await readdir(booksDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))
  const books = await Promise.all(entries.map(async (entry) => {
    const dir = join(booksDir, entry.name)
    const file = join(dir, 'book.json')
    const input = await readJson(file, bookSpec)
    if (entry.name !== input.id) {
      throw new ContentError('book-directory-mismatch', { file, field: 'id' }, `书籍 ID 应与目录 ${entry.name} 一致。`)
    }
    unique(input.chapters, (chapter) => chapter.id, { file, field: 'chapters' })
    return { dir, file, input }
  }))
  const extraFeatured = books.filter(({ input }) => input.featured)[1]
  if (extraFeatured) {
    throw new ContentError('multiple-featured-books', { file: extraFeatured.file, field: 'featured' },
      '馆藏最多保留一个 featured 书籍。请取消重复的推荐设置。')
  }
  return books
}

export async function readChapter(dir: string, file: string, entry: BookSpec['chapters'][number],
  recordIssue: (error: ContentError) => void = (error) => { throw error }) {
  const files = join(dir, 'chapters', entry.id)
  const zhFile = join(files, 'zh.md')
  const jaFile = join(files, 'ja.md')
  const metaFile = join(files, 'ja.meta.json')
  const zh = splitBlocks(await readSource(zhFile), zhFile)
  const jaSource = await readSource(jaFile, true)
  const ja = jaSource === undefined ? undefined : splitBlocks(jaSource, jaFile)
  const meta = await readJson(metaFile, translationSpec, {})
  const zhIds = new Set(zh.blocks.map((block) => block.id))
  const jaIds = new Set(ja?.blocks.map((block) => block.id))
  for (const block of ja?.blocks ?? []) {
    if (!zhIds.has(block.id)) {
      recordIssue(new ContentError('unmatched-translation-block', { file: jaFile, block: block.id, line: block.line },
        '请使用对应中文区块的 ID，或先补齐该区块的中文母版。'))
    }
  }
  for (const id of new Set([...Object.keys(meta.source), ...Object.keys(meta.context)])) {
    if (!jaIds.has(id)) {
      recordIssue(new ContentError('orphan-translation-metadata', { file: metaFile, block: id },
        '请补齐该日文区块，或移除它的旧译文元数据。'))
    }
  }
  for (const id of [...entry.figures.map((figure) => figure.block), ...entry.links.map((link) => link.from)]) {
    if (!zhIds.has(id)) {
      recordIssue(new ContentError('unknown-chapter-block', { file, block: id, field: 'chapters.' + entry.id },
        '请将图片或延伸链接绑定到本章存在的中文区块。'))
    }
  }
  return { zh, ja, meta, metaFile, zhFile, jaFile, zhIds, jaIds }
}

async function safeAsset(dir: string, file: string, location: ContentLocation) {
  try {
    const allowed = await realpath(join(dir, 'media'))
    const actual = await realpath(resolve(dir, file))
    const path = relative(allowed, actual)
    if (relative(await realpath(dir), allowed) === 'media' && path && !isAbsolute(path) &&
      path !== '..' && !path.startsWith('..' + sep) && (await stat(actual)).isFile()) {
      if (!/\.(?:png|jpe?g|webp|avif)$/i.test(actual)) {
        throw new ContentError('unsupported-image', location, `请将 ${file} 转为 PNG、JPEG、WebP 或 AVIF。`)
      }
      return actual
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    throw new ContentError('missing-image', location, `找不到图片 ${file}，请补齐图片或修正路径。`)
  }
  throw new ContentError('invalid-image-path', location, `请将 ${file} 放在该书的 media 目录内。`)
}

type SourceImage = BookSpec['assets'][number] & { path: string; location: ContentLocation }

function invalidImage(image: SourceImage, error: unknown) {
  return new ContentError('invalid-image', image.location,
    `图片 ${image.file} 无法解码。请替换有效图片，最大 3600 万像素。${(error as Error).message}`)
}

async function optimizeAssets(stage: string, book: string, assets: SourceImage[]) {
  const group = `library/media/${book}`
  const target = join(stage, 'public', group)
  await mkdir(target, { recursive: true })
  const published = await Promise.all(assets.map(async (entry): Promise<Media> => {
    const { file: _file, path, location: _location, ...asset } = entry
    const large = `${asset.id}.webp`
    const small = `${asset.id}-small.webp`
    const image = imageInput(path)
    const [dimensions] = await Promise.all([
      image.clone().resize({ width: 1600, height: 1800, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 }).toFile(join(target, large)),
      image.clone().resize({ width: 540, height: 700, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 81 }).toFile(join(target, small)),
    ]).catch((error) => { throw invalidImage(entry, error) })
    return { ...asset, src: `${group}/${large}`, small: `${group}/${small}`, width: dimensions.width, height: dimensions.height }
  }))
  return new Map(published.map((asset) => [asset.id, asset]))
}

async function writeJson(file: string, value: unknown) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(value) + '\n')
}

async function writeNotices(stage: string) {
  const require = createRequire(import.meta.url)
  const reactDom = createRequire(require.resolve('react-dom'))
  const direct = ['react', 'react-dom', 'lucide-react', 'idb', 'zod', 'katex']
    .map((name) => [name, join(root, 'node_modules', name, 'LICENSE')] as const)
  const entries = [
    ...direct,
    ['scheduler', join(dirname(reactDom.resolve('scheduler/package.json')), 'LICENSE')],
    ['Kuromoji.js (build only)', join(root, 'node_modules/kuromoji/LICENSE-2.0.txt')],
    ['IPADIC (build only)', join(root, 'node_modules/kuromoji/NOTICE.md')],
    ['fflate (build only)', join(root, 'node_modules/fflate/LICENSE')],
  ] as const
  const licenses = await Promise.all(entries.map(async ([name, file]) => name + '\n\n' + await readFile(file, 'utf8')))
  await writeFile(join(stage, 'public/third-party-notices.txt'), licenses.join('\n\n--------------------\n\n'))
}

async function loadInputs(content = join(root, 'content')) {
  return Promise.all((await bookInputs(join(content, 'books'))).map(async ({ dir, file, input }) => ({
    dir, file, input, chapters: await Promise.all(input.chapters.map((chapter) => readChapter(dir, file, chapter))),
  })))
}

export async function seriesInputs(content: string) {
  const dir = join(content, 'series')
  const files = await readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  return Promise.all(files.filter((file) => file.isFile() && file.name.endsWith('.json'))
    .map((file) => file.name).sort().map(async (name) => {
      const file = join(dir, name)
      const input = await readJson(file, seriesSpec)
      if (name !== input.id + '.json') {
        throw new ContentError('series-file-mismatch', { file, field: 'id' }, '文件名应为 ' + input.id + '.json。')
      }
      return { file, input }
    }))
}

export function chapterPassages(record: Awaited<ReturnType<typeof readChapter>>) {
  const translations = new Map(record.ja?.blocks.map((block) => [block.id, block]))
  return record.zh.blocks.map((zh) => {
    const ja = translations.get(zh.id)
    const version = sourceVersion(zh.markdown, record.zh.references)
    const status = translationStatus(Boolean(ja), record.meta.source[zh.id], version)
    return { zh, ja, status }
  })
}

function prepareChapter(book: string, entry: BookSpec['chapters'][number], record: Awaited<ReturnType<typeof readChapter>>,
  chapterSources: BookSpec['sources']) {
  return { ...record, entry, chapterKey: book + '/' + entry.id, chapterSources,
    sourceIds: new Set(entry.sources), passages: chapterPassages(record) }
}

export async function readBookAsset(dir: string, file: string, asset: BookSpec['assets'][number], index: number,
  block?: string): Promise<SourceImage> {
  const location = { file, block, field: 'assets[' + index + '].file' }
  return { ...asset, location, path: await safeAsset(dir, asset.file, location) }
}

async function prepareLibrary(content: string) {
  const tagFile = join(content, 'tags.json')
  const glossaryFile = join(content, 'japanese/glossary.json')
  const [books, japanese, definitions, series] = await Promise.all([
    loadInputs(content), readJson(glossaryFile, japaneseSpec), readJson(tagFile, tagSpec), seriesInputs(content),
  ])
  const registeredSeries = validateSeries(series, books)
  unique(japanese.glossary, (entry) => entry.term, { file: glossaryFile, field: 'glossary' })
  const tagIndex = createTagIndex(definitions, tagFile)
  const legacyTags = new Map(books.filter(({ input }) => input.category !== undefined)
    .map(({ file, input }) => [input.id, tagIndex.bookTags(input, file)]))
  const chaptersByKey = new Map(books.flatMap(({ input, chapters }) =>
    input.chapters.map((chapter, index) => [input.id + '/' + chapter.id, chapters[index]!] as const)))
  const prepared = await Promise.all(books.map(async ({ dir, file, input, chapters }) => {
    const tags = legacyTags.get(input.id) ?? tagIndex.bookTags(input, file)
    const sources = unique(input.sources, (entry) => entry.id, { file, field: 'sources' })
    const media = unique(input.assets, (entry) => entry.id, { file, field: 'assets' })
    if (input.cover) lookup(media, input.cover, { file, field: 'cover' })
    const imageBlocks = new Map<string, string>()
    const preparedChapters = input.chapters.map((entry, index) => {
      const record = chapters[index]!
      const field = 'chapters[' + index + ']'
      unique(entry.sources, (id) => id, { file, field: field + '.sources' })
      const chapterSources = entry.sources.map((id) => lookup(sources, id, { file, field: field + '.sources' }))
      for (const figure of entry.figures) {
        lookup(media, figure.asset, { file, block: figure.block, field: field + '.figures' })
        if (!imageBlocks.has(figure.asset)) imageBlocks.set(figure.asset, figure.block)
      }
      for (const link of entry.links) {
        const location = { file, block: link.from, field: field + '.links' }
        const destination = link.book + '/' + link.chapter
        const target = lookup(chaptersByKey, destination, location)
        if (link.block && !target.zhIds.has(link.block)) {
          throw new ContentError('unknown-link-block', location,
            '请将链接指向 ' + destination + ' 中存在的区块。找不到 ' + link.block + '。')
        }
      }
      const prepared = prepareChapter(input.id, entry, record, chapterSources)
      for (const { zh, ja, status } of prepared.passages) {
        if (status === 'stale' || status === 'untracked') {
          reportContentIssue(new ContentError('translation-' + status, { file: record.jaFile, block: zh.id, line: ja?.line },
            '请核对译文和当前中文母版，再由发布端登记本区块版本。'), 'warning')
        }
      }
      return prepared
    })
    const assets = await Promise.all(input.assets.map((asset, index) => readBookAsset(dir, file, asset, index, imageBlocks.get(asset.id))))
    return { file, input, assets, tags, chapters: preparedChapters }
  }))
  return { books: prepared, japanese, tags: [...tagIndex.tags.values()], registeredSeries }
}

async function check(content: string) {
  const { books, registeredSeries } = await prepareLibrary(content)
  const { validate } = await createCompiler({}, false)
  for (const { assets, chapters } of books) {
    for (const image of assets) {
      try { await imageInput(image.path).stats() }
      catch (error) { throw invalidImage(image, error) }
    }
    for (const record of chapters) {
      for (const { zh, ja } of record.passages) {
        validate(zh, record.zh.references, 'zh', record.chapterKey, { file: record.zhFile, sources: record.sourceIds })
        if (ja) validate(ja, record.ja?.references ?? '', 'ja', record.chapterKey, { file: record.jaFile, sources: record.sourceIds })
      }
    }
  }
  console.log('稿件校验通过。' + books.length + ' 个书目，' + books.reduce((count, book) => count + book.chapters.length, 0) + ' 章。')
  if (registeredSeries.legacy.size) {
    console.log('待整理的旧系列：' + [...registeredSeries.legacy].map(([name, count]) => name + '（' + count + ' 本）').join('、'))
  }
}

async function renderBook(stage: string, input: BookSpec, sourceAssets: SourceImage[],
  chapters: ReturnType<typeof prepareChapter>[], compile: Awaited<ReturnType<typeof createCompiler>>['compile'],
  bookTags: Tag[], series?: string) {
  const assets = await optimizeAssets(stage, input.id, sourceAssets)
  const { assets: _assets, sources: _sources, chapters: _chapters, category: _category, epub: _epub, ...publicBook } = input
  const book: Book = {
    ...publicBook, series,
    tags: bookTags, cover: input.cover ? assets.get(input.cover) : undefined, chapters: [],
  }
  const rendered: Chapter[] = []
  for (const record of chapters) {
    const { entry: chapter, chapterKey, sourceIds, meta } = record
    const renderKey = chapterKey.replace('/', '-')
    const blocks = record.passages.map(({ zh, ja, status }): Block => {
      const zhPassage = compile(zh, record.zh.references, 'zh', renderKey, { file: record.zhFile, sources: sourceIds })
      const jaPassage = ja && compile(ja, record.ja?.references ?? '', 'ja', renderKey, { file: record.jaFile, sources: sourceIds })
      return {
        id: zh.id, zh: zhPassage, ja: jaPassage, translation: status,
        figures: chapter.figures.filter((figure) => figure.block === zh.id)
          .map((figure) => assets.get(figure.asset)!),
        links: chapter.links.filter((link) => link.from === zh.id).map(({ from: _from, ...link }) => link),
        glossaryContext: meta.context[zh.id] ?? {},
      }
    })
    const data: Chapter = {
      bookId: input.id, id: chapter.id, title: chapter.title, description: chapter.description,
      sources: record.chapterSources, blocks,
    }
    rendered.push(data)
    book.chapters.push({
      id: chapter.id, title: chapter.title, description: chapter.description,
      minutes: Math.max(1, Math.ceil(blocks.reduce((sum, block) => sum + cleanText(block.zh.text).length, 0) / 360)),
      count: blocks.length, characters: blocks.reduce((sum, block) => sum + countBodyCharacters(block.zh.text), 0),
      hasJapanese: blocks.some((block) => block.ja),
    })
  }
  return { book, chapters: rendered }
}

export function epubSourceReader(content: string) {
  let compiler: ReturnType<typeof createCompiler> | undefined
  return async (input: BookSpec, assets: SourceImage[], records: Awaited<ReturnType<typeof readChapter>>[]) => {
    const { compile } = await (compiler ??= readJson(join(content, 'japanese/glossary.json'), japaneseSpec)
      .then((japanese) => createCompiler(japanese.readings, true)))
    const stage = await mkdtemp(join(tmpdir(), 'shuyu-production-epub-'))
    try {
      const file = join(content, 'books', input.id, 'book.json')
      const sources = unique(input.sources, (source) => source.id, { file, field: 'sources' })
      const chapters = input.chapters.map((entry, index) =>
        prepareChapter(input.id, entry, records[index]!, entry.sources.map((id) =>
          lookup(sources, id, { file, field: 'chapters.' + entry.id + '.sources' }))))
      const { book, chapters: rendered } = await renderBook(stage, input, assets, chapters, compile, [])
      return await bookVersion(join(stage, 'public'), book, rendered)
    } finally { await rm(stage, { recursive: true, force: true }) }
  }
}

async function build(content: string, output: string, epubBook?: string) {
  const { books, japanese, tags, registeredSeries } = await prepareLibrary(content)
  const { compile } = await createCompiler(japanese.readings, books.some((book) => book.chapters.some((chapter) => chapter.ja)))
  const released = await readJson(join(content, 'epub-releases.json'), epubRegistry, {})
  const versions = new Map<string, string>()
  const stage = await mkdtemp(join(root, '.generated-'))
  const search: SearchPassage[] = []
  const chaptersMap = new Map<string, Chapter>()
  try {
    const catalog: Catalog = { books: [], tags, series: registeredSeries.definitions, revision: process.env.GITHUB_SHA }
    for (const { input, assets: sourceAssets, tags: bookTags, chapters } of books) {
      const { book, chapters: rendered } = await renderBook(stage, input, sourceAssets, chapters, compile, bookTags,
        registeredSeries.boundBooks.get(input.id) ?? input.series)
      book.latestPublished = content === join(root, 'content')
        ? latestPublicationDate(root, input.id, input.published) : input.published
      for (const chapter of rendered) {
        for (const passage of chapterSearchPassages(chapter)) search.push(passage)
        chaptersMap.set(input.id + '/' + chapter.id, chapter)
      }
      const release = released[input.id]
      if (release || epubBook === 'all' || epubBook === input.id) {
        const version = await bookVersion(join(stage, 'public'), book, rendered)
        versions.set(input.id, version)
        const available = matchedEdition(input.id, version, release)
        if (available) book.epubs = { zh: epubReleaseBase + available.editions.zh.name,
          ja: available.editions.ja ? epubReleaseBase + available.editions.ja.name : undefined }
      }
      catalog.books.push(book)
    }
    for (const chapter of chaptersMap.values()) {
      for (const block of chapter.blocks) {
        for (const link of block.links) {
          const target = chaptersMap.get(link.book + '/' + link.chapter)!
          const inbound = target.backlinks ??= []
          if (!inbound.some((entry) => entry.book === chapter.bookId && entry.chapter === chapter.id && entry.block === block.id)) {
            inbound.push({ book: chapter.bookId, chapter: chapter.id, block: block.id, label: chapter.title.zh })
          }
        }
      }
    }
    await Promise.all([...chaptersMap.values()].map((chapter) =>
      writeJson(join(stage, 'public/library/books', chapter.bookId, chapter.id + '.json'), chapter)))
    let editionCount = 0
    if (epubBook) {
      const selected = epubBook === 'all' ? catalog.books : catalog.books.filter((book) => book.id === epubBook)
      if (!selected.length) throw new Error('Unknown book for EPUB: ' + epubBook)
      const candidates: Record<string, VersionedEdition> = {}
      const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
      for (const book of selected) {
        const lastCommit = execFileSync('git', ['log', '-1', '--format=%cI', '--', 'content/books/' + book.id, 'scripts/epub.ts'],
          { cwd: root, encoding: 'utf8' }).trim()
        const modified = new Date(lastCommit || book.published + 'T00:00:00Z').toISOString().replace(/\.\d{3}Z$/, 'Z')
        const chapters = book.chapters.map((chapter) => chaptersMap.get(book.id + '/' + chapter.id)!)
        const editions = await writeEpubs(join(stage, 'public'), book, chapters, modified).catch((error) => {
          throw new ContentError('epub-build', { file: join(content, 'books', book.id, 'book.json') },
            'EPUB 打包失败，请核对出版程序。' + (error as Error).message)
        })
        editionCount += Object.keys(editions).length
        const source = versions.get(book.id)!
        const publishAsset = async (language: 'zh' | 'ja', path: string): Promise<EditionAsset> => {
          const file = join(stage, 'public', path)
          const data = await readFile(file)
          const sha256 = createHash('sha256').update(data).digest('hex')
          const name = editionName(book.id, language, source, sha256)
          await rename(file, join(dirname(file), name))
          return { name, bytes: data.length, sha256 }
        }
        candidates[book.id] = { source, sourceCommit: commit, editions: {
          zh: await publishAsset('zh', editions.zh), ja: editions.ja ? await publishAsset('ja', editions.ja) : undefined,
        } }
      }
      await writeJson(join(stage, 'editions.json'), candidates)
    }

    await Promise.all([
      writeJson(join(stage, 'catalog.json'), catalog),
      writeJson(join(stage, 'public/library/catalog.json'), catalog),
      writeJson(join(stage, 'public/library/search.json'), search),
      writeJson(join(stage, 'public/library/site.json'), { offline: true, sync: false, audioRevision: null }),
      writeJson(join(stage, 'public/library/glossary.json'), japanese.glossary),
    ])
    await writeNotices(stage)
    await rm(output, { recursive: true, force: true })
    await rename(stage, output)
    console.log('书库构建完成。' + books.length + ' 个书目，' + chaptersMap.size + ' 章，' + search.length + ' 个语种区块，' + editionCount + ' 个 EPUB。')
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

async function translations(command: string, filter?: string, selected: string[] = []) {
  if (command === 'stamp' && !filter) throw new Error('Usage: pnpm content:stamp book/chapter [block ...]')
  let found = false
  const queue = []
  for (const { input, chapters } of await loadInputs()) {
    for (const [index, entry] of input.chapters.entries()) {
      const key = `${input.id}/${entry.id}`
      if (filter && filter !== key) continue
      found = true
      const record = chapters[index]!
      const { zh, ja, jaIds, meta, metaFile } = record
      if (command === 'queue') {
        const blocks = translationQueue(record)
        if (blocks.length) queue.push({
          chapter: key, title: entry.title, blocks, sharedChineseReferences: zh.references,
          sharedJapaneseReferences: ja?.references ?? '',
          japaneseReferencesHash: contentHash(ja?.references ?? ''),
          sources: input.sources.filter((source) => entry.sources.includes(source.id)),
        })
        continue
      }
      if (command === 'stamp' && !jaIds.size) throw new Error(`${key}: Japanese text is missing`)
      for (const id of selected) {
        if (!jaIds.has(id)) throw new Error(`${key}: no Japanese block ${id}`)
      }
      for (const block of zh.blocks) {
        const actual = sourceVersion(block.markdown, zh.references)
        if (command === 'stamp' && jaIds.has(block.id) && (!selected.length || selected.includes(block.id))) {
          meta.source[block.id] = actual
        }
        console.log(`${key}/${block.id}\t${translationStatus(jaIds.has(block.id), meta.source[block.id], actual)}`)
      }
      if (command === 'stamp') await replaceText(metaFile, JSON.stringify(meta, null, 2) + '\n')
    }
  }
  if (!found && filter) throw new Error(`Unknown chapter ${filter}`)
  if (command === 'queue') process.stdout.write(JSON.stringify({ format: 'shuyu-ja-queue', version: 1, chapters: queue }, null, 2) + '\n')
}

async function replaceText(file: string, text: string) {
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, text, { flag: 'wx' })
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
}

async function applyTranslations(file: string | undefined) {
  if (!file) throw new Error('Usage: pnpm content:apply-translations revisions.json')
  const batch = await readJson(resolve(file), translationBatch)
  const existing = new Map((await loadInputs()).flatMap(({ input, chapters }) =>
    input.chapters.map((chapter, index) => [input.id + '/' + chapter.id, chapters[index]!] as const)))
  const revisions = unique(batch.chapters, (revision) => revision.chapter, { file: resolve(file), field: 'chapters' })
  const updates = [...revisions.values()].map((revision) => {
    const input = lookup(existing, revision.chapter, { file: resolve(file), field: 'chapters' })
    return { input, ...applyTranslationChapter(input, revision) }
  })
  for (const { input, markdown, meta } of updates) {
    // Store the text first. If interrupted, only the review stamp stays pending.
    await replaceText(input.jaFile, markdown)
    await replaceText(input.metaFile, JSON.stringify(meta, null, 2) + '\n')
  }
  console.log(`已写入并登记 ${updates.length} 章译文。`)
}

if (import.meta.main) {
  const [command, chapter, ...blocks] = process.argv.slice(2)
  try {
    if (command === 'build' || command === 'check') {
      const fixtures = chapter === '--fixtures'
      const customContent = command === 'check' && chapter === '--content' && blocks.length === 1 ? blocks[0] : undefined
      if (!customContent && ((chapter && !fixtures) || blocks.length)) {
        throw new Error('Usage: content.ts build [--fixtures] | check [--fixtures | --content <dir>]')
      }
      const content = customContent ? resolve(customContent) : join(root, fixtures ? 'tests/fixtures/content' : 'content')
      if (command === 'build') await build(content, join(root, fixtures ? '.generated-fixtures' : '.generated'))
      else await check(content)
    } else if (command === 'epub') {
      if (blocks.length) throw new Error('Usage: content.ts epub [book-id|all]')
      await build(join(root, 'content'), join(root, '.generated-epub'), chapter ?? 'all')
    } else if (command === 'apply') await applyTranslations(chapter)
    else if (command === 'status' || command === 'stamp' || command === 'queue') await translations(command, chapter, blocks)
    else throw new Error('Use build, check, epub, status, stamp, queue or apply')
  } catch (error) {
    if (error instanceof ContentError) reportContentIssue(error)
    else console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
