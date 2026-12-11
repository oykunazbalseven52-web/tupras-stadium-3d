import { Vector3 } from 'three'
import { BLOCKS, getBlock } from '../../data/blocks'
import type { SeatRef, Tier } from '../../data/types'
import { SEAT_H, TIERS, outsideOpening, ringPoint, rowD, rowY, seatFloor } from './layout'

/**
 * Saf fonksiyonlar: bileşen mount olmadan BLOCKS + layout parametrelerinden hesaplanır.
 * Not: seatmap/blok fazında çatı membranı (alt yüz dahil) tamamen gizlenir (Roof.tsx); overview'da x-ray (yarı saydam).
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

const TAU = Math.PI * 2
/**
 * Halka parametresi θ (blok angleStart/End ile aynı uzay, radyan) ve kata göre blok id'si.
 * Çatı/cephe üzerinden hover için. Bulunamazsa null.
 */
export function getBlockAtAngle(angleRad: number, tier: Tier): string | null {
  const a = ((angleRad % TAU) + TAU) % TAU
  for (let i = 0; i < BLOCKS.length; i++) {
    const b = BLOCKS[i]
    if (b.tier !== tier) continue
    const rel = (((a - b.angleStart) % TAU) + TAU) % TAU
    if (rel < b.angleEnd - b.angleStart) return b.id
  }
  return null
}

const HALF_L = 52.5
const HALF_W = 34
/**
 * Koltuk bilgisi (saf):
 *  - distanceToPitch: oturak noktasından saha çizgisine (105×68 dikdörtgen) en kısa yatay mesafe, m
 *  - heightAboveField: oturak yüzeyinin saha zemininden yüksekliği, m (göz ≈ +0.78)
 *  - underRoof: koltuk çatı iç açıklığının dışında (üstü örtülü) mı
 *  - viewAngleDeg: saha merkezinden koltuğa yön ile orta saha çizgisi (Z ekseni) arası açı; 0° = tam orta saha karşısı, 90° = kale arkası
 */
export function getSeatInfo(ref: SeatRef) {
  const { position } = getSeatTransform(ref)
  const dx = Math.max(0, Math.abs(position.x) - HALF_L)
  const dz = Math.max(0, Math.abs(position.z) - HALF_W)
  return {
    distanceToPitch: Math.hypot(dx, dz),
    heightAboveField: position.y,
    underRoof: outsideOpening(position.x, position.z),
    viewAngleDeg: (Math.atan2(Math.abs(position.x), Math.abs(position.z)) * 180) / Math.PI,
  }
}
