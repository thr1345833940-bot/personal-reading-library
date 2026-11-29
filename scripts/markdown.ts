import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'
import container from 'markdown-it-container'
import texmath from 'markdown-it-texmath'
import katex from 'katex'
import { parseDocument } from 'htmlparser2'
import kuromoji from 'kuromoji'
import type { IpadicFeatures, Tokenizer } from 'kuromoji'
import { contentHash } from './blocks'
import type { MarkdownBlock } from './blocks'
import { cleanText, skipAnchorElement } from '../src/lib/text'
import type { Language, Passage } from '../src/lib/content-types'

type HtmlNode = ReturnType<typeof parseDocument>['children'][number]

function nodeText(node: HtmlNode): string {
  if (node.type === 'text') return node.data
  if ('attribs' in node && skipAnchorElement(node.name, node.attribs.class ?? null)) return ''
  return 'children' in node ? node.children.map(nodeText).join('') : ''
}

const require = createRequire(import.meta.url)
const dictionary = resolve(dirname(require.resolve('kuromoji')), '../dict')

const hira = (text: string) => text.replace(/[ァ-ヶ]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
const katakana = /^[\p{Script=Katakana}ー]{2,}$/u

export async function createCompiler(readings: Record<string, string>, needsJapanese: boolean) {
  const tokenizer = needsJapanese
    ? await new Promise<Tokenizer<IpadicFeatures>>((ready, fail) => {
      kuromoji.builder({ dicPath: dictionary }).build((error, instance) => {
        if (error) fail(error)
        else ready(instance)
      })
    })
    : undefined
  const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false })
  const escape = markdown.utils.escapeHtml
  const terms = Object.keys(readings).sort((a, b) => b.length - a.length)
  const special = new RegExp([...terms.map((term) => RegExp.escape(term)), '[\\p{Script=Katakana}ー]{2,}'].join('|'), 'gu')
  const ruby = (surface: string, reading: string) => (
    `<ruby>${escape(surface)}<rp>（</rp><rt>${escape(reading)}</rt><rp>）</rp></ruby>`
  )

  function japanese(text: string, insideLink: boolean): string {
    const ordinary = (value: string) => {
      if (!value || !tokenizer || !/\p{Script=Han}/u.test(value)) return escape(value)
      const tokens = tokenizer.tokenize(value)
      if (tokens.map((token) => token.surface_form).join('') !== value) return escape(value)
      return tokens.map((token) => token.reading && /\p{Script=Han}/u.test(token.surface_form)
        ? ruby(token.surface_form, hira(token.reading))
        : escape(token.surface_form)).join('')
    }
    let result = ''
    let cursor = 0
    for (const match of text.matchAll(special)) {
      const term = match[0]
      result += ordinary(text.slice(cursor, match.index))
      if (Object.hasOwn(readings, term)) result += ruby(term, readings[term]!)
      else if (katakana.test(term) && !insideLink) {
        result += `<span class="glossary-term" role="button" tabindex="0" data-term="${escape(term)}" aria-label="查询 ${escape(term)}">${escape(term)}</span>`
      } else result += escape(term)
      cursor = match.index + term.length
    }
    return result + ordinary(text.slice(cursor))
  }

  markdown.use(footnote)
  markdown.use(texmath, { engine: katex, delimiters: 'dollars', katexOptions: { trust: false, throwOnError: false } })
  markdown.use(container, 'details', {
    render(tokens: readonly { nesting: number; info: string }[], index: number) {
      const token = tokens[index]!
      return token.nesting === 1
        ? `<details class="supplement"><summary>${escape(token.info.trim().slice('details'.length).trim() || '补充资料')}</summary>\n`
        : '</details>\n'
    },
  })
  markdown.validateLink = (url) => /^https:\/\//i.test(url) || url.startsWith('#')
  markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
    const token = tokens[index]!
    if (String(token.attrGet('href')).startsWith('https://')) {
      token.attrSet('target', '_blank')
      token.attrSet('rel', 'noopener noreferrer')
    }
    return renderer.renderToken(tokens, index, options)
  }
  markdown.renderer.rules.text = (tokens, index, _options, env) => {
    const token = tokens[index]!
    return env?.lang === 'ja' ? japanese(token.content, token.meta?.insideLink === true) : escape(token.content)
  }

  return (block: MarkdownBlock, references: string, lang: Language, chapterKey: string): Passage => {
    const input = references ? `${block.markdown}\n\n${references}` : block.markdown
    const env = { lang, docId: `${chapterKey}-${lang}-${block.id}` }
    const tokens = markdown.parse(input, env)
    for (const token of tokens) {
      let link = false
      for (const inline of token.children ?? []) {
        if (inline.type === 'image') {
          throw new Error(`${chapterKey}/${lang}/${block.id}: register pictures under chapters[].figures in book.json`)
        }
        if (inline.type === 'link_open') link = true
        if (inline.type === 'link_close') link = false
        if (link && inline.type === 'text') inline.meta = { insideLink: true }
      }
    }
    const headingIndex = tokens.findIndex((token) => token.type === 'heading_open')
    const headingInline = headingIndex >= 0 ? tokens[headingIndex + 1] : undefined
    const heading = headingInline?.children
      ? cleanText(nodeText(parseDocument(markdown.renderer.renderInline(headingInline.children, markdown.options, env))))
      : null
    const html = markdown.renderer.render(tokens, markdown.options, env)
    return { html, text: nodeText(parseDocument(html)), heading, version: contentHash(input) }
  }
}
