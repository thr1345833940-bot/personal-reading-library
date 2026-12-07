const ignoredTags = new Set(['rt', 'rp', 'eq', 'eqn'])
const ignoredClasses = new Set(['footnote-ref', 'footnotes', 'footnotes-sep'])

export function skipAnchorElement(tag: string, classes: string | null) {
  return ignoredTags.has(tag.toLowerCase())
    || (classes ?? '').split(/\s+/).some((name) => ignoredClasses.has(name))
}

export function cleanText(text: string) {
  return text.replace(/\s+/g, ' ').trim()
}

// Count visible Chinese-body Unicode characters, including punctuation but not whitespace.
export function countBodyCharacters(text: string) {
  return Array.from(text.replace(/\s/gu, '')).length
}

export function normalizeSearch(text: string) {
  return text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim()
}

export function normalizeGlossarySearch(text: string) {
  return normalizeSearch(text).replace(/[ぁ-ゖ]/gu, (kana) => String.fromCharCode(kana.charCodeAt(0) + 0x60))
}
