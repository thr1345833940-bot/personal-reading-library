import { expect, test } from '@playwright/test'
import { scrollReader } from '../reader-scroll'

const chapter = './#/read/subsea-networks/network-resilience'

test('长图片署名、宽表格和最大字号在全部阅读模式内保持页面宽度', async ({ page }) => {
  await page.goto(chapter)
  await expect(page.locator('.chapter-article')).toBeVisible()
  await page.getByRole('button', { name: '阅读设置', exact: true }).click()
  await page.getByRole('slider', { name: /字号/ }).press('End')
  await page.getByRole('slider', { name: /行距/ }).press('End')
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
  for (const mode of ['zh', 'ja', 'paired', 'columns', 'with-zh']) {
    await page.getByRole('combobox', { name: '显示语言', exact: true }).selectOption(mode)
    await expect(page.locator('.reader-shell')).toHaveClass(`reader-shell mode-${mode}`)
    await expect(page.locator('.reader-header')).toHaveAttribute('data-hidden', 'false')
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth,
      article: document.querySelector('.chapter-article')!.getBoundingClientRect().width,
    }))
    expect(dimensions.page, mode).toBeLessThanOrEqual(dimensions.viewport + 1)
    expect(dimensions.article, mode).toBeLessThan(dimensions.viewport)
  }
  await page.setViewportSize({ width: 280, height: 740 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
})

test('阅读页眉下滑隐藏、上滑和键盘操作显示，正文不跳动', async ({ page, browserName, isMobile }) => {
  const mobileWebKit = browserName === 'webkit' && isMobile
  await page.goto(chapter)
  const header = page.locator('.reader-header')
  await expect(page.locator('.chapter-article')).toBeVisible()
  await expect(header).toHaveAttribute('data-hidden', 'false')
  const articleTop = () => page.locator('.chapter-article').evaluate((element) => element.getBoundingClientRect().top + scrollY)
  const before = await articleTop()
  await scrollReader(page, 800, mobileWebKit)
  await expect(header).toHaveAttribute('data-hidden', 'true')
  await expect.poll(() => header.evaluate((element) => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0)
  expect(await articleTop()).toBeCloseTo(before, 0)
  await scrollReader(page, -120, mobileWebKit)
  await expect(header).toHaveAttribute('data-hidden', 'false')
  await expect.poll(() => header.evaluate((element) => element.getBoundingClientRect().top)).toBe(0)
  await scrollReader(page, 160, mobileWebKit)
  await expect(header).toHaveAttribute('data-hidden', 'true')
  await page.keyboard.press('Tab')
  await expect(header).toHaveAttribute('data-hidden', 'false')
  await page.getByRole('button', { name: '阅读设置', exact: true }).click()
  await page.evaluate(() => window.scrollBy(0, 180))
  await expect(header).toHaveAttribute('data-hidden', 'false')
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
  await scrollReader(page, 180, mobileWebKit)
  await expect(header).toHaveAttribute('data-hidden', 'true')
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(header).toHaveAttribute('data-hidden', 'false')
})
