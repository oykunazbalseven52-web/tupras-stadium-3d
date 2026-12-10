import type { Block, StandId, Tier } from './types'
import { LOWER_ROWS, TIERS, arcTable, computeSeatsPerRow, phaseToTheta, thetaAtLength, upperRowsSmooth } from '../scene/stadium/layout'

/**
 * Blok şeması (prosedürel, kase geometrisinden türetilir).
 * Faz açısı: köşeler 45°'de; 0° = +X (Eski Açık, Boğaz tarafı), 90° = -Z (Kapalı),
 * 180° = -X (Yeni Açık), 270° = +Z (Numaralı). angleStart/End gerçek polar θ (radyan).
 * Numaralandırma: alt kat 101-128, üst kat 301-328; Kapalı'dan başlayıp saat yönü tersine.
 * Not: gerçek blok numaraları ve tribün başına kapasite doğrulanmadı.
 */
interface StandDef {
  id: StandId
  name: string
  center: number // faz derece
  count: number // kat başına blok
}
const STANDS: StandDef[] = [
  { id: 'kapali', name: 'Kapalı', center: 90, count: 8 },
  { id: 'yeniAcik', name: 'Yeni Açık', center: 180, count: 6 },
  { id: 'numarali', name: 'Numaralı', center: 270, count: 8 },
  { id: 'eskiAcik', name: 'Eski Açık', center: 360, count: 6 },
]

const r50 = (v: number) => Math.round(v / 50) * 50
const r05 = (v: number) => Math.round(v * 2) / 2

function priceOf(stand: StandId, tier: Tier, c: number) {
  // c: tribün ortasına yakınlık (0 köşe, 1 orta)
  const t: Record<StandId, [number, number, number, number]> = {
    numarali: [2200, 2600, 1150, 900],
    kapali: [1800, 1700, 1000, 650],
    yeniAcik: [1050, 350, 750, 150],
    eskiAcik: [900, 250, 650, 100],
  }
  const [lb, lc, ub, uc] = t[stand]
  return tier === 'lower' ? r50(lb + lc * Math.pow(c, 1.3)) : r50(ub + uc * c)
}
function viewOf(stand: StandId, tier: Tier, c: number) {
  const side = stand === 'kapali' || stand === 'numarali'
  let v = side ? (tier === 'lower' ? 6.5 + 3 * c : 6 + 2 * c) : tier === 'lower' ? 5 + 1 * c : 5 + 0.8 * c
  if (stand === 'numarali') v += 0.3
  return Math.min(10, r05(v))
}
function tagOf(stand: StandId, tier: Tier, c: number) {
  const side = stand === 'kapali' || stand === 'numarali'
  if (c < 0.3) return 'Köşe'
  if (!side) return stand === 'eskiAcik' ? 'Kale Arkası · Boğaz Tarafı' : 'Kale Arkası'
  if (c > 0.7) return stand === 'numarali' && tier === 'lower' ? 'Orta Saha · VIP' : 'Orta Saha'
  return 'Yan Tribün'
}

function build(): Block[] {
  const out: Block[] = []
  for (const tier of ['lower', 'upper'] as Tier[]) {
    let num = tier === 'lower' ? 101 : 301
    for (const s of STANDS) {
      // tribün sınırları köşelerde (faz ±45°); bloklar d=12 m halkasında eşit yay uzunluğunda
      const ts = phaseToTheta(((s.center - 45) * Math.PI) / 180)
      let te = phaseToTheta(((s.center + 45) * Math.PI) / 180)
      if (te <= ts) te += Math.PI * 2
      const tab = arcTable(ts, te, 12, 256)
      const w = 90 / s.count
      for (let i = 0; i < s.count; i++) {
        const p0 = s.center - 45 + i * w
        const p1 = p0 + w
        const thA = i === 0 ? ts : thetaAtLength(tab, (tab.length * i) / s.count)
        const thB = i === s.count - 1 ? te : thetaAtLength(tab, (tab.length * (i + 1)) / s.count)
        let a0 = thA
        let a1 = thB
        if (a0 >= Math.PI * 2) {
          a0 -= Math.PI * 2
          a1 -= Math.PI * 2
        }
        const mid = (a0 + a1) / 2
        const rows = tier === 'lower' ? LOWER_ROWS : Math.round(upperRowsSmooth(mid))
        const c = 1 - Math.abs((p0 + p1) / 2 - s.center) / 45
        out.push({
          id: String(num++),
          stand: s.id,
          standName: s.name,
          tier,
          angleStart: a0,
          angleEnd: a1, // angleEnd > angleStart; 2π'yi aşabilir (Eski Açık)
          rows,
          seatsPerRow: computeSeatsPerRow(TIERS[tier], a0, a1, rows),
          price: priceOf(s.id, tier, c),
          viewScore: viewOf(s.id, tier, c),
          tag: tagOf(s.id, tier, c),
        })
      }
    }
  }
  return out
}

export const BLOCKS: Block[] = build()
const BY_ID = new Map(BLOCKS.map((b) => [b.id, b]))
export const getBlock = (id: string) => BY_ID.get(id)
export const BLOCK_INDEX = new Map(BLOCKS.map((b, i) => [b.id, i]))
export const TOTAL_SEATS = BLOCKS.reduce((s, b) => s + b.rows * b.seatsPerRow, 0)
