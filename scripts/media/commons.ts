import { parseDocument } from 'htmlparser2'
import { z } from 'zod'
import { libraryImagePixels } from '../image-input'
import { commonsSpec, imageMimes, maxImageBytes, maxJsonBytes, maxBatchBytes, MediaError } from './contracts'
import type { CommonsOrigin, ImageMime } from './contracts'

const api = 'https://commons.wikimedia.org/w/api.php'
const agent = 'ShuyuMediaBot/1.0 (https://github.com/thr1345833940-bot/personal-reading-library)'
const evidenceKeys = ['Artist', 'Credit', 'LicenseShortName', 'LicenseUrl', 'UsageTerms', 'AttributionRequired', 'Restrictions', 'Permission']
const mimeOf = (value: string | null) => value?.split(';')[0]?.trim().toLowerCase()
const supported = (value: string | undefined): value is ImageMime => Boolean(value && Object.hasOwn(imageMimes, value))
const denyUrl = () => new MediaError('unsafe-url', '只接受 Wikimedia Commons 文件页和官方图片下载地址。')

function urlOf(value: string) {
  let url: URL
  try { url = new URL(value) } catch { throw denyUrl() }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw denyUrl()
  return url
}

export function commonsTitle(source: string) {
  let title = source
  if (!/^File:/i.test(source)) {
    const url = urlOf(source)
    if (url.hostname !== 'commons.wikimedia.org') throw denyUrl()
    if (url.searchParams.has('oldid')) throw new MediaError('historical-url', '请将指定的历史文件版本作为本地附件，保留版本页。')
    if (url.pathname === '/w/index.php') title = url.searchParams.get('title') ?? ''
    else {
      try {
        title = decodeURIComponent(url.pathname.replace(/^\/wiki\//, ''))
      } catch { throw denyUrl() }
      if (/^Special:FilePath\//i.test(title)) title = title.replace(/^Special:FilePath\//i, 'File:')
    }
  }
  if (!/^File:[^|\[\]{}<>#\x00-\x1f\x7f]+$/i.test(title) || title.length > 400) throw denyUrl()
  const name = title.slice(5).replace(/[_ ]+/g, ' ').trim().normalize('NFC')
  if (!name || name.includes('/') || name.includes('\\')) throw denyUrl()
  return 'File:' + name
}

function target(url: URL, kind: 'api' | 'image') {
  urlOf(url.href)
  if (kind === 'api' && url.origin === 'https://commons.wikimedia.org' && url.pathname === '/w/api.php') return url
  if (kind === 'image' && (
    (url.hostname === 'upload.wikimedia.org' && url.pathname.startsWith('/wikipedia/commons/')) ||
    (url.hostname === 'thumb.wikimedia.org' && url.pathname.startsWith('/wikipedia/commons/thumb/'))
  )) return url
  throw denyUrl()
}

const redirects = new Set([301, 302, 303, 307, 308])
const abandon = (response: Response) => response.body?.cancel().catch(() => undefined)

export function commonsClient(fetchImpl: typeof fetch = fetch) {
  let remaining = maxBatchBytes
  async function bytes(start: URL, kind: 'api' | 'image', mime: string) {
    let url = start
    const signal = AbortSignal.timeout(35_000)
    for (let hop = 0; hop <= 3; hop++) {
      const allowed = target(url, kind)
      let response: Response
      try {
        response = await fetchImpl(allowed, {
          signal, redirect: 'manual', headers: { 'User-Agent': agent, Accept: mime },
        })
      } catch {
        throw new MediaError('network', '连接 Commons 失败，可用同一缓存重试。', 'pending')
      }
      if (redirects.has(response.status)) {
        const location = response.headers.get('location')
        await abandon(response)
        if (!location || hop === 3) throw new MediaError('redirect-limit', 'Commons 跳转缺失或超过 3 次。')
        try { url = new URL(location, url) } catch { throw denyUrl() }
        continue
      }
      if (response.status !== 200) {
        await abandon(response)
        throw new MediaError('http-' + response.status, 'Commons 返回 HTTP ' + response.status + '。', 'pending')
      }
      if (mimeOf(response.headers.get('content-type')) !== mime) {
        await abandon(response)
        throw new MediaError('unexpected-mime', '响应的媒体类型和预期不一致。')
      }
      const limit = Math.min(kind === 'api' ? maxJsonBytes : maxImageBytes, remaining)
      const declared = Number(response.headers.get('content-length'))
      if (limit <= 0 || declared > limit || !response.body) {
        await abandon(response)
        throw new MediaError('byte-limit', '响应为空或超出下载字节预算。')
      }
      const stream = response.body.getReader()
      const chunks: Uint8Array[] = []
      let size = 0
      try {
        while (true) {
          const chunk = await stream.read()
          if (chunk.done) break
          remaining -= chunk.value.byteLength
          size += chunk.value.byteLength
          if (size > limit) throw new MediaError('byte-limit', '下载流超过字节预算。')
          chunks.push(chunk.value)
        }
      } catch (err) {
        await stream.cancel().catch(() => undefined)
        if (err instanceof MediaError) throw err
        throw new MediaError('interrupted-download', '下载中断，可用同一缓存重试。', 'pending')
      } finally { stream.releaseLock() }
      const encoded = response.headers.get('content-encoding')
      if (!size || (declared > 0 && !encoded && declared !== size)) {
        throw new MediaError('interrupted-download', '下载长度与响应不一致。', 'pending')
      }
      return Buffer.concat(chunks, size)
    }
    throw new MediaError('redirect-limit', 'Commons 跳转超过 3 次。')
  }
  return {
    resolve: async (title: string, width: number) => {
      const url = new URL(api)
      url.search = new URLSearchParams({
        action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'info|imageinfo', titles: title,
        iiprop: 'url|size|mime|thumbmime|sha1|timestamp|user|extmetadata', iilimit: '1',
        iiurlwidth: String(width), iiurlheight: String(width), iiextmetadatafilter: evidenceKeys.join('|'), maxlag: '5',
      }).toString()
      return readOrigin(await bytes(url, 'api', 'application/json'), width)
    },
    download: (source: CommonsOrigin) => bytes(urlOf(source.downloadUrl), 'image', source.downloadMime),
  }
}

const apiImage = z.object({
  url: z.string(), descriptionurl: z.string(), sha1: z.string(), timestamp: z.string(), mime: z.string(),
  width: z.number(), height: z.number(), size: z.number(), user: z.string().optional(),
  thumburl: z.string().optional(), thumbmime: z.string().optional(),
  thumbwidth: z.number().optional(), thumbheight: z.number().optional(),
  extmetadata: z.record(z.string(), z.object({ value: z.string(), source: z.string().optional() })).optional(),
})
const apiResponse = z.object({
  error: z.object({ code: z.string() }).optional(),
  query: z.object({
    pages: z.array(z.object({
      pageid: z.number().optional(), lastrevid: z.number().optional(), title: z.string(),
      imageinfo: z.array(apiImage).optional(),
    })),
  }).optional(),
})

type HtmlNode = ReturnType<typeof parseDocument>['children'][number]
function collect(nodes: HtmlNode[], links: Set<string>): string {
  return nodes.map((node) => {
    if (node.type === 'text') return node.data
    if ('attribs' in node) {
      if (node.name === 'script' || node.name === 'style') return ''
      if (node.name === 'br') return ' '
      const href = node.attribs.href
      if (href && href.length <= 1000 && links.size < 6) {
        try {
          const url = new URL(href, 'https://commons.wikimedia.org/')
          if (url.protocol === 'https:' && !url.username && !url.password && !url.port) links.add(url.href)
        } catch { /* Keep the original label when the link is unavailable. */ }
      }
    }
    return 'children' in node ? collect(node.children, links) : ''
  }).join('')
}

function imageUrl(value: string) {
  const url = target(urlOf(value), 'image')
  for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_')) url.searchParams.delete(key)
  url.hash = ''
  return url.href
}

function readOrigin(bytes: Buffer, width: number): CommonsOrigin {
  let raw: unknown
  try { raw = JSON.parse(bytes.toString('utf8')) } catch { throw new MediaError('invalid-api', 'Commons 元数据不是有效 JSON。', 'pending') }
  const result = apiResponse.safeParse(raw)
  if (!result.success || result.data.error) {
    throw new MediaError('invalid-api', 'Commons 元数据当前不可用：' + (result.data?.error?.code ?? '响应结构异常'), 'pending')
  }
  const page = result.data.query?.pages[0]
  const info = page?.imageinfo?.[0]
  if (!page || !info) throw new MediaError('missing-file', 'Commons 没有返回可用的文件资料。', 'pending')
  const rawSafe = supported(info.mime) && info.size <= maxImageBytes && info.width * info.height <= libraryImagePixels
  const thumbSafe = supported(info.thumbmime) && info.thumburl && info.thumbwidth && info.thumbheight &&
    info.thumbwidth * info.thumbheight <= libraryImagePixels
  const original = rawSafe && (Math.max(info.width, info.height) <= width || !thumbSafe)
  const downloadMime = original ? info.mime : info.thumbmime
  if (!supported(downloadMime) || (!original && !thumbSafe)) {
    throw new MediaError('unsupported-rendition', '当前原图超出处理范围，且 Commons 未返回合适的栅格图副本。')
  }
  const evidence = Object.fromEntries(evidenceKeys.flatMap((key) => {
    const value = info.extmetadata?.[key]
    if (!value) return []
    const links = new Set<string>()
    const text = collect(parseDocument(value.value.slice(0, 24_000)).children, links).replace(/\s+/g, ' ').trim().slice(0, 1500)
    return [[key, { text, links: [...links], source: value.source?.slice(0, 500) }]]
  }))
  const origin = commonsSpec.safeParse({
    provider: 'commons', title: page.title, pageId: page.pageid, pageRevision: page.lastrevid,
    sourceUrl: urlOf(info.descriptionurl).href, uploadDate: info.timestamp, uploader: info.user, originalSha1: info.sha1,
    originalUrl: imageUrl(info.url), originalMime: info.mime, originalSize: info.size,
    originalWidth: info.width, originalHeight: info.height, downloadUrl: imageUrl(original ? info.url : info.thumburl!),
    downloadMime, rendition: original ? 'original' : 'thumbnail', evidence,
  })
  if (!origin.success || new URL(origin.data.sourceUrl).hostname !== 'commons.wikimedia.org') {
    throw new MediaError('invalid-api', 'Commons 缺少可核对的来源或文件版本。', 'pending')
  }
  // Some responses identify an unscaled original as a thumbnail.
  if (origin.data.downloadUrl === origin.data.originalUrl) {
    if (!rawSafe) throw new MediaError('unsupported-rendition', 'Commons 返回的是超出处理范围的原图。')
    origin.data.rendition = 'original'
  }
  return origin.data
}
