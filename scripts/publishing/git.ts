import { spawnSync } from 'node:child_process'

const commandOutputLimit = 192 * 1024 * 1024

export function run(program: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; input?: Buffer | string } = {}) {
  const result = spawnSync(program, args, {
    cwd: options.cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...options.env },
    input: typeof options.input === 'string' ? Buffer.from(options.input) : options.input,
    maxBuffer: commandOutputLimit, encoding: 'buffer', windowsHide: true,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(program + ' 执行失败：' + result.stderr.toString('utf8').trim())
  return result.stdout
}

export function git(cwd: string, args: string[], input?: Buffer | string, env?: NodeJS.ProcessEnv) {
  return run('git', args, { cwd, input, env }).toString('utf8').trimEnd()
}

export const commitSha = (cwd: string, ref: string) => git(cwd, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'])

export function ancestor(cwd: string, old: string, newer: string) {
  const result = spawnSync('git', ['merge-base', '--is-ancestor', old, newer], { cwd, stdio: 'ignore' })
  if (result.status === 0 || result.status === 1) return result.status === 0
  throw new Error('无法核对提交祖先关系。')
}

export const changed = (cwd: string, before: string, after: string) =>
  git(cwd, ['diff', '--name-only', '--no-renames', '-z', before, after, '--']).split('\0').filter(Boolean)

export function blob(cwd: string, sha: string, path: string) {
  const entry = git(cwd, ['ls-tree', sha, '--', path])
  if (!entry) return null
  if (!/^100644 blob [a-f0-9]+\t/.test(entry) || entry.split('\t')[1] !== path) {
    throw new Error('稿件包含非普通文件、可执行文件或不支持的路径：' + path)
  }
  return run('git', ['cat-file', 'blob', sha + ':' + path], { cwd })
}

export function remoteHeads(cwd: string, remote: string) {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(remote)) throw new Error('请使用已配置的 Git 远端名称。')
  const result = git(cwd, ['ls-remote', '--heads', remote, 'refs/heads/main', 'refs/heads/publish'])
  const refs = new Map(result.split('\n').filter(Boolean).map((line) => {
    const [sha, ref] = line.split('\t')
    return [ref, sha]
  }))
  if (!refs.has('refs/heads/main')) throw new Error('远端没有 main。')
  return { main: refs.get('refs/heads/main')!, publish: refs.get('refs/heads/publish') ?? null }
}

export function hasCommit(cwd: string, sha: string) {
  const result = spawnSync('git', ['cat-file', '-e', sha + '^{commit}'], { cwd, stdio: 'ignore' })
  if (result.error) throw result.error
  return result.status === 0
}

export function stagingHeads(cwd: string, remote: string, main = remoteHeads(cwd, remote).main) {
  const result = git(cwd, ['ls-remote', '--heads', remote, 'refs/heads/staging/*'])
  return result.split('\n').filter(Boolean).flatMap((entry) => {
    const match = /^([a-f0-9]{40})\trefs\/heads\/staging\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(entry)
    if (!match) return []
    const commit = match[1]!
    const book = match[2]!
    const state = commit === main ? 'in-main'
      : hasCommit(cwd, main) && hasCommit(cwd, commit) ? (ancestor(cwd, commit, main) ? 'in-main' : 'needs-review')
      : 'unknown'
    return [{ book, commit, state }]
  })
}
