import type { Block, Language } from './content-types'

export interface SpeechRequest {
  text: string
  language: Language
  rate: number
  start(): void
  boundary(index: number): void
  end(): void
  error(message: string): void
}

export interface SpeechEngine {
  speak(request: SpeechRequest): void
  cancel(): void
  timeoutMs?: number
  prefetch?(language: Language, text: string): void
  pause?(): boolean
  resume?(): boolean
  seekBy?(seconds: number): boolean
  setRate?(value: number): void
  dispose?(): void
}

export type SpeechLoop = 'none' | 'sentence' | 'paragraph'
export interface SpeechOrder { primary: Language; alternating: boolean }
export interface SpeechTarget { index: number; offset: number; language: Language }
export interface SpeechSegment { index: number; start: number; end: number; text: string; blockId: string; language: Language }

export const speechLocales: Record<Language, string> = { zh: 'zh-CN', ja: 'ja-JP' }

export const nativeSpeech: SpeechEngine = {
  speak(request) {
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      request.error('这个浏览器不支持原生朗读。')
      return
    }
    const synth = window.speechSynthesis
    const locales = synth.getVoices().filter((voice) =>
      voice.localService && voice.lang.toLowerCase().split(/[-_]/)[0] === request.language)
    const voice = locales.find((voice) => voice.lang.toLowerCase().replace('_', '-') === speechLocales[request.language].toLowerCase()) ?? locales[0]
    if (!voice) {
      request.error(`系统没有可用的${request.language === 'ja' ? '日语' : '中文'}本地语音。请在设备的语音设置中启用，再重试。`)
      return
    }
    const utterance = new SpeechSynthesisUtterance(request.text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = request.rate
    utterance.onstart = request.start
    utterance.onboundary = (event) => request.boundary(event.charIndex)
    utterance.onend = request.end
    utterance.onerror = (event) => request.error(`语音引擎无法播放（${event.error}）。`)
    synth.speak(utterance)
  },
  cancel() {
    window.speechSynthesis?.cancel()
  },
}

export function speechClip(text: string, offset: number) {
  const rest = text.slice(offset)
  const first = /\S/u.exec(rest)
  if (!first) return
  const start = offset + first.index
  const tail = text.slice(start)
  const match = /[。！？!?…\n]+|[.;](?=\s)/u.exec(tail)
  const target = match ? match.index + match[0].length : tail.length
  const end = start + Math.min(150, target)
  const clipped = text.slice(start, end)
  const last = clipped.charCodeAt(clipped.length - 1)
  const safeEnd = last >= 0xd800 && last <= 0xdbff ? end + 1 : end
  return { start, end: safeEnd, text: text.slice(start, safeEnd).trim() }
}

function languages(first: Language, order: SpeechOrder): Language[] {
  return order.alternating && order.primary === first ? [first, first === 'zh' ? 'ja' : 'zh'] : [first]
}

export function locateSpeech(blocks: Block[], target: SpeechTarget, order: SpeechOrder): SpeechSegment | undefined {
  for (let index = target.index; index < blocks.length; index++) {
    const block = blocks[index]!
    const first = index === target.index ? target.language : order.primary
    for (const language of languages(first, order)) {
      const passage = block[language]
      const offset = index === target.index && language === target.language ? target.offset : 0
      const clip = passage && speechClip(passage.text, offset)
      if (clip) return { ...clip, blockId: block.id, language, index }
    }
  }
}

export function nextSpeech(blocks: Block[], clip: SpeechSegment, order: SpeechOrder, loop: SpeechLoop) {
  if (loop === 'sentence') return clip
  const next = { index: clip.index, offset: clip.end, language: clip.language }
  if (loop === 'paragraph') {
    const passage = blocks[clip.index]?.[clip.language]
    const within = passage && (speechClip(passage.text, clip.end) ?? speechClip(passage.text, 0))
    if (within) return { ...clip, ...within }
  }
  return locateSpeech(blocks, next, order)
}

export function previousSpeech(blocks: Block[], from: SpeechSegment, order: SpeechOrder) {
  for (let index = from.index; index >= 0; index--) {
    const block = blocks[index]!
    const spoken = languages(order.primary, order)
    const at = spoken.indexOf(from.language)
    const candidates = index === from.index ? (at < 0 ? [from.language] : spoken.slice(0, at + 1)) : spoken
    for (const language of candidates.reverse()) {
      const text = block[language]?.text
      if (!text) continue
      const limit = index === from.index && language === from.language ? from.start : text.length
      let last: SpeechSegment | undefined
      let clip = speechClip(text, 0)
      while (clip && clip.start < limit) {
        last = { ...clip, blockId: block.id, language, index }
        clip = speechClip(text, clip.end)
      }
      if (last) return last
    }
  }
}
