import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const target = process.argv[2] ?? 'all'
const booksDir = join(process.cwd(), 'content/books')
const ids = (await readdir(booksDir, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
  .map((entry) => entry.name).sort()
const selected = target === 'all' ? ids : ids.filter((id) => id === target)
if (!selected.length) throw new Error('Unknown book: ' + target)

let changed = 0
for (const id of selected) {
  const file = join(booksDir, id, 'book.json')
  const data = JSON.parse(await readFile(file, 'utf8'))
  if (data.epub === true) continue
  data.epub = true
  await writeFile(file, JSON.stringify(data, null, 2) + '\n')
  changed++
}
console.log('Marked ' + changed + ' book(s) as having a published EPUB.')
