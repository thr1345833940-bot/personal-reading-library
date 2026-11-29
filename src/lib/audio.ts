import { openDB } from 'idb'
import type { DBSchema } from 'idb'
import type { Language } from './content-types'
import { resourceUrl } from './resources'
import type { SpeechEngine, SpeechRequest } from './speech'

interface CachedClip {
  id: string
  revision: string
  touched: number
  bytes: number
}

interface AudioDatabase extends DBSchema {
  clips: { key: string; value: CachedClip }
  waves: { key: string; value: ArrayBuffer }
}

const maxBytes = 48 * 1024 * 1024
const maxClips = 240
let database: ReturnType<typeof openDB<AudioDatabase>> | undefined

function cache() {
  database ??= openDB<AudioDatabase>('shuyu-audio-cache', 1, {
    upgrade(db) {
      db.createObjectStore('clips', { keyPath: 'id' })
      db.createObjectStore('waves')
    },
  })
  return database
}

async function cacheKey(revision: string, language: Language, text: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([revision, language, text]))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function cached(id: string) {
  const transaction = (await cache()).transaction(['clips', 'waves'], 'readwrite')
  const clips = transaction.objectStore('clips')
  const [record, wave] = await Promise.all([clips.get(id), transaction.objectStore('waves').get(id)])
  if (record && wave) await clips.put({ ...record, touched: Date.now() })
  await transaction.done
  return record && wave
}

async function remember(record: CachedClip, wave: ArrayBuffer) {
  const transaction = (await cache()).transaction(['clips', 'waves'], 'readwrite')
  const clips = transaction.objectStore('clips')
  const waves = transaction.objectStore('waves')
  const prior = await clips.getAll()
  await Promise.all([clips.put(record), waves.put(wave, record.id)])
  let bytes = record.bytes
  let count = 1
  for (const candidate of prior.sort((a, b) => b.touched - a.touched)) {
    if (candidate.id === record.id) continue
    if (candidate.revision !== record.revision || count >= maxClips || bytes + candidate.bytes > maxBytes) {
      await Promise.all([clips.delete(candidate.id), waves.delete(candidate.id)])
      continue
    }
    bytes += candidate.bytes
    count++
  }
  await transaction.done
}

export function createAudioSpeech(revision: string): SpeechEngine {
  const player = new Audio()
  player.preload = 'auto'
  const pending = new Map<string, Promise<ArrayBuffer>>()
  let stored: { key: string; src: string } | undefined
  let play: (() => void) | undefined
  let generation = 0

  function clip(language: Language, text: string) {
    const key = JSON.stringify([language, text])
    const known = pending.get(key)
    if (known) return known

    const request = (async () => {
      const id = await cacheKey(revision, language, text)
      const hit = await cached(id).catch(() => undefined)
      if (hit) return hit
      const response = await fetch(resourceUrl('api/speech'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language, text }),
      })
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('audio/wav')) {
        throw new Error('本机语音暂时不可用。可重试或切换到系统语音。')
      }
      if (response.headers.get('X-Shuyu-Audio-Revision') !== revision) throw new Error('语音模型已更新，请刷新后继续。')
      const wave = await response.arrayBuffer()
      if (wave.byteLength <= 44 || wave.byteLength > 8 * 1024 * 1024) throw new Error('语音引擎返回的音频无法播放。')
      await remember({ id, revision, touched: Date.now(), bytes: wave.byteLength }, wave).catch(() => undefined)
      return wave
    })().finally(() => { pending.delete(key) })
    pending.set(key, request)
    return request
  }

  function detach() {
    player.onplaying = null
    player.onended = null
    player.onerror = null
    player.pause()
    play = undefined
  }

  function release() {
    if (!stored) return
    player.removeAttribute('src')
    player.load()
    URL.revokeObjectURL(stored.src)
    stored = undefined
  }

  return {
    timeoutMs: 55_000,
    speak(request: SpeechRequest) {
      detach()
      const token = ++generation
      const key = JSON.stringify([request.language, request.text])
      const failed = (error: unknown) => {
        if (token !== generation) return
        request.error(error instanceof DOMException && error.name === 'NotAllowedError'
          ? '音频已准备好。请再点击一次播放。'
          : error instanceof Error ? error.message : '音频无法播放。')
      }
      function load() {
        if (token !== generation) return
        player.playbackRate = request.rate
        player.onplaying = () => { if (token === generation) request.start() }
        player.onended = () => { if (token === generation) request.end() }
        player.onerror = () => failed(new Error('浏览器无法解码这段音频。'))
        play = () => { void player.play().catch(failed) }
        play()
      }
      if (stored?.key === key) {
        player.currentTime = 0
        load()
        return
      }
      release()
      void clip(request.language, request.text).then((wave) => {
        if (token !== generation) return
        stored = { key, src: URL.createObjectURL(new Blob([wave], { type: 'audio/wav' })) }
        player.src = stored.src
        load()
      }).catch(failed)
    },
    prefetch(language, text) {
      if (pending.size < 2) void clip(language, text).catch(() => undefined)
    },
    pause() {
      if (player.paused || !play) return false
      player.pause()
      return true
    },
    resume() {
      if (!play) return false
      play()
      return true
    },
    seekBy(seconds) {
      const target = player.currentTime + seconds
      if (!play || !Number.isFinite(player.duration) || target <= 0 || target >= player.duration) return false
      player.currentTime = target
      return true
    },
    setRate(rate) { player.playbackRate = rate },
    cancel() { generation++; detach() },
    dispose() { generation++; detach(); release() },
  }
}
