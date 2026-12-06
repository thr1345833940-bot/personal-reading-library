import { lstat, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { z } from 'zod'
import { digest, hash, maxJsonBytes, stringify } from '../media/contracts'
import { contains, ensureDir, readLimited, writeAtomic } from '../media/storage'
import { id } from '../spec'

const text = z.string().refine((value) => Boolean(value.trim()), '需要保留非空原文。')
const url = z.url({ protocol: /^https$/ })
const locator = z.object({ title: text, url: url.optional(), conversation: id.optional(), at: text })
const targetSpec = z.union([z.strictObject({ book: id }), z.strictObject({ series: id, entry: id })])
export type Target = z.infer<typeof targetSpec>
const targetKey = (target: Target) => 'book' in target ? target.book : target.series + '/' + target.entry
const excerpt = z.object({ at: text, text: text.optional() })
const conversation = z.strictObject({
  id, title: text, conversationId: text.optional(), url: url.optional(), contribution: text.optional(),
  excerpts: z.array(excerpt.strict().extend({ kind: z.enum(['discussion', 'draft']) })),
})
const lead = z.strictObject({
  id, kind: z.enum(['user', 'assistant', 'external']), origin: locator.strict(),
  text: text.optional(), claim: text.optional(), question: text.optional(), outcome: text.optional(),
})
const handoffSpec = z.strictObject({
  format: z.literal('shuyu-handoff-v1'), target: targetSpec, previous: hash.optional(),
  conversations: z.array(conversation).default([]), leads: z.array(lead).default([]), next: text.optional(),
}).refine(({ conversations, leads }) => new Set(conversations.map(({ id }) => id)).size === conversations.length &&
  new Set(leads.map(({ id }) => id)).size === leads.length, '同一交接内的对话或线索 ID 重复。')

type Handoff = z.infer<typeof handoffSpec>
export type Snapshot = { revision: string; record: Handoff }
const missingSpec = z.object({ code: z.string(), at: z.string() })
export const rewriteSpec = z.strictObject({
  format: z.literal('shuyu-rewrite-sources-v1'), target: targetSpec, book: id.optional(),
  handoff: hash, requirements: text, missing: z.array(missingSpec),
  conversations: z.array(conversation.extend({ excerpts: z.array(excerpt.strict().required()) })),
  leads: z.array(lead.omit({ outcome: true }).required({ text: true })),
})

export function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function isMissing(error: unknown) {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

export async function openPrivate(cwd: string, path: string) {
  const root = await realpath(resolve(path))
  const checkout = await realpath(cwd)
  if (contains(checkout, root) || contains(root, checkout) || !(await lstat(root)).isDirectory()) {
    throw new Error('请使用与项目目录分开的私有工作目录。')
  }
  async function location(path: string) {
    const file = resolve(path)
    if (!contains(root, file) || file === root) throw new Error('路径必须位于私有工作目录：' + path)
    const parent = dirname(file)
    if (await realpath(parent) !== parent) throw new Error('私有路径不能经过符号链接：' + path)
    const info = await lstat(file).catch((error: NodeJS.ErrnoException) => {
      if (!isMissing(error)) throw error
    })
    if (info?.isSymbolicLink()) throw new Error('私有路径不能使用符号链接：' + path)
    return file
  }
  async function files(dir: string) {
    const folder = join(root, dir)
    try {
      if (await realpath(folder) !== folder) throw new Error('私有目录不能使用符号链接：' + dir)
      return (await readdir(folder, { withFileTypes: true })).filter((entry) => entry.name.endsWith('.json'))
        .map((entry) => join(folder, entry.name)).sort()
    } catch (error) {
      if (isMissing(error)) return []
      throw error
    }
  }
  async function read<T>(file: string, spec: z.ZodType<T>, limit = maxJsonBytes) {
    const data = await readLimited(await location(file), limit)
    return spec.parse(JSON.parse(data.toString('utf8')))
  }
  async function write(file: string, data: string) {
    const target = await location(file)
    if (Buffer.byteLength(data) > maxJsonBytes) throw new Error('交接文件超过 2 MiB，请拆分来源材料。')
    try { await writeAtomic(target, data) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      if (!(await readLimited(target, maxJsonBytes)).equals(Buffer.from(data))) throw new Error('输出已有不同内容：' + file)
      return 'already-present'
    }
    return 'saved'
  }
  return { root, files, location, read, write, relative: (file: string) => relative(root, file) }
}

export type PrivateArea = Awaited<ReturnType<typeof openPrivate>>

async function readSnapshot(area: PrivateArea, path: string): Promise<Snapshot> {
  const record = await area.read(path, handoffSpec)
  const revision = digest(stringify(record))
  if (basename(path) !== revision + '.json') throw new Error('交接文件与版本摘要不符。')
  return { revision, record }
}

export async function importHandoff(area: PrivateArea, input: string) {
  const record = await area.read(input, handoffSpec)
  if (record.previous) {
    const before = await readSnapshot(area, join(area.root, 'handoffs', record.previous + '.json'))
    if (targetKey(before.record.target) !== targetKey(record.target)) throw new Error('交接更新的目标与上一版不同。')
  }
  const data = stringify(record)
  const revision = digest(data)
  const folder = join(area.root, 'handoffs')
  await ensureDir(folder)
  const state = await area.write(join(folder, revision + '.json'), data)
  return { state, revision, target: record.target }
}

export async function handoffIndex(area: PrivateArea) {
  const index = new Map<string, Snapshot[]>()
  const errors: { file: string; reason: string }[] = []
  for (const path of await area.files('handoffs')) {
    try {
      const snapshot = await readSnapshot(area, path)
      const key = targetKey(snapshot.record.target)
      const list = index.get(key) ?? []
      list.push(snapshot)
      index.set(key, list)
    } catch (error) { errors.push({ file: area.relative(path), reason: describe(error) }) }
  }
  return { index, errors }
}

export function handoffHeads(index: Awaited<ReturnType<typeof handoffIndex>>['index'], targets: Target[]) {
  return targets.flatMap((target) => {
    const records = index.get(targetKey(target)) ?? []
    const replaced = new Set(records.map(({ record }) => record.previous))
    return records.filter(({ revision }) => !replaced.has(revision))
  })
}

export function sourceGaps(record: Handoff) {
  const missing: z.infer<typeof missingSpec>[] = []
  if (!record.conversations.length) missing.push({ code: 'source-conversation', at: 'conversations' })
  for (const item of record.conversations) {
    if (!item.url && !item.conversationId) missing.push({ code: 'conversation-locator', at: item.id })
    const discussion = item.excerpts.filter(({ kind }) => kind === 'discussion')
    if (!discussion.length) missing.push({ code: 'discussion-excerpts', at: item.id })
    for (const { at, text } of discussion) {
      if (!text) missing.push({ code: 'verbatim-excerpt', at: item.id + '/' + at })
    }
  }
  if (!record.leads.length) missing.push({ code: 'research-leads', at: 'leads' })
  for (const item of record.leads) {
    if (!item.text) missing.push({ code: 'verbatim-lead', at: item.id })
    if (!item.origin.url && !record.conversations.some(({ id }) => id === item.origin.conversation)) {
      missing.push({ code: 'lead-origin', at: item.id })
    }
  }
  return missing
}

export async function writeRewriteSources(area: PrivateArea, snapshot: Snapshot, book: string | undefined,
  requirementsFile: string, out: string) {
  const requirements = (await readLimited(await area.location(requirementsFile), maxJsonBytes)).toString('utf8')
  const { record, revision } = snapshot
  const missing = sourceGaps(record)
  const conversations = record.conversations.map(({ excerpts, ...identity }) => ({
    ...identity, excerpts: excerpts.flatMap(({ kind, at, text }) => kind === 'discussion' && text ? [{ at, text }] : []),
  }))
  const leads = record.leads.flatMap(({ outcome: _outcome, ...item }) => item.text ? [{ ...item, text: item.text }] : [])
  const packet = rewriteSpec.parse({ format: 'shuyu-rewrite-sources-v1', target: record.target, book,
    handoff: revision, requirements, missing, conversations, leads })
  return { state: await area.write(out, stringify(packet)), handoff: revision, out, missing }
}
