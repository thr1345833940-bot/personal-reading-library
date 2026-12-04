import { constants } from 'node:fs'
import { link, lstat, mkdir, open, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { digest, hash, imageSpec, maxImageBytes, maxJsonBytes, MediaError, snapshotSpec, stringify } from './contracts'
import type { PixelImage, Snapshot } from './contracts'

export function contains(dir: string, path: string) {
  const suffix = relative(dir, path)
  return suffix !== '..' && !suffix.startsWith('..' + sep) && !isAbsolute(suffix)
}

export async function readLimited(path: string, limit: number) {
  // Nonblocking open allows FIFOs to be rejected without waiting on another process.
  const before = await lstat(path)
  if (!before.isFile()) throw new MediaError('unsafe-file', '只接受普通文件。')
  if (before.size > limit) throw new MediaError('byte-limit', '输入文件超过字节预算。')
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const actual = await file.stat()
    if (!actual.isFile() || actual.ino !== before.ino || actual.dev !== before.dev) {
      throw new MediaError('unsafe-file', '读取期间文件已被替换。')
    }
    if (actual.size > limit) throw new MediaError('byte-limit', '输入文件超过字节预算。')
    const buffer = Buffer.allocUnsafe(actual.size + 1)
    let size = 0
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, size)
      if (!bytesRead) break
      size += bytesRead
    }
    if (size !== actual.size) throw new MediaError('changed-file', '输入文件在读取期间改动，请重试。', 'pending')
    return buffer.subarray(0, size)
  } finally { await file.close() }
}

export async function readJson(path: string): Promise<unknown> {
  return JSON.parse((await readLimited(path, maxJsonBytes)).toString('utf8'))
}

export async function writeAtomic(path: string, data: Buffer | string, replace = false) {
  const temp = join(dirname(path), '.media-' + randomUUID())
  try {
    await writeFile(temp, data, { flag: 'wx', mode: 0o600 })
    if (replace) await rename(temp, path)
    else await link(temp, path)
  } finally { await rm(temp, { force: true }) }
}

export async function ensureDir(path: string) {
  try { await lstat(path) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    await ensureDir(dirname(path))
    await mkdir(path, { mode: 0o700 }).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'EEXIST') throw err
    })
  }
  if (!(await lstat(path)).isDirectory() || await realpath(path) !== path) {
    throw new MediaError('unsafe-path', '媒体缓存目录必须是实际目录，不能使用符号链接。')
  }
}

export async function localImage(plan: string, attachment: string) {
  const base = await realpath(dirname(resolve(plan)))
  const path = resolve(base, attachment)
  if (isAbsolute(attachment) || !contains(base, path)) {
    throw new MediaError('unsafe-path', '附件路径须相对于请求文件并位于同一目录内。')
  }
  let actual: string
  try { actual = await realpath(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new MediaError('attachment-missing', '找不到附件：' + attachment, 'pending')
    }
    throw error
  }
  if (!contains(base, actual)) throw new MediaError('unsafe-path', '附件链接指向请求目录之外。')
  return readLimited(actual, maxImageBytes)
}

const sourceRecord = z.strictObject({ snapshot: snapshotSpec, previous: hash.optional() })
type RecordEntry = z.infer<typeof sourceRecord>

async function readRecord<T>(path: string, spec: z.ZodType<T>) {
  try { return spec.safeParse(await readJson(path)).data }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return undefined
    throw error
  }
}

async function cacheLocation(path: string): Promise<string> {
  const parent = dirname(path)
  const actual = await realpath(parent).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' && parent !== path) return cacheLocation(parent)
    throw error
  })
  return join(actual, basename(path))
}

export async function openCache(path: string, project: string, create: boolean) {
  const root = privateFile(await cacheLocation(privateFile(path, project)), project)
  const subdirs = ['objects', 'transforms', 'sources', 'versions'] as const
  if (create) await ensureDir(root)
  for (const name of subdirs) {
    const dir = join(root, name)
    if (create) await ensureDir(dir)
    else if (await realpath(dir) !== dir || !(await lstat(dir)).isDirectory()) {
      throw new MediaError('unsafe-path', '缓存目录不可用或使用了符号链接。')
    }
  }
  const objectPath = (key: string) => join(root, 'objects', hash.parse(key) + '.webp')
  const recordPath = (kind: typeof subdirs[number], key: string) => join(root, kind, hash.parse(key) + '.json')
  async function verify(image: PixelImage) {
    const path = objectPath(image.sha256)
    try {
      const bytes = await readLimited(path, maxImageBytes)
      return bytes.length === image.bytes && digest(bytes) === image.sha256 ? path : undefined
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }
  return {
    verify,
    source: (key: string) => readRecord(recordPath('sources', key), sourceRecord),
    transform: (key: string) => readRecord(recordPath('transforms', key), imageSpec),
    saveImage: async (key: string, image: PixelImage, bytes: Buffer) => {
      if (!await verify(image)) await writeAtomic(objectPath(image.sha256), bytes, true)
      await writeAtomic(recordPath('transforms', key), stringify(image), true)
    },
    saveSource: async (key: string, entry: RecordEntry) => {
      const version = digest(stringify(entry.snapshot))
      await writeAtomic(recordPath('versions', version), stringify(entry.snapshot), true)
      await writeAtomic(recordPath('sources', key), stringify(entry), true)
    },
  }
}

export function privateFile(path: string, root: string) {
  const file = resolve(path)
  for (const folder of ['content', 'public', 'src', 'dist', '.git']) if (contains(join(root, folder), file)) {
    throw new MediaError('unsafe-path', '媒体报告、缓存和复核候选需保存到独立的私有工作目录。')
  }
  return file
}

export async function newFilePath(path: string) {
  const desired = resolve(path)
  const actual = join(await realpath(dirname(desired)), basename(desired))
  try { await lstat(actual) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return actual
    throw error
  }
  throw new MediaError('output-exists', '输出已存在，请用新的文件名。')
}
