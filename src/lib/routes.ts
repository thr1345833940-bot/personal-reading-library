export type Route =
  | { name: 'library'; view: 'all' | 'saved' | 'recent'; query: string }
  | { name: 'book'; book: string }
  | { name: 'reader'; book: string; chapter: string; block?: string; back?: string; note?: string; language?: 'zh' | 'ja' }
  | { name: 'notes'; book?: string }
  | { name: 'missing' }

const id = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function readRoute(hash: string): Route {
  const [raw = '', query] = hash.replace(/^#/, '').split('?')
  const params = new URLSearchParams(query)
  const parts = raw.split('/').filter(Boolean)
  const [kind, book, chapter, block] = parts
  if (!kind || kind === 'library') {
    const view = params.get('view')
    return { name: 'library', view: view === 'recent' || view === 'saved' ? view : 'all', query: params.get('q') ?? '' }
  }
  if (kind === 'notes' && parts.length === 1) return { name: 'notes', book: params.get('book') ?? undefined }
  if (kind === 'book' && book && id.test(book) && parts.length === 2) return { name: 'book', book }
  if (kind === 'read' && book && chapter && parts.length <= 4 && [book, chapter, block ?? 'fallback'].every((part) => id.test(part))) {
    const back = params.get('back')
    const language = params.get('lang')
    return {
      name: 'reader', book, chapter, block, language: language === 'ja' || language === 'zh' ? language : undefined, note: params.get('note') ?? undefined,
      back: back && /^#\/read\/[a-z0-9-]+\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(back) ? back : undefined,
    }
  }
  return { name: 'missing' }
}

export function readerLink(book: string, chapter: string, block?: string, options?: { back?: string; note?: string; language?: 'zh' | 'ja' }) {
  const params = new URLSearchParams()
  if (options?.back) params.set('back', options.back)
  if (options?.note) params.set('note', options.note)
  if (options?.language) params.set('lang', options.language)
  return `#/read/${book}/${chapter}${block ? '/' + block : ''}${params.size ? '?' + params : ''}`
}

export const bookLink = (id: string) => `#/book/${id}`
export const notesLink = (book?: string) => book ? `#/notes?book=${encodeURIComponent(book)}` : '#/notes'
export function libraryLink(view: 'all' | 'saved' | 'recent' = 'all', query = '') {
  const params = new URLSearchParams()
  if (view !== 'all') params.set('view', view)
  if (query.trim()) params.set('q', query.trim())
  return `#/library${params.size ? '?' + params : ''}`
}
