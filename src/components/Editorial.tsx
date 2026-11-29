import { useState } from 'react'
import { Download, MessageSquareText } from 'lucide-react'
import { Empty, Modal } from './common'
import { editorialTypes, newest, savePersonal } from '../lib/personal'
import type { Anchor, EditorialCategory, EditorialFeedback, WritingRule } from '../lib/personal'
import { usePersonal } from '../lib/use-personal'
import { bookIndex, catalog } from '../lib/resources'
import { notesLink, readerLink } from '../lib/routes'
import { downloadJson } from '../lib/download'

export function EditorialEditor({ anchor, existing, onClose, onSave }: {
  anchor: Anchor; existing?: EditorialFeedback; onClose: () => void; onSave: () => void
}) {
  const [category, setCategory] = useState<EditorialCategory>(existing?.category ?? 'expand')
  const [body, setBody] = useState(existing?.body ?? '')
  const [saving, setSaving] = useState(false)
  return <Modal title={existing ? '编辑给 AI 的批注' : '给 AI 的批注'} onClose={onClose}>
    <blockquote className="quote-preview" lang={anchor.language}>{anchor.quote}</blockquote>
    <form className="note-form" onSubmit={async (event) => {
      event.preventDefault()
      setSaving(true)
      const now = Date.now()
      await savePersonal('editorial', {
        id: existing?.id ?? crypto.randomUUID(), anchor, category, body: body.trim(),
        createdAt: existing?.createdAt ?? now, updatedAt: now, workflow: existing?.workflow ?? 'open',
      })
      onSave()
    }}>
      <label>编辑意见 <select value={category} onChange={(event) => setCategory(event.target.value as EditorialCategory)}>
        {Object.entries(editorialTypes).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select></label>
      <label>补充说明 <textarea rows={4} value={body} maxLength={20_000}
        placeholder="例如补一段当时的背景和具体案例" onChange={(event) => setBody(event.target.value)} /></label>
      <div className="dialog-actions"><button type="button" className="button subtle" onClick={onClose}>取消</button>
        <button type="submit" className="button primary" disabled={saving || (category === 'other' && !body.trim())}>保存给 AI 的批注</button></div>
    </form>
  </Modal>
}

function RuleEditor({ existing, from, onClose, onSave }: {
  existing?: WritingRule; from?: EditorialFeedback; onClose: () => void; onSave: () => void
}) {
  const [text, setText] = useState(existing?.text ?? '')
  const [saving, setSaving] = useState(false)
  return <Modal title={existing ? '编辑长期写作指引' : '添加长期写作指引'} onClose={onClose}>
    {from && <blockquote className="quote-preview">{from.body || from.anchor.quote}</blockquote>}
    <form className="note-form" onSubmit={async (event) => {
      event.preventDefault()
      if (!text.trim()) return
      setSaving(true)
      await savePersonal('writingRules', { id: existing?.id ?? crypto.randomUUID(), text: text.trim(), updatedAt: Date.now() })
      onSave()
    }}>
      <label>今后希望 AI 遵循什么 <textarea rows={4} value={text} required maxLength={2000} onChange={(event) => setText(event.target.value)}
        placeholder="例如遇到重要制度变化，要交代它解决了什么具体问题。" /></label>
      <div className="dialog-actions"><button type="button" className="button subtle" onClick={onClose}>取消</button>
        <button type="submit" className="button primary" disabled={saving || !text.trim()}>保存写作指引</button></div>
    </form>
  </Modal>
}

export function Editorial({ initialBook }: { initialBook?: string }) {
  const { editorial, writingRules, ready } = usePersonal()
  const [view, setView] = useState<'feedback' | 'rules'>('feedback')
  const [book, setBook] = useState(initialBook ?? '')
  const [workflow, setWorkflow] = useState('open')
  const [editing, setEditing] = useState<EditorialFeedback>()
  const [rule, setRule] = useState<{ existing?: WritingRule; from?: EditorialFeedback }>()
  const [removing, setRemoving] = useState<{ kind: 'feedback'; entry: EditorialFeedback } | { kind: 'rule'; entry: WritingRule }>()
  const [status, setStatus] = useState('')
  const notes = newest(editorial.filter((entry) => !entry.deleted))
  const rules = newest(writingRules.filter((entry) => !entry.deleted))
  const filtered = notes.filter((entry) => (!book || entry.anchor.bookId === book) && (!workflow || entry.workflow === workflow))
  const otherBooks = new Set([...notes.map((entry) => entry.anchor.bookId), book].filter((id) => id && !bookIndex.has(id)))

  function changeView(next: typeof view) {
    setView(next)
    setStatus('')
  }

  return <main id="main" className="notes-page container">
    <div className="page-heading">
      <div><h1>给 AI 的批注</h1><p>从正文选区留下编辑意见，按需导出交给 AI。</p></div>
      <a className="button outline" href={notesLink(initialBook)}>我的标注</a>
    </div>
    <nav className="filter-panel" aria-label="编辑工作区">
      <button type="button" className={'button ' + (view === 'feedback' ? 'primary' : 'outline')} aria-pressed={view === 'feedback'}
        onClick={() => changeView('feedback')}>编辑批注</button>
      <button type="button" className={'button ' + (view === 'rules' ? 'primary' : 'outline')} aria-pressed={view === 'rules'}
        onClick={() => changeView('rules')}>长期写作指引</button>
    </nav>
    {status && <p className="notice" role="status">{status}</p>}
    {view === 'feedback' ? <>
      <div className="filter-panel">
        <label>书籍 <select value={book} onChange={(event) => setBook(event.target.value)}>
          <option value="">全部书籍</option>
          {catalog.books.map((item) => <option value={item.id} key={item.id}>{item.title.zh}</option>)}
          {[...otherBooks].map((id) => <option value={id} key={id}>{id}</option>)}
        </select></label>
        <label>处理状态 <select value={workflow} onChange={(event) => setWorkflow(event.target.value)}>
          <option value="open">待处理</option><option value="done">已处理</option><option value="">全部状态</option>
        </select></label>
        <button type="button" className="button outline" disabled={!filtered.length} onClick={() => {
          downloadJson({ format: 'shuyu-editorial-feedback', version: 1, feedback: filtered.map((entry) => ({
            id: entry.id, category: entry.category, label: editorialTypes[entry.category], comment: entry.body,
            anchor: entry.anchor, status: entry.workflow, updatedAt: entry.updatedAt,
          })) }, 'shuyu-editorial-feedback.json')
          setStatus(`已导出 ${filtered.length} 条编辑批注。`)
        }}><Download size={16} />导出编辑批注</button>
      </div>
      {!ready ? <p role="status">正在载入批注…</p> : filtered.length ? <ol className="notes-list">{filtered.map((entry) => {
        const { bookId, chapterId, blockId, language, quote } = entry.anchor
        const target = bookIndex.get(bookId)
        const chapter = target?.chapters.find((item) => item.id === chapterId)
        return <li className="note-card" key={entry.id}>
          <div className="note-meta"><MessageSquareText size={17} /><strong>{editorialTypes[entry.category]}</strong>
            <span>{entry.workflow === 'done' ? '已处理' : '待处理'}</span><span>{target?.title.zh ?? bookId} · {chapter?.title.zh ?? chapterId}</span>
          </div>
          <blockquote lang={language}>{quote}</blockquote>
          {entry.body && <p>{entry.body}</p>}
          {!chapter && <p className="unplaced">原章节已移除或更名，批注仍可导出。</p>}
          <div className="note-actions">
            {chapter && <a href={readerLink(bookId, chapterId, blockId, { note: entry.id, language })}>查看原文</a>}
            <button type="button" className="button subtle" onClick={() => setEditing(entry)}>编辑批注</button>
            <button type="button" className="button subtle" onClick={() => {
              void savePersonal('editorial', { ...entry, workflow: entry.workflow === 'open' ? 'done' : 'open', updatedAt: Date.now() })
            }}>{entry.workflow === 'open' ? '标记已处理' : '重新打开'}</button>
            <button type="button" className="button subtle" onClick={() => setRule({ from: entry })}>提炼为长期指引</button>
            <button type="button" className="button subtle" onClick={() => setRemoving({ kind: 'feedback', entry })}>删除</button>
          </div>
        </li>
      })}</ol> : <Empty title="没有匹配的编辑批注">选中正文后，点「给 AI 批注」。</Empty>}
    </> : <>
      <div className="filter-panel">
        <button type="button" className="button primary" onClick={() => setRule({})}>添加写作指引</button>
        <button type="button" className="button outline" disabled={!rules.length} onClick={() => {
          downloadJson({ format: 'shuyu-writing-guidance', version: 1, rules: rules.map(({ id, text, updatedAt }) => ({
            id, text, updatedAt,
          })) }, 'shuyu-writing-guidance.json')
          setStatus(`已导出 ${rules.length} 条长期写作指引。`)
        }}><Download size={16} />导出写作指引</button>
      </div>
      {rules.length ? <ol className="notes-list">{rules.map((entry) => <li className="note-card" key={entry.id}>
        <p>{entry.text}</p>
        <div className="note-actions">
          <button type="button" className="button subtle" onClick={() => setRule({ existing: entry })}>编辑写作指引</button>
          <button type="button" className="button subtle" onClick={() => setRemoving({ kind: 'rule', entry })}>删除</button>
        </div>
      </li>)}</ol> : <Empty title="还没有长期写作指引">写下希望以后写作或修订时沿用的偏好。</Empty>}
    </>}
    {editing && <EditorialEditor anchor={editing.anchor} existing={editing} onClose={() => setEditing(undefined)}
      onSave={() => { setEditing(undefined); setStatus('编辑批注已保存。') }} />}
    {rule && <RuleEditor {...rule} onClose={() => setRule(undefined)}
      onSave={() => { setRule(undefined); changeView('rules'); setStatus('长期写作指引已保存。') }} />}
    {removing && <Modal title={removing.kind === 'feedback' ? '删除这条编辑批注？' : '删除这条写作指引？'} onClose={() => setRemoving(undefined)}>
      <div className="dialog-actions">
        <button type="button" className="button outline" onClick={() => setRemoving(undefined)}>取消</button>
        <button type="button" className="button danger" onClick={async () => {
          const updatedAt = Date.now()
          if (removing.kind === 'feedback') await savePersonal('editorial', { ...removing.entry, updatedAt, deleted: true })
          else await savePersonal('writingRules', { ...removing.entry, updatedAt, deleted: true })
          setRemoving(undefined)
          setStatus('已删除。')
        }}>确认删除</button>
      </div>
    </Modal>}
  </main>
}
