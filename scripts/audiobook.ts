import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import type { Catalog, Chapter, Language } from '../src/lib/content-types'
import { digest, planSegments } from './audiobook-plan'

const root = resolve(import.meta.dirname, '..')
const { positionals: [command, ...selectors], values } = parseArgs({
  allowPositionals: true,
  options: {
    output: { type: 'string' }, series: { type: 'string' }, all: { type: 'boolean' },
    launcher: { type: 'string' }, 'reference-dir': { type: 'string' }, readings: { type: 'string' }, 'published-ref': { type: 'string', default: 'origin/main' },
  },
})
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const read = async <T>(path: string) => JSON.parse(await readFile(path, 'utf8')) as T
const generated = join(root, '.generated')
const expected = new Set(['scan', 'plan', 'generate', 'retry', 'update', 'check', 'prepare'])
if (!command || !expected.has(command)) {
  throw new Error('用法：pnpm audiobook <scan|plan|generate|retry|update|check|prepare> [book[/chapter][:zh|ja] ...] [--series ID | --all] [--output 绝对路径] [--reference-dir 目录]')
}
if (!selectors.length && !values.series && !values.all && command !== 'scan') throw new Error('请选择书目、系列，或显式使用 --all。')
const referenceDir = values['reference-dir'] ?? process.env.SHUYU_AUDIO_REFERENCE_DIR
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
      const segments = planSegments(chapter, language, readings[language], referenceDir ? 192 : 112)
      const info = { key, language, title: chapter.title[language] ?? chapter.title.zh, series: book.series,
        publishedSource, blocks, contentHash: digest(blocks) }
      const plan = { ...info, planHash: digest([info.contentHash, segments]), segments }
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
  const requested = values.output ?? process.env.SHUYU_AUDIO_ROOT
  if (!requested || !isAbsolute(requested)) throw new Error('请提供仓库外的绝对输出路径（--output 或 SHUYU_AUDIO_ROOT）。')
  function requireOutside(path: string) {
    const outside = relative(root, path)
    if (outside !== '..' && !outside.startsWith('..' + sep) && !isAbsolute(outside)) {
      throw new Error('语音资产必须留在主仓库之外。')
    }
  }
  requireOutside(resolve(requested))
  if (command === 'prepare' && rows.some((row) => !row.publishedSource)) throw new Error('待打包正文须与已上架基线一致。')
  await mkdir(requested, { recursive: true })
  const output = await realpath(requested)
  requireOutside(output)
  const file = join(output, 'plan-' + digest(rows) + '.json')
  const temp = file + '.' + process.pid + '.tmp'
  await writeFile(temp, JSON.stringify({ schema: 1, published, items: rows }))
  await rename(temp, file)
  console.log(file)
  if (command !== 'plan') {
    const launcher = values.launcher ?? process.env.SHUYU_TTS_LAUNCHER
    if (!launcher || !isAbsolute(launcher)) throw new Error('请设置 SHUYU_TTS_LAUNCHER 为本机 tts 启动器的绝对路径。')
    const result = spawnSync(launcher, ['python', join(root, 'scripts/audiobook-worker.py'), command, file, output, ...referenceArgs], { stdio: 'inherit' })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  }
}
