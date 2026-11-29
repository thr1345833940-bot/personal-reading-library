import { useEffect, useMemo, useState } from 'react'
import { BookOpen, Bookmark } from 'lucide-react'
import type { GlossaryEntry } from '../lib/content-types'
import { newest, savePersonal } from '../lib/personal'
import type { Vocabulary } from '../lib/personal'
import { bookIndex, loadGlossary } from '../lib/resources'
import { readerLink } from '../lib/routes'
import { usePersonal } from '../lib/use-personal'
import { Empty } from './common'

const intervals = [1, 3, 7, 14, 30]
const day = 86_400_000

export function Study() {
  const { vocabulary } = usePersonal()
  const [dictionary, setDictionary] = useState<GlossaryEntry[]>([])
  const [view, setView] = useState('starred')
  const [query, setQuery] = useState('')
  const [revealed, setRevealed] = useState<string>()
  const [feedback, setFeedback] = useState('')
  useEffect(() => { void loadGlossary().then(setDictionary).catch(() => {}) }, [])
  const byTerm = useMemo(() => new Map(dictionary.map((entry) => [entry.term, entry])), [dictionary])
  const now = Date.now()
  const ordered = newest(vocabulary)
  const due = ordered.filter((entry) => entry.starred && (entry.dueAt ?? 0) <= now)
  const terms = (view === 'review' ? due.slice(0, 1) : view === 'starred' ? ordered.filter((item) => item.starred) : ordered)
    .filter((item) => !query.trim() || [item.id, byTerm.get(item.id)?.meaning, item.context].some((text) => text?.toLowerCase().includes(query.trim().toLowerCase())))

  function schedule(entry: Vocabulary, remembered: boolean) {
    const timestamp = Date.now()
    const index = intervals.findIndex((days) => days > (entry.intervalDays ?? 0))
    const intervalDays = remembered ? intervals[index < 0 ? intervals.length - 1 : index]! : 0
    void savePersonal('vocabulary', { ...entry, intervalDays, dueAt: timestamp + (intervalDays ? intervalDays * day : 600_000), updatedAt: timestamp })
    setRevealed(undefined)
    setFeedback(remembered ? `${entry.id} · ${intervalDays} 天后复习` : `${entry.id} · 10 分钟后复习`)
  }

  return <main id="main" className="notes-page container">
    <div className="page-heading">
      <div><h1>词汇复习</h1><p>{ordered.filter((entry) => entry.starred).length} 个收藏 · {due.length} 个待复习</p></div>
      <a href="#/notes" className="button outline">我的标注</a>
    </div>
    <div className="filter-panel">
      <label>词汇 <select value={view} onChange={(event) => { setView(event.target.value); setQuery(''); setRevealed(undefined) }}>
        <option value="starred">已收藏</option><option value="all">查词历史</option><option value="review">开始复习</option>
      </select></label>
      {view !== 'review' && <label>搜索词汇 <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
    </div>
    {feedback && <p className="notice" role="status">{feedback}</p>}
    {!terms.length ? <Empty title={view === 'review' ? '待复习词汇已完成' : '还没有匹配的词汇'}>
      阅读日文时查词并收藏，可在这里复习。
    </Empty> : <ol className="notes-list study-terms">{terms.map((term) => {
      const entry = byTerm.get(term.id)
      const shown = view !== 'review' || revealed === term.id
      return <li className="note-card" key={term.id}>
        <h2 lang="ja">{term.id}</h2>
        {shown && <>
          <dl className="glossary-details">
            <dt>词源</dt><dd>{entry?.origin ? entry.origin.language + ' · ' + entry.origin.word : '词源未确认'}</dd>
            <dt>中文含义</dt><dd>{entry?.meaning ?? '本地词库暂无释义。'}</dd>
            {term.context && <><dt>本段含义</dt><dd>{term.context}</dd></>}
          </dl>
          {term.excerpt && <blockquote lang="ja">{term.excerpt}</blockquote>}
          {entry?.sources.map((source) => <p className="glossary-source" key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a></p>)}
        </>}
        <div className="note-actions">
          {view === 'review' ? shown ? <>
            <button type="button" className="button outline" onClick={() => schedule(term, false)}>再练一次</button>
            <button type="button" className="button primary" onClick={() => schedule(term, true)}>记住了</button>
          </> : <button type="button" className="button outline" onClick={() => setRevealed(term.id)}>显示释义</button> : <>
            <button type="button" className="button subtle" aria-pressed={term.starred}
              onClick={() => void savePersonal('vocabulary', { ...term, starred: !term.starred, updatedAt: Date.now() })}>
              <Bookmark size={16} />{term.starred ? '取消收藏' : '收藏词汇'}
            </button>
            {bookIndex.get(term.bookId)?.chapters.some((chapter) => chapter.id === term.chapterId) &&
              <a href={readerLink(term.bookId, term.chapterId, term.blockId, { language: 'ja' })}><BookOpen size={16} /> 查看日语原文</a>}
          </>}
        </div>
      </li>
    })}</ol>}
  </main>
}
