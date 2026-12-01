import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { decryptNotes, encryptNotes } from '../../src/lib/notes-crypto'
import type { Annotation, NotesSnapshot } from '../../src/lib/personal'

const repository = 'fixture/reading-notes'
const token = 'github_pat_browser_test_fixture'
const passphrase = 'fixture separate reading password'
const repoId = 18924
const prefix = 'https://api.github.com/repos/' + repository
const filename = 'shuyu-notes.enc.json'
const note = (index: number, body: string): Annotation => ({
  id: `00000000-0000-4000-8000-00000000000${index}`, kind: 'note', category: 'note', body,
  createdAt: index, updatedAt: index,
  anchor: { bookId: 'subsea-networks', chapterId: 'light-underwater', blockId: 'message', language: 'zh',
    version: '0'.repeat(64), quote: '演示引用', prefix: '', suffix: '', start: 0, fraction: 0 },
})

async function seed(page: Page, annotations: Annotation[], extra = false) {
  await page.goto('./#/notes')
  await page.getByLabel('选择备份文件').setInputFiles({
    name: 'test.library-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
      format: 'shuyu-library', version: 1, exportedAt: 10, data: {
        progress: [], bookState: [{ id: 'subsea-networks', favorite: true, status: 'auto', updatedAt: 10 }],
        preferences: [], annotations, vocabulary: [], speech: [],
        ...(extra && {
          editorial: [{ id: note(7, '').id, category: 'keep', body: '保留这个例子', anchor: annotations[0]!.anchor, createdAt: 1, updatedAt: 1, workflow: 'open' }],
          writingRules: [{ id: note(8, '').id, text: '先写实例再解释概念', updatedAt: 1 }],
        }),
      },
    })),
  })
  for (const entry of annotations) await expect(page.getByText(entry.body, { exact: true })).toBeVisible()
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'GitHub 笔记同步' })
async function open(page: Page) {
  await page.getByRole('button', { name: 'GitHub 笔记同步', exact: true }).click()
  return dialog(page)
}
async function connect(page: Page, password = passphrase) {
  const panel = await open(page)
  await panel.getByLabel('GitHub 私有仓库').fill(repository)
  await panel.getByLabel('GitHub 细粒度令牌').fill(token)
  await panel.getByLabel('同步口令').fill(password)
  await panel.getByRole('button', { name: '连接并同步' }).click()
  return panel
}

test('加密 Git 笔记合并收藏、并发写入与删除，并拒绝错误口令及公开仓库', async ({ page, browser }, info) => {
  let isPrivate = true
  let encrypted: string | undefined
  let sha: string | undefined
  let commitCount = 0
  let attemptedWrites = 0
  let contentsReads = 0
  let injectedConflict = false
  let interleave = false
  let useBlob = false
  function setRemote(text: string) {
    encrypted = text
    sha = createHash('sha1').update(text).digest('hex')
  }

  async function attach(context: BrowserContext) {
    await context.exposeBinding('shuyuGitHubFixture', async (_, request: {
      url: string; method: string; authorization: string | null; body?: string
    }) => {
      const respond = (json: unknown, status = 200) => ({ json, status })
      expect(request.authorization).toBe('Bearer ' + token)
      const path = new URL(request.url).pathname
      const root = '/repos/' + repository
      if (path === root) return respond({ id: repoId, full_name: repository, private: isPrivate, default_branch: 'main' })
      if (path === root + '/contents') return respond([])
      if (path === root + '/git/blobs/' + sha) {
        return respond({ sha, encoding: 'base64', content: Buffer.from(encrypted!).toString('base64') })
      }
      if (path !== root + '/contents/' + filename) return respond({}, 404)
      if (request.method === 'GET') {
        contentsReads++
        if (!encrypted) return respond({}, 404)
        return respond({ type: 'file', path: filename, sha, size: Buffer.byteLength(encrypted),
          encoding: useBlob ? 'none' : 'base64', content: useBlob ? '' : Buffer.from(encrypted).toString('base64') })
      }
      attemptedWrites++
      const payload = JSON.parse(request.body!) as { sha?: string; content: string; branch: string }
      expect(payload.branch).toBe('main')
      if (interleave && !injectedConflict) {
        injectedConflict = true
        const remote = JSON.parse(await decryptNotes(encrypted!, passphrase, repoId)) as NotesSnapshot
        remote.annotations.push(note(3, '第三台设备的编辑'))
        setRemote(await encryptNotes(JSON.stringify(remote), passphrase, repoId))
      }
      if (payload.sha !== sha) return respond({}, 409)
      setRemote(Buffer.from(payload.content, 'base64').toString('utf8'))
      commitCount++
      return respond({}, 201)
    })
    await context.addInitScript((endpoint) => {
      const fetchNetwork = window.fetch.bind(window)
      const fixture = (window as unknown as { shuyuGitHubFixture(input: object): Promise<{ json: unknown; status: number }> }).shuyuGitHubFixture
      window.fetch = async (input, init) => {
        if (typeof input !== 'string' || !input.startsWith(endpoint)) return fetchNetwork(input, init)
        const response = await fixture({ url: input, method: init?.method, body: init?.body,
          authorization: new Headers(init?.headers).get('authorization') })
        return new Response(JSON.stringify(response.json), { status: response.status, headers: { 'Content-Type': 'application/json' } })
      }
    }, prefix)
  }

  await attach(page.context())
  await seed(page, [note(1, '第一台设备的笔记')], true)
  const favorite = page.locator('.note-card').getByRole('button', { name: '收藏', exact: true })
  await expect(favorite).toHaveAttribute('aria-pressed', 'false')
  await favorite.click()
  const first = await connect(page)
  await expect(first.getByRole('status')).toHaveText('已合并笔记并写入 GitHub。')
  expect(encrypted).not.toContain('第一台设备的笔记')
  expect(encrypted).not.toContain(passphrase)
  const snapshot = JSON.parse(await decryptNotes(encrypted!, passphrase, repoId)) as NotesSnapshot
  expect(snapshot.annotations[0]?.star?.active).toBe(true)
  expect(snapshot.editorial[0]?.body).toBe('保留这个例子')
  expect(snapshot.writingRules[0]?.text).toBe('先写实例再解释概念')
  expect(Object.keys(snapshot).sort()).toEqual(['annotations', 'editorial', 'writingRules'])
  await first.getByRole('button', { name: '立即同步' }).click()
  await expect(first.getByRole('status')).toHaveText('同步完成，仓库已是最新。')
  expect(commitCount).toBe(1)
  await first.getByRole('button', { name: '关闭', exact: true }).click()

  const second = await browser.newContext(info.project.use)
  const check = await browser.newContext(info.project.use)
  try {
    await attach(second)
    await attach(check)
    const device = await second.newPage()
    const revisedBody = '第一台设备的笔记（另一设备修订）'
    await seed(device, [{ ...note(1, revisedBody), updatedAt: 20 }, note(2, '第二台设备的笔记')])
    interleave = true
    useBlob = true
    const secondDialog = await connect(device)
    await expect(secondDialog.getByRole('status')).toHaveText('已合并笔记并写入 GitHub。')
    expect(injectedConflict).toBe(true)
    expect(commitCount).toBe(2)
    await secondDialog.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(device.locator('.note-card')).toHaveCount(3)
    const revisedCard = device.locator('.note-card').filter({ hasText: revisedBody })
    const receivedStar = revisedCard.getByRole('button', { name: '收藏', exact: true })
    await expect(receivedStar).toHaveAttribute('aria-pressed', 'true')
    await receivedStar.click()
    const sync = await open(device)
    await sync.getByRole('button', { name: '立即同步' }).click()
    await expect(sync.getByRole('status')).toHaveText('已合并笔记并写入 GitHub。')
    await sync.getByRole('button', { name: '关闭', exact: true }).click()

    const reconnect = await open(page)
    await reconnect.getByRole('button', { name: '立即同步' }).click()
    await expect(reconnect.getByRole('status')).toHaveText('同步完成，仓库已是最新。')
    await reconnect.getByRole('button', { name: '关闭', exact: true }).click()
    const syncedCard = page.locator('.note-card').filter({ hasText: revisedBody })
    await expect(syncedCard.getByRole('button', { name: '收藏', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByText('第三台设备的编辑', { exact: true })).toBeVisible()

    await revisedCard.getByRole('button', { name: '删除', exact: true }).click()
    await device.getByRole('button', { name: '删除标注' }).click()
    await open(device)
    await sync.getByRole('button', { name: '立即同步' }).click()
    await expect(sync.getByRole('status')).toHaveText('已合并笔记并写入 GitHub。')
    await open(page)
    await reconnect.getByRole('button', { name: '立即同步' }).click()
    await expect(reconnect.getByRole('status')).toHaveText('同步完成，仓库已是最新。')
    await reconnect.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(syncedCard).toHaveCount(0)
    expect(await page.evaluate(() => Object.values(localStorage))).toEqual([repository])
    await page.reload()
    const afterReload = await open(page)
    await expect(afterReload.getByLabel('GitHub 细粒度令牌')).toHaveValue('')
    await expect(afterReload.getByLabel('同步口令')).toHaveValue('')

    const visitor = await check.newPage()
    await visitor.goto('./#/notes')
    const attemptsBefore = attemptedWrites
    const wrong = await connect(visitor, 'incorrect long passphrase')
    await expect(wrong.getByRole('status')).toContainText('无法解密')
    expect(attemptedWrites).toBe(attemptsBefore)
    await expect(visitor.locator('.note-card')).toHaveCount(0)
    const readsBefore = contentsReads
    isPrivate = false
    await wrong.getByLabel('同步口令').fill(passphrase)
    await wrong.getByRole('button', { name: '连接并同步' }).click()
    await expect(wrong.getByRole('status')).toContainText('只能同步到 GitHub 私有仓库')
    expect(contentsReads).toBe(readsBefore)
    expect(attemptedWrites).toBe(attemptsBefore)
  } finally {
    await Promise.all([second.close(), check.close()])
  }
})
