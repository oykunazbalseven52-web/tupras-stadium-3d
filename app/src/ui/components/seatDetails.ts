import type { Block, SeatRef } from '../../data/types'
import { isSeatSold } from '../../data/seats'
import { getSeatInfo } from '../../scene/stadium/api'

export function seatViewLabel(seat: SeatRef) {
  const angle = getSeatInfo(seat).viewAngleDeg
  return angle < 30 ? 'Orta saha' : angle < 60 ? 'Köşe' : 'Kale arkası'
}

export function adjacentSeats(block: Block, first: SeatRef, count: number): SeatRef[] {
  for (const direction of [1, -1]) {
    const group = Array.from({length: count}, (_, i) => ({...first, seat: first.seat + i * direction}))
    if (group.every(s => s.seat >= 1 && s.seat <= block.seatsPerRow && !isSeatSold(s))) return group.sort((a,b) => a.seat-b.seat)
  }
  return []
}

export function audienceLabel(block: Block, seat: SeatRef) {
  const type = (/misafir/i.test(`${block.tag ?? ''} ${block.standName}`) || (block.stand === 'eskiAcik' && block.tier === 'upper' && /köşe/i.test(block.tag ?? ''))) ? 'Misafir' : block.stand === 'kapali' || block.stand === 'yeniAcik' ? 'Taraftar tribünü' : block.stand === 'numarali' ? 'Aile/Numaralı' : ''
  return [block.standName, seatViewLabel(seat), type].filter(Boolean).join(' · ')
}
