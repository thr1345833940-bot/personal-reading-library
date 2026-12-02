import { relative } from 'node:path'

export interface ContentLocation {
  file: string
  line?: number
  block?: string
  field?: string
}

export class ContentError extends Error {
  constructor(
    readonly code: string,
    readonly location: ContentLocation,
    message: string,
  ) {
    super(message)
    this.name = 'ContentError'
  }
}

export function reportContentIssue(issue: ContentError, severity: 'error' | 'warning' = 'error') {
  const { file, line, block, field } = issue.location
  const path = relative(process.cwd(), file) || file
  console.error(JSON.stringify({ severity, code: issue.code, file: path, line, block, field, message: issue.message }))
  if (process.env.GITHUB_ACTIONS === 'true') {
    const escape = (value: string) => value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
    const property = (value: string) => escape(value).replaceAll(',', '%2C').replaceAll(':', '%3A')
    const target = `file=${property(path)}${line ? ',line=' + line : ''},title=${property(issue.code)}`
    const detail = [block && '区块 ' + block, field, issue.message].filter(Boolean).join(' · ')
    console.error(`::${severity} ${target}::${escape(detail)}`)
  }
}
