import { execFileSync } from 'node:child_process'

const dateInJapan = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
})

// Date of the most recent content-changing commit on the publication lineage.
// Do not use a staging commit's date or the current website build time.
export function latestPublicationDate(cwd: string, book: string, initial: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(book)) throw new Error('Invalid book ID: ' + book)
  try {
    const git = (args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (git(['rev-parse', '--is-shallow-repository']) !== 'false') return initial
    const value = git(['log', '-1', '--first-parent', '--format=%cI', 'HEAD', '--', 'content/books/' + book + '/'])
    if (!value) return initial
    const stamp = new Date(value)
    if (!Number.isFinite(stamp.getTime())) return initial
    const date = dateInJapan.format(stamp)
    return date > initial ? date : initial
  } catch {
    // Archive/source-only builds may have no Git history.
    return initial
  }
}
