import type { Chapter, SearchPassage } from './content-types'
import { cleanText, normalizeSearch } from './text'

export function chapterSearchPassages(chapter: Chapter): SearchPassage[] {
  return chapter.blocks.flatMap((block) => (['zh', 'ja'] as const).flatMap((language) => {
    const passage = block[language]
    if (!passage) return []
    return [{
      book: chapter.bookId, chapter: chapter.id, block: block.id, language,
      heading: passage.heading ?? chapter.title[language] ?? chapter.title.zh,
      text: cleanText(passage.text),
    }]
  }))
}

export function matchPassages(docs: SearchPassage[], terms: string[]) {
  return docs.filter((passage) => {
    const text = normalizeSearch(passage.text)
    return terms.every((term) => text.includes(term))
  }).sort((a, b) => {
    const weight = (passage: SearchPassage) => terms.filter((term) => normalizeSearch(passage.heading).includes(term)).length
    return weight(b) - weight(a)
  }).slice(0, 24)
}
