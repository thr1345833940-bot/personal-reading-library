import { mergePersonalBackup, personalBackup } from './personal'
import { resourceUrl } from './resources'

export async function syncPersonal() {
  const url = resourceUrl('api/personal')
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await fetch(url, { cache: 'no-store' })
    const tag = current.headers.get('ETag')
    if (!current.ok || !tag) throw new Error('无法读取私人同步端点。')
    const remote = await current.json()
    if (remote !== null) await mergePersonalBackup(remote)
    const payload = await personalBackup()
    const result = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': tag },
      body: JSON.stringify(payload),
    })
    if (result.ok) return
    if (result.status !== 412) throw new Error('无法保存同步快照，请保留本机备份。')
  }
  throw new Error('其他设备正在写入，请稍后重试。')
}
