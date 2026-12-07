import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { latestPublicationDate } from '../scripts/publication-date'

test('latest publication uses the first-parent content revision, not staging or unrelated changes', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shuyu-publication-date-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const git = (args: string[], date = '2026-12-01T00:00:00Z') => execFileSync('git', args, {
    cwd: dir, stdio: 'pipe', encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  })
  const change = async (path: string, body: string) => {
    await mkdir(join(dir, path, '..'), { recursive: true })
    await writeFile(join(dir, path), body)
    git(['add', '--', path])
  }
  assert.equal(latestPublicationDate(dir, 'demo', '2026-11-20'), '2026-11-20')
  git(['init', '-b', 'main'])
  git(['config', 'user.name', 'Test'])
  git(['config', 'user.email', 'test@example.org'])
  await change('content/books/demo/zh.md', 'original')
  git(['commit', '-m', 'publish initial'])
  assert.equal(latestPublicationDate(dir, 'demo', '2026-11-20'), '2026-12-01')
  git(['checkout', '-b', 'staging/demo'])
  await change('content/books/demo/zh.md', 'revised')
  git(['commit', '-m', 'draft'], '2026-12-02T00:00:00Z')
  git(['checkout', 'main'])
  git(['merge', '--no-ff', 'staging/demo', '-m', 'publish revision'], '2026-12-06T16:30:00Z')
  assert.equal(latestPublicationDate(dir, 'demo', '2026-11-20'), '2026-12-07')
  await change('src/feature.ts', 'site feature')
  await change('content/books/other/zh.md', 'other publication')
  git(['commit', '-m', 'unrelated'], '2026-12-08T00:00:00Z')
  assert.equal(latestPublicationDate(dir, 'demo', '2026-11-20'), '2026-12-07')
  assert.equal(latestPublicationDate(dir, 'missing', '2026-11-20'), '2026-11-20')
})
