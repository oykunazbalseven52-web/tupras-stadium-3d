import { Vector3 } from 'three'
import { getBlock } from '../../data/blocks'
import type { SeatRef } from '../../data/types'
import { SEAT_H, TIERS, ringPoint, rowD, rowY, seatFloor } from './layout'

/**
 * Saf fonksiyonlar: bileşen mount olmadan BLOCKS + layout parametrelerinden hesaplanır.
 * Not: seatmap fazında çatı membranı otomatik olarak ~%6 opaklığa iner (Roof.tsx), tepeden görünüm açık kalır.
 */
export function getBlockAnchor(blockId: string) {
  const b = getBlock(blockId)
  if (!b) return { center: new Vector3(), outward: new Vector3(1, 0, 0), topViewPos: new Vector3(0, 120, 0) }
  const t = TIERS[b.tier]
  const mid = (b.angleStart + b.angleEnd) / 2
  const rm = Math.max(1, Math.round(b.rows / 2))
  const r = [0, 0, 0, 0]
  ringPoint(mid, rowD(t, rm) + t.depth / 2, r)
  const center = new Vector3(r[0], rowY(t, rm) + 0.5, r[1])
  const outward = new Vector3(r[2], 0, r[3])
  // bloğun ~52 m üstü, ~14 m saha tarafına kaydırılmış (rake'e karşıdan, hafif eğik bakış)
  const topViewPos = center.clone().addScaledVector(outward, -14)
  topViewPos.y += 52
  return { center, outward, topViewPos }
}

export function getSeatTransform(ref: SeatRef) {
  const b = getBlock(ref.blockId)
  if (!b) return { position: new Vector3(), facing: new Vector3(-1, 0, 0) }
  const row = Math.min(Math.max(1, ref.row), b.rows)
  const seat = Math.min(Math.max(1, ref.seat), b.seatsPerRow)
  const f = seatFloor(b.tier, b.angleStart, b.angleEnd, b.seatsPerRow, row, seat)
  return {
    position: new Vector3(f[0], f[1] + SEAT_H, f[2]), // oturak yüzeyi; göz ≈ +0.75 m (yerden ~1.2 m)
    facing: new Vector3(f[3], 0, f[4]).normalize(),
  }
}
