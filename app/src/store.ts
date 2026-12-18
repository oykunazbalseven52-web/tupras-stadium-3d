import { create } from 'zustand'
import type { SeatRef } from './data/types'
import { getBlock } from './data/blocks'
import { isSeatSold } from './data/seats'
import { isSeatReserved } from './db'

export type OverviewView = 'normal' | 'interior' | 'top'
export type Panel = 'tickets' | 'matches' | null
export type Phase = 'intro' | 'overview' | 'block' | 'seatmap' | 'seat'

interface AppState {
  phase: Phase
  transitioning: boolean
  hoveredBlockId: string | null
  selectedBlockId: string | null
  hoveredSeat: SeatRef | null
  selectedSeat: SeatRef | null
  /** kısa kullanıcı bildirimi (ör. dolu koltuk); UI gösterir, ~2.5 sn sonra temizler */
  notice: { text: string; id: number } | null
  notify: (text: string) => void
  /** overview görünümü: normal | iç (çatı gizli, yüksek) | kuş bakışı (çatı gizli, tepeden) */
  view: OverviewView
  /** CRUD panelleri (Biletlerim / Maçlar) */
  panel: Panel
  setPanel: (p: Panel) => void
  setView: (v: OverviewView) => void
  setPhase: (p: Phase) => void
  setTransitioning: (t: boolean) => void
  hoverBlock: (id: string | null) => void
  /** overview'da bloğa tıklama: bloğu seçer ve seatmap'e dalar */
  selectBlock: (id: string) => void
  hoverSeat: (s: SeatRef | null) => void
  /** seatmap'te koltuk seçimi: seat görünümüne iner */
  selectSeat: (s: SeatRef) => void
  /** bir üst faza dön (seat → seatmap → overview) */
  back: () => void
  /** Biletlerim: kamerayı doğrudan biletin koltuğuna uçur (overview / seatmap / seat fazından) */
  showSeat: (s: SeatRef) => boolean
}

export const useStore = create<AppState>((set, get) => ({
  phase: 'intro',
  transitioning: false,
  hoveredBlockId: null,
  selectedBlockId: null,
  hoveredSeat: null,
  selectedSeat: null,
  notice: null,
  notify: (text) => set({ notice: { text, id: Date.now() } }),
  view: 'normal',
  panel: null,
  setPanel: (panel) => set({ panel }),
  setView: (view) => set({ view }),
  setPhase: (phase) => set({ phase }),
  setTransitioning: (transitioning) => set({ transitioning }),
  hoverBlock: (hoveredBlockId) => {
    if (get().phase === 'overview') set({ hoveredBlockId })
  },
  selectBlock: (id) => {
    const st = get()
    if (st.transitioning || st.phase !== 'overview' || !getBlock(id)) return
    set({ selectedBlockId: id, hoveredBlockId: null, selectedSeat: null, phase: 'seatmap', transitioning: true })
  },
  hoverSeat: (hoveredSeat) => set({ hoveredSeat }),
  selectSeat: (s) => {
    const st = get()
    if (st.transitioning || st.phase !== 'seatmap' || s.blockId !== st.selectedBlockId) return
    const b = getBlock(s.blockId)
    const ok = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max
    if (!b || !ok(s.row, b.rows) || !ok(s.seat, b.seatsPerRow)) return
    if (isSeatSold(s)) return st.notify('Bu koltuk satılmış')
    if (isSeatReserved(s)) return st.notify('Bu koltuk zaten biletinizde')
    set({ selectedSeat: s, hoveredSeat: null, phase: 'seat', transitioning: true })
  },
  back: () => {
    const { phase, transitioning } = get()
    if (transitioning) return
    if (phase === 'seat') set({ phase: 'seatmap', transitioning: true, selectedSeat: null })
    else if (phase === 'seatmap' || phase === 'block')
      set({ phase: 'overview', transitioning: true, selectedBlockId: null, hoveredSeat: null })
  },
  showSeat: (s) => {
    const st = get()
    if (st.transitioning || st.phase === 'intro' || !getBlock(s.blockId)) return false
    const cur = st.selectedSeat
    if (st.phase === 'seat' && cur && cur.blockId === s.blockId && cur.row === s.row && cur.seat === s.seat) return true
    if (st.phase === 'seat') {
      // seat → seat doğrudan geçiş kamerada tanımlı değil: önce bloğun haritasına, varışta koltuğa
      set({ phase: 'seatmap', transitioning: true, selectedSeat: null, selectedBlockId: s.blockId, hoveredSeat: null })
      const unsub = useStore.subscribe(n => {
        if (n.transitioning) return
        unsub()
        if (n.phase === 'seatmap' && n.selectedBlockId === s.blockId) set({ selectedSeat: s, phase: 'seat', transitioning: true })
      })
      return true
    }
    set({ selectedBlockId: s.blockId, selectedSeat: s, hoveredBlockId: null, hoveredSeat: null, phase: 'seat', transitioning: true })
    return true
  },
}))
