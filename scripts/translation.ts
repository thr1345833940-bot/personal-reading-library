import { z } from 'zod'
import { contentHash, splitBlocks } from './blocks'
import { id } from './spec'
import type { MarkdownBlock } from './blocks'
import type { TranslationStatus } from '../src/lib/content-types'

type Document = ReturnType<typeof splitBlocks>
export type TranslationInput = { zh: Document; ja?: Document; meta: { source: Record<string, string>; context: Record<string, Record<string, string>> } }

export function sourceVersion(markdown: string, refs: string) {
  return contentHash(refs ? `${markdown}\n\n${refs}` : markdown)
}

export function translationStatus(hasJapanese: boolean, stamp: string | undefined, current: string): TranslationStatus {
  if (!hasJapanese) return 'missing'
  if (!stamp) return 'untracked'
  return stamp === current ? 'current' : 'stale'
}

export function translationQueue({ zh, ja, meta }: TranslationInput) {
  const japanese = new Map(ja?.blocks.map((block) => [block.id, block.markdown]))
  return zh.blocks.flatMap(({ id, markdown }) => {
    const sourceHash = sourceVersion(markdown, zh.references)
    const existing = japanese.get(id)
    const stampedSourceHash = meta.source[id] ?? null
    const status = translationStatus(existing !== undefined, meta.source[id], sourceHash)
    return status === 'current' ? [] : [{
      id, status, sourceHash, stampedSourceHash, markdown,
      previousJapanese: existing === undefined ? null : { markdown: existing, hash: sourceVersion(existing, ja!.references) },
    }]
  })
}

const hash = z.string().regex(/^[a-f0-9]{64}$/)
const nonempty = z.string().refine((value) => Boolean(value.trim()))

export const translationBatch = z.strictObject({
  format: z.literal('shuyu-ja-revisions'),
  version: z.literal(1),
  chapters: z.array(z.strictObject({
    chapter: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/),
    blocks: z.array(z.strictObject({
      id, sourceHash: hash, previousJapaneseHash: hash.nullable(), markdown: nonempty,
    })).min(1),
    references: z.strictObject({ previousHash: hash, markdown: z.string() }).optional(),
  })).min(1),
})
type Revision = z.infer<typeof translationBatch>['chapters'][number]

export function applyTranslationChapter(input: TranslationInput, revision: Revision) {
  const original = new Map(input.zh.blocks.map((block) => [block.id, block.markdown]))
  const translated = new Map(input.ja?.blocks.map((block) => [block.id, block.markdown]))
  const refs = input.ja?.references ?? ''
  const nextRefs = revision.references?.markdown.trim() ?? refs
  const newSource = { ...input.meta.source }

  if (revision.references && contentHash(refs) !== revision.references.previousHash) {
    throw new Error(`${revision.chapter}: 日语引用定义已更新，请重新提取任务`)
  }
  const selected = new Set<string>()
  for (const change of revision.blocks) {
    const label = revision.chapter + '/' + change.id
    if (selected.has(change.id)) throw new Error(`${label}: 区块重复`)
    selected.add(change.id)
    const zh = original.get(change.id)
    const ja = translated.get(change.id)
    if (zh === undefined || sourceVersion(zh, input.zh.references) !== change.sourceHash) {
      throw new Error(`${label}: 中文版本已变更，请重新提取任务`)
    }
    const previous = ja === undefined ? null : sourceVersion(ja, refs)
    if (previous !== change.previousJapaneseHash) throw new Error(`${label}: 日语版本已变更，请重新提取任务`)

    const checked = splitBlocks(`<!-- block: ${change.id} -->\n\n${change.markdown}`, label)
    if (checked.blocks.length !== 1 || checked.references) throw new Error(`${label}: 正文只可包含当前区块`)
    translated.set(change.id, checked.blocks[0]!.markdown)
    newSource[change.id] = change.sourceHash
  }
  const blocks: MarkdownBlock[] = input.zh.blocks.flatMap(({ id }) => {
    const markdown = translated.get(id)
    return markdown === undefined ? [] : [{ id, markdown }]
  })
  const formatted = blocks.map(({ id, markdown }) => `<!-- block: ${id} -->\n\n${markdown}\n`).join('\n')
  const markdown = formatted + (nextRefs ? `\n<!-- references -->\n\n${nextRefs}\n` : '')
  const checked = splitBlocks(markdown, revision.chapter)
  if (checked.references !== nextRefs || checked.blocks.length !== blocks.length) {
    throw new Error(`${revision.chapter}: 引用定义内存在区块标记`)
  }
  return { markdown, meta: { ...input.meta, source: newSource } }
}
