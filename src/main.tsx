import { useEffect, useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BookOverview, Library, MainHeader } from './components/Library'
import { Notes } from './components/Notes'
import { Editorial } from './components/Editorial'
import { Study } from './components/Study'
import { Reader } from './components/Reader'
import { SeriesOverview } from './components/Series'
import { Empty } from './components/common'
import { bookIndex, seriesIndex } from './lib/resources'
import { readRoute } from './lib/routes'
import { usePersonal } from './lib/use-personal'
import { registerOffline, supportsOffline } from './lib/offline'
import { getCapabilities } from './lib/site'
import './styles.css'

history.scrollRestoration = 'manual'

if (supportsOffline()) {
  void getCapabilities().then((data) => {
    if (data.offline) return registerOffline()
  }).catch(() => {})
}

function App() {
  const [hash, setHash] = useState(location.hash)
  const route = readRoute(hash)
  const personal = usePersonal()
  const theme = personal.preferences[0]?.theme ?? 'light'
  const book = 'book' in route && route.book ? bookIndex.get(route.book) : undefined
  const series = route.name === 'series' ? seriesIndex.byId.get(route.series) : undefined

  useEffect(() => {
    const onRoute = () => setHash(location.hash)
    window.addEventListener('hashchange', onRoute)
    return () => window.removeEventListener('hashchange', onRoute)
  }, [])
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  useLayoutEffect(() => { if (route.name !== 'reader') window.scrollTo(0, 0) }, [hash, route.name])

  return <>
    <a className="skip-link" href="#main" onClick={(event) => {
      event.preventDefault()
      const main = document.getElementById('main')
      main?.setAttribute('tabindex', '-1')
      main?.focus()
      main?.scrollIntoView()
    }}>跳到正文</a>
    {personal.error && <div className="local-error" role="alert">{personal.error}</div>}
    {route.name === 'reader' && book ? <Reader book={book} route={route} /> : <>
      <MainHeader route={route} />
      {route.name === 'library' ? <Library key={route.view + (route.query ? '-search' : '')} route={route} />
        : route.name === 'book' && book ? <BookOverview book={book} />
        : route.name === 'series' && series ? <SeriesOverview series={series} language={route.language} />
        : route.name === 'study' ? <Study />
        : route.name === 'notes' ? <Notes key={route.book ?? 'all'} initialBook={route.book} />
        : route.name === 'editorial' ? <Editorial key={route.book ?? 'all'} initialBook={route.book} />
        : <main id="main" className="container"><Empty title="找不到这页"><a href="#/library">返回书库</a></Empty></main>}
      <footer className="site-footer"><div className="container"><span>书屿 · 个人数字图书馆</span><a href="./third-party-notices.txt">依赖与许可</a></div></footer>
    </>}
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
