import { useEffect, useState } from 'react'
import { resourceUrl } from './resources'

export interface SiteCapabilities {
  offline: boolean
  sync: boolean
  audioRevision: string | null
}
const unavailable: SiteCapabilities = { offline: false, sync: false, audioRevision: null }
let pending: Promise<SiteCapabilities> | undefined

export function getCapabilities() {
  pending ??= fetch(resourceUrl('library/site.json'), { cache: 'no-store' })
    .then(async (response) => {
      if (!response.ok) return unavailable
      const data = await response.json()
      return {
        offline: data?.offline === true,
        sync: data?.sync === true,
        audioRevision: typeof data?.audioRevision === 'string' ? data.audioRevision : null,
      }
    })
    .catch(() => unavailable)
  return pending
}

export function useCapabilities() {
  const [data, setData] = useState(unavailable)
  useEffect(() => { void getCapabilities().then(setData) }, [])
  return data
}
