export type Route =
  | { name: 'library'; view: 'all' | 'saved' | 'recent'; query: string }
  | { name: 'book'; book: string }
  | { name: 'series'; series: string; language?: 'zh' | 'ja' }
  | { name: 'reader'; book: string; chapter: string; block?: string; back?: string; note?: string; language?: 'zh' | 'ja'; at?: number; trail?: string[] }
  | { name: 'notes'; book?: string }
  | { name: 'editorial'; book?: string }
  | { name: 'study' }
  | { name: 'missing' }

const id = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const trailTarget = /^#\/read\/[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+(?:\?at=(?:\d{1,3}|1000))?$/
const trimTrail = (entries: string[]) => entries.filter((entry) => entry.length < 270 && trailTarget.test(entry)).slice(-8)

export function readRoute(hash: string): Route {
  const [raw = '', query] = hash.replace(/^#/, '').split('?')
  const params = new URLSearchParams(query)
  const parts = raw.split('/').filter(Boolean)
  const [kind, book, chapter, block] = parts
  if (!kind || kind === 'library') {
    const view = params.get('view')
    return { name: 'library', view: view === 'recent' || view === 'saved' ? view : 'all', query: params.get('q') ?? '' }
  }
  if (kind === 'study' && parts.length === 1) return { name: 'study' }
  if (kind === 'notes' && parts.length === 1) return { name: 'notes', book: params.get('book') ?? undefined }
  if (kind === 'editorial' && parts.length === 1) return { name: 'editorial', book: params.get('book') ?? undefined }
  if (kind === 'book' && book && id.test(book) && parts.length === 2) return { name: 'book', book }
  if (kind === 'series' && book && id.test(book) && parts.length === 2) {
    const language = params.get('lang')
    return { name: 'series', series: book, language: language === 'ja' || language === 'zh' ? language : undefined }
  }
  if (kind === 'read' && book && chapter && parts.length <= 4 && [book, chapter, block ?? 'fallback'].every((part) => id.test(part))) {
    const back = params.get('back')
    const language = params.get('lang')
    const at = params.get('at')
    const trail = trimTrail(params.getAll('via'))
    return {
      name: 'reader', book, chapter, block, language: language === 'ja' || language === 'zh' ? language : undefined, note: params.get('note') ?? undefined,
      ...(at && /^(?:\d{1,3}|1000)$/.test(at) ? { at: Number(at) / 1000 } : {}),
      ...(trail.length ? { trail } : {}),
      back: back && /^#\/read\/[a-z0-9-]+\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(back) ? back : undefined,
    }
  }
  return { name: 'missing' }
}

export function readerLink(book: string, chapter: string, block?: string, options?: { back?: string; note?: string; language?: 'zh' | 'ja'; at?: number; trail?: string[] }) {
  const params = new URLSearchParams()
  if (options?.back) params.set('back', options.back)
  if (options?.note) params.set('note', options.note)
  if (options?.language) params.set('lang', options.language)
  if (options?.at && Number.isFinite(options.at)) params.set('at', String(Math.round(Math.max(0, Math.min(options.at, 1)) * 1000)))
  for (const entry of trimTrail(options?.trail ?? [])) params.append('via', entry)
  return `#/read/${book}/${chapter}${block ? '/' + block : ''}${params.size ? '?' + params : ''}`
}

export const bookLink = (id: string) => `#/book/${id}`
export const seriesLink = (id: string, language?: 'zh' | 'ja') => `#/series/${id}${language ? '?lang=' + language : ''}`
export const notesLink = (book?: string) => book ? `#/notes?book=${encodeURIComponent(book)}` : '#/notes'
export const editorialLink = (book?: string) => book ? `#/editorial?book=${encodeURIComponent(book)}` : '#/editorial'
export function libraryLink(view: 'all' | 'saved' | 'recent' = 'all', query = '') {
  const params = new URLSearchParams()
  if (view !== 'all') params.set('view', view)
  if (query.trim()) params.set('q', query.trim())
  return `#/library${params.size ? '?' + params : ''}`
}
