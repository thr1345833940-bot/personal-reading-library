export type Language = 'zh' | 'ja'
export type ReadingMode = Language | 'paired' | 'columns' | 'with-zh'
export type TranslationStatus = 'current' | 'stale' | 'untracked' | 'missing'

export interface LocalizedText {
  zh: string
  ja?: string
}

export interface Media {
  id: string
  src: string
  small: string
  width: number
  height: number
  alt: LocalizedText
  caption: LocalizedText
  credit: string
  sourceUrl?: string
  position?: string
}

export interface Source {
  id: string
  title: string
  publisher: string
  url: string
  year?: number
}

export interface ChapterSummary {
  id: string
  title: LocalizedText
  description: string
  minutes: number
  count: number
  characters: number
  hasJapanese: boolean
}

export interface EpubPaths {
  zh: string
  ja?: string
}

export interface Tag {
  id: string
  label: string
  parent?: string
  aliases?: string[]
}

export interface Book {
  id: string
  title: LocalizedText
  description: LocalizedText
  tags: Tag[]
  series?: string
  published: string
  latestPublished?: string
  cover?: Media
  featured: boolean
  chapters: ChapterSummary[]
  epubs?: EpubPaths
}

export type SeriesEntry =
  | { id: string; book: string; intro?: boolean }
  | { id: string; intro?: boolean; planned: { title: LocalizedText; description?: LocalizedText } }

export interface Series {
  id: string
  title: LocalizedText
  description: LocalizedText
  aliases?: string[]
  entries: SeriesEntry[]
}

export interface Catalog {
  books: Book[]
  tags: Tag[]
  series: Series[]
  revision?: string
}

export interface Passage {
  html: string
  text: string
  heading: string | null
  version: string
}

export interface ChapterLink {
  label: string
  book: string
  chapter: string
  block?: string
}

export interface Block {
  id: string
  zh: Passage
  ja?: Passage
  translation: TranslationStatus
  figures: Media[]
  links: ChapterLink[]
  glossaryContext: Record<string, string>
}

export interface Chapter {
  backlinks?: ChapterLink[]
  bookId: string
  id: string
  title: LocalizedText
  description: string
  sources: Source[]
  blocks: Block[]
}

export interface GlossaryEntry {
  term: string
  aliases?: string[]
  origin: { language: string; word: string } | null
  meaning: string
  note?: string
  sources: { title: string; url: string }[]
}

export interface SearchPassage {
  book: string
  chapter: string
  block: string
  language: Language
  heading: string
  text: string
}
