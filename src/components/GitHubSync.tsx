import { useState } from 'react'
import { Modal } from './common'
import { repositoryName, syncGitHubNotes } from '../lib/github-notes'
import type { GitHubNotesOptions } from '../lib/github-notes'

const repositoryKey = 'shuyu.github-notes.repository'
let connection: GitHubNotesOptions | undefined

function savedRepository() {
  try { return localStorage.getItem(repositoryKey) ?? '' }
  catch { return '' }
}

export function GitHubSync() {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="button outline" onClick={() => setOpen(true)}>GitHub 笔记同步</button>
    {open && <SyncDialog onClose={() => setOpen(false)} />}
  </>
}

function SyncDialog({ onClose }: { onClose: () => void }) {
  const [connected, setConnected] = useState(Boolean(connection))
  const [repository, setRepository] = useState(connection?.repository ?? savedRepository)
  const [token, setToken] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')

  async function sync() {
    setBusy(true)
    setStatus('正在加密并同步笔记…')
    try {
      const options = connection ?? { repository: repositoryName(repository), token, passphrase }
      const result = await syncGitHubNotes(options)
      connection = options
      setConnected(true)
      setRepository(options.repository)
      setToken('')
      setPassphrase('')
      try { localStorage.setItem(repositoryKey, options.repository) } catch { /* The connection can still be used in this tab. */ }
      setStatus(result.committed ? '已合并笔记并写入 GitHub。' : '同步完成，仓库已是最新。')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '同步失败。')
    } finally {
      setBusy(false)
    }
  }

  return <Modal title="GitHub 笔记同步" onClose={() => { if (!busy) onClose() }}>
    {connected
      ? <p>{repository} · 本标签页已连接</p>
      : <p>笔记、高亮、书签、给 AI 的批注和写作指引会先加密，再写入你指定的私有仓库。</p>}
    {status && <p className="notice" role="status">{status}</p>}
    {connected ? <div className="dialog-actions">
      <button type="button" className="button outline" disabled={busy} onClick={() => {
        connection = undefined
        setConnected(false)
        setStatus('')
      }}>清除本页凭据</button>
      <button type="button" className="button primary" disabled={busy} onClick={() => void sync()}>立即同步</button>
    </div> : <form className="note-form" autoComplete="off" onSubmit={(event) => { event.preventDefault(); void sync() }}>
      <label>GitHub 私有仓库 <input type="text" value={repository} placeholder="用户名/仓库名" required disabled={busy}
        autoCapitalize="none" spellCheck={false} maxLength={190} onChange={(event) => setRepository(event.target.value)} /></label>
      <label>GitHub 细粒度令牌 <input type="password" value={token} required disabled={busy} autoComplete="off"
        maxLength={512} onChange={(event) => setToken(event.target.value)} /></label>
      <label>同步口令 <input type="password" value={passphrase} required disabled={busy} autoComplete="off" minLength={16}
        maxLength={512} onChange={(event) => setPassphrase(event.target.value)} /></label>
      <p className="glossary-source">各设备使用同一个同步口令，至少 16 个字符。令牌和口令在本标签页的内存中使用。</p>
      <div className="dialog-actions">
        <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer" className="button subtle">创建细粒度令牌</a>
        <button type="submit" className="button primary" disabled={busy}>连接并同步</button>
      </div>
    </form>}
  </Modal>
}
