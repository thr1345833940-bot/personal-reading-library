import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { compileAuthoring } from './authoring/compile'

try {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    out: { type: 'string' }, ja: { type: 'string' }, base: { type: 'string' },
    state: { type: 'string' }, adopt: { type: 'boolean' }, rebase: { type: 'boolean' }, review: { type: 'string' }, content: { type: 'string' },
  } })
  if (positionals.length !== 1 || !values.out) {
    throw new Error('Usage: pnpm content:compile <zh.md> --out <new-dir> [--ja <ja.md>] [--base <book-dir> (--state <state.json> | --adopt)] [--review <review.json>] [--rebase] [--content <content-root>]')
  }
  const report = await compileAuthoring({ zh: positionals[0]!, out: values.out,
    content: values.content ?? fileURLToPath(new URL('../content', import.meta.url)),
    ja: values.ja, base: values.base, state: values.state, adopt: values.adopt, rebase: values.rebase, review: values.review })
  console.log(JSON.stringify({ output: values.out, status: report.status, issues: report.issues.length }))
  if (report.status !== 'ready') process.exitCode = 2
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
