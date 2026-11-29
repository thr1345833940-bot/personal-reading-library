import { useEffect, useRef, useState } from 'react'
import type { Chapter, Language } from './content-types'
import { defaults, getPersonal, savePersonal, speechKey } from './personal'
import { nativeSpeech, speechClip } from './speech'
import type { SpeechEngine } from './speech'

interface Cursor { blockId: string; offset: number; language: Language }
type State = { status: 'idle' | 'starting' | 'playing' | 'paused'; cursor?: Cursor; error?: string }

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

  useEffect(() => () => {
    generation.current += 1
    window.clearTimeout(watchdog.current)
    engine.cancel()
    if (current.current) persist(current.current)
  }, [engine, chapter])

  function run(index: number, offset: number, language: Language, token: number) {
    if (token !== generation.current) return
    const block = chapter.blocks[index]
    if (!block) {
      setState({ status: 'idle', cursor: current.current })
      return
    }
    const passage = block[language]
    const clip = passage && speechClip(passage.text, offset)
    if (!clip) { run(index + 1, 0, language, token); return }
    const cursor = { blockId: block.id, offset: clip.start, language }
    current.current = cursor
    const valid = () => token === generation.current
    const fail = (message: string) => {
      if (!valid()) return
      cancel()
      setState({ status: 'idle', cursor: current.current, error: message })
    }
    setState({ status: 'starting', cursor })
    watchdog.current = window.setTimeout(() => fail('语音没有开始播放。请检查设备语音设置后重试。'), 6000)
    engine.speak({
      text: clip.text, language, rate: (getPersonal().preferences[0] ?? defaults).rate,
      start() {
        if (!valid()) return
        window.clearTimeout(watchdog.current)
        setState({ status: 'playing', cursor })
        persist(cursor)
      },
      boundary(index) {
        if (valid()) current.current = { ...cursor, offset: Math.min(clip.end, clip.start + index) }
      },
      end() {
        if (!valid()) return
        window.clearTimeout(watchdog.current)
        current.current = { ...cursor, offset: clip.end }
        persist(current.current)
        run(index, clip.end, language, token)
      },
      error: fail,
    })
  }

  function start(blockId: string, offset = 0, language?: Language) {
    const prefs = getPersonal().preferences[0] ?? defaults
    const selected = language ?? prefs.speechLanguage
    cancel()
    current.current = undefined
    const index = chapter.blocks.findIndex((block) => block.id === blockId)
    if (!chapter.blocks.slice(Math.max(0, index)).some((block) => block[selected])) {
      setState({ status: 'idle', error: '当前位置之后还没有该语言的正文。' })
      return
    }
    run(Math.max(0, index), offset, selected, generation.current)
  }

  function toggle(blockId: string) {
    const prefs = getPersonal().preferences[0] ?? defaults
    const language = prefs.speechLanguage
    if (state.status === 'playing' || state.status === 'starting') {
      cancel()
      if (current.current) persist(current.current)
      setState({ status: 'paused', cursor: current.current })
      return
    }
    if (state.status === 'paused' && current.current?.language === language) {
      start(current.current.blockId, current.current.offset, language)
      return
    }
    const saved = getPersonal().speech.find((entry) => entry.id === speechKey(chapter.bookId, chapter.id, language))
    const passage = saved && chapter.blocks.find((block) => block.id === saved.blockId)?.[language]
    if (saved && passage && saved.offset < passage.text.trimEnd().length) {
      start(saved.blockId, saved.version === passage.version ? saved.offset : 0, language)
    } else start(blockId, 0, language)
  }

  function stop() {
    cancel()
    if (current.current) persist(current.current)
    setState({ status: 'idle', cursor: current.current })
  }

  function skip(direction: -1 | 1, visibleBlock: string) {
    const language = (getPersonal().preferences[0] ?? defaults).speechLanguage
    let index = chapter.blocks.findIndex((block) => block.id === (current.current?.blockId ?? visibleBlock))
    index += direction
    while (index >= 0 && index < chapter.blocks.length) {
      const block = chapter.blocks[index]!
      if (block[language]) { start(block.id, 0, language); return }
      index += direction
    }
  }

  return { state, start, toggle, stop, skip }
}
