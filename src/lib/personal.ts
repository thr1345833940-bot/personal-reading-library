import { openDB } from 'idb'
import type { DBSchema } from 'idb'
import { z } from 'zod'
import type { Book } from './content-types'
import { downloadJson } from './download'

const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80)
const language = z.enum(['zh', 'ja'])
const unit = z.number().min(0).max(1)
const time = z.number().int().nonnegative()
const position = z.strictObject({ blockId: id, fraction: unit })

export const noteTypes = {
  note: '普通笔记',
  question: '疑问',
  research: '待研究',
  fact: '事实核查',
  edit: '内容修改建议',
  redundancy: '叙事冗余',
  japanese: '日语学习记录',
} as const

const category = z.enum(['note', 'question', 'research', 'fact', 'edit', 'redundancy', 'japanese'])
const anchor = z.strictObject({
  bookId: id,
  chapterId: id,
  blockId: id,
  language,
  version: z.string().regex(/^[a-f0-9]{64}$/),
  quote: z.string().max(4000),
  prefix: z.string().max(80),
  suffix: z.string().max(80),
  start: z.number().int().nonnegative(),
  fraction: unit,
})
const researchOutcome = z.strictObject({
  summary: z.string().trim().min(1).max(12_000),
  sources: z.array(z.strictObject({
    title: z.string().trim().min(1).max(500),
    url: z.url({ protocol: /^https$/ }).max(2000),
  })).max(20),
})
const annotation = z.strictObject({
  id: z.uuid(),
  kind: z.enum(['highlight', 'note', 'bookmark']),
  category,
  body: z.string().max(20_000),
  anchor,
  createdAt: time,
  updatedAt: time,
  star: z.strictObject({ active: z.boolean(), updatedAt: time }).optional(),
  deleted: z.boolean().optional(),
  workflow: z.enum(['open', 'done']).optional(),
  researchResult: researchOutcome.optional(),
})

const editorialCategory = z.enum(['expand', 'concise', 'keep', 'error', 'other'])
export const editorialTypes: Record<z.infer<typeof editorialCategory>, string> = {
  expand: '需要展开',
  concise: '语言啰嗦',
  keep: '写得好，值得保留',
  error: '疑似有误',
  other: '其他编辑意见',
}

const editorial = z.strictObject({
  id: z.uuid(),
  category: editorialCategory,
  body: z.string().max(20_000),
  anchor,
  createdAt: time,
  updatedAt: time,
  workflow: z.enum(['open', 'done']),
  deleted: z.boolean().optional(),
})
const writingRule = z.strictObject({
  id: z.uuid(),
  text: z.string().trim().min(1).max(2000),
  updatedAt: time,
  deleted: z.boolean().optional(),
})

const researchResultFile = z.strictObject({
  format: z.literal('shuyu-research-results'),
  version: z.literal(1),
  results: z.array(z.strictObject({
    id: z.uuid(), basedOn: time, outcome: researchOutcome,
  })).min(1).max(500),
})

const progress = z.strictObject({
  id: z.string(),
  bookId: id,
  chapterId: id,
  position,
  percent: unit,
  furthest: unit.optional(),
  updatedAt: time,
}).refine((entry) => entry.id === chapterKey(entry.bookId, entry.chapterId))

const bookState = z.strictObject({
  id,
  favorite: z.boolean(),
  status: z.enum(['auto', 'later', 'reading', 'finished']),
  updatedAt: time,
})

const preferences = z.strictObject({
  id: z.literal('reader'),
  theme: z.enum(['light', 'paper', 'dark']),
  fontSize: z.number().int().min(16).max(30),
  lineHeight: z.number().min(1.5).max(2.5),
  mode: z.enum(['zh', 'ja', 'paired', 'columns', 'with-zh']),
  ruby: z.boolean(),
  speechLanguage: language,
  rate: z.number().min(0.6).max(2),
  follow: z.boolean(),
  speechEngine: z.enum(['system', 'neural']).optional(),
  speechLoop: z.enum(['none', 'sentence', 'paragraph']).optional(),
  speechAlternating: z.boolean().optional(),
  updatedAt: time,
})

const vocabulary = z.strictObject({
  id: z.string().min(1).max(100),
  bookId: id.optional(),
  chapterId: id.optional(),
  blockId: id.optional(),
  starred: z.boolean(),
  excerpt: z.string().max(1200).optional(),
  context: z.string().max(1000).optional(),
  intervalDays: z.number().int().min(0).max(30).optional(),
  dueAt: time.optional(),
  updatedAt: time,
}).refine((entry) => Boolean(entry.bookId) === Boolean(entry.chapterId) && Boolean(entry.bookId) === Boolean(entry.blockId))

const speech = z.strictObject({
  id: z.string(),
  bookId: id,
  chapterId: id,
  blockId: id,
  language,
  version: z.string().regex(/^[a-f0-9]{64}$/),
  offset: z.number().int().nonnegative(),
  updatedAt: time,
}).refine((entry) => entry.id === speechKey(entry.bookId, entry.chapterId, entry.language))

const schemas = { progress, bookState, preferences, annotations: annotation, vocabulary, speech, editorial, writingRules: writingRule }
type Table = keyof typeof schemas
type Records = { [K in Table]: z.infer<typeof schemas[K]> }
type Tables = { [K in Table]: Records[K][] }
type LibraryDB = DBSchema & { [K in Table]: { key: string; value: Records[K] } }

const stores = Object.keys(schemas) as Table[]
const progressJournal = 'shuyu.pending-progress.v1'

function readPendingPosition() {
  try {
    const record = progress.safeParse(JSON.parse(sessionStorage.getItem(progressJournal) ?? 'null'))
    if (record.success) return record.data
  } catch { /* Browser storage may be disabled. */ }
}

function stagePosition(record: Progress) {
  try { sessionStorage.setItem(progressJournal, JSON.stringify(record)) } catch { /* IndexedDB still handles normal persistence. */ }
}

function clearPendingPosition(record: Progress) {
  try {
    const pending = readPendingPosition()
    if (pending?.id === record.id && pending.updatedAt <= record.updatedAt) sessionStorage.removeItem(progressJournal)
  } catch { /* Browser storage may be disabled. */ }
}
export const backupSchema = z.strictObject({
  format: z.literal('shuyu-library'),
  version: z.literal(1),
  exportedAt: time,
  data: z.strictObject({
    progress: z.array(progress),
    bookState: z.array(bookState),
    preferences: z.array(preferences),
    annotations: z.array(annotation),
    vocabulary: z.array(vocabulary),
    speech: z.array(speech),
    editorial: z.array(editorial).default([]),
    writingRules: z.array(writingRule).default([]),
  }),
})

export const notesSnapshotSchema = z.strictObject({
  annotations: z.array(annotation),
  editorial: z.array(editorial),
  writingRules: z.array(writingRule),
})

export type NotesSnapshot = z.infer<typeof notesSnapshotSchema>
export type PersonalBackup = z.infer<typeof backupSchema>
export type Preferences = Records['preferences']
export type Annotation = Records['annotations']
export type Anchor = z.infer<typeof anchor>
export type NoteCategory = z.infer<typeof category>
export type Position = z.infer<typeof position>
export type Progress = Records['progress']
export type BookState = Records['bookState']
export type SpeechProgress = Records['speech']
export type EditorialFeedback = Records['editorial']
export type EditorialCategory = EditorialFeedback['category']
export type WritingRule = Records['writingRules']

const researchCategories: NoteCategory[] = ['question', 'research', 'fact', 'edit', 'redundancy']
export const isResearchTask = (entry: Annotation) => entry.kind === 'note' && researchCategories.includes(entry.category)
export type Vocabulary = Records['vocabulary']

export const defaults: Preferences = {
  id: 'reader', theme: 'light', fontSize: 20, lineHeight: 1.95, mode: 'zh', ruby: true,
  speechLanguage: 'zh', rate: 1, follow: true, updatedAt: 0,
}

export function chapterKey(book: string, chapter: string) {
  return `${book}/${chapter}`
}

export function speechKey(book: string, chapter: string, lang: string) {
  return `${chapterKey(book, chapter)}/${lang}`
}

type Snapshot = Tables & { ready: boolean; error?: string }
let snapshot: Snapshot = {
  progress: [], bookState: [], preferences: [], annotations: [], vocabulary: [], speech: [],
  editorial: [], writingRules: [],
  ready: false,
}

const listeners = new Set<() => void>()
let initialized = false
let database: ReturnType<typeof openDB<LibraryDB>> | undefined
let queue: Promise<unknown> = Promise.resolve()

function publish(next: Snapshot) {
  snapshot = next
  for (const listener of listeners) listener()
}

function db() {
  database ??= openDB<LibraryDB>('shuyu-personal-library', 2, {
    upgrade(database) {
      for (const store of stores) {
        if (!database.objectStoreNames.contains(store)) database.createObjectStore(store, { keyPath: 'id' })
      }
    },
    blocked() {
      publish({ ...snapshot, error: '书屿正等待更新本地存储。请关闭其他书屿标签页，或等它们刷新。' })
    },
    blocking() {
      const current = database
      database = undefined
      void current?.then((connection) => connection.close())
    },
    terminated() { database = undefined },
  })
  return database
}

function enqueue<T>(operation: () => Promise<T>) {
  const result = queue.then(operation)
  queue = result.catch(() => undefined)
  return result
}

async function loadTables() {
  const transaction = (await db()).transaction(stores, 'readonly')
  const entries = await Promise.all(stores.map(async (store) => [store, await transaction.objectStore(store).getAll()]))
  await transaction.done
  return Object.fromEntries(entries) as Tables
}

export function initializePersonal() {
  if (initialized) return
  initialized = true
  void enqueue(async () => {
    const pending = readPendingPosition()
    try {
      const tables = await loadTables()
      const durable = pending && tables.progress.find((entry) => entry.id === pending.id)
      const recover = pending && (!durable || pending.updatedAt >= durable.updatedAt)
      if (recover) tables.progress = merge(tables.progress, [pending])
      publish({ ...tables, ready: true })
      if (recover) void savePersonal('progress', pending)
      else if (pending) clearPendingPosition(pending)
    } catch {
      const restored = pending ? merge(snapshot.progress, [pending]) : snapshot.progress
      publish({ ...snapshot, progress: restored, ready: true, error: '浏览器无法保存本地数据。可在离开前导出本次阅读的备份。' })
    }
  })
}

export const subscribePersonal = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const getPersonal = () => snapshot

export function newest<T extends { updatedAt: number }>(entries: T[]) {
  return [...entries].sort((a, b) => b.updatedAt - a.updatedAt)
}

export function bookProgress(data: Pick<Tables, 'progress' | 'bookState'>, book: Book) {
  const entries = data.progress.filter((entry) => entry.bookId === book.id && book.chapters.some((chapter) => chapter.id === entry.chapterId))
  const latest = newest(entries)[0]
  const percent = entries.reduce((sum, entry) => sum + (entry.furthest ?? entry.percent), 0) / book.chapters.length
  const state = data.bookState.find((entry) => entry.id === book.id)
  const status: 'later' | 'reading' | 'finished' | 'unread' = state && state.status !== 'auto'
    ? state.status : percent >= 0.99 ? 'finished' : latest ? 'reading' : 'unread'
  return { latest, percent, favorite: state?.favorite ?? false, state, status }
}

type MergeableRecord = { id: string; updatedAt: number; deleted?: boolean; star?: Annotation['star'] }

function latestRecord<T extends MergeableRecord>(prior: T, incoming: T): T {
  if (incoming.updatedAt !== prior.updatedAt) return incoming.updatedAt > prior.updatedAt ? incoming : prior
  if (Boolean(incoming.deleted) !== Boolean(prior.deleted)) return incoming.deleted ? incoming : prior
  const { star: priorStar, ...priorContent } = prior
  const { star: incomingStar, ...incomingContent } = incoming
  return JSON.stringify(incomingContent) >= JSON.stringify(priorContent) ? incoming : prior
}

function latestStar(prior: Annotation['star'], incoming: Annotation['star']) {
  if (!prior || !incoming) return prior ?? incoming
  if (incoming.updatedAt !== prior.updatedAt) return incoming.updatedAt > prior.updatedAt ? incoming : prior
  return incoming.active ? prior : incoming
}

function merge<T extends MergeableRecord>(current: T[], incoming: T[]) {
  const entries = new Map(current.map((record) => [record.id, record]))
  for (const record of incoming) {
    const prior = entries.get(record.id)
    if (!prior) {
      entries.set(record.id, record)
      continue
    }
    let latest = latestRecord(prior, record)
    // Stars merge independently so they cannot replace edits or invalidate exported research tasks.
    const star = latestStar(prior.star, record.star)
    if (star !== latest.star) latest = { ...latest, star }
    if ('percent' in prior && 'percent' in record) {
      const earlier = prior as unknown as Progress
      const later = record as unknown as Progress
      latest = { ...latest, furthest: Math.max(earlier.furthest ?? earlier.percent, later.furthest ?? later.percent) }
    }
    entries.set(record.id, latest)
  }
  return [...entries.values()]
}

export function savePersonal<K extends Table>(table: K, value: Records[K]) {
  initializePersonal()
  const current = (snapshot[table] as Records[K][]).find((entry) => entry.id === value.id)
  const record = { ...value, updatedAt: Math.max(value.updatedAt, (current?.updatedAt ?? -1) + 1) }
  if (table === 'progress') {
    const position = record as Progress
    const earlier = current as Progress | undefined
    position.furthest = Math.max(position.percent, position.furthest ?? 0, earlier?.furthest ?? earlier?.percent ?? 0)
    stagePosition(position)
  }
  return saveRecord(table, record)
}

function saveRecord<K extends Table>(table: K, record: Records[K]) {
  if (snapshot.ready) publish({ ...snapshot, [table]: merge(snapshot[table] as Records[K][], [record]) })

  return enqueue(async () => {
    let committed = record
    let error = snapshot.error
    try {
      const transaction = (await db()).transaction(table, 'readwrite')
      const store = transaction.objectStore(table)
      const prior = await store.get(record.id) as Records[K] | undefined
      if (prior) committed = merge([prior], [record])[0]!
      if (committed !== prior) await store.put(committed)
      await transaction.done
      if (table === 'progress') clearPendingPosition(committed as Progress)
    } catch {
      error = '浏览器无法保存本地数据。可在离开前导出本次阅读的备份。'
    }
    const rows = snapshot[table] as Records[K][]
    const same = rows.find((entry) => entry.id === record.id)
    if (same !== committed || error !== snapshot.error) {
      publish({ ...snapshot, [table]: merge(rows, [committed]), error })
    }
  })
}

export function toggleAnnotationStar(id: string) {
  const record = snapshot.annotations.find((entry) => entry.id === id)
  if (!record || record.deleted) return
  return saveRecord('annotations', {
    ...record,
    star: { active: !record.star?.active, updatedAt: Math.max(Date.now(), (record.star?.updatedAt ?? -1) + 1) },
  })
}

export function updatePreferences(change: Partial<Omit<Preferences, 'id' | 'updatedAt'>>) {
  const current = getPersonal().preferences[0] ?? defaults
  return savePersonal('preferences', { ...current, ...change, updatedAt: Date.now() })
}

export function updateBookState(bookId: string, change: Partial<Pick<BookState, 'favorite' | 'status'>>) {
  const current = getPersonal().bookState.find((entry) => entry.id === bookId)
  return savePersonal('bookState', {
    id: bookId, favorite: current?.favorite ?? false, status: current?.status ?? 'auto',
    ...change, updatedAt: Date.now(),
  })
}

export function personalBackup(): Promise<PersonalBackup> {
  initializePersonal()
  return enqueue(async () => {
    const data = Object.fromEntries(stores.map((store) => [store, snapshot[store]])) as Tables
    return { format: 'shuyu-library', version: 1, exportedAt: Date.now(), data }
  })
}

export async function downloadBackup() {
  const backup = await personalBackup()
  downloadJson(backup, `书屿-${new Date().toISOString().slice(0, 10)}.library-backup.json`)
}

export async function restoreBackup(file: File) {
  if (file.size > 32 * 1024 * 1024) throw new Error('备份文件超过 32 MB。')
  let payload: unknown
  try {
    payload = JSON.parse(await file.text())
  } catch {
    throw new Error('选择的文件无法读取为 JSON。')
  }
  return mergePersonalBackup(payload)
}

export async function importResearchResults(file: File) {
  if (file.size > 4 * 1024 * 1024) throw new Error('研究结果文件超过 4 MB。')
  let payload: unknown
  try { payload = JSON.parse(await file.text()) }
  catch { throw new Error('选择的文件无法读取为 JSON。') }
  const parsed = researchResultFile.safeParse(payload)
  if (!parsed.success) throw new Error('这个文件与书屿研究结果格式不兼容。')
  const results = parsed.data.results
  if (new Set(results.map(({ id }) => id)).size !== results.length) throw new Error('研究结果包含重复的任务编号。')

  initializePersonal()
  return enqueue(async () => {
    const transaction = (await db()).transaction('annotations', 'readwrite')
    const written: Annotation[] = []
    try {
      for (const { id, basedOn, outcome } of results) {
        const note = await transaction.store.get(id)
        if (!note || note.deleted || !isResearchTask(note) || note.workflow === 'done' || note.updatedAt !== basedOn) continue
        const record = { ...note, researchResult: outcome, updatedAt: Math.max(Date.now(), note.updatedAt + 1) }
        await transaction.store.put(record)
        written.push(record)
      }
      await transaction.done
    } catch {
      try { transaction.abort() } catch { /* Already finished. */ }
      await transaction.done.catch(() => undefined)
      throw new Error('浏览器未能保存研究结果。')
    }
    if (written.length) publish({ ...snapshot, annotations: merge(snapshot.annotations, written) })
    return { applied: written.length, skipped: results.length - written.length }
  })
}

export async function mergePersonalBackup(payload: unknown) {
  const validated = backupSchema.safeParse(payload)
  if (!validated.success) throw new Error('这个文件与书屿备份格式不兼容。')
  return mergeTables(validated.data.data)
}

export async function personalNotesSnapshot(): Promise<NotesSnapshot> {
  const { data: { annotations, editorial, writingRules } } = await personalBackup()
  return { annotations, editorial, writingRules }
}

export function mergePersonalNotes(notes: NotesSnapshot) {
  return mergeTables(notes)
}

function mergeTables(changes: Partial<Tables>) {
  initializePersonal()
  return enqueue(async () => {
    const database = await db()
    const tables = stores.filter((store) => Object.hasOwn(changes, store))
    const transaction = database.transaction(tables, 'readwrite')
    try {
      for (const store of tables) {
        const target = transaction.objectStore(store)
        const combined = merge(await target.getAll(), changes[store] ?? [])
        await Promise.all(combined.map((entry) => target.put(entry)))
      }
      await transaction.done
    } catch (error) {
      try { transaction.abort() } catch { /* Already finished. */ }
      await transaction.done.catch(() => undefined)
      throw error
    }
    publish({ ...await loadTables(), ready: true })
    return Object.values(changes).reduce((sum, group) => sum + group.length, 0)
  })
}
