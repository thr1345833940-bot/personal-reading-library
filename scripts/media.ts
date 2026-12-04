import { parseArgs } from 'node:util'
import { MediaError } from './media/contracts'
import { prepareMedia, registerMedia } from './media/pipeline'

try {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    out: { type: 'string' }, cache: { type: 'string' }, width: { type: 'string' },
    refresh: { type: 'boolean' }, review: { type: 'string' },
  } })
  const [command, input, approvals] = positionals
  const { out, cache } = values
  if (!out || !cache || !input) throw new Error('请提供输入、--out 和 --cache。')
  if (command === 'prepare' && positionals.length === 2 && !values.review) {
    const report = await prepareMedia({ input, out, cache, width: values.width === undefined ? undefined : Number(values.width),
      refresh: values.refresh })
    const issues = report.items.filter((item) => item.status !== 'review')
    console.log(JSON.stringify({ output: out, candidates: report.items.length - issues.length, issues: issues.length }))
    if (issues.some((item) => item.required)) process.exitCode = 2
  } else if (command === 'register' && positionals.length === 3 && approvals && !values.width && !values.refresh) {
    const result = await registerMedia({ report: input, approvals, out, cache, review: values.review })
    console.log(JSON.stringify({ output: result.status === 'ready' ? out : undefined, ...result }))
    if (result.status !== 'ready') process.exitCode = 2
  } else {
    throw new Error('用法：pnpm content:media prepare <报告或请求> --out <报告> --cache <目录> [--refresh] [--width 2400]，或 register <报告> <批准> --out <复核候选> --cache <目录> [--review <现有复核>]')
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = error instanceof MediaError && error.status === 'pending' ? 2 : 1
}
