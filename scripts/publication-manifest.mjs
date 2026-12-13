import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

const [dist, out, ...rest] = process.argv.slice(2)
if (!dist || !out) throw new Error('Usage: publication-manifest.mjs dist output.json [book IDs]')
const catalog = JSON.parse(await readFile(join(dist, 'library/catalog.json'), 'utf8'))
const audio = await readdir(join(dist, 'audio'), { recursive: true, withFileTypes: true })
  .then((entries) => entries.filter((entry) => entry.isFile())
    .map((entry) => relative(dist, join(entry.parentPath, entry.name))).sort(), (error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
const audioBooks = audio.flatMap((path) => /^audio\/catalog\/([a-z0-9-]+)\//.exec(path)?.[1] ?? [])
const ids = [...new Set([...rest.flatMap((part) => part.split(/\s+/)).filter(Boolean), ...audioBooks])]
const selected = ids.length ? ids : catalog.books.slice(0, 1).map((book) => book.id)
if (!/^[a-f0-9]{40}$/.test(catalog.revision) || !selected.length) throw new Error('Missing deployment revision or books.')
const targets = new Set(['library/catalog.json', ...audio])
const epub = new Map()
const registry = await readFile('content/epub-releases.json', 'utf8').then(JSON.parse, (error) => {
  if (error.code === 'ENOENT') return {}
  throw error
})

for (const id of selected) {
  const book = catalog.books.find((entry) => entry.id === id)
  if (!book) throw new Error('No build output for book ' + id)
  if (book.cover) {
    targets.add(book.cover.src)
    targets.add(book.cover.small)
  }
  for (const summary of book.chapters) {
    const path = 'library/books/' + id + '/' + summary.id + '.json'
    targets.add(path)
    const chapter = JSON.parse(await readFile(join(dist, path), 'utf8'))
    for (const block of chapter.blocks) for (const figure of block.figures) {
      targets.add(figure.src)
      targets.add(figure.small)
    }
  }
  for (const [lang, url] of Object.entries(book.epubs ?? {})) {
    const entry = registry[id]?.editions?.[lang]
    if (!entry || !url.endsWith('/' + entry.name)) throw new Error('EPUB release manifest mismatch ' + id + '/' + lang)
    epub.set(url, { bytes: entry.bytes, sha256: entry.sha256 })
  }
}
const files = await Promise.all([...targets].map(async (path) => {
  if (!/^(?:library|audio)\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.(?:json|webp|mp3)$/.test(path)) {
    throw new Error('Unexpected output path: ' + path)
  }
  const bytes = await readFile(join(dist, path))
  return { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}))
await writeFile(out, JSON.stringify({ revision: catalog.revision, books: selected, files,
  epub: [...epub].map(([path, asset]) => ({ path, ...asset })) }) + '\n')
