import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Book } from '../../src/lib/content-types'
import { scrollReader } from '../reader-scroll'

const { books } = JSON.parse(readFileSync('dist/library/catalog.json', 'utf8')) as { books: Book[] }

async function checkWidth(page: Page, label: string) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth,
    oversized: [...document.querySelectorAll('.chapter-article, .language-section, .figure figcaption, .series-entry, .series-context')]
      .filter((element) => element.getBoundingClientRect().width > document.documentElement.clientWidth)
      .map((element) => element.className || element.tagName),
  }))
  expect(dimensions.page, JSON.stringify({ label, ...dimensions })).toBeLessThanOrEqual(dimensions.viewport + 1)
  expect(dimensions.oversized, label).toEqual([])
}

test('真实书库的主题标签和筛选控件不产生横向溢出', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('group', { name: '二级标签' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: '二级标签' })).toHaveCount(0)
  await checkWidth(page, '书库')
  await page.getByRole('button', { name: '筛选' }).click()
  await page.getByRole('combobox', { name: '系列', exact: true }).selectOption('在路上的人')
  await expect(page.locator('.book-card')).toHaveCount(2)
  await expect(page.getByRole('link', { name: '查看系列目录' })).toHaveCount(0)
  await checkWidth(page, '旧系列筛选')
  await page.getByRole('combobox', { name: '系列', exact: true }).selectOption('战败之后：日本社会的瓦解、重建与稳定·专题')
  await expect(page.locator('.book-card')).toHaveCount(1)
  await checkWidth(page, '长系列名筛选')
})

test('地球深时的长系列目录可跳到第零篇、第一篇和末篇', async ({ page }) => {
  await page.goto('./#/series/earth-deep-time')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('地球深时：从碎片证据到行星史')
  await expect(page.getByText('已上架 16 / 16 篇')).toBeVisible()
  const entries = page.getByRole('list', { name: '系列篇目' }).getByRole('link')
  await expect(entries).toHaveCount(16)
  await expect(entries.first()).toHaveAttribute('href', '#/read/geologic-time-readable/main')
  await expect(entries.last()).toHaveAttribute('href', '#/read/calymmian-stratified-oceans/main')
  await expect(entries.first()).toContainText('第 0 篇')
  await expect(entries.nth(1)).toHaveAttribute('href', '#/read/earth-became-a-planet/main')
  await expect(entries.nth(1)).toContainText('第 1 篇')
  const third = books.find((book) => book.id === 'acasta-early-crust')!
  await expect(entries.nth(3)).toHaveAttribute('href', '#/read/acasta-early-crust/main')
  await expect(entries.nth(3).locator('.book-meta')).toContainText('中文正文 ' + third.chapters.reduce((sum, chapter) => sum + chapter.characters, 0).toLocaleString('zh-CN') + ' 字')
  await expect(entries.nth(3).locator('time')).toHaveAttribute('datetime', third.latestPublished ?? third.published)
  await checkWidth(page, '地球深时系列目录')
  await entries.first().click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('第 0 篇：')
  await page.getByRole('navigation', { name: '系列篇目导航' }).getByRole('link', { name: /下一篇.*第 1 篇/ }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('第 1 篇：地球如何成为一颗行星')
  await expect(page.getByRole('navigation', { name: '系列篇目导航' }).getByRole('link', { name: /上一篇.*第 0 篇/ })).toHaveAttribute('href', '#/read/geologic-time-readable/main')
  await page.goto('./#/series/earth-deep-time')
  await entries.last().click()
  const lastBook = books.find((book) => book.id === 'calymmian-stratified-oceans')!
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('第 15 篇：' + lastBook.title.zh)
  const neighbours = page.getByRole('navigation', { name: '系列篇目导航' })
  await expect(neighbours.getByRole('link', { name: /上一篇.*第 14 篇/ })).toHaveAttribute('href', '#/read/statherian-nuna-assembly/main')
  await expect(neighbours.getByRole('link', { name: /下一篇/ })).toHaveCount(0)
})

for (const book of books) {
  for (const chapter of book.chapters) {
    test(`${book.id}/${chapter.id} 的全部阅读模式、页眉与宽度`, async ({ page, browserName, isMobile }) => {
      if (chapter.id === book.chapters[0]!.id) {
        await page.goto(`./#/book/${book.id}`)
        await expect(page.getByRole('heading', { level: 1 })).toContainText(book.title.zh)
        const meta = page.locator('.book-intro .book-meta')
        const characters = book.chapters.reduce((sum, chapter) => sum + chapter.characters, 0)
        expect(characters).toBeGreaterThan(0)
        await expect(meta).toContainText('中文正文 ' + characters.toLocaleString('zh-CN') + ' 字')
        await expect(meta).toContainText('最近发布')
        await expect(meta.locator('time')).toHaveAttribute('datetime', book.latestPublished ?? book.published)
        await expect(page.locator('.book-intro .category')).toHaveText(book.tags.filter((tag) => !tag.parent).map((tag) => tag.label))
        const tags = page.getByRole('list', { name: '书籍标签' })
        const topics = book.tags.filter((tag) => tag.parent).map((tag) => tag.label)
        if (topics.length) await expect(tags.getByRole('listitem')).toHaveText(topics)
        else await expect(tags).toHaveCount(0)
        await checkWidth(page, book.id + ' 目录')
      }
      await page.goto(`./#/read/${book.id}/${chapter.id}`)
      await expect(page.locator('.chapter-article')).toBeVisible()
      const modes = chapter.hasJapanese ? ['zh', 'ja', 'paired', 'columns', 'with-zh'] : ['zh']
      for (const mode of modes) {
        await page.getByRole('combobox', { name: '显示语言', exact: true }).selectOption(mode)
        await expect(page.locator('.reader-shell')).toHaveClass(`reader-shell mode-${mode}`)
        await checkWidth(page, `${book.id}/${chapter.id} ${mode}`)
      }
      const header = page.locator('.reader-header')
      // Leave the select before scrolling, just as a reader returns to the text.
      await page.locator('.chapter-heading h1').click()
      await scrollReader(page, 900, browserName === 'webkit' && isMobile)
      await expect(header).toHaveAttribute('data-hidden', 'true')
      await scrollReader(page, -120, browserName === 'webkit' && isMobile)
      await expect(header).toHaveAttribute('data-hidden', 'false')
    })
  }
}
