import { expect, test } from '@playwright/test'

const route = '#/read/geologic-time-readable/main'
const path = 'audio/catalog/geologic-time-readable/main/zh.json'

test('real MP3 playback, seeking, text sync, and recovery', async ({ page, request }) => {
  const index = await (await request.get(path)).json()
  const prefix = 'audio/editions/' + index.edition + '/'
  const manifest = await (await request.get(prefix + 'player.json')).json()
  const range = await request.get(prefix + 'audio.mp3', { headers: { Range: 'bytes=1024-2047' } })
  expect(range.status()).toBe(206)
  expect((await range.body()).length).toBe(1024)

  await page.goto('./' + route)
  await page.getByRole('button', { name: '打开预生成音轨' }).click()
  const player = page.getByRole('region', { name: '有声阅读播放器' })
  const audio = player.locator('audio')
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.readyState)).toBeGreaterThan(0)
  await player.getByRole('button', { name: '播放有声阅读' }).click()
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0.3)
  await player.getByLabel('有声倍速').selectOption('1.5')
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.playbackRate)).toBe(1.5)
  await player.getByRole('button', { name: '暂停有声阅读' }).click()

  // Pointer input to a native range control exercises the same media seek path on touch and desktop.
  const slider = await player.getByRole('slider').boundingBox()
  expect(slider).not.toBeNull()
  await player.getByRole('slider').click({ position: { x: slider!.width * 0.7, y: slider!.height / 2 } })
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(manifest.samples / manifest.rate / 2)
  const afterScrub = await audio.evaluate((element: HTMLAudioElement) => element.currentTime)
  await player.getByRole('button', { name: '播放有声阅读' }).click()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400)
  await player.getByRole('button', { name: '暂停有声阅读' }).click()

  const cue = manifest.cues.find((item: { block: string; from: number }) => item.from > 3 * manifest.rate)
  const passage = page.locator(`[id="${cue.block}"] [data-passage][data-lang="zh"]`)
  const paragraph = passage.locator('p').first()
  await paragraph.scrollIntoViewIfNeeded()
  const box = await paragraph.boundingBox()
  await paragraph.click({ position: { x: Math.min(box!.width / 3, 75), y: 12 } })
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeLessThan(afterScrub - 10)
  const saved = await audio.evaluate((element: HTMLAudioElement) => element.currentTime)
  const matchingCue = manifest.cues.findLast((item: { from: number }) => item.from / manifest.rate <= saved + 0.08)
  expect(matchingCue?.block ?? manifest.cues[0].block).toBe(cue.block)
  if (await page.evaluate(() => 'highlights' in CSS)) {
    await expect.poll(() => page.evaluate(() => CSS.highlights.has('library-speech'))).toBe(true)
  }
  await expect(page.locator('.semantic-block.speaking')).toHaveAttribute('id', cue.block)

  await page.reload()
  await page.getByRole('button', { name: '有声阅读 · 预生成音轨', exact: true }).click()
  await expect.poll(async () => Math.abs(await audio.evaluate((element: HTMLAudioElement) => element.currentTime) - saved)).toBeLessThan(1)
  await expect(audio).toHaveJSProperty('paused', true)
  await player.getByLabel('有声版本').selectOption('ja')
  await expect(page.locator('.chapter-heading h1')).toHaveAttribute('lang', 'ja')
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.readyState)).toBeGreaterThan(0)
  await player.getByRole('button', { name: '播放有声阅读' }).click()
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0.3)
})

test('an obsolete timeline is hidden while regular reader remains available', async ({ page }) => {
  await page.route('**/audio/editions/*/player.json', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    json.blocks[0].revision = 'old'
    await route.fulfill({ response, json })
  })
  const checked = page.waitForResponse((response) => response.url().includes('/player.json'))
  await page.goto('./' + route)
  await checked
  await expect(page.getByRole('button', { name: '语音朗读', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '有声阅读 · 预生成音轨', exact: true })).toHaveCount(0)
})

test('the technical Chinese article plays and seeks to one of its later sections', async ({ page, request }) => {
  const prefix = 'audio/catalog/earth-became-a-planet/main/zh.json'
  const index = await (await request.get(prefix)).json()
  const manifest = await (await request.get('audio/editions/' + index.edition + '/player.json')).json()
  const cue = manifest.cues[Math.floor(manifest.cues.length * 0.65)]
  await page.goto('./#/read/earth-became-a-planet/main')
  await page.getByRole('button', { name: '有声阅读 · 预生成音轨', exact: true }).click()
  const audio = page.getByRole('region', { name: '有声阅读播放器' }).locator('audio')
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.readyState)).toBeGreaterThan(0)
  const section = page.locator(`[id="${cue.block}"]`)
  const body = section.locator('[data-passage] p').first()
  await body.scrollIntoViewIfNeeded()
  await body.click({ position: { x: 18, y: 12 } })
  await expect(section).toHaveClass(/speaking/)
  const time = await audio.evaluate((element: HTMLAudioElement) => element.currentTime)
  expect(time).toBeGreaterThan(60)
  await page.getByRole('button', { name: '播放有声阅读' }).click()
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(time + 0.3)
})

test('a paragraph opens its pre-generated track and live speech is an explicit switch', async ({ page }) => {
  await page.goto('./#/read/earth-became-a-planet/main')
  const section = page.locator('#earth-age-history')
  const locate = section.getByRole('button', { name: '有声定位到此段' })
  await locate.press('Enter')
  const player = page.getByRole('region', { name: '有声阅读播放器' })
  const media = player.locator('audio')
  await expect.poll(() => media.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(60)
  await expect(media).toHaveAttribute('src', /\/audio\/editions\/.+\/audio\.mp3$/)
  await player.getByRole('button', { name: '切换到即时朗读' }).click()
  await expect(page.getByRole('region', { name: '语音播放器' })).toBeVisible()
})
