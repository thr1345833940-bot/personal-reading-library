import { useEffect, useRef, useState } from 'react'
import type { Chapter, Language } from './content-types'
import { defaults, getPersonal, savePersonal, speechKey } from './personal'
import { locateSpeech, nativeSpeech, nextSpeech, previousSpeech } from './speech'
import type { SpeechEngine, SpeechOrder, SpeechSegment } from './speech'

interface Cursor { blockId: string; offset: number; language: Language }
type State = { status: 'idle' | 'starting' | 'playing' | 'paused'; cursor?: Cursor; segment?: SpeechSegment; error?: string }

function order(): SpeechOrder {
  const prefs = getPersonal().preferences[0] ?? defaults
  return { primary: prefs.speechLanguage, alternating: prefs.speechAlternating === true }
}

export function useSpeech(chapter: Chapter, engine: SpeechEngine = nativeSpeech) {
  const [state, setState] = useState<State>({ status: 'idle' })
  const current = useRef<Cursor | undefined>(undefined)
  const generation = useRef(0)
  const watchdog = useRef<number | undefined>(undefined)

  function persist(cursor: Cursor) {
    const passage = chapter.blocks.find((block) => block.id === cursor.blockId)?.[cursor.language]
    if (!passage) return
    void savePersonal('speech', {
      id: speechKey(chapter.bookId, chapter.id, cursor.language),
      bookId: chapter.bookId, chapterId: chapter.id, ...cursor, version: passage.version, updatedAt: Date.now(),
    })
  }

  function cancel() {
    generation.current += 1
    window.clearTimeout(watchdog.current)
    engine.cancel()
  }

  useEffect(() => {
    setState({ status: 'idle' })
    return () => {
      cancel()
      engine.dispose?.()
      if (current.current) persist(current.current)
      current.current = undefined
    }
  }, [engine, chapter])

  function run(segment: SpeechSegment, token: number) {
    if (token !== generation.current) return
    const { blockId, language, start, end, text } = segment
    const cursor = { blockId, offset: start, language }
    current.current = cursor
    let announced = false
    const valid = () => token === generation.current
    const fail = (message: string) => {
      if (!valid()) return
      cancel()
      setState({ status: 'idle', cursor: current.current, error: message })
    }
    setState({ status: 'starting', cursor, segment })
    watchdog.current = window.setTimeout(() => fail('语音没有开始播放。请检查语音引擎后重试。'), engine.timeoutMs ?? 6000)
    engine.speak({
      text, language, rate: (getPersonal().preferences[0] ?? defaults).rate,
      start() {
        if (!valid()) return
        window.clearTimeout(watchdog.current)
        setState({ status: 'playing', cursor, segment })
        if (announced) return
        announced = true
        persist(current.current ?? cursor)
        const next = nextSpeech(chapter.blocks, segment, order(), getPersonal().preferences[0]?.speechLoop ?? 'none')
        if (next && (next.text !== text || next.language !== language)) engine.prefetch?.(next.language, next.text)
      },
      boundary(index) {
        if (valid()) current.current = { ...cursor, offset: Math.min(end, start + Math.max(0, index)) }
      },
      end() {
        if (!valid()) return
        window.clearTimeout(watchdog.current)
        current.current = { ...cursor, offset: end }
        persist(current.current)
        const next = nextSpeech(chapter.blocks, segment, order(), getPersonal().preferences[0]?.speechLoop ?? 'none')
        if (next) run(next, token)
        else {
          cancel()
          setState({ status: 'idle', cursor: current.current })
        }
      },
      error: fail,
    })
  }

  function start(blockId: string, offset = 0, language?: Language) {
    const options = order()
    cancel()
    current.current = undefined
    const index = Math.max(0, chapter.blocks.findIndex((block) => block.id === blockId))
    const segment = locateSpeech(chapter.blocks, { index, offset, language: language ?? options.primary }, options)
    if (!segment) {
      setState({ status: 'idle', error: '当前位置之后还没有该语言的正文。' })
      return
    }
    run(segment, generation.current)
  }

  function pause() {
    if (state.status !== 'playing' && state.status !== 'starting') return
    if (!engine.pause?.()) cancel()
    if (current.current) persist(current.current)
    setState({ ...state, status: 'paused' })
  }

  function resume(blockId: string) {
    const options = order()
    if (state.status === 'playing' || state.status === 'starting') return
    if (state.status === 'paused' && current.current) {
      if (engine.resume?.()) return
      start(current.current.blockId, current.current.offset, current.current.language)
      return
    }
    const entries = getPersonal().speech.filter((entry) => entry.bookId === chapter.bookId && entry.chapterId === chapter.id &&
      (options.alternating || entry.language === options.primary))
    const saved = entries.sort((a, b) => b.updatedAt - a.updatedAt)[0]
    const passage = saved && chapter.blocks.find((block) => block.id === saved.blockId)?.[saved.language]
    if (saved && passage && saved.offset < passage.text.trimEnd().length) {
      start(saved.blockId, saved.version === passage.version ? saved.offset : 0, saved.language)
    } else start(blockId, 0, options.primary)
  }

  function toggle(blockId: string) {
    if (state.status === 'playing' || state.status === 'starting') pause()
    else resume(blockId)
  }

  function stop() {
    cancel()
    if (current.current) persist(current.current)
    setState({ status: 'idle', cursor: current.current })
  }

  function skip(direction: -1 | 1, visibleBlock: string) {
    const options = order()
    let index = chapter.blocks.findIndex((block) => block.id === (current.current?.blockId ?? visibleBlock))
    index += direction
    while (index >= 0 && index < chapter.blocks.length) {
      const block = chapter.blocks[index]!
      if (block[options.primary] || options.alternating) { start(block.id, 0, options.primary); return }
      index += direction
    }
  }

  function step(direction: -1 | 1, visibleBlock: string) {
    const options = order()
    const index = Math.max(0, chapter.blocks.findIndex((block) => block.id === visibleBlock))
    const active = state.segment ?? locateSpeech(chapter.blocks, { index, offset: 0, language: options.primary }, options)
    if (!active) return
    const target = direction > 0 ? nextSpeech(chapter.blocks, active, options, 'none') : previousSpeech(chapter.blocks, active, options) ?? active
    if (target) {
      cancel()
      run(target, generation.current)
    }
  }

  function seek(seconds: number, visibleBlock: string) {
    if (!engine.seekBy?.(seconds)) step(seconds < 0 ? -1 : 1, visibleBlock)
  }

  return { state, start, toggle, pause, resume, stop, skip, step, seek, setRate: engine.setRate }
}
