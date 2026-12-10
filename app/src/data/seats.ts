import { BLOCKS } from './blocks'
import type { SeatRef } from './types'

function mix(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return (n ^ (n >>> 16)) >>> 0
}

function seed(id: string): number {
  let n = 0x811c9dc5
  for (let i = 0; i < id.length; i++) n = Math.imul(n ^ id.charCodeAt(i), 0x01000193)
  return mix(n)
}

// No allocations in the per-seat path. Adjacent bookings can merge into longer runs.
function sold(hash: number, row: number, seat: number, rows: number, seats: number): boolean {
  const rowHash = mix(hash ^ Math.imul(row, 0x9e3779b1))
  const size = 2 + rowHash % 5
  const offset = (rowHash >>> 8) % size
  const group = Math.floor((seat - 1 + offset) / size)
  const center = Math.max(1, Math.min(seats, group * size - offset + (size + 1) / 2))
  const rowWeight = rows <= 1 ? 1 : 1 - Math.abs(2 * (row - 1) / (rows - 1) - 1)
  const seatWeight = seats <= 1 ? 1 : 1 - Math.abs(2 * (center - 1) / (seats - 1) - 1)
  // Triangular center weights average approximately 0.5: ~55% sold overall.
  const probability = 0.37 + 0.18 * rowWeight + 0.18 * seatWeight
  return mix(rowHash ^ Math.imul(group, 0x85ebca6b)) / 0x100000000 < probability
}

export function isSeatSold(ref: SeatRef): boolean {
  if (!Number.isInteger(ref.row) || !Number.isInteger(ref.seat) || ref.row < 1 || ref.seat < 1) return false
  // Default dimensions support mock references before blocks are registered.
  let rows = 24
  let seats = 32
  for (let i = 0; i < BLOCKS.length; i++) {
    const block = BLOCKS[i]
    if (block.id === ref.blockId) {
      rows = block.rows
      seats = block.seatsPerRow
      break
    }
  }
  if (ref.row > rows || ref.seat > seats) return false
  return sold(seed(ref.blockId), ref.row, ref.seat, rows, seats)
}

export function seatPrice(blockPrice: number, row: number, rows: number): number {
  if (!Number.isFinite(blockPrice) || blockPrice <= 0) return 0
  const position = rows > 1 && Number.isFinite(rows) && Number.isFinite(row)
    ? Math.max(0, Math.min(1, (row - 1) / (rows - 1))) : 0
  return Math.round(blockPrice * (1 + 0.12 * (1 - position)) / 10) * 10
}

const cache = new Map<string, Map<number, Map<number, number>>>()

/** Available fraction: 0 means sold out; 1 means entirely available. */
export function blockAvailability(blockId: string, rows: number, seatsPerRow: number): number {
  if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(seatsPerRow) || rows <= 0 || seatsPerRow <= 0) return 0
  let byRows = cache.get(blockId)
  const cached = byRows?.get(rows)?.get(seatsPerRow)
  if (cached !== undefined) return cached
  const hash = seed(blockId)
  let available = 0
  for (let row = 1; row <= rows; row++) {
    for (let seat = 1; seat <= seatsPerRow; seat++) {
      if (!sold(hash, row, seat, rows, seatsPerRow)) available++
    }
  }
  const result = available / (rows * seatsPerRow)
  if (!byRows) cache.set(blockId, byRows = new Map())
  let bySeats = byRows.get(rows)
  if (!bySeats) byRows.set(rows, bySeats = new Map())
  bySeats.set(seatsPerRow, result)
  return result
}
