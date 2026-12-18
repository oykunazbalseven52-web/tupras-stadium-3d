// UI tarafı veri deposu: repo.ts CRUD işlemlerini zustand'a bağlar, her değişikliği localStorage'a yazar.
import { create } from 'zustand'
import {
  createMatch, createTicket, deleteMatch, deleteTicket, loadState, reservedSeats, saveState, seatKey,
  updateMatch, updateTicket, type DbState, type KV, type Match, type MatchInput, type Ticket, type TicketInput,
} from './data/repo'
import { isSeatSold } from './data/seats'
import type { SeatRef } from './data/types'

const storage: KV | null = (() => {
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
})()
const ACTIVE_KEY = 'tupras-stadium.activeMatch'

interface DbStore extends DbState {
  activeMatchId: string | null
  /** koltuk değiştirme modunda düzenlenen bilet (koltukları seçilebilir sayılır) */
  editingTicketId: string | null
  /** aktif maçta kullanıcı biletlerinin tuttuğu koltuklar */
  reserved: Set<string>
  setActiveMatch: (id: string) => void
  setEditingTicket: (id: string | null) => void
  addMatch: (input: MatchInput) => Match
  editMatch: (id: string, input: MatchInput) => Match
  removeMatch: (id: string) => void
  addTicket: (input: TicketInput) => Ticket
  editTicket: (id: string, patch: Partial<TicketInput>) => Ticket
  removeTicket: (id: string) => void
  /** test/demo: örnek veriye dön */
  reset: () => void
}

function derive(state: DbState, activeMatchId: string | null, editingTicketId: string | null) {
  const active = state.matches.some(m => m.id === activeMatchId) ? activeMatchId : (state.matches[0]?.id ?? null)
  const editing = state.tickets.some(t => t.id === editingTicketId && t.matchId === active) ? editingTicketId : null
  return { activeMatchId: active, editingTicketId: editing, reserved: active ? reservedSeats(state, active, editing) : new Set<string>() }
}

const initial = loadState(storage)
let storedActive: string | null = null
try { storedActive = storage?.getItem(ACTIVE_KEY) ?? null } catch { /* yok */ }

export const useDb = create<DbStore>((set, get) => {
  const commit = (next: DbState, activeMatchId = get().activeMatchId, editingTicketId = get().editingTicketId) => {
    saveState(storage, next)
    const d = derive(next, activeMatchId, editingTicketId)
    try { if (d.activeMatchId) storage?.setItem(ACTIVE_KEY, d.activeMatchId) } catch { /* yok */ }
    set({ version: 1, matches: next.matches, tickets: next.tickets, ...d })
  }
  const snapshot = (): DbState => ({ version: 1, matches: get().matches, tickets: get().tickets })
  return {
    ...initial,
    ...derive(initial, storedActive, null),
    setActiveMatch: (id) => commit(snapshot(), id, null),
    setEditingTicket: (id) => commit(snapshot(), get().activeMatchId, id),
    addMatch: (input) => { const [s, m] = createMatch(snapshot(), input); commit(s); return m },
    editMatch: (id, input) => { const [s, m] = updateMatch(snapshot(), id, input); commit(s); return m },
    removeMatch: (id) => commit(deleteMatch(snapshot(), id)),
    addTicket: (input) => { const [s, t] = createTicket(snapshot(), input); commit(s); return t },
    editTicket: (id, patch) => { const [s, t] = updateTicket(snapshot(), id, patch); commit(s, get().activeMatchId, null); return t },
    removeTicket: (id) => commit(deleteTicket(snapshot(), id)),
    reset: () => { const s = loadState(null); commit(s, s.matches[0]?.id ?? null, null) },
  }
})

export const activeMatch = (): Match | undefined => {
  const s = useDb.getState()
  return s.matches.find(m => m.id === s.activeMatchId)
}

/** aktif maçta kullanıcı biletine ait koltuk mu */
export const isSeatReserved = (ref: SeatRef) => useDb.getState().reserved.has(seatKey(ref.blockId, ref.row, ref.seat))

/** genel satış (mock) veya kullanıcı bileti nedeniyle dolu mu */
export const isSeatTaken = (ref: SeatRef) => isSeatSold(ref) || isSeatReserved(ref)

/** maç çarpanlı fiyat (10 TL'ye yuvarlı) */
export const withMultiplier = (price: number, multiplier: number) => Math.round((price * multiplier) / 10) * 10

/** aktif maçın fiyat çarpanı (bileşen yeniden çizimi için hook) */
export const useMultiplier = () => useDb(s => s.matches.find(m => m.id === s.activeMatchId)?.priceMultiplier ?? 1)
