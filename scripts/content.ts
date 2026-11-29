import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { contentHash, splitBlocks } from './blocks'
import { applyTranslationChapter, sourceVersion, translationBatch, translationQueue, translationStatus } from './translation'
import { createCompiler } from './markdown'
import { writeEpubs } from './epub'
import { bookSpec, japaneseSpec, translationSpec } from './spec'
import type { BookSpec } from './spec'
import type { Block, Book, Catalog, Chapter, Media, SearchPassage } from '../src/lib/content-types'
import { cleanText } from '../src/lib/text'

const root = fileURLToPath(new URL('../', import.meta.url))
const booksDir = join(root, 'content/books')
const output = join(root, '.generated')

const json = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, 'utf8'))

async function optional<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

function unique<K, T>(items: T[], key: (item: T) => K, label: string): Map<K, T> {
  const index = new Map<K, T>()
  for (const item of items) {
    const id = key(item)
    if (index.has(id)) throw new Error(`${label}: duplicate ${id}`)
    index.set(id, item)
  }
  return index
}

function lookup<K, T>(map: Map<K, T>, key: K, label: string): T {
  const result = map.get(key)
  if (!result) throw new Error(`${label}: unknown ID ${key}`)
  return result
}

async function bookInputs() {
  const entries = (await readdir(booksDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))
  const books = await Promise.all(entries.map(async (entry) => {
    const dir = join(booksDir, entry.name)
    const input = bookSpec.parse(await json(join(dir, 'book.json')))
    if (entry.name !== input.id) throw new Error(`Book folder ${entry.name} does not match ID ${input.id}`)
    unique(input.chapters, (chapter) => chapter.id, input.id)
    return { dir, input }
  }))
  if (books.filter(({ input }) => input.featured).length > 1) throw new Error('Only one featured book is allowed')
  return books
}

async function readChapter(dir: string, entry: BookSpec['chapters'][number]) {
  const files = join(dir, 'chapters', entry.id)
  const zhFile = join(files, 'zh.md')
  const jaFile = join(files, 'ja.md')
  const metaFile = join(files, 'ja.meta.json')
  const zh = splitBlocks(await readFile(zhFile, 'utf8'), zhFile)
  const jaSource = await optional(() => readFile(jaFile, 'utf8'))
  const ja = jaSource === undefined ? undefined : splitBlocks(jaSource, jaFile)
  const rawMeta = await optional(() => json(metaFile))
  const meta = translationSpec.parse(rawMeta ?? {})
  const zhIds = new Set(zh.blocks.map((block) => block.id))
  const jaIds = new Set(ja?.blocks.map((block) => block.id))
  for (const id of jaIds) {
    if (!zhIds.has(id)) throw new Error(`${jaFile}: Japanese block ${id} has no Chinese source`)
  }
  for (const id of new Set([...Object.keys(meta.source), ...Object.keys(meta.context)])) {
    if (!jaIds.has(id)) throw new Error(`${metaFile}: metadata has no Japanese block ${id}`)
  }
  for (const id of [...entry.figures.map((figure) => figure.block), ...entry.links.map((link) => link.from)]) {
    if (!zhIds.has(id)) throw new Error(`${zhFile}: unrecognized figure or link block ${id}`)
  }
  return { zh, ja, meta, metaFile, jaFile, jaIds }
}

async function safeAsset(dir: string, file: string) {
  const allowed = await realpath(join(dir, 'media'))
  if (relative(await realpath(dir), allowed) !== 'media') throw new Error(`Media folder must stay in the book: ${dir}`)
  const actual = await realpath(resolve(dir, file))
  const path = relative(allowed, actual)
  if (!path || isAbsolute(path) || path === '..' || path.startsWith('..' + sep) || !(await stat(actual)).isFile()) {
    throw new Error(`Media must stay inside the book's media folder: ${file}`)
  }
  if (!/\.(?:png|jpe?g|webp|avif)$/i.test(actual)) throw new Error(`Unsupported raster image: ${file}`)
  return actual
}

async function optimizeAssets(stage: string, dir: string, input: BookSpec) {
  unique(input.assets, (entry) => entry.id, input.id + '/media')
  const group = `library/media/${input.id}`
  const target = join(stage, 'public', group)
  await mkdir(target, { recursive: true })
  return unique(await Promise.all(input.assets.map(async ({ file, ...asset }): Promise<Media> => {
    const source = await safeAsset(dir, file)
    const large = `${asset.id}.webp`
    const small = `${asset.id}-small.webp`
    const image = sharp(source, { limitInputPixels: 36_000_000 }).autoOrient()
    const [dimensions] = await Promise.all([
      image.clone().resize({ width: 1600, height: 1800, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 }).toFile(join(target, large)),
      image.clone().resize({ width: 540, height: 700, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 81 }).toFile(join(target, small)),
    ])
    return { ...asset, src: `${group}/${large}`, small: `${group}/${small}`, width: dimensions.width, height: dimensions.height }
  })), (asset) => asset.id, `${input.id}/media`)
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

async function loadInputs() {
  return Promise.all((await bookInputs()).map(async ({ dir, input }) => ({
    dir, input, chapters: await Promise.all(input.chapters.map((chapter) => readChapter(dir, chapter))),
  })))
}

async function build() {
  const [books, japanese] = await Promise.all([
    loadInputs(),
    json(join(root, 'content/japanese/glossary.json')).then((value) => japaneseSpec.parse(value)),
  ])
  unique(japanese.glossary, (entry) => entry.term, 'glossary')
  const compile = await createCompiler(japanese.readings, books.some((book) => book.chapters.some((chapter) => chapter.ja)))
  const stage = await mkdtemp(join(root, '.generated-'))
  const search: SearchPassage[] = []
  const chaptersMap = new Map<string, Chapter>()
  try {
    const catalog: Catalog = { books: [] }
    for (const { dir, input, chapters } of books) {
      const assets = await optimizeAssets(stage, dir, input)
      const sources = unique(input.sources, (source) => source.id, `${input.id}/sources`)
      const { assets: _assets, sources: _sources, chapters: _chapters, ...publicBook } = input
      const book: Book = { ...publicBook, cover: lookup(assets, input.cover, input.id), chapters: [] }
      for (const [index, chapter] of input.chapters.entries()) {
        const { zh, ja, meta } = chapters[index]!
        const key = `${input.id}/${chapter.id}`
        const japaneseBlocks = new Map(ja?.blocks.map((block) => [block.id, block]))
        const blocks = zh.blocks.map((block): Block => {
          const zhPassage = compile(block, zh.references, 'zh', key.replace('/', '-'))
          const japaneseBlock = japaneseBlocks.get(block.id)
          const jaPassage = japaneseBlock && compile(japaneseBlock, ja?.references ?? '', 'ja', key.replace('/', '-'))
          for (const [language, passage] of [['zh', zhPassage], ['ja', jaPassage]] as const) {
            if (passage) search.push({
              book: input.id, chapter: chapter.id, block: block.id, language,
              heading: passage.heading ?? chapter.title[language] ?? chapter.title.zh, text: cleanText(passage.text),
            })
          }
          return {
            id: block.id, zh: zhPassage, ja: jaPassage,
            translation: translationStatus(Boolean(jaPassage), meta.source[block.id], zhPassage.version),
            figures: chapter.figures.filter((figure) => figure.block === block.id)
              .map((figure) => lookup(assets, figure.asset, key)),
            links: chapter.links.filter((link) => link.from === block.id).map(({ from: _from, ...link }) => link),
            glossaryContext: meta.context[block.id] ?? {},
          }
        })
        const data: Chapter = {
          bookId: input.id, id: chapter.id, title: chapter.title, description: chapter.description,
          sources: chapter.sources.map((id) => lookup(sources, id, key)),
          blocks,
        }
        chaptersMap.set(key, data)
        book.chapters.push({
          id: chapter.id, title: chapter.title, description: chapter.description,
          minutes: Math.max(1, Math.ceil(blocks.reduce((sum, block) => sum + cleanText(block.zh.text).length, 0) / 360)),
          count: blocks.length, hasJapanese: blocks.some((block) => block.ja),
        })
      }
      catalog.books.push(book)
    }
    for (const [key, chapter] of chaptersMap) {
      for (const block of chapter.blocks) {
        for (const link of block.links) {
          const target = lookup(chaptersMap, `${link.book}/${link.chapter}`, key)
          if (link.block && !target.blocks.some((candidate) => candidate.id === link.block)) {
            throw new Error(`${key}: unknown destination block ${link.block}`)
          }
          const inbound = target.backlinks ??= []
          if (!inbound.some((entry) => entry.book === chapter.bookId && entry.chapter === chapter.id && entry.block === block.id)) {
            inbound.push({ book: chapter.bookId, chapter: chapter.id, block: block.id, label: chapter.title.zh })
          }
        }
      }
    }
    await Promise.all([...chaptersMap.values()].map((chapter) =>
      writeJson(join(stage, 'public/library/books', chapter.bookId, chapter.id + '.json'), chapter)))
    const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
    let editionCount = 0
    for (const book of catalog.books) {
      const chapters = book.chapters.map((chapter) => lookup(chaptersMap, book.id + '/' + chapter.id, book.id))
      book.epubs = await writeEpubs(join(stage, 'public'), book, chapters, modified)
      editionCount += Object.keys(book.epubs).length
    }

    await Promise.all([
      writeJson(join(stage, 'catalog.json'), catalog),
      writeJson(join(stage, 'public/library/search.json'), search),
      writeJson(join(stage, 'public/library/site.json'), { offline: true, sync: false, audioRevision: null }),
      writeJson(join(stage, 'public/library/glossary.json'), japanese.glossary),
    ])
    await writeNotices(stage)
    await rm(output, { recursive: true, force: true })
    await rename(stage, output)
    console.log(`书库构建完成：${books.length} 本书，${chaptersMap.size} 章，${search.length} 个语种区块，${editionCount} 个 EPUB。`)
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
  const batch = translationBatch.parse(await json(resolve(file)))
  const existing = new Map((await loadInputs()).flatMap(({ input, chapters }) =>
    input.chapters.map((chapter, index) => [input.id + '/' + chapter.id, chapters[index]!] as const)))
  const revisions = unique(batch.chapters, (revision) => revision.chapter, 'translation batch')
  const updates = [...revisions.values()].map((revision) => {
    const input = lookup(existing, revision.chapter, 'translation batch')
    return { input, ...applyTranslationChapter(input, revision) }
  })
  for (const { input, markdown, meta } of updates) {
    // Store the text first. If interrupted, only the review stamp stays pending.
    await replaceText(input.jaFile, markdown)
    await replaceText(input.metaFile, JSON.stringify(meta, null, 2) + '\n')
  }
  console.log(`已写入并登记 ${updates.length} 章译文。`)
}

const [command, chapter, ...blocks] = process.argv.slice(2)
try {
  if (command === 'build') await build()
  else if (command === 'apply') await applyTranslations(chapter)
  else if (command === 'status' || command === 'stamp' || command === 'queue') await translations(command, chapter, blocks)
  else throw new Error('Use build, status, stamp, queue or apply')
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
