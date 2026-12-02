import { useEffect, useState } from 'react'

// Keep the toolbar in the document flow so showing it never moves the text.
export function useReaderHeader(pinned: boolean) {
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    let previous = Math.max(0, window.scrollY)
    let direction = 0
    let distance = 0
    let frame = 0
    let keyboardFocus = false
    if (pinned) setHidden(false)

    const measure = () => {
      frame = 0
      const maximum = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      const top = Math.min(maximum, Math.max(0, window.scrollY))
      const delta = top - previous
      previous = top
      if (pinned || top < 80 || (keyboardFocus && document.activeElement?.closest('.reader-header'))) {
        direction = 0
        distance = 0
        setHidden(false)
        return
      }
      if (Math.abs(delta) < 0.5) return
      const nextDirection = Math.sign(delta)
      if (direction !== nextDirection) distance = 0
      direction = nextDirection
      distance += Math.abs(delta)
      // A small reverse movement reveals controls; downward jitter does not hide them.
      if (distance >= (direction > 0 ? 24 : 8)) setHidden(direction > 0)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure) }
    const onResize = () => {
      previous = Math.max(0, window.scrollY)
      direction = 0
      distance = 0
    }
    const onKey = (event: KeyboardEvent) => {
      keyboardFocus = true
      if (event.key === 'Tab') setHidden(false)
    }
    const onPointer = () => { keyboardFocus = false }
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.closest('.reader-header')) setHidden(false)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer, { passive: true })
    document.addEventListener('focusin', onFocus)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('focusin', onFocus)
    }
  }, [pinned])

  return hidden
}
