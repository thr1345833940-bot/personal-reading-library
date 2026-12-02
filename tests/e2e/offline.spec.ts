import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

test('已保存书籍支持离线重开、中日搜索及区块跳转', async ({ page, context }) => {
  let disconnected = false
  const media: Record<string, string> = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
  }
  const prefix = '/personal-reading-library/'
  const server = createServer(async (request, response) => {
    if (disconnected) return
    const pathname = new URL(request.url!, 'http://localhost').pathname
    const relative = pathname.startsWith(prefix) ? pathname.slice(prefix.length) || 'index.html' : ''
    if (!relative || relative.includes('..')) { response.writeHead(404).end(); return }
    try {
      const file = await readFile(join('dist-fixtures', relative))
      response.writeHead(200, { 'content-type': media[extname(relative)] ?? 'application/octet-stream' }).end(file)
    } catch { response.writeHead(404).end() }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const listener = server.address()
  if (!listener || typeof listener === 'string') throw new Error('Offline test server was not started')
  const base = `http://127.0.0.1:${listener.port}${prefix}`
  const lookup = (query: string) => page.goto(base + '#/library?q=' + encodeURIComponent(query))
  const results = page.locator('.search-results')
  try {
    await page.goto(base + '#/book/subsea-networks')
    await page.getByRole('button', { name: '保存供离线阅读' }).click()
    await expect(page.getByRole('status').filter({ hasText: '内容已保存在此设备' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
    disconnected = true
    await page.reload()
    await expect(page.getByRole('heading', { name: '海底的互联网' })).toBeVisible()
    await expect(page.getByRole('button', { name: '移除离线副本' })).toBeVisible()
    await page.locator('.featured-actions a').first().click()
    await expect(page.getByRole('heading', { name: '玻璃怎样传递消息' })).toBeVisible()
    await page.getByLabel('显示语言').selectOption('ja')
    await expect(page.locator('#glass ruby rt').first()).toBeVisible()

    await lookup('二十万千米')
    await expect(results.getByText('离线搜索 · 仅搜索本机已保存的书籍')).toBeVisible({ timeout: 10_000 })
    await expect(results.getByRole('link', { name: /一次往返究竟有多远/ })).toBeVisible()

    await context.setOffline(true)
    await lookup('二十万キロメートル')
    await results.getByRole('link', { name: /往復には/ }).click()
    await expect(page).toHaveURL(/time-of-flight\?lang=ja$/)
    await expect(page.locator('#time-of-flight [data-lang="ja"]')).toBeVisible()

    await lookup('ヒートアイランド')
    await expect(results.getByText('没有匹配的正文。')).toBeVisible()
    disconnected = false
    await context.setOffline(false)
    await expect(results.getByRole('link').filter({ hasText: '城市为何变热' }).first()).toBeVisible()

    await page.goto(base + '#/book/subsea-networks')
    await page.getByRole('button', { name: '移除离线副本' }).click()
    await expect(page.getByRole('status').filter({ hasText: '已移除离线副本' })).toBeVisible()
    await context.setOffline(true)
    await lookup('二十万千米')
    await expect(results.getByText('本机还没有已保存的离线书籍。')).toBeVisible()
    await expect(results.getByRole('link')).toHaveCount(0)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
