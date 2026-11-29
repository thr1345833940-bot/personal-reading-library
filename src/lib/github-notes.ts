import { z } from 'zod'
import { mergePersonalNotes, notesSnapshotSchema, personalNotesSnapshot } from './personal'
import type { NotesSnapshot } from './personal'
import { decryptNotes, encryptNotes, fromBase64, maxEncryptedNotesBytes, toBase64 } from './notes-crypto'

const endpoint = 'https://api.github.com'
const filename = 'shuyu-notes.enc.json'
const version = '2026-03-10'
const sha = z.string().regex(/^[a-f0-9]{40}$/i)
const repository = z.object({
  id: z.number().int().positive(),
  full_name: z.string(),
  private: z.boolean(),
  visibility: z.string().optional(),
  default_branch: z.string().min(1),
  archived: z.boolean().optional(),
  disabled: z.boolean().optional(),
})
const contents = z.object({
  type: z.literal('file'),
  path: z.literal(filename),
  sha,
  size: z.number().int().positive().max(maxEncryptedNotesBytes),
  encoding: z.enum(['base64', 'none']),
  content: z.string().optional(),
})
const blob = z.object({ sha, encoding: z.literal('base64'), content: z.string() })

export interface GitHubNotesOptions {
  repository: string
  token: string
  passphrase: string
}
type Remote = { sha: string; text: string }

export function repositoryName(value: string) {
  const name = value.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/i, '')
  if (!/^[\w-]{1,39}\/[\w.-]{1,100}$/.test(name) || /\/\.{1,2}$/.test(name)) {
    throw new Error('请输入 GitHub 私有仓库的用户名/仓库名。')
  }
  return name
}

function rejectResponse(response: Response, message: string): never {
  if (response.status === 401) throw new Error('GitHub 令牌无效或已过期。')
  if (response.status === 429 || (response.status === 403 &&
    (response.headers.get('retry-after') || response.headers.get('x-ratelimit-remaining') === '0'))) {
    throw new Error('GitHub 暂时限制请求，请稍后再试。')
  }
  throw new Error(message)
}

function api(token: string) {
  return async (path: string, body?: object) => {
    try {
      return await fetch(endpoint + path, {
        method: body ? 'PUT' : 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: 'Bearer ' + token,
          'X-GitHub-Api-Version': version,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body && JSON.stringify(body),
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      throw new Error('无法连接 GitHub。请检查网络和仓库地址后重试。')
    }
  }
}

function decodeFile(content: string | undefined) {
  const encoded = content?.replace(/\s/g, '')
  if (!encoded || encoded.length > Math.ceil(maxEncryptedNotesBytes / 3) * 4) {
    throw new Error('仓库中的同步文件为空或超过大小限制。')
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(fromBase64(encoded)) }
  catch { throw new Error('仓库中的同步文件格式不兼容。') }
}

function serialize(data: NotesSnapshot) {
  const order = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  return JSON.stringify({
    annotations: [...data.annotations].sort(order),
    editorial: [...data.editorial].sort(order),
    writingRules: [...data.writingRules].sort(order),
  })
}

export async function syncGitHubNotes(options: GitHubNotesOptions) {
  if (!crypto.subtle) throw new Error('此浏览器需要在安全连接下启用加密。')
  const name = repositoryName(options.repository)
  const token = options.token.trim()
  const passphrase = options.passphrase.trim()
  if (!/^github_pat_[A-Za-z0-9_]+$/.test(token)) throw new Error('请使用 GitHub 细粒度令牌。')
  if (passphrase.length < 16) throw new Error('同步口令至少需要 16 个字符。')

  const root = '/repos/' + name.split('/').map(encodeURIComponent).join('/')
  const request = api(token)
  const info = await request(root)
  if (!info.ok) rejectResponse(info, '无法访问此仓库。请检查仓库名以及令牌授权范围。')
  const repo = repository.safeParse(await info.json())
  if (!repo.success || repo.data.full_name.toLowerCase() !== name.toLowerCase()) throw new Error('无法确认同步仓库的身份。')
  if (!repo.data.private || (repo.data.visibility && repo.data.visibility !== 'private')) {
    throw new Error('笔记只能同步到 GitHub 私有仓库。')
  }
  if (repo.data.archived || repo.data.disabled) throw new Error('此仓库已归档或停用。')
  const { id, default_branch: branch } = repo.data
  const file = root + '/contents/' + filename

  async function read(): Promise<Remote | undefined> {
    const reference = '?ref=' + encodeURIComponent(branch)
    const response = await request(file + reference)
    if (response.status === 404) {
      const rootContents = await request(root + '/contents' + reference)
      if (!rootContents.ok) rejectResponse(rootContents, '请确认仓库已有初始提交，且令牌有 Contents 读写权限。')
      return
    }
    if (!response.ok) rejectResponse(response, '无法读取同步文件。请检查仓库的 Contents 权限。')
    const result = contents.safeParse(await response.json())
    if (!result.success) throw new Error('无法读取仓库的同步文件，请检查文件类型和大小。')
    if (result.data.encoding === 'base64') return { sha: result.data.sha, text: decodeFile(result.data.content) }
    // GitHub omits inline contents for larger files. Read the exact blob from the metadata response.
    const large = await request(root + '/git/blobs/' + result.data.sha)
    if (!large.ok) rejectResponse(large, '无法读取仓库中的同步文件。')
    const data = blob.safeParse(await large.json())
    if (!data.success || data.data.sha !== result.data.sha) throw new Error('GitHub 返回了不同版本的同步文件。')
    return { sha: result.data.sha, text: decodeFile(data.data.content) }
  }

  let current = await read()
  for (let attempt = 0; attempt < 4; attempt++) {
    let remoteText: string | undefined
    if (current) {
      const plain = await decryptNotes(current.text, passphrase, id)
      let data: unknown
      try { data = JSON.parse(plain) }
      catch { throw new Error('解密后的笔记文件格式不兼容。') }
      const validated = notesSnapshotSchema.safeParse(data)
      if (!validated.success) throw new Error('解密后的笔记文件格式不兼容。')
      remoteText = serialize(validated.data)
      await mergePersonalNotes(validated.data)
    }
    const local = notesSnapshotSchema.parse(await personalNotesSnapshot())
    const text = serialize(local)
    if (text === remoteText || (!current && Object.values(local).every((group) => !group.length))) return { committed: false }

    const encrypted = await encryptNotes(text, passphrase, id)
    const response = await request(file, {
      message: 'Sync encrypted library notes',
      branch,
      content: toBase64(new TextEncoder().encode(encrypted)),
      ...(current ? { sha: current.sha } : {}),
    })
    if (response.ok) return { committed: true }
    if (response.status !== 409 && response.status !== 422) {
      rejectResponse(response, 'GitHub 拒绝写入。请检查 Contents 读写权限。')
    }
    const updated = await read()
    if (response.status === 422 && updated?.sha === current?.sha) {
      throw new Error('GitHub 拒绝写入。请确认仓库已有初始提交且默认分支允许写入。')
    }
    current = updated
  }
  throw new Error('其他设备正在同步，请稍后再试。')
}
