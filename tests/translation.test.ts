import assert from 'node:assert/strict'
import { test } from 'node:test'
import { splitBlocks } from '../scripts/blocks'
import { applyTranslationChapter, sourceVersion, translationQueue } from '../scripts/translation'
import type { TranslationInput } from '../scripts/translation'

const zh = splitBlocks('<!-- block: one -->\n原文。\n\n<!-- block: two -->\n新增。', 'zh.md')
const ja = splitBlocks('<!-- block: one -->\n一文です。', 'ja.md')
const input: TranslationInput = {
  zh, ja, meta: { source: { one: sourceVersion('原文。', '') }, context: { one: { 一文: '一句' } } },
}

test('translation queue selects only missing, untracked or stale blocks and keeps prior text', () => {
  assert.deepEqual(translationQueue(input).map(({ id, status }) => [id, status]), [['two', 'missing']])
  const changed = { ...input, zh: splitBlocks('<!-- block: one -->\n更新。', 'new.md') }
  const stale = translationQueue(changed)[0]!
  assert.equal(stale.status, 'stale')
  assert.equal(stale.previousJapanese?.markdown, '一文です。')
  assert.equal(stale.sourceHash, sourceVersion('更新。', ''))
  assert.equal(translationQueue({ ...input, meta: { ...input.meta, source: {} } })[0]?.status, 'untracked')
})

test('reviewed changes retain block order and reject a changed source or Japanese draft', () => {
  const missing = translationQueue(input)[0]!
  const reviewed = { id: missing.id, sourceHash: missing.sourceHash, previousJapaneseHash: null, markdown: '新しい内容。' }
  const result = applyTranslationChapter(input, { chapter: 'book/one', blocks: [reviewed] })
  const japan = splitBlocks(result.markdown, 'output.md')
  assert.deepEqual(japan.blocks.map((block) => block.id), ['one', 'two'])
  assert.equal(result.meta.source.two, missing.sourceHash)
  assert.deepEqual(result.meta.context, input.meta.context)
  assert.deepEqual(translationQueue({ ...input, ja: japan, meta: result.meta }), [])
  assert.throws(() => applyTranslationChapter({ ...input, ja: japan }, { chapter: 'book/one', blocks: [reviewed] }), /日语版本已变更/)
  assert.throws(() => applyTranslationChapter(input, { chapter: 'book/one', blocks: [{ ...reviewed, sourceHash: sourceVersion('变更', '') }] }), /中文版本已变更/)
  assert.throws(() => applyTranslationChapter(input, { chapter: 'book/one', blocks: [{
    ...reviewed, markdown: '新しい内容。\n<!-- block: three -->\n別の内容。',
  }] }), /当前区块/)
})
