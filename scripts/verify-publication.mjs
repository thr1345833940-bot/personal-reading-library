import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const [site, revision, ...args] = process.argv.slice(2)
const manifest = args[0] === '--manifest' ? JSON.parse(await readFile(args[1], 'utf8')) : undefined
const submittedBooks = manifest ? manifest.books : args
if (!site || !/^[a-f0-9]{40}$/.test(revision ?? '')) {
  throw new Error('Usage: node scripts/verify-publication.mjs https://site/ commit-sha [book IDs]')
}

const base = new URL(site.endsWith('/') ? site : site + '/')
const url = (path) => {
  const address = new URL(path, base)
  address.searchParams.set('revision', revision)
  return address
}

async function read(path, method = 'GET') {
  const response = await fetch(url(path), { method, signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(path + ' returned HTTP ' + response.status)
  return response
}

async function publishedCatalog() {
  for (let attempt = 0; attempt < 14; attempt++) {
    try {
      const catalog = await (await read('library/catalog.json')).json()
      if (catalog.revision !== revision) throw new Error('当前书库版本 ' + catalog.revision + '，等待 ' + revision)
      return catalog
    } catch (error) {
      if (attempt === 13) throw error
      console.log(error instanceof Error ? error.message : String(error))
      await delay(5000)
    }
  }
}

const catalog = await publishedCatalog()
if (manifest) {
  if (manifest.revision !== revision || !manifest.files.length) throw new Error('部署验证清单的 SHA 或文件范围不符。')
  const items = [...manifest.files, ...(manifest.epub ?? [])]
  // Keep independent downloads bounded to avoid overloading the host.
  for (let i = 0; i < items.length; i += 6) {
    await Promise.all(items.slice(i, i + 6).map(async ({ path, bytes, sha256 }) => {
      const actual = Buffer.from(await (await read(path)).arrayBuffer())
      if (actual.length !== bytes || createHash('sha256').update(actual).digest('hex') !== sha256) {
        throw new Error('线上文件和该 SHA 构建产物不一致：' + path)
      }
    }))
  }
  console.log('已核对 ' + manifest.books.length + ' 本书的目录、正文和实际资源字节。')
  process.exit(0)
}
const ids = submittedBooks.flatMap((list) => list.split(/\s+/)).filter(Boolean)
const books = ids.length ? ids.map((id) => {
  const book = catalog.books.find((entry) => entry.id === id)
  if (!book) throw new Error('未找到已发布的馆藏 ' + id)
  return book
}) : catalog.books.slice(0, 1)
await read('', 'HEAD')

for (const book of books) {
  const images = new Set(book.cover ? [book.cover.src, book.cover.small] : [])
  for (const summary of book.chapters) {
    const chapter = await (await read('library/books/' + book.id + '/' + summary.id + '.json')).json()
    if (chapter.bookId !== book.id || chapter.id !== summary.id || chapter.blocks.length !== summary.count) {
      throw new Error(book.id + '/' + summary.id + ' 的正文与书库清单不一致')
    }
    for (const block of chapter.blocks) {
      for (const figure of block.figures) {
        images.add(figure.src)
        images.add(figure.small)
      }
    }
  }
  for (const file of [...images, ...Object.values(book.epubs ?? {})]) await read(file, 'HEAD')
  console.log('已核对 ' + book.title.zh + ' 的章节和图片' + (book.epubs ? '，并确认 EPUB 资源可访问。' : '。'))
}
