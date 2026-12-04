import { randomUUID } from 'node:crypto'
import type { ContentLocation } from '../content-issue'

export type ReviewIssue = ContentLocation & { code: string; message: string; candidates?: string[] }
export type Unit = { line: number; text: string; label?: string }
export type PriorUnit = { id: string; text: string; label?: string }

export const allocateId = (kind: 'b' | 'c' | 'p' | 's' | 'img') => kind + '-' + randomUUID()
const plain = (value: string) => value.normalize('NFC')
export const blockBody = (value: string) => plain(value.replace(/^ {0,3}#{2,6}[ \t]+[^\n]*(?:\n|$)/, '').replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, ''))
export const headingKey = (value: string) => value.match(/^ {0,3}#{2,6}\s+([^\n]+)/)?.[1]?.trim()

function overlap(a: string, b: string) {
  const grams = (text: string) => {
    const chars = [...plain(text).replace(/\s+/g, ' ').trim()]
    return new Set(chars.slice(1).map((char, i) => chars[i] + char))
  }
  const left = grams(a)
  const right = grams(b)
  const common = [...left].filter((gram) => right.has(gram)).length
  return left.size + right.size === 0 ? 0 : 2 * common / (left.size + right.size)
}

export function assignIdentities(
  draft: Unit[],
  prior: PriorUnit[],
  choices: Record<string, string>,
  issues: ReviewIssue[],
  file: string,
  kind: 'c' | 'p',
) {
  const assigned = new Map<number, string>()
  const available = new Map(prior.map((unit) => [unit.id, unit]))
  const toCreate = new Set<number>()
  for (const unit of draft) {
    const choice = choices[unit.line]
    if (!choice) continue
    if (choice === 'new') {
      toCreate.add(unit.line)
    } else if (available.delete(choice)) {
      assigned.set(unit.line, choice)
    } else {
      issues.push({ code: 'invalid-identity-choice', file, line: unit.line, message: '所选 ID 不属于此处的上一版，或已被另一处使用：' + choice })
    }
  }

  const possible = (unit: Unit, existing: PriorUnit, pass: number) => {
    if (pass === 0) return unit.text === existing.text && (kind === 'p' || unit.label === existing.label)
    if (pass === 1) return !!blockBody(unit.text) && blockBody(unit.text) === blockBody(existing.text)
    return !!unit.label && unit.label === existing.label && (kind === 'c' || overlap(blockBody(unit.text), blockBody(existing.text)) >= 0.8)
  }
  const rest = () => draft.filter((unit) => !assigned.has(unit.line) && !toCreate.has(unit.line))
  // With an identical sequence, even identical repeated passages retain their slots.
  if (!assigned.size && !toCreate.size && draft.length === prior.length &&
    draft.every((unit, index) => possible(unit, prior[index]!, 0))) {
    draft.forEach((unit, index) => {
      const existing = prior[index]!
      assigned.set(unit.line, existing.id)
      available.delete(existing.id)
    })
  }
  for (const pass of [0, 1, 2]) {
    const units = rest()
    // A changed passage alongside insertions or removals may be a split or merge.
    if (pass === 2 && kind === 'p' && units.length !== available.size) continue
    for (const unit of units) {
      const matches = [...available.values()].filter((candidate) => possible(unit, candidate, pass))
      if (matches.length !== 1) continue
      const candidate = matches[0]!
      if (units.filter((other) => possible(other, candidate, pass)).length !== 1) continue
      assigned.set(unit.line, candidate.id)
      available.delete(candidate.id)
    }
  }
  for (const unit of rest()) {
    if (!available.size) toCreate.add(unit.line)
    else issues.push({
      code: 'identity-review', file, line: unit.line,
      message: '请核对对应的原 ID，或确认这是新增内容。',
      candidates: [...available.values()].sort((a, b) => overlap(unit.text, b.text) - overlap(unit.text, a.text)).map((old) => old.id),
    })
  }
  for (const line of toCreate) assigned.set(line, allocateId(kind))
  return { assigned, unmatched: [...available.values()] }
}
