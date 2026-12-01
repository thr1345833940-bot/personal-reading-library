import { useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, Download, Highlighter, NotebookPen, Star, Upload } from 'lucide-react'
import { Empty, Modal } from './common'
import { bookIndex, catalog, loadChapter } from '../lib/resources'
import { downloadBackup, importResearchResults, isResearchTask, newest, noteTypes, restoreBackup, savePersonal, toggleAnnotationStar } from '../lib/personal'
import type { Anchor, Annotation, NoteCategory } from '../lib/personal'
import { editorialLink, readerLink } from '../lib/routes'
import { usePersonal } from '../lib/use-personal'
import { resolveAnchor } from '../lib/anchors'
import { cleanText } from '../lib/text'
import { downloadJson } from '../lib/download'
import { useCapabilities } from '../lib/site'
import { syncPersonal } from '../lib/sync'
import { GitHubSync } from './GitHubSync'

const labels = { highlight: '高亮', note: '笔记', bookmark: '书签' }
const icons = { highlight: Highlighter, note: NotebookPen, bookmark: Bookmark }

export function NoteEditor({ anchor, existing, onClose, onSave }: {
  anchor: Anchor; existing?: Annotation; onClose: () => void; onSave: (message: string) => void
}) {
  const [kind, setKind] = useState<Annotation['kind']>(existing?.kind ?? 'note')
  const [category, setCategory] = useState<NoteCategory>(existing?.category ?? 'note')
  const [body, setBody] = useState(existing?.body ?? '')
  const [pending, setPending] = useState(false)
  return <Modal title={existing ? '编辑标注' : '添加笔记'} onClose={onClose}>
    {anchor.quote && <blockquote className="quote-preview" lang={anchor.language}>{cleanText(anchor.quote)}</blockquote>}
    <form className="note-form" onSubmit={async (event) => {
      event.preventDefault()
      setPending(true)
      const now = Date.now()
      await savePersonal('annotations', {
        id: existing?.id ?? crypto.randomUUID(), kind, category, body: body.trim(), anchor, createdAt: existing?.createdAt ?? now, updatedAt: now,
        workflow: existing?.workflow, researchResult: existing?.researchResult,
      })
      onSave(existing ? '标注已更新' : '笔记已保存')
    }}>
      {existing && <label>标注类型 <select value={kind} onChange={(event) => setKind(event.target.value as Annotation['kind'])}>
        {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>}
      <label>笔记分类 <select value={category} onChange={(event) => setCategory(event.target.value as NoteCategory)}>
        {Object.entries(noteTypes).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </select></label>
      <label>笔记内容 <textarea value={body} maxLength={20000} rows={5} placeholder="记录你的想法" onChange={(event) => setBody(event.target.value)} /></label>
      <div className="dialog-actions"><button type="button" className="button subtle" onClick={onClose}>取消</button>
        <button className="button primary" disabled={pending || (kind === 'note' && !body.trim())}>保存标注</button></div>
    </form>
  </Modal>
}

export function Notes({ initialBook }: { initialBook?: string }) {
  const data = usePersonal()
  const capabilities = useCapabilities()
  const [syncing, setSyncing] = useState(false)
  const records = useMemo(() => newest(data.annotations.filter((entry) => !entry.deleted)), [data.annotations])
  const [book, setBook] = useState(initialBook ?? '')
  const [type, setType] = useState('')
  const [workflow, setWorkflow] = useState('')
  const [onlyStarred, setOnlyStarred] = useState(false)
  const [editing, edit] = useState<Annotation>()
  const [removing, remove] = useState<Annotation>()
  const [status, setStatus] = useState('')
  const [resolution, setResolution] = useState<Record<string, boolean>>({})
  const input = useRef<HTMLInputElement>(null)
  const researchInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const chapters = new Map<string, ReturnType<typeof loadChapter>>()
    let current = true
    void Promise.all(records.map(async (record) => {
      const { bookId, chapterId } = record.anchor
      if (!bookIndex.get(bookId)?.chapters.some((chapter) => chapter.id === chapterId)) return [record.id, false] as const
      const key = bookId + '/' + chapterId
      const pending = chapters.get(key) ?? loadChapter(bookId, chapterId)
      chapters.set(key, pending)
      try {
        const chapter = await pending
        return [record.id, Boolean(resolveAnchor(chapter.blocks, record.anchor))] as const
      } catch { return [record.id, undefined] as const }
    })).then((entries) => {
      if (current) setResolution(Object.fromEntries(entries.filter((entry) => entry[1] !== undefined)) as Record<string, boolean>)
    })
    return () => { current = false }
  }, [records])

  const filtered = records.filter((entry) => (!book || entry.anchor.bookId === book) &&
    (!type || entry.kind === type || (entry.kind === 'note' && entry.category === type)) &&
    (!workflow || (isResearchTask(entry) && (entry.workflow ?? 'open') === workflow)) &&
    (!onlyStarred || entry.star?.active))
  const tasks = filtered.filter((entry) => isResearchTask(entry) && entry.workflow !== 'done')
  const addedBooks = [...new Set(records.map((record) => record.anchor.bookId))].filter((id) => !bookIndex.has(id))

  return <main id="main" className="notes-page container">
    <div className="page-heading">
      <div><h1>我的标注</h1><p>{records.length} 条 · 保存在当前浏览器</p></div>
      <div className="backup-actions">
        <a className="button outline" href={editorialLink(initialBook)}>给 AI 的批注</a>
        <a className="button outline" href="#/study">词汇复习</a>
        {capabilities.offline && <GitHubSync />}
        {capabilities.sync && <button type="button" className="button outline" disabled={syncing} onClick={async () => {
          setSyncing(true)
          try { await syncPersonal(); setStatus('已合并并保存跨设备数据。') }
          catch (error) { setStatus(error instanceof Error ? error.message : '同步失败。') }
          finally { setSyncing(false) }
        }}>同步个人数据</button>}
        <button type="button" className="button outline" onClick={() => { void downloadBackup().then(() => setStatus('个人数据备份已导出。')) }}>
          <Download size={17} />导出备份
        </button>
        <button type="button" className="button outline" onClick={() => input.current?.click()}><Upload size={17} />导入备份</button>
        <input className="sr-only" ref={input} type="file" accept=".json,application/json" aria-label="选择备份文件" onChange={async (event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (!file) return
          try { setStatus(`已从备份合并 ${await restoreBackup(file)} 条记录。`) }
          catch (error) { setStatus(error instanceof Error ? error.message : '导入失败。') }
        }} />
      </div>
    </div>
    {status && <p className="notice" role="status">{status}</p>}
    <div className="filter-panel note-filters">
      <label>书籍 <select value={book} onChange={(event) => setBook(event.target.value)}>
        <option value="">全部书籍</option>{catalog.books.map((entry) => <option key={entry.id} value={entry.id}>{entry.title.zh}</option>)}
        {addedBooks.map((id) => <option key={id} value={id}>{id}</option>)}
      </select></label>
      <label>类型 <select value={type} onChange={(event) => setType(event.target.value)}>
        <option value="">全部类型</option><option value="highlight">高亮</option><option value="bookmark">书签</option>
        {Object.entries(noteTypes).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </select></label>
      <label>处理状态 <select value={workflow} onChange={(event) => setWorkflow(event.target.value)}>
        <option value="">全部状态</option><option value="open">待处理</option><option value="done">已完成</option>
      </select></label>
      <label><input type="checkbox" checked={onlyStarred} onChange={(event) => setOnlyStarred(event.target.checked)} />只看收藏</label>
      <button type="button" className="button outline" disabled={!tasks.length} onClick={() => {
        downloadJson({ format: 'shuyu-research-tasks', version: 1, tasks: tasks.map((entry) => ({
          id: entry.id, category: entry.category, categoryLabel: noteTypes[entry.category], note: entry.body,
          anchor: entry.anchor, anchorResolved: resolution[entry.id] ?? null, updatedAt: entry.updatedAt, researchResult: entry.researchResult,
        })) }, 'shuyu-research-tasks.json')
        setStatus(`已导出 ${tasks.length} 条待处理研究任务。`)
      }}><Download size={16} />导出研究任务</button>
      <button type="button" className="button outline" onClick={() => researchInput.current?.click()}>
        <Upload size={16} />导入研究结果
      </button>
      <input className="sr-only" ref={researchInput} type="file" accept=".json,application/json" aria-label="选择研究结果文件" onChange={async (event) => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (!file) return
        try {
          const { applied, skipped } = await importResearchResults(file)
          setStatus(`已导入 ${applied} 条研究结果。${skipped ? `另有 ${skipped} 条任务已变更、已完成或不存在，已跳过。` : ''}`)
        } catch (error) { setStatus(error instanceof Error ? error.message : '导入失败。') }
      }} />
    </div>
    {filtered.length ? <ol className="notes-list">{filtered.map((record) => {
      const Icon = icons[record.kind]
      const target = bookIndex.get(record.anchor.bookId)
      const chapter = target?.chapters.find((entry) => entry.id === record.anchor.chapterId)
      const starred = record.star?.active ?? false
      return <li className="note-card" key={record.id}>
        <div className="note-meta"><Icon size={17} />
          <strong>{record.kind === 'note' ? noteTypes[record.category] : labels[record.kind]}</strong>
          {isResearchTask(record) && <span>{record.workflow === 'done' ? '已完成' : '待处理'}</span>}
          <span>{target?.title.zh ?? record.anchor.bookId}{chapter ? ' · ' + chapter.title.zh : ''}</span>
        </div>
        {record.anchor.quote && <blockquote lang={record.anchor.language}>{cleanText(record.anchor.quote)}</blockquote>}
        {record.body && <p>{record.body}</p>}
        {record.researchResult && <details className="research-result">
          <summary>研究结果</summary>
          <p>{record.researchResult.summary}</p>
          {record.researchResult.sources.length > 0 && <ul>{record.researchResult.sources.map((source, index) => <li key={source.url + index}>
            <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
          </li>)}</ul>}
        </details>}
        {resolution[record.id] === false && <p className="unplaced">原文位置待确认。标注及引用已保留。</p>}
        <div className="note-actions">
          {chapter && <a href={readerLink(record.anchor.bookId, record.anchor.chapterId, record.anchor.blockId, { note: record.id })}>查看原文</a>}
          <button type="button" className={'button subtle' + (starred ? ' active-control' : '')} aria-pressed={starred}
            onClick={() => void toggleAnnotationStar(record.id)}>
            <Star size={16} aria-hidden="true" fill={starred ? 'currentColor' : 'none'} />收藏
          </button>
          {isResearchTask(record) && <button type="button" className="button subtle" onClick={() =>
            void savePersonal('annotations', { ...record, workflow: record.workflow === 'done' ? 'open' : 'done', updatedAt: Date.now() })}>
            {record.workflow === 'done' ? '重新打开' : '标记完成'}
          </button>}
          <button type="button" className="button subtle" onClick={() => edit(record)}>编辑</button>
          <button type="button" className="button subtle" onClick={() => remove(record)}>删除</button>
        </div>
      </li>
    })}</ol> : <Empty title={records.length ? '没有匹配的标注' : '还没有标注'}>
      {!records.length && '在正文中选中文字，即可添加高亮或笔记。'}
    </Empty>}
    {editing && <NoteEditor anchor={editing.anchor} existing={editing} onClose={() => edit(undefined)} onSave={(message) => {
      edit(undefined)
      setStatus(message)
    }} />}
    {removing && <Modal title="删除这条标注？" onClose={() => remove(undefined)}>
      <p>删除后，这条标注将从阅读器和标注列表移除。</p>
      <div className="dialog-actions"><button type="button" className="button outline" onClick={() => remove(undefined)}>取消</button>
        <button type="button" className="button danger" onClick={async () => {
          await savePersonal('annotations', { ...removing, deleted: true, updatedAt: Date.now() })
          remove(undefined)
          setStatus('标注已删除。')
        }}>删除标注</button></div>
    </Modal>}
  </main>
}
