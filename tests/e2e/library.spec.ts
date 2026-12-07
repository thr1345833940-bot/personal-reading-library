import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'

const home = './'
const chapter = './#/read/subsea-networks/light-underwater'
const toc = './#/book/subsea-networks'

async function read(page: Page) {
  await page.goto(chapter)
  await expect(page.getByRole('heading', { name: '海面之下，一束光', exact: true })).toBeVisible()
  await expect(page.locator('#message [data-passage] p').first()).toBeVisible()
}

async function selectText(page: Page, start: number, end: number) {
  await page.locator('#message [data-passage] p').first().evaluate((paragraph, bounds) => {
    const node = paragraph.firstChild!
    const range = document.createRange()
    range.setStart(node, bounds.start)
    range.setEnd(node, bounds.end)
    const selection = document.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
  }, { start, end })
}

async function jump(page: Page, label: string) {
  await page.getByRole('button', { name: '章节目录' }).click()
  await page.getByRole('dialog').getByRole('link', { name: label, exact: true }).click()
}

test('书库、分类、收藏与语义搜索落点', async ({ page }) => {
  await page.goto(home)
  await expect(page.getByRole('heading', { name: '我的书库' })).toBeVisible()
  await expect(page.locator('.book-card')).toHaveCount(3)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  const groups = page.getByRole('group', { name: '一级标签' })
  const secondary = page.getByRole('group', { name: '二级标签' })
  await expect(secondary.getByRole('button', { name: '全部主题', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await secondary.getByRole('button', { name: '城市', exact: true }).click()
  await expect(page.locator('.book-card')).toHaveCount(1)
  await secondary.getByRole('button', { name: '海底光缆', exact: true }).click()
  await expect(page.locator('.book-card')).toHaveCount(2)
  await secondary.getByRole('button', { name: '全部主题', exact: true }).click()
  await expect(page.locator('.book-card')).toHaveCount(3)
  await groups.getByRole('button', { name: '历史', exact: true }).click()
  await expect(page.locator('.book-card')).toHaveCount(2)
  await secondary.getByRole('button', { name: '铁路', exact: true }).click()
  await expect(page.locator('.book-card')).toHaveCount(1)
  const historyBook = page.locator('.book-card').filter({ has: page.getByRole('heading', { name: '时间的边界' }) })
  await expect(historyBook.locator('.cover-typographic')).toBeVisible()
  await secondary.getByRole('button', { name: '技术史', exact: true }).click()
  await expect(page.locator('.book-card')).toHaveCount(2)
  await expect(secondary.getByRole('button', { name: '铁路', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(secondary.getByRole('button', { name: '技术史', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await secondary.getByRole('button', { name: '铁路', exact: true }).click()
  await expect(page.locator('.book-card')).toHaveCount(1)
  await expect(page.locator('.book-card')).toContainText('海底的互联网')
  await groups.getByRole('button', { name: '技术', exact: true }).click()
  await expect(secondary.getByRole('button', { name: '全部主题', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.book-card')).toHaveCount(1)
  await page.getByRole('button', { name: '收藏《海底的互联网》', exact: true }).click()
  await page.getByRole('navigation', { name: '书库导航' }).getByRole('link', { name: '收藏', exact: true }).click()
  await expect(page.locator('.book-card')).toHaveCount(1)
  await expect(page.getByRole('heading', { name: '我的收藏' })).toBeVisible()
  const mobileSearch = page.getByRole('button', { name: '展开搜索' })
  if (await mobileSearch.isVisible()) await mobileSearch.click()
  const search = page.getByRole('searchbox', { name: '搜索书籍与正文' })
  await search.fill('二十万千米')
  await search.press('Enter')
  const result = page.getByRole('link', { name: /一次往返究竟有多远/ })
  await expect(result).toBeVisible()
  await result.click()
  await expect(page).toHaveURL(/time-of-flight/)
  await expect(page.locator('#time-of-flight').getByRole('heading')).toBeVisible()
})

test('书库卡片与文章目录显示中文正文字数和登记发布日期', async ({ page }) => {
  await page.goto(home)
  const card = page.locator('.book-card').filter({ has: page.getByRole('heading', { name: '海底的互联网', exact: true }) })
  const meta = card.locator('.book-meta')
  await expect(meta).toContainText(/中文正文 [\d,]+ 字/)
  await expect(meta.locator('time')).toHaveAttribute('datetime', '2026-11-29')
  const text = await meta.locator('span').first().innerText()
  await page.goto(toc)
  await expect(page.locator('.book-intro .book-meta').locator('span').first()).toHaveText(text)
  await expect(page.locator('.book-intro .book-meta')).toContainText('最近发布')
  await expect(page.locator('.book-intro .book-meta time')).toHaveText('2026-11-29')
})

test('未发布 EPUB 的书籍页不显示下载入口', async ({ page }) => {
  await page.goto(toc)
  await expect(page.getByRole('navigation', { name: '下载 EPUB' })).toHaveCount(0)
})

test('阅读进度、语种位置、Ruby 与双语布局', async ({ page }) => {
  await read(page)
  await jump(page, '玻璃怎样传递消息')
  await expect(page).toHaveURL(/\/glass$/)
  await page.evaluate(() => window.history.replaceState(null, '', '#/read/subsea-networks/light-underwater'))
  await page.reload()
  await expect.poll(() => page.locator('#glass').evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(120)
  await page.getByLabel('显示语言').selectOption('ja')
  await expect(page.getByRole('heading', { name: '海面の下を走る光', exact: true })).toBeVisible()
  await expect(page.locator('#glass ruby rt').first()).toBeVisible()
  await expect.poll(() => page.locator('#glass').evaluate((element) => Math.abs(element.getBoundingClientRect().top - 85))).toBeLessThan(65)
  await page.getByRole('button', { name: '阅读设置' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '深色' }).click()
  await dialog.getByRole('slider', { name: '字号' }).press('ArrowRight')
  await dialog.getByRole('slider', { name: '行距' }).press('ArrowRight')
  await dialog.getByLabel('日语振假名').uncheck()
  await dialog.getByRole('button', { name: '关闭' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('#glass [data-lang="ja"]')).toHaveCSS('font-size', '21px')
  await expect(page.locator('#glass [data-lang="ja"]')).toHaveCSS('line-height', '42px')
  await expect(page.locator('#glass ruby rt').first()).toBeHidden()
  await page.locator('#glass').getByRole('button', { name: '查询 ケーブル' }).first().click()
  await expect(page.getByRole('dialog').getByText('英语 · cable')).toBeVisible()
  await expect(page.getByRole('dialog').getByText(/讨论海缆的实体构造/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '收藏词汇', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await page.getByLabel('显示语言').selectOption('columns')
  await expect(page.locator('#glass [data-passage]')).toHaveCount(2)
  await expect(page.locator('#glass [data-lang="zh"]')).toBeVisible()
  const arrangement = await page.locator('#glass [data-passage]').evaluateAll((elements) => {
    const [zh, ja] = elements.map((element) => element.getBoundingClientRect())
    return !!zh && !!ja && (window.innerWidth > 720 ? zh.right < ja.left : zh.bottom < ja.top)
  })
  expect(arrangement).toBe(true)
  await page.getByLabel('显示语言').selectOption('with-zh')
  await page.locator('#glass').getByText('展开中文译文', { exact: true }).click()
  await expect(page.locator('#glass [data-lang="zh"]')).toBeVisible()
  await page.getByRole('link', { name: '返回书籍' }).click()
  await expect(page).toHaveURL(/\/book\/subsea-networks/)
  await expect(page.getByRole('link', { name: '继续阅读', exact: true })).toBeVisible()
  await page.goto('./#/notes')
  await page.getByRole('link', { name: '词汇复习' }).click()
  await expect(page.getByRole('heading', { name: 'ケーブル' })).toBeVisible()
  await page.getByRole('combobox', { name: '词汇', exact: true }).selectOption('review')
  await page.getByRole('button', { name: '显示释义' }).click()
  await expect(page.getByText('英语 · cable')).toBeVisible()
  await page.getByRole('button', { name: '记住了' }).click()
  await expect(page.getByRole('status').filter({ hasText: '1 天后复习' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '待复习词汇已完成' })).toBeVisible()
  await page.getByRole('combobox', { name: '词汇', exact: true }).selectOption('dictionary')
  const dictionarySearch = page.getByRole('searchbox', { name: '搜索词汇' })
  for (const word of ['がらす', 'ｶﾞﾗｽ', 'glas', '玻璃']) {
    await dictionarySearch.fill(word)
    await expect(page.getByRole('heading', { name: 'ガラス', exact: true })).toBeVisible()
    await expect(page.getByText('荷兰语 · glas', { exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: '收藏词汇', exact: true }).click()
  await page.getByRole('combobox', { name: '词汇', exact: true }).selectOption('starred')
  const newWord = page.locator('.study-terms li').filter({ has: page.getByRole('heading', { name: 'ガラス', exact: true }) })
  await newWord.getByRole('link', { name: '查看书内用例' }).click()
  await page.locator('.search-results').getByRole('link', { name: /ガラスで情報を運ぶ/ }).click()
  await expect(page).toHaveURL(/\/glass\?lang=ja/)
  await page.locator('#glass').getByRole('button', { name: '查询 ガラス' }).first().click()
  await expect(page.getByRole('dialog').getByText('这里指海底光纤内部传输光信号的玻璃材料。')).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('button', { name: '已收藏词汇' })).toBeVisible()
})

test('图片、公式、脚注与目录跳转', async ({ page }) => {
  await page.goto(toc)
  await page.getByRole('link', { name: '开始阅读' }).click()
  await jump(page, '地图上那条线的形状')
  await page.getByRole('button', { name: '放大图片' }).click()
  await expect(page.getByRole('dialog').getByText('书屿 · ImageGen 场景示意')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await expect(page.locator('#time-of-flight .katex')).toHaveCount(1)
  await expect(page.locator('#time-of-flight table')).toHaveCount(1)
  await page.locator('#glass .footnote-ref a').click()
  await expect(page).toHaveURL(/\/route$/)
  await page.getByRole('button', { name: '章节目录' }).click()
  await page.getByRole('dialog').getByRole('link', { name: '断线之后，网络如何绕路' }).click()
  await expect(page.getByRole('heading', { name: '断线之后，网络如何绕路', exact: true })).toBeVisible()
  const layout = page.locator('#layout-examples')
  await expect(layout.getByRole('table')).toBeVisible()
  await expect(layout.locator('pre code')).toContainText('status = online')
  await expect(layout.getByRole('button', { name: '放大图片' })).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  await page.getByRole('link', { name: /延伸阅读/ }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('为什么火车站的钟要一致')
  await page.getByRole('link', { name: '通勤时段与街道热暴露' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('第 3 篇：城市为何变热')
  await expect(page.getByRole('navigation', { name: '阅读路径' }).getByRole('link')).toHaveCount(2)
  await page.getByText('引用本章的章节', { exact: true }).click()
  await expect(page.getByRole('link', { name: /为什么火车站的钟要一致/ }).filter({ visible: true })).toHaveCount(2)
  await page.getByRole('link', { name: '返回原阅读位置' }).click()
  await expect(page).toHaveURL(/station-clocks\/timetable\?/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('为什么火车站的钟要一致')
  await page.getByRole('link', { name: '返回原阅读位置' }).click()
  await expect(page).toHaveURL(/network-resilience\/redundancy/)
})

test('选区高亮、笔记、书签与新浏览器备份恢复', async ({ page, browser }, info) => {
  await read(page)
  await selectText(page, 0, 4)
  await page.getByRole('button', { name: '高亮', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: '高亮已保存' })).toBeVisible()
  await selectText(page, 6, 12)
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  const editor = page.getByRole('dialog')
  await editor.getByLabel('笔记分类').selectOption('fact')
  await editor.getByLabel('笔记内容').fill('核对光纤通信的资料来源')
  await editor.getByRole('button', { name: '保存标注' }).click()
  await expect(page.getByRole('status').filter({ hasText: '笔记已保存' })).toBeVisible()
  await page.getByRole('button', { name: '添加书签' }).click()
  await expect(page.getByRole('status').filter({ hasText: '书签已保存' })).toBeVisible()
  await page.goto('./#/notes')
  const cards = page.locator('.note-card')
  const onlyStarred = page.getByRole('checkbox', { name: '只看收藏' })
  await expect(cards).toHaveCount(3)
  const bookmark = cards.filter({ has: page.getByText('书签', { exact: true }) })
  await bookmark.getByRole('button', { name: '收藏', exact: true }).click()
  await cards.filter({ hasText: '核对光纤通信的资料来源' }).getByRole('button', { name: '收藏', exact: true }).click()
  await onlyStarred.check()
  await expect(cards).toHaveCount(2)
  await page.getByLabel('类型').selectOption('fact')
  await expect(cards).toHaveCount(1)
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await page.getByRole('dialog').getByLabel('笔记内容').fill('核对光纤通信的资料与单位')
  await page.getByRole('button', { name: '保存标注' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const favorite = cards.filter({ hasText: '核对光纤通信的资料与单位' }).getByRole('button', { name: '收藏', exact: true })
  await expect(favorite).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await onlyStarred.check()
  await expect(cards).toHaveCount(2)
  await page.getByLabel('类型').selectOption('fact')
  const tasksDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出研究任务' }).click()
  const exported = JSON.parse(await readFile((await (await tasksDownload).path())!, 'utf8'))
  expect(exported).toMatchObject({ format: 'shuyu-research-tasks', tasks: [{ category: 'fact',
    note: '核对光纤通信的资料与单位', anchor: { bookId: 'subsea-networks', blockId: 'message' } }] })
  await favorite.click()
  await expect(page.getByRole('heading', { name: '没有匹配的标注' })).toBeVisible()
  await onlyStarred.uncheck()
  await expect(favorite).toHaveAttribute('aria-pressed', 'false')
  await favorite.click()
  await onlyStarred.check()
  const resultFile = {
    name: 'research-results.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
      format: 'shuyu-research-results', version: 1,
      results: [{ id: exported.tasks[0].id, basedOn: exported.tasks[0].updatedAt,
        outcome: { summary: '用 ITU 的海底光缆建议书复核计量单位。', sources: [{ title: 'ITU 建议书', url: 'https://www.itu.int/rec/T-REC-G.971' }] } }],
    })),
  }
  const resultInput = page.getByLabel('选择研究结果文件')
  await resultInput.setInputFiles(resultFile)
  await expect(page.getByRole('status').filter({ hasText: '已导入 1 条研究结果' })).toBeVisible()
  await page.getByText('研究结果', { exact: true }).click()
  await expect(page.getByRole('link', { name: 'ITU 建议书' })).toBeVisible()
  await resultInput.setInputFiles(resultFile)
  await expect(page.getByRole('status').filter({ hasText: '另有 1 条任务已变更' })).toBeVisible()
  await page.getByRole('button', { name: '标记完成' }).click()
  await expect(page.getByRole('button', { name: '导出研究任务' })).toBeDisabled()
  await page.getByLabel('处理状态').selectOption('done')
  await expect(page.locator('.note-card')).toHaveCount(1)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出备份' }).click()
  const download = await downloadPromise
  const file = info.outputPath('demo.library-backup.json')
  await download.saveAs(file)
  const newContext = await browser.newContext({ baseURL: info.project.use.baseURL })
  try {
    const imported = await newContext.newPage()
    await imported.goto('./#/notes')
    await imported.getByLabel('选择备份文件').setInputFiles(file)
    await expect(imported.locator('.note-card')).toHaveCount(3)
    await imported.getByRole('checkbox', { name: '只看收藏' }).check()
    await expect(imported.locator('.note-card')).toHaveCount(2)
    await expect(imported.getByText('核对光纤通信的资料与单位')).toBeVisible()
    await imported.getByText('研究结果', { exact: true }).click()
    await expect(imported.getByText('用 ITU 的海底光缆建议书复核计量单位。')).toBeVisible()
    await imported.locator('.note-card').filter({ hasText: '核对光纤通信的资料与单位' }).getByRole('link', { name: '查看原文' }).click()
    await expect(imported).toHaveURL(/\/message\?note=/)
    await expect(imported.locator('#message .block-note-count')).toHaveText('3')
    const highlight = await imported.evaluate(() => CSS.highlights?.get('library-focused-note')?.size ?? null)
    if (highlight !== null) expect(highlight).toBe(1)
  } finally {
    await newContext.close()
  }
})

test('公开章节可分享，编辑批注、个人笔记及写作指引保持本地并可备份', async ({ page, browser }, info) => {
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('http') && !['GET', 'HEAD'].includes(request.method())) writes.push(request.method())
  })
  await page.route('**/legacy-editorial-test', (route) => route.fulfill({ contentType: 'text/html', body: '<title>旧版数据</title>' }))
  await page.goto('./legacy-editorial-test')
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const opening = indexedDB.open('shuyu-personal-library', 1)
    opening.onerror = () => reject(opening.error)
    opening.onupgradeneeded = () => {
      for (const store of ['progress', 'bookState', 'preferences', 'annotations', 'vocabulary', 'speech']) {
        opening.result.createObjectStore(store, { keyPath: 'id' })
      }
      opening.transaction!.objectStore('annotations').put({
        id: crypto.randomUUID(), kind: 'note', category: 'note', body: '旧版私人的笔记',
        anchor: { bookId: 'subsea-networks', chapterId: 'light-underwater', blockId: 'message', language: 'zh',
          version: '0'.repeat(64), quote: '私人引用', prefix: '', suffix: '', start: 0, fraction: 0 },
        createdAt: 1, updatedAt: 1,
      })
    }
    opening.onsuccess = () => { opening.result.close(); resolve() }
  }))

  await read(page)
  await selectText(page, 0, 8)
  await page.getByRole('button', { name: '给 AI 批注', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '给 AI 的批注' })
  await expect(editor.getByRole('combobox').getByRole('option', { name: '写得好，值得保留' })).toHaveCount(1)
  await editor.getByRole('combobox').selectOption('expand')
  await editor.getByRole('textbox', { name: '补充说明' }).fill('补充从东京送出邮件的具体过程。')
  await editor.getByRole('button', { name: '保存给 AI 的批注' }).click()
  await expect(page.getByRole('status').filter({ hasText: '给 AI 的批注已保存' })).toBeVisible()
  await page.goto('./#/notes')
  await expect(page.locator('.note-card')).toHaveCount(1)
  await expect(page.getByText('旧版私人的笔记')).toBeVisible()
  await page.getByRole('link', { name: '给 AI 的批注', exact: true }).click()
  const item = page.locator('.note-card')
  await expect(item.getByText('补充从东京送出邮件的具体过程。')).toBeVisible()
  await expect(item.getByText('需要展开')).toBeVisible()
  let download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出编辑批注' }).click()
  const exported = JSON.parse(await readFile((await (await download).path())!, 'utf8'))
  expect(exported).toMatchObject({ format: 'shuyu-editorial-feedback', feedback: [{
    category: 'expand', status: 'open', comment: '补充从东京送出邮件的具体过程。',
    anchor: { bookId: 'subsea-networks', chapterId: 'light-underwater', blockId: 'message', language: 'zh', version: expect.stringMatching(/^[a-f0-9]{64}$/) },
  }] })
  expect(JSON.stringify(exported)).not.toContain('旧版私人的笔记')

  await item.getByRole('link', { name: '查看原文' }).click()
  await expect(page).toHaveURL(/\/message\?note=/)
  const sharedPassage = page.url()
  await expect(page.locator('main .notice').getByText(/需要展开/)).toBeVisible()
  const highlight = await page.evaluate(() => CSS.highlights ? CSS.highlights.get('library-focused-note')?.size ?? 0 : null)
  if (highlight !== null) expect(highlight).toBe(1)
  await page.locator('main').getByRole('link', { name: '给 AI 的批注' }).click()
  await page.getByRole('button', { name: '提炼为长期指引' }).click()
  const rule = '讲解技术时，用一条具体场景串起系统。'
  await page.getByRole('dialog').getByRole('textbox').fill(rule)
  await page.getByRole('button', { name: '保存写作指引' }).click()
  await expect(page.locator('.note-card')).toHaveText(new RegExp(rule))
  download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出写作指引' }).click()
  const guidance = JSON.parse(await readFile((await (await download).path())!, 'utf8'))
  expect(guidance).toMatchObject({ format: 'shuyu-writing-guidance', rules: [{ text: rule }] })
  expect(guidance).not.toHaveProperty('feedback')

  await page.getByRole('navigation', { name: '编辑工作区' }).getByRole('button', { name: '编辑批注', exact: true }).click()
  await page.getByRole('button', { name: '标记已处理' }).click()
  await expect(page.getByRole('button', { name: '导出编辑批注' })).toBeDisabled()
  await page.goto('./#/notes')
  download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出备份' }).click()
  const backup = info.outputPath('editorial.library-backup.json')
  await (await download).saveAs(backup)
  const context = await browser.newContext({ baseURL: info.project.use.baseURL })
  try {
    const imported = await context.newPage()
    await imported.goto(sharedPassage)
    await expect(imported.getByRole('heading', { name: '海面之下，一束光', exact: true })).toBeVisible()
    await expect(imported.locator('#message [data-passage] p').first()).toBeVisible()
    await expect(imported.locator('main .notice').filter({ hasText: '给 AI 的批注' })).toHaveCount(0)
    await imported.goto('./#/editorial')
    await expect(imported.getByRole('heading', { name: '没有匹配的编辑批注' })).toBeVisible()
    await imported.getByRole('button', { name: '长期写作指引' }).click()
    await expect(imported.getByRole('heading', { name: '还没有长期写作指引' })).toBeVisible()
    await imported.goto('./#/notes')
    await expect(imported.getByRole('heading', { name: '还没有标注' })).toBeVisible()
    await expect(imported.getByRole('button', { name: '同步个人数据' })).toHaveCount(0)
    await imported.getByLabel('选择备份文件').setInputFiles(backup)
    await expect(imported.getByText('旧版私人的笔记')).toBeVisible()
    await imported.getByRole('link', { name: '给 AI 的批注' }).click()
    await expect(imported.getByRole('heading', { name: '给 AI 的批注' })).toBeVisible()
    await imported.getByRole('combobox', { name: '处理状态' }).selectOption('done')
    await expect(imported.getByText('补充从东京送出邮件的具体过程。')).toBeVisible()
    await imported.getByRole('button', { name: '长期写作指引' }).click()
    await expect(imported.getByText(rule, { exact: true })).toBeVisible()
    expect(writes).toEqual([])
  } finally {
    await context.close()
  }
})

test('语音控制通过引擎契约，并按语言独立记录断点', async ({ page }) => {
  await page.addInitScript(() => {
    const voices = [
      { lang: 'zh-CN', localService: true, name: 'Test Chinese', voiceURI: 'test-zh', default: false },
      { lang: 'ja-JP', localService: true, name: 'Test Japanese', voiceURI: 'test-ja', default: false },
    ]
    let active: { lang: string; rate: number; text: string; onstart?: () => void; onend?: () => void; onboundary?: (value: { charIndex: number }) => void } | undefined
    const requests: { lang: string; rate: number; text: string }[] = []
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: class {
      constructor(public text: string) {}
    } })
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => voices,
      speak: (request: NonNullable<typeof active>) => {
        active = request
        requests.push({ lang: request.lang, rate: request.rate, text: request.text })
        queueMicrotask(() => request.onstart?.())
      },
      cancel: () => { active = undefined },
    } })
    Object.defineProperty(window, '__testSpeech', { value: {
      requests,
      boundary: () => active?.onboundary?.({ charIndex: 6 }),
      end: () => active?.onend?.(),
    } })
  })
  await read(page)
  await page.getByRole('button', { name: '语音朗读', exact: true }).click()
  await page.getByLabel('朗读语言').selectOption('ja')
  await page.getByLabel('朗读倍速').selectOption('1.3')
  await page.getByRole('button', { name: '开始朗读', exact: true }).click()
  const player = page.getByRole('region', { name: '语音播放器' })
  await expect(player).toHaveAttribute('data-speech-state', 'playing')
  await expect(page.locator('#message')).toHaveClass(/speaking/)
  const requests = await page.evaluate(() => (window as unknown as { __testSpeech: { requests: unknown[] } }).__testSpeech.requests)
  expect(requests[0]).toMatchObject({ lang: 'ja-JP', rate: 1.3, text: expect.stringContaining('東京') })
  await page.evaluate(() => (window as unknown as { __testSpeech: { boundary(): void } }).__testSpeech.boundary())
  await page.getByRole('button', { name: '暂停朗读' }).click()
  await expect(player).toHaveAttribute('data-speech-state', 'paused')
  await page.getByRole('button', { name: '继续朗读' }).click()
  await expect(player).toHaveAttribute('data-speech-state', 'playing')
  await page.evaluate(() => (window as unknown as { __testSpeech: { end(): void } }).__testSpeech.end())
  await expect.poll(() => page.evaluate(() => (window as unknown as { __testSpeech: { requests: unknown[] } }).__testSpeech.requests.length)).toBeGreaterThanOrEqual(3)
  await page.getByRole('button', { name: '下一段', exact: true }).click()
  await expect(page.locator('#glass')).toHaveClass(/speaking/)
  await expect(page.getByLabel('显示语言')).toHaveValue('zh')
  await page.getByLabel('显示语言').selectOption('ja')
  const highlighting = await page.evaluate(() => CSS.highlights ? CSS.highlights.get('library-speech')?.size ?? 0 : null)
  if (highlighting !== null) expect(highlighting).toBe(1)
  await player.getByText('更多播放选项', { exact: true }).click()
  await player.getByLabel('循环').selectOption('sentence')
  const latestText = () => page.evaluate(() => (window as unknown as { __testSpeech: { requests: { text: string }[] } }).__testSpeech.requests.at(-1)?.text)
  const repeat = await latestText()
  await page.evaluate(() => (window as unknown as { __testSpeech: { end(): void } }).__testSpeech.end())
  expect(await latestText()).toBe(repeat)
  await player.getByRole('button', { name: '下一句', exact: true }).click()
  expect(await latestText()).not.toBe(repeat)
  await player.getByRole('button', { name: '仅收听' }).click()
  const listening = page.getByRole('dialog', { name: '仅收听' })
  await expect(listening.getByRole('img')).toBeVisible()
  await expect(listening.getByRole('region', { name: '语音播放器' })).toHaveAttribute('data-speech-state', 'playing')
  await listening.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('button', { name: '停止朗读' }).click()
  await expect(player).toHaveAttribute('data-speech-state', 'idle')
  await expect(page.getByLabel('显示语言')).toHaveValue('ja')
})
