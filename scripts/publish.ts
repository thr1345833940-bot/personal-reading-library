import { parseArgs } from 'node:util'
import { applyPlan, importPlan, loadPlan, makePlan, publicationState, retryPublication } from './publishing/batch'
import { exportBundle } from './publishing/bundles'
import { stagingHeads } from './publishing/git'

try {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    base: { type: 'string' }, source: { type: 'string' }, out: { type: 'string' },
    remote: { type: 'string', default: 'origin' }, resume: { type: 'string' }, approve: { type: 'string' },
    'git-only': { type: 'boolean' },
  } })
  const [command, input, ...others] = positionals
  const cwd = process.cwd()
  if (command === 'list' && !input) {
    console.log(JSON.stringify(stagingHeads(cwd, values.remote), null, 2))
  } else if (!input) {
    throw new Error('请提供稿件 ID、稿件包或批次计划。')
  } else if (command === 'export' && !others.length && values.base && values.source && values.out) {
    const bundle = await exportBundle(cwd, input, values.base, values.source, values.out)
    console.log(JSON.stringify({ book: bundle.book, source: bundle.source, paths: bundle.changes.map(({ path }) => path) }))
  } else if (command === 'plan' && values.out) {
    const recovery = values.resume ? await loadPlan(cwd, values.resume) : undefined
    const plan = await makePlan(cwd, values.remote, [input, ...others], values.out, recovery)
    console.log(JSON.stringify({ main: plan.main, target: plan.target, approval: plan.approval, books: plan.books, changes: plan.changes }, null, 2))
  } else if (!others.length && ['apply', 'import', 'status', 'retry'].includes(command ?? '')) {
    const plan = await loadPlan(cwd, input)
    const approval = values.approve ?? ''
    const result = command === 'status' ? publicationState(cwd, plan, values['git-only'])
      : command === 'apply' ? applyPlan(cwd, plan, approval)
      : command === 'import' ? importPlan(cwd, plan, approval) : retryPublication(cwd, plan, approval)
    console.log(JSON.stringify(result, null, 2))
  } else {
    throw new Error('用法见 content/PUBLISHING.md。子命令为 list、export、plan、import、apply、status、retry。')
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
