/**
 * Kalite kademesi (B ekibi: çevre + post). Mobil (dokunmatik + dar ekran) → 'low'.
 * URL ile zorlanabilir: ?quality=low | ?quality=high
 */
export type Quality = 'high' | 'low'

function detect(): Quality {
  if (typeof window === 'undefined') return 'high'
  const q = new URLSearchParams(window.location.search).get('quality')
  if (q === 'low' || q === 'high') return q
  const touch = (navigator.maxTouchPoints ?? 0) > 0 || window.matchMedia?.('(pointer: coarse)').matches
  const narrow = Math.min(window.innerWidth, window.innerHeight) < 820
  return touch && narrow ? 'low' : 'high'
}

export const QUALITY: Quality = detect()

/** su yansıma ışın yürütmesi: adım sayısı, adım büyüme oranı, ilk adım (≈2.4 km erişim) */
export const WATER_MARCH = QUALITY === 'high'
  ? { steps: 28, grow: 1.16, first: 6.0 }
  : { steps: 10, grow: 1.42, first: 26.0 }
