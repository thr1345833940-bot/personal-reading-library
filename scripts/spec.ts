import { z } from 'zod'

export const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80)
const text = z.string().trim().min(1)
const url = z.url({ protocol: /^https$/ })
const localized = z.strictObject({ zh: text, ja: text.optional() })

export const tagSpec = z.array(z.strictObject({
  id,
  label: text,
  parent: id.optional(),
  aliases: z.array(text).optional(),
}))

export const bookSpec = z.strictObject({
  id,
  title: localized,
  description: localized,
  category: text.optional(),
  tags: z.array(text).min(1),
  series: text.optional(),
  published: z.iso.date(),
  epub: z.boolean().default(false),
  cover: id.optional(),
  featured: z.boolean().default(false),
  assets: z.array(z.strictObject({
    id,
    file: text,
    alt: localized,
    caption: localized,
    credit: text,
    sourceUrl: url.optional(),
    position: z.string().regex(/^\d{1,3}% \d{1,3}%$/).optional(),
  })).default([]),
  sources: z.array(z.strictObject({
    id, title: text, publisher: text, url, year: z.number().int().optional(),
  })),
  chapters: z.array(z.strictObject({
    id,
    title: localized,
    description: text,
    sources: z.array(id).default([]),
    figures: z.array(z.strictObject({ block: id, asset: id })).default([]),
    links: z.array(z.strictObject({
      from: id, label: text, book: id, chapter: id, block: id.optional(),
    })).default([]),
  })).min(1),
})

export const seriesSpec = z.strictObject({
  id,
  title: localized,
  description: localized,
  aliases: z.array(text).optional(),
  entries: z.array(z.union([
    z.strictObject({ id, book: id, intro: z.literal(true).optional() }),
    z.strictObject({ id, intro: z.literal(true).optional(), planned: z.strictObject({ title: localized, description: localized.optional() }) }),
  ])),
})

export const translationSpec = z.strictObject({
  source: z.record(id, z.string().regex(/^[a-f0-9]{64}$/)).default({}),
  context: z.record(id, z.record(text, text)).default({}),
})

export const japaneseSpec = z.strictObject({
  readings: z.record(text, z.string().regex(/^[\p{Script=Hiragana}ー]+$/u)).default({}),
  glossary: z.array(z.strictObject({
    term: z.string().regex(/^[\p{Script=Katakana}ー]{2,}$/u),
    aliases: z.array(text).max(20).optional(),
    origin: z.strictObject({ language: text, word: text }).nullable(),
    meaning: text,
    note: text.optional(),
    sources: z.array(z.strictObject({ title: text, url })).min(1),
  })),
})

export type BookSpec = z.infer<typeof bookSpec>
export type SeriesSpec = z.infer<typeof seriesSpec>
