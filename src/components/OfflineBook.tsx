import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import type { Book } from '../lib/content-types'
import { hasOfflineBook, removeOfflineBook, saveOfflineBook, supportsOffline } from '../lib/offline'
import { useCapabilities } from '../lib/site'

export function OfflineBook({ book }: { book: Book }) {
  const capabilities = useCapabilities()
  const enabled = capabilities.offline && supportsOffline()
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!enabled) return
    let active = true
    void hasOfflineBook(book.id).then((result) => { if (active) setSaved(result) }).catch(() => {})
    return () => { active = false }
  }, [book.id, enabled])

  if (!enabled) return null

  async function change(remove = false) {
    setBusy(true)
    setMessage('')
    try {
      if (remove) await removeOfflineBook(book.id)
      else await saveOfflineBook(book)
      setSaved(!remove)
      setMessage(remove ? '已移除离线副本。' : '内容已保存在此设备。')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '离线操作未完成。')
    } finally { setBusy(false) }
  }

  return <div className="offline-actions">
    <button type="button" className="button outline" disabled={busy || !navigator.onLine} onClick={() => void change()}>
      <Download size={16} />{saved ? '更新离线副本' : '保存供离线阅读'}
    </button>
    {saved && <button type="button" className="button subtle" disabled={busy} onClick={() => void change(true)}>移除离线副本</button>}
    {message && <p role="status">{message}</p>}
  </div>
}
