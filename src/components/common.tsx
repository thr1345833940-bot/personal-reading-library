import { useEffect, useId, useRef } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { BookOpen, X } from 'lucide-react'
import { resourceUrl } from '../lib/resources'
import type { Book, GlossaryEntry, Language, Media } from '../lib/content-types'

export function Brand() {
  return <a className="brand" href="#/library" aria-label="书屿书库">
    <span className="brand-icon"><BookOpen size={21} strokeWidth={1.8} /></span>
    <span>书屿</span>
  </a>
}

export function IconButton({ label, children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string
  children: ReactNode
}) {
  return <button type="button" className={'icon-button ' + className} title={label} aria-label={label} {...props}>
    {children}
  </button>
}

export function Cover({ media, title, large, eager }: { media?: Media; title: string; large?: boolean; eager?: boolean }) {
  if (!media) return <div className="cover-image cover-typographic" aria-hidden="true">
    <BookOpen size={30} strokeWidth={1.5} /><span>{title}</span>
  </div>
  return <img
    className="cover-image"
    src={resourceUrl(large ? media.src : media.small)}
    srcSet={large ? `${resourceUrl(media.small)} 540w, ${resourceUrl(media.src)} ${media.width}w` : undefined}
    sizes={large ? '(max-width: 720px) 92vw, 660px' : undefined}
    style={{ objectPosition: media.position }}
    width={media.width}
    height={media.height}
    loading={eager ? 'eager' : 'lazy'}
    alt={media.alt.zh}
  />
}

export function BookMeta({ book }: { book: Book }) {
  const characters = book.chapters.reduce((sum, chapter) => sum + chapter.characters, 0)
  return <span className="book-meta" lang="zh">
    <span title="中文正文的非空白字符数，含标点，不含日文译文、脚注及图注">中文正文 {characters.toLocaleString('zh-CN')} 字</span>
    <span>最近发布 <time dateTime={book.latestPublished ?? book.published}>{book.latestPublished ?? book.published}</time></span>
  </span>
}

export function ProgressBar({ percent, label = '阅读进度' }: { percent: number; label?: string }) {
  return <span className="progress-bar" role="progressbar" aria-label={label}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent * 100)}>
    <span style={{ width: `${percent * 100}%` }} />
  </span>
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><BookOpen size={25} /><h2>{title}</h2>{children && <p>{children}</p>}</div>
}

export function GlossaryDefinition({ entry, context, excerpt }: { entry?: GlossaryEntry; context?: string; excerpt?: string }) {
  return <>
    <dl className="glossary-details">
      <dt>词源</dt><dd>{entry?.origin ? entry.origin.language + ' · ' + entry.origin.word : '词源未确认'}</dd>
      <dt>中文含义</dt><dd>{entry?.meaning ?? '本地词库暂无释义。'}</dd>
      {!!entry?.aliases?.length && <><dt>其他写法</dt><dd>{entry.aliases.join('、')}</dd></>}
      {context && <><dt>本段含义</dt><dd>{context}</dd></>}
    </dl>
    {excerpt && <blockquote className="quote-preview" lang="ja">{excerpt}</blockquote>}
    {entry?.note && <p>{entry.note}</p>}
    {entry?.sources.map((source) => <p className="glossary-source" key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a></p>)}
  </>
}

export function Modal({ title, onClose, children, className = '' }: {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const instance = dialog.current
    const previous = document.activeElement
    instance?.showModal()
    return () => {
      instance?.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={dialog} aria-labelledby={id} className={'dialog ' + className}
    onCancel={(event) => { event.preventDefault(); close.current() }}
    onClick={(event) => { if (event.target === event.currentTarget) close.current() }}>
    <div className="dialog-inner">
      <header><h2 id={id}>{title}</h2><IconButton label="关闭" onClick={onClose}><X size={20} /></IconButton></header>
      {children}
    </div>
  </dialog>
}

export function Figure({ media, lang, onOpen }: { media: Media; lang: Language; onOpen: () => void }) {
  return <figure className="figure">
    <button type="button" onClick={onOpen} className="figure-image" aria-label="放大图片">
      <img src={resourceUrl(media.src)} width={media.width} height={media.height} loading="lazy"
        alt={media.alt[lang] ?? media.alt.zh} />
    </button>
    <figcaption>
      {media.caption[lang] ?? media.caption.zh}
      <span>{media.sourceUrl ? <a href={media.sourceUrl} target="_blank" rel="noreferrer">{media.credit}</a> : media.credit}</span>
    </figcaption>
  </figure>
}
