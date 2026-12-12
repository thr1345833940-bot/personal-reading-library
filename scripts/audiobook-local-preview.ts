import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, open, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'

export async function previewLocalTrack(root: string, output: string, port: number, key: string, language: string) {
  const release = join(output, 'release')
  const catalog = '/audio/catalog/' + key + '/' + language + '.json'
  const index = JSON.parse(await readFile(join(release, catalog.slice('/audio/'.length)), 'utf8'))
  const base = 'http://127.0.0.1:' + port
  const address = base + '/#/read/' + key
  const receiptPath = join(output, 'preview-check.json')
  const previous = await readFile(receiptPath, 'utf8').then((text) => JSON.parse(text)).catch(() => null)
  const existing = await fetch(base + catalog, { signal: AbortSignal.timeout(1500) }).catch(() => null)
  if (existing && (!existing.ok || (await existing.json()).edition !== index.edition)) {
    throw new Error('预览端口已有其他服务。用 --port 指定空闲端口。')
  }
  let server: ReturnType<typeof spawn> | undefined
  try {
    if (!existing) {
      const site = await mkdtemp(join(output, 'preview-'))
      const build = spawnSync('pnpm', ['exec', 'vite', 'build', '--outDir', site],
        { cwd: root, env: { ...process.env, VITE_SHUYU_AUDIO_BASE: '/audio/' }, stdio: 'inherit' })
      if (build.error) throw build.error
      if (build.status !== 0) throw new Error('阅读器预览构建失败。')
      const log = await open(join(output, 'preview-server.log'), 'a')
      const child = spawn(process.execPath,
        [join(root, 'scripts/audiobook-preview.mjs'), release, site, String(port)],
        { cwd: root, detached: true, stdio: ['ignore', log.fd, log.fd] })
      server = child
      await Promise.all([log.close(), new Promise<void>((resolve, reject) => {
        child.once('spawn', resolve)
        child.once('error', reject)
      })])
    }
    const audioPath = base + '/audio/editions/' + index.edition + '/audio.mp3'
    await expect.poll(async () => (await fetch(base + catalog).catch(() => null))?.ok, { timeout: 8000 }).toBe(true)
    const range = await fetch(audioPath, { headers: { Range: 'bytes=0-1023' } })
    if (range.status !== 206 || (await range.arrayBuffer()).byteLength !== 1024) throw new Error('MP3 范围请求失败。')
    const manifest = await (await fetch(audioPath.replace(/audio\.mp3$/, 'player.json'))).json()
    const cue = manifest.cues[Math.floor(manifest.cues.length * 0.65)]
    const browser = await chromium.launch()
    let playbackTime = 0
    let seekTime = 0
    let highlighted = false
    try {
      const page = await browser.newPage()
      await page.goto(address)
      await page.getByRole('button', { name: '有声阅读 · 预生成音轨', exact: true }).click()
      const player = page.getByRole('region', { name: '有声阅读播放器' })
      const audio = player.locator('audio')
      await expect.poll(() => audio.evaluate((element) => (element as HTMLAudioElement).readyState)).toBeGreaterThan(0)
      await expect.poll(() => audio.evaluate((element) => (element as HTMLAudioElement).currentSrc)).toBe(audioPath)
      await player.getByRole('button', { name: '播放有声阅读' }).click()
      const time = () => audio.evaluate((element) => (element as HTMLAudioElement).currentTime)
      await expect.poll(time).toBeGreaterThan(0.3)
      playbackTime = await time()
      await player.getByRole('button', { name: '暂停有声阅读' }).click()
      const section = page.locator('[id=' + JSON.stringify(cue.block) + ']')
      const paragraph = section.locator('[data-passage][data-lang=' + JSON.stringify(language) + '] p').first()
      await paragraph.scrollIntoViewIfNeeded()
      await paragraph.click({ position: { x: 18, y: 12 } })
      await expect(section).toHaveClass(/speaking/)
      await expect.poll(time).toBeGreaterThan(3)
      seekTime = await time()
      await expect.poll(() => page.evaluate(() => CSS.highlights.has('library-speech'))).toBe(true)
      highlighted = true
    } finally {
      await browser.close()
    }
    const pid = server?.pid ?? (previous?.address === address && previous?.edition === index.edition ? previous.pid : null)
    await writeFile(receiptPath, JSON.stringify({
      address, edition: index.edition, port, pid,
      language, audioPath, rangeStatus: range.status, durationSeconds: manifest.samples / manifest.rate,
      cues: manifest.cues.length, playbackTime, seekTime, block: cue.block, highlighted,
    }, null, 2))
    server?.unref()
    console.log('阅读器已验证', address)
  } catch (error) {
    server?.kill()
    throw error
  }
}
