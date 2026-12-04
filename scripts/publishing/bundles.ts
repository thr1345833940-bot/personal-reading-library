import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { bookSpec, seriesSpec, tagSpec, id } from '../spec'
import { createTagIndex } from '../tags'
import { digest, stringify } from '../media/contracts'
import { newFilePath, privateFile, readLimited, writeAtomic } from '../media/storage'
import { ancestor, blob, changed, commitSha, hasCommit } from './git'

const project = fileURLToPath(new URL('../../', import.meta.url))
const bundleLimit = 140 * 1024 * 1024
const fileLimit = 24 * 1024 * 1024
export const sha = z.string().regex(/^[a-f0-9]{40}$/)
export const checksum = z.string().regex(/^[a-f0-9]{64}$/)
export const bytes = (content: Buffer | null) => content === null ? null : digest(content)

const encoded = z.base64().max(Math.ceil(fileLimit / 3) * 4)
const fileEntry = z.strictObject({
  path: z.string().min(1).max(240), before: encoded.nullable(), after: encoded.nullable(),
})
export const bundleSpec = z.strictObject({
  format: z.literal('shuyu-manuscript-v1'), book: id, base: sha, source: sha,
  changes: z.array(fileEntry).min(1).max(4096),
})
export type Bundle = z.infer<typeof bundleSpec>
type Tag = z.infer<typeof tagSpec>[number]
type Series = z.infer<typeof seriesSpec>
const encoder = (value: Buffer | null) => value?.toString('base64') ?? null
const decoder = (value: string | null) => value === null ? null : Buffer.from(value, 'base64')
export const same = (one: Buffer | null, other: Buffer | null) => one === null ? other === null : other !== null && one.equals(other)
const json = (file: Buffer | null) => file === null ? null : JSON.parse(file.toString('utf8')) as unknown
export const normalize = (name: string) => name.normalize('NFKC').trim().toLowerCase()

export function bookPath(path: string, book: string) {
  const prefix = 'content/books/' + book + '/'
  if (!path.startsWith(prefix)) return false
  const rest = path.slice(prefix.length)
  return rest === 'book.json' || /^chapters\/[a-z0-9]+(?:-[a-z0-9]+)*\/(?:zh\.md|ja\.md|ja\.meta\.json)$/.test(rest) ||
    /^media\/(?:[a-zA-Z0-9][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9][a-zA-Z0-9_.-]*\.(?:png|jpe?g|webp|avif)$/i.test(rest)
}
export const seriesPath = (path: string) => /^content\/series\/[a-z0-9]+(?:-[a-z0-9]+)*\.json$/.test(path)
export const tagsPath = 'content/tags.json'
export const allowedPath = (path: string, book: string) => bookPath(path, book) || seriesPath(path) || path === tagsPath

export async function privateOutput(out: string, value: unknown, limit = bundleLimit) {
  const file = privateFile(await newFilePath(out), project)
  const serialized = stringify(value)
  if (Buffer.byteLength(serialized) > limit) throw new Error('输出已超过大小预算。')
  await writeAtomic(file, serialized)
}

export async function readData(input: string, limit = bundleLimit) {
  return JSON.parse((await readLimited(input, limit)).toString('utf8')) as unknown
}

function rows(values: Tag[]) {
  const map = new Map(values.map((tag) => [tag.id, tag]))
  if (values.length !== map.size) throw new Error('标签 ID 重复。')
  return map
}

const canonicalAliases = (aliases?: string[]) => [...new Set(aliases ?? [])].sort()
const tagShape = (tag: Tag) => [tag.label, tag.parent ?? null]

function tagAdditions(before: Tag[], after: Tag[], bookTags: string[]) {
  const old = rows(before)
  const next = rows(after)
  const owned = new Set(bookTags)
  for (const tag of next.values()) if (owned.has(tag.id) && tag.parent) owned.add(tag.parent)
  for (const [key, tag] of old) {
    const current = next.get(key)
    if (!current || stringify(tagShape(tag)) !== stringify(tagShape(current)) ||
      canonicalAliases(tag.aliases).some((alias) => !current.aliases?.includes(alias))) {
      throw new Error('标签改名、删除、换父级或撤销别名需单独审查：' + key)
    }
  }
  const additions = after.filter((tag) => canonicalAliases(tag.aliases).length !== canonicalAliases(old.get(tag.id)?.aliases).length || !old.has(tag.id))
  for (const tag of additions) if (!owned.has(tag.id)) throw new Error('稿件包含其他书目的共享标签改动：' + tag.id)
  return additions
}

export function mergeTags(before: Buffer | null, proposal: Buffer | null, live: Buffer | null, bookTags: string[]) {
  const previous = tagSpec.parse(json(before))
  const after = tagSpec.parse(json(proposal))
  const current = tagSpec.parse(json(live))
  const additions = tagAdditions(previous, after, bookTags)
  const byId = rows(current)
  for (const tag of additions) {
    const concurrent = byId.get(tag.id)
    if (concurrent && stringify(tagShape(concurrent)) !== stringify(tagShape(tag))) throw new Error('同一标签 ID 的名称或父级冲突：' + tag.id)
    if (!concurrent && [...byId.values()].some((other) => normalize(other.label) === normalize(tag.label) && other.parent !== tag.parent)) {
      throw new Error('同名标签的父级冲突：' + tag.label)
    }
    const aliases = canonicalAliases([...(concurrent?.aliases ?? []), ...(tag.aliases ?? [])])
    byId.set(tag.id, { ...tag, aliases: aliases.length ? aliases : undefined })
  }
  const updated = [...byId.values()]
  createTagIndex(updated, tagsPath)
  return stringify(updated) === stringify(current) ? live : Buffer.from(stringify(updated))
}

function seriesChange(before: Buffer | null, after: Buffer | null, book: string, path: string, seriesName?: string) {
  const next = seriesSpec.parse(json(after))
  const previous = before ? seriesSpec.parse(json(before)) : null
  const own = (entries: Series['entries']) => entries.find((entry) => 'book' in entry && entry.book === book)
  const selected = own(next.entries)
  if (path !== 'content/series/' + next.id + '.json' || !selected ||
    !seriesName || ![next.id, ...(next.aliases ?? [])].includes(seriesName)) {
    throw new Error('系列清单改动须对应本书已确认的系列登记。')
  }
  if (previous && stringify({ ...previous, entries: [] }) !== stringify({ ...next, entries: [] })) {
    throw new Error('系列标题、别名或简介需单独审查：' + next.id)
  }
  const withoutBook = (entries: Series['entries']) => entries.filter((entry) => entry.id !== selected.id && (!('book' in entry) || entry.book !== book))
  if (stringify(withoutBook(previous?.entries ?? [])) !== stringify(withoutBook(next.entries))) {
    throw new Error('同一稿件不可擅自增删或调整其他系列篇目。')
  }
  if (previous?.entries.some((entry) => entry.id === selected.id && 'book' in entry && entry.book !== book)) {
    throw new Error('该系列篇目位置已绑定其他书目。')
  }
}

export function unpack(cwd: string, raw: unknown) {
  const bundle = bundleSpec.parse(raw)
  if (new Set(bundle.changes.map((entry) => entry.path)).size !== bundle.changes.length) throw new Error('稿件包含重复路径。')
  const sourceVerified = hasCommit(cwd, bundle.source)
  if (sourceVerified && !ancestor(cwd, bundle.base, bundle.source)) throw new Error('稿件源提交的基线不符。')
  const changes = bundle.changes.map(({ path, before, after }) => {
    if (!allowedPath(path, bundle.book)) throw new Error('稿件存在越界或超出授权范围的路径：' + path)
    const old = decoder(before)
    const next = decoder(after)
    if (same(old, next) || (old?.length ?? 0) > fileLimit || (next?.length ?? 0) > fileLimit) throw new Error('稿件差异为空或超出大小限制：' + path)
    if (!same(old, blob(cwd, bundle.base, path))) throw new Error('原稿基线与 Git 中的实际内容不符：' + path)
    if (sourceVerified && !same(next, blob(cwd, bundle.source, path))) throw new Error('稿件与标记的源提交不符：' + path)
    return { path, before: old, after: next }
  })
  const manifest = changes.find((entry) => entry.path === 'content/books/' + bundle.book + '/book.json')
  const metadata = bookSpec.parse(json(manifest ? manifest.after : blob(cwd, bundle.base, 'content/books/' + bundle.book + '/book.json')))
  if (metadata.id !== bundle.book || !changes.some((entry) => bookPath(entry.path, bundle.book))) {
    throw new Error('稿件须包含指定书目的变动。')
  }
  for (const entry of changes) {
    if (entry.path === tagsPath) tagAdditions(tagSpec.parse(json(entry.before)), tagSpec.parse(json(entry.after)), metadata.category ? [] : metadata.tags)
    if (seriesPath(entry.path)) seriesChange(entry.before, entry.after, bundle.book, entry.path, metadata.series)
  }
  return { bundle, changes, metadata, sourceVerified }
}

export async function exportBundle(cwd: string, book: string, baseRef: string, sourceRef: string, out: string) {
  id.parse(book)
  const base = commitSha(cwd, baseRef)
  const source = commitSha(cwd, sourceRef)
  if (!ancestor(cwd, base, source)) throw new Error('稿件基线须是指定源提交的祖先。')
  const paths = changed(cwd, base, source)
  for (const path of paths) if (!allowedPath(path, book)) throw new Error('稿件分支包含其他变动：' + path)
  const pack: Bundle = { format: 'shuyu-manuscript-v1', book, base, source, changes: paths.map((path) => ({
    path, before: encoder(blob(cwd, base, path)), after: encoder(blob(cwd, source, path)),
  })) }
  unpack(cwd, pack)
  await privateOutput(out, pack)
  return pack
}

export async function loadBundle(cwd: string, input: string) {
  return unpack(cwd, await readData(input))
}
