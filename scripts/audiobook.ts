import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import type { Catalog, Chapter, Language } from '../src/lib/content-types'
import { checkSpeechMapping, digest, planSegments } from './audiobook-plan'

const root = resolve(import.meta.dirname, '..')
const { positionals: [command, ...selectors], values } = parseArgs({
  allowPositionals: true,
  options: {
    output: { type: 'string' }, series: { type: 'string' }, all: { type: 'boolean' },
    port: { type: 'string' }, launcher: { type: 'string' }, 'reference-dir': { type: 'string' }, readings: { type: 'string' }, 'published-ref': { type: 'string', default: 'origin/main' },
  },
})
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const read = async <T>(path: string) => JSON.parse(await readFile(path, 'utf8')) as T
const generated = join(root, '.generated')
const expected = new Set(['scan', 'plan', 'generate', 'retry', 'update', 'check', 'prepare', 'local'])
if (!command || !expected.has(command)) {
  throw new Error('用法：pnpm audiobook <scan|plan|generate|retry|update|check|prepare|local> [book[/chapter][:zh|ja] ...] [--series ID | --all] [--output 绝对路径] [--reference-dir 目录]')
}
if (!selectors.length && !values.series && !values.all && command !== 'scan') throw new Error('请选择书目、系列，或显式使用 --all。')
const local = command === 'local'
if (local && (selectors.length !== 1 || !/^[a-z0-9-]+\/[a-z0-9-]+:(zh|ja)$/.test(selectors[0]!)
    || values.series || values.all || values.readings)) {
  throw new Error('local 需要一个书目/章节:语种选择器，读法使用该书目的候选配置。')
}
const tts = join(homedir(), 'Documents/ChatGPT/开发/qwen3-tts-local')
const requested = values.output ?? process.env.SHUYU_AUDIO_ROOT
  ?? (local ? join(homedir(), 'Documents/ChatGPT/开发/mac-workstation-local/shuyu-audio', selectors[0]!.replace(/[/:]/g, '-')) : undefined)
const port = Number(values.port ?? '4188')
if (local && (!Number.isInteger(port) || port < 1024 || port > 65535)) throw new Error('预览端口须为 1024 至 65535 的整数。')

async function outputDirectory() {
  if (!requested || !isAbsolute(requested)) throw new Error('请提供仓库外的绝对输出路径（--output 或 SHUYU_AUDIO_ROOT）。')
  function requireOutside(path: string) {
    const outside = relative(root, path)
    if (!outside || (outside !== '..' && !outside.startsWith('..' + sep) && !isAbsolute(outside))) {
      throw new Error('语音资产必须留在主仓库之外。')
    }
  }
  requireOutside(resolve(requested))
  await mkdir(requested, { recursive: true })
  const output = await realpath(requested)
  requireOutside(output)
  return output
}

const localOutput = local ? await outputDirectory() : undefined
const referenceDir = values['reference-dir'] ?? process.env.SHUYU_AUDIO_REFERENCE_DIR ?? (local ? join(tts, 'reference-presets/shuyu') : undefined)
const referenceArgs = referenceDir ? [resolve(referenceDir)] : []
const published = git('rev-parse', '--verify', values['published-ref'] + '^{commit}')
const build = spawnSync('pnpm', ['content:build'], { cwd: root, stdio: ['ignore', 2, 2] })
if (build.status !== 0) throw new Error('正文构建失败。')
const catalog = await read<Catalog>(join(generated, 'catalog.json'))
const paths = new Set(git('ls-tree', '-r', '--name-only', published, '--', 'content/books').split('\n'))
const worktreeChanges = [
  ...git('diff', '--no-renames', '--name-only', published, '--', 'content/books').split('\n'),
  ...git('ls-files', '--others', '--exclude-standard', '--', 'content/books').split('\n'),
]
const changedChapters = new Set(worktreeChanges
  .filter((file) => /^content\/books\/[^/]+\/chapters\/[^/]+\//.test(file))
  .map((file) => file.split('/').slice(0, 5).join('/')))
const lexicon = z.object({
  zh: z.record(z.string().min(1).max(48), z.string().min(1).max(96)).optional(),
  ja: z.record(z.string().min(1).max(48), z.string().min(1).max(96)).optional(),
}).strict().parse(values.readings ? await read<unknown>(values.readings) : {})
const readings = { zh: new Map(Object.entries(lexicon.zh ?? {})), ja: new Map(Object.entries(lexicon.ja ?? {})) }
for (const [term, spoken] of [...readings.zh, ...readings.ja]) {
  if (/\r|\n/u.test(term + spoken) || !term.trim() || !spoken.trim()) throw new Error('读法条目必须是单行非空文本。')
}
const readingOptions = z.record(z.string().min(1).max(48), z.array(z.string().min(1).max(96)).min(1).max(5))
const proposal = z.object({ readings: z.record(z.string(), z.string().nullable()), unloaded: z.literal(true) }).passthrough()

async function localReadings(book: string, chapter: Chapter, language: Language, contentHash: string) {
  const options = readingOptions.parse(await read<unknown>(join(root, 'scripts/audiobook-readings', book + '.' + language + '.json')))
  const entries = Object.entries(options).flatMap(([term, forms]) => {
    const contexts = chapter.blocks.flatMap((block) => (block[language]?.text ?? '').split('\n').flatMap((line) => {
      const index = line.indexOf(term)
      return index < 0 ? [] : [line.slice(Math.max(0, index - 42), index + term.length + 42)]
    })).slice(0, 3)
    return contexts.length ? [{ term, options: forms, contexts }] : []
  })
  if (!entries.length) throw new Error('正文中没有匹配到可验证的读法候选。')
  const helper = join(root, 'scripts/audiobook-readings.py')
  const assist = process.env.SHUYU_LLM_ASSIST ?? join(homedir(), 'Documents/ChatGPT/开发/mac-workstation-local/llm-qwen35-9b/assist.py')
  const fingerprint = digest([contentHash, entries, await readFile(helper, 'utf8'), await readFile(assist, 'utf8')])
  const receipt = join(localOutput!, 'readings-' + fingerprint + '.json')
  let result
  try {
    result = proposal.parse(await read<unknown>(receipt))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    console.log('Qwen3.5 选择读法')
    const response = spawnSync(process.env.SHUYU_LLM_PYTHON ?? '/opt/homebrew/bin/python3.12',
      [helper, assist, join(localOutput!, 'llm-' + Date.now() + '.log')],
      { input: JSON.stringify(entries), encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] })
    if (response.error) throw response.error
    if (response.status !== 0) throw new Error('Qwen 读法失败。保留日志供重试。')
    result = proposal.parse(JSON.parse(response.stdout))
    const temp = receipt + '.' + process.pid + '.tmp'
    await writeFile(temp, JSON.stringify({ ...result, entries }, null, 2))
    await rename(temp, receipt)
  }
  if (Object.keys(result.readings).length !== entries.length || entries.some(({ term, options: forms }) => {
    const value = result.readings[term]
    return value !== null && (value === undefined || !forms.includes(value))
  })) throw new Error('读法回执超出候选范围。')
  const selected = new Map(Object.entries(result.readings).filter((row): row is [string, string] => row[1] !== null))
  console.log('读法回执', receipt)
  return selected
}

const rows = []
const matched = new Set<string>()
for (const book of catalog.books) {
  if (values.series && book.series !== values.series) continue
  for (const summary of book.chapters) {
    const chapter = await read<Chapter>(join(generated, 'public/library/books', book.id, summary.id + '.json'))
    const key = book.id + '/' + chapter.id
    const sourceDir = 'content/books/' + book.id + '/chapters/' + chapter.id
    if (!paths.has(sourceDir + '/zh.md')) continue
    const publishedSource = !changedChapters.has(sourceDir)
    for (const language of ['zh', 'ja'] as const satisfies Language[]) {
      const chosen = selectors.filter((selector) => [book.id, key, book.id + ':' + language, key + ':' + language].includes(selector))
      if (selectors.length && !chosen.length) continue
      const translations = chapter.blocks.filter((block) => block.translation === 'current').length
      if (language === 'ja' && (!paths.has(sourceDir + '/ja.md') || translations !== chapter.blocks.length)) continue
      chosen.forEach((selector) => matched.add(selector))
      const blocks = chapter.blocks.map((block) => ({ id: block.id, revision: block[language]!.version, length: block[language]!.text.length }))
      const info = { key, language, title: chapter.title[language] ?? chapter.title.zh, series: book.series,
        publishedSource, blocks, contentHash: digest(blocks) }
      if (local && !publishedSource) throw new Error('本地试点要求正文与已发布基线一致。')
      const selected = local ? await localReadings(book.id, chapter, language, info.contentHash) : readings[language]
      const segments = planSegments(chapter, language, selected, referenceDir ? 192 : 112)
      const plan = { ...info, planHash: digest([info.contentHash, segments]), segments }
      if (localOutput) {
        const mapped = checkSpeechMapping(chapter, language, segments, selected)
        await writeFile(join(localOutput, 'mapping-check.json'), JSON.stringify({
          published, version: info.contentHash, segments: segments.length, mapped,
        }, null, 2))
      }
      if (segments.length) rows.push(plan)
    }
  }
}
for (const selector of selectors) if (!matched.has(selector)) throw new Error('无已上架且译文完整的匹配项：' + selector)
if (!rows.length) throw new Error('没有可用语种。')
if (command === 'scan') {
  console.log(JSON.stringify({ schema: 1, published, items: rows.map(({ segments, ...row }) => ({
    ...row, segments: segments.length, characters: segments.reduce((sum, segment) => sum + segment.spoken.length, 0),
  })) }, null, 2))
} else {
  if (command === 'prepare' && rows.some((row) => !row.publishedSource)) throw new Error('待打包正文须与已上架基线一致。')
  const output = localOutput ?? await outputDirectory()
  const file = join(output, 'plan-' + digest(rows) + '.json')
  const temp = file + '.' + process.pid + '.tmp'
  await writeFile(temp, JSON.stringify({ schema: 1, published, items: rows }))
  await rename(temp, file)
  console.log(file)
  if (command !== 'plan') {
    const launcher = values.launcher ?? process.env.SHUYU_TTS_LAUNCHER ?? (local ? join(tts, 'tts') : undefined)
    if (!launcher || !isAbsolute(launcher)) throw new Error('请设置 SHUYU_TTS_LAUNCHER 为本机 tts 启动器的绝对路径。')
    const stages = local ? ['generate', 'prepare'] : [command]
    for (const stage of stages) {
      if (local && stage === 'prepare') {
        const target = 'content/books/' + rows[0]!.key.replace('/', '/chapters/')
        if (git('diff', '--name-only', published, '--', target)
          || git('ls-files', '--others', '--exclude-standard', '--', target)) {
          throw new Error('生成期间正文发生变化。已保留片段缓存，请核对版本后续跑。')
        }
      }
      const result = spawnSync(launcher, ['python', join(root, 'scripts/audiobook-worker.py'), stage, file, output, ...referenceArgs], { stdio: 'inherit' })
      if (result.error) throw result.error
      if (result.status !== 0) {
        process.exitCode = result.status ?? 1
        break
      }
    }
    if (local && !process.exitCode) {
      const { previewLocalTrack } = await import('./audiobook-local-preview')
      await previewLocalTrack(root, output, port, rows[0]!.key, rows[0]!.language)
    }
  }
}
