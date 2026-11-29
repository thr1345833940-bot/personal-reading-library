import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

test('已保存书籍可以在网站网络中断后重新打开', async ({ page }) => {
  let disconnected = false
  const media: Record<string, string> = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
  }
  const prefix = '/personal-reading-library/'
  const server = createServer(async (request, response) => {
    if (disconnected) { request.socket.destroy(); return }
    const pathname = new URL(request.url!, 'http://localhost').pathname
    const relative = pathname.startsWith(prefix) ? pathname.slice(prefix.length) || 'index.html' : ''
    if (!relative || relative.includes('..')) { response.writeHead(404).end(); return }
    try {
      const file = await readFile(join('dist', relative))
      response.writeHead(200, { 'content-type': media[extname(relative)] ?? 'application/octet-stream' }).end(file)
    } catch { response.writeHead(404).end() }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const listener = server.address()
  if (!listener || typeof listener === 'string') throw new Error('Offline test server was not started')
  try {
    await page.goto(`http://127.0.0.1:${listener.port}${prefix}#/book/subsea-networks`)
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
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
