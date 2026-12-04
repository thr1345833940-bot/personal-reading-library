import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import type { Zippable } from 'fflate'
import { parseDocument } from 'htmlparser2'
import sharp from 'sharp'
import type { Book, Chapter, EpubPaths, Language, LocalizedText, Media } from '../src/lib/content-types'
import { readRoute } from '../src/lib/routes'

type HtmlNode = ReturnType<typeof parseDocument>['children'][number]
type Element = Extract<HtmlNode, { attribs: Record<string, string> }>

const xml = '<?xml version="1.0" encoding="utf-8"?>'
const locales = { zh: 'zh-CN', ja: 'ja' }
const labels = {
  zh: { contents: '目录', sources: '资料来源', link: '延伸阅读' },
  ja: { contents: '目次', sources: '参考資料', link: '関連する読み物' },
}

const emptyTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
const escape = (text: string) => text
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function localized(text: LocalizedText, language: Language) {
  return escape(text[language] ?? text.zh)
}

const css = `body { line-height: 1.65; }
h1, h2, h3, h4 { line-height: 1.35; }
p { margin: 0 0 0.9em; }
img { max-width: 100%; height: auto; }
.cover { text-align: center; }
figure { margin: 1.2em 0; }
figcaption, .credit, .footnotes, .sources, .translation-note { font-size: 0.9em; }
.credit { display: block; }
sup { font-size: 0.75em; }
blockquote { margin-left: 1em; padding-left: 0.65em; border-left: 0.1em solid; }
pre { white-space: pre-wrap; }
table { border-collapse: collapse; max-width: 100%; }
th, td { border: 0.06em solid; padding: 0.25em; text-align: left; }
.equation { text-align: center; margin: 1em 0; }
.supplement { border: 0.06em solid; padding: 0.6em; }
.supplement-title { font-weight: bold; }
`

function xhtml(title: string, language: Language, cssHref: string, body: string) {
  const lang = locales[language]
  return `${xml}
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">
<head><title>${title}</title><link rel="stylesheet" type="text/css" href="${cssHref}" /></head>
<body>${body}</body>
</html>
`
}

function* elements(nodes: HtmlNode[]): Generator<Element> {
  for (const node of nodes) {
    if ('attribs' in node) yield node
    if ('children' in node) yield* elements(node.children)
  }
}

type LinkResolver = (href: string) => string | undefined

function xhtmlNode(node: HtmlNode, resolveLink: LinkResolver, insideNoteref = false): string {
  if (node.type === 'text') return escape(node.data)
  if (!('attribs' in node)) return ''

  const classes = (node.attribs.class ?? '').split(/\s+/)
  if (node.name === 'rp') return ''
  if (node.name === 'eq' || node.name === 'eqn') {
    const math = Array.from(elements(node.children)).find((child) => child.name === 'math')
    const content = math ? xhtmlNode(math, resolveLink) : node.children.map((child) => xhtmlNode(child, resolveLink)).join('')
    return node.name === 'eqn' ? `<div class="equation">${content}</div>` : content
  }

  const children = node.children.map((child) =>
    xhtmlNode(child, resolveLink, insideNoteref || classes.includes('footnote-ref'))).join('')
  if (classes.includes('glossary-term')) return children
  if (node.name === 'summary') return `<p class="supplement-title">${children}</p>`

  const attrs = Object.fromEntries(Object.entries(node.attribs).filter(([key]) =>
    !key.startsWith('data-') && !['role', 'tabindex', 'target', 'rel', 'open'].includes(key)))
  if (node.name === 'a') {
    const href = resolveLink(attrs.href ?? '')
    if (!href) return children
    attrs.href = href
    if (insideNoteref) attrs['epub:type'] = 'noteref'
  }
  if (classes.includes('footnote-item')) attrs['epub:type'] = 'footnote'

  const tag = node.name === 'details' ? 'section' : node.name
  const attributes = Object.entries(attrs).map(([key, value]) => ` ${key}="${escape(value)}"`).join('')
  return emptyTags.has(tag) ? `<${tag}${attributes} />` : `<${tag}${attributes}>${children}</${tag}>`
}

function chapterPath(chapter: string) {
  return `chapters/${chapter}.xhtml`
}

function blockFragment(block: string) {
  return '#block-' + block
}

interface EpubImage {
  media: Media
  path: string
  type: string
  buffer: Uint8Array
}

async function readImages(publicDir: string, book: Book, chapters: Chapter[]) {
  const media = new Map<string, Media>()
  if (book.cover) media.set(book.cover.id, book.cover)
  for (const chapter of chapters) {
    for (const block of chapter.blocks) for (const figure of block.figures) media.set(figure.id, figure)
  }
  return new Map(await Promise.all([...media.values()].map(async (entry): Promise<[string, EpubImage]> => {
    const source = sharp(join(publicDir, entry.src))
    const alpha = (await source.metadata()).hasAlpha
    const buffer = await (alpha ? source.png() : source.jpeg({ quality: 87, mozjpeg: true })).toBuffer()
    return [entry.id, { media: entry, path: `images/${entry.id}.${alpha ? 'png' : 'jpg'}`,
      type: alpha ? 'image/png' : 'image/jpeg', buffer }]
  })))
}

function imageMarkup(image: EpubImage, language: Language, relative: string) {
  return `<img src="${relative}${image.path}" alt="${localized(image.media.alt, language)}" />`
}

function information(media: Media, language: Language) {
  const credit = media.sourceUrl ? `<a href="${escape(media.sourceUrl)}">${escape(media.credit)}</a>` : escape(media.credit)
  return `${localized(media.caption, language)} <span class="credit">${credit}</span>`
}

function chapterBody(chapter: Chapter, chapters: Map<string, Chapter>, language: Language, images: Map<string, EpubImage>) {
  const trees = chapter.blocks.map((block) => parseDocument(block[language]!.html))
  const anchorIds = new Set(chapter.sources.map((source) => 'source-' + source.id))
  for (const tree of trees) {
    for (const entry of elements(tree.children)) {
      if (entry.attribs.id) anchorIds.add(entry.attribs.id)
    }
  }

  function chapterLink(bookId: string, chapterId: string, blockId?: string) {
    const target = bookId === chapter.bookId ? chapters.get(chapterId) : undefined
    if (!target || (blockId && !target.blocks.some((block) => block.id === blockId))) return
    return chapterId + '.xhtml' + (blockId ? blockFragment(blockId) : '')
  }

  const resolveLink = (href: string) => {
    if (/^https:\/\//i.test(href)) return href
    if (href.startsWith('#/')) {
      const route = readRoute(href)
      return route.name === 'reader' ? chapterLink(route.book, route.chapter, route.block) : undefined
    }
    if (!href.startsWith('#')) return
    const fragment = href.slice(1)
    if (chapter.blocks.some((block) => block.id === fragment)) return blockFragment(fragment)
    if (anchorIds.has(fragment)) return href
  }

  const body = chapter.blocks.map((block, index) => {
    const rendered = trees[index]!.children.map((node) => xhtmlNode(node, resolveLink)).join('')
    const notice = language === 'ja' && block.translation !== 'current'
      ? `<p class="translation-note">${block.translation === 'stale' ? '中国語原文が更新されました。この訳文は確認待ちです。' : 'この訳文に対応する原文の版は未登録です。'}</p>`
      : ''
    const figures = block.figures.map((media) => `<figure>${imageMarkup(images.get(media.id)!, language, '../')}
<figcaption>${information(media, language)}</figcaption></figure>`).join('\n')
    const links = block.links.map((link) => {
      const href = chapterLink(link.book, link.chapter, link.block)
      return `<li>${href ? `<a href="${href}">${escape(link.label)}</a>` : escape(link.label)}</li>`
    }).join('')
    const related = links ? `<div><p>${labels[language].link}</p><ul>${links}</ul></div>` : ''
    return `<section id="block-${block.id}">${notice}${rendered}${figures}${related}</section>`
  }).join('\n')
  const sources = chapter.sources.map((source) =>
    `<li id="source-${source.id}"><a href="${escape(source.url)}">${escape(source.title)}</a> · ${escape(source.publisher)}${source.year ? ' · ' + source.year : ''}</li>`).join('\n')
  return `<h1>${localized(chapter.title, language)}</h1>
${body}
${sources ? `<section class="sources"><h2>${labels[language].sources}</h2><ol>${sources}</ol></section>` : ''}`
}

function publicationIdentifier(book: string, language: Language) {
  const bytes = createHash('sha256').update(`shuyu-epub:${book}:${language}`).digest().subarray(0, 16)
  bytes[6] = (bytes[6]! & 0x0f) | 0x80
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function epubLanguages(chapters: Chapter[]): Language[] {
  return chapters.length && chapters.every((chapter) => chapter.blocks.every((block) => block.ja))
    ? ['zh', 'ja'] : ['zh']
}

function packageBook(book: Book, chapters: Chapter[], images: Map<string, EpubImage>, language: Language, modified: string) {
  const cover = book.cover && images.get(book.cover.id)
  const title = localized(book.title, language)
  const files: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(`${xml}
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml" /></rootfiles>
</container>`),
    'EPUB/styles.css': strToU8(css),
    'EPUB/cover.xhtml': strToU8(xhtml(title, language, 'styles.css',
      `<section class="cover" epub:type="cover">
<h1>${title}</h1>${cover ? `<figure>${imageMarkup(cover, language, '')}<figcaption>${information(cover.media, language)}</figcaption></figure>` : ''}
<p>${localized(book.description, language)}</p></section>`)),
  }

  const index = new Map(chapters.map((chapter) => [chapter.id, chapter]))
  const navigation = chapters.map((chapter) =>
    `<li><a href="${chapterPath(chapter.id)}">${localized(chapter.title, language)}</a></li>`).join('\n')
  files['EPUB/nav.xhtml'] = strToU8(xhtml(labels[language].contents, language, 'styles.css',
    `<nav epub:type="toc" id="toc"><h1>${labels[language].contents}</h1><ol>${navigation}</ol></nav>`))

  const documents = chapters.map((chapter) => {
    const body = chapterBody(chapter, index, language, images)
    const path = chapterPath(chapter.id)
    files['EPUB/' + path] = strToU8(xhtml(localized(chapter.title, language), language, '../styles.css', body))
    return { id: `chapter-${chapter.id}`, path, hasMath: /<math(?:\s|>)/.test(body) }
  })
  for (const image of images.values()) files['EPUB/' + image.path] = [image.buffer, { level: 0 }]

  const manifest = documents.map((document) =>
    `<item id="${document.id}" href="${document.path}" media-type="application/xhtml+xml"${document.hasMath ? ' properties="mathml"' : ''} />`).join('\n')
  const mediaManifest = [...images.values()].map((image) =>
    `<item id="image-${image.media.id}" href="${image.path}" media-type="${image.type}"${image === cover ? ' properties="cover-image"' : ''} />`).join('\n')
  const spine = documents.map((document) => `<itemref idref="${document.id}" />`).join('\n')
  files['EPUB/package.opf'] = strToU8(`${xml}
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="publication-id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="publication-id">${publicationIdentifier(book.id, language)}</dc:identifier>
<dc:title>${title}</dc:title><dc:language>${locales[language]}</dc:language>
<dc:description>${localized(book.description, language)}</dc:description><dc:publisher>书屿</dc:publisher>
<dc:date>${book.published}</dc:date>
${[...new Set(book.tags.map((tag) => tag.label))].map((label) => `<dc:subject>${escape(label)}</dc:subject>`).join('\n')}
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml" />
<item id="toc" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
<item id="styles" href="styles.css" media-type="text/css" />
${manifest}
${mediaManifest}
</manifest>
<spine>
<itemref idref="cover" />
<itemref idref="toc" />
${spine}
</spine>
</package>`)
  return zipSync(files, { level: 6, mtime: new Date(modified) })
}

export async function writeEpubs(publicDir: string, book: Book, chapters: Chapter[], modified: string): Promise<EpubPaths> {
  const images = await readImages(publicDir, book, chapters)
  const target = join(publicDir, 'library/epub')
  await mkdir(target, { recursive: true })
  async function writeEdition(language: Language) {
    const name = `${book.id}-${language}.epub`
    await writeFile(join(target, name), packageBook(book, chapters, images, language, modified))
    return 'library/epub/' + name
  }
  const paths: EpubPaths = { zh: await writeEdition('zh') }
  if (epubLanguages(chapters).includes('ja')) paths.ja = await writeEdition('ja')
  return paths
}
