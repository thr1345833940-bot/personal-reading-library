import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Chapter } from './content-types'
import { chapterKey, savePersonal } from './personal'
import type { Position, Progress } from './personal'

const clamp = (number: number) => Math.min(1, Math.max(0, number))

export function readerHeaderBottom() {
  return Math.max(0, document.querySelector('.reader-header')?.getBoundingClientRect().bottom ?? 64)
}

export function jumpToPosition(position: Position) {
  const element = document.getElementById(position.blockId)
  if (!element) return false
  const header = readerHeaderBottom()
  const box = element.getBoundingClientRect()
  window.scrollBy({ top: box.top + box.height * position.fraction - header - 22, behavior: 'instant' })
  return true
}

export function useReaderPosition(chapter: Chapter, target: Position | undefined, saved: Progress | undefined) {
  const initial = useRef(saved)
  const first = chapter.blocks[0]!
  const position = useRef<Position>({ blockId: first.id, fraction: 0 })
  const reported = useRef({ blockId: first.id, percent: 0 })
  const [view, setView] = useState(reported.current)
  const write = useRef<number | undefined>(undefined)
  const measured = useRef(false)
  const lastSaved = useRef('')

  const sample = useCallback(() => {
    const header = readerHeaderBottom()
    const cursor = header + 23
    let latest = { blockId: chapter.blocks[0]!.id, fraction: 0 }
    let percent = 0
    for (const [index, block] of chapter.blocks.entries()) {
      const rect = document.getElementById(block.id)?.getBoundingClientRect()
      if (!rect) continue
      if (index > 0 && rect.top > cursor + 1) break
      latest = { blockId: block.id, fraction: clamp((cursor - rect.top) / Math.max(rect.height, 1)) }
      percent = (index + latest.fraction) / chapter.blocks.length
    }
    const finalBlock = document.getElementById(chapter.blocks.at(-1)!.id)
    if (finalBlock && finalBlock.getBoundingClientRect().bottom <= window.innerHeight - 80 && latest.blockId === chapter.blocks.at(-1)!.id) {
      percent = 1
    }
    position.current = latest
    if (latest.blockId !== reported.current.blockId || Math.abs(percent - reported.current.percent) >= 0.004) {
      reported.current = { blockId: latest.blockId, percent }
      setView(reported.current)
    }
    measured.current = true
    return { position: latest, percent }
  }, [chapter])

  const persist = useCallback(() => {
    if (!measured.current) return
    const target = position.current
    const percent = reported.current.percent
    const signature = `${target.blockId}/${target.fraction.toFixed(3)}/${percent.toFixed(3)}`
    if (lastSaved.current === signature) return
    lastSaved.current = signature
    void savePersonal('progress', {
      id: chapterKey(chapter.bookId, chapter.id), bookId: chapter.bookId, chapterId: chapter.id,
      position: target, percent, updatedAt: Date.now(),
    })
  }, [chapter])

  useLayoutEffect(() => {
    const restore = target ?? initial.current?.position
    if (!restore || !jumpToPosition(restore)) window.scrollTo({ top: 0, behavior: 'instant' })
    sample()
    persist()
  }, [target?.blockId, target?.fraction, sample, persist])

  useEffect(() => {
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        sample()
        window.clearTimeout(write.current)
        write.current = window.setTimeout(persist, 260)
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    const onPageHide = () => { sample(); persist() }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(write.current)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      window.removeEventListener('pagehide', onPageHide)
      persist()
    }
  }, [persist, sample])

  const move = useCallback((position: Position) => {
    if (jumpToPosition(position)) { sample(); persist() }
  }, [sample, persist])

  return { view, position, move, sample, persist }
}
