// Kalıcı veri katmanı: maç fikstürü + biletler (CRUD). Saf TypeScript — React/three bağımlılığı yok,
// depolama dışarıdan verilir (tarayıcıda localStorage, testlerde bellek içi Storage).
import { getBlock } from './blocks'
import { isSeatSold, seatPrice } from './seats'

export const COMPETITIONS = ['Süper Lig', 'Türkiye Kupası', 'UEFA Avrupa Ligi', 'UEFA Konferans Ligi', 'Hazırlık Maçı'] as const
export type Competition = (typeof COMPETITIONS)[number]

export interface Match {
  id: string
  opponent: string
  /** YYYY-MM-DD */
  date: string
  /** HH:MM */
  time: string
  competition: Competition
  /** blok taban fiyatı çarpanı (0.5–3) */
  priceMultiplier: number
  createdAt: string
  updatedAt: string
}

export interface Ticket {
  id: string
  matchId: string
  blockId: string
  row: number
  /** artan sırada, yan yana koltuk numaraları (1–4 adet) */
  seats: number[]
  holder: string
  total: number
  createdAt: string
  updatedAt: string
}

export type MatchInput = Pick<Match, 'opponent' | 'date' | 'time' | 'competition' | 'priceMultiplier'>
export type TicketInput = Pick<Ticket, 'matchId' | 'blockId' | 'row' | 'seats' | 'holder'>

export interface DbState {
  version: 1
  matches: Match[]
  tickets: Ticket[]
}

export class ValidationError extends Error {
  readonly fields: Record<string, string>
  constructor(fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? 'Geçersiz veri')
    this.name = 'ValidationError'
    this.fields = fields
  }
}

export const STORAGE_KEY = 'tupras-stadium.db.v1'
export const MAX_PARTY = 4

const isoDate = /^\d{4}-\d{2}-\d{2}$/
const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/

export function seatKey(blockId: string, row: number, seat: number) {
  return `${blockId}:${row}:${seat}`
}

export function matchTitle(m: Pick<Match, 'opponent'>) {
  return `Beşiktaş — ${m.opponent}`
}

export function formatMatchDate(m: Pick<Match, 'date' | 'time'>) {
  const [y, mo, d] = m.date.split('-').map(Number)
  const dt = new Date(y, mo - 1, d)
  const day = Number.isNaN(dt.getTime()) ? m.date : dt.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
  return `${day} · ${m.time}`
}

export function validateMatch(input: MatchInput): MatchInput {
  const errors: Record<string, string> = {}
  const opponent = String(input.opponent ?? '').trim().replace(/\s+/g, ' ')
  if (opponent.length < 2 || opponent.length > 40) errors.opponent = 'Rakip adı 2–40 karakter olmalı'
  else if (/beşiktaş/i.test(opponent.toLocaleLowerCase('tr-TR'))) errors.opponent = 'Rakip Beşiktaş olamaz'
  const date = String(input.date ?? '')
  if (!isoDate.test(date) || Number.isNaN(new Date(date + 'T00:00:00').getTime())) errors.date = 'Geçerli bir tarih girin'
  const time = String(input.time ?? '')
  if (!hhmm.test(time)) errors.time = 'Saat SS:DD biçiminde olmalı'
  if (!COMPETITIONS.includes(input.competition)) errors.competition = 'Organizasyon seçin'
  const pm = Number(input.priceMultiplier)
  if (!Number.isFinite(pm) || pm < 0.5 || pm > 3) errors.priceMultiplier = 'Fiyat çarpanı 0,5 ile 3 arasında olmalı'
  if (Object.keys(errors).length) throw new ValidationError(errors)
  return { opponent, date, time, competition: input.competition, priceMultiplier: Math.round(pm * 100) / 100 }
}

/** bilet toplamı: koltuk başına sıra fiyatı × maç çarpanı, 10 TL'ye yuvarlı */
export function ticketTotal(match: Pick<Match, 'priceMultiplier'>, blockId: string, row: number, count: number) {
  const b = getBlock(blockId)
  if (!b) return 0
  return count * Math.round((seatPrice(b.price, row, b.rows) * match.priceMultiplier) / 10) * 10
}

let counter = 0
function newId(prefix: string) {
  counter = (counter + 1) % 1296
  const rnd = Math.floor(Math.random() * 46656).toString(36).padStart(3, '0')
  return `${prefix}-${Date.now().toString(36).slice(-5)}${counter.toString(36).padStart(2, '0')}${rnd}`.toUpperCase()
}

const now = () => new Date().toISOString()

export function seedState(): DbState {
  const t = now()
  const base = new Date()
  const day = (offset: number) => {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const m = (id: string, opponent: string, offset: number, time: string, competition: Competition, priceMultiplier: number): Match =>
    ({ id, opponent, date: day(offset), time, competition, priceMultiplier, createdAt: t, updatedAt: t })
  const matches = [
    m('M-SEED-1', 'Fenerbahçe', 6, '21:00', 'Süper Lig', 1.5),
    m('M-SEED-2', 'Trabzonspor', 20, '19:00', 'Süper Lig', 1.2),
    m('M-SEED-3', 'Ajax', 34, '20:45', 'UEFA Avrupa Ligi', 1.8),
  ]
  // örnek bilet: derbide 105 numaralı blokta ilk boş 2'li yan yana koltuk
  const tickets: Ticket[] = []
  const b = getBlock('105')
  if (b) {
    outer: for (let row = 8; row <= b.rows; row++) for (let s = 1; s < b.seatsPerRow; s++) {
      if (!isSeatSold({ blockId: b.id, row, seat: s }) && !isSeatSold({ blockId: b.id, row, seat: s + 1 })) {
        tickets.push({ id: 'BJK-ORNEK1', matchId: 'M-SEED-1', blockId: b.id, row, seats: [s, s + 1], holder: 'Örnek Taraftar', total: ticketTotal(matches[0], b.id, row, 2), createdAt: t, updatedAt: t })
        break outer
      }
    }
  }
  return { version: 1, matches, tickets }
}

function isMatch(x: unknown): x is Match {
  const m = x as Match
  return !!m && typeof m.id === 'string' && typeof m.opponent === 'string' && typeof m.date === 'string' && typeof m.time === 'string' && typeof m.priceMultiplier === 'number'
}
function isTicket(x: unknown): x is Ticket {
  const t = x as Ticket
  return !!t && typeof t.id === 'string' && typeof t.matchId === 'string' && typeof t.blockId === 'string' && Number.isInteger(t.row) && Array.isArray(t.seats) && t.seats.every(Number.isInteger) && typeof t.holder === 'string'
}

export interface KV {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Depodan oku; yoksa / bozuksa örnek veriyle başla (bozuk kayıtlar atlanır) */
export function loadState(storage: KV | null): DbState {
  if (!storage) return seedState()
  let raw: string | null = null
  try { raw = storage.getItem(STORAGE_KEY) } catch { return seedState() }
  if (!raw) return seedState()
  try {
    const p = JSON.parse(raw) as Partial<DbState>
    if (!p || p.version !== 1 || !Array.isArray(p.matches) || !Array.isArray(p.tickets)) return seedState()
    const matches = p.matches.filter(isMatch)
    const ids = new Set(matches.map(m => m.id))
    const tickets = p.tickets.filter(isTicket).filter(t => ids.has(t.matchId))
    return { version: 1, matches, tickets }
  } catch {
    return seedState()
  }
}

export function saveState(storage: KV | null, state: DbState) {
  try { storage?.setItem(STORAGE_KEY, JSON.stringify(state)) } catch { /* kota dolu / gizli mod: bellek içi devam */ }
}

/** Bir maçta kullanıcı biletlerinin tuttuğu koltuklar (isteğe bağlı bir bilet hariç: koltuk değiştirme sırasında) */
export function reservedSeats(state: DbState, matchId: string, exceptTicketId?: string | null) {
  const set = new Set<string>()
  for (const t of state.tickets) {
    if (t.matchId !== matchId || t.id === exceptTicketId) continue
    for (const s of t.seats) set.add(seatKey(t.blockId, t.row, s))
  }
  return set
}

function validateTicket(state: DbState, input: TicketInput, exceptTicketId: string | null): TicketInput {
  const errors: Record<string, string> = {}
  const holder = String(input.holder ?? '').trim().replace(/\s+/g, ' ')
  if (holder.length < 2 || holder.length > 60) errors.holder = 'Bilet sahibi adı 2–60 karakter olmalı'
  const match = state.matches.find(m => m.id === input.matchId)
  if (!match) errors.matchId = 'Maç bulunamadı'
  const b = getBlock(input.blockId)
  if (!b) errors.blockId = 'Blok bulunamadı'
  const seats = [...(input.seats ?? [])].sort((a, z) => a - z)
  if (b) {
    if (!Number.isInteger(input.row) || input.row < 1 || input.row > b.rows) errors.row = 'Geçersiz sıra'
    if (seats.length < 1 || seats.length > MAX_PARTY) errors.seats = `1–${MAX_PARTY} koltuk seçilmeli`
    else if (seats.some(s => !Number.isInteger(s) || s < 1 || s > b.seatsPerRow)) errors.seats = 'Geçersiz koltuk numarası'
    else if (seats.some((s, i) => i > 0 && s !== seats[i - 1] + 1)) errors.seats = 'Koltuklar yan yana olmalı'
    else if (!errors.row && match) {
      const taken = reservedSeats(state, match.id, exceptTicketId)
      if (seats.some(s => isSeatSold({ blockId: b.id, row: input.row, seat: s }) || taken.has(seatKey(b.id, input.row, s))))
        errors.seats = 'Seçilen koltuklardan biri dolu'
    }
  }
  if (Object.keys(errors).length) throw new ValidationError(errors)
  return { matchId: input.matchId, blockId: input.blockId, row: input.row, seats, holder }
}

// ---------- CRUD: her işlem yeni durum döndürür (değişmez veri) ----------

export function createMatch(state: DbState, input: MatchInput): [DbState, Match] {
  const v = validateMatch(input)
  const t = now()
  const match: Match = { id: newId('M'), ...v, createdAt: t, updatedAt: t }
  return [{ ...state, matches: [...state.matches, match] }, match]
}

export function updateMatch(state: DbState, id: string, input: MatchInput): [DbState, Match] {
  const old = state.matches.find(m => m.id === id)
  if (!old) throw new ValidationError({ id: 'Maç bulunamadı' })
  const v = validateMatch(input)
  const match: Match = { ...old, ...v, updatedAt: now() }
  // çarpan değiştiyse o maçın bilet tutarları yeniden hesaplanır
  const tickets = old.priceMultiplier === match.priceMultiplier ? state.tickets
    : state.tickets.map(tk => tk.matchId === id ? { ...tk, total: ticketTotal(match, tk.blockId, tk.row, tk.seats.length) } : tk)
  return [{ ...state, matches: state.matches.map(m => m.id === id ? match : m), tickets }, match]
}

/** Maçı ve ona ait tüm biletleri siler */
export function deleteMatch(state: DbState, id: string): DbState {
  if (!state.matches.some(m => m.id === id)) throw new ValidationError({ id: 'Maç bulunamadı' })
  return { ...state, matches: state.matches.filter(m => m.id !== id), tickets: state.tickets.filter(t => t.matchId !== id) }
}

export function createTicket(state: DbState, input: TicketInput): [DbState, Ticket] {
  const v = validateTicket(state, input, null)
  const match = state.matches.find(m => m.id === v.matchId)!
  const t = now()
  const ticket: Ticket = { id: newId('BJK'), ...v, total: ticketTotal(match, v.blockId, v.row, v.seats.length), createdAt: t, updatedAt: t }
  return [{ ...state, tickets: [...state.tickets, ticket] }, ticket]
}

export function updateTicket(state: DbState, id: string, patch: Partial<TicketInput>): [DbState, Ticket] {
  const old = state.tickets.find(t => t.id === id)
  if (!old) throw new ValidationError({ id: 'Bilet bulunamadı' })
  const v = validateTicket(state, { ...old, ...patch }, id)
  const match = state.matches.find(m => m.id === v.matchId)!
  const ticket: Ticket = { ...old, ...v, total: ticketTotal(match, v.blockId, v.row, v.seats.length), updatedAt: now() }
  return [{ ...state, tickets: state.tickets.map(t => t.id === id ? ticket : t) }, ticket]
}

export function deleteTicket(state: DbState, id: string): DbState {
  if (!state.tickets.some(t => t.id === id)) throw new ValidationError({ id: 'Bilet bulunamadı' })
  return { ...state, tickets: state.tickets.filter(t => t.id !== id) }
}
