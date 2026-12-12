import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKey, MouseEvent as ReactMouse, ReactNode } from 'react'
import {
  ArrowUp, Bookmark, BookOpen, Check, ChevronDown, ChevronLeft, Headphones, Highlighter,
  List, MessageSquareText, Moon, NotebookPen, Pause, Play, SkipBack, SkipForward, Square, Sun, TextCursorInput, Type, X,
} from 'lucide-react'
import 'katex/dist/katex.min.css'
import { Figure, GlossaryDefinition, IconButton, Modal, ProgressBar } from './common'
import { AudiobookPlayer } from './AudiobookPlayer'
import type { AudiobookControls } from './AudiobookPlayer'
import { cueForText, loadAudioEdition } from '../lib/audiobook'
import type { AudioCue, AudioEdition } from '../lib/audiobook'
import { NoteEditor } from './Notes'
import { EditorialEditor } from './Editorial'
import { SeriesContext, SeriesNeighbours } from './Series'
import type { Block, Book, Chapter, GlossaryEntry, Language, Media, Passage, ReadingMode } from '../lib/content-types'
import { bookIndex, loadChapter, loadGlossary, resourceUrl, seriesIndex } from '../lib/resources'
import { bookLink, editorialLink, notesLink, readerLink, readRoute } from '../lib/routes'
import type { Route } from '../lib/routes'
import { chapterKey, defaults, editorialTypes, getPersonal, savePersonal, updatePreferences } from '../lib/personal'
import type { Anchor, Position, Preferences } from '../lib/personal'
import { makeAnchor, rangeForOffsets, resolveAnchor, selectionOffsets } from '../lib/anchors'
import { readerHeaderBottom, useReaderPosition } from '../lib/reader-position'
import { useReaderHeader } from '../lib/reader-header'
import { usePersonal } from '../lib/use-personal'
import { useSpeech } from '../lib/use-speech'
import type { SpeechLoop } from '../lib/speech'
import { useReaderMediaSession } from '../lib/use-media-session'
import { createAudioSpeech } from '../lib/audio'
import { useCapabilities } from '../lib/site'
import { cleanText } from '../lib/text'
import { localizedSeriesText, numberedTitle } from '../lib/series'

type ReaderRoute = Extract<Route, { name: 'reader' }>
const modes: { id: ReadingMode; label: string }[] = [
  { id: 'zh', label: '中文' }, { id: 'ja', label: '日本語' }, { id: 'paired', label: '中日段落对照' },
  { id: 'columns', label: '中日分栏' }, { id: 'with-zh', label: '日语 · 展开中文' },
]

export function Reader({ book, route }: { book: Book; route: ReaderRoute }) {
  const personal = usePersonal()
  const [attempt, retry] = useState(0)
  const [content, setContent] = useState<{ id: string; data?: Chapter; error?: string }>()
  const id = chapterKey(book.id, route.chapter)
  const meta = book.chapters.find((entry) => entry.id === route.chapter)

  useEffect(() => {
    if (!meta) return
    let active = true
    void loadChapter(book.id, route.chapter).then(
      (data) => { if (active) setContent({ id, data }) },
      (error: Error) => { if (active) setContent({ id, error: error.message }) },
    )
    return () => { active = false }
  }, [id, meta, attempt, book.id, route.chapter])

  if (!meta || (content?.id === id && content.error)) {
    return <main className="reader-loading container" id="main">
      <a href={bookLink(book.id)}>返回章节目录</a>
      <h1>{meta ? '章节载入失败' : '这个章节已移除或更名'}</h1>
      {meta && <><p role="alert">{content?.error}</p><button type="button" className="button primary" onClick={() => { setContent(undefined); retry(attempt + 1) }}>重试</button></>}
    </main>
  }
  if (!personal.ready || content?.id !== id || !content.data) return <main id="main" className="reader-loading container">
    <a href={bookLink(book.id)}>返回章节目录</a><h1>{meta.title.zh}</h1><p role="status">正在载入章节…</p>
  </main>

  return <ChapterReader key={id} chapter={content.data} book={book} route={route} />
}

const ArticleText = memo(function ArticleText({ passage, language, label }: {
  passage: Passage; language: Language; label?: string
}) {
  return <div className="language-section" lang={language === 'zh' ? 'zh-CN' : 'ja'}>
    {label && <div className="language-label">{label}</div>}
    <div data-passage="" data-lang={language} className="prose" dangerouslySetInnerHTML={{ __html: passage.html }} />
  </div>
})

function Translation({ block, mode }: { block: Block; mode: ReadingMode }) {
  if (mode === 'zh') return <ArticleText passage={block.zh} language="zh" />
  if (!block.ja) return <>
    <p className="translation-note">日语译文待补充 · 显示中文</p><ArticleText passage={block.zh} language="zh" />
  </>
  const status = block.translation === 'stale' ? '中文母版有更新，日语译文待核对。'
    : block.translation === 'untracked' ? '日语译文的母版版本待登记。' : undefined
  return <>
    {status && <p className="translation-note">{status}</p>}
    {mode === 'ja' ? <ArticleText passage={block.ja} language="ja" />
      : mode === 'with-zh' ? <><ArticleText passage={block.ja} language="ja" />
        <details className="translated-details"><summary>展开中文译文</summary><ArticleText passage={block.zh} language="zh" /></details></>
        : <div className={mode === 'columns' ? 'parallel columns' : 'parallel paired'}>
          <ArticleText passage={block.zh} language="zh" label="中文" />
          <ArticleText passage={block.ja} language="ja" label="日本語" />
        </div>}
  </>
}

function Contents({ book, chapter, activeBlock, mode, onJump, onNavigate }: {
  book: Book; chapter: Chapter; activeBlock: string; mode: ReadingMode
  onJump: (block: string) => void; onNavigate: () => void
}) {
  return <nav className="chapter-nav" aria-label="书内目录">
    <a className="chapter-nav-book" href={bookLink(book.id)} onClick={onNavigate}><BookOpen size={17} />{book.title.zh}</a>
    <ol>{book.chapters.map((summary) => <li key={summary.id}>
      {summary.id !== chapter.id ? <a href={readerLink(book.id, summary.id)} onClick={onNavigate}>{summary.title.zh}</a>
        : <><a href={readerLink(book.id, chapter.id, chapter.blocks[0]!.id)} aria-current="page" onClick={(event) => {
          event.preventDefault(); onJump(chapter.blocks[0]!.id)
        }}>{summary.title.zh}</a>
          <ul>{chapter.blocks.map((block) => <li key={block.id}>
            <a href={readerLink(book.id, chapter.id, block.id)} aria-current={block.id === activeBlock ? 'location' : undefined} onClick={(event) => {
              event.preventDefault(); onJump(block.id)
            }}>{(mode === 'ja' || mode === 'with-zh') && block.ja ? block.ja.heading ?? '導入' : block.zh.heading ?? '引言'}</a>
          </li>)}</ul></>}
    </li>)}</ol>
    <a className="sidebar-notes" href={editorialLink(book.id)} onClick={onNavigate}><MessageSquareText size={16} />给 AI 的批注</a>
  </nav>
}

function Settings({ prefs, onChange, onClose }: { prefs: Preferences; onChange: (patch: Partial<Preferences>) => void; onClose: () => void }) {
  return <Modal title="阅读设置" onClose={onClose}>
    <div className="settings-grid">
      <fieldset>
        <legend>页面主题</legend>
        <div className="theme-options">
          {([['light', '明亮', Sun], ['paper', '护眼', BookOpen], ['dark', '深色', Moon]] as const).map(([id, label, Icon]) =>
            <button key={id} type="button" className={`theme-option theme-${id}`} aria-pressed={prefs.theme === id} onClick={() => onChange({ theme: id })}>
              <Icon size={18} />{label}{prefs.theme === id && <Check size={14} />}
            </button>)}
        </div>
      </fieldset>
      <label htmlFor="reader-font-size">字号 <output aria-hidden="true">{prefs.fontSize} px</output>
        <input id="reader-font-size" type="range" min="16" max="30" step="1" value={prefs.fontSize}
          aria-valuetext={prefs.fontSize + ' 像素'} onChange={(event) => onChange({ fontSize: +event.target.value })} />
      </label>
      <label htmlFor="reader-line-height">行距 <output aria-hidden="true">{prefs.lineHeight.toFixed(2)}</output>
        <input id="reader-line-height" type="range" min="1.5" max="2.5" step="0.05" value={prefs.lineHeight}
          aria-valuetext={prefs.lineHeight.toFixed(2)} onChange={(event) => onChange({ lineHeight: +event.target.value })} />
      </label>
      <label className="switch-line">日语振假名 <input type="checkbox" checked={prefs.ruby} onChange={(event) => onChange({ ruby: event.target.checked })} /></label>
    </div>
  </Modal>
}

type GlossaryTarget = {
  term: string; blockId: string; context?: string; excerpt: string
}

function Glossary({ target, onClose, chapter }: { target: GlossaryTarget; onClose: () => void; chapter: Chapter }) {
  const data = usePersonal()
  const [lookup, setLookup] = useState<{ entry?: GlossaryEntry; error?: string }>()
  const keyword = lookup?.entry?.term ?? target.term
  const record = data.vocabulary.find((entry) => entry.id === keyword)
  useEffect(() => {
    let current = true
    function result(found: { entry?: GlossaryEntry; error?: string }) {
      if (!current) return
      setLookup(found)
      const key = found.entry?.term ?? target.term
      const previous = getPersonal().vocabulary.find((entry) => entry.id === key)
      void savePersonal('vocabulary', {
        ...previous, id: key, bookId: chapter.bookId, chapterId: chapter.id, blockId: target.blockId,
        excerpt: target.excerpt, context: target.context?.slice(0, 1000),
        starred: previous?.starred ?? false, updatedAt: Date.now(),
      })
    }
    void loadGlossary().then(
      (terms) => result({ entry: terms.find((value) => value.term === target.term) ??
        terms.find((value) => value.aliases?.includes(target.term)) }),
      () => result({ error: '词库暂时无法载入。' }),
    )
    return () => { current = false }
  }, [target, chapter])
  return <Modal title={target.term} onClose={onClose} className="glossary-dialog">
    {!lookup ? <p role="status">正在查询…</p> : lookup.error ? <p role="alert">{lookup.error}</p>
      : <GlossaryDefinition entry={lookup.entry} context={target.context ?? '暂无人工核对的本段释义。'} excerpt={target.excerpt} />}
    <button type="button" className="button outline" aria-pressed={record?.starred ?? false} disabled={!lookup} onClick={() => {
      void savePersonal('vocabulary', {
        ...record, id: keyword, bookId: chapter.bookId, chapterId: chapter.id, blockId: target.blockId,
        excerpt: target.excerpt, context: target.context?.slice(0, 1000), starred: !record?.starred, updatedAt: Date.now(),
      })
    }}><Bookmark size={17} fill={record?.starred ? 'currentColor' : 'none'} />{record?.starred ? '已收藏词汇' : '收藏词汇'}</button>
  </Modal>
}

function Player({ speech, prefs, visibleBlock, chapter, neuralAvailable, onListen, onClose }: {
  speech: ReturnType<typeof useSpeech>; prefs: Preferences; visibleBlock: string; chapter: Chapter; onClose: () => void
  neuralAvailable: boolean; onListen?: () => void
}) {
  const { state } = speech
  const playing = state.status === 'starting' || state.status === 'playing'
  const speakerLabel = state.status === 'paused' ? '继续朗读' : playing ? '暂停朗读' : '开始朗读'
  const currentId = state.cursor?.blockId ?? visibleBlock
  const index = chapter.blocks.findIndex((block) => block.id === currentId)
  const voices = chapter.blocks.some((block) => block.ja)
  return <section className="audio-player" aria-label="语音播放器" data-speech-state={state.status}>
    <div className="audio-body">
      <div className="audio-status"><Headphones size={19} /><div><strong>语音朗读</strong><span role="status">
        {state.status === 'starting' ? '正在连接语音' : state.status === 'playing' ? '朗读中' : state.status === 'paused' ? '已暂停' : '待播放'}
        {' · '}{Math.max(1, index + 1)} / {chapter.blocks.length} 段
      </span></div></div>
      <div className="audio-transport">
        <IconButton label="上一段" onClick={() => speech.skip(-1, visibleBlock)} disabled={index <= 0}><SkipBack size={18} /></IconButton>
        <IconButton label={speakerLabel} className="primary play-button" onClick={() => speech.toggle(visibleBlock)}>
          {playing ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}
        </IconButton>
        <IconButton label="下一段" onClick={() => speech.skip(1, visibleBlock)} disabled={index >= chapter.blocks.length - 1}><SkipForward size={18} /></IconButton>
        <IconButton label="停止朗读" onClick={speech.stop}><Square size={16} /></IconButton>
      </div>
      <div className="audio-preferences">
        <label><span className="sr-only">朗读语言</span><select value={prefs.speechLanguage} onChange={(event) => {
          speech.stop(); void updatePreferences({ speechLanguage: event.target.value as Language })
        }}><option value="zh">中文语音</option><option value="ja" disabled={!voices}>日语语音</option></select></label>
        <label><span className="sr-only">朗读倍速</span><select value={prefs.rate} onChange={(event) => {
          const rate = +event.target.value
          speech.setRate?.(rate)
          void updatePreferences({ rate })
        }}>
          {[0.65, 0.8, 1, 1.15, 1.3, 1.5, 1.75, 2].map((rate) => <option key={rate} value={rate}>{rate}×</option>)}
        </select></label>
        <label className="audio-follow"><input type="checkbox" checked={prefs.follow} onChange={(event) => void updatePreferences({ follow: event.target.checked })} />跟随</label>
      </div>
      <IconButton className="audio-close" label="关闭播放器" onClick={onClose}><X size={18} /></IconButton>
    </div>
    {state.error && <p className="audio-error" role="status">{state.error}</p>}
    <div className="audio-shortcuts">
      <button type="button" className="audio-restart" onClick={() => speech.start(visibleBlock)}>从当前段落开始</button>
      {onListen && <button type="button" className="audio-restart" onClick={onListen}>仅收听</button>}
      <details className="audio-details">
        <summary>更多播放选项</summary>
        <div className="audio-extras">
          <button type="button" className="button outline" onClick={() => speech.step(-1, visibleBlock)}>上一句</button>
          <button type="button" className="button outline" onClick={() => speech.step(1, visibleBlock)}>下一句</button>
          {neuralAvailable && prefs.speechEngine === 'neural' && <>
            <button type="button" className="button outline" onClick={() => speech.seek(-15, visibleBlock)}>后退 15 秒</button>
            <button type="button" className="button outline" onClick={() => speech.seek(15, visibleBlock)}>前进 15 秒</button>
          </>}
          {neuralAvailable && <label>语音引擎 <select value={prefs.speechEngine ?? 'system'} onChange={(event) => {
            speech.stop(); void updatePreferences({ speechEngine: event.target.value === 'neural' ? 'neural' : 'system' })
          }}><option value="system">系统语音</option><option value="neural">本机神经语音</option></select></label>}
          <label>循环 <select value={prefs.speechLoop ?? 'none'} onChange={(event) =>
            void updatePreferences({ speechLoop: event.target.value as SpeechLoop })}>
            <option value="none">关闭</option><option value="sentence">单句</option><option value="paragraph">单段</option>
          </select></label>
          <label><input type="checkbox" checked={voices && (prefs.speechAlternating ?? false)} disabled={!voices}
            onChange={(event) => void updatePreferences({ speechAlternating: event.target.checked })} />中日交替</label>
        </div>
      </details>
    </div>
  </section>
}

function ChapterReader({ book, chapter, route }: { book: Book; chapter: Chapter; route: ReaderRoute }) {
  const personal = usePersonal()
  const prefs = personal.preferences[0] ?? defaults
  const { audioRevision } = useCapabilities()
  const supportedRevision = window.crypto?.subtle && typeof Audio !== 'undefined' ? audioRevision : null
  const revision = prefs.speechEngine === 'neural' ? supportedRevision : null
  const engine = useMemo(() => revision ? createAudioSpeech(revision) : undefined, [revision])
  const [menu, setMenu] = useState<'contents' | 'settings'>()
  const [playerOpen, setPlayer] = useState(false)
  const [audioEditions, setAudioEditions] = useState<AudioEdition[]>([])
  const [audioLanguage, setAudioLanguage] = useState<Language>()
  const [audioStart, setAudioStart] = useState<number>()
  const edition = audioEditions.find((item) => item.language === audioLanguage)
  const audioPlayer = useRef<AudiobookControls>(null)
  const [audioFocus, setAudioFocus] = useState<{ cue: AudioCue; playing: boolean }>()
  const audioCue = useCallback((cue: AudioCue | undefined, playing: boolean) => {
    setAudioFocus(cue ? { cue, playing } : undefined)
  }, [])
  const [listenOpen, setListen] = useState(false)
  const [figure, setFigure] = useState<Media>()
  const [glossary, setGlossary] = useState<GlossaryTarget>()
  const [selected, setSelected] = useState<Anchor>()
  const [crossBlock, setCrossBlock] = useState(false)
  const [editor, setEditor] = useState<Anchor>()
  const [editorialAnchor, setEditorialAnchor] = useState<Anchor>()
  const [status, setStatus] = useState('')
  const [override, setOverride] = useState<ReadingMode>()
  const headerHidden = useReaderHeader(Boolean(menu || listenOpen || figure || glossary || selected || crossBlock || editor || editorialAnchor))
  const toast = useRef<number | undefined>(undefined)
  const pending = useRef<Position | undefined>(undefined)
  const speech = useSpeech(chapter, engine)

  const annotations = useMemo(() => personal.annotations.filter((entry) => !entry.deleted &&
    entry.anchor.bookId === book.id && entry.anchor.chapterId === chapter.id), [personal.annotations, book.id, chapter.id])
  const positioned = useMemo(() => annotations.flatMap((note) => {
    const target = resolveAnchor(chapter.blocks, note.anchor)
    return target ? [{ note, target }] : []
  }), [annotations, chapter.blocks])
  const openedNote = annotations.find((note) => note.id === route.note)
  const openedFeedback = route.note ? personal.editorial.find((entry) => entry.id === route.note && !entry.deleted &&
    entry.anchor.bookId === book.id && entry.anchor.chapterId === chapter.id) : undefined
  const resolvedNote = positioned.find((entry) => entry.note === openedNote)
  const focused = openedNote ?? openedFeedback
  const feedbackTarget = useMemo(() => openedFeedback && resolveAnchor(chapter.blocks, openedFeedback.anchor), [chapter.blocks, openedFeedback])
  const focusTarget = resolvedNote?.target ?? feedbackTarget
  const positionTarget = focusTarget ? { blockId: focusTarget.blockId,
    fraction: openedNote?.kind === 'bookmark' ? openedNote.anchor.fraction : 0 }
    : route.block ? { blockId: route.block, fraction: route.at ?? 0 } : undefined

  const mode = override ?? focused?.anchor.language ?? route.language ?? prefs.mode
  const language = mode === 'ja' || mode === 'with-zh' ? 'ja' : 'zh'
  const suggestedEdition = audioEditions.find((item) => item.language === language) ?? audioEditions[0]
  const seriesPosition = seriesIndex.byBook.get(book.id)
  const heading = localizedSeriesText(seriesPosition ? book.title : chapter.title, language)
  const chapterTitle = localizedSeriesText(chapter.title, language)
  const title = seriesPosition ? numberedTitle(seriesPosition.current.number, heading.text) : heading.text
  const reading = useReaderPosition(chapter, positionTarget, personal.progress.find((entry) => entry.id === chapterKey(book.id, chapter.id)))
  const chapterIndex = book.chapters.findIndex((entry) => entry.id === chapter.id)
  const chapterSummary = book.chapters[chapterIndex]!
  const previous = book.chapters[chapterIndex - 1]
  const next = book.chapters[chapterIndex + 1]
  const playingBlock = edition ? audioFocus?.cue.block
    : speech.state.status !== 'idle' ? speech.state.cursor?.blockId : undefined
  const currentSpeechBlock = chapter.blocks.find((block) => block.id === (speech.state.cursor?.blockId ?? reading.view.blockId))
  const listeningLanguage = speech.state.cursor?.language ?? prefs.speechLanguage
  const listeningMedia = currentSpeechBlock?.figures[0] ?? book.cover
  const segment = useMemo(() => edition && audioFocus
    ? { ...audioFocus.cue, language: edition.language } : speech.state.segment,
  [edition, audioFocus, speech.state.segment])
  const followingAudio = edition ? audioFocus?.playing : speech.state.status === 'playing'
  useReaderMediaSession(playerOpen, speech, reading.view.blockId, book, chapter, listeningMedia)
  const chapterHasJapanese = chapter.blocks.some((block) => block.ja)
  const trail = route.trail ?? (route.back ? [route.back] : [])
  function trailLink(index: number) {
    const target = readRoute(trail[index]!)
    if (target.name !== 'reader') return { href: '#/library', label: '书库' }
    const entry = bookIndex.get(target.book)?.chapters.find((chapter) => chapter.id === target.chapter)
    return { href: readerLink(target.book, target.chapter, target.block, { at: target.at, trail: trail.slice(0, index) }),
      label: entry?.title.zh ?? target.chapter }
  }

  useEffect(() => {
    const controller = new AbortController()
    void Promise.all((['zh', 'ja'] as const).map((language) =>
      loadAudioEdition(chapter, language, controller.signal).catch(() => undefined)
    )).then((editions) => {
      if (!controller.signal.aborted) setAudioEditions(editions.filter((item) => item !== undefined))
    })
    return () => { controller.abort() }
  }, [chapter])

  function openEdition(language: Language, initialSeconds?: number) {
    speech.stop()
    setPlayer(false)
    setListen(false)
    setAudioFocus(undefined)
    setAudioStart(initialSeconds)
    setAudioLanguage(language)
    if (mode === 'zh' || mode === 'ja' || mode === 'with-zh') {
      pending.current = reading.sample().position
      setOverride(language)
    }
  }

  function closeEdition() {
    setAudioLanguage(undefined)
    setAudioFocus(undefined)
  }

  function locateEdition(target: AudioEdition, block: string, offset: number) {
    if (edition === target) {
      audioPlayer.current?.seekText(block, offset)
      return
    }
    const cue = cueForText(target.cues, block, offset)
    if (cue) openEdition(target.language, cue.from / target.rate)
  }

  function toggleReaderAudio() {
    if (edition) closeEdition()
    else if (playerOpen) { speech.stop(); setPlayer(false); setListen(false) }
    else if (suggestedEdition) openEdition(suggestedEdition.language)
    else setPlayer(true)
  }

  useEffect(() => {
    document.title = title + ' · 书屿'
    return () => { document.title = '书屿 · 个人数字图书馆' }
  }, [title])
  useEffect(() => () => window.clearTimeout(toast.current), [])
  useEffect(() => { setOverride(undefined) }, [route.note, route.language])

  const feedback = (message: string) => {
    window.clearTimeout(toast.current)
    setStatus(message)
    toast.current = window.setTimeout(() => setStatus(''), 4600)
  }

  useLayoutEffect(() => {
    if (pending.current) {
      const target = pending.current
      pending.current = undefined
      reading.move(target)
    }
  }, [mode, prefs.fontSize, prefs.lineHeight, prefs.ruby, reading.move])

  useLayoutEffect(() => {
    if (!focusTarget || !focused || openedNote?.kind === 'bookmark') return
    const root = document.getElementById(focusTarget.blockId)?.querySelector<HTMLElement>(`[data-passage][data-lang="${focused.anchor.language}"]`)
    const range = root && rangeForOffsets(root, focusTarget.start, focusTarget.end)
    const rectangle = range?.getBoundingClientRect()
    if (rectangle?.height) {
      const header = readerHeaderBottom()
      window.scrollBy({ top: rectangle.top - header - 70, behavior: 'instant' })
      reading.sample()
      reading.persist()
    }
  }, [focusTarget?.blockId, focusTarget?.start, focused?.id])

  useEffect(() => {
    if (!playingBlock || !prefs.follow || listenOpen || !followingAudio) return
    const element = document.getElementById(playingBlock)
    const root = segment && element?.querySelector<HTMLElement>(`[data-passage][data-lang="${segment.language}"]`)
    const sentence = root && segment && rangeForOffsets(root, segment.start, segment.end)?.getBoundingClientRect()
    const rect = sentence?.height ? sentence : element?.getBoundingClientRect()
    const header = readerHeaderBottom()
    if (rect && (rect.top > window.innerHeight * 0.62 || rect.bottom < header + 24)) {
      if (sentence?.height) window.scrollBy({ top: rect.top - header - 60, behavior: 'instant' })
      else reading.move({ blockId: playingBlock, fraction: 0 })
    }
  }, [playingBlock, prefs.follow, listenOpen, followingAudio, segment, reading.move])

  useLayoutEffect(() => {
    if (!playingBlock || !segment || !('highlights' in CSS) || typeof Highlight === 'undefined') return
    const root = document.getElementById(playingBlock)?.querySelector<HTMLElement>(`[data-passage][data-lang="${segment.language}"]`)
    const range = root && rangeForOffsets(root, segment.start, segment.end)
    if (range) CSS.highlights.set('library-speech', new Highlight(range))
    return () => { CSS.highlights.delete('library-speech') }
  }, [mode, playingBlock, segment])

  useLayoutEffect(() => {
    if (!('highlights' in CSS) || typeof Highlight === 'undefined') return
    const ranges: Range[] = []
    const focuses: Range[] = []
    for (const { note, target } of positioned) {
      const root = document.getElementById(target.blockId)?.querySelector<HTMLElement>(`[data-passage][data-lang="${note.anchor.language}"]`)
      const range = root && rangeForOffsets(root, target.start, target.end)
      if (range) (note.id === route.note ? focuses : ranges).push(range)
    }
    if (feedbackTarget && openedFeedback) {
      const root = document.getElementById(feedbackTarget.blockId)?.querySelector<HTMLElement>(`[data-passage][data-lang="${openedFeedback.anchor.language}"]`)
      const range = root && rangeForOffsets(root, feedbackTarget.start, feedbackTarget.end)
      if (range) focuses.push(range)
    }
    CSS.highlights.set('library-notes', new Highlight(...ranges))
    CSS.highlights.set('library-focused-note', new Highlight(...focuses))
    return () => { CSS.highlights.delete('library-notes'); CSS.highlights.delete('library-focused-note') }
  }, [positioned, mode, route.note, feedbackTarget, openedFeedback])

  useEffect(() => {
    let frame = 0
    const onSelection = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const selection = document.getSelection()
        if (!selection || selection.isCollapsed || !selection.rangeCount) {
          setSelected(undefined); setCrossBlock(false)
          return
        }
        const range = selection.getRangeAt(0)
        const container = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
        const passage = container?.closest<HTMLElement>('[data-passage]')
        const blockId = passage?.closest<HTMLElement>('[data-semantic]')?.id
        const lang = passage?.dataset.lang as Language | undefined
        const source = chapter.blocks.find((block) => block.id === blockId)
        const text = lang && source?.[lang]
        if (!passage || !blockId || !lang || !text) { setSelected(undefined); setCrossBlock(false); return }
        const offsets = selectionOffsets(passage, range)
        setCrossBlock(!passage.contains(range.endContainer) && cleanText(selection.toString()).length > 0)
        setSelected(offsets && text.text.slice(offsets.start, offsets.end).trim()
          ? makeAnchor(book.id, chapter.id, blockId, lang, text, offsets.start, offsets.end) : undefined)
      })
    }
    document.addEventListener('selectionchange', onSelection)
    return () => { cancelAnimationFrame(frame); document.removeEventListener('selectionchange', onSelection) }
  }, [chapter, book.id])

  const jump = useCallback((id: string) => {
    setMenu(undefined)
    reading.move({ blockId: id, fraction: 0 })
    window.history.replaceState(null, '', readerLink(book.id, chapter.id, id, { back: route.back, trail: route.trail }))
  }, [book.id, chapter.id, route.back, route.trail, reading.move])

  function changeSettings(change: Partial<Preferences>) {
    if ('fontSize' in change || 'lineHeight' in change || 'mode' in change || 'ruby' in change) {
      pending.current = reading.sample().position
    }
    void updatePreferences(change)
  }

  function clearSelection() {
    document.getSelection()?.removeAllRanges()
    setSelected(undefined)
    setCrossBlock(false)
  }

  function add(kind: 'highlight' | 'bookmark', anchor: Anchor) {
    clearSelection()
    const now = Date.now()
    void savePersonal('annotations', {
      id: crypto.randomUUID(), kind, anchor, category: 'note', body: '', createdAt: now, updatedAt: now,
    }).then(() => feedback(kind === 'bookmark' ? '书签已保存' : '高亮已保存'))
  }

  function bookmark() {
    const position = reading.sample().position
    const block = chapter.blocks.find((entry) => entry.id === position.blockId) ?? chapter.blocks[0]!
    const activeLanguage = block[language] ? language : 'zh'
    add('bookmark', makeAnchor(book.id, chapter.id, block.id, activeLanguage, block[activeLanguage]!, 0, 0, position.fraction))
  }

  function openGlossary(target: Element) {
    const term = target.closest<HTMLElement>('[data-term]')?.dataset.term
    const block = chapter.blocks.find((item) => item.id === target.closest<HTMLElement>('[data-semantic]')?.id)
    if (!term || !block?.ja) return false
    const text = cleanText(block.ja.text)
    const index = text.indexOf(term)
    setGlossary({
      term, blockId: block.id, context: block.glossaryContext[term],
      excerpt: index < 0 ? '' : text.slice(Math.max(0, index - 24), index + term.length + 36),
    })
    return true
  }

  function seekFromClick(event: ReactMouse<HTMLElement>, target: Element) {
    if (!edition || !audioPlayer.current) return
    const passage = target.closest<HTMLElement>('[data-passage]')
    if (passage?.dataset.lang !== edition.language) return
    const block = passage.closest<HTMLElement>('[data-semantic]')?.id
    if (!block) return
    const { clientX, clientY } = event
    const position = document.caretPositionFromPoint?.(clientX, clientY)
    let range = document.caretRangeFromPoint?.(clientX, clientY)
    if (position) {
      range = document.createRange()
      range.setStart(position.offsetNode, position.offset)
      range.collapse(true)
    }
    const offsets = range && selectionOffsets(passage, range)
    if (offsets) audioPlayer.current.seekText(block, offsets.start)
  }

  function bodyClick(event: ReactMouse<HTMLElement>) {
    if (!(event.target instanceof Element) || !document.getSelection()?.isCollapsed) return
    if (openGlossary(event.target)) return
    const href = event.target.closest<HTMLAnchorElement>('a')?.getAttribute('href')
    if (!href) { seekFromClick(event, event.target); return }
    if (!href.startsWith('#') || href.startsWith('#/')) return
    const anchor = document.getElementById(href.slice(1))
    if (anchor) {
      event.preventDefault()
      anchor.closest('details')?.setAttribute('open', '')
      anchor.scrollIntoView({ block: 'start' })
    }
  }

  function bodyKey(event: ReactKey<HTMLElement>) {
    if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof Element && openGlossary(event.target)) event.preventDefault()
  }

  function selectionButton(label: string, icon: ReactNode, act: (anchor: Anchor) => void) {
    return <button type="button" className="button subtle" onPointerDown={(event) => event.preventDefault()} onClick={() => {
      if (selected) act(selected)
    }}>{icon}{label}</button>
  }

  const player = playerOpen && <Player speech={speech} prefs={prefs} visibleBlock={reading.view.blockId}
    chapter={chapter} neuralAvailable={Boolean(supportedRevision)} onListen={listenOpen ? undefined : () => setListen(true)}
    onClose={() => { speech.stop(); setPlayer(false); setListen(false) }} />

  const audio = edition && <AudiobookPlayer key={edition.version} edition={edition} playerRef={audioPlayer}
    languages={audioEditions.map((item) => item.language)} rate={prefs.rate} follow={prefs.follow}
    onRate={(rate) => void updatePreferences({ rate })} onFollow={(follow) => void updatePreferences({ follow })}
    initialSeconds={audioStart} onLanguage={openEdition} onCue={audioCue} onClose={closeEdition}
    onLiveSpeech={() => { closeEdition(); setPlayer(true) }} />
  const contentsProps = { book, chapter, mode, activeBlock: reading.view.blockId, onJump: jump, onNavigate: () => setMenu(undefined) }
  return <div className={'reader-page' + (playerOpen || edition ? ' player-open' : '')}>
    <header className="reader-header" data-hidden={headerHidden} aria-hidden={headerHidden} inert={headerHidden}>
      <div className="reader-header-content">
        <div className="reader-breadcrumb">
          <a className="icon-button" href={bookLink(book.id)} aria-label="返回书籍"><ChevronLeft size={22} /></a>
          <a className="reader-book-name" href={bookLink(book.id)}>{book.title.zh}</a>
        </div>
        <div className="reader-controls">
          <IconButton label="章节目录" onClick={() => setMenu('contents')}><List size={21} /></IconButton>
          <label className="select-control reader-languages">
            <span className="sr-only">显示语言</span>
            <select value={mode} onChange={(event) => {
              const value = event.target.value as ReadingMode
              changeSettings({ mode: value })
              setOverride(value)
            }}>{modes.map((entry) => <option key={entry.id} value={entry.id} disabled={entry.id !== 'zh' && !chapterHasJapanese}>{entry.label}</option>)}</select>
            <ChevronDown size={15} />
          </label>
          <IconButton label="阅读设置" onClick={() => setMenu('settings')}><Type size={21} /></IconButton>
          <IconButton label="添加书签" onClick={bookmark}><Bookmark size={20} /></IconButton>
          <IconButton label={edition ? '关闭预生成音轨' : playerOpen ? '收起朗读' : suggestedEdition ? '打开预生成音轨' : '语音朗读'}
            className={playerOpen || edition ? 'active-control' : ''} aria-expanded={Boolean(playerOpen || edition)}
            onClick={toggleReaderAudio}><Headphones size={21} /></IconButton>
          <a className="icon-button reader-notes-link" href={notesLink(book.id)} title="我的标注" aria-label="我的标注"><NotebookPen size={20} /></a>
        </div>
      </div>
      <ProgressBar percent={reading.view.percent} label="本章阅读进度" />
    </header>
    <div className={`reader-shell mode-${mode}`}>
      <aside className="reader-sidebar"><Contents {...contentsProps} />
        <a className="sidebar-notes" href={notesLink(book.id)}><NotebookPen size={17} />我的标注{annotations.length > 0 && <span>{annotations.length}</span>}</a>
      </aside>
      <main id="main" className={'reader-main' + (prefs.ruby ? '' : ' no-ruby')} style={{
        '--reading-size': prefs.fontSize + 'px', '--reading-line': prefs.lineHeight,
      } as CSSProperties}>
        <article className="chapter-article" onClick={bodyClick} onKeyDown={bodyKey}>
          <header className="chapter-heading">
            {seriesPosition && <SeriesContext position={seriesPosition} language={language} />}
            <div>{trail.length ? <a href={trailLink(trail.length - 1).href}>返回原阅读位置</a>
              : <a href={bookLink(book.id)}>{seriesPosition ? '章节目录' : (book.title[language] ?? book.title.zh)}</a>}
              <span>{(!seriesPosition || book.chapters.length > 1) && <>第 {chapterIndex + 1} 章 · </>}{chapterSummary.minutes} 分钟</span>
            </div>
            {trail.length > 1 && <nav className="reading-trail" aria-label="阅读路径">
              {trail.map((step, index) => {
                const target = trailLink(index)
                return <a href={target.href} key={step + index}>{target.label}</a>
              })}
            </nav>}
            <h1 lang={heading.lang}>{title}</h1>
            {suggestedEdition && <button type="button" className="button outline" aria-expanded={Boolean(edition)}
              onClick={() => edition ? closeEdition() : openEdition(suggestedEdition.language)}>
              <Headphones size={17} />{edition ? '收起有声阅读' : '有声阅读 · 预生成音轨'}
            </button>}
            {seriesPosition && book.chapters.length > 1 && chapterTitle.text !== heading.text &&
              <h2 className="series-chapter-title" lang={chapterTitle.lang}>{chapterTitle.text}</h2>}
            {language === 'zh' && <p>{chapter.description}</p>}
            <ul className="tag-list reader-tags" aria-label="本文标签">{book.tags.filter((tag) => tag.parent).map((tag) =>
              <li key={tag.id}>{tag.label}</li>)}</ul>
          </header>
          {openedFeedback && <p className="notice"><a href={editorialLink(book.id)}>给 AI 的批注</a> · {editorialTypes[openedFeedback.category]}</p>}
          {focused && !focusTarget && <p className="notice">该标注仍然保留，原文位置待确认。</p>}
          {chapter.blocks.map((block) => {
            const count = positioned.filter(({ target }) => target.blockId === block.id).length
            const playing = playingBlock === block.id
            const paragraphEdition = edition ?? suggestedEdition
            const hasAudioCue = paragraphEdition?.cues.some((cue) => cue.block === block.id)
            return <section id={block.id} data-semantic="" key={block.id}
              className={`semantic-block${playing ? ' speaking' : ''}`} aria-label={block.zh.heading ?? '引言'}>
              <div className="block-tools">
                {count > 0 && <a href={notesLink(book.id)} className="block-note-count" aria-label={`本段 ${count} 条标注`}><Highlighter size={14} />{count}</a>}
                <IconButton label={hasAudioCue ? '有声定位到此段' : '从此段朗读'} onClick={() => {
                  if (paragraphEdition && hasAudioCue) locateEdition(paragraphEdition, block.id, 0)
                  else { closeEdition(); setPlayer(true); speech.start(block.id) }
                }}><Play size={15} /></IconButton>
              </div>
              <Translation block={block} mode={mode} />
              {block.figures.map((image) => <Figure key={image.id} media={image} lang={language} onOpen={() => setFigure(image)} />)}
              {block.links.length > 0 && <ul className="branch-links">{block.links.map((link) => <li key={`${link.book}/${link.chapter}/${link.block ?? ''}`}>
                <a href={readerLink(link.book, link.chapter, link.block, { trail: [...trail, readerLink(book.id, chapter.id, block.id)] })}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                    event.preventDefault()
                    const position = reading.sample().position
                    reading.persist()
                    const from = readerLink(book.id, chapter.id, block.id, { at: position.blockId === block.id ? position.fraction : 0 })
                    location.hash = readerLink(link.book, link.chapter, link.block, { trail: [...trail, from] })
                  }}>{link.label}</a>
              </li>)}</ul>}
            </section>
          })}
          {!!chapter.backlinks?.length && <details className="references">
            <summary>引用本章的章节</summary>
            <ul>{chapter.backlinks.map((link) => <li key={link.book + '/' + link.chapter + '/' + link.block}>
              <a href={readerLink(link.book, link.chapter, link.block)}>{link.label}</a>
            </li>)}</ul>
          </details>}
          {chapter.sources.length > 0 && <details className="references" open>
            <summary>资料来源 <span>{chapter.sources.length}</span></summary>
            <ol>{chapter.sources.map((source) => <li id={`source-${source.id}`} key={source.id}>
              <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
              <span>{source.publisher}{source.year ? ' · ' + source.year : ''}</span>
            </li>)}</ol>
          </details>}
          {(!seriesPosition || previous || next) && <nav aria-label="相邻章节" className="adjacent-chapters">
            {previous ? <a href={readerLink(book.id, previous.id)}><span>上一章</span><strong>{previous.title.zh}</strong></a>
              : <a href={bookLink(book.id)}><span>返回</span><strong>章节目录</strong></a>}
            {next && <a href={readerLink(book.id, next.id)}><span>下一章</span><strong>{next.title.zh}</strong></a>}
          </nav>}
          {seriesPosition && <SeriesNeighbours position={seriesPosition} language={language}
            readingLanguage={override === undefined ? route.language : undefined} />}
          <button type="button" className="button subtle top-button" onClick={() => window.scrollTo({ top: 0, behavior: 'instant' })}><ArrowUp size={16} />回到章首</button>
        </article>
      </main>
    </div>
    {audio}
    {listenOpen ? <Modal title="仅收听" className="listen-dialog" onClose={() => setListen(false)}>
      {listeningMedia && <img className="listen-art" src={resourceUrl(listeningMedia.src)}
        alt={listeningMedia.alt[listeningLanguage] ?? listeningMedia.alt.zh} />}
      <div className="listen-description">
        <p>{book.title[listeningLanguage] ?? book.title.zh}</p>
        <h3 lang={listeningLanguage}>{currentSpeechBlock?.[listeningLanguage]?.heading ?? chapter.title[listeningLanguage] ?? chapter.title.zh}</h3>
        {listeningMedia && !!currentSpeechBlock?.figures.length && <p>{listeningMedia.caption[listeningLanguage] ?? listeningMedia.caption.zh}</p>}
      </div>
      {player}
    </Modal> : player}
    {selected && !editor && !editorialAnchor && <div className="selection-bar" aria-label="选择操作">
      {selectionButton('高亮', <Highlighter size={16} />, (anchor) => add('highlight', anchor))}
      {selectionButton('笔记', <NotebookPen size={16} />, (anchor) => { setEditor(anchor); clearSelection() })}
      {selectionButton('给 AI 批注', <MessageSquareText size={16} />, (anchor) => { setEditorialAnchor(anchor); clearSelection() })}
      {selectionButton(audioEditions.some((item) => item.language === selected.language
        && item.cues.some((cue) => cue.block === selected.blockId)) ? '有声定位到选区' : '从这里朗读',
      <Headphones size={16} />, (anchor) => {
        const target = audioEditions.find((item) => item.language === anchor.language
          && item.cues.some((cue) => cue.block === anchor.blockId))
        clearSelection()
        if (target) locateEdition(target, anchor.blockId, anchor.start)
        else {
          closeEdition(); setPlayer(true)
          speech.start(anchor.blockId, anchor.language === prefs.speechLanguage ? anchor.start : 0)
        }
      })}
    </div>}
    {crossBlock && <div className="selection-bar" role="status"><TextCursorInput size={17} />请在同一语义区块内选择文字</div>}
    {status && <div className="toast" role="status">{status}</div>}
    {menu === 'contents' && <Modal title="章节目录" onClose={() => setMenu(undefined)}><Contents {...contentsProps} /></Modal>}
    {menu === 'settings' && <Settings prefs={prefs} onChange={changeSettings} onClose={() => setMenu(undefined)} />}
    {editor && <NoteEditor anchor={editor} onClose={() => setEditor(undefined)} onSave={(message) => { setEditor(undefined); feedback(message) }} />}
    {editorialAnchor && <EditorialEditor anchor={editorialAnchor} onClose={() => setEditorialAnchor(undefined)}
      onSave={() => { setEditorialAnchor(undefined); feedback('给 AI 的批注已保存。') }} />}
    {figure && <Modal title="图片详情" className="lightbox" onClose={() => setFigure(undefined)}>
      <img src={resourceUrl(figure.src)} alt={figure.alt[language] ?? figure.alt.zh} />
      <p>{figure.caption[language] ?? figure.caption.zh}</p>
      {figure.sourceUrl ? <a href={figure.sourceUrl} target="_blank" rel="noreferrer">{figure.credit}</a> : <small>{figure.credit}</small>}
    </Modal>}
    {glossary && <Glossary target={glossary} onClose={() => setGlossary(undefined)} chapter={chapter} />}
  </div>
}
