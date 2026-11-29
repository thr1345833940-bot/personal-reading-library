import { createHash } from 'node:crypto'
import { id as blockId } from './spec'

export interface MarkdownBlock {
  id: string
  markdown: string
}

export function splitBlocks(markdown: string, file: string) {
  const blocks: MarkdownBlock[] = []
  const used = new Set<string>()
  let active: MarkdownBlock | undefined
  let lines: string[] = []
  let fence: string | undefined
  let inReferences = false
  const save = () => {
    if (!active) return
    active.markdown = lines.join('\n').replace(/^\n+|\n+$/g, '')
    if (!active.markdown.trim()) throw new Error(`${file}: empty block ${active.id}`)
    blocks.push(active)
    active = undefined
    lines = []
  }

  for (const [index, line] of markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').entries()) {
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (fenceMatch?.[1]?.startsWith(fence) && !fenceMatch[2]?.trim()) fence = undefined
      lines.push(line)
      continue
    }
    if (line.startsWith('<!-- block:')) {
      if (inReferences) throw new Error(`${file}: block after references at line ${index + 1}`)
      const match = /^<!-- block: (.+?) -->[ \t]*$/.exec(line)
      const slug = blockId.parse(match?.[1])
      if (used.has(slug)) throw new Error(`${file}: duplicate block ${slug}`)
      save()
      active = { id: slug, markdown: '' }
      used.add(slug)
      continue
    }
    if (line.trim() === '<!-- references -->') {
      if (inReferences || !active) throw new Error(`${file}: misplaced references marker`)
      save()
      inReferences = true
      continue
    }
    if (!active && !inReferences) {
      if (line.trim()) throw new Error(`${file}: text before first block at line ${index + 1}`)
      continue
    }
    if (fenceMatch?.[1]) fence = fenceMatch[1]
    lines.push(line)
  }
  if (fence) throw new Error(`${file}: unclosed code fence`)
  save()
  if (!blocks.length) throw new Error(`${file}: no semantic blocks`)
  return { blocks, references: inReferences ? lines.join('\n').trim() : '' }
}

export function contentHash(markdown: string) {
  return createHash('sha256').update(markdown.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '')).digest('hex')
}
