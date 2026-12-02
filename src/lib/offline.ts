import type { Book, Chapter, SearchPassage } from './content-types'
import { catalog, resourceUrl, searchPassages } from './resources'
import { chapterSearchPassages, matchPassages } from './search'
import { getCapabilities } from './site'

const absolute = (path: string) => new URL(resourceUrl(path), document.baseURI).href
const prefix = () => 'shuyu|' + absolute('./') + '|'
const pointer = (book: string) => absolute('.offline/' + book)
const indexCache = () => caches.open(prefix() + 'saved')

export function supportsOffline() {
  return import.meta.env.PROD && isSecureContext && 'serviceWorker' in navigator && 'caches' in globalThis
}

let registration: Promise<ServiceWorkerRegistration> | undefined

export function registerOffline() {
  if (!supportsOffline()) throw new Error('当前浏览器未启用离线存储。')
  registration ??= navigator.serviceWorker.register(absolute('sw.js'), { scope: absolute('./') }).catch((error) => {
    registration = undefined
    throw error
  })
  return registration
}

export async function hasOfflineBook(book: string) {
  const record = await (await indexCache()).match(pointer(book))
  if (!record) return false
  const { cacheName } = await record.json()
  return caches.has(cacheName)
}

export interface LibrarySearchResult {
  results: SearchPassage[]
  offlineBooks?: Set<string>
}

export async function searchLibrary(terms: string[]): Promise<LibrarySearchResult> {
  if (!supportsOffline() || !(await getCapabilities()).offline) {
    return { results: await searchPassages(terms) }
  }

  if (navigator.onLine) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4000)
    try {
      return { results: await searchPassages(terms, { cache: 'no-cache', signal: controller.signal }) }
    } catch {
      // A browser can report that it is online even when the site is unreachable.
    } finally {
      clearTimeout(timer)
    }
  }

  const offlineBooks = new Set<string>()
  const docs: SearchPassage[] = []
  const index = await indexCache()
  for (const book of catalog.books) {
    const saved = await index.match(pointer(book.id))
    if (!saved) continue
    const { cacheName } = await saved.json()
    for (const chapter of book.chapters) {
      const response = await caches.match(absolute(`library/books/${book.id}/${chapter.id}.json`), { cacheName })
      if (!response) continue
      const data: Chapter = await response.json()
      offlineBooks.add(book.id)
      for (const passage of chapterSearchPassages(data)) docs.push(passage)
    }
  }
  return { results: matchPassages(docs, terms), offlineBooks }
}

async function download(path: string) {
  const url = absolute(path)
  const response = await fetch(url, { cache: 'reload', redirect: 'error' })
  if (!response.ok) throw new Error('离线资料下载失败。')
  return { url, response }
}

export async function saveOfflineBook(book: Book) {
  await registerOffline()
  const ready = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<undefined>((resolve) => setTimeout(resolve, 15_000)),
  ])
  if (!ready) throw new Error('离线阅读暂未准备好，请稍后重试。')
  const index = await indexCache()
  const key = pointer(book.id)
  const previous = await (await index.match(key))?.json()
  const cacheName = prefix() + 'book|' + book.id + '|' + crypto.randomUUID()
  const cache = await caches.open(cacheName)
  try {
    const figures = new Set(book.cover ? [book.cover.src, book.cover.small] : [])
    // Bound downloads by a chapter rather than keeping an entire book's responses in memory.
    for (const chapter of book.chapters) {
      const { url, response } = await download(`library/books/${book.id}/${chapter.id}.json`)
      const data: Chapter = await response.clone().json()
      for (const block of data.blocks) for (const figure of block.figures) {
        figures.add(figure.src)
        figures.add(figure.small)
      }
      await cache.put(url, response)
    }
    for (const path of figures) {
      const { url, response } = await download(path)
      await cache.put(url, response)
    }
    await index.put(key, Response.json({ cacheName }))
  } catch (error) {
    await caches.delete(cacheName)
    throw error
  }
  if (previous?.cacheName) await caches.delete(previous.cacheName)
}

export async function removeOfflineBook(book: string) {
  const index = await indexCache()
  const key = pointer(book)
  const previous = await (await index.match(key))?.json()
  await index.delete(key)
  if (previous?.cacheName) await caches.delete(previous.cacheName)
}
