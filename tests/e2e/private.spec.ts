import { expect, test } from '@playwright/test'
import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { privateLibrary } from '../../scripts/private-server'
import type { PrivateAudio } from '../../scripts/private-server'
import { kokoroAudio } from '../../scripts/kokoro-audio'

const credentials = { username: 'fixture', password: 'temporary-browser-fixture' }
const authorization = 'Basic ' + Buffer.from(credentials.username + ':' + credentials.password).toString('base64')
const fixtureBackup = {
  format: 'shuyu-library', version: 1, exportedAt: 1,
  data: { progress: [], annotations: [], preferences: [], vocabulary: [], speech: [], bookState: [] },
}

async function listen(server: ReturnType<typeof createServer>, port = 0) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  return (server.address() as AddressInfo).port
}

async function close(server: ReturnType<typeof createServer>) {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
}

async function startPrivate(audio?: PrivateAudio) {
  const reservation = createServer()
  const port = await listen(reservation)
  await close(reservation)
  const origin = 'http://127.0.0.1:' + port
  const dataDir = await mkdtemp(join(tmpdir(), 'shuyu-private-test-'))
  const server = await privateLibrary({ ...credentials, origin, root: resolve('dist-fixtures'), dataDir, audio })
  await listen(server, port)
  return { origin, close: async () => { await close(server); await rm(dataDir, { recursive: true, force: true }) } }
}

test('私人入口保护站点文件，两端浏览器可以合并个人状态', async ({ browser }, info) => {
  const fixture = await startPrivate()
  const options = { ...info.project.use, baseURL: fixture.origin, httpCredentials: credentials }
  const first = await browser.newContext(options)
  const second = await browser.newContext(options)
  try {
    const endpoint = fixture.origin + '/api/personal'
    const epub = '/library/epub/subsea-networks-zh.epub'
    for (const path of ['/', '/library/search.json', '/library/books/subsea-networks/light-underwater.json', epub, '/api/personal']) {
      const unauthenticated = await fetch(fixture.origin + path, { method: 'HEAD', headers: { Range: 'bytes=0-99' } })
      expect(unauthenticated.status).toBe(401)
      expect(unauthenticated.headers.get('cache-control')).toBe('private, no-store')
    }
    expect((await fetch(fixture.origin + epub, { headers: { Authorization: authorization } })).status).toBe(200)
    expect((await fetch(fixture.origin + '/sw.js', { headers: { Authorization: authorization } })).status).toBe(404)
    const initial = await fetch(endpoint, { headers: { Authorization: authorization } })
    expect(await initial.json()).toBe(null)
    const headers = { Authorization: authorization, 'Content-Type': 'application/json', 'If-Match': initial.headers.get('ETag')! }
    const body = JSON.stringify(fixtureBackup)
    expect((await fetch(endpoint, { method: 'PUT', headers: { ...headers, Origin: 'https://cross-origin.invalid' }, body })).status).toBe(403)
    expect((await fetch(endpoint, { method: 'PUT', headers: { ...headers, Origin: fixture.origin }, body })).status).toBe(204)
    expect((await fetch(endpoint, { method: 'PUT', headers: { ...headers, Origin: fixture.origin }, body })).status).toBe(412)

    async function favorite(page: Awaited<ReturnType<typeof first.newPage>>, title: string) {
      await page.goto('/')
      await page.getByRole('button', { name: '收藏《' + title + '》', exact: true }).click()
      await page.goto('/#/notes')
      await page.getByRole('button', { name: '同步个人数据' }).click()
      await expect(page.getByRole('status').filter({ hasText: '已合并并保存跨设备数据' })).toBeVisible()
    }

    const left = await first.newPage()
    const right = await second.newPage()
    await favorite(left, '海底的互联网')
    await favorite(right, '城市为何变热')
    await right.goto('/#/library?view=saved')
    await expect(right.locator('.book-card')).toHaveCount(2)
    await left.getByRole('button', { name: '同步个人数据' }).click()
    await expect(left.getByRole('status').filter({ hasText: '已合并并保存跨设备数据' })).toBeVisible()
    await left.goto('/#/library?view=saved')
    await expect(left.locator('.book-card')).toHaveCount(2)
    const snapshot = await (await fetch(endpoint, { headers: { Authorization: authorization } })).json()
    expect(snapshot.data.bookState.map((entry: { id: string }) => entry.id).sort()).toEqual(['subsea-networks', 'urban-heat'])
  } finally {
    await Promise.all([first.close(), second.close()])
    await fixture.close()
  }
})

function silentWav() {
  const sampleRate = 24_000
  const dataBytes = sampleRate * 2 * 4
  const buffer = Buffer.alloc(44 + dataBytes)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(buffer.length - 8, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataBytes, 40)
  return buffer
}

test('私人语音播放器实际播放 WAV，断点暂停可继续，重开可复用缓存', async ({ browser }, info) => {
  const python = process.env.SHUYU_TEST_VOICE_PYTHON
  const models = process.env.SHUYU_TEST_VOICE_MODELS
  const model = python && models ? await kokoroAudio(python, models) : undefined
  if (model) test.setTimeout(120_000)
  const requested: { language: string; text: string }[] = []
  const fixture = await startPrivate({
    revision: model?.revision ?? 'test-model',
    close: model?.close,
    async render(language, text) {
      requested.push({ language, text })
      return model ? model.render(language, text) : silentWav()
    },
  })
  const context = await browser.newContext({ ...info.project.use, baseURL: fixture.origin, httpCredentials: credentials })
  try {
    const page = await context.newPage()
    await page.goto('/#/read/subsea-networks/light-underwater/message')
    const player = page.getByRole('region', { name: '语音播放器' })
    const open = () => page.getByRole('button', { name: '语音朗读', exact: true }).click()
    const restart = () => player.getByRole('button', { name: '从当前段落开始', exact: true }).click()
    const stop = () => player.getByRole('button', { name: '停止朗读', exact: true }).click()
    async function awaitAudio() {
      await expect.poll(() => player.getAttribute('data-speech-state'), { timeout: model ? 55_000 : 7_000 }).toMatch(/^(playing|idle)$/)
      const notice = player.getByText('音频已准备好。请再点击一次播放。')
      if (await notice.isVisible()) await restart()
      await expect(player).toHaveAttribute('data-speech-state', 'playing')
    }

    await open()
    await player.getByText('更多播放选项', { exact: true }).click()
    await player.getByLabel('语音引擎').selectOption('neural')
    await player.getByLabel('朗读语言').selectOption('ja')
    await restart()
    await awaitAudio()
    expect(requested[0]).toMatchObject({ language: 'ja', text: expect.stringContaining('東京') })
    await player.getByRole('button', { name: '暂停朗读' }).click()
    await expect(player).toHaveAttribute('data-speech-state', 'paused')
    await player.getByRole('button', { name: '继续朗读' }).click()
    await expect(player).toHaveAttribute('data-speech-state', 'playing')
    await stop()
    await page.reload()
    await open()
    await restart()
    await awaitAudio()
    await stop()
    expect(requested.filter((entry) => entry.text === requested[0]!.text && entry.language === 'ja')).toHaveLength(1)
    await player.getByLabel('朗读语言').selectOption('zh')
    await restart()
    await awaitAudio()
    expect(requested.some((entry) => entry.language === 'zh')).toBe(true)
    await stop()
  } finally {
    await context.close()
    await fixture.close()
  }
})
