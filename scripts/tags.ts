import { contentHash } from './blocks'
import { ContentError } from './content-issue'
import type { BookSpec } from './spec'
import type { Tag } from '../src/lib/content-types'

const siblingKey = (label: string, parent?: string) =>
  (parent ?? '') + '\0' + label.normalize('NFKC').trim().toLowerCase()

export function createTagIndex(definitions: Tag[], file: string) {
  const tags = new Map<string, Tag>()
  const names = new Map<string, Tag>()

  function register(tag: Tag) {
    const location = { file, field: tag.id }
    if (tags.has(tag.id)) throw new ContentError('duplicate-tag-id', location, '为标签使用唯一的 ID。')
    for (const label of [tag.label, ...(tag.aliases ?? [])]) {
      const key = siblingKey(label, tag.parent)
      const existing = names.get(key)
      if (existing && existing !== tag) {
        throw new ContentError('duplicate-tag-label', location, `同级标签「${label}」已由 ${existing.id} 使用。请复用已有标签或更名。`)
      }
      names.set(key, tag)
    }
    tags.set(tag.id, tag)
    return tag
  }

  for (const tag of definitions) register(tag)
  for (const tag of tags.values()) {
    if (tag.parent === undefined) continue
    const parent = tags.get(tag.parent)
    if (!parent || parent.parent !== undefined) {
      throw new ContentError('invalid-tag-parent', { file, field: tag.id + '.parent' },
        `父标签 ${tag.parent} 必须是已定义的一级标签。`)
    }
  }

  function legacyTag(label: string, parent?: string) {
    const key = siblingKey(label, parent)
    const existing = names.get(key)
    if (existing) return existing
    const id = 'legacy-' + contentHash(key).slice(0, 24)
    return register({ id, label, parent })
  }

  function bookTags(input: Pick<BookSpec, 'category' | 'tags'>, bookFile: string) {
    const effective = new Map<string, Tag>()
    if (input.category !== undefined) {
      const root = legacyTag(input.category)
      effective.set(root.id, root)
      for (const label of input.tags) {
        const child = legacyTag(label, root.id)
        effective.set(child.id, child)
      }
    } else {
      for (const [index, id] of input.tags.entries()) {
        const tag = tags.get(id)
        if (!tag) {
          throw new ContentError('unknown-tag', { file: bookFile, field: `tags[${index}]` },
            `引用了未知标签 ${id}。请使用标签表中的 ID 或在同一次提交中定义它。`)
        }
        if (tag.parent !== undefined) effective.set(tag.parent, tags.get(tag.parent)!)
        effective.set(tag.id, tag)
      }
    }
    return [...effective.values()]
  }

  return { tags, bookTags }
}
