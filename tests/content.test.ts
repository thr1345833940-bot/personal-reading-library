import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentHash, splitBlocks } from '../scripts/blocks'
import { createCompiler } from '../scripts/markdown'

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
  assert.throws(() => splitBlocks('<!-- block: one -->\na\n<!-- block: one -->\nb', 'sample'), /duplicate block one/)
  assert.throws(() => splitBlocks('<!-- block: ../../escape -->\na', 'sample'))
  assert.throws(() => splitBlocks('preamble\n<!-- block: one -->\na', 'sample'), /before first block/)
})

test('publication builds ruby, glossary terms and safe scoped rich text', async () => {
  const compile = await createCompiler({ 海底: 'かいてい' }, true)
  const passage = compile({ id: 'one', markdown: '## 海底のケーブル\n\n$$\nx^2\n$$\n\n文章[-][^n]\n\n::: details 補足\n情報\n:::\n\n<script>alert(1)</script>' }, '[^n]: 注記', 'ja', 'example')
  assert.doesNotMatch(passage.html, /<script>/)
  const japanese = compile({ id: 'one', markdown: '## 海底のケーブル\n\n文章[^n]\n\n$$\nx^2\n$$' }, '[^n]: 注記', 'ja', 'example')
  assert.match(japanese.html, /<ruby>海底/)
  assert.match(japanese.html, /data-term="ケーブル"/)
  assert.match(japanese.html, /example-ja-one/)
  assert.match(japanese.html, /class="katex/)
  assert.doesNotMatch(japanese.text, /かいてい|注記/)
})
