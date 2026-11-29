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

async function offlineResource(book, request) {
  const index = await caches.open(saved)
  const meta = await index.match(publicUrl('.offline/' + book))
  if (!meta) return
  const { cacheName } = await meta.json()
  return caches.match(request, { cacheName })
}

async function networkFirst(request, fallback) {
  const unavailable = () => fallback ?? new Response('Offline', { status: 503 })
  if (!fallback) return fetch(request).catch(unavailable)
  const controller = new AbortController()
  let timer
  try {
    return await Promise.race([
      fetch(request, { signal: controller.signal }).then((response) => response.status >= 500 ? fallback : response).catch(unavailable),
      new Promise((resolve) => { timer = setTimeout(() => { controller.abort(); resolve(fallback) }, 1200) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(scope) || request.headers.has('range')) return
  const url = new URL(request.url)
  const relative = url.pathname.slice(scopePath.length)
  const navigation = request.mode === 'navigate' && (relative === '' || relative === 'index.html')
  const staticFile = files.includes(relative)
  const book = /^library\/(?:books|media)\/([^/]+)\//.exec(relative)?.[1]
  if (!navigation && !staticFile && !book) return

  event.respondWith((async () => {
    const fallback = navigation
      ? await caches.match(publicUrl('index.html'), { cacheName: shell })
      : staticFile
        ? await caches.match(publicUrl(relative), { cacheName: shell })
        : await offlineResource(book, request)
    if (fallback && (relative.startsWith('assets/') || self.navigator.onLine === false)) return fallback
    return networkFirst(request, fallback)
  })())
})
