import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { editionName, epubRegistry, matchedEdition, releaseFile } from './epub-version'
import type { EditionAsset } from './epub-version'
import { git, remoteHeads, run } from './publishing/git'

const [candidateDir, repository] = process.argv.slice(2)
if (!candidateDir || !repository || !/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('请提供生成目录及 GitHub 仓库名。')
const cwd = process.cwd()
const here = git(cwd, ['rev-parse', 'HEAD'])
const tag = 'epub-latest'
const candidate = epubRegistry.parse(JSON.parse(await readFile(join(candidateDir, 'editions.json'), 'utf8')))
const candidateIds = Object.keys(candidate)
if (!candidateIds.length) throw new Error('没有待验收 EPUB。')
const releaseState = async () => epubRegistry.parse(existsSync(releaseFile) ? JSON.parse(await readFile(releaseFile, 'utf8')) : {})
const gh = (args: string[]) => run('gh', [...args, '--repo', repository], { cwd }).toString('utf8')
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const downloadPath = (asset: EditionAsset) => join(candidateDir, 'public/library/epub', asset.name)
const equivalent = (before: typeof candidate[string] | undefined, after: typeof candidate[string]) =>
  Boolean(before && before.source === after.source && JSON.stringify(before.editions) === JSON.stringify(after.editions))

function checkBytes(asset: EditionAsset, data: Buffer) {
  if (data.length !== asset.bytes || hash(data) !== asset.sha256) throw new Error('EPUB 下载字节校验失败：' + asset.name)
}
const assets: EditionAsset[] = []
for (const [book, edition] of Object.entries(candidate)) {
  if (edition.sourceCommit !== here) throw new Error('电子书生成基线不是当前工作流提交。')
  matchedEdition(book, edition.source, edition)
  for (const [language, asset] of Object.entries(edition.editions)) if (asset) {
    if (asset.name !== editionName(book, language as 'zh' | 'ja', edition.source, asset.sha256)) throw new Error('EPUB 文件名不匹配。')
    checkBytes(asset, await readFile(downloadPath(asset)))
    assets.push(asset)
  }
}

async function remoteState() {
  const latest = remoteHeads(cwd, 'origin').main
  if (latest === here) return { latest, recorded: false }
  git(cwd, ['fetch', '--no-tags', 'origin', 'refs/heads/main'])
  const file = git(cwd, ['ls-tree', latest, '--', releaseFile])
  const registered = file ? epubRegistry.parse(JSON.parse(git(cwd, ['show', latest + ':' + releaseFile]))) : {}
  if (!candidateIds.every((book) => equivalent(registered[book], candidate[book]!))) {
    throw new Error('main 已前移且当前版本尚未登记。请从最新 main 重新运行 EPUB 发布。')
  }
  return { latest, recorded: true }
}
await remoteState()

function releaseAssets() {
  return new Set(z.object({ assets: z.array(z.object({ name: z.string() })) })
    .parse(JSON.parse(gh(['release', 'view', tag, '--json', 'assets']))).assets.map(({ name }) => name))
}
let remoteAssets: Set<string>
try { remoteAssets = releaseAssets() } catch (error) {
  if (!(error instanceof Error) || !/release not found|HTTP 404/i.test(error.message)) throw error
  gh(['release', 'create', tag, '--target', here, '--title', '书屿 EPUB', '--notes', '经 EPUBCheck 验证并登记源版本的电子书。'])
  remoteAssets = releaseAssets()
}

const downloads = await mkdtemp(join(tmpdir(), 'shuyu-epub-download-'))
try {
  for (const asset of assets) {
    if (!remoteAssets.has(asset.name)) gh(['release', 'upload', tag, downloadPath(asset)])
    // Download the existing or newly uploaded immutable asset before recording it.
    gh(['release', 'download', tag, '--pattern', asset.name, '--dir', downloads])
    checkBytes(asset, await readFile(join(downloads, asset.name)))
  }
} finally { await rm(downloads, { recursive: true, force: true }) }

const live = await remoteState()
let target = live.latest
if (!live.recorded) {
  const registered = await releaseState()
  const changed = candidateIds.filter((book) => !equivalent(registered[book], candidate[book]!))
  if (changed.length) {
    for (const book of changed) registered[book] = candidate[book]!
    const sorted = Object.fromEntries(Object.entries(registered).sort(([a], [b]) => a.localeCompare(b, 'en')))
    await writeFile(releaseFile, JSON.stringify(sorted, null, 2) + '\n')
    git(cwd, ['add', '--', releaseFile])
    git(cwd, ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
      'commit', '-m', 'Register verified EPUB editions'])
    target = git(cwd, ['rev-parse', 'HEAD'])
    git(cwd, ['push', '--force-with-lease=refs/heads/main:' + here, 'origin', target + ':refs/heads/main'])
  }
}
const runs = z.array(z.object({ status: z.string(), conclusion: z.string().nullable() }))
  .parse(JSON.parse(gh(['run', 'list', '--workflow', 'pages.yml', '--branch', 'main', '--commit', target, '--limit', '10',
    '--json', 'status,conclusion'])))
if (!runs.some((item) => item.conclusion === 'success' || item.status !== 'completed')) {
  gh(['workflow', 'run', 'pages.yml', '--ref', 'main', '-f', 'expected_sha=' + target, '-f', 'books=' + candidateIds.join(' ')])
}
console.log(JSON.stringify({ main: target, books: candidateIds, assets: assets.map(({ name }) => name) }))
