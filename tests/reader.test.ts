import assert from 'node:assert/strict'
import { test } from 'node:test'
import { makeAnchor, resolveAnchor } from '../src/lib/anchors'
import type { Block, Passage } from '../src/lib/content-types'
import { readRoute, readerLink } from '../src/lib/routes'
import { locateSpeech, nextSpeech, previousSpeech, speechClip } from '../src/lib/speech'

const passage = (text: string, version = 'old'): Passage => ({ text, version, heading: null, html: '' })
const block = (id: string, text: string, version = 'new'): Block => ({
  id, zh: passage(text, version), translation: 'missing', figures: [], links: [], glossaryContext: {},
})

test('annotations follow stable blocks and context after revision', () => {
  const original = passage('起初，玻璃细丝横过海洋。以后，我们记下它。')
  const anchor = makeAnchor('demo', 'one', 'glass', 'zh', original, 3, 11)
  assert.equal(anchor.quote, '玻璃细丝横过海洋')
  assert.deepEqual(resolveAnchor([block('glass', '增补的前言。' + original.text)], anchor), { blockId: 'glass', start: 9, end: 17 })
  assert.deepEqual(resolveAnchor([block('new-id', original.text)], anchor), { blockId: 'new-id', start: 3, end: 11 })
  assert.equal(resolveAnchor([block('glass', '整段重写。')], anchor), undefined)
})

test('an ambiguous duplicate stays unresolved; whitespace changes keep positions', () => {
  const anchor = makeAnchor('demo', 'one', 'glass', 'zh', passage('单独的 引用'), 0, 6)
  assert.equal(resolveAnchor([block('glass', '这句话：单独的 引用，重复：单独的 引用')], anchor), undefined)
  assert.deepEqual(resolveAnchor([block('glass', '单独的\n\n引用')], anchor), { blockId: 'glass', start: 0, end: 7 })
})

test('reader route preserves a safe return link and a language hint', () => {
  const back = readerLink('demo', 'one', 'glass')
  assert.deepEqual(readRoute(readerLink('demo', 'two', 'light', { back, language: 'ja' })), {
    name: 'reader', book: 'demo', chapter: 'two', block: 'light', back, language: 'ja', note: undefined,
  })
  assert.equal(readRoute('#/read/../escape').name, 'missing')
  const unsafe = readRoute('#/read/demo/one?back=https%3A%2F%2Fexample.org')
  assert.equal(unsafe.name === 'reader' && unsafe.back, undefined)
})

test('speech clips continue after a pause and respect sentence boundaries', () => {
  const text = '\n这是第一句。这是第二句！'
  assert.deepEqual(speechClip(text, 0), { start: 1, end: 7, text: '这是第一句。' })
  assert.deepEqual(speechClip(text, 7), { start: 7, end: 13, text: '这是第二句！' })
  assert.equal(speechClip(text, 13), undefined)
  assert.equal(speechClip('啊'.repeat(149) + '𠮷末尾', 0)?.end, 151)
})

test('bilingual speech alternates by semantic block and skips untranslated blocks', () => {
  const sections: Block[] = [
    { ...block('one', '第一句。第二句。'), ja: passage('最初です。') },
    block('two', '只有中文。'),
    { ...block('three', '第三段。'), ja: passage('三段目です。') },
  ]
  const order = { primary: 'zh', alternating: true } as const
  const first = locateSpeech(sections, { index: 0, offset: 0, language: 'zh' }, order)!
  const second = nextSpeech(sections, first, order, 'none')!
  const japanese = nextSpeech(sections, second, order, 'none')!
  assert.equal(second.text, '第二句。')
  assert.equal(japanese.text, '最初です。')
  assert.deepEqual(previousSpeech(sections, japanese, order), second)
  assert.deepEqual(nextSpeech(sections, second, order, 'sentence'), second)
  assert.deepEqual(nextSpeech(sections, second, order, 'paragraph'), first)
  const untranslated = nextSpeech(sections, japanese, order, 'none')!
  assert.equal(untranslated.blockId, 'two')
  assert.equal(nextSpeech(sections, untranslated, order, 'none')?.blockId, 'three')
  const japaneseOnly = { primary: 'ja', alternating: false } as const
  assert.equal(nextSpeech(sections, japanese, japaneseOnly, 'none')?.blockId, 'three')
})
