import { createHash } from 'node:crypto'
import { ContentError } from './content-issue'
import { id as blockId } from './spec'

export interface MarkdownBlock {
  id: string
  markdown: string
  line?: number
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
    if (!active.markdown.trim()) {
      throw new ContentError('empty-block', { file, block: active.id, line: active.line }, '请补写区块正文，或移除空区块。')
    }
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
      const lineNumber = index + 1
      if (inReferences) {
        throw new ContentError('block-after-references', { file, line: lineNumber }, '请将引用定义区移到最后一个正文区块之后。')
      }
      const match = /^<!-- block: (.+?) -->[ \t]*$/.exec(line)
      const parsed = blockId.safeParse(match?.[1])
      if (!parsed.success) {
        throw new ContentError('invalid-block-id', { file, line: lineNumber },
          '请使用 <!-- block: stable-id -->，ID 由小写字母、数字和连字符组成。')
      }
      const slug = parsed.data
      if (used.has(slug)) {
        throw new ContentError('duplicate-block', { file, block: slug, line: lineNumber }, `区块 ID ${slug} 重复，请为新增区块使用唯一 ID。`)
      }
      save()
      active = { id: slug, markdown: '', line: lineNumber }
      used.add(slug)
      continue
    }
    if (line.trim() === '<!-- references -->') {
      if (inReferences || !active) {
        throw new ContentError('misplaced-references', { file, line: index + 1 }, '请在正文之后放置一个 <!-- references -->。')
      }
      save()
      inReferences = true
      continue
    }
    if (!active && !inReferences) {
      if (line.trim()) {
        throw new ContentError('text-before-block', { file, line: index + 1 }, '请在正文之前添加语义区块标记。')
      }
      continue
    }
    if (fenceMatch?.[1]) fence = fenceMatch[1]
    lines.push(line)
  }
  if (fence) throw new ContentError('unclosed-fence', { file, block: active?.id, line: active?.line }, '请闭合代码块。')
  save()
  if (!blocks.length) throw new ContentError('missing-blocks', { file }, '请为章节添加至少一个语义区块。')
  return { blocks, references: inReferences ? lines.join('\n').trim() : '' }
}

export function contentHash(markdown: string) {
  return createHash('sha256').update(markdown.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '')).digest('hex')
}
