import { createHash } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { imageInput } from '../image-input'
import { z } from 'zod'
import { splitBlocks } from '../blocks'
import { ContentError } from '../content-issue'
import { createCompiler } from '../markdown'
import { bookSpec, id, seriesSpec, tagSpec, translationSpec } from '../spec'
import type { BookSpec, SeriesSpec } from '../spec'
import { allocateId, assignIdentities, blockBody, headingKey } from './identity'
import type { ReviewIssue } from './identity'
import { parseDraft } from './parse'
import type { DraftImage } from './parse'
import { createTagIndex } from '../tags'

const nonempty = z.string().trim().min(1)
const lines = z.string().regex(/^[1-9][0-9]*$/)
const choice = z.record(lines, z.union([z.literal('new'), id])).default({})
const imageReview = z.strictObject({
  file: nonempty.optional(), credit: nonempty.optional(),
  sourceUrl: z.url({ protocol: /^https$/ }).optional(), assetId: id.optional(),
})
export const reviewSpec = z.strictObject({
  summary: nonempty.optional(), tags: z.array(id).min(1).optional(), published: z.iso.date().optional(),
  sources: z.array(bookSpec.shape.sources.element.omit({ id: true })).default([]),
  images: z.record(nonempty, imageReview).default({}),
  chapterIds: choice, blockIds: choice,
  retire: z.record(z.string().regex(/^[a-z0-9-]+\/[a-z0-9-]+$/), id.nullable()).default({}),
  japanese: z.record(lines, z.number().int().positive()).default({}),
  seriesPlacement: z.enum(['insert', 'bind', 'move']).optional(),
})
const retirement = z.strictObject({ chapter: id, block: id, replacement: id.nullable() })
export const stateSpec = z.strictObject({
  version: z.literal(1), compiler: z.literal('authoring-v1'), master: z.literal('markdown'), book: id,
  sources: z.object({ zh: z.string(), ja: z.string().optional() }),
  files: z.record(z.string(), z.string()),
  lineage: z.array(retirement),
  identity: z.array(z.object({
    id, line: z.number(), blocks: z.array(z.object({ id, line: z.number(), excerpt: z.string() })),
  })),
  generatedFigures: z.record(id, z.array(z.object({ block: id, asset: id }))),
})
type State = z.infer<typeof stateSpec>
type Identity = State['identity'][number]
type ChangeStatus = 'new' | 'changed' | 'unchanged'
type Decision = Omit<Identity, 'blocks'> & { blocks: (Identity['blocks'][number] & { status: ChangeStatus })[] }
type Files = Map<string, Buffer>
type SeriesPlan = { id: string; order: number; baseline: string; changed: boolean }
type Chapter = BookSpec['chapters'][number]
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const stringify = (data: unknown) => JSON.stringify(data, null, 2) + '\n'
const chapterPath = (chapter: string, name: string) => 'chapters/' + chapter + '/' + name
const hashFiles = (files: Files) => Object.fromEntries([...files].sort(([a], [b]) => a.localeCompare(b)).map(([path, bytes]) => [path, digest(bytes)]))
const inside = (dir: string, path: string) => {
  const suffix = relative(dir, path)
  return !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith('..' + sep)
}
const statIfExists = (path: string) => lstat(path).catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') return undefined
  throw error
})

async function readBook(path: string) {
  const dir = await realpath(path)
  const files: Files = new Map()
  async function read(name: string, optional = false) {
    const source = join(dir, name)
    if (optional && !await statIfExists(source)) return undefined
    const actual = await realpath(source)
    if (!inside(dir, actual) || actual !== source || !(await lstat(actual)).isFile()) throw new Error('书稿包含非普通文件或越界路径：' + name)
    const bytes = await readFile(actual)
    files.set(name, bytes)
    return bytes.toString()
  }
  const book = bookSpec.parse(JSON.parse((await read('book.json'))!))
  if (book.id !== basename(dir)) throw new Error('修订目录名须与 book.json 的 ID 一致。')
  const chapters = await Promise.all(book.chapters.map(async (chapter) => {
    const file = chapterPath(chapter.id, 'zh.md')
    const zh = splitBlocks((await read(file))!, file)
    const jaFile = chapterPath(chapter.id, 'ja.md')
    const jaText = await read(jaFile, true)
    const metaText = await read(chapterPath(chapter.id, 'ja.meta.json'), true)
    return { chapter, zh, ja: jaText === undefined ? undefined : splitBlocks(jaText, jaFile),
      meta: translationSpec.parse(metaText ? JSON.parse(metaText) : {}) }
  }))
  for (const asset of book.assets) {
    if (!/^media\//.test(asset.file) || !inside(join(dir, 'media'), resolve(dir, asset.file))) {
      throw new Error('原书稿包含越界的媒体路径：' + asset.file)
    }
    await read(asset.file)
  }
  return { book, files, chapters, snapshot: hashFiles(files) }
}

function renderBlocks(blocks: { id: string; markdown: string }[], references: string, file: string) {
  const markdown = blocks.map((block) => '<!-- block: ' + block.id + ' -->\n\n' + block.markdown).join('\n\n') +
    (references ? '\n\n<!-- references -->\n\n' + references : '') + '\n'
  const checked = splitBlocks(markdown, file)
  if (checked.references !== references.trim() || checked.blocks.length !== blocks.length ||
    checked.blocks.some((block, index) => block.id !== blocks[index]!.id || block.markdown !== blocks[index]!.markdown)) {
    throw new ContentError('authoring-block-marker', { file }, '稿件中出现了会改变内部区块或引用结构的标记。')
  }
  return markdown
}

export interface CompileOptions {
  zh: string
  out: string
  content: string
  ja?: string
  base?: string
  state?: string
  adopt?: boolean
  rebase?: boolean
  review?: string
}

export async function compileAuthoring(options: CompileOptions) {
  const { zh: file, ja, base, content } = options
  const parent = await realpath(dirname(resolve(options.out)))
  const out = join(parent, basename(resolve(options.out)))
  if (inside(await realpath(content), out) || (base && inside(await realpath(base), out))) {
    throw new Error('请把输出放在馆藏和原书稿目录之外。')
  }
  if (await statIfExists(out)) throw new Error('输出路径已存在，请选用新的候选目录。')
  if ((options.state || options.adopt) && !base || base && Boolean(options.state) === Boolean(options.adopt)) {
    throw new Error('修订需指定 --base，并在 --state 与首次接管 --adopt 中选择一项。')
  }
  if (options.rebase && (!options.state || ja)) {
    throw new Error('重新确认基线需提供 --state，且本次只处理中文。')
  }
  const issues: ReviewIssue[] = []
  const decisions: Decision[] = []
  const retired: State['lineage'] = []
  const report = { status: 'review', book: undefined as string | undefined, issues, identity: decisions, lineage: retired,
    changes: [] as { file: string; kind: string }[], series: undefined as SeriesPlan | undefined,
    rebased: [] as string[], images: [] as (DraftImage & { language: 'zh' | 'ja'; file: string })[] }
  const publish = async (files: Files = new Map()) => {
    const stage = await mkdtemp(join(parent, '.authoring-'))
    try {
      files.set('report.json', Buffer.from(stringify(report)))
      for (const [name, bytes] of files) {
        const path = join(stage, name)
        if (!inside(stage, path)) throw new Error('候选文件路径越界。')
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, bytes, { flag: 'wx' })
      }
      if (await statIfExists(out)) throw new Error('输出目录已被另一流程占用。')
      await rename(stage, out)
    } finally {
      await rm(stage, { recursive: true, force: true })
    }
    return report
  }
  const issue = (code: string, message: string, line?: number, target = file) => issues.push({ code, file: target, line, message })

  const review = reviewSpec.parse(options.review ? JSON.parse(await readFile(options.review, 'utf8')) : {})
  const original = base ? await readBook(base) : undefined
  const state = options.state ? stateSpec.parse(JSON.parse(await readFile(options.state, 'utf8'))) : undefined
  if (state && original) {
    if (state.book !== original.book.id) throw new Error('快照与原书稿不属于同一本书。')
    for (const name of new Set([...Object.keys(state.files), ...Object.keys(original.snapshot)])) {
      // Normal translation backfill remains independent when only Chinese is being revised.
      if (!ja && /\/ja\.(?:md|meta\.json)$/.test(name)) continue
      if (state.files[name] !== original.snapshot[name]) issue('projection-drift', '原书稿与快照存在独立修改，请核对后以新基线接管：' + name)
    }
    if (issues.length && !options.rebase) return publish()
    if (issues.length) report.rebased = issues.splice(0).map((entry) => entry.message)
  }
  try {
    const zhText = await readFile(file, 'utf8')
    const jaText = ja ? await readFile(ja, 'utf8') : undefined
    const draft = parseDraft(zhText, file)
    const translation = jaText !== undefined ? parseDraft(jaText, ja!) : undefined
    if (draft.meta.language !== 'zh' || draft.meta.translation_of) issue('primary-language', '母稿应为中文，日文请经 --ja 提供。')
    if (translation && (translation.meta.language !== 'ja' || translation.meta.structure !== draft.meta.structure ||
      (translation.meta.translation_of && resolve(dirname(ja!), translation.meta.translation_of) !== resolve(file)))) {
      issue('translation-metadata', '请核对日文稿语言、结构及 translation_of。', 1, ja)
    }

    for (const [parsed, lang, path] of [[draft, 'zh', file], [translation, 'ja', ja!]] as const) {
      for (const chapter of parsed?.chapters ?? []) for (const block of chapter.blocks) {
        report.images.push(...block.images.map((image) => ({ ...image, language: lang, file: path })))
      }
    }
    const previous = original?.book
    // A legacy book is selected explicitly. Neither a title nor a filename can select it.
    const bookId = previous?.id ?? allocateId('b')
    report.book = bookId
    const existingChapters = original?.chapters ?? []
    const bookTags = review.tags ?? previous?.tags
    const summary = draft.meta.summary ?? review.summary ?? previous?.description.zh
    const published = review.published ?? previous?.published
    if (!bookTags?.length) issue('tags-review', '交稿时请在复核文件填写已有标签 ID。')
    if (!summary) issue('summary-review', '请在稿件或复核文件补充简介。')
    if (!published) issue('date-review', '请在复核文件填写上架日期。')
    if (review.tags || !previous?.category) {
      const tags = tagSpec.parse(JSON.parse(await readFile(join(content, 'tags.json'), 'utf8')))
      for (const tag of bookTags ?? []) if (!tags.some((item) => item.id === tag)) issue('unknown-tag', '未登记的标签：' + tag)
    }

    const usedKeys = (table: Record<string, unknown>, valid: number[], label: string) => {
      for (const line of Object.keys(table)) if (!valid.includes(Number(line))) {
        issue('invalid-review-line', label + ' 中的行号未定位到稿件：' + line, Number(line))
      }
    }
    usedKeys(review.chapterIds, draft.chapters.map((chapter) => chapter.line), 'chapterIds')
    usedKeys(review.blockIds, draft.chapters.flatMap((chapter) => chapter.blocks.map((block) => block.line)), 'blockIds')
    const repeat = !options.rebase && state?.sources.zh === digest(zhText)
    const chapterChoices = repeat ? Object.fromEntries(state!.identity.map((chapter) => [chapter.line, chapter.id])) : { ...review.chapterIds }
    const blockChoices = repeat ? Object.fromEntries(state!.identity.flatMap((chapter) =>
      chapter.blocks.map((block) => [block.line, block.id]))) : review.blockIds
    const retirements = repeat ? {} : review.retire
    if (draft.meta.structure === 'article' && existingChapters.length === 1 && !chapterChoices[draft.chapters[0]!.line]) {
      chapterChoices[draft.chapters[0]!.line] = existingChapters[0]!.chapter.id
    }
    const chapterIds = assignIdentities(draft.chapters.map((chapter) => ({
      line: chapter.line, label: chapter.title, text: chapter.blocks.map((block) => block.markdown).join('\n\n'),
    })), existingChapters.map(({ chapter, zh }) => ({
      id: chapter.id, label: chapter.title.zh, text: zh.blocks.map((block) => block.markdown).join('\n\n'),
    })), chapterChoices, issues, file, 'c')
    if (chapterIds.unmatched.length) issue('chapter-retirement-review',
      '章删除或跨章重组需人工处理阅读锚点：' + chapterIds.unmatched.map((chapter) => chapter.id).join('、'))

    const sources = [...(previous?.sources ?? [])]
    const assets = [...(previous?.assets ?? [])]
    const files: Files = new Map()
    for (const asset of assets) files.set(asset.file, original!.files.get(asset.file)!)
    const series = await planSeries(content, draft.meta.series, previous, bookId, review.seriesPlacement, report, issue)
    const draftBlocks = new Map<number, { chapter: string; id: string; images: { href: string; asset: string }[] }>()
    const generatedFigures: State['generatedFigures'] = {}
    const compiled: Chapter[] = []
    const validRetirements = new Set<string>()
    const sourceIds = (urls: string[], carried: string[], line: number) => {
      const ids = new Set(carried)
      for (const url of urls) {
        const existing = sources.find((source) => source.url === url)
        const approved = review.sources.find((source) => source.url === url)
        if (existing) ids.add(existing.id)
        else if (approved) {
          const source = { id: allocateId('s'), ...approved }
          sources.push(source)
          ids.add(source.id)
        } else issue('source-review', '请在 sources 核对并填写来源标题与出版者：' + url, line)
      }
      return [...ids]
    }

    const usedImages = new Map<string, { asset: string; image: DraftImage }>()
    const usedAssets = new Set<string>()
    async function importImage(image: DraftImage) {
      const used = usedImages.get(image.href)
      if (used) {
        if (used.image.alt !== image.alt || used.image.caption !== image.caption) {
          issue('image-caption-conflict', '同一配图使用了不同图注或替代文本：' + image.href, image.line)
        }
        return used.asset
      }
      const choice = review.images[image.href]
      const remote = /^[a-z][a-z0-9+.-]*:/i.test(image.href) || image.href.startsWith('//')
      const local = choice?.file ? resolve(dirname(options.review!), choice.file)
        : remote ? undefined : resolve(dirname(file), decodeURIComponent(image.href))
      if (!local || !await statIfExists(local)) {
        issue('image-file-review', '请将实际图片保存到本地，并在 images 中指定文件：' + image.href, image.line)
        return
      }
      const extension = extname(local).toLowerCase()
      if (!/^\.(png|jpe?g|webp|avif)$/.test(extension) || !(await lstat(local)).isFile()) {
        issue('image-file-review', '请提供 PNG、JPEG、WebP 或 AVIF 普通文件：' + image.href, image.line)
        return
      }
      const bytes = await readFile(local)
      try {
        const data = imageInput(bytes)
        await data.stats()
        const format = (await data.metadata()).format
        const expected = /^\.jpe?g$/.test(extension) ? 'jpeg' : extension === '.avif' ? 'heif' : extension.slice(1)
        if (format !== expected) throw new Error('扩展名不符')
      } catch {
        issue('image-decode', '图片无法按相应格式解码：' + image.href, image.line)
        return
      }
      const matches = assets.filter((asset) => files.get(asset.file)?.equals(bytes))
      const existing = choice?.assetId ? matches.find((asset) => asset.id === choice.assetId) : matches.length === 1 ? matches[0] : undefined
      if (choice?.assetId && !existing || matches.length > 1 && !existing) {
        issue('image-identity-review', '请确认已登记的配图 ID：' + image.href, image.line)
        return
      }
      const credit = choice?.credit ?? existing?.credit
      if (!credit) {
        issue('image-credit-review', '请核对配图权利并填写 credit：' + image.href, image.line)
        return
      }
      const id = existing?.id ?? allocateId('img')
      const asset = { ...existing, id, file: existing?.file ?? 'media/' + id + extension,
        alt: { ...existing?.alt, zh: image.alt }, caption: { ...existing?.caption, zh: image.caption.replace(/\[\^[^\]]+\]/g, '').trim() },
        credit, sourceUrl: choice?.sourceUrl ?? existing?.sourceUrl ?? (image.href.startsWith('https://') ? image.href : undefined) }
      if (usedAssets.has(id) && stringify(asset) !== stringify(existing)) {
        issue('image-caption-conflict', '同一图片文件使用了不同的图注、替代文本或来源：' + image.href, image.line)
        return
      }
      usedAssets.add(id)
      if (existing) assets[assets.indexOf(existing)] = asset
      else assets.push(asset)
      files.set(asset.file, bytes)
      usedImages.set(image.href, { asset: id, image })
      return id
    }

    const idsInOtherChapters = new Map<string, Set<string>>()
    for (const old of existingChapters) for (const block of old.zh.blocks) {
      const key = blockBody(block.markdown)
      if (!key) continue
      const ids = idsInOtherChapters.get(key) ?? new Set()
      ids.add(old.chapter.id)
      idsInOtherChapters.set(key, ids)
    }
    for (const chapter of draft.chapters) {
      const chapterId = chapterIds.assigned.get(chapter.line)
      if (!chapterId) continue
      const old = existingChapters.find((entry) => entry.chapter.id === chapterId)
      const prior = old?.zh.blocks ?? []
      const choices = assignIdentities(chapter.blocks.map((block) => ({ line: block.line, text: block.markdown, label: headingKey(block.markdown) })),
        prior.map((block) => ({ id: block.id, text: block.markdown, label: headingKey(block.markdown) })),
        blockChoices, issues, file, 'p')
      const originalIds = new Set(prior.map((block) => block.id))
      const generatedIds = new Set(choices.assigned.values())
      for (const block of choices.unmatched) {
        const key = chapterId + '/' + block.id
        validRetirements.add(key)
        if (!Object.hasOwn(retirements, key)) {
          issues.push({ code: 'retirement-review', file, line: chapter.line,
            message: '请核对拆分、合并或删除后该区块的去向：' + key, candidates: [block.id] })
          continue
        }
        const replacement = retirements[key]!
        if (replacement && (!generatedIds.has(replacement) || replacement === block.id) ||
          old?.ja?.blocks.some((entry) => entry.id === block.id) ||
          old?.chapter.links.some((link) => link.from === block.id) ||
          old?.chapter.figures.some((figure) => figure.block === block.id)) {
          issue('protected-retirement', '待退役区块含关联内容或继承目标无效，请先人工迁移：' + key, chapter.line)
          continue
        }
        retired.push({ chapter: chapterId, block: block.id, replacement })
      }

      const snapshot: Decision = { id: chapterId, line: chapter.line, blocks: [] }
      decisions.push(snapshot)
      const blocks: { id: string; markdown: string }[] = []
      const owns = state?.generatedFigures[chapterId] ?? []
      const figures = (old?.chapter.figures ?? []).filter((figure) => !owns.some((owned) => owned.block === figure.block && owned.asset === figure.asset))
      generatedFigures[chapterId] = []
      for (const block of chapter.blocks) {
        const id = choices.assigned.get(block.line)
        if (!id) continue
        const otherChapters = idsInOtherChapters.get(blockBody(block.markdown))
        if (!originalIds.has(id) && otherChapters?.size && !otherChapters.has(chapterId)) {
          issue('cross-chapter-move', '正文可能跨章移动，请人工处理原阅读锚点。', block.line)
        }
        const oldBlock = prior.find((entry) => entry.id === id)
        snapshot.blocks.push({ id, line: block.line, excerpt: block.markdown.replace(/\s+/g, ' ').slice(0, 90),
          status: oldBlock === undefined ? 'new' : oldBlock.markdown === block.markdown ? 'unchanged' : 'changed' })
        blocks.push({ id, markdown: block.markdown })
        const mapped = { id, chapter: chapterId, images: [] as { href: string; asset: string }[] }
        draftBlocks.set(block.line, mapped)
        for (const image of block.images) {
          const asset = await importImage(image)
          if (!asset) continue
          mapped.images.push({ href: image.href, asset })
          if (!figures.some((figure) => figure.asset === asset && figure.block === id)) {
            const figure = { block: id, asset }
            figures.push(figure)
            generatedFigures[chapterId]!.push(figure)
          }
        }
      }
      if (!blocks.length) continue
      files.set(chapterPath(chapterId, 'zh.md'), Buffer.from(renderBlocks(blocks, chapter.references, file)))
      for (const name of ['ja.md', 'ja.meta.json']) {
        const path = chapterPath(chapterId, name)
        const data = original?.files.get(path)
        if (data) files.set(path, data)
      }
      compiled.push({ ...old?.chapter, id: chapterId, title: { ...old?.chapter.title, zh: chapter.title },
        description: old?.chapter.description ?? summary ?? chapter.title, figures,
        sources: sourceIds(chapter.urls, old?.chapter.sources ?? [], chapter.line), links: old?.chapter.links ?? [] })
    }
    for (const key of Object.keys(retirements)) if (!validRetirements.has(key)) issue('invalid-retirement', '退役记录未定位到待退役区块：' + key)

    if (retired.length) {
      const keys = new Set(retired.map(({ chapter, block }) => chapter + '/' + block))
      for (const entry of await readdir(join(content, 'books'), { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue
        const manifest = join(content, 'books', entry.name, 'book.json')
        const donor = entry.name === bookId ? previous! : bookSpec.parse(JSON.parse(await readFile(manifest, 'utf8')))
        for (const chapter of donor.chapters) for (const link of chapter.links) {
          if (link.book === bookId && link.block && keys.has(link.chapter + '/' + link.block)) {
            issue('incoming-block-link', '其他章节仍链接到待退役区块，请同步调整链接：' + link.chapter + '/' + link.block, undefined, manifest)
          }
        }
      }
    }

    if (translation) {
      const mapping = review.japanese
      usedKeys(mapping, translation.chapters.flatMap((chapter) => chapter.blocks.map((block) => block.line)), 'japanese')
      const occupied = new Set<number>()
      const translatedChapters = new Set<string>()
      const translatedAssets = new Map<string, DraftImage>()
      for (const chapter of translation.chapters) {
        const possible = new Set<string>()
        const aligned: { id: string; markdown: string }[] = []
        const localizedImages: { asset: string; image: DraftImage }[] = []
        for (const block of chapter.blocks) {
          const selected = mapping[block.line]
          const anchor = selected === undefined ? undefined : draftBlocks.get(selected)
          if (!anchor || occupied.has(selected!)) {
            issue('translation-alignment', '请在 japanese 指定经核对的中文区块行号，每处仅对应一次。', block.line, ja)
            continue
          }
          occupied.add(selected!)
          possible.add(anchor.chapter)
          aligned.push({ id: anchor.id, markdown: block.markdown })
          for (const image of block.images) {
            const equivalent = anchor.images.find((item) => item.href === image.href)
            if (!equivalent) issue('translation-image-alignment', '日文配图需与对应中文区块共用图片引用。', image.line, ja)
            else localizedImages.push({ asset: equivalent.asset, image })
          }
        }
        if (possible.size !== 1) {
          issue('translation-chapter-alignment', '一个日文章须对应到同一个中文章。', chapter.line, ja)
          continue
        }
        const chapterId = [...possible][0]!
        if (translatedChapters.has(chapterId)) {
          issue('translation-chapter-alignment', '同一个中文章只能对应一个日文章。', chapter.line, ja)
          continue
        }
        translatedChapters.add(chapterId)
        const entry = compiled.find((item) => item.id === chapterId)!
        const old = existingChapters.find((item) => item.chapter.id === chapterId)
        if (old?.ja && !state) {
          issue('translation-baseline', '首次接管请保留已有日文，建立快照后再更新日文稿。', chapter.line, ja)
          continue
        }
        const originalJapanese = new Map(old?.ja?.blocks.map((block) => [block.id, block.markdown]))
        for (const block of aligned) originalJapanese.set(block.id, block.markdown)
        const order = decisions.find((item) => item.id === chapterId)!.blocks
        const result = order.filter((block) => originalJapanese.has(block.id)).map(({ id }) => ({ id, markdown: originalJapanese.get(id)! }))
        const references = chapter.references || old?.ja?.references || ''
        if (old?.ja?.references && references !== old.ja.references && old.ja.blocks.some((block) => !aligned.some((item) => item.id === block.id))) {
          issue('translation-reference-review', '修改日文共用引用时请同时核对全章已译区块。', chapter.line, ja)
        }
        files.set(chapterPath(chapterId, 'ja.md'), Buffer.from(renderBlocks(result, references, ja!)))
        if (old?.meta) {
          const stamp = structuredClone(old.meta)
          for (const block of result) {
            if (old.ja?.blocks.find((item) => item.id === block.id)?.markdown !== block.markdown || references !== old.ja.references) {
              delete stamp.source[block.id]
              delete stamp.context[block.id]
            }
          }
          const path = chapterPath(chapterId, 'ja.meta.json')
          if (stringify(old.meta) !== stringify(stamp)) files.set(path, Buffer.from(stringify(stamp)))
        }
        entry.title.ja = chapter.title
        entry.sources = sourceIds(chapter.urls, entry.sources, chapter.line)
        for (const { asset, image } of localizedImages) {
          const prior = translatedAssets.get(asset)
          if (prior && (prior.alt !== image.alt || prior.caption !== image.caption)) {
            issue('image-caption-conflict', '同一配图使用了不同日文图注或替代文本：' + image.href, image.line, ja)
            continue
          }
          translatedAssets.set(asset, image)
          const registered = assets.find((item) => item.id === asset)!
          registered.alt.ja = image.alt
          registered.caption.ja = image.caption.replace(/\[\^[^\]]+\]/g, '').trim()
        }
      }
    }

    if (issues.length) return publish()
    const book = bookSpec.parse({ ...previous, id: bookId,
      title: { zh: draft.title, ja: translation?.title ?? previous?.title.ja },
      description: { zh: summary, ja: translation?.meta.summary ?? previous?.description.ja },
      tags: bookTags, category: review.tags ? undefined : previous?.category, published, series: series.bookSeries,
      assets, sources, chapters: compiled })
    files.set('book.json', Buffer.from(stringify(book)))
    const tagFile = join(content, 'tags.json')
    const tags = tagSpec.parse(JSON.parse(await readFile(tagFile, 'utf8')))
    createTagIndex(tags, tagFile).bookTags(book, file)
    const { validate } = await createCompiler({}, false)
    for (const chapter of book.chapters) for (const lang of ['zh', 'ja'] as const) {
      const path = chapterPath(chapter.id, lang + '.md')
      const markdown = files.get(path)?.toString()
      if (markdown === undefined) continue
      const doc = splitBlocks(markdown, path)
      const context = { file: path, sources: new Set(chapter.sources) }
      for (const block of doc.blocks) validate(block, doc.references, lang, chapter.id, context)
    }
    if (original && JSON.stringify((await readBook(base!)).snapshot) !== JSON.stringify(original.snapshot)) {
      issue('projection-drift', '编译期间原书稿发生改动，请基于最新版本重试。')
      return publish()
    }
    if (report.series) {
      const manifest = join(content, 'series', report.series.id + '.json')
      const latest = seriesSpec.parse(JSON.parse(await readFile(manifest, 'utf8')))
      if (digest(stringify(latest)) !== report.series.baseline) {
        issue('series-drift', '编译期间系列清单发生改动，请重新核对计划顺序。', undefined, manifest)
        return publish()
      }
    }
    const nextFiles = hashFiles(files)
    const oldFiles = original?.snapshot ?? {}
    for (const path of new Set([...Object.keys(nextFiles), ...Object.keys(oldFiles)])) {
      if (nextFiles[path] !== oldFiles[path]) {
        report.changes.push({ file: path, kind: !oldFiles[path] ? 'add' : !nextFiles[path] ? 'delete' : 'modify' })
      }
    }
    const nextState: State = { version: 1, compiler: 'authoring-v1', master: 'markdown', book: bookId,
      sources: { zh: digest(zhText), ja: jaText === undefined ? state?.sources.ja : digest(jaText) },
      files: nextFiles, lineage: [...(state?.lineage ?? []), ...retired], generatedFigures,
      identity: decisions.map(({ id, line, blocks }) => ({ id, line, blocks: blocks.map(({ id, line, excerpt }) => ({ id, line, excerpt })) })) }
    const bundle: Files = new Map([...files].map(([path, bytes]) => ['books/' + bookId + '/' + path, bytes]))
    if (series.candidate) bundle.set('series/' + series.candidate.id + '.json', Buffer.from(stringify(series.candidate)))
    bundle.set('state.json', Buffer.from(stringify(nextState)))
    report.status = 'ready'
    return publish(bundle)
  } catch (error) {
    if (error instanceof ContentError) {
      issues.push({ ...error.location, code: error.code, message: error.message })
      return publish()
    }
    throw error
  }
}

async function planSeries(
  content: string, requested: { title: string; order: number } | undefined, previous: BookSpec | undefined,
  book: string, placement: 'insert' | 'bind' | 'move' | undefined,
  report: { series?: SeriesPlan },
  issue: (code: string, message: string) => void,
): Promise<{ bookSeries?: string; candidate?: SeriesSpec }> {
  if (!requested) return { bookSeries: previous?.series }
  const dir = join(content, 'series')
  const files = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const manifests = await Promise.all(files.filter((name) => name.endsWith('.json')).map(async (name) => {
    const manifest = join(dir, name)
    const series = seriesSpec.parse(JSON.parse(await readFile(manifest, 'utf8')))
    if (name !== series.id + '.json') throw new ContentError('series-file-mismatch', { file: manifest }, '文件名须与系列 ID 一致。')
    return series
  }))
  const matches = manifests.filter((series) => [series.id, series.title.zh, series.title.ja, ...(series.aliases ?? [])].includes(requested.title))
  const series = matches.length === 1 ? matches[0] : undefined
  if (!series) {
    issue('series-review', '请确认唯一匹配的系列清单后重试：' + requested.title)
    return {}
  }
  report.series = { id: series.id, order: requested.order, baseline: digest(stringify(series)), changed: false }
  if (previous?.series && ![series.id, ...(series.aliases ?? [])].includes(previous.series)) {
    issue('series-reassignment', '变更所属系列涉及两份清单，请先人工整理。')
    return {}
  }
  const entries = [...series.entries]
  const hasIntro = entries[0]?.intro === true
  const wantsIntro = requested.order === 0
  const index = wantsIntro ? 0 : requested.order - (hasIntro ? 0 : 1)
  const current = entries.findIndex((entry) => 'book' in entry && entry.book === book)
  if (hasIntro && ((current === 0 && !wantsIntro) ||
    (wantsIntro && current !== 0 && !(current === -1 && placement === 'bind' && 'planned' in entries[0]!)))) {
    issue('series-intro-review', '系列已有第 0 篇导读；替换或取消导读需先人工整理清单。')
    return {}
  }
  if (current === index && (!wantsIntro || hasIntro)) return { bookSeries: previous?.series ?? series.id }
  if (current !== -1 && placement === 'move' && index < entries.length) {
    const selected = entries.splice(current, 1)[0]!
    entries.splice(index, 0, wantsIntro ? { ...selected, intro: true } : selected)
  } else if (current === -1 && placement === 'bind' && entries[index] && 'planned' in entries[index]! && (hasIntro || !wantsIntro)) {
    entries[index] = { id: entries[index]!.id, book, ...(wantsIntro ? { intro: true as const } : {}) }
  } else if (current === -1 && placement === 'insert' && index <= entries.length) {
    entries.splice(index, 0, { id: allocateId('p'), book, ...(wantsIntro ? { intro: true as const } : {}) })
  } else {
    issue('series-placement-review', '请确认该篇是插入、绑定计划位或移动原条目（seriesPlacement）。')
    return {}
  }
  report.series.changed = true
  return { bookSeries: previous?.series ?? series.id, candidate: { ...series, entries } }
}
