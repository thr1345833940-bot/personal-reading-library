import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Ref } from 'react'
import { Headphones, Pause, Play, X } from 'lucide-react'
import { IconButton } from './common'
import { cueAt, cueForText } from '../lib/audiobook'
import type { AudioCue, AudioEdition } from '../lib/audiobook'
import type { Language } from '../lib/content-types'

export interface AudiobookControls { seekText(block: string, offset: number): boolean }

const timeLabel = (seconds: number) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')

export function AudiobookPlayer({ edition, languages, rate, follow, initialSeconds, playerRef, onRate, onFollow, onLanguage, onCue, onClose, onLiveSpeech }: {
  edition: AudioEdition; languages: Language[]; rate: number; follow: boolean; initialSeconds?: number; playerRef: Ref<AudiobookControls>
  onRate(rate: number): void; onFollow(follow: boolean): void; onLanguage(language: Language): void
  onCue(cue: AudioCue | undefined, playing: boolean): void; onClose(): void; onLiveSpeech(): void
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const duration = edition.samples / edition.rate
  const key = 'shuyu-audiobook:' + edition.key + ':' + edition.language + ':' + edition.version
  const [initial] = useState(() => {
    if (initialSeconds !== undefined) return initialSeconds
    try {
      const saved = Number(localStorage.getItem(key))
      if (Number.isFinite(saved) && saved > 0 && saved < duration - 1) return saved
    } catch { /* Storage can be disabled. */ }
    return 0
  })
  const [time, setTime] = useState(initial)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')
  const position = useRef(initial)
  const lastSaved = useRef(-1)
  const current = useRef<AudioCue | undefined>(undefined)
  const playingRef = useRef(false)

  function store(seconds: number, force = false) {
    if (!force && Math.floor(seconds) === lastSaved.current) return
    lastSaved.current = Math.floor(seconds)
    try { localStorage.setItem(key, String(seconds)) } catch { /* Audio works without storage. */ }
  }

  useEffect(() => {
    function save() { store(position.current, true) }
    window.addEventListener('pagehide', save)
    return () => { window.removeEventListener('pagehide', save); save() }
  }, [key])

  useEffect(() => { if (audio.current) audio.current.playbackRate = rate }, [rate])

  function update(seconds: number, active: boolean, force = false) {
    const bounded = Math.max(0, Math.min(duration, seconds))
    position.current = bounded
    setTime(bounded)
    store(bounded, force)
    const cue = cueAt(edition.cues, Math.round(bounded * edition.rate))
    if (current.current !== cue || playingRef.current !== active || force) {
      current.current = cue
      playingRef.current = active
      onCue(cue, active)
    }
  }

  function seek(seconds: number) {
    const element = audio.current
    if (!element) return
    if (element.readyState >= 1) element.currentTime = seconds
    update(seconds, !element.paused, true)
  }

  useImperativeHandle(playerRef, () => ({
    seekText(block, offset) {
      const target = cueForText(edition.cues, block, offset)
      if (!target) return false
      seek(target.from / edition.rate)
      return true
    },
  }))

  function toggle() {
    const element = audio.current
    if (!element) return
    setError('')
    if (!element.paused) { element.pause(); return }
    if (position.current >= duration - 0.15) seek(0)
    void element.play().catch(() => setError('音频暂时无法播放，请重试。'))
  }

  return <section className="audio-player audiobook-player" aria-label="有声阅读播放器" data-playing={playing}>
    <audio ref={audio} src={edition.url} preload="metadata"
      onLoadedMetadata={(event) => { event.currentTarget.currentTime = position.current; event.currentTarget.playbackRate = rate }}
      onTimeUpdate={(event) => update(event.currentTarget.currentTime, !event.currentTarget.paused)}
      onPlaying={(event) => { setPlaying(true); update(event.currentTarget.currentTime, true, true) }}
      onPause={(event) => { setPlaying(false); update(event.currentTarget.currentTime, false, true) }}
      onEnded={() => { setPlaying(false); onCue(undefined, false); store(0, true) }}
      onError={() => { setPlaying(false); onCue(undefined, false); setError('无法载入这一版音频。') }} />
    <div className="audio-body">
      <div className="audio-status"><Headphones size={19} /><div><strong>预生成音轨</strong><span>{timeLabel(time)} / {timeLabel(duration)}</span></div></div>
      <IconButton label={playing ? '暂停有声阅读' : '播放有声阅读'} className="primary play-button" onClick={toggle}>
        {playing ? <Pause size={21} /> : <Play size={21} />}
      </IconButton>
      <div className="audio-preferences">
        <label><span className="sr-only">有声版本</span><select value={edition.language} onChange={(event) => onLanguage(event.target.value as Language)}>
          {languages.map((language) => <option key={language} value={language}>{language === 'zh' ? '中文' : '日本語'}</option>)}
        </select></label>
        <label><span className="sr-only">有声倍速</span><select value={rate} onChange={(event) => onRate(+event.target.value)}>
          {[0.65, 0.8, 1, 1.15, 1.3, 1.5, 1.75, 2].map((value) => <option key={value} value={value}>{value}×</option>)}
        </select></label>
        <label className="audio-follow"><input type="checkbox" checked={follow} onChange={(event) => onFollow(event.target.checked)} />跟随</label>
      </div>
      <IconButton className="audio-close" label="关闭有声阅读" onClick={onClose}><X size={18} /></IconButton>
    </div>
    <div className="audiobook-progress">
      <input aria-label="有声进度" type="range" min={0} max={duration} step={0.1} value={time}
        aria-valuetext={timeLabel(time)} onChange={(event) => seek(+event.target.value)} />
    </div>
    <div className="audio-shortcuts">
      <button type="button" className="audio-restart" onClick={onLiveSpeech}>切换到即时朗读</button>
    </div>
    {error && <p className="audio-error" role="alert">{error}</p>}
  </section>
}
