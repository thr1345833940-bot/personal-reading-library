import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentHash, splitBlocks } from '../scripts/blocks'
import { createCompiler } from '../scripts/markdown'
import { createTagIndex } from '../scripts/tags'
import { countBodyCharacters } from '../src/lib/text'

test('semantic markers survive editing, fences, and CRLF normalization', () => {
  const input = '<!-- block: first -->\r\n\r\nParagraph\r\n\r\n```\r\n<!-- block: literal -->\r\n```\r\n<!-- block: second -->\r\n\r\nAnother paragraph\r\n\r\n<!-- references -->\r\n[x]: https://example.org'
  const result = splitBlocks(input, 'test.md')
  assert.deepEqual(result.blocks.map((block) => block.id), ['first', 'second'])
  assert.match(result.blocks[0]!.markdown, /block: literal/)
  assert.equal(result.references, '[x]: https://example.org')
  assert.equal(contentHash('Hello\r\nWorld\n'), contentHash('\nHello\nWorld'))
  assert.notEqual(contentHash('Hello world'), contentHash('Hello World'))
})

test('duplicate or invalid block identifiers fail the content build', () => {
  assert.throws(() => splitBlocks('<!-- block: one -->\na\n<!-- block: one -->\nb', 'sample'), {
    code: 'duplicate-block', location: { file: 'sample', block: 'one', line: 3 },
  })
  assert.throws(() => splitBlocks('<!-- block: ../../escape -->\na', 'sample'), { code: 'invalid-block-id' })
  assert.throws(() => splitBlocks('preamble\n<!-- block: one -->\na', 'sample'), { code: 'text-before-block' })
})

test('publication builds ruby, glossary terms and safe scoped rich text', async () => {
  const { compile } = await createCompiler({ 海底: 'かいてい' }, true)
  const passage = compile({ id: 'one', markdown: '## 海底のケーブル\n\n$$\nx^2\n$$\n\n文章[-][^n]\n\n::: details 補足\n情報\n:::\n\n<script>alert(1)</script>' }, '[^n]: 注記', 'ja', 'example')
  assert.doesNotMatch(passage.html, /<script>/)
  const japanese = compile({ id: 'one', markdown: '## 海底のケーブル\n\n文章[^n]\n\n$$\nx^2\n$$' }, '[^n]: 注記', 'ja', 'example')
  assert.match(japanese.html, /<ruby>海底/)
  assert.match(japanese.html, /data-term="ケーブル"/)
  assert.match(japanese.html, /example-ja-one/)
  assert.match(japanese.html, /class="katex/)
  assert.doesNotMatch(japanese.text, /かいてい|注記/)
})

test('manuscript validation pinpoints missing sources and footnotes, with Markdown escapes and code permitted', async () => {
  const { validate } = await createCompiler({}, false)
  const context = { file: 'chapters/one/zh.md', sources: new Set(['known']) }
  const check = (markdown: string, references = '') => validate({ id: 'begin', markdown, line: 7 }, references, 'zh', 'one', context)
  assert.throws(() => check('正文 [出处](#source-missing)。'), {
    code: 'unknown-source-reference', location: { file: context.file, block: 'begin', line: 7 },
  })
  assert.throws(() => check('正文[^missing]。'), { code: 'missing-footnote' })
  assert.throws(() => check('![图片](https://example.org/image.webp)'), { code: 'inline-image' })
  assert.doesNotThrow(() => check('说明 `[^literal]` 和 \\[^escaped]。正文[^known]。', '[^known]: [出处](#source-known)'))
})

test('hierarchical tags inherit both roots and reuse legacy names after a rename', () => {
  const tags = createTagIndex([
    { id: 'history', label: '历史与社会', aliases: ['历史'] },
    { id: 'technology', label: '技术' },
    { id: 'rail', label: '铁路史', parent: 'history', aliases: ['铁路'] },
  ], 'tags.json')
  const legacy = tags.bookTags({ category: '历史', tags: ['铁路', '古迹'] }, 'legacy.json')
  assert.deepEqual(legacy.map((tag) => tag.label), ['历史与社会', '铁路史', '古迹'])
  assert.deepEqual(tags.bookTags({ tags: ['rail', 'technology', 'history'] }, 'new.json').map((tag) => tag.id),
    ['history', 'rail', 'technology'])
  assert.throws(() => tags.bookTags({ tags: ['absent'] }, 'new.json'), {
    code: 'unknown-tag', location: { file: 'new.json', field: 'tags[0]' },
  })
})

test('tag registry rejects normalized duplicate names and invalid parents', () => {
  assert.throws(() => createTagIndex([{ id: 'a', label: 'Ａ' }, { id: 'b', label: 'a' }], 'tags.json'),
    { code: 'duplicate-tag-label' })
  assert.throws(() => createTagIndex([
    { id: 'root', label: '一级' }, { id: 'sub', label: '二级', parent: 'root' },
    { id: 'third', label: '第三级', parent: 'sub' },
  ], 'tags.json'), { code: 'invalid-tag-parent' })
})

test('Chinese body character count ignores whitespace and compiled footnotes, not rare Han characters', async () => {
  const { compile } = await createCompiler({}, false)
  const passage = compile({ id: 'body', markdown: '## 海底\n\n中文 𠮷字。[^n]\n\n[资料](https://example.org)' },
    '[^n]: 这里是长脚注，不计入正文。', 'zh', 'example')
  assert.equal(countBodyCharacters(passage.text), 9)
  assert.equal(countBodyCharacters(' 甲\n乙\t𠮷。'), 4)
})
