import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import sharp from 'sharp'
import { epubLanguages, writeEpubs } from '../scripts/epub'
import type { Book, Chapter, Media, Passage } from '../src/lib/content-types'

function passage(html: string): Passage {
  return { html, text: '', heading: null, version: 'test' }
}

const media: Media = {
  id: 'cover', src: 'cover.png', small: 'cover.png', width: 24, height: 24,
  alt: { zh: '示意图', ja: 'イメージ' }, caption: { zh: '图注', ja: '図の説明' },
  credit: '测试绘制', sourceUrl: 'https://example.org/?a=1&b=2',
}
const book: Book = {
  id: 'example', title: { zh: '书 & 图', ja: '電子書籍' }, description: { zh: '一句简介' },
  tags: [{ id: 'test', label: '测试' }, { id: 'illustrations', label: '插图', parent: 'test' }],
  published: '2026-11-29', cover: media, featured: false, chapters: [],
}
const chapter: Chapter = {
  bookId: book.id, id: 'one', title: { zh: '第一章', ja: '第一章' }, description: '示例',
  sources: [{ id: 'source', title: '文献', publisher: '机构', url: 'https://example.org/source' }],
  blocks: [{
    id: 'begin', translation: 'stale', figures: [media], glossaryContext: {},
    links: [{ book: book.id, chapter: 'two', label: '跳到下一章', block: 'end' }, { book: 'other', chapter: 'three', label: '其他书' }],
    zh: passage(`<p>正文<sup class="footnote-ref"><a id="ref" href="#note">[1]</a></sup> &
<a href="#/read/example/two/end">正文关联</a> <a href="#unknown">保留连接文字</a>.</p>
<eqn><span class="katex"><span class="katex-mathml"><math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math></span>
<span class="katex-html">second rendering</span></span></eqn>
<details class="supplement"><summary>展开资料</summary><p>补充</p></details>
<hr class="footnotes-sep"><section class="footnotes"><ol><li class="footnote-item" id="note">脚注<a href="#ref">回去</a></li></ol></section>
<p><a href="#source-source">出处</a></p>`),
    ja: passage(`<p><ruby>漢字<rp>（</rp><rt>かんじ</rt><rp>）</rp></ruby>
<span class="glossary-term" data-term="ケーブル" role="button" tabindex="0">ケーブル</span></p>`),
  }],
}
const chapterTwo: Chapter = {
  ...chapter, id: 'two', title: { zh: '第二章', ja: '第二章' }, sources: [],
  blocks: [{ id: 'end', zh: passage('<p>结束</p>'), ja: passage('<p>おわり</p>'),
    translation: 'current', figures: [], links: [], glossaryContext: {} }],
}

test('EPUB editions always include Chinese and require all blocks for a Japanese volume', () => {
  assert.deepEqual(epubLanguages([chapter, chapterTwo]), ['zh', 'ja'])
  assert.deepEqual(epubLanguages([chapter, { ...chapterTwo, blocks: [{ ...chapterTwo.blocks[0]!, ja: undefined }] }]), ['zh'])
})

test('EPUB packaging preserves navigation, native MathML, footnotes, images and translation status', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'shuyu-epub-test-'))
  try {
    const image = await sharp({ create: { width: 24, height: 24, channels: 4, background: '#00bbaa80' } }).png().toBuffer()
    await writeFile(join(directory, media.src), image)
    const paths = await writeEpubs(directory, book, [chapter, chapterTwo], '2026-11-29T00:00:00Z')
    const buffer = await readFile(join(directory, paths.zh))
    assert.equal(buffer.readUInt32LE(0), 0x04034b50)
    assert.equal(buffer.readUInt16LE(8), 0)
    assert.equal(buffer.readUInt16LE(28), 0)
    assert.equal(buffer.toString('ascii', 30, 58), 'mimetypeapplication/epub+zip')
    const chinese = unzipSync(buffer)
    const japanese = unzipSync(await readFile(join(directory, paths.ja!)))
    const read = (files: Record<string, Uint8Array>, name: string) => strFromU8(files[name]!)
    const opf = read(chinese, 'EPUB/package.opf')
    const nav = read(chinese, 'EPUB/nav.xhtml')
    const first = read(chinese, 'EPUB/chapters/one.xhtml')
    assert.match(opf, /<dc:title>书 &amp; 图<\/dc:title>/)
    assert.match(opf, /<dc:language>zh-CN<\/dc:language>/)
    assert.match(opf, /href="chapters\/one.xhtml"[^>]* properties="mathml"/)
    assert.match(opf, /href="images\/cover.png"[^>]* properties="cover-image"/)
    assert.match(nav, /href="chapters\/one.xhtml">第一章/)
    assert.match(nav, /href="chapters\/two.xhtml">第二章/)
    assert.match(first, /src="\.\.\/images\/cover.png"/)
    assert.match(first, /图注.*a=1&amp;b=2/)
    assert.ok(chinese['EPUB/images/cover.png'])
    assert.match(first, /href="#note" epub:type="noteref"/)
    assert.match(first, /id="note" epub:type="footnote"/)
    assert.match(first, /href="#source-source"/)
    assert.match(first, /href="two.xhtml#block-end">正文关联/)
    assert.match(first, /href="two.xhtml#block-end">跳到下一章/)
    assert.match(first, /保留连接文字/)
    assert.match(first, /其他书/)
    assert.doesNotMatch(first, /#unknown|second rendering|<details/)
    assert.match(first, /<math xmlns="http:\/\/www.w3.org\/1998\/Math\/MathML">/)
    const japaneseBody = read(japanese, 'EPUB/chapters/one.xhtml')
    assert.match(japaneseBody, /<ruby>漢字<rt>かんじ<\/rt><\/ruby>/)
    assert.match(japaneseBody, /この訳文は確認待ちです/)
    assert.match(japaneseBody, /ケーブル/)
    assert.doesNotMatch(japaneseBody, /data-term|role="button"/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
