import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, relative, resolve, sep } from 'node:path'

const release = await realpath(process.argv[2] ?? '')
const site = await realpath(process.argv[3] ?? 'dist')
const port = Number(process.argv[4] ?? 4183)
const mediaTypes = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
}

createServer(async (request, response) => {
  try {
    if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405).end(); return }
    const url = new URL(request.url, 'http://127.0.0.1')
    const audio = url.pathname.startsWith('/audio/')
    const base = audio ? release : site
    const path = decodeURIComponent(url.pathname.slice(audio ? 7 : 1)) || 'index.html'
    const file = await realpath(resolve(base, path))
    const child = relative(base, file)
    if (!child || child === '..' || child.startsWith('..' + sep)) { response.writeHead(404).end(); return }
    const { size } = await stat(file)
    const headers = {
      'Content-Type': mediaTypes[extname(file)] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
    }
    let start = 0
    let end = size - 1
    if (request.headers.range) {
      const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range)
      if (range?.[1]) {
        start = Number(range[1])
        if (range[2]) end = Math.min(end, Number(range[2]))
      } else if (range?.[2]) {
        start = Math.max(0, size - Number(range[2]))
      } else {
        start = size
      }
      if (start >= size || start > end) {
        response.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
        return
      }
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`
    }
    response.writeHead(request.headers.range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 })
    if (request.method === 'HEAD' || !size) response.end()
    else {
      const stream = createReadStream(file, { start, end })
      response.on('close', () => stream.destroy())
      stream.on('error', () => response.destroy())
      stream.pipe(response)
    }
  } catch {
    response.writeHead(404).end()
  }
}).listen(port, '127.0.0.1', () => console.log('Audiobook preview at http://127.0.0.1:' + port))
