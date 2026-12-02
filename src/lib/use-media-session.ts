import { useEffect, useRef } from 'react'
import type { Book, Chapter, Media } from './content-types'
import { resourceUrl } from './resources'
import type { useSpeech } from './use-speech'

export function useReaderMediaSession(open: boolean, speech: ReturnType<typeof useSpeech>, blockId: string, book: Book, chapter: Chapter, media?: Media) {
  const active = useRef({ speech, blockId })
  active.current = { speech, blockId }

  useEffect(() => {
    if (!open || !('mediaSession' in navigator)) return
    const session = navigator.mediaSession
    const controls: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
      play: () => active.current.speech.resume(active.current.blockId),
      pause: () => active.current.speech.pause(),
      stop: () => active.current.speech.stop(),
      previoustrack: () => active.current.speech.skip(-1, active.current.blockId),
      nexttrack: () => active.current.speech.skip(1, active.current.blockId),
      seekbackward: ({ seekOffset }) => active.current.speech.seek(-(seekOffset ?? 15), active.current.blockId),
      seekforward: ({ seekOffset }) => active.current.speech.seek(seekOffset ?? 15, active.current.blockId),
    }
    const attached = Object.keys(controls).filter((key) => {
      const action = key as MediaSessionAction
      try { session.setActionHandler(action, controls[action]!); return true }
      catch { return false }
    }) as MediaSessionAction[]
    return () => {
      for (const action of attached) session.setActionHandler(action, null)
      session.playbackState = 'none'
      session.metadata = null
    }
  }, [open])

  useEffect(() => {
    if (!open || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return
    const language = speech.state.cursor?.language ?? 'zh'
    navigator.mediaSession.metadata = new MediaMetadata({
      title: chapter.title[language] ?? chapter.title.zh,
      artist: book.title[language] ?? book.title.zh,
      album: '书屿',
      artwork: media ? [{ src: new URL(resourceUrl(media.small), window.location.href).href, type: 'image/webp' }] : [],
    })
  }, [book, chapter, media, open, speech.state.cursor?.language])

  useEffect(() => {
    if (open && 'mediaSession' in navigator) navigator.mediaSession.playbackState =
      speech.state.status === 'playing' ? 'playing' : speech.state.status === 'paused' ? 'paused' : 'none'
  }, [open, speech.state.status])
}
