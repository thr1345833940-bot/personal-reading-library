const { revision, files } = /* SHUYU_SHELL */ {}
const scope = self.registration.scope
const prefix = 'shuyu|' + scope + '|'
const shell = prefix + 'shell|' + revision
const saved = prefix + 'saved'
const scopePath = new URL(scope).pathname
const publicUrl = (path) => new URL(path, scope).href

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(shell)
    const entries = await Promise.all(files.map(async (file) => {
      const url = publicUrl(file)
      const response = await fetch(url, { cache: 'reload', redirect: 'error' })
      if (!response.ok) throw new Error('Missing offline resource: ' + file)
      return [url, response]
    }))
    await Promise.all(entries.map(([url, response]) => cache.put(url, response)))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter((name) => name.startsWith(prefix + 'shell|') && name !== shell).map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

async function offlineResource(request) {
  const index = await caches.open(saved)
  for (const pointer of await index.keys()) {
    const meta = await index.match(pointer)
    if (!meta) continue
    const { cacheName } = await meta.json()
    const response = await caches.match(request, { cacheName })
    if (response) return response
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(scope) || request.headers.has('range')) return
  const url = new URL(request.url)
  const relative = url.pathname.slice(scopePath.length)
  const navigation = request.mode === 'navigate' && (relative === '' || relative === 'index.html')
  const staticFile = files.includes(relative)
  const bookFile = /^library\/(?:books|media)\//.test(relative)
  if (!navigation && !staticFile && !bookFile) return

  event.respondWith((async () => {
    try { return await fetch(request) } catch {
      const fallback = navigation
        ? await caches.match(publicUrl('index.html'), { cacheName: shell })
        : staticFile
          ? await caches.match(publicUrl(relative), { cacheName: shell })
          : await offlineResource(request)
      return fallback ?? new Response('Offline', { status: 503 })
    }
  })())
})
