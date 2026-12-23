import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSpeech, planSegments } from '../scripts/audiobook-plan'
import { cueAt, resolveAudioUrl } from '../src/lib/audiobook'
import type { Chapter } from '../src/lib/content-types'

test('spoken number and unit substitutions retain atomic DOM offsets', () => {
  const raw = '𠮷 1969年、45.67亿年，2.4 km，0.5%。'
  const normalized = normalizeSpeech(raw, 7, 'zh')
  assert.match(normalized.spoken, /一九六九年/)
  assert.match(normalized.spoken, /45点六七亿年/)
  assert.match(normalized.spoken, /2点四千米/)
  assert.match(normalized.spoken, /百分之0点五/)
  assert.equal(normalized.mapping.length, [...normalized.spoken].length)
  assert.deepEqual(normalized.mapping[0], [7, 9])
  const index = [...normalized.spoken].indexOf('百')
  assert.equal(raw.slice(normalized.mapping[index]![0] - 7, normalized.mapping[index]![1] - 7), '0.5%')
})

function chapter(text: string): Chapter {
  return {
    bookId: 'test', id: 'main', title: { zh: '测试' }, description: '', sources: [],
    blocks: [{ id: 'stable', zh: { text, html: '', version: 'test', heading: null }, translation: 'missing',
      figures: [], links: [], glossaryContext: {} }],
  }
}

test('an edit in one reader paragraph preserves the other narration clips', () => {
  const before = planSegments(chapter('甲段：这是正文。\n乙段：保持原来的措辞。'), 'zh')
  const after = planSegments(chapter('甲段：补充几个不同的字。\n乙段：保持原来的措辞。'), 'zh')
  assert.notEqual(before[0]?.spoken, after[0]?.spoken)
  assert.equal(before[1]?.spoken, after[1]?.spoken)
  assert.notEqual(before[1]?.start, after[1]?.start)
})

test('sentence highlight stays on the previous sentence during a natural gap', () => {
  const a = { block: 'x', start: 0, end: 3, from: 100, to: 200 }
  const b = { ...a, start: 3, end: 6, from: 300, to: 400 }
  assert.equal(cueAt([a, b], 250), a)
  assert.equal(cueAt([a, b], 300), b)
})

test('editor pronunciation overrides are literal and map all syllables to the original term', () => {
  const row = normalizeSpeech('前文 CAI。', 0, 'zh', new Map([['CAI', '西诶艾']]))
  assert.equal(row.spoken, '前文 西诶艾。')
  assert.deepEqual(row.mapping.slice(3, 6), [[3, 6], [3, 6], [3, 6]])
})


test('fixed-reference windows keep multiple sentences together and preserve their original anchors', () => {
  const sentences = ['第一句描述岩层关系'.repeat(7) + '。', '第二句补充地形线索'.repeat(7) + '。']
  const text = sentences.join('')
  assert.equal(planSegments(chapter(text), 'zh').length, 2)
  const longer = planSegments(chapter(text), 'zh', undefined, 192)
  assert.equal(longer.length, 1)
  assert.deepEqual(longer[0]?.sentences.map(({ start, end }) => text.slice(start, end)), sentences)
})

test('resolveAudioUrl prefers direct https release URL and falls back to same-origin audio', () => {
  const dir = new URL('https://reader.example/audio/editions/' + 'a'.repeat(64) + '/')
  const releaseUrl = 'https://media.example/releases/download/audiobook-media-v1/sample.mp3'
  assert.equal(resolveAudioUrl(dir, 'audio.mp3'), dir.href + 'audio.mp3')
  assert.equal(resolveAudioUrl(dir, 'audio.mp3', releaseUrl), releaseUrl)
  assert.throws(() => resolveAudioUrl(dir, 'audio.mp3', 'http://example.com/sample.mp3'), /Unsupported audioUrl protocol/)
})
