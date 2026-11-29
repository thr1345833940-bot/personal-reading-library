import type { Block, Language, Passage } from './content-types'
import type { Anchor } from './personal'
import { skipAnchorElement } from './text'

const contextLength = 48

export interface ResolvedAnchor {
  blockId: string
  start: number
  end: number
}

export function makeAnchor(
  bookId: string, chapterId: string, blockId: string, language: Language,
  passage: Passage, start: number, end: number, fraction = 0,
): Anchor {
  const trimmedStart = Math.max(0, Math.min(passage.text.length, start))
  const trimmedEnd = Math.max(trimmedStart, Math.min(passage.text.length, end, trimmedStart + 4000))
  return {
    bookId, chapterId, blockId, language, version: passage.version, start: trimmedStart, fraction,
    quote: passage.text.slice(trimmedStart, trimmedEnd),
    prefix: passage.text.slice(Math.max(0, trimmedStart - contextLength), trimmedStart),
    suffix: passage.text.slice(trimmedEnd, trimmedEnd + contextLength),
  }
}

function normalizedWithOffsets(text: string) {
  let value = ''
  const offsets: number[] = []
  for (const match of text.matchAll(/\s+|[^\s]/g)) {
    value += /\s/.test(match[0]) ? ' ' : match[0]
    offsets.push(match.index)
  }
  offsets.push(text.length)
  return { value, offsets }
}

function matchingRanges(text: string, quote: string) {
  const ranges: { start: number; end: number }[] = []
  let position = text.indexOf(quote)
  while (position >= 0) {
    ranges.push({ start: position, end: position + quote.length })
    position = text.indexOf(quote, position + 1)
  }
  if (ranges.length) return ranges
  const normalized = normalizedWithOffsets(text)
  const target = quote.replace(/\s+/g, ' ')
  position = normalized.value.indexOf(target)
  while (position >= 0) {
    ranges.push({ start: normalized.offsets[position]!, end: normalized.offsets[position + target.length]! })
    position = normalized.value.indexOf(target, position + 1)
  }
  return ranges
}

function sharedPrefix(a: string, b: string) {
  let size = 0
  while (size < Math.min(a.length, b.length) && a[size] === b[size]) size += 1
  return size
}

function matches(block: Block, anchor: Anchor) {
  const passage = block[anchor.language]
  if (!passage) return []
  return matchingRanges(passage.text, anchor.quote).map(({ start, end }) => ({
    blockId: block.id, start, end,
    score: sharedPrefix(passage.text.slice(0, start).slice(-contextLength).split('').reverse().join(''), anchor.prefix.split('').reverse().join(''))
      + sharedPrefix(passage.text.slice(end, end + contextLength), anchor.suffix),
  }))
}

function best(candidates: (ResolvedAnchor & { score: number })[]) {
  candidates.sort((a, b) => b.score - a.score)
  const [first, second] = candidates
  if (!first || (second && (first.score === second.score || first.score < 4))) return undefined
  return { blockId: first.blockId, start: first.start, end: first.end }
}

export function resolveAnchor(blocks: Block[], anchor: Anchor): ResolvedAnchor | undefined {
  const stable = blocks.find((block) => block.id === anchor.blockId)
  const passage = stable?.[anchor.language]
  if (!anchor.quote.trim()) return passage ? { blockId: anchor.blockId, start: 0, end: 0 } : undefined
  if (passage?.version === anchor.version && passage.text.slice(anchor.start, anchor.start + anchor.quote.length) === anchor.quote) {
    return { blockId: anchor.blockId, start: anchor.start, end: anchor.start + anchor.quote.length }
  }
  const local = stable ? matches(stable, anchor) : []
  if (local.length) return best(local)
  if (anchor.quote.trim().length < 8) return undefined
  return best(blocks.filter((block) => block !== stable).flatMap((block) => matches(block, anchor)))
}

function textNodes(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node instanceof Element) {
        return skipAnchorElement(node.tagName, node.getAttribute('class')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
      }
      return NodeFilter.FILTER_ACCEPT
    },
  })
  const nodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text)
  return nodes
}

function containsIgnored(node: Node) {
  let element = node instanceof Element ? node : node.parentElement
  while (element && !element.hasAttribute('data-passage')) {
    if (skipAnchorElement(element.tagName, element.getAttribute('class'))) return true
    element = element.parentElement
  }
  return false
}

export function selectionOffsets(root: HTMLElement, range: Range) {
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return undefined
  if (containsIgnored(range.startContainer) || containsIgnored(range.endContainer)) return undefined
  const offset = (node: Node, index: number) => {
    const prefix = document.createRange()
    prefix.selectNodeContents(root)
    prefix.setEnd(node, index)
    return textNodes(prefix.cloneContents()).reduce((sum, value) => sum + value.length, 0)
  }
  return { start: offset(range.startContainer, range.startOffset), end: offset(range.endContainer, range.endOffset) }
}

export function rangeForOffsets(root: HTMLElement, start: number, end: number) {
  if (start >= end) return undefined
  const nodes = textNodes(root)
  let walked = 0
  let range: Range | undefined
  for (const node of nodes) {
    if (!range && start < walked + node.length) {
      range = document.createRange()
      range.setStart(node, start - walked)
    }
    if (range && end <= walked + node.length) {
      range.setEnd(node, end - walked)
      return range
    }
    walked += node.length
  }
}
