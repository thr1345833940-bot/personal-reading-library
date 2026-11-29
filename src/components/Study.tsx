import { useEffect, useMemo, useState } from 'react'
import { BookOpen, Bookmark } from 'lucide-react'
import type { GlossaryEntry } from '../lib/content-types'
import { newest, savePersonal } from '../lib/personal'
import type { Vocabulary } from '../lib/personal'
import { bookIndex, loadGlossary } from '../lib/resources'
import { libraryLink, readerLink } from '../lib/routes'
import { normalizeGlossarySearch } from '../lib/text'
import { usePersonal } from '../lib/use-personal'
import { Empty, GlossaryDefinition } from './common'

const intervals = [1, 3, 7, 14, 30]
const day = 86_400_000
type View = 'dictionary' | 'starred' | 'all' | 'review'

export function Study() {
  const { vocabulary } = usePersonal()
  const [dictionary, setDictionary] = useState<GlossaryEntry[]>()
  const [dictionaryError, setDictionaryError] = useState(false)
  const [view, setView] = useState<View>('starred')
  const [query, setQuery] = useState('')
  const [revealed, setRevealed] = useState<string>()
  const [feedback, setFeedback] = useState('')
  useEffect(() => { void loadGlossary().then(setDictionary).catch(() => setDictionaryError(true)) }, [])
  const byTerm = useMemo(() => new Map(dictionary?.map((entry) => [entry.term, entry])), [dictionary])
  const records = useMemo(() => new Map(vocabulary.map((entry) => [entry.id, entry])), [vocabulary])
  const now = Date.now()
  const ordered = newest(vocabulary)
  const due = ordered.filter((entry) => entry.starred && (entry.dueAt ?? 0) <= now)
  const entries = view === 'dictionary' ? dictionary?.map((entry) => entry.term) ?? []
    : (view === 'review' ? due.slice(0, 1) : view === 'starred' ? ordered.filter((item) => item.starred) : ordered).map((item) => item.id)
  const tokens = normalizeGlossarySearch(query).split(' ').filter(Boolean)
  const terms = entries.filter((term) => {
    const definition = byTerm.get(term)
    const content = normalizeGlossarySearch([term, ...(definition?.aliases ?? []), definition?.origin?.word,
      definition?.origin?.language, definition?.meaning, definition?.note, records.get(term)?.context].filter(Boolean).join(' '))
    return tokens.every((token) => content.includes(token))
  })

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
      <label>词汇 <select value={view} onChange={(event) => { setView(event.target.value as View); setQuery(''); setRevealed(undefined); setFeedback('') }}>
        <option value="starred">已收藏</option><option value="all">查词历史</option><option value="review">开始复习</option>
        <option value="dictionary">本地词典</option>
      </select></label>
      {view !== 'review' && <label>搜索词汇 <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
    </div>
    {feedback && <p className="notice" role="status">{feedback}</p>}
    {view === 'dictionary' && !dictionary ? <p role={dictionaryError ? 'alert' : 'status'}>{dictionaryError ? '词库暂时无法载入。' : '正在加载词库…'}</p>
      : !terms.length ? <Empty title={view === 'review' ? '待复习词汇已完成' : '还没有匹配的词汇'}>
        {view === 'dictionary' ? '可以尝试假名、中文释义或词源拼写。' : '在正文或本地词典收藏词条后，可在这里复习。'}
      </Empty> : <ol className="notes-list study-terms">{terms.map((term) => {
      const entry = byTerm.get(term)
      const record = records.get(term)
      const shown = view !== 'review' || revealed === term
      const origin = record?.bookId && record.chapterId && bookIndex.get(record.bookId)?.chapters.some((chapter) => chapter.id === record.chapterId)
        ? readerLink(record.bookId, record.chapterId, record.blockId, { language: 'ja' }) : undefined
      return <li className="note-card" key={term}>
        <h2 lang="ja">{term}</h2>
        {shown && <GlossaryDefinition entry={entry} context={record?.context} excerpt={record?.excerpt} />}
        <div className="note-actions">
          {view === 'review' && record ? shown ? <>
            <button type="button" className="button outline" onClick={() => schedule(record, false)}>再练一次</button>
            <button type="button" className="button primary" onClick={() => schedule(record, true)}>记住了</button>
          </> : <button type="button" className="button outline" onClick={() => setRevealed(term)}>显示释义</button> : <>
            <button type="button" className="button subtle" aria-pressed={Boolean(record?.starred)}
              onClick={() => void savePersonal('vocabulary', { ...record, id: term, starred: !record?.starred, updatedAt: Date.now() })}>
              <Bookmark size={16} />{record?.starred ? '取消收藏' : '收藏词汇'}
            </button>
            {origin && <a href={origin}><BookOpen size={16} /> 查看日语原文</a>}
            {entry && <a href={libraryLink('all', term)}>查看书内用例</a>}
          </>}
        </div>
      </li>
    })}</ol>}
  </main>
}
