import { z } from 'zod'
import type { Chapter, Language } from './content-types'

const hash = z.string().regex(/^[0-9a-f]{64}$/)
const cursor = z.number().int().nonnegative()
const cue = z.object({ block: z.string(), start: cursor, end: cursor, from: cursor, to: cursor })
const timeline = z.object({
  schema: z.literal(1), key: z.string(), language: z.enum(['zh', 'ja']), version: hash,
  audio: z.literal('audio.mp3'), rate: z.literal(24000), samples: cursor.positive(),
  blocks: z.array(z.object({ id: z.string(), revision: z.string(), length: cursor })),
  cues: z.array(cue).min(1),
})
export type AudioCue = z.infer<typeof cue>
export type AudioEdition = z.infer<typeof timeline> & { url: string }

export function resolveAudioUrl(dir: URL, audio: string, audioUrl?: string) {
  if (!audioUrl) return new URL(audio, dir).href
  const resolved = new URL(audioUrl)
  if (resolved.protocol !== 'https:' && !(resolved.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(resolved.hostname))) {
    throw new Error('Unsupported audioUrl protocol: ' + resolved.protocol)
  }
  return resolved.href
}

export async function loadAudioEdition(chapter: Chapter, language: Language, signal: AbortSignal): Promise<AudioEdition | undefined> {
  const configured = import.meta.env.VITE_SHUYU_AUDIO_BASE as string | undefined
  if (!configured || (language === 'ja' && chapter.blocks.some((block) => block.translation !== 'current'))) return
  const base = new URL(configured.replace(/\/?$/, '/'), window.location.href)
  if (base.protocol !== 'https:' && base.origin !== window.location.origin
    && !(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname))) return
  const key = chapter.bookId + '/' + chapter.id
  const indexResponse = await fetch(new URL('catalog/' + key + '/' + language + '.json', base), { signal })
  if (!indexResponse.ok) return
  const index = z.object({ schema: z.literal(1), edition: hash, audioUrl: z.string().url().optional() }).parse(await indexResponse.json())
  const dir = new URL('editions/' + index.edition + '/', base)
  const response = await fetch(new URL('player.json', dir), { signal })
  if (!response.ok) return
  const data = timeline.parse(await response.json())
  const matches = data.key === key && data.language === language && data.version === index.edition
    && data.blocks.length === chapter.blocks.length && chapter.blocks.every((block, i) =>
      data.blocks[i]?.id === block.id && data.blocks[i]?.revision === block[language]?.version
      && data.blocks[i]?.length === block[language]?.text.length)
  if (!matches) return
  const limits = new Map(data.blocks.map((block) => [block.id, block.length]))
  let previous = 0
  for (const item of data.cues) {
    if (item.from < previous || item.to <= item.from || item.to > data.samples || item.end <= item.start
      || item.end > (limits.get(item.block) ?? 0)) return
    previous = item.to
  }
  return { ...data, url: resolveAudioUrl(dir, data.audio, index.audioUrl) }
}

export function cueAt(cues: AudioCue[], sample: number) {
  let low = 0
  let high = cues.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (cues[mid]!.from <= sample) low = mid + 1
    else high = mid
  }
  return cues[Math.max(0, low - 1)]
}

export function cueForText(cues: AudioCue[], block: string, offset: number) {
  const inBlock = cues.filter((cue) => cue.block === block)
  return inBlock.find((cue) => offset < cue.end) ?? inBlock.at(-1)
}
