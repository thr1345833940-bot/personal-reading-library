import { createHash, timingSafeEqual } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, realpath, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { homedir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { backupSchema } from '../src/lib/personal'
import type { Language } from '../src/lib/content-types'

export interface PrivateAudio {
  revision: string
  render(language: Language, text: string): Promise<Uint8Array>
  close?(): void
}

interface PrivateOptions {
  root: string
  dataDir: string
  projectDir?: string
  username: string
  password: string
  origin: string
  audio?: PrivateAudio
}

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.epub': 'application/epub+zip',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
}
const addressDigest = (value: string) => createHash('sha256').update(value).digest()
const tag = (value: string) => '"' + addressDigest(value).toString('hex') + '"'
const emptyTag = tag('')
const inside = (base: string, target: string) => {
  const path = relative(base, target)
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
}

const audioRequest = z.strictObject({ language: z.enum(['zh', 'ja']), text: z.string().trim().min(1).max(180) })

class HttpError extends Error {
  constructor(readonly status: number) { super(String(status)) }
}

async function jsonBody(request: IncomingMessage, max: number) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) throw new HttpError(415)
  if (Number(request.headers['content-length'] ?? 0) > max) throw new HttpError(413)
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.from(chunk)
    total += bytes.length
    if (total > max) throw new HttpError(413)
    chunks.push(bytes)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown }
  catch { throw new HttpError(400) }
}

function sendJson(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(value))
}

export async function privateLibrary(options: PrivateOptions) {
  const root = await realpath(options.root)
  const dataDir = resolve(options.dataDir)
  if (options.projectDir && inside(resolve(options.projectDir), dataDir)) throw new Error('私人数据目录须位于项目仓库之外。')
  if (inside(root, dataDir)) throw new Error('私人数据目录须位于网站目录之外。')
  await mkdir(dataDir, { recursive: true, mode: 0o700 })
  const actualData = await realpath(dataDir)
  if (inside(root, actualData) || (options.projectDir && inside(await realpath(options.projectDir), actualData))) {
    throw new Error('私人数据目录须位于项目仓库和网站目录之外。')
  }
  const databaseFile = join(actualData, 'personal.sqlite')
  try { await writeFile(databaseFile, '', { flag: 'wx', mode: 0o600 }) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
  if (!inside(actualData, await realpath(databaseFile))) throw new Error('私人同步数据库须位于数据目录内。')
  const database = new DatabaseSync(databaseFile)
  database.exec('PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS personal (slot INTEGER PRIMARY KEY CHECK (slot = 1), tag TEXT NOT NULL, payload TEXT NOT NULL)')
  const select = database.prepare('SELECT tag, payload FROM personal WHERE slot=1')
  const insert = database.prepare('INSERT OR IGNORE INTO personal (slot, tag, payload) VALUES (1, ?, ?)')
  const update = database.prepare('UPDATE personal SET tag=?, payload=? WHERE slot=1 AND tag=?')
  const credential = addressDigest('Basic ' + Buffer.from(options.username + ':' + options.password, 'utf8').toString('base64'))
  const origin = new URL(options.origin).origin

  async function serve(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Cache-Control', 'private, no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")

    if (!timingSafeEqual(credential, addressDigest(request.headers.authorization ?? ''))) {
      response.setHeader('WWW-Authenticate', 'Basic realm="Shuyu private", charset="UTF-8"')
      response.writeHead(401).end()
      return
    }
    let path: string
    try { path = decodeURIComponent(new URL(request.url ?? '/', origin).pathname) } catch { throw new HttpError(400) }
    const segments = path.split('/')
    if (!path.startsWith('/') || /[\\\0]/.test(path) || segments.some((value) => value.startsWith('.'))) throw new HttpError(404)

    const method = request.method
    if ((method === 'PUT' || method === 'POST') && request.headers.origin !== origin) throw new HttpError(403)
    if (path === '/library/site.json' && method === 'GET') {
      sendJson(response, 200, { offline: false, sync: true, audioRevision: options.audio?.revision ?? null })
      return
    }
    if (path === '/api/personal') {
      if (method === 'GET') {
        const row = select.get() as { tag: string; payload: string } | undefined
        response.setHeader('ETag', row?.tag ?? emptyTag)
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(row?.payload ?? 'null')
        return
      }
      if (method !== 'PUT') throw new HttpError(405)
      const expected = request.headers['if-match']
      if (typeof expected !== 'string') throw new HttpError(428)
      const value = backupSchema.safeParse(await jsonBody(request, 32 * 1024 * 1024))
      if (!value.success) throw new HttpError(400)
      const payload = JSON.stringify(value.data)
      const next = tag(payload)
      const result = expected === emptyTag ? insert.run(next, payload) : update.run(next, payload, expected)
      response.writeHead(result.changes ? 204 : 412).end()
      return
    }
    if (path === '/api/speech') {
      if (!options.audio) throw new HttpError(404)
      if (method !== 'POST') throw new HttpError(405)
      const parsed = audioRequest.safeParse(await jsonBody(request, 8_192))
      if (!parsed.success) throw new HttpError(400)
      const clip = await options.audio.render(parsed.data.language, parsed.data.text)
      response.writeHead(200, {
        'Content-Type': 'audio/wav', 'Content-Length': clip.byteLength, 'X-Shuyu-Audio-Revision': options.audio.revision,
      }).end(clip)
      return
    }

    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405)
    if (path === '/sw.js' || path === '/manifest.webmanifest') throw new HttpError(404)
    const requested = resolve(root, '.' + (path === '/' ? '/index.html' : path))
    if (!inside(root, requested)) throw new HttpError(404)
    const actual = await realpath(requested).catch(() => { throw new HttpError(404) })
    if (!inside(root, actual)) throw new HttpError(404)
    const file = await stat(actual)
    if (!file.isFile()) throw new HttpError(404)
    response.writeHead(200, { 'Content-Type': mime[extname(actual)] ?? 'application/octet-stream', 'Content-Length': file.size })
    if (method === 'HEAD') response.end()
    else {
      const stream = createReadStream(actual)
      response.once('close', () => stream.destroy())
      stream.once('error', () => response.destroy())
      stream.pipe(response)
    }
  }

  const server = createServer((request, response) => {
    void serve(request, response).catch((error) => {
      if (response.headersSent) { response.destroy(); return }
      response.writeHead(error instanceof HttpError ? error.status : 500).end()
    })
  })
  server.on('close', () => { options.audio?.close?.(); database.close() })
  return server
}

async function main() {
  const projectDir = dirname(dirname(fileURLToPath(import.meta.url)))
  const port = Number(process.env.SHUYU_PRIVATE_PORT ?? 4188)
  const username = process.env.SHUYU_PRIVATE_USER ?? 'reader'
  const password = process.env.SHUYU_PRIVATE_PASSWORD
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('私人服务端口无效。')
  if (!password || username.includes(':')) throw new Error('需要有效的私人用户名和 SHUYU_PRIVATE_PASSWORD。')
  const dataDir = process.env.SHUYU_PRIVATE_DIRECTORY ?? join(homedir(), '.local/share/shuyu-private')
  const origin = new URL(process.env.SHUYU_PRIVATE_ORIGIN ?? `http://127.0.0.1:${port}`)
  if ((origin.protocol !== 'https:' && origin.origin !== `http://127.0.0.1:${port}`) || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
    throw new Error('私人访问地址须是本机地址或 HTTPS 来源。')
  }
  let audio: PrivateAudio | undefined
  const python = process.env.SHUYU_VOICE_PYTHON
  const models = process.env.SHUYU_VOICE_MODELS
  if (python && models) {
    const { kokoroAudio } = await import('./kokoro-audio')
    audio = await kokoroAudio(python, models)
  }
  const server = await privateLibrary({ root: join(projectDir, 'dist'), dataDir, projectDir, username, password, origin: origin.origin, audio })
  server.listen(port, '127.0.0.1', () => console.log(`书屿私人服务 http://127.0.0.1:${port}`))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1 })
}
