/**
 * Çevre verisi (bir kez, modül düzeyinde hesaplanır):
 *  - Gerçek OSM kıyı çizgisinden kara maskesi + suya uzaklık alanı → arazi yüksekliği
 *  - Gerçek OSM bina tabanları (900 m) + uzak prosedürel kutular → tek birleşik geometri
 *  - Sokak / kıyı / karşı kıyı / köprü / vapur ışık noktaları
 *  - Zemin ışık havuzları ve su yansıması için kaynak dokular
 * Koordinat: metre, X = saha uzun ekseni, Z yatay (config/world.ts).
 */
import { BufferAttribute, BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, ShapeUtils, Vector2 } from 'three'
import osm from '../../config/osm.json'

type P2 = [number, number]
type OsmBuilding = { p: P2[]; h: number | null; n?: string }
const OSM = osm as unknown as { coast: P2[][]; buildings: OsmBuilding[]; stadium: P2[] }

// ---------------------------------------------------------------- harita sınırları
export const MAP = { x0: -5000, z0: -6000, size: 12000, res: 2048 }
/** yakın ışık havuzu dokusu (stadyum çevresi, daha keskin) */
export const NEAR = { x0: -1300, z0: -1300, size: 2600, res: 1024 }

let seed = 90217
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// ---------------------------------------------------------------- kara poligonları
const rev = (i: number) => OSM.coast[i].slice().reverse() as P2[]
const fwd = (i: number) => OSM.coast[i].slice() as P2[]
/** Avrupa yakası: kuzey uzatma + gerçek kıyı (Ortaköy → Karaköy) + batı kapanış */
const EUROPE: P2[] = [
  [1350, -9000], [1200, -4300], [1000, -3100],
  ...rev(11), ...rev(10), ...rev(1), ...rev(4), ...rev(3), ...rev(9), ...rev(8), ...rev(7),
  [300, 2600], [-9000, 2650], [-9000, -9000],
]
/** Anadolu yakası: kuzey uzatma (Beylerbeyi) + gerçek kıyı (Üsküdar → Harem) */
const ASIA: P2[] = [
  [1850, -9000], [2050, -4500], [2180, -3620], [2100, -2600],
  ...fwd(13), ...fwd(14), ...fwd(12), ...fwd(0),
  [3700, 1600], [9000, 1600], [9000, -9000],
]
/** Tarihi yarımada (Sarayburnu) */
const PENINSULA: P2[] = [...fwd(6), ...fwd(5), [-9000, 2950], [-9000, 9000], [3200, 9000]]
const ISLAND: P2[] = fwd(2) // Kız Kulesi
/** kıyı ışık zincirleri için gerçek kıyı parçaları */
const EURO_SHORE: P2[] = [...rev(11), ...rev(10), ...rev(1), ...rev(4), ...rev(3), ...rev(9), ...rev(8), ...rev(7)]
const ASIA_SHORE: P2[] = [[2180, -3620], [2100, -2600], ...fwd(13), ...fwd(14), ...fwd(12), ...fwd(0)]

function makeCanvas(res: number) {
  const c = document.createElement('canvas')
  c.width = c.height = res
  return c.getContext('2d', { willReadFrequently: true })!
}
const toPx = (x: number, z: number, m = MAP): P2 => [((x - m.x0) / m.size) * m.res, ((z - m.z0) / m.size) * m.res]

// ---------------------------------------------------------------- kara maskesi + uzaklık alanı
const landCtx = makeCanvas(MAP.res)
landCtx.fillStyle = '#000'
landCtx.fillRect(0, 0, MAP.res, MAP.res)
landCtx.fillStyle = '#fff'
for (const poly of [EUROPE, ASIA, PENINSULA, ISLAND]) {
  landCtx.beginPath()
  poly.forEach(([x, z], i) => {
    const [px, py] = toPx(x, z)
    if (i) landCtx.lineTo(px, py)
    else landCtx.moveTo(px, py)
  })
  landCtx.closePath()
  landCtx.fill()
}
const landData = landCtx.getImageData(0, 0, MAP.res, MAP.res).data

export function isLand(x: number, z: number) {
  const [px, py] = toPx(x, z)
  const ix = Math.floor(px), iy = Math.floor(py)
  if (ix < 0 || iy < 0 || ix >= MAP.res || iy >= MAP.res) return x < 1200
  return landData[(iy * MAP.res + ix) * 4] > 127
}

/** suya (kıyıya) uzaklık, karada pozitif — 2 geçişli chamfer, 256² */
const DF = 256
const dfCell = MAP.size / DF
const dist = new Float32Array(DF * DF)
{
  const step = MAP.res / DF
  for (let j = 0; j < DF; j++)
    for (let i = 0; i < DF; i++)
      dist[j * DF + i] = landData[((j * step + step / 2) * MAP.res + i * step + step / 2) * 4] > 127 ? 1e9 : 0
  const a = dfCell, b = dfCell * Math.SQRT2
  for (let j = 0; j < DF; j++)
    for (let i = 0; i < DF; i++) {
      let d = dist[j * DF + i]
      if (!d) continue
      if (i > 0) d = Math.min(d, dist[j * DF + i - 1] + a)
      if (j > 0) {
        d = Math.min(d, dist[(j - 1) * DF + i] + a)
        if (i > 0) d = Math.min(d, dist[(j - 1) * DF + i - 1] + b)
        if (i < DF - 1) d = Math.min(d, dist[(j - 1) * DF + i + 1] + b)
      }
      dist[j * DF + i] = d
    }
  for (let j = DF - 1; j >= 0; j--)
    for (let i = DF - 1; i >= 0; i--) {
      let d = dist[j * DF + i]
      if (!d) continue
      if (i < DF - 1) d = Math.min(d, dist[j * DF + i + 1] + a)
      if (j < DF - 1) {
        d = Math.min(d, dist[(j + 1) * DF + i] + a)
        if (i < DF - 1) d = Math.min(d, dist[(j + 1) * DF + i + 1] + b)
        if (i > 0) d = Math.min(d, dist[(j + 1) * DF + i - 1] + b)
      }
      dist[j * DF + i] = d
    }
}
function shoreDist(x: number, z: number) {
  const fx = Math.min(DF - 1.001, Math.max(0, (x - MAP.x0) / dfCell - 0.5))
  const fz = Math.min(DF - 1.001, Math.max(0, (z - MAP.z0) / dfCell - 0.5))
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j
  const d00 = dist[j * DF + i], d10 = dist[j * DF + i + 1], d01 = dist[(j + 1) * DF + i], d11 = dist[(j + 1) * DF + i + 1]
  return (d00 * (1 - u) + d10 * u) * (1 - v) + (d01 * (1 - u) + d11 * u) * v
}

/** Arazi yüksekliği: İstanbul tepeleri; stadyum çevresi (≈450 m) düz. */
export function heightAt(x: number, z: number) {
  const d = Math.min(shoreDist(x, z), 6000)
  let h: number
  if (x > 1250 && z < 2600) {
    // Anadolu: Üsküdar / Kuzguncuk sırtları
    h = 1 + 105 * smooth(40, 1700, d) + 45 * smooth(900, 3200, d)
    h += 22 * Math.sin(z * 0.0021 + 0.7) * Math.sin(x * 0.0016 + 1.9) * smooth(150, 900, d)
  } else {
    // Avrupa: Gümüşsuyu / Maçka / Nişantaşı yamaçları
    h = 1 + 62 * smooth(60, 1000, d) + 30 * smooth(700, 2600, d)
    h += 13 * Math.sin(x * 0.0031 + z * 0.0017) * Math.sin(z * 0.0026 - 1.3) * smooth(150, 700, d)
  }
  const r = Math.hypot(x / 1.15, z)
  return h * smooth(230, 470, r)
}

// ---------------------------------------------------------------- bina geometrisi
type BType = 0 | 1 | 2 // 0 şehir (pencere), 1 projektörle aydınlatılmış saray/anıt, 2 karanlık yapı
const pos: number[] = [], nor: number[] = [], face: number[] = [], info: number[] = []

function addPrism(pts: P2[], baseY: number, topY: number, type: BType, litProb: number, s: number) {
  // saat yönü düzelt (dış normaller için)
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length]
    area += x1 * z2 - x2 * z1
  }
  const sgn = area > 0 ? -1 : 1
  const H = topY - baseY
  let run = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length]
    const len = Math.hypot(x2 - x1, z2 - z1)
    if (len < 0.05) continue
    const nx = (sgn * (z2 - z1)) / len, nz = (sgn * -(x2 - x1)) / len
    const quad = [
      [x1, baseY, z1, run, 0], [x2, baseY, z2, run + len, 0], [x2, topY, z2, run + len, H],
      [x1, baseY, z1, run, 0], [x2, topY, z2, run + len, H], [x1, topY, z1, run, H],
    ]
    for (const q of quad) {
      pos.push(q[0], q[1], q[2]); nor.push(nx, 0, nz); face.push(q[3], q[4]); info.push(s, litProb, type, H)
    }
    run += len + 1.7
  }
  const contour = pts.map(([x, z]) => new Vector2(x, z))
  const tris = ShapeUtils.triangulateShape(contour, [])
  for (const t of tris)
    for (const k of [t[0], t[2], t[1]]) {
      const [x, z] = pts[k]
      pos.push(x, topY, z); nor.push(0, 1, 0); face.push(x, z); info.push(s, litProb, type, H)
    }
}

const PALACE_NAME = /Saray|Dairesi|Daire|Köşk|Kapı|Kapısı|Saat Kulesi|Valide Sultan|Uzun Yol|Kuşluk|Resim Müzesi|Hereke/
const PALACE_HEIGHT: Record<string, number> = {
  'Dolmabahçe Sarayı Selamlık Bölümü': 24,
  'Dolmabahçe Sarayı Muayede Salonu': 34,
  'Dolmabahçe Sarayı Harem Bölümü': 20,
  'Dolmabahçe Saat Kulesi': 27,
  'Bezmialem Valide Sultan Camii': 22,
}
const centroid = (p: P2[]): P2 => {
  let x = 0, z = 0
  for (const q of p) { x += q[0]; z += q[1] }
  return [x / p.length, z / p.length]
}
const polyArea = (p: P2[]) => {
  let a = 0
  for (let i = 0; i < p.length; i++) a += p[i][0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * p[i][1]
  return Math.abs(a / 2)
}
/** stadyum kompleksinin kendi alanı (A ekibi modelliyor) */
const inStadium = (x: number, z: number) => (x / 182) ** 2 + (z / 104) ** 2 < 1

/** bina raster maskesi (sokak ışıklarını binaların arasına koymak için), ±1100 m, 2.15 m/px */
const BM = { x0: -1100, z0: -1100, size: 2200, res: 1024 }
const bCtx = makeCanvas(BM.res)
bCtx.fillStyle = '#fff'

const palaceFoot: P2[] = []
for (const b of OSM.buildings) {
  let p = b.p
  if (p.length > 2 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p = p.slice(0, -1)
  if (p.length < 3) continue
  const [cx, cz] = centroid(p)
  if (inStadium(cx, cz) || b.n === 'Eski Açık Tribün') continue
  const name = b.n ?? ''
  const palaceZone = cx > 150 && cz < -45 && cz > -760
  const palace = name in PALACE_HEIGHT || (palaceZone && (PALACE_NAME.test(name) || cx > 245))
  const area = polyArea(p)
  const r = rnd()
  let h = b.h && b.h > 4 ? b.h : palace ? 12 : area > 2500 ? 16 + r * 16 : 11 + r * 14
  if (palace) h = PALACE_HEIGHT[name] ?? Math.max(h, 10)
  let ground = Infinity, gmax = -Infinity
  for (const [x, z] of p) {
    const g = heightAt(x, z)
    ground = Math.min(ground, g); gmax = Math.max(gmax, g)
  }
  const top = heightAt(cx, cz) * 0.5 + gmax * 0.5 + h
  const lit = palace ? 0 : 0.07 + Math.pow(rnd(), 1.6) * 0.3
  addPrism(p, ground - 3, top, palace ? 1 : 0, lit, rnd())
  if (palace) palaceFoot.push([cx, cz])
  bCtx.beginPath()
  p.forEach(([x, z], i) => {
    const [px, py] = toPx(x, z, BM)
    if (i) bCtx.lineTo(px, py)
    else bCtx.moveTo(px, py)
  })
  bCtx.closePath()
  bCtx.fill()
}
const bData = bCtx.getImageData(0, 0, BM.res, BM.res).data
function inBuilding(x: number, z: number) {
  const [px, py] = toPx(x, z, BM)
  const ix = Math.floor(px), iy = Math.floor(py)
  if (ix < 0 || iy < 0 || ix >= BM.res || iy >= BM.res) return false
  return bData[(iy * BM.res + ix) * 4 + 3] > 0
}

// uzak prosedürel binalar (OSM kapsamı dışı, 950–2900 m)
{
  let placed = 0
  for (let k = 0; k < 40000 && placed < 2300; k++) {
    const x = MAP.x0 + 1500 + rnd() * 7600, z = -3400 + rnd() * 6400
    const r = Math.hypot(x, z)
    if (r < 950 || r > 3300) continue
    if (!isLand(x, z) || shoreDist(x, z) < 25) continue
    const asia = x > 1250 && z < 2600
    const dens = (asia ? 0.75 : 0.55) * (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(x * 0.004) * Math.cos(z * 0.0033 + 1)))
    if (rnd() > dens) continue
    const w = 14 + rnd() * 24, d = 12 + rnd() * 20
    const a = (asia ? 0.35 : -0.42) + (rnd() - 0.5) * 0.5
    const ca = Math.cos(a), sa = Math.sin(a)
    const corners: P2[] = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [x + u * ca - v * sa, z + u * sa + v * ca])
    const g = heightAt(x, z)
    const tall = !asia && rnd() < 0.025 ? 45 + rnd() * 60 : 0
    const h = tall || 10 + Math.pow(rnd(), 1.4) * 26
    addPrism(corners, g - 4, g + h, 0, 0.06 + Math.pow(rnd(), 1.5) * 0.28, rnd())
    placed++
  }
}

// ---------------------------------------------------------------- ışık noktaları
const lp: number[] = [], lc: number[] = [], ls: number[] = [], lm: number[] = []
const SODIUM: [number, number, number] = [1.0, 0.46, 0.14]
const WARM: [number, number, number] = [1.0, 0.62, 0.3]
const LED: [number, number, number] = [0.8, 0.88, 1.0]
function light(x: number, y: number, z: number, c: [number, number, number], k: number, size: number, move?: [number, number, number, number]) {
  lp.push(x, y, z); lc.push(c[0] * k, c[1] * k, c[2] * k); ls.push(size); lm.push(...(move ?? [0, 0, 0, 0]))
}
/** su yansıması kaynakları (kıyı ışıkları) ve zemin ışık havuzları */
const reflect: [number, number, number][] = []
const pools: [number, number, number][] = []

function walk(chain: P2[], step: number, offset: number, cb: (x: number, z: number) => void) {
  let carry = 0
  for (let i = 0; i < chain.length - 1; i++) {
    const [x1, z1] = chain[i], [x2, z2] = chain[i + 1]
    const len = Math.hypot(x2 - x1, z2 - z1)
    if (len < 0.01) continue
    let nx = -(z2 - z1) / len, nz = (x2 - x1) / len
    const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2
    if (!isLand(mx + nx * 30, mz + nz * 30)) { nx = -nx; nz = -nz }
    for (let t = carry; t < len; t += step) {
      const x = x1 + ((x2 - x1) * t) / len + nx * offset, z = z1 + ((z2 - z1) * t) / len + nz * offset
      cb(x, z)
    }
    carry = (carry - len) % step
    if (carry < 0) carry += step
  }
}

// Avrupa kıyı yolu (Dolmabahçe / Beşiktaş caddesi) — çift sıra sodyum
walk(EURO_SHORE, 24, 40, (x, z) => {
  if (!isLand(x, z) || inBuilding(x, z) || inStadium(x, z)) return
  light(x, heightAt(x, z) + 8, z, SODIUM, 3.2, 0.7); pools.push([x, z, 1])
})
// rıhtım boyu sıcak ışıklar (suya yansır)
walk(EURO_SHORE, 17, 6, (x, z) => {
  if (!isLand(x, z) || inBuilding(x, z)) return
  const c = rnd() < 0.25 ? LED : WARM
  light(x, 4.5, z, c, 2.4, 0.6); reflect.push([x, z, 0.5])
})
// Anadolu kıyısı: sahil yolu + yalı / ev ışıkları
walk(ASIA_SHORE, 13, 14, (x, z) => {
  const c = rnd() < 0.22 ? LED : rnd() < 0.5 ? SODIUM : WARM
  const k = 2.2 + rnd() * 2.5
  light(x, heightAt(x, z) + 5 + rnd() * 6, z, c, k, 1.6); reflect.push([x, z, k / 4])
})
// stadyum çevresi meydan / yol halkası (soğuk LED)
for (let a = 0; a < Math.PI * 2; a += Math.PI / 40) {
  if (rnd() < 0.3) continue
  const rr = 1 + (rnd() - 0.5) * 0.08 + 0.06 * Math.sin(a * 3 + 1)
  const x = Math.cos(a) * 212 * rr, z = Math.sin(a) * 132 * rr
  if (!isLand(x, z) || inBuilding(x, z)) continue
  light(x, heightAt(x, z) + 9, z, LED, 3.4, 0.7); pools.push([x, z, 0.55])
}
// yakın şehir sokak ışıkları: binaların arasındaki boşluklar
{
  let n = 0
  for (let k = 0; k < 160000 && n < 5200; k++) {
    const x = -1050 + rnd() * 2100, z = -1050 + rnd() * 2100
    if (Math.hypot(x, z) > 1050 || inStadium(x * 0.85, z * 0.85)) continue
    if (!isLand(x, z) || shoreDist(x, z) < 12 || inBuilding(x, z)) continue
    let near = 0
    for (let q = 0; q < 8; q++) if (inBuilding(x + Math.cos(q * 0.785) * 9, z + Math.sin(q * 0.785) * 9)) near++
    if (near === 0 && rnd() > 0.1) continue
    if (near > 5) continue
    const c = rnd() < 0.72 ? SODIUM : LED
    light(x, heightAt(x, z) + 7, z, c, 2.6 + rnd() * 1.2, 0.65)
    pools.push([x, z, 0.8])
    n++
  }
}
// uzak şehir halısı (her iki yaka) — yalnız ışık noktası
{
  let n = 0
  for (let k = 0; k < 140000 && n < 22000; k++) {
    const x = MAP.x0 + 200 + rnd() * 11600, z = MAP.z0 + 600 + rnd() * 10800
    const r = Math.hypot(x, z)
    if (r < 1000 || r > 6200 || !isLand(x, z)) continue
    const asia = x > 1250 && z < 2600
    const dens = (asia ? 1.0 : 0.6) * (0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(x * 0.0023 + Math.sin(z * 0.0017) * 2) * Math.cos(z * 0.0029), 1.5))
    if (rnd() > dens) continue
    const roll = rnd()
    const c: [number, number, number] = roll < 0.5 ? SODIUM : roll < 0.82 ? WARM : LED
    const k = 1.6 + rnd() * 2.2
    light(x, heightAt(x, z) + 3 + rnd() * 26, z, c, k, 2.4 + rnd() * 1.5)
    if (r < 2600) pools.push([x, z, 0.5])
    n++
  }
}
// Boğaziçi (15 Temmuz Şehitler) Köprüsü: Ortaköy (Avrupa) – Beylerbeyi (Anadolu)
{
  const A: P2 = [1000, -2700], B: P2 = [2180, -3620]
  const L = Math.hypot(B[0] - A[0], B[1] - A[1])
  const ux = (B[0] - A[0]) / L, uz = (B[1] - A[1]) / L, px = -uz, pz = ux
  const t1 = 0.155, t2 = 0.845, deck = 64, tower = 165
  const P = (t: number, side: number): P2 => [A[0] + ux * L * t + px * side, A[1] + uz * L * t + pz * side]
  const cableY = (t: number) => {
    if (t < t1) return 8 + (tower - 8) * Math.pow(t / t1, 1.25)
    if (t > t2) return 8 + (tower - 8) * Math.pow((1 - t) / (1 - t2), 1.25)
    const m = (t - t1) / (t2 - t1)
    return deck + 4 + (tower - deck - 4) * Math.pow(2 * m - 1, 2)
  }
  for (const side of [-1, 1]) {
    for (let t = 0; t <= 1; t += 9 / L) {
      const [x, z] = P(t, side * 13)
      light(x, cableY(t), z, LED, 3.0, 1.6)
      if (t > 0.04 && t < 0.96) {
        const [dx, dz] = P(t, side * 15)
        light(dx, deck + 1.5, dz, [0.85, 0.75, 1.0], 2.2, 1.4)
      }
    }
    for (const t of [t1, t2]) {
      const [x, z] = P(t, side * 13)
      light(x, tower + 4, z, [1, 0.08, 0.04], 6, 2.2)
      const [lx, lz] = P(t, side * 13)
      const leg: P2[] = [[lx - 4, lz - 4], [lx + 4, lz - 4], [lx + 4, lz + 4], [lx - 4, lz + 4]]
      addPrism(leg, 0, tower, 2, 0, 0)
    }
  }
  // tabliye
  const deckPoly: P2[] = [P(0, -14), P(1, -14), P(1, 14), P(0, 14)]
  addPrism(deckPoly, deck - 3, deck, 2, 0, 0)
}
// Kız Kulesi
{
  const [cx, cz] = centroid(ISLAND)
  addPrism([[cx - 9, cz - 6], [cx + 9, cz - 6], [cx + 9, cz + 6], [cx - 9, cz + 6]], 0, 9, 1, 0, 0.3)
  addPrism([[cx - 3, cz - 3], [cx + 3, cz - 3], [cx + 3, cz + 3], [cx - 3, cz + 3]], 0, 24, 1, 0, 0.6)
  reflect.push([cx, cz, 3])
}
// vapurlar (yavaşça hareket eder): başlangıç, yön, hız, yol uzunluğu
for (const [sx, sz, ex, ez, speed] of [
  [640, 300, 1950, 120, 6.5], [1180, -2600, 1300, 1200, 5], [1800, 1500, 1050, -1200, 7],
] as const) {
  const L = Math.hypot(ex - sx, ez - sz), dx = (ex - sx) / L, dz = (ez - sz) / L
  for (let i = 0; i < 12; i++) {
    const o = (i - 6) * 3
    light(sx + dx * o, 4 + (i % 3) * 1.6, sz + dz * o, i % 4 ? WARM : LED, 2.6, 0.9, [dx, dz, speed, L])
  }
}

// ---------------------------------------------------------------- dokular
function texFrom(ctx: CanvasRenderingContext2D, res: number, channelFrom: number) {
  const src = ctx.getImageData(0, 0, res, res).data
  return src.filter((_, i) => i % 4 === channelFrom)
}
/** MAP dokusu: R kara maskesi, G uzak ışık havuzları, B kıyı yansıma kaynakları */
function buildMapTexture() {
  const g = makeCanvas(MAP.res)
  g.fillStyle = '#000'
  g.fillRect(0, 0, MAP.res, MAP.res)
  g.globalCompositeOperation = 'lighter'
  for (const [x, z, k] of pools) {
    const [px, py] = toPx(x, z)
    g.fillStyle = `rgba(255,255,255,${0.18 * k})`
    g.beginPath(); g.arc(px, py, 3.2, 0, Math.PI * 2); g.fill()
  }
  const b = makeCanvas(MAP.res)
  b.fillStyle = '#000'
  b.fillRect(0, 0, MAP.res, MAP.res)
  b.globalCompositeOperation = 'lighter'
  for (const [x, z, k] of reflect) {
    const [px, py] = toPx(x, z)
    b.fillStyle = `rgba(255,255,255,${Math.min(1, 0.55 * k)})`
    b.beginPath(); b.arc(px, py, 0.8, 0, Math.PI * 2); b.fill()
  }
  // saray cephesi: güçlü sıcak yansıma kaynağı
  for (const [x, z] of palaceFoot) {
    const [px, py] = toPx(x, z)
    b.fillStyle = 'rgba(255,255,255,0.5)'
    b.beginPath(); b.arc(px, py, 4, 0, Math.PI * 2); b.fill()
  }
  const G = texFrom(g, MAP.res, 0), Bc = texFrom(b, MAP.res, 0)
  const out = new Uint8Array(MAP.res * MAP.res * 4)
  for (let i = 0, n = MAP.res * MAP.res; i < n; i++) {
    out[i * 4] = landData[i * 4]
    out[i * 4 + 1] = G[i]
    out[i * 4 + 2] = Bc[i]
    out[i * 4 + 3] = 255
  }
  const t = new DataTexture(out, MAP.res, MAP.res, RGBAFormat)
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.generateMipmaps = true
  t.flipY = false
  t.needsUpdate = true
  return t
}
/** yakın ışık havuzları (stadyum çevresi sokaklar), tek kanal R */
function buildNearTexture() {
  const g = makeCanvas(NEAR.res)
  g.fillStyle = '#000'
  g.fillRect(0, 0, NEAR.res, NEAR.res)
  g.globalCompositeOperation = 'lighter'
  const pxm = NEAR.res / NEAR.size
  for (const [x, z, k] of pools) {
    const [px, py] = toPx(x, z, NEAR)
    if (px < -20 || py < -20 || px > NEAR.res + 20 || py > NEAR.res + 20) continue
    const r = 16 * pxm
    const grad = g.createRadialGradient(px, py, 0, px, py, r)
    grad.addColorStop(0, `rgba(255,255,255,${0.32 * k})`)
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill()
  }
  const R = texFrom(g, NEAR.res, 0)
  const out = new Uint8Array(NEAR.res * NEAR.res * 4)
  for (let i = 0; i < R.length; i++) { out[i * 4] = R[i]; out[i * 4 + 3] = 255 }
  const t = new DataTexture(out, NEAR.res, NEAR.res, RGBAFormat)
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

// ---------------------------------------------------------------- dışa açılanlar
export function buildBuildings() {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('aFace', new BufferAttribute(new Float32Array(face), 2))
  g.setAttribute('aInfo', new BufferAttribute(new Float32Array(info), 4))
  g.computeBoundingSphere()
  return g
}
export function buildLights() {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(lp), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(lc), 3))
  g.setAttribute('aSize', new BufferAttribute(new Float32Array(ls), 1))
  g.setAttribute('aMove', new BufferAttribute(new Float32Array(lm), 4))
  g.computeBoundingSphere()
  return g
}
/** zemin ızgarası: arazi yüksekliği gömülü */
export function buildGround(seg = 320) {
  const g = new BufferGeometry()
  const n = seg + 1
  const p = new Float32Array(n * n * 3)
  const idx = new Uint32Array(seg * seg * 6)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = MAP.x0 + (i / seg) * MAP.size, z = MAP.z0 + (j / seg) * MAP.size
      const k = (j * n + i) * 3
      p[k] = x; p[k + 1] = isLand(x, z) ? heightAt(x, z) - 0.15 : 0.6; p[k + 2] = z
    }
  let q = 0
  for (let j = 0; j < seg; j++)
    for (let i = 0; i < seg; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1
      idx[q++] = a; idx[q++] = c; idx[q++] = b
      idx[q++] = b; idx[q++] = c; idx[q++] = d
    }
  g.setAttribute('position', new BufferAttribute(p, 3))
  g.setIndex(new BufferAttribute(idx, 1))
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}
export { buildMapTexture, buildNearTexture }
