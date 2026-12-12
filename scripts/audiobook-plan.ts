import { createHash } from 'node:crypto'
import type { Chapter, Language } from '../src/lib/content-types'

type Span = [number, number]
type Sentence = { start: number; end: number }
export type Segment = {
  block: string; paragraph: number; start: number; end: number
  spoken: string; mapping: Span[]; sentences: Sentence[]
  gap: number
}

const chineseDigits = '零一二三四五六七八九'
const japaneseDigits = ['ゼロ', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう']
const units: Record<string, [string, string]> = {
  km: ['千米', 'キロメートル'], cm: ['厘米', 'センチメートル'], mm: ['毫米', 'ミリメートル'],
  'μm': ['微米', 'マイクロメートル'], nm: ['纳米', 'ナノメートル'], kg: ['千克', 'キログラム'],
  '°C': ['摄氏度', '度'], '℃': ['摄氏度', '度'], GPa: ['吉帕', 'ギガパスカル'],
  MPa: ['兆帕', 'メガパスカル'], '‰': ['千分之', 'パーミル'], '%': ['百分之', 'パーセント'],
}

export type Readings = ReadonlyMap<string, string>

const rules = /(?<![A-Za-z0-9])\d+(?:\.\d+)?\s?(?:GPa|MPa|km|cm|mm|μm|nm|kg|°C|℃|[%‰％])(?![A-Za-z])|\d{4}(?=年)|\d+\.\d+|…+|——+|\s+|[^]/gu

function normalizeWithRules(raw: string, offset: number, language: Language, readings: Readings, replacements: RegExp) {
  const digit = (value: string) => [...value].map((n) =>
    language === 'zh' ? chineseDigits[+n] ?? n : japaneseDigits[+n] ?? n).join('')
  let spoken = ''
  const mapping: Span[] = []
  for (const match of raw.matchAll(replacements)) {
    const [source] = match
    const original = source.normalize('NFKC')
    let value = original
    const numeric = /^(\d+(?:\.\d+)?)\s*(.*)$/u.exec(original)
    if (readings.has(source)) value = readings.get(source)!
    else if (numeric && source.length > 1 && !/^\d$/u.test(source)) {
      const [, number = '', unit = ''] = numeric
      const [integer = '', fraction] = number.split('.')
      // Keep integer magnitudes with TTS, except dates, which are read digit by digit in Mandarin.
      const reading = fraction === undefined
        ? (language === 'zh' && unit === '' ? digit(integer) : integer)
        : integer + (language === 'zh' ? '点' : 'てん') + digit(fraction)
      const label = units[unit]?.[language === 'zh' ? 0 : 1]
      value = label && language === 'zh' && /[%‰]/u.test(unit) ? label + reading
        : unit === '°C' && language === 'zh' ? '摄氏' + reading + '度'
        : reading + (label ?? unit)
    } else if (/^\s+$/u.test(source)) value = ' '
    else if (/^(?:…+|——+)$/u.test(source)) value = language === 'zh' ? '，' : '、'
    spoken += value
    for (const _ of value) mapping.push([offset + match.index, offset + match.index + source.length])
  }
  return { spoken, mapping }
}

function pronunciationRules(readings: Readings) {
  const terms = [...readings.keys()].sort((a, b) => b.length - a.length).map((term) => RegExp.escape(term))
  return terms.length ? new RegExp(terms.join('|') + '|' + rules.source, 'gu') : rules
}

export function normalizeSpeech(raw: string, offset: number, language: Language, readings: Readings = new Map()) {
  return normalizeWithRules(raw, offset, language, readings, pronunciationRules(readings))
}

function sentences(text: string, start: number, end: number): Sentence[] {
  const rows: Sentence[] = []
  let cursor = start
  for (const match of text.slice(start, end).matchAll(/[。！？!?]+[”’」』）】"]*|(?<!\d)\.(?=\s|$)|\.(?=\s*$)/gu)) {
    const next = start + match.index + match[0].length
    rows.push({ start: cursor, end: next })
    cursor = next
  }
  if (cursor < end) rows.push({ start: cursor, end })
  return rows.filter((row) => /[\p{L}\p{N}]/u.test(text.slice(row.start, row.end)))
}

export function planSegments(chapter: Chapter, language: Language, readings: Readings = new Map(), limit = 112): Segment[] {
  const regex = pronunciationRules(readings)
  const output: Segment[] = []
  for (const block of chapter.blocks) {
    const text = block[language]?.text
    if (!text) continue
    let paragraph = 0
    for (const line of text.matchAll(/[^\r\n]+/g)) {
      const start = line.index + line[0].length - line[0].trimStart().length
      const end = line.index + line[0].trimEnd().length
      const ranges = sentences(text, start, end)
      if (!ranges.length) continue
      paragraph++
      let chunk: Sentence[] = []
      const emit = (gap: number) => {
        if (!chunk.length) return
        const left = chunk[0]!.start
        const right = chunk.at(-1)!.end
        const { spoken, mapping } = normalizeWithRules(text.slice(left, right), left, language, readings, regex)
        output.push({ block: block.id, paragraph, start: left, end: right, spoken, mapping, sentences: chunk, gap })
        chunk = []
      }
      for (const sentence of ranges) {
        let left = sentence.start
        while (sentence.end - left > limit) {
          emit(0.12)
          const window = text.slice(left, left + limit)
          const clause = [...window.matchAll(/[，、；：,;\s]/gu)].at(-1)
          let split = clause && clause.index > Math.ceil(limit * 7 / 12) ? clause.index + 1 : window.length
          if (/[\uD800-\uDBFF]/u.test(window[split - 1] ?? '')) split--
          chunk = [{ start: left, end: left + split }]
          emit(0.09)
          left += split
        }
        if (chunk.length && sentence.end - chunk[0]!.start > limit) emit(0.12)
        if (/[\p{L}\p{N}]/u.test(text.slice(left, sentence.end))) chunk.push({ start: left, end: sentence.end })
      }
      emit(0.24)
    }
  }
  return output
}

export function checkSpeechMapping(chapter: Chapter, language: Language, segments: Segment[], readings: Readings) {
  const blocks = new Map(chapter.blocks.map((block) => [block.id, block[language]?.text]))
  const applied = new Map([...readings.keys()].map((term) => [term, 0]))
  for (const segment of segments) {
    const text = blocks.get(segment.block)
    const spoken = Array.from(segment.spoken)
    if (!text || segment.mapping.length !== spoken.length || segment.end > text.length) {
      throw new Error('朗读映射长度不符：' + segment.block)
    }
    let previous = segment.start
    for (let index = 0; index < spoken.length;) {
      const [start, end] = segment.mapping[index]!
      if (start < previous || start >= end || end > segment.end) {
        throw new Error('朗读映射超出正文范围：' + segment.block)
      }
      let next = index + 1
      while (next < spoken.length && segment.mapping[next]![0] === start && segment.mapping[next]![1] === end) next++
      const term = text.slice(start, end)
      const reading = readings.get(term)
      if (reading !== undefined) {
        if (spoken.slice(index, next).join('') !== reading) throw new Error('朗读映射与所选读法不一致：' + term)
        applied.set(term, applied.get(term)! + 1)
      }
      previous = end
      index = next
    }
  }
  if ([...applied.values()].some((count) => count === 0)) throw new Error('所选读法未进入朗读计划。')
  return Object.fromEntries(applied)
}

export function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}
