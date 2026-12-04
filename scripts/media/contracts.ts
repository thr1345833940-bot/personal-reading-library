import { createHash } from 'node:crypto'
import { z } from 'zod'

export const maxImageBytes = 24 * 1024 * 1024
export const maxBatchItems = 32
export const maxBatchBytes = 256 * 1024 * 1024
export const maxJsonBytes = 2 * 1024 * 1024
export const imageMimes = {
  'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'heif',
} as const
export type ImageMime = keyof typeof imageMimes

export const text = z.string().trim().min(1).max(5000)
export const hash = z.string().regex(/^[a-f0-9]{64}$/)
const https = z.url({ protocol: /^https$/ })
const pixels = z.number().int().positive()
const options = z.object({
  href: text,
  required: z.boolean().default(true),
  kind: z.enum(['documentary', 'scientific', 'reconstruction', 'generated']).optional(),
})
export const mediaKind = options.shape.kind.unwrap()
export const placements = z.object({
  alt: text, caption: text, line: pixels,
  language: z.enum(['zh', 'ja']), file: text,
})
export const requestItem = z.strictObject({
  ...options.shape,
  commons: text.optional(),
  attachment: text.optional(),
  sourceUrl: https.optional(),
  uses: z.array(placements).default([]),
}).refine((item) => !(item.commons && item.attachment) && (!item.sourceUrl || Boolean(item.attachment)),
  { message: '请选择 Commons 来源或本地附件，附件可另附来源页。' })
export const requestPlan = z.strictObject({
  format: z.literal('shuyu-media-requests-v1'), images: z.array(requestItem).min(1).max(maxBatchItems),
})
export const authoringImages = z.object({
  images: z.array(placements.extend({ href: text })).max(maxBatchItems * 4),
})

export const evidenceSpec = z.strictObject({
  text: z.string().max(5000),
  links: z.array(https).max(30),
  source: z.string().max(500).optional(),
})
export const commonsSpec = z.strictObject({
  provider: z.literal('commons'),
  title: text,
  pageId: pixels,
  pageRevision: pixels,
  sourceUrl: https,
  uploadDate: z.iso.datetime(),
  uploader: text.optional(),
  originalSha1: z.string().regex(/^[a-f0-9]{40}$/),
  originalUrl: https,
  originalMime: text,
  originalSize: pixels,
  originalWidth: pixels,
  originalHeight: pixels,
  downloadUrl: https,
  downloadMime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/avif']),
  rendition: z.enum(['original', 'thumbnail']),
  evidence: z.record(z.string(), evidenceSpec),
})
export const originSpec = z.discriminatedUnion('provider', [
  commonsSpec,
  z.strictObject({ provider: z.literal('local'), attachment: text, sourceUrl: https.optional() }),
])
export const imageSpec = z.strictObject({
  inputSha256: hash,
  sha256: hash, width: pixels, height: pixels, bytes: pixels,
})
export const snapshotSpec = z.strictObject({
  origin: originSpec, image: imageSpec, width: pixels,
})
const reportItem = z.object({
  href: text, required: z.boolean(), kind: mediaKind.optional(), uses: z.array(placements),
})
export const reportSpec = z.strictObject({
  format: z.literal('shuyu-media-report-v1'),
  items: z.array(z.discriminatedUnion('status', [
    reportItem.extend({
      status: z.literal('review'), snapshot: snapshotSpec, approval: hash, previous: hash.optional(),
    }),
    reportItem.extend({
      status: z.enum(['pending', 'rejected']), code: text, message: text,
    }),
  ])).max(maxBatchItems),
})
export const approvalSpec = z.strictObject({
  format: z.literal('shuyu-media-approvals-v1'),
  images: z.array(z.strictObject({
    href: text, approval: hash, kind: mediaKind, credit: text,
  })).max(maxBatchItems),
})

export type RequestItem = z.infer<typeof requestItem>
export type CommonsOrigin = z.infer<typeof commonsSpec>
export type PixelImage = z.infer<typeof imageSpec>
export type Snapshot = z.infer<typeof snapshotSpec>
export type MediaReport = z.infer<typeof reportSpec>

export const stringify = (value: unknown) => JSON.stringify(value, null, 2) + '\n'
export const digest = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')

export class MediaError extends Error {
  constructor(readonly code: string, message: string, readonly status: 'pending' | 'rejected' = 'rejected') {
    super(message)
  }
}
