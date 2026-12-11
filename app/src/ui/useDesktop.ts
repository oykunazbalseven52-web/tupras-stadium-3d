import { useSyncExternalStore } from 'react'

const Q = '(min-width: 721px)'
const sub = (cb: () => void) => {
  const m = window.matchMedia(Q)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}
/** Masaüstünde katlanır paneller (details) her zaman açık; mobilde kullanıcı açar/kapatır */
export const useDesktop = () => useSyncExternalStore(sub, () => window.matchMedia(Q).matches, () => true)
