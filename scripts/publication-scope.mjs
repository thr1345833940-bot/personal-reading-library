import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const bookSource = /^content\/books\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(?:book\.json|chapters\/[a-z0-9-]+\/(?:zh\.md|ja\.md|ja\.meta\.json)|media\/.+\.(?:png|jpe?g|webp|avif))$/i

function changesSince(baseline) {
  if (!/^[a-f0-9]{40}$/.test(baseline ?? '')) return []
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', baseline, 'HEAD'])
    return execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', baseline, 'HEAD', '--'], { encoding: 'utf8' })
      .split('\0').filter(Boolean)
  } catch {
    return []
  }
}

const paths = changesSince(process.argv[2])
const contentOnly = paths.length > 0 && paths.every((path) => path === 'content/tags.json' || path === 'content/epub-releases.json' || /^content\/series\/[a-z0-9-]+\.json$/.test(path) || bookSource.test(path))
const changedBooks = [...new Set(paths.flatMap((path) => bookSource.exec(path)?.[1] ?? []))]
  .filter((id) => existsSync('content/books/' + id + '/book.json'))

process.stdout.write('full_checks=' + !contentOnly + '\nbooks=' + changedBooks.join(' ') + '\n')
