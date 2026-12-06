import { createHash } from 'node:crypto'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { reviewSpec } from '../authoring/compile'
import { imageInput, libraryImagePixels } from '../image-input'
import { commonsClient, commonsTitle } from './commons'
import {
  approvalSpec, authoringImages, digest, imageMimes, maxBatchItems, maxImageBytes, maxJsonBytes, MediaError,
  reportSpec, requestPlan, snapshotSpec, stringify,
} from './contracts'
import type { CommonsOrigin, MediaReport, PixelImage, RequestItem, Snapshot } from './contracts'
import { localImage, newFilePath, openCache, privateFile, readJson, writeAtomic } from './storage'

const project = fileURLToPath(new URL('../../', import.meta.url))
const transformVersion = 'webp-1'
const sources = new Set<string>(Object.values(imageMimes))

async function loadRequests(input: string): Promise<RequestItem[]> {
  const raw = await readJson(input)
  if (raw && typeof raw === 'object' && 'format' in raw) {
    const { images } = requestPlan.parse(raw)
    if (new Set(images.map(({ href }) => href)).size !== images.length) {
      throw new MediaError('duplicate-request', '每个稿件图片链接在请求清单中只能出现一次。')
    }
    return images
  }
  const grouped = new Map<string, RequestItem>()
  for (const { href, ...placement } of authoringImages.parse(raw).images) {
    const item = grouped.get(href) ?? { href, uses: [], required: true }
    item.uses.push(placement)
    grouped.set(href, item)
  }
  if (grouped.size > maxBatchItems) throw new MediaError('batch-limit', '每批最多处理 32 个图片请求。')
  return [...grouped.values()]
}

async function convert(input: Buffer, width: number, expectedMime: CommonsOrigin['downloadMime'] | undefined,
  cache: Awaited<ReturnType<typeof openCache>>): Promise<PixelImage> {
  const source = imageInput(input)
  let info
  try { info = await source.metadata() } catch {
    throw new MediaError('invalid-image', '图片头部无效或超出像素预算。')
  }
  if (!sources.has(info.format) ||
    (info.format === 'heif' && info.compression !== 'av1') ||
    (expectedMime && imageMimes[expectedMime] !== info.format) || (info.pages ?? 1) > 1) {
    throw new MediaError('unsupported-image', '仅接受内容与媒体类型相符的单帧 JPEG、PNG、WebP、AVIF。')
  }
  if (info.width * info.height > libraryImagePixels) throw new MediaError('pixel-limit', '解码尺寸超过 3600 万像素。')
  const inputSha256 = digest(input)
  const key = digest(transformVersion + '/' + width + '/' + inputSha256)
  const prior = await cache.transform(key)
  if (prior?.inputSha256 === inputSha256 && await cache.verify(prior)) return prior

  let converted
  try {
    converted = await source.resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
      .webp({ lossless: info.hasAlpha || info.format === 'png', quality: 90 }).toBuffer({ resolveWithObject: true })
  } catch { throw new MediaError('invalid-image', '无法完整解码或转换图片。') }
  const { data, info: output } = converted
  if (data.length > maxImageBytes) throw new MediaError('byte-limit', '转换后图片超出字节预算。')
  const image = { inputSha256, sha256: digest(data), width: output.width, height: output.height, bytes: data.length }
  await cache.saveImage(key, image, data)
  return image
}

async function downloadVerified(client: ReturnType<typeof commonsClient>, origin: CommonsOrigin, title: string,
  width: number, cache: Awaited<ReturnType<typeof openCache>>) {
  const input = await client.download(origin)
  if (origin.rendition === 'original') {
    if (input.length !== origin.originalSize || createHash('sha1').update(input).digest('hex') !== origin.originalSha1) {
      throw new MediaError('version-mismatch', '原图的字节版本与 Commons 元数据不一致，请重试。', 'pending')
    }
  } else if (stringify(await client.resolve(title, width)) !== stringify(origin)) {
    // The thumbnail URL may stay stable when a new source file is uploaded.
    throw new MediaError('version-mismatch', '下载期间来源或文件版本发生变化，请重试。', 'pending')
  }
  return convert(input, width, origin.downloadMime, cache)
}

export function approvalFor(item: Pick<RequestItem, 'href' | 'required' | 'kind' | 'uses'>, snapshot: Snapshot) {
  return digest(stringify([item.href, item.required, item.kind, item.uses, snapshot]))
}

export async function prepareMedia(options: {
  input: string; out: string; cache: string; width?: number; refresh?: boolean; fetchImpl?: typeof fetch
}) {
  const width = options.width ?? 2400
  if (!Number.isInteger(width) || width < 1600 || width > 4800) throw new MediaError('width', '请指定 1600 到 4800 像素的处理尺寸。')
  const paths = await loadRequests(options.input)
  const out = privateFile(await newFilePath(options.out), project)
  const cache = await openCache(options.cache, project, true)
  const client = commonsClient(options.fetchImpl)

  async function acquire(item: RequestItem): Promise<{ snapshot: Snapshot; previous?: string }> {
    if (item.attachment) {
      const input = await localImage(options.input, item.attachment)
      return { snapshot: snapshotSpec.parse({
        origin: { provider: 'local', attachment: item.attachment, sourceUrl: item.sourceUrl },
        image: await convert(input, width, undefined, cache), width,
      }) }
    }
    const reference = item.commons ?? item.href
    if (!/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(reference)) {
      throw new MediaError('attachment-required', '请在图片清单中指定本地附件。', 'pending')
    }
    const title = commonsTitle(reference)
    const key = digest(transformVersion + '/' + width + '/' + title)
    const prior = await cache.source(key)
    const ready = prior && prior.snapshot.width === width && await cache.verify(prior.snapshot.image)
    if (ready && !options.refresh) return prior
    const origin = await client.resolve(title, width)
    if (ready && stringify(prior.snapshot.origin) === stringify(origin)) return prior
    const oldOrigin = prior?.snapshot.origin
    const sameRendition = ready && oldOrigin?.provider === 'commons' &&
      oldOrigin.originalSha1 === origin.originalSha1 && oldOrigin.rendition === origin.rendition &&
      oldOrigin.downloadUrl === origin.downloadUrl && oldOrigin.downloadMime === origin.downloadMime
    const image = sameRendition ? prior.snapshot.image : await downloadVerified(client, origin, title, width, cache)
    const snapshot = { origin, image, width }
    const priorVersion = prior && digest(stringify(prior.snapshot))
    const previous = prior && (priorVersion !== digest(stringify(snapshot)) ? priorVersion : prior.previous)
    const result = { snapshot, previous }
    await cache.saveSource(key, result)
    return result
  }

  const items: MediaReport['items'] = []
  for (const request of paths) {
    const { href, required, uses, kind } = request
    const identity = { href, required, uses, kind }
    try {
      const value = await acquire(request)
      items.push({ ...identity, ...value, status: 'review', approval: approvalFor(identity, value.snapshot) })
    } catch (error) {
      if (!(error instanceof MediaError)) {
        const code = (error as NodeJS.ErrnoException).code
        if (!code) throw error
        items.push({ ...identity, status: 'pending', code: 'local-io', message: '读写本地文件失败（' + code + '）。' })
      } else {
        items.push({ ...identity, status: error.status, code: error.code, message: error.message })
      }
    }
  }
  const report: MediaReport = { format: 'shuyu-media-report-v1', items }
  const output = stringify(report)
  if (Buffer.byteLength(output) > maxJsonBytes) throw new MediaError('batch-limit', '复核报告超出大小预算，请拆分批次。')
  await writeAtomic(out, output)
  return report
}

const kindLabels = { documentary: '纪实资料', scientific: '科学示意', reconstruction: '历史复原', generated: 'AI 生成图' }

export async function registerMedia(options: {
  report: string; approvals: string; review?: string; out: string; cache: string
}) {
  const out = privateFile(await newFilePath(options.out), project)
  const report = reportSpec.parse(await readJson(options.report))
  const approvals = approvalSpec.parse(await readJson(options.approvals))
  const approved = new Map(approvals.images.map((entry) => [entry.href, entry]))
  if (approved.size !== approvals.images.length) throw new MediaError('duplicate-approval', '每张图只能有一条批准记录。')
  const cache = await openCache(options.cache, project, false)
  const reviewFolder = options.review ? dirname(resolve(options.review)) : dirname(out)
  const review = reviewSpec.parse(options.review ? await readJson(resolve(options.review)) : {})
  for (const entry of Object.values(review.images)) {
    if (entry.file) entry.file = relative(dirname(out), resolve(reviewFolder, entry.file))
  }

  const missing: string[] = []
  let registered = 0
  const seen = new Set<string>()
  for (const item of report.items) {
    if (seen.has(item.href)) throw new MediaError('duplicate-request', '一张图在报告中重复。')
    seen.add(item.href)
    const approval = approved.get(item.href)
    if (!approval) {
      if (item.required) missing.push(item.href)
      continue
    }
    if (item.status !== 'review' || item.approval !== approval.approval ||
      item.approval !== approvalFor(item, item.snapshot) || (item.kind && item.kind !== approval.kind)) {
      throw new MediaError('approval-mismatch', '批准记录与已处理图片的证据、版本、用途或类型不符：' + item.href)
    }
    const file = await cache.verify(item.snapshot.image)
    if (!file) throw new MediaError('missing-cache', '缓存图片缺失或字节已变化，请重新处理：' + item.href, 'pending')
    const prior = Object.hasOwn(review.images, item.href) ? review.images[item.href] : undefined
    Object.defineProperty(review.images, item.href, {
      value: { file: relative(dirname(out), file), credit: kindLabels[approval.kind] + ' · ' + approval.credit,
        sourceUrl: item.snapshot.origin.sourceUrl, assetId: prior?.assetId },
      writable: true, enumerable: true, configurable: true,
    })
    registered += 1
  }
  for (const href of approved.keys()) if (!seen.has(href)) {
    throw new MediaError('invalid-approval', '批准记录没有对应的报告条目：' + href)
  }
  if (!missing.length) await writeAtomic(out, stringify(reviewSpec.parse(review)))
  return { status: missing.length ? 'pending' : 'ready', missing, registered: missing.length ? 0 : registered }
}
