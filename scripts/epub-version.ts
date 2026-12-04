import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Book, Chapter, Media } from '../src/lib/content-types'
import { id } from './spec'

export const releaseFile = 'content/epub-releases.json'
const hash = z.string().regex(/^[a-f0-9]{64}$/)
export const assetSpec = z.strictObject({
  name: z.string().regex(/^[a-z0-9-]+-(?:zh|ja)-[a-f0-9]{16}-[a-f0-9]{16}\.epub$/),
  bytes: z.number().int().positive(), sha256: hash,
})
export const editionSpec = z.strictObject({
  source: hash, sourceCommit: z.string().regex(/^[a-f0-9]{40}$/),
  editions: z.strictObject({ zh: assetSpec, ja: assetSpec.optional() }),
})
export const epubRegistry = z.record(id, editionSpec)
export type VersionedEdition = z.infer<typeof editionSpec>
export type EditionAsset = z.infer<typeof assetSpec>

const packager = await readFile(new URL('./epub.ts', import.meta.url))

export async function bookVersion(publicDir: string, book: Book, chapters: Chapter[]) {
  const cover = book.cover
  const media = new Map<string, Media>()
  if (cover) media.set(cover.id, cover)
  for (const chapter of chapters) for (const block of chapter.blocks) {
    for (const figure of block.figures) media.set(figure.id, figure)
  }
  const bytes = await Promise.all([...media.values()].map(async ({ id, src }) =>
    [id, createHash('sha256').update(await readFile(join(publicDir, src))).digest('hex')]))
  const payload = [book.id, book.title, book.description, book.published, cover, chapters.map(({ backlinks: _links, ...chapter }) => chapter), bytes]
  return createHash('sha256').update(packager).update(JSON.stringify(payload)).digest('hex')
}

export function editionName(book: string, language: 'zh' | 'ja', source: string, binary: string) {
  return book + '-' + language + '-' + source.slice(0, 16) + '-' + binary.slice(0, 16) + '.epub'
}

export function matchedEdition(book: string, current: string | undefined, entry: VersionedEdition | undefined) {
  if (!entry || entry.source !== current) return undefined
  for (const [lang, data] of Object.entries(entry.editions)) {
    if (data.name !== editionName(book, lang as 'zh' | 'ja', entry.source, data.sha256)) {
      throw new Error('EPUB 资产与书籍、语言或版本不符：' + book)
    }
  }
  return entry
}
