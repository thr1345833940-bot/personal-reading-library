import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'
import texmath from 'markdown-it-texmath'
import katex from 'katex'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import { ContentError } from '../content-issue'

const nonempty = z.string().trim().min(1)
const frontMatter = z.strictObject({
  language: z.enum(['zh', 'ja']).default('zh'),
  structure: z.enum(['article', 'chapters']).default('article'),
  summary: nonempty.optional(),
  series: z.strictObject({ title: nonempty, order: z.number().int().nonnegative() }).optional(),
  translation_of: nonempty.optional(),
})

type Definition = { start: number; end: number; kind: string }
type ParseEnv = { definitions?: Definition[] }
export type DraftImage = { href: string; alt: string; caption: string; line: number }
export type DraftBlock = { line: number; markdown: string; images: DraftImage[] }
export type DraftChapter = { line: number; title: string; blocks: DraftBlock[]; references: string; urls: string[] }

const md = new MarkdownIt({ html: false, linkify: true }).use(footnote)
  .use(texmath, { engine: katex, delimiters: 'dollars' })
type Token = ReturnType<typeof md.parse>[number]
for (const name of ['reference', 'footnote_def']) {
  const parse = md.block.ruler.getRules('').find((rule) => rule.name === name)
  if (!parse) throw new Error('Missing Markdown rule: ' + name)
  md.block.ruler.at(name, (state, start, end, silent) => {
    const topLevel = state.level === 0
    const found = parse(state, start, end, silent)
    const env = state.env as ParseEnv
    if (found && !silent && topLevel) env.definitions?.push({ start, end: state.line, kind: name })
    return found
  }, { alt: name === 'footnote_def' ? ['paragraph', 'reference'] : [] })
}

function descendants(tokens: Token[]): Token[] {
  return tokens.flatMap((token) => [token, ...descendants(token.children ?? [])])
}

const inlineText = (token: Token) => (token.children ?? [])
  .filter((child) => child.type === 'text' || child.type === 'code_inline')
  .map((child) => child.content).join('').trim()

export function parseDraft(source: string, file: string) {
  const lines = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const fail = (code: string, line: number, message: string): never => {
    throw new ContentError(code, { file, line }, message)
  }
  let offset = 0
  let front: unknown = {}
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    if (end < 0) fail('authoring-front-matter', 1, '请闭合稿件开头的 YAML。')
    const parsed = parseDocument(lines.slice(1, end).join('\n'))
    const issue = parsed.errors[0] ?? parsed.warnings[0]
    if (issue) fail('authoring-front-matter', 2, issue.message)
    try { front = parsed.toJS({ maxAliasCount: 0 }) ?? {} }
    catch { fail('authoring-front-matter', 2, '请使用普通 YAML 字段，不使用别名。') }
    offset = end + 1
  }
  const metadata = frontMatter.safeParse(front)
  if (!metadata.success) throw new ContentError('authoring-front-matter', { file, line: 1 },
    metadata.error.issues.map((issue) => issue.path.join('.') + ' ' + issue.message).join('；'))
  const meta = metadata.data
  const body = lines.slice(offset)
  const env = { definitions: [] as Definition[] }
  const tokens = md.parse(body.join('\n'), env)
  const first = tokens[0]
  if (first?.type !== 'heading_open' || first.tag !== 'h1') fail('authoring-title', offset + 1, '稿件正文以一个一级标题开始。')
  const title = inlineText(tokens[1]!)
  if (!title) fail('authoring-title', offset + 1, '一级标题需要文字。')

  const definitions = new Map<string, { kind: string; text: string }>()
  for (const definition of env.definitions) {
    const raw = body.slice(definition.start, definition.end).join('\n').trimEnd()
    const label = /^ {0,3}\[([^\]]+)\]:/.exec(raw)?.[1]
    if (!label) fail('authoring-reference', definition.start + offset + 1, '请核对引用定义的标签。')
    const key = definition.kind === 'reference' ? md.utils.normalizeReference(label!) : label!
    if (definitions.has(key)) fail('authoring-reference', definition.start + offset + 1, '引用定义重复：' + key)
    definitions.set(key, { kind: definition.kind, text: raw })
    body.fill('', definition.start, definition.end)
  }
  const allDefinitions = [...definitions.values()].map((definition) => definition.text).join('\n\n')
  const chapters: DraftChapter[] = []
  let chapter: DraftChapter | undefined = meta.structure === 'article'
    ? { title, line: offset + (first?.map?.[0] ?? 0) + 1, blocks: [], references: '', urls: [] }
    : undefined
  if (chapter) chapters.push(chapter)
  let start = first!.map![1]
  let images: DraftImage[] = []
  let lastLevel = 1
  const emit = (end: number) => {
    const raw = body.slice(start, end)
    const markdown = raw.join('\n').replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '')
    if (!markdown.trim() && !images.length) return
    const line = offset + start + Math.max(0, raw.findIndex((value) => value.trim())) + 1
    if (!chapter) throw new ContentError('authoring-chapters', { file, line }, '多章稿请把正文放在二级章标题下。')
    if (!markdown.trim()) fail('authoring-image-placement', line, '配图需要一个可附着的正文区块。')
    chapter.blocks.push({ line, markdown, images })
    images = []
  }
  for (let i = 3; i < tokens.length; i++) {
    const token = tokens[i]!
    if (token.type === 'footnote_block_open') break
    if (token.level !== 0 || !token.map) continue
    const [line, end] = token.map
    if (token.type === 'heading_open') {
      const level = Number(token.tag[1])
      if (level === 1 || level > lastLevel + 1) fail('authoring-heading-level', line + offset + 1, '标题层级需连续，全稿只使用一个一级标题。')
      lastLevel = level
      emit(line)
      start = line
      if (meta.structure === 'chapters' && level === 2) {
        const chapterTitle = inlineText(tokens[i + 1]!)
        if (!chapterTitle) fail('authoring-heading-level', line + offset + 1, '章标题需要文字。')
        chapter = { title: chapterTitle, line: line + offset + 1, blocks: [], references: '', urls: [] }
        chapters.push(chapter)
        start = end
      } else if (meta.structure === 'chapters') {
        body[line] = body[line]!.replace(/^( {0,3})#(?=#{2,5}(?:[ \t]|$))/, '$1')
      }
    }
    const inline = tokens[i + 1]
    if (token.type !== 'paragraph_open' || inline?.children?.length !== 1 || inline.children[0]?.type !== 'image') continue
    const image = inline.children[0]!
    const captionToken = tokens[i + 3]
    const captionEnd = captionToken?.type === 'paragraph_open' && captionToken.level === 0 ? captionToken.map?.[1] : undefined
    const caption = captionEnd === undefined ? undefined
      : /^\*图注：\s*([\s\S]+)\*$/.exec(body.slice(end, captionEnd).join('\n').trim())?.[1]?.trim()
    if (!caption || captionEnd === undefined) fail('authoring-image-caption', line + offset + 1, '独立配图后请另起一段填写 *图注：说明与来源*。')
    const alt = inlineText(image) || image.content.trim()
    if (!alt) fail('authoring-image-alt', line + offset + 1, '配图需要替代文本。')
    for (const ref of caption!.matchAll(/\[\^([^\]\s]+)\]/g)) {
      if (!definitions.has('^' + ref[1])) fail('missing-footnote', line + offset + 1, '图注引用缺少脚注定义：' + ref[0])
    }
    images.push({ href: String(image.attrGet('src') ?? ''), alt, caption: caption!, line: line + offset + 1 })
    body.fill('', line, captionEnd)
    i += 5
  }
  emit(body.length)
  if (!chapters.length || chapters.some((entry) => !entry.blocks.length)) fail('authoring-empty', offset + 1, '每章至少需要一个正文区块。')
  for (const entry of chapters) {
    const material = entry.blocks.flatMap((block) => [block.markdown, ...block.images.map((image) => image.caption)]).join('\n\n')
    const parsed = descendants(md.parse(material + '\n\n' + allDefinitions, {}))
    const labels = new Set(parsed.flatMap((token) => {
      const label = token.meta?.label
      if (typeof label !== 'string') return []
      if (token.type === 'footnote_open') return ['^' + label]
      if (token.type === 'link_open') return [label]
      return []
    }))
    entry.references = [...definitions.entries()].filter(([label]) => labels.has(label))
      .map(([, def]) => def.text).join('\n\n')
    entry.urls = [...new Set(parsed.filter((token) => token.type === 'link_open')
      .map((token) => String(token.attrGet('href') ?? '')).filter((href) => href.startsWith('https://')))]
  }
  return { title, meta, chapters }
}
