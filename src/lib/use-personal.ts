import { useEffect, useSyncExternalStore } from 'react'
import { getPersonal, initializePersonal, subscribePersonal } from './personal'

export function usePersonal() {
  useEffect(initializePersonal, [])
  return useSyncExternalStore(subscribePersonal, getPersonal)
}
