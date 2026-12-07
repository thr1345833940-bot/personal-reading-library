import { List } from 'lucide-react'
import type { Language } from '../lib/content-types'
import { libraryLink, readerLink, seriesLink } from '../lib/routes'
import { localizedSeriesText } from '../lib/series'
import type { SeriesDirectory, SeriesPosition } from '../lib/series'
import { usePersonal } from '../lib/use-personal'
import { BookMeta, Empty } from './common'

export function SeriesContext({ position, language }: { position: SeriesPosition; language?: Language }) {
  const { series } = position
  const title = localizedSeriesText(series.title, language ?? 'zh')
  return <div className="series-context">
    <a href={seriesLink(series.id, language)} aria-label={'系列目录 ' + title.text}>
      <List size={16} aria-hidden="true" /><span lang={title.lang}>{title.text}</span>
    </a>
    <span>已上架 {series.published} / {series.total} 篇{language === 'ja' && title.lang === 'zh' && ' · 中文'}</span>
  </div>
}

export function SeriesNeighbours({ position, language, readingLanguage }: {
  position: SeriesPosition
  language: Language
  readingLanguage?: Language
}) {
  const { previous, next } = position
  if (!previous && !next) return null
  const link = (entry: SeriesPosition['current'], label: string) => {
    const title = localizedSeriesText(entry.book.title, language)
    return <a href={readerLink(entry.book.id, entry.book.chapters[0]!.id, undefined, { language: readingLanguage })}>
      <span>{label} · 第 {entry.number} 篇</span><strong lang={title.lang}>{title.text}</strong>
    </a>
  }
  return <nav className="adjacent-chapters series-neighbours" aria-label="系列篇目导航">
    {previous && link(previous, '上一篇')}
    {next && link(next, '下一篇')}
  </nav>
}

export function SeriesOverview({ series, language: requestedLanguage }: {
  series: SeriesDirectory
  language?: Language
}) {
  const mode = usePersonal().preferences[0]?.mode
  const language = requestedLanguage ?? (mode === 'ja' || mode === 'with-zh' ? 'ja' : 'zh')
  const title = localizedSeriesText(series.title, language)
  const description = localizedSeriesText(series.description, language)
  const texts = [series.title, series.description, ...series.entries.flatMap((entry) =>
    'book' in entry ? [entry.book.title] : [entry.planned.title, entry.planned.description])]
  const hasJapanese = texts.some((text) => text?.ja)
  const showsChinese = language === 'ja' && texts.some((text) => text && !text.ja)

  return <main id="main" className="series-page container">
    <div className="breadcrumb"><a href={libraryLink()}>书库</a><span> / </span>系列目录</div>
    <header className="page-heading series-heading">
      <h1 lang={title.lang}>{title.text}</h1>
      <p lang={description.lang}>{description.text}</p>
      <div className="series-summary">
        <span>已上架 {series.published} / {series.total} 篇</span>
        {hasJapanese && <nav aria-label="系列目录语言">
          <a href={seriesLink(series.id, 'zh')} aria-current={language === 'zh' ? 'page' : undefined}>中文</a>
          <a href={seriesLink(series.id, 'ja')} aria-current={language === 'ja' ? 'page' : undefined} lang="ja">日本語</a>
        </nav>}
      </div>
      {showsChinese && <p className="series-language-note">未提供日文的标题或简介以中文显示。</p>}
    </header>
    {series.entries.length === 0 ? <Empty title="暂无篇目" /> : <ol className="series-entries" role="list" aria-label="系列篇目">
      {series.entries.map((entry) => {
        const readable = 'book' in entry
        const entryTitle = localizedSeriesText(readable ? entry.book.title : entry.planned.title, language)
        const plannedDescription = !readable && entry.planned.description && localizedSeriesText(entry.planned.description, language)
        const content = <>
          <span className="series-entry-number">第 {entry.number} 篇</span>
          <span className="series-entry-copy">
            <strong lang={entryTitle.lang}>{entryTitle.text}</strong>
            {readable && <BookMeta book={entry.book} />}
            {plannedDescription && <span lang={plannedDescription.lang}>{plannedDescription.text}</span>}
          </span>
          <span className="series-entry-status">{readable
            ? (entry.book.chapters.some((chapter) => chapter.hasJapanese) ? '含日文' : '中文')
            : '计划中'}</span>
        </>
        return <li key={entry.id}>
          {readable ? <a className="series-entry" href={readerLink(entry.book.id, entry.book.chapters[0]!.id, undefined,
            { language: requestedLanguage })}>{content}</a>
            : <div className="series-entry">{content}</div>}
        </li>
      })}
    </ol>}
  </main>
}
