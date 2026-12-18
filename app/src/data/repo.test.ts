import { describe, expect, it } from 'vitest'
import { BLOCKS } from './blocks'
import { isSeatSold } from './seats'
import {
  STORAGE_KEY, ValidationError, createMatch, createTicket, deleteMatch, deleteTicket, loadState, reservedSeats,
  saveState, seatKey, seedState, ticketTotal, updateMatch, updateTicket, type DbState, type KV, type MatchInput,
} from './repo'

class MemoryStorage implements KV {
  map = new Map<string, string>()
  getItem(k: string) { return this.map.get(k) ?? null }
  setItem(k: string, v: string) { this.map.set(k, v) }
}

const derby: MatchInput = { opponent: 'Galatasaray', date: '2027-03-14', time: '20:00', competition: 'Süper Lig', priceMultiplier: 2 }
const empty = (): DbState => ({ version: 1, matches: [], tickets: [] })

/** blokta yan yana n boş (genel satışta satılmamış) koltuk bul */
function freeRun(blockId: string, n: number, fromRow = 1) {
  const b = BLOCKS.find(x => x.id === blockId)!
  for (let row = fromRow; row <= b.rows; row++)
    for (let s = 1; s + n - 1 <= b.seatsPerRow; s++) {
      const seats = Array.from({ length: n }, (_, i) => s + i)
      if (seats.every(seat => !isSeatSold({ blockId, row, seat }))) return { row, seats }
    }
  throw new Error('boş koltuk yok')
}
function soldSeat(blockId: string) {
  const b = BLOCKS.find(x => x.id === blockId)!
  for (let row = 1; row <= b.rows; row++) for (let seat = 1; seat <= b.seatsPerRow; seat++)
    if (isSeatSold({ blockId, row, seat })) return { row, seat }
  throw new Error('dolu koltuk yok')
}
const withMatch = () => createMatch(empty(), derby)

describe('Maç CRUD', () => {
  it('maç ekler, alanları temizler ve id verir', () => {
    const [s, m] = createMatch(empty(), { ...derby, opponent: '  Galatasaray   SK ' })
    expect(s.matches).toHaveLength(1)
    expect(m.id).toMatch(/^M-/)
    expect(m.opponent).toBe('Galatasaray SK')
    expect(m.createdAt).toBe(m.updatedAt)
  })

  it('geçersiz maç girdisini alan bazlı hatayla reddeder', () => {
    try {
      createMatch(empty(), { opponent: 'X', date: '2027-02-31x', time: '25:00', competition: 'Lig' as never, priceMultiplier: 9 })
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError)
      expect(Object.keys((e as ValidationError).fields).sort()).toEqual(['competition', 'date', 'opponent', 'priceMultiplier', 'time'])
    }
    expect(() => createMatch(empty(), { ...derby, opponent: 'Beşiktaş' })).toThrow(ValidationError)
  })

  it('maçı günceller; çarpan değişince bilet tutarlarını yeniden hesaplar', () => {
    const [s1, m] = withMatch()
    const run = freeRun('105', 2)
    const [s2, t] = createTicket(s1, { matchId: m.id, blockId: '105', row: run.row, seats: run.seats, holder: 'Ali Veli' })
    const [s3, m2] = updateMatch(s2, m.id, { ...derby, opponent: 'Galatasaray A.Ş.', priceMultiplier: 1 })
    expect(m2.opponent).toBe('Galatasaray A.Ş.')
    expect(m2.createdAt).toBe(m.createdAt)
    const t2 = s3.tickets.find(x => x.id === t.id)!
    expect(t2.total).toBe(ticketTotal({ priceMultiplier: 1 }, '105', run.row, 2))
    expect(t2.total).toBeLessThan(t.total)
  })

  it('maçı silince ona ait biletleri de siler (diğer maçlarınkini korur)', () => {
    const [s1, a] = withMatch()
    const [s2, b] = createMatch(s1, { ...derby, opponent: 'Trabzonspor' })
    const r = freeRun('106', 1)
    const [s3] = createTicket(s2, { matchId: a.id, blockId: '106', row: r.row, seats: r.seats, holder: 'Ayşe' })
    const [s4] = createTicket(s3, { matchId: b.id, blockId: '106', row: r.row, seats: r.seats, holder: 'Mehmet' })
    const s5 = deleteMatch(s4, a.id)
    expect(s5.matches.map(m => m.id)).toEqual([b.id])
    expect(s5.tickets).toHaveLength(1)
    expect(s5.tickets[0].matchId).toBe(b.id)
    expect(() => deleteMatch(s5, a.id)).toThrow(ValidationError)
  })
})

describe('Bilet CRUD', () => {
  it('bilet oluşturur; tutar = sıra fiyatı × çarpan × kişi', () => {
    const [s1, m] = withMatch()
    const run = freeRun('310', 3)
    const [s2, t] = createTicket(s1, { matchId: m.id, blockId: '310', row: run.row, seats: [...run.seats].reverse(), holder: 'Zeynep Kaya' })
    expect(t.id).toMatch(/^BJK-/)
    expect(t.seats).toEqual(run.seats) // sıralanır
    expect(t.total).toBe(ticketTotal(m, '310', run.row, 3))
    expect(s2.tickets).toHaveLength(1)
  })

  it('aynı koltuğu iki kez satmaz, genel satışta dolu koltuğu reddeder', () => {
    const [s1, m] = withMatch()
    const run = freeRun('105', 2)
    const [s2] = createTicket(s1, { matchId: m.id, blockId: '105', row: run.row, seats: run.seats, holder: 'Ali' })
    expect(() => createTicket(s2, { matchId: m.id, blockId: '105', row: run.row, seats: [run.seats[1]], holder: 'Veli' })).toThrow(/dolu/)
    const sold = soldSeat('105')
    expect(() => createTicket(s2, { matchId: m.id, blockId: '105', row: sold.row, seats: [sold.seat], holder: 'Veli' })).toThrow(/dolu/)
  })

  it('aynı koltuk farklı maçta satılabilir', () => {
    const [s1, a] = withMatch()
    const [s2, b] = createMatch(s1, { ...derby, opponent: 'Ajax', competition: 'UEFA Avrupa Ligi' })
    const r = freeRun('301', 1)
    const [s3] = createTicket(s2, { matchId: a.id, blockId: '301', row: r.row, seats: r.seats, holder: 'Ali' })
    expect(() => createTicket(s3, { matchId: b.id, blockId: '301', row: r.row, seats: r.seats, holder: 'Ali' })).not.toThrow()
  })

  it('geçersiz bilet girdilerini reddeder', () => {
    const [s1, m] = withMatch()
    const r = freeRun('105', 2)
    const base = { matchId: m.id, blockId: '105', row: r.row, seats: r.seats, holder: 'Ali' }
    expect(() => createTicket(s1, { ...base, holder: ' ' })).toThrow(ValidationError)
    expect(() => createTicket(s1, { ...base, matchId: 'yok' })).toThrow(/Maç/)
    expect(() => createTicket(s1, { ...base, blockId: '999' })).toThrow(/Blok/)
    expect(() => createTicket(s1, { ...base, row: 0 })).toThrow(/sıra/)
    expect(() => createTicket(s1, { ...base, seats: [] })).toThrow(/koltuk/)
    expect(() => createTicket(s1, { ...base, seats: [1, 2, 3, 4, 5] })).toThrow(/koltuk/)
    expect(() => createTicket(s1, { ...base, seats: [r.seats[0], r.seats[0] + 2] })).toThrow(/yan yana/)
  })

  it('bileti günceller: ad, kişi sayısı ve koltuk taşıma; kendi koltuklarıyla çakışmaz', () => {
    const [s1, m] = withMatch()
    const r = freeRun('105', 3)
    const [s2, t] = createTicket(s1, { matchId: m.id, blockId: '105', row: r.row, seats: r.seats.slice(0, 2), holder: 'Ali' })
    const [s3, t2] = updateTicket(s2, t.id, { holder: 'Ali Yılmaz', seats: r.seats })
    expect(t2.holder).toBe('Ali Yılmaz')
    expect(t2.seats).toEqual(r.seats)
    expect(t2.total).toBe(ticketTotal(m, '105', r.row, 3))
    const other = freeRun('120', 3, 5)
    const [s4, t3] = updateTicket(s3, t.id, { blockId: '120', row: other.row, seats: other.seats })
    expect(t3.blockId).toBe('120')
    expect(reservedSeats(s4, m.id).has(seatKey('105', r.row, r.seats[0]))).toBe(false)
    expect(reservedSeats(s4, m.id).has(seatKey('120', other.row, other.seats[0]))).toBe(true)
    expect(() => updateTicket(s4, 'yok', { holder: 'x y' })).toThrow(/Bilet/)
  })

  it('başka biletin koltuğuna taşımayı reddeder', () => {
    const [s1, m] = withMatch()
    const r = freeRun('105', 2)
    const [s2, a] = createTicket(s1, { matchId: m.id, blockId: '105', row: r.row, seats: [r.seats[0]], holder: 'Ali' })
    const [s3, b] = createTicket(s2, { matchId: m.id, blockId: '105', row: r.row, seats: [r.seats[1]], holder: 'Veli' })
    expect(() => updateTicket(s3, b.id, { seats: a.seats })).toThrow(/dolu/)
  })

  it('bileti iptal eder ve koltukları serbest bırakır', () => {
    const [s1, m] = withMatch()
    const r = freeRun('105', 1)
    const [s2, t] = createTicket(s1, { matchId: m.id, blockId: '105', row: r.row, seats: r.seats, holder: 'Ali' })
    expect(reservedSeats(s2, m.id).size).toBe(1)
    const s3 = deleteTicket(s2, t.id)
    expect(s3.tickets).toHaveLength(0)
    expect(reservedSeats(s3, m.id).size).toBe(0)
    expect(() => deleteTicket(s3, t.id)).toThrow(ValidationError)
    // serbest kalan koltuk yeniden satılabilir
    expect(() => createTicket(s3, { matchId: m.id, blockId: '105', row: r.row, seats: r.seats, holder: 'Veli' })).not.toThrow()
  })

  it('işlemler değişmezdir (eski durum korunur)', () => {
    const [s1, m] = withMatch()
    const r = freeRun('105', 1)
    const [s2] = createTicket(s1, { matchId: m.id, blockId: '105', row: r.row, seats: r.seats, holder: 'Ali' })
    expect(s1.tickets).toHaveLength(0)
    expect(s2).not.toBe(s1)
  })
})

describe('Kalıcılık', () => {
  it('kaydedilen durumu aynen geri yükler', () => {
    const store = new MemoryStorage()
    const [s1, m] = withMatch()
    const r = freeRun('105', 2)
    const [s2] = createTicket(s1, { matchId: m.id, blockId: '105', row: r.row, seats: r.seats, holder: 'Ali' })
    saveState(store, s2)
    expect(JSON.parse(store.getItem(STORAGE_KEY)!).version).toBe(1)
    expect(loadState(store)).toEqual(s2)
  })

  it('boş / bozuk depoda örnek veriyle başlar', () => {
    const store = new MemoryStorage()
    expect(loadState(store).matches.length).toBeGreaterThan(0)
    store.setItem(STORAGE_KEY, '{bozuk json')
    expect(loadState(store).matches.length).toBeGreaterThan(0)
    expect(loadState(null).matches.length).toBeGreaterThan(0)
  })

  it('geçersiz kayıtları ve maçı olmayan biletleri ayıklar', () => {
    const store = new MemoryStorage()
    const [s1, m] = withMatch()
    const r = freeRun('105', 1)
    const [s2, t] = createTicket(s1, { matchId: m.id, blockId: '105', row: r.row, seats: r.seats, holder: 'Ali' })
    store.setItem(STORAGE_KEY, JSON.stringify({ ...s2, matches: [...s2.matches, { id: 1 }], tickets: [...s2.tickets, { ...t, id: 'BJK-X', matchId: 'silinmis' }, null] }))
    const loaded = loadState(store)
    expect(loaded.matches).toHaveLength(1)
    expect(loaded.tickets.map(x => x.id)).toEqual([t.id])
  })

  it('depo yazılamazsa çökmez', () => {
    const broken: KV = { getItem: () => { throw new Error('erişim yok') }, setItem: () => { throw new Error('kota') } }
    expect(() => saveState(broken, empty())).not.toThrow()
    expect(loadState(broken).matches.length).toBeGreaterThan(0)
  })

  it('örnek veri tutarlıdır: örnek bilet geçerli ve boş koltukta', () => {
    const s = seedState()
    expect(s.matches).toHaveLength(3)
    expect(s.tickets).toHaveLength(1)
    const t = s.tickets[0]
    expect(t.seats.every(seat => !isSeatSold({ blockId: t.blockId, row: t.row, seat }))).toBe(true)
    expect(() => updateTicket(s, t.id, { holder: 'Yeni Ad' })).not.toThrow()
  })
})
