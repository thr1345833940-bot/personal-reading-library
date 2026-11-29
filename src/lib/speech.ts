import type { Language } from './content-types'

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
}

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
