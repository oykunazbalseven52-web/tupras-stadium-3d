/**
 * Tüpraş Stadyumu — saf (three'siz) yerleşim matematiği.
 * Koordinat: metre, Y yukarı, orijin saha merkezi. Uzun eksen X.
 * Açı θ: saha merkezinden, +X'ten saat yönü tersine (yukarıdan bakış): yön = (cos θ, 0, -sin θ).
 * Kase "ön kenarı" bir süperelips; her şey bu eğrinin normal doğrultusundaki ofsetleri (d) ile tanımlı.
 * P(θ, d) = front(θ) + n(θ) * d   (d: ön kenardan dışarı yatay mesafe)
 */

export const FRONT = { a: 60.45, b: 40.15, n: 3.2 } // gol çizgisi +7.95, yan çizgi +6.15 (STADIUM_FACTS)

export interface TierGeom {
  d0: number // ilk sıranın basamak başlangıcı
  y0: number // ilk sıranın basamak üst kotu
  depth: number // sıra derinliği
  rise: number // sıra yükselmesi
}
const DEG = Math.PI / 180
export const TIERS: Record<'lower' | 'upper', TierGeom> = {
  lower: { d0: 1.0, y0: 0.9, depth: 0.8, rise: 0.8 * Math.tan(26 * DEG) }, // ~26°
  upper: { d0: 24.0, y0: 16.6, depth: 0.8, rise: 0.8 * Math.tan(38 * DEG) }, // ~38°
}
export const LOWER_ROWS = 27
export const SEAT_PITCH = 0.46 // koltuk aralığı (sıra boyunca)
export const AISLE_INSET = 0.8 // blok kenarından ilk koltuğa (merdiven yarı genişliği)
export const SEAT_D = 0.48 // koltuğun basamak başından uzaklığı
export const SEAT_H = 0.44 // oturak yüzeyi yüksekliği
export const LOCA = { glassD: 24.4, top: 15.1, fasciaD: 23.6 }
export const FACADE = { glassD: 46.0, pillarD: 47.1, beamTop: 21.0, beamBottom: 19.2 }
export const ROOF = { outerD: 48.0, innerD: 2.0, ringH: 3.2, slopeRise: 2.6, columns: 82 }

// ---------- süperelips ----------
const thetaC = Math.atan2(FRONT.b, FRONT.a)

export function frontRadius(theta: number) {
  const c = Math.abs(Math.cos(theta)) / FRONT.a
  const s = Math.abs(Math.sin(theta)) / FRONT.b
  return 1 / Math.pow(Math.pow(c, FRONT.n) + Math.pow(s, FRONT.n), 1 / FRONT.n)
}

/** Ring noktası: out[0]=x, out[1]=z, out[2]=nx, out[3]=nz (yatay dış normal) */
export function ringPoint(theta: number, d: number, out: number[] = [0, 0, 0, 0]) {
  const r = frontRadius(theta)
  const x = r * Math.cos(theta)
  const pz = r * Math.sin(theta) // düzlem z (dünya z = -pz)
  const n1 = FRONT.n - 1
  let gx = (Math.sign(x) * Math.pow(Math.abs(x) / FRONT.a, n1)) / FRONT.a
  let gz = (Math.sign(pz) * Math.pow(Math.abs(pz) / FRONT.b, n1)) / FRONT.b
  const l = Math.hypot(gx, gz) || 1
  gx /= l
  gz /= l
  out[0] = x + gx * d
  out[1] = -(pz + gz * d)
  out[2] = gx
  out[3] = -gz
  return out
}

// ---------- faz (köşeler 45°'de) ----------
function foldMap(p: number, f: (x: number) => number) {
  // p: radyan, [0, 2π)
  const TAU = Math.PI * 2
  p = ((p % TAU) + TAU) % TAU
  const q = Math.floor(p / (Math.PI / 2))
  const l = p - q * (Math.PI / 2)
  const local = q % 2 === 0 ? f(l) : Math.PI / 2 - f(Math.PI / 2 - l)
  return q * (Math.PI / 2) + local
}
/** Faz açısı (köşe = 45°) → gerçek polar θ */
export function phaseToTheta(p: number) {
  return foldMap(p, (l) => (l <= Math.PI / 4 ? (l / (Math.PI / 4)) * thetaC : thetaC + ((l - Math.PI / 4) / (Math.PI / 4)) * (Math.PI / 2 - thetaC)))
}
export function thetaToPhase(t: number) {
  return foldMap(t, (l) => (l <= thetaC ? (l / thetaC) * (Math.PI / 4) : Math.PI / 4 + ((l - thetaC) / (Math.PI / 2 - thetaC)) * (Math.PI / 4)))
}

// ---------- dalga: üst kat sıra sayısı (köşeler alçak, kenar ortaları yüksek) ----------
// Merkez değerleri: faz 0 Eski Açık (+X, Boğaz tarafı, alçak), 90 Kapalı, 180 Yeni Açık, 270 Numaralı.
const CENTER_ROWS = [18, 26, 22, 26]
const CORNER_ROWS = 17
export function upperRowsSmooth(theta: number) {
  const p = thetaToPhase(theta) / DEG // 0..360
  const k = Math.round(p / 90) % 4
  const t = Math.min(1, Math.abs(p - Math.round(p / 90) * 90) / 45)
  const w = (1 - Math.cos(Math.PI * t)) / 2
  return CENTER_ROWS[k] + (CORNER_ROWS - CENTER_ROWS[k]) * w
}
/** Çatı dış (basınç) halkası kotu */
export function roofOuterY(theta: number) {
  const U = upperRowsSmooth(theta)
  return TIERS.upper.y0 + (U - 1) * TIERS.upper.rise + 3.4
}
let _avgOuter = -1
function avgOuterY() {
  if (_avgOuter < 0) {
    let s = 0
    for (let i = 0; i < 360; i++) s += roofOuterY((i / 360) * Math.PI * 2)
    _avgOuter = s / 360
  }
  return _avgOuter
}
/** Çatı iç (çekme halkası) kotu: dış dalganın yalnız %35'i (temiz, düzgün oval iç kenar) */
export function roofInnerY(theta: number) {
  const m = avgOuterY()
  return m + 0.35 * (roofOuterY(theta) - m) + ROOF.slopeRise
}
/** Çatı membran taban kotu, t: 0 dış halka → 1 iç kenar (yastık kabarması hariç) */
export function roofYt(theta: number, t: number) {
  const a = roofOuterY(theta)
  const b = roofInnerY(theta)
  // hafif içbükey (kablo-ağ sehimi)
  return a + (b - a) * t - 0.6 * Math.sin(Math.PI * t)
}
/** Çatı membran kotu (d: ön kenardan ofset) — dış bölgede (Bowl arka camı) kullanılır */
export function roofY(theta: number, d: number) {
  const t = Math.min(1, Math.max(0, (ROOF.outerD - d) / (ROOF.outerD - ROOF.innerD)))
  return roofYt(theta, t)
}

// ---------- çatı iç açıklığı: ayrı, daha yuvarlak süperelips (fasulye değil, temiz oval) ----------
export const OPENING = { a: 64.5, b: 45, n: 2.5 }
export function openingRadius(phi: number) {
  const c = Math.abs(Math.cos(phi)) / OPENING.a
  const s = Math.abs(Math.sin(phi)) / OPENING.b
  return 1 / Math.pow(Math.pow(c, OPENING.n) + Math.pow(s, OPENING.n), 1 / OPENING.n)
}
/** Nokta (dünya x,z) çatı açıklığının dışında mı (= çatı altında mı) */
export function outsideOpening(x: number, z: number) {
  return Math.pow(Math.abs(x) / OPENING.a, OPENING.n) + Math.pow(Math.abs(z) / OPENING.b, OPENING.n) > 1
}
const _q = [0, 0, 0, 0]
/** Çatı yüzeyi noktası (plan): dış halka ringPoint(θ, outerD) ile iç açıklık arasında doğrusal. out: [x,z] */
export function roofPlan(theta: number, t: number, out: number[] = [0, 0]) {
  ringPoint(theta, ROOF.innerD, _q)
  const phi = Math.atan2(-_q[1], _q[0])
  const r = openingRadius(phi)
  const ix = r * Math.cos(phi)
  const iz = -r * Math.sin(phi)
  ringPoint(theta, ROOF.outerD, _q)
  out[0] = _q[0] + (ix - _q[0]) * t
  out[1] = _q[1] + (iz - _q[1]) * t
  return out
}

/** Dünya (x,z) → halka parametresi θ ve ön kenardan ofset d (ringPoint'in tersi, birkaç Newton adımı). out: [θ, d] */
export function pointToRing(x: number, z: number, out: number[] = [0, 0]) {
  let th = Math.atan2(-z, x)
  const e = 1e-3
  for (let i = 0; i < 10; i++) {
    ringPoint(th, 0, _q)
    const fx = _q[0]
    const fz = _q[1]
    ringPoint(th + e, 0, _q)
    const tx = (_q[0] - fx) / e
    const tz = (_q[1] - fz) / e
    const t2 = tx * tx + tz * tz || 1
    const step = ((x - fx) * tx + (z - fz) * tz) / t2
    th += Math.max(-0.3, Math.min(0.3, step * 0.8))
    if (Math.abs(step) < 1e-5) break
  }
  ringPoint(th, 0, _q)
  const TAU = Math.PI * 2
  out[0] = ((th % TAU) + TAU) % TAU
  out[1] = (x - _q[0]) * _q[2] + (z - _q[1]) * _q[3]
  return out
}

// ---------- sıra eğrisi üzerinde yay uzunluğu parametrizasyonu ----------
const SAMPLES = 32
export interface ArcTable {
  thetas: Float64Array
  cum: Float64Array
  length: number
}
const _p = [0, 0, 0, 0]
export function arcTable(thA: number, thB: number, d: number, samples = SAMPLES): ArcTable {
  const thetas = new Float64Array(samples + 1)
  const cum = new Float64Array(samples + 1)
  let px = 0
  let pz = 0
  for (let i = 0; i <= samples; i++) {
    const th = thA + ((thB - thA) * i) / samples
    ringPoint(th, d, _p)
    thetas[i] = th
    if (i > 0) cum[i] = cum[i - 1] + Math.hypot(_p[0] - px, _p[1] - pz)
    px = _p[0]
    pz = _p[1]
  }
  return { thetas, cum, length: cum[samples] }
}
export function thetaAtLength(t: ArcTable, s: number) {
  const { cum, thetas } = t
  const n = cum.length - 1
  if (s <= 0) return thetas[0]
  if (s >= cum[n]) return thetas[n]
  let lo = 0
  let hi = n
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (cum[m] <= s) lo = m
    else hi = m
  }
  const f = (s - cum[lo]) / (cum[hi] - cum[lo] || 1)
  return thetas[lo] + (thetas[hi] - thetas[lo]) * f
}

// ---------- blok şeması ----------
export interface BlockSpec {
  phaseStart: number // derece
  phaseEnd: number
  thetaStart: number // radyan
  thetaEnd: number
  rows: number
  seatsPerRow: number
}
export function rowD(tier: TierGeom, row: number) {
  return tier.d0 + (row - 1) * tier.depth
}
export function rowY(tier: TierGeom, row: number) {
  return tier.y0 + (row - 1) * tier.rise
}
export function computeSeatsPerRow(tier: TierGeom, thA: number, thB: number, rows: number) {
  // orta sıranın uzunluğuna göre; ön sıra aralığı 0.42 m altına düşmesin
  const mid = arcTable(thA, thB, rowD(tier, Math.ceil(rows / 2)) + SEAT_D, 16).length
  const front = arcTable(thA, thB, rowD(tier, 1) + SEAT_D, 16).length
  let n = Math.floor((mid - 2 * AISLE_INSET) / SEAT_PITCH)
  n = Math.min(n, Math.floor((front - 2 * AISLE_INSET) / 0.4))
  return Math.max(4, n)
}

/** Koltuk zemin noktası + yatay bakış (sahaya). out: [x,y,z,fx,fz] */
export function seatFloor(tierKey: 'lower' | 'upper', thA: number, thB: number, seatsPerRow: number, row: number, seat: number, out: number[] = [0, 0, 0, 0, 0], table?: ArcTable) {
  const tier = TIERS[tierKey]
  const d = rowD(tier, row) + SEAT_D
  const tab = table ?? arcTable(thA, thB, d)
  const usable = tab.length - 2 * AISLE_INSET
  const s = AISLE_INSET + ((seat - 0.5) * usable) / seatsPerRow
  const th = thetaAtLength(tab, s)
  ringPoint(th, d, _p)
  out[0] = _p[0]
  out[1] = rowY(tier, row)
  out[2] = _p[1]
  out[3] = -_p[2]
  out[4] = -_p[3]
  return out
}
