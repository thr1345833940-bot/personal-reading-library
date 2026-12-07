import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Bookmark, ChevronDown, Clock3, Download, Search, SlidersHorizontal, X } from 'lucide-react'
import { BookMeta, Brand, Cover, Empty, IconButton, ProgressBar } from './common'
import { OfflineBook } from './OfflineBook'
import { SeriesContext } from './Series'
import type { Book } from '../lib/content-types'
import { searchLibrary } from '../lib/offline'
import type { LibrarySearchResult } from '../lib/offline'
import { bookIndex, bookMatches, catalog, resourceUrl, searchExcerpt, seriesIndex } from '../lib/resources'
import { bookProgress, updateBookState } from '../lib/personal'
import { bookLink, libraryLink, notesLink, readerLink, seriesLink } from '../lib/routes'
import type { Route } from '../lib/routes'
import { normalizeSearch } from '../lib/text'
import { usePersonal } from '../lib/use-personal'
import { numberedTitle } from '../lib/series'

export type LibraryRoute = Extract<Route, { name: 'library' }>

const usedTags = new Set(catalog.books.flatMap((book) => book.tags.map((tag) => tag.id)))
const tags = catalog.tags.filter((tag) => usedTags.has(tag.id)).sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'))
const rootTags = tags.filter((tag) => !tag.parent)
const series = [...new Set([...seriesIndex.byId.keys(), ...catalog.books.flatMap((book) => book.series ?? [])])]
const ordered = [...catalog.books].sort((a, b) => (b.latestPublished ?? b.published).localeCompare(a.latestPublished ?? a.published))
const featured = ordered.find((book) => book.featured) ?? ordered[0]
const totalChapters = catalog.books.reduce((sum, book) => sum + book.chapters.length, 0)
const statusText = { auto: '自动', unread: '未读', later: '想读', reading: '阅读中', finished: '已读完' }

export function MainHeader({ route }: { route: Route }) {
  const active = route.name === 'library' ? route.view : route.name
  const query = route.name === 'library' ? route.query : ''
  const [draft, setDraft] = useState(query)
  const [showSearch, setShowSearch] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { setDraft(query); setShowSearch(Boolean(query)) }, [query])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setShowSearch(true)
        requestAnimationFrame(() => input.current?.focus())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return <header className="main-header">
    <div className="header-content">
      <Brand />
      <nav aria-label="书库导航" className="main-nav">
        <a href={libraryLink()} aria-current={active === 'all' || active === 'book' || active === 'series' ? 'page' : undefined}>书库</a>
        <a href={libraryLink('recent')} aria-current={active === 'recent' ? 'page' : undefined}>最近阅读</a>
        <a href={libraryLink('saved')} aria-current={active === 'saved' ? 'page' : undefined}>收藏</a>
        <a href={notesLink()} aria-current={active === 'notes' ? 'page' : undefined}>我的标注</a>
      </nav>
      <IconButton label={showSearch ? '收起搜索' : '展开搜索'} className="mobile-search"
        aria-expanded={showSearch} onClick={() => {
          setShowSearch(!showSearch)
          if (!showSearch) requestAnimationFrame(() => input.current?.focus())
        }}>{showSearch ? <X size={20} /> : <Search size={20} />}</IconButton>
      <form className={'search-form' + (showSearch ? ' visible' : '')} onSubmit={(event) => {
        event.preventDefault()
        window.location.hash = libraryLink('all', draft)
        input.current?.blur()
      }}>
        <button className="search-icon" aria-label="提交搜索"><Search size={17} /></button>
        <input type="search" value={draft} onChange={(event) => setDraft(event.target.value)}
          ref={input} aria-label="搜索书籍与正文" placeholder="搜索书籍与正文" />
        <kbd>{/Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>
      </form>
    </div>
  </header>
}

export function BookCard({ book }: { book: Book }) {
  const data = usePersonal()
  const progress = bookProgress(data, book)
  const collection = seriesIndex.byBook.get(book.id)?.series
  return <article className="book-card">
    <div className="book-card-cover">
      <a href={bookLink(book.id)} aria-label={`查看《${book.title.zh}》目录`}><Cover media={book.cover} title={book.title.zh} /></a>
      <IconButton label={progress.favorite ? `取消收藏《${book.title.zh}》` : `收藏《${book.title.zh}》`}
        className="favorite-button" aria-pressed={progress.favorite}
        onClick={() => void updateBookState(book.id, { favorite: !progress.favorite })}>
        <Bookmark size={18} fill={progress.favorite ? 'currentColor' : 'none'} />
      </IconButton>
    </div>
    <div className="book-card-body">
      <div className="card-meta"><RootTagLabels book={book} /><span>{book.chapters.length} 篇</span></div>
      <h3><a href={bookLink(book.id)}>{book.title.zh}</a></h3>
      {book.title.ja && <p className="jp-title" lang="ja">{book.title.ja}</p>}
      {collection && <a className="card-series-link" href={seriesLink(collection.id)}>{collection.title.zh}</a>}
      <BookMeta book={book} />
      <p className="book-description">{book.description.zh}</p>
      <ul className="tag-list card-tags" aria-label="书籍标签">{book.tags.filter((tag) => tag.parent).map((tag) =>
        <li key={tag.id}>{tag.label}</li>)}</ul>
      {progress.latest && <div className="card-progress">
        <ProgressBar percent={progress.percent} />
        <a href={readerLink(book.id, progress.latest.chapterId)}>继续阅读 {Math.round(progress.percent * 100)}%</a>
      </div>}
      {!progress.latest && progress.status !== 'unread' && <p className="card-status">{statusText[progress.status]}</p>}
    </div>
  </article>
}

function RootTagLabels({ book }: { book: Book }) {
  return book.tags.filter((tag) => !tag.parent).map((tag) => <span className="category" key={tag.id}>{tag.label}</span>)
}

function Featured({ book }: { book: Book }) {
  const data = usePersonal()
  const { latest } = bookProgress(data, book)
  return <section className="featured" aria-label="馆藏推荐">
    <div className="featured-copy">
      <p className="featured-label"><span /> 馆藏推荐 <span className="small-dot">·</span> {book.tags.filter((tag) => !tag.parent).map((tag) => tag.label).join(' / ')}</p>
      <h2>{book.title.zh}</h2>
      {book.title.ja && <p className="featured-ja" lang="ja">{book.title.ja}</p>}
      <p className="featured-description">{book.description.zh}</p>
      <div className="featured-actions">
        <a className="button primary" href={readerLink(book.id, latest?.chapterId ?? book.chapters[0]!.id)}>
          <BookOpen size={18} />{latest ? '继续阅读' : '开始阅读'}
        </a>
        <a className="button subtle" href={bookLink(book.id)}>查看目录</a>
      </div>
    </div>
    <a className="featured-image" href={bookLink(book.id)} aria-label={`查看《${book.title.zh}》目录`}>
      <Cover media={book.cover} title={book.title.zh} large eager />
    </a>
  </section>
}

export function Library({ route }: { route: LibraryRoute }) {
  const personal = usePersonal()
  const [rootTag, setRootTag] = useState('')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [selectedSeries, setSeries] = useState('')
  const selectedDirectory = seriesIndex.byId.get(selectedSeries)
  const [sort, setSort] = useState(route.view === 'recent' ? 'recent' : 'published')
  const [status, setStatus] = useState('')
  const [more, setMore] = useState(false)
  const childTags = tags.filter((tag) => tag.parent && (!rootTag || tag.parent === rootTag))
  const terms = useMemo(() => normalizeSearch(route.query).split(' ').filter(Boolean), [route.query])
  const [matches, setMatches] = useState<LibrarySearchResult & { query: string; error?: string }>({ query: '', results: [] })
  useEffect(() => {
    if (!terms.length) return
    let attempt = 0
    const search = () => {
      const current = ++attempt
      setMatches({ query: '', results: [] })
      void searchLibrary(terms).then(
        (result) => { if (current === attempt) setMatches({ query: route.query, ...result }) },
        (error: Error) => { if (current === attempt) setMatches({ query: route.query, results: [], error: error.message }) },
      )
    }
    window.addEventListener('offline', search)
    window.addEventListener('online', search)
    search()
    return () => {
      attempt++
      window.removeEventListener('offline', search)
      window.removeEventListener('online', search)
    }
  }, [terms, route.query])
  const offlineBooks = matches.query === route.query ? matches.offlineBooks : undefined

  const inView = (book: Book) => {
    const info = bookProgress(personal, book)
    return (!offlineBooks || offlineBooks.has(book.id))
      && (route.view !== 'saved' || info.favorite) && (route.view !== 'recent' || info.latest)
      && (!rootTag || book.tags.some((tag) => tag.id === rootTag))
      && (!selectedTags.length || book.tags.some((tag) => selectedTags.includes(tag.id)))
      && (!selectedSeries || book.series === selectedSeries) && (!status || info.status === status)
  }
  const filtered = ordered.filter((book) => inView(book) && (!terms.length || bookMatches(book, terms)))
  if (sort === 'title') filtered.sort((a, b) => a.title.zh.localeCompare(b.title.zh, 'zh-CN'))
  if (sort === 'recent') filtered.sort((a, b) =>
    (bookProgress(personal, b).latest?.updatedAt ?? 0) - (bookProgress(personal, a).latest?.updatedAt ?? 0))
  const results = matches.query === route.query ? matches.results.filter((passage) => {
    const book = bookIndex.get(passage.book)
    return book && inView(book)
  }) : []

  const centerTitle = route.query ? '搜索结果' : route.view === 'saved' ? '我的收藏' : route.view === 'recent' ? '最近阅读' : '我的书库'
  return <main id="main" className="library-page container">
    <div className="page-heading">
      <div><h1>{centerTitle}</h1>
        <p>{route.query ? `“${route.query}”` : route.view === 'all' ? `${catalog.books.length} 本书 · ${totalChapters} 篇专题` : `${filtered.length} 本书`}</p>
      </div>
    </div>
    {route.view === 'all' && !terms.length && featured && <Featured book={featured} />}
    <section className="collection">
      <div className="collection-heading">
        <h2>{terms.length ? '书籍' : route.view === 'all' ? '全部馆藏' : route.view === 'recent' ? '阅读记录' : '已收藏书籍'}</h2>
        <div className="collection-controls">
          <button type="button" className="button subtle filter-button" aria-expanded={more} onClick={() => setMore(!more)}>
            <SlidersHorizontal size={16} />筛选{(selectedSeries || status) && <span className="small-dot">●</span>}
          </button>
          <label className="select-control sort-select">
            <span className="sr-only">书籍排序</span>
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="published">最近上架</option><option value="recent">最近阅读</option><option value="title">书名排序</option>
            </select><ChevronDown size={16} />
          </label>
        </div>
      </div>
      <div className="category-tabs" role="group" aria-label="一级标签">
        {[{ id: '', label: '全部' }, ...rootTags].map(({ id, label }) => <button type="button" key={id}
          onClick={() => { if (id !== rootTag) { setRootTag(id); setSelectedTags([]) } }} aria-pressed={rootTag === id}>{label}</button>)}
      </div>
      {childTags.length > 0 && <div className="tag-filters">
        <div className="tag-filter-heading"><span id="secondary-tag-label">二级标签</span>
          <span id="secondary-tag-hint">可多选 · 匹配任一标签</span>
        </div>
        <div className="tag-chips" role="group" aria-labelledby="secondary-tag-label" aria-describedby="secondary-tag-hint">
          <button type="button" onClick={() => setSelectedTags([])} aria-pressed={!selectedTags.length}>全部主题</button>
          {childTags.map(({ id, label }) => <button type="button" key={id} aria-pressed={selectedTags.includes(id)}
            onClick={() => setSelectedTags((previous) => previous.includes(id) ? previous.filter((tag) => tag !== id) : [...previous, id])}>
            {selectedTags.includes(id) && <span aria-hidden="true">✓</span>}{label}
          </button>)}
        </div>
        <p className="tag-filter-result" role="status">{selectedTags.length > 0 && <>已选 {selectedTags.length} 个标签 · </>}{filtered.length} 本书</p>
      </div>}
      {more && <div className="filter-panel">
        <label><span id="library-series-label">系列</span>
          <select aria-labelledby="library-series-label" value={selectedSeries} onChange={(event) => setSeries(event.target.value)}>
            <option value="">全部系列与独立专题</option>{series.map((value) => <option key={value} value={value}>
              {seriesIndex.byId.get(value)?.title.zh ?? value}
            </option>)}
          </select>
        </label>
        {selectedDirectory && <a href={seriesLink(selectedDirectory.id)}>查看系列目录</a>}
        <label>状态 <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">全部状态</option>{(['unread', 'later', 'reading', 'finished'] as const).map((value) =>
            <option key={value} value={value}>{statusText[value]}</option>)}
        </select></label>
      </div>}
      {filtered.length ? <div className="book-grid">{filtered.map((book) => <BookCard book={book} key={book.id} />)}</div>
        : <Empty title={route.view === 'recent' && !rootTag ? '还没有阅读记录' : route.view === 'saved' && !rootTag ? '还没有收藏' : '没有匹配的书籍'}>
          {route.view === 'recent' ? '开始读一本书后，可从这里继续。' : route.view === 'saved' ? '点击封面上的书签图标收藏书籍。' : undefined}
        </Empty>}
    </section>
    {terms.length > 0 && <section className="search-results">
      <h2>正文</h2>
      {offlineBooks && <p role="status">{offlineBooks.size ? '离线搜索 · 仅搜索本机已保存的书籍' : '本机还没有已保存的离线书籍。'}</p>}
      {matches.query !== route.query ? <p role="status">正在查找正文…</p> : matches.error ? <p role="alert">{matches.error}</p>
        : results.length ? <ul className="result-list">{results.map((entry) => <li key={[entry.book, entry.chapter, entry.block, entry.language].join('/')}>
          <a href={readerLink(entry.book, entry.chapter, entry.block, { language: entry.language })}><strong lang={entry.language}>{entry.heading}</strong>
            <span>{bookIndex.get(entry.book)?.title.zh} · {entry.language === 'ja' ? '日本語' : '中文'}</span>
            <p lang={entry.language}>{searchExcerpt(entry.text, terms)}</p>
          </a>
        </li>)}</ul> : <p>没有匹配的正文。</p>}
    </section>}
  </main>
}

export function BookOverview({ book }: { book: Book }) {
  const personal = usePersonal()
  const progress = bookProgress(personal, book)
  const position = seriesIndex.byBook.get(book.id)
  const topics = book.tags.filter((tag) => tag.parent)
  const start = progress.latest && book.chapters.some((chapter) => chapter.id === progress.latest?.chapterId)
    ? progress.latest.chapterId : book.chapters[0]!.id
  return <main id="main" className="book-page container">
    <div className="breadcrumb"><a href={libraryLink()}>书库</a><span> / </span>{book.title.zh}</div>
    <section className="book-intro">
      <div className="book-intro-image"><Cover media={book.cover} title={book.title.zh} large eager /></div>
      <div className="book-intro-text">
        <div className="card-meta"><RootTagLabels book={book} />{!position && book.series && <span>{book.series}</span>}</div>
        {position && <SeriesContext position={position} />}
        <h1>{position ? numberedTitle(position.current.number, book.title.zh) : book.title.zh}</h1>
        {book.title.ja && <p className="featured-ja" lang="ja">{book.title.ja}</p>}
        <BookMeta book={book} />
        <p>{book.description.zh}</p>
        {topics.length > 0 && <ul className="tag-list" role="list" aria-label="书籍标签">{topics.map((tag) => <li key={tag.id}>{tag.label}</li>)}</ul>}
        <div className="featured-actions">
          <a className="button primary" href={readerLink(book.id, start)}><BookOpen size={18} />{progress.latest ? '继续阅读' : '开始阅读'}</a>
          <button type="button" className="button outline" aria-pressed={progress.favorite}
            onClick={() => void updateBookState(book.id, { favorite: !progress.favorite })}>
            <Bookmark size={17} fill={progress.favorite ? 'currentColor' : 'none'} />{progress.favorite ? '已收藏' : '收藏'}
          </button>
        </div>
        <div className="book-state">
          <label>阅读状态 <select value={progress.state?.status ?? 'auto'} onChange={(event) =>
            void updateBookState(book.id, { status: event.target.value as 'auto' | 'later' | 'reading' | 'finished' })}>
            <option value="auto">自动 · {statusText[progress.status]}</option>
            <option value="later">想读</option><option value="reading">阅读中</option><option value="finished">已读完</option>
          </select></label>
          {progress.latest && <span>{Math.round(progress.percent * 100)}%</span>}
        </div>
        {progress.latest && <ProgressBar percent={progress.percent} />}
        {book.epubs && <nav className="book-epubs" aria-label="下载 EPUB">
          <a className="button outline" download href={resourceUrl(book.epubs.zh)}><Download size={16} />中文 EPUB</a>
          {book.epubs.ja && <a className="button outline" download href={resourceUrl(book.epubs.ja)}><Download size={16} />日文 EPUB</a>}
        </nav>}
        <OfflineBook key={book.id} book={book} />
      </div>
    </section>
    <section className="book-chapters">
      <div className="collection-heading"><h2>章节目录</h2><p>{book.chapters.length} 篇专题</p></div>
      <ol>{book.chapters.map((chapter, i) => <li key={chapter.id}>
        <a href={readerLink(book.id, chapter.id)}>
          <span className="chapter-number">{i + 1}</span>
          <span><strong>{chapter.title.zh}</strong><span className="chapter-desc">{chapter.description}</span></span>
          <span className="chapter-meta"><Clock3 size={15} /> {chapter.minutes} 分钟{chapter.hasJapanese && <span>中 / 日</span>}</span>
        </a>
      </li>)}</ol>
    </section>
  </main>
}
