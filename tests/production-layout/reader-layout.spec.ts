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
    oversized: [...document.querySelectorAll('.chapter-article, .language-section, .figure figcaption')]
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
})

for (const book of books) {
  for (const chapter of book.chapters) {
    test(`${book.id}/${chapter.id} 的全部阅读模式、页眉与宽度`, async ({ page, browserName, isMobile }) => {
      if (chapter.id === book.chapters[0]!.id) {
        await page.goto(`./#/book/${book.id}`)
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(book.title.zh)
        await expect(page.getByRole('list', { name: '书籍标签' })).toBeVisible()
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
