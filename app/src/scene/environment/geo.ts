/**
 * Çevre verisi — modül import'unda HİÇBİR şey hesaplanmaz. `loadWorld()` üretimi
 * boşta (requestIdleCallback) küçük dilimlere bölerek yapar; ilk kare beklemez.
 *  - Gerçek OSM kıyı çizgisinden kara maskesi + suya uzaklık alanı → arazi yüksekliği
 *  - Gerçek OSM bina tabanları (900 m) + uzak prosedürel kutular → tek birleşik geometri
 *  - OSM yol ağı (roads.json, Overpass 2026-12-10, ~1.1 km) → zeminde ince sokak ışık hatları
 *  - Kıyı / karşı kıyı / köprü / vapur ışık noktaları
 *  - Su yansıması için kaynak dokusu (R kara + köprü, G uzak şehir ışığı, B yansıma kaynakları)
 * Koordinat: metre, X = saha uzun ekseni, Z yatay (config/world.ts).
 */
import {
  BufferAttribute, BufferGeometry, DataTexture, IcosahedronGeometry, InstancedBufferGeometry, InstancedInterleavedBuffer,
  InterleavedBufferAttribute, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, ShapeUtils, Sphere, Vector2, Vector3,
} from 'three'
import osm from '../../config/osm.json'
import { ringPoint } from '../stadium/layout'
import roadsJson from './roads.json'

type P2 = [number, number]
type OsmBuilding = { p: P2[]; h: number | null; n?: string }
/** yol: t = sınıf (0 otoyol/ana arter … 4 servis/yaya), p = polyline, b = köprü/viyadük */
type Road = { t: number; p: P2[]; b?: number }
type OsmData = { coast: P2[][]; buildings: OsmBuilding[]; stadium: P2[] }

// ---------------------------------------------------------------- çalışma zamanı veri doğrulaması
/** kıyı polyline indisleri 0..14 kara poligonlarında doğrudan kullanılır */
const COAST_MIN = 15
const isPt = (q: unknown): q is P2 =>
  Array.isArray(q) && q.length >= 2 && Number.isFinite(q[0]) && Number.isFinite(q[1]) && Math.abs(q[0]) < 1e5 && Math.abs(q[1]) < 1e5
/** geçerli noktaları ayıkla; en az `min` nokta kalmazsa null */
function cleanLine(p: unknown, min: number): P2[] | null {
  if (!Array.isArray(p)) return null
  const out: P2[] = []
  for (const q of p) if (isPt(q)) out.push([q[0], q[1]])
  return out.length >= min ? out : null
}
/** OSM + yol verisini doğrula: bozuk kayıtlar atlanır; kıyı eksikse üretim anlamsız → hata (sade çevreye düşülür) */
function readData(): { osm: OsmData; roads: Road[] } {
  const raw = osm as unknown as Record<string, unknown>
  const coastRaw = Array.isArray(raw.coast) ? raw.coast : []
  const coast = coastRaw.map((c) => cleanLine(c, 2) ?? [])
  if (coast.length < COAST_MIN || coast.slice(0, COAST_MIN).some((c) => c.length < 2))
    throw new Error(`osm.json: kıyı verisi eksik/bozuk (${coast.length} polyline)`)
  let skipped = 0
  const buildings: OsmBuilding[] = []
  for (const b of Array.isArray(raw.buildings) ? raw.buildings : []) {
    const r = b as Record<string, unknown> | null
    const p = r && cleanLine(r.p, 3)
    if (!r || !p) { skipped++; continue }
    const h = typeof r.h === 'number' && Number.isFinite(r.h) && r.h > 0 && r.h < 400 ? r.h : null
    buildings.push({ p, h, n: typeof r.n === 'string' ? r.n : undefined })
  }
  const stadium = cleanLine(raw.stadium, 3) ?? []
  const roads: Road[] = []
  for (const x of Array.isArray(roadsJson) ? (roadsJson as unknown[]) : []) {
    const r = x as Record<string, unknown> | null
    const p = r && cleanLine(r.p, 2)
    if (!r || !p || typeof r.t !== 'number' || !Number.isFinite(r.t)) { skipped++; continue }
    roads.push({ t: Math.min(4, Math.max(0, Math.round(r.t))), p, b: typeof r.b === 'number' ? r.b : undefined })
  }
  if (skipped) console.warn(`[world] ${skipped} bozuk OSM/yol kaydı atlandı`)
  return { osm: { coast, buildings, stadium }, roads }
}
let OSM: OsmData = { coast: [], buildings: [], stadium: [] }
let ROADS: Road[] = []

// ---------------------------------------------------------------- harita sınırları
export const MAP = { x0: -5000, z0: -6000, size: 12000, res: 2048 }
/** yakın zemin ışık dokusu (yol ışık hatları), 1.17 m/px */
export const NEAR = { x0: -1200, z0: -1200, size: 2400, res: 2048 }
/** stadyum meydanı dokusu, 0.78 m/px */
export const PLAZA = { x0: -400, z0: -400, size: 800, res: 1024 }
/** meydan: cephe ofsetinden (A'nın pilastr hattı 47.1) dışa; kaplama A'nın koyu zemin halkasının üstünde */
const PLAZA_IN = 47.6, PLAZA_OUT = 84, PLAZA_Y = 0.09
const TREE_MAX = 5200

export type WorldAssets = {
  ground: BufferGeometry
  buildings: BufferGeometry
  lights: BufferGeometry
  trees: InstancedBufferGeometry
  plaza: BufferGeometry
  map: DataTexture
  near: DataTexture
  plazaTex: DataTexture
}

// ---------------------------------------------------------------- yardımcılar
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

/** ana thread'e nefes aldır: tarayıcı boştayken devam et */
type IdleWin = Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
const idle = () => new Promise<void>((res) => {
  const w = window as IdleWin
  if (w.requestIdleCallback) w.requestIdleCallback(() => res(), { timeout: 60 })
  else setTimeout(res, 1)
})
/** zaman bütçeli döngü dilimleme: ~8 ms'de bir yield */
let sliceT = 0
const BUDGET = 8
async function tick() {
  if (performance.now() - sliceT > BUDGET) { await idle(); sliceT = performance.now() }
}

// ---------------------------------------------------------------- kara poligonları
const rev = (i: number) => OSM.coast[i].slice().reverse() as P2[]
const fwd = (i: number) => OSM.coast[i].slice() as P2[]
/** Avrupa yakası: kuzey uzatma + gerçek kıyı (Ortaköy → Karaköy) + batı kapanış */
const EUROPE = (): P2[] => [
  [1350, -9000], [1200, -4300], [1000, -3100],
  ...rev(11), ...rev(10), ...rev(1), ...rev(4), ...rev(3), ...rev(9), ...rev(8), ...rev(7),
  [300, 2600], [-9000, 2650], [-9000, -9000],
]
/** Anadolu yakası: kuzey uzatma (Beylerbeyi) + gerçek kıyı (Üsküdar → Harem) */
const ASIA = (): P2[] => [
  [1850, -9000], [2050, -4500], [2180, -3620], [2100, -2600],
  ...fwd(13), ...fwd(14), ...fwd(12), ...fwd(0),
  [3700, 1600], [9000, 1600], [9000, -9000],
]
/** Tarihi yarımada (Sarayburnu) */
const PENINSULA = (): P2[] => [...fwd(6), ...fwd(5), [-9000, 2950], [-9000, 9000], [3200, 9000]]
/** Boğaziçi (15 Temmuz Şehitler) Köprüsü uçları: Ortaköy (Avrupa) – Beylerbeyi (Anadolu) */
const BRIDGE_A: P2 = [1000, -2700], BRIDGE_B: P2 = [2180, -3620]

function makeCanvas(res: number) {
  const c = document.createElement('canvas')
  c.width = c.height = res
  return c.getContext('2d', { willReadFrequently: true })!
}
const toPx = (x: number, z: number, m: { x0: number; z0: number; size: number; res: number } = MAP): P2 =>
  [((x - m.x0) / m.size) * m.res, ((z - m.z0) / m.size) * m.res]
function pathPoly(ctx: CanvasRenderingContext2D, poly: P2[], m = MAP) {
  ctx.beginPath()
  poly.forEach(([x, z], i) => {
    const [px, py] = toPx(x, z, m)
    if (i) ctx.lineTo(px, py)
    else ctx.moveTo(px, py)
  })
  ctx.closePath()
}
const centroid = (p: P2[]): P2 => {
  let x = 0, z = 0
  for (const q of p) { x += q[0]; z += q[1] }
  return [x / p.length, z / p.length]
}
/** işaretli alan ×2 (x,z düzleminde, x1*z2 - x2*z1 toplamı) */
const signedArea2 = (p: P2[]) => {
  let a = 0
  for (let i = 0; i < p.length; i++) a += p[i][0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * p[i][1]
  return a
}
/** stadyum kompleksinin kendi alanı (A ekibi modelliyor) */
const inStadium = (x: number, z: number) => (x / 182) ** 2 + (z / 104) ** 2 < 1

const PALACE_NAME = /Saray|Dairesi|Daire|Köşk|Kapı|Kapısı|Saat Kulesi|Valide Sultan|Uzun Yol|Kuşluk|Resim Müzesi|Hereke/
const PALACE_HEIGHT: Record<string, number> = {
  'Dolmabahçe Sarayı Selamlık Bölümü': 24,
  'Dolmabahçe Sarayı Muayede Salonu': 34,
  'Dolmabahçe Sarayı Harem Bölümü': 20,
  'Dolmabahçe Saat Kulesi': 27,
  'Bezmialem Valide Sultan Camii': 22,
}

const SODIUM: [number, number, number] = [1.0, 0.46, 0.14]
const WARM: [number, number, number] = [1.0, 0.62, 0.3]
const LED: [number, number, number] = [0.8, 0.88, 1.0]

// ================================================================ üretim
async function generate(): Promise<WorldAssets> {
  sliceT = performance.now()
  seed = 90217 // yeniden denemede aynı dünya
  ;({ osm: OSM, roads: ROADS } = readData())

  // ---------------------------------------------------- 1) kara maskesi
  const mapCtx = makeCanvas(MAP.res)
  mapCtx.fillStyle = '#000'
  mapCtx.fillRect(0, 0, MAP.res, MAP.res)
  mapCtx.fillStyle = '#fff'
  for (const poly of [EUROPE(), ASIA(), PENINSULA(), OSM.coast[2]]) { pathPoly(mapCtx, poly); mapCtx.fill() }
  const landData = mapCtx.getImageData(0, 0, MAP.res, MAP.res).data
  await idle(); sliceT = performance.now()

  const isLand = (x: number, z: number) => {
    const [px, py] = toPx(x, z)
    const ix = Math.floor(px), iy = Math.floor(py)
    if (ix < 0 || iy < 0 || ix >= MAP.res || iy >= MAP.res) return x < 1200
    return landData[(iy * MAP.res + ix) * 4] > 127
  }

  // ---------------------------------------------------- 2) suya uzaklık alanı (chamfer, 256²)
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
  const shoreDist = (x: number, z: number) => {
    const fx = Math.min(DF - 1.001, Math.max(0, (x - MAP.x0) / dfCell - 0.5))
    const fz = Math.min(DF - 1.001, Math.max(0, (z - MAP.z0) / dfCell - 0.5))
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j
    const d00 = dist[j * DF + i], d10 = dist[j * DF + i + 1], d01 = dist[(j + 1) * DF + i], d11 = dist[(j + 1) * DF + i + 1]
    return (d00 * (1 - u) + d10 * u) * (1 - v) + (d01 * (1 - u) + d11 * u) * v
  }
  /** Arazi yüksekliği: İstanbul tepeleri; stadyum çevresi (≈450 m) düz. */
  const heightAt = (x: number, z: number) => {
    const d = Math.min(shoreDist(x, z), 6000)
    let h: number
    if (x > 1250 && z < 2600) {
      // Anadolu: Üsküdar / Kuzguncuk / Çamlıca sırtları (ufukta okunur silüet)
      h = 1 + 110 * smooth(40, 1700, d) + 70 * smooth(900, 3600, d)
      h += 26 * Math.sin(z * 0.0021 + 0.7) * Math.sin(x * 0.0016 + 1.9) * smooth(150, 900, d)
      h += 14 * Math.sin(z * 0.0047 + 2.1) * smooth(300, 1400, d)
    } else {
      // Avrupa: Gümüşsuyu / Maçka / Nişantaşı yamaçları
      h = 1 + 62 * smooth(60, 1000, d) + 30 * smooth(700, 2600, d)
      h += 13 * Math.sin(x * 0.0031 + z * 0.0017) * Math.sin(z * 0.0026 - 1.3) * smooth(150, 700, d)
    }
    const r = Math.hypot(x / 1.15, z)
    return h * smooth(230, 470, r)
  }
  await idle(); sliceT = performance.now()

  // ---------------------------------------------------- 3) binalar
  type BType = 0 | 1 | 2 // 0 şehir (pencere), 1 projektörle aydınlatılmış saray/anıt, 2 karanlık yapı
  const pos: number[] = [], nor: number[] = [], face: number[] = [], info: number[] = []
  /** taban kotu: vFace.y = 0 → baseY; aInfo.w = H (gerçek yükseklik), aFace.y = tabandan yükseklik */
  function addPrism(src: P2[], baseY: number, topY: number, type: BType, litProb: number, s: number, sink = 0) {
    // konturu tek yöne normalize et: işaretli alan < 0 (bu yönde duvar üçgenleri dışa bakar)
    const pts = signedArea2(src) > 0 ? src.slice().reverse() : src
    const H = topY - baseY
    let run = 0
    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length]
      const len = Math.hypot(x2 - x1, z2 - z1)
      if (len < 0.05) continue
      // dış normal: kenar yönünün (dx,dz) → (-dz, dx) dikmesi
      const nx = -(z2 - z1) / len, nz = (x2 - x1) / len
      const quad = [
        [x1, baseY, z1, run, 0], [x2, baseY, z2, run + len, 0], [x2, topY, z2, run + len, H],
        [x1, baseY, z1, run, 0], [x2, topY, z2, run + len, H], [x1, topY, z1, run, H],
      ]
      for (const q of quad) {
        pos.push(q[0], q[1], q[2]); nor.push(nx, 0, nz); face.push(q[3], q[4] - sink); info.push(s, litProb, type, H - sink)
      }
      run += len + 1.7
    }
    const contour = pts.map(([x, z]) => new Vector2(x, z))
    const tris = ShapeUtils.triangulateShape(contour, [])
    for (const t of tris) {
      const [a, b, c] = [pts[t[0]], pts[t[1]], pts[t[2]]]
      // çatı üçgeni +Y'ye bakmalı: (b-a)×(c-a) y bileşeni > 0
      const cy = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])
      for (const k of cy > 0 ? [t[0], t[1], t[2]] : [t[0], t[2], t[1]]) {
        const [x, z] = pts[k]
        pos.push(x, topY, z); nor.push(0, 1, 0); face.push(x, z); info.push(s, litProb, type, H - sink)
      }
    }
  }

  /** bina raster maskesi (sokak ışıklarını binaların dışında tutmak için), ±1100 m */
  const BM = { x0: -1100, z0: -1100, size: 2200, res: 1024 }
  const bCtx = makeCanvas(BM.res)
  bCtx.fillStyle = '#fff'
  const palaceFoot: P2[] = []
  for (const b of OSM.buildings) {
    await tick()
    let p = b.p
    if (p.length > 2 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p = p.slice(0, -1)
    if (p.length < 3) continue
    const [cx, cz] = centroid(p)
    if (inStadium(cx, cz) || b.n === 'Eski Açık Tribün') continue
    const name = b.n ?? ''
    const palaceZone = cx > 150 && cz < -45 && cz > -760
    const palace = name in PALACE_HEIGHT || (palaceZone && (PALACE_NAME.test(name) || cx > 245))
    const area = Math.abs(signedArea2(p) / 2)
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
    // taban 3 m toprağa gömülü; sink ile vFace.y = 0 ≈ sokak seviyesi
    const sink = 3 + (gmax - ground) * 0.5
    addPrism(p, ground - 3, top, palace ? 1 : 0, lit, rnd(), sink)
    if (palace) palaceFoot.push([cx, cz])
    pathPoly(bCtx, p, BM)
    bCtx.fill()
  }
  const bData = bCtx.getImageData(0, 0, BM.res, BM.res).data
  const inBuilding = (x: number, z: number) => {
    const [px, py] = toPx(x, z, BM)
    const ix = Math.floor(px), iy = Math.floor(py)
    if (ix < 0 || iy < 0 || ix >= BM.res || iy >= BM.res) return false
    return bData[(iy * BM.res + ix) * 4 + 3] > 0
  }
  await idle(); sliceT = performance.now()

  // uzak prosedürel binalar (OSM kapsamı dışı, 950–3300 m)
  {
    let placed = 0
    for (let k = 0; k < 40000 && placed < 2300; k++) {
      if ((k & 63) === 0) await tick()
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
      addPrism(corners, g - 4, g + h, 0, 0.06 + Math.pow(rnd(), 1.5) * 0.28, rnd(), 4)
      placed++
    }
  }
  await idle(); sliceT = performance.now()

  // ---------------------------------------------------- 4) ışık noktaları
  const lp: number[] = [], lc: number[] = [], ls: number[] = [], lm: number[] = []
  const light = (x: number, y: number, z: number, c: [number, number, number], k: number, size: number, move?: [number, number, number, number]) => {
    lp.push(x, y, z); lc.push(c[0] * k, c[1] * k, c[2] * k); ls.push(size); lm.push(...(move ?? [0, 0, 0, 0]))
  }
  /** su yansıması kaynakları [x, z, güç] ve uzak zemin ışıması */
  const reflect: [number, number, number][] = []
  const glow: P2[] = []

  const walk = (chain: P2[], step: number, offset: number, cb: (x: number, z: number) => void) => {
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
  const EURO_SHORE: P2[] = [...rev(11), ...rev(10), ...rev(1), ...rev(4), ...rev(3), ...rev(9), ...rev(8), ...rev(7)]
  const ASIA_SHORE: P2[] = [[2180, -3620], [2100, -2600], ...fwd(13), ...fwd(14), ...fwd(12), ...fwd(0)]

  // rıhtım boyu sıcak ışıklar (alçak, suya yansır)
  walk(EURO_SHORE, 17, 6, (x, z) => {
    if (!isLand(x, z) || inBuilding(x, z)) return
    const c = rnd() < 0.25 ? LED : WARM
    light(x, 4.5, z, c, 1.8, 0.45); reflect.push([x, z, 0.5])
  })
  // Anadolu kıyısı: sahil yolu + yalı / iskele ışıkları (yoğun, sıcak/soğuk karışık)
  walk(ASIA_SHORE, 13, 12, (x, z) => {
    const roll = rnd()
    const c = roll < 0.28 ? LED : roll < 0.62 ? SODIUM : WARM
    const k = 2.6 + rnd() * 2.8
    light(x, heightAt(x, z) + 4 + rnd() * 7, z, c, k, 1.8); reflect.push([x, z, k / 3.5])
  })
  await idle(); sliceT = performance.now()
  // uzak şehir halısı (her iki yaka) — yalnız ışık noktası
  {
    let n = 0
    for (let k = 0; k < 160000 && n < 22000; k++) {
      if ((k & 255) === 0) await tick()
      const x = MAP.x0 + 200 + rnd() * 11600, z = MAP.z0 + 600 + rnd() * 10800
      const r = Math.hypot(x, z)
      if (r < 1100 || r > 6200 || !isLand(x, z)) continue
      const asia = x > 1250 && z < 2600
      const dens = (asia ? 1.0 : 0.5) * (0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(x * 0.0023 + Math.sin(z * 0.0017) * 2) * Math.cos(z * 0.0029), 1.5))
      if (rnd() > dens) continue
      const roll = rnd()
      const c: [number, number, number] = roll < 0.42 ? SODIUM : roll < 0.78 ? WARM : LED
      const kk = 1.6 + rnd() * 2.2
      light(x, heightAt(x, z) + 3 + rnd() * 24, z, c, kk, 2.4 + rnd() * 1.5)
      glow.push([x, z])
      if (asia && shoreDist(x, z) < 70) reflect.push([x, z, 0.3])
      n++
    }
  }
  // Anadolu yamaçları: kıyıdan tepeye yoğunlaşan, araziyi izleyen ışık bandı (silüeti okutur)
  {
    let n = 0
    for (let k = 0; k < 60000 && n < 9000; k++) {
      if ((k & 255) === 0) await tick()
      const x = 1250 + rnd() * 3200, z = -3600 + rnd() * 5000
      if (!isLand(x, z) || x < 1250) continue
      const d = shoreDist(x, z)
      if (d < 20 || d > 2600) continue
      // kıyıya yakın ve sırt hattında yoğun; aralarda park/koru boşlukları
      const band = 0.55 + 0.45 * Math.exp(-d / 500)
      const patch = 0.5 + 0.5 * Math.sin(x * 0.006 + 1.3) * Math.sin(z * 0.0051 - 0.4)
      if (rnd() > band * (0.25 + 0.75 * patch)) continue
      const roll = rnd()
      const c: [number, number, number] = roll < 0.4 ? SODIUM : roll < 0.75 ? WARM : LED
      light(x, heightAt(x, z) + 2 + rnd() * 18, z, c, 1.8 + rnd() * 2.4, 2.0 + rnd() * 1.4)
      glow.push([x, z])
      n++
    }
  }
  await idle(); sliceT = performance.now()

  // Boğaziçi Köprüsü: kablo LED gerdanlığı + tabliye + kule tepesi uyarı ışıkları
  const bridgeLights: P2[] = []
  {
    const [A, B] = [BRIDGE_A, BRIDGE_B]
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
    const NECK: [number, number, number] = [0.62, 0.7, 1.0]
    for (const side of [-1, 1]) {
      for (let t = 0; t <= 1; t += 7 / L) {
        const [x, z] = P(t, side * 13)
        light(x, cableY(t), z, NECK, 5.5, 2.6)
        if (t > 0.04 && t < 0.96) {
          const [dx, dz] = P(t, side * 15)
          light(dx, deck + 1.5, dz, WARM, 3.2, 2.0)
          if (side > 0) bridgeLights.push([dx, dz])
        }
      }
      for (const t of [t1, t2]) {
        const [x, z] = P(t, side * 13)
        light(x, tower + 4, z, [1, 0.08, 0.04], 8, 3.0)
        const leg: P2[] = [[x - 4, z - 4], [x + 4, z - 4], [x + 4, z + 4], [x - 4, z + 4]]
        addPrism(leg, 0, tower, 2, 0, 0)
      }
    }
    addPrism([P(0, -14), P(1, -14), P(1, 14), P(0, 14)], deck - 3, deck, 2, 0, 0)
  }
  // Kız Kulesi
  {
    const [cx, cz] = centroid(OSM.coast[2])
    addPrism([[cx - 9, cz - 6], [cx + 9, cz - 6], [cx + 9, cz + 6], [cx - 9, cz + 6]], 0, 9, 1, 0, 0.3)
    addPrism([[cx - 3, cz - 3], [cx + 3, cz - 3], [cx + 3, cz + 3], [cx - 3, cz + 3]], 0, 24, 1, 0, 0.6)
    reflect.push([cx, cz, 1.6])
  }
  // vapurlar (yavaşça hareket eder): başlangıç, yön, hız, yol uzunluğu
  for (const [sx, sz, ex, ez, speed] of [
    [640, 300, 1950, 120, 6.5], [1180, -2600, 1300, 1200, 5], [1800, 1500, 1050, -1200, 7], [900, -900, 1700, -400, 4.5],
  ] as const) {
    const L = Math.hypot(ex - sx, ez - sz), dx = (ex - sx) / L, dz = (ez - sz) / L
    for (let i = 0; i < 12; i++) {
      const o = (i - 6) * 3
      light(sx + dx * o, 4 + (i % 3) * 1.6, sz + dz * o, i % 4 ? WARM : LED, 2.6, 0.9, [dx, dz, speed, L])
    }
  }
  await idle(); sliceT = performance.now()

  // ---------------------------------------------------- 5) MAP dokusu (aynı canvas üstüne)
  // R: kara 255, köprü 100 (yansıma ışını için engel, zemin/su için değil); G: uzak şehir ışıması; B: yansıma kaynakları
  mapCtx.globalCompositeOperation = 'source-over'
  mapCtx.strokeStyle = 'rgb(100,0,0)'
  mapCtx.lineWidth = Math.max(1.5, (26 / MAP.size) * MAP.res)
  {
    const [ax, ay] = toPx(...BRIDGE_A), [bx, by] = toPx(...BRIDGE_B)
    // kara üstüne taşan kısım tekrar kara olarak boyanır
    mapCtx.beginPath(); mapCtx.moveTo(ax, ay); mapCtx.lineTo(bx, by); mapCtx.stroke()
    mapCtx.fillStyle = '#f00'
    for (const poly of [EUROPE(), ASIA()]) { pathPoly(mapCtx, poly); mapCtx.fill() }
  }
  mapCtx.globalCompositeOperation = 'lighter'
  mapCtx.fillStyle = 'rgba(0,40,0,1)'
  for (const [x, z] of glow) {
    const [px, py] = toPx(x, z)
    mapCtx.fillRect(px - 0.5, py - 0.5, 1, 1)
  }
  for (const [x, z, k] of reflect) {
    const [px, py] = toPx(x, z)
    mapCtx.fillStyle = `rgba(0,0,${Math.round(Math.min(255, 140 * k))},1)`
    mapCtx.beginPath(); mapCtx.arc(px, py, 0.8, 0, Math.PI * 2); mapCtx.fill()
  }
  for (const [x, z] of bridgeLights) {
    const [px, py] = toPx(x, z)
    mapCtx.fillStyle = 'rgba(0,0,150,1)'
    mapCtx.fillRect(px - 0.6, py - 0.6, 1.2, 1.2)
  }
  for (const [x, z] of palaceFoot) {
    const [px, py] = toPx(x, z)
    mapCtx.fillStyle = 'rgba(0,0,100,1)'
    mapCtx.beginPath(); mapCtx.arc(px, py, 2.2, 0, Math.PI * 2); mapCtx.fill()
  }
  const mapImg = mapCtx.getImageData(0, 0, MAP.res, MAP.res)
  // A: yumuşak şehir ışıması (G + B'den küçült → bulanıklaştır → büyüt). Eskiden G'nin 5./6. mip'i
  // örnekleniyordu; 32-64² texel bilineer → suda ve zeminde iri dama tahtası blokları.
  await blurToAlpha(mapImg.data, MAP.res)
  const map = dataTex(new Uint8Array(mapImg.data.buffer), MAP.res)
  await idle(); sliceT = performance.now()

  // ---------------------------------------------------- 6) NEAR dokusu: OSM yollarından ince ışık hatları
  // R: sodyum (sıcak) yol ışığı, G: LED (soğuk) ana arter ışığı, B: bina dibi / saray önü ışıması, A: asfalt maskesi
  const nCtx = makeCanvas(NEAR.res)
  nCtx.fillStyle = '#000'
  nCtx.fillRect(0, 0, NEAR.res, NEAR.res)
  nCtx.globalCompositeOperation = 'lighter'
  nCtx.lineCap = 'round'
  nCtx.lineJoin = 'round'
  const aCtx = makeCanvas(NEAR.res)
  aCtx.fillStyle = '#000'
  aCtx.fillRect(0, 0, NEAR.res, NEAR.res)
  aCtx.lineCap = 'round'
  aCtx.lineJoin = 'round'
  const pxm = NEAR.res / NEAR.size
  // sınıfa göre: genişlik (m), sıcak/soğuk yoğunluk, lamba aralığı (m)
  const CLS = [
    { w: 14, warm: 0, cool: 150, lamp: 34 },
    { w: 11, warm: 120, cool: 60, lamp: 30 },
    { w: 8, warm: 120, cool: 0, lamp: 28 },
    { w: 5.5, warm: 85, cool: 0, lamp: 26 },
    { w: 3.5, warm: 50, cool: 0, lamp: 22 },
  ]
  const stroke = (ctx: CanvasRenderingContext2D, p: P2[]) => {
    ctx.beginPath()
    p.forEach(([x, z], i) => {
      const [px, py] = toPx(x, z, NEAR)
      if (i) ctx.lineTo(px, py)
      else ctx.moveTo(px, py)
    })
  }
  // asfalt (A) + ince keskin ışık çekirdeği (geniş yayılma bandı kaldırıldı: uzaktan "ışık izi" gibi okunuyordu)
  for (const road of ROADS) {
    await tick()
    const c = CLS[road.t]
    stroke(aCtx, road.p)
    aCtx.lineWidth = Math.max(1, c.w * pxm)
    aCtx.strokeStyle = road.t <= 3 ? '#fff' : '#888'
    aCtx.stroke()
    stroke(nCtx, road.p)
    nCtx.lineWidth = Math.max(0.8, c.w * 0.16 * pxm)
    nCtx.strokeStyle = `rgba(${Math.round(c.warm * 0.32)},${Math.round(c.cool * 0.32)},0,1)`
    nCtx.stroke()
  }
  // ayrık lambalar: asfaltta küçük ışık havuzu + direk tepesinde keskin ışık noktası (yan yana sıralı, şerit değil)
  let side = 1
  for (const road of ROADS) {
    await tick()
    const c = CLS[road.t]
    const r = Math.max(1.5, c.w * 0.75 * pxm)
    const lc: [number, number, number] = c.cool > c.warm ? LED : SODIUM
    walk(road.p, c.lamp, c.w * 0.5 + 0.8, (x, z) => {
      if (inStadium(x * 0.9, z * 0.9)) return
      side = -side
      const [px, py] = toPx(x, z, NEAR)
      const g = nCtx.createRadialGradient(px, py, 0, px, py, r)
      g.addColorStop(0, `rgba(${Math.round(c.warm * 0.55)},${Math.round(c.cool * 0.55)},0,1)`)
      g.addColorStop(1, 'rgba(0,0,0,1)')
      nCtx.fillStyle = g
      nCtx.fillRect(px - r, py - r, r * 2, r * 2)
      if (side > 0 || road.t <= 1) light(x, heightAt(x, z) + (road.t <= 1 ? 9 : 6.5), z, lc, road.t <= 1 ? 2.4 : 1.7, 0.3)
    })
  }
  // saray önü ve stadyum meydanı: projektör ışığı zemine yayılır (binayı zemine oturtur)
  for (const [x, z] of palaceFoot) {
    const [px, py] = toPx(x, z, NEAR)
    const r = 55 * pxm
    const g = nCtx.createRadialGradient(px, py, 0, px, py, r)
    g.addColorStop(0, 'rgba(0,0,90,1)')
    g.addColorStop(1, 'rgba(0,0,0,1)')
    nCtx.fillStyle = g
    nCtx.fillRect(px - r, py - r, r * 2, r * 2)
  }
  const nImg = nCtx.getImageData(0, 0, NEAR.res, NEAR.res)
  const asphalt = aCtx.getImageData(0, 0, NEAR.res, NEAR.res).data
  for (let k = 3; k < nImg.data.length; k += 4) nImg.data[k] = asphalt[k - 3]
  const near = dataTex(new Uint8Array(nImg.data.buffer), NEAR.res)
  const onRoad = (x: number, z: number, pad = 0) => {
    for (const [ox, oz] of pad ? [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]] : [[0, 0]]) {
      const [px, py] = toPx(x + ox, z + oz, NEAR)
      const ix = Math.floor(px), iy = Math.floor(py)
      if (ix < 0 || iy < 0 || ix >= NEAR.res || iy >= NEAR.res) continue
      if (asphalt[(iy * NEAR.res + ix) * 4] > 30) return true
    }
    return false
  }
  await idle(); sliceT = performance.now()

  // ---------------------------------------------------- 6b) stadyum meydanı (plaza): açık gri taş + lamba havuzları
  // R: taş zemin maskesi, G: lamba ışık havuzu, B: cephe dibi ışık yıkaması
  const pCtx = makeCanvas(PLAZA.res)
  pCtx.fillStyle = '#000'
  pCtx.fillRect(0, 0, PLAZA.res, PLAZA.res)
  const ring = (d: number, n = 240): P2[] => {
    const out: P2[] = [], q = [0, 0, 0, 0]
    for (let i = 0; i < n; i++) { ringPoint((i / n) * Math.PI * 2, d, q); out.push([q[0], q[1]]) }
    return out
  }
  pCtx.fillStyle = 'rgb(255,0,0)'
  pathPoly(pCtx, ring(PLAZA_OUT), PLAZA); pCtx.fill()
  if (OSM.stadium.length >= 3) { pathPoly(pCtx, OSM.stadium, PLAZA); pCtx.fill() }
  // ana caddeler meydanı keser (asfalt görünür kalsın), yaya yolları meydanın parçası
  pCtx.globalCompositeOperation = 'destination-out'
  pCtx.lineCap = 'round'
  for (const road of ROADS) {
    if (road.t > 2) continue
    pCtx.beginPath()
    road.p.forEach(([x, z], i) => {
      const [px, py] = toPx(x, z, PLAZA)
      if (i) pCtx.lineTo(px, py)
      else pCtx.moveTo(px, py)
    })
    pCtx.lineWidth = (CLS[road.t].w + 3) * (PLAZA.res / PLAZA.size)
    pCtx.strokeStyle = '#000'
    pCtx.stroke()
  }
  pCtx.globalCompositeOperation = 'source-over'
  pCtx.fillStyle = '#000'
  pathPoly(pCtx, ring(PLAZA_IN), PLAZA); pCtx.fill()
  const plazaMask = pCtx.getImageData(0, 0, PLAZA.res, PLAZA.res).data
  const inPlaza = (x: number, z: number) => {
    const [px, py] = toPx(x, z, PLAZA)
    const ix = Math.floor(px), iy = Math.floor(py)
    if (ix < 0 || iy < 0 || ix >= PLAZA.res || iy >= PLAZA.res) return false
    return plazaMask[(iy * PLAZA.res + ix) * 4] > 60
  }
  // lambalar: cephe çevresinde iki halka + meydan içinde gevşek ızgara
  const plazaLamps: P2[] = []
  for (const [d, n] of [[PLAZA_IN + 13, 30], [PLAZA_OUT - 5, 36]] as const)
    for (const [x, z] of ring(d, n)) if (inPlaza(x, z)) plazaLamps.push([x, z])
  for (let x = -260; x <= 260; x += 26)
    for (let z = -200; z <= 200; z += 26) {
      if (!inPlaza(x, z)) continue
      if (plazaLamps.some(([a, b]) => Math.hypot(a - x, b - z) < 18)) continue
      plazaLamps.push([x, z])
    }
  pCtx.globalCompositeOperation = 'lighter'
  const ppm = PLAZA.res / PLAZA.size
  for (const [x, z] of plazaLamps) {
    const [px, py] = toPx(x, z, PLAZA)
    const r = 10 * ppm
    const g = pCtx.createRadialGradient(px, py, 0, px, py, r)
    g.addColorStop(0, 'rgba(0,220,0,1)')
    g.addColorStop(0.3, 'rgba(0,70,0,1)')
    g.addColorStop(1, 'rgba(0,0,0,1)')
    pCtx.fillStyle = g
    pCtx.fillRect(px - r, py - r, r * 2, r * 2)
    light(x, 7.5, z, [1.0, 0.8, 0.6], 2.6, 0.42)
  }
  // cephe dibi: aydınlatılmış pilastrların zemine vuran sıcak ışığı
  {
    const r0 = ring(PLAZA_IN - 0.5, 360), r1 = ring(PLAZA_IN + 14, 360)
    for (let i = 0; i < 360; i++) {
      const [ax, ay] = toPx(...r0[i], PLAZA), [bx, by] = toPx(...r1[i], PLAZA)
      const g = pCtx.createLinearGradient(ax, ay, bx, by)
      g.addColorStop(0, 'rgba(0,0,200,1)')
      g.addColorStop(1, 'rgba(0,0,0,1)')
      const [cx2, cy2] = toPx(...r0[(i + 1) % 360], PLAZA), [dx2, dy2] = toPx(...r1[(i + 1) % 360], PLAZA)
      pCtx.fillStyle = g
      pCtx.beginPath(); pCtx.moveTo(ax, ay); pCtx.lineTo(cx2, cy2); pCtx.lineTo(dx2, dy2); pCtx.lineTo(bx, by); pCtx.closePath(); pCtx.fill()
    }
  }
  const pImg = pCtx.getImageData(0, 0, PLAZA.res, PLAZA.res)
  for (let k = 0; k < pImg.data.length; k += 4) pImg.data[k + 3] = 255
  const plazaTex = dataTex(new Uint8Array(pImg.data.buffer), PLAZA.res)
  const plaza = new BufferGeometry()
  {
    const { x0, z0, size } = PLAZA, y = PLAZA_Y
    plaza.setAttribute('position', new BufferAttribute(new Float32Array([
      x0, y, z0, x0, y, z0 + size, x0 + size, y, z0 + size, x0 + size, y, z0,
    ]), 3))
    plaza.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3))
    plaza.setIndex([0, 1, 2, 0, 2, 3])
    plaza.computeBoundingSphere()
  }
  await idle(); sliceT = performance.now()

  // ---------------------------------------------------- 6c) ağaç kütleleri (Maçka parkı, Swissotel bahçesi, saray bahçesi, boş yamaçlar)
  // OSM'de bina/yol/meydan olmayan kara = yeşil alan varsayımı; park bölgelerinde yoğun kümeler
  const PARKS: [number, number, number, number][] = [
    // x, z, yarıçap, yoğunluk
    [-380, -300, 330, 1.0], // Maçka Demokrasi Parkı vadisi
    [-40, -215, 150, 0.95], // Swissotel bahçesi / Süleyman Seba yamacı
    [300, -170, 150, 0.7], // Dolmabahçe Sarayı bahçeleri
    [-250, 160, 200, 0.55], // Gümüşsuyu yamacı
  ]
  const tree: number[] = []
  {
    let n = 0
    for (let k = 0; k < 4000 && n < TREE_MAX; k++) {
      if ((k & 15) === 0) await tick()
      // küme merkezi
      const ang = rnd() * Math.PI * 2, rr = 115 + Math.pow(rnd(), 0.8) * 900
      const cx = Math.cos(ang) * rr * 1.1, cz = Math.sin(ang) * rr
      let park = 0
      for (const [px, pz, pr, pd] of PARKS) park = Math.max(park, pd * (1 - smooth(pr * 0.6, pr, Math.hypot(cx - px, cz - pz))))
      if (rnd() > 0.16 + park) continue
      const m = Math.round(4 + rnd() * (8 + park * 18))
      const spread = 10 + rnd() * (14 + park * 22)
      for (let t = 0; t < m && n < TREE_MAX; t++) {
        const x = cx + (rnd() - 0.5) * 2 * spread, z = cz + (rnd() - 0.5) * 2 * spread
        if (inStadium(x * 0.62, z * 0.62) || !isLand(x, z) || shoreDist(x, z) < 12) continue
        if (inBuilding(x, z) || inBuilding(x + 4, z) || inBuilding(x - 4, z) || inBuilding(x, z + 4) || inBuilding(x, z - 4)) continue
        if (onRoad(x, z, 3.5) || inPlaza(x, z)) continue
        const rad = 2.6 + rnd() * 3.4 + park * 1.2
        tree.push(x, heightAt(x, z) + rad * (0.9 + rnd() * 0.5), z, rad, 0.75 + rnd() * 0.45, rnd())
        n++
      }
    }
  }
  const trees = new InstancedBufferGeometry()
  {
    const ico = new IcosahedronGeometry(1, 0)
    trees.setAttribute('position', ico.getAttribute('position'))
    trees.setAttribute('normal', ico.getAttribute('normal'))
    const data = new Float32Array(tree)
    const ib = new InstancedInterleavedBuffer(data, 6)
    trees.setAttribute('aTree', new InterleavedBufferAttribute(ib, 4, 0))
    trees.setAttribute('aTree2', new InterleavedBufferAttribute(ib, 2, 4))
    trees.instanceCount = tree.length / 6
    trees.boundingSphere = new Sphere(new Vector3(0, 0, 0), 1400)
    ico.dispose()
  }
  await idle(); sliceT = performance.now()

  // ---------------------------------------------------- 7) geometriler
  const buildings = new BufferGeometry()
  buildings.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  buildings.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  buildings.setAttribute('aFace', new BufferAttribute(new Float32Array(face), 2))
  buildings.setAttribute('aInfo', new BufferAttribute(new Float32Array(info), 4))
  buildings.computeBoundingSphere()

  const lights = new BufferGeometry()
  lights.setAttribute('position', new BufferAttribute(new Float32Array(lp), 3))
  lights.setAttribute('color', new BufferAttribute(new Float32Array(lc), 3))
  lights.setAttribute('aSize', new BufferAttribute(new Float32Array(ls), 1))
  lights.setAttribute('aMove', new BufferAttribute(new Float32Array(lm), 4))
  lights.computeBoundingSphere()
  await idle(); sliceT = performance.now()

  const ground = await buildGround(isLand, heightAt)
  return { ground, buildings, lights, trees, plaza, map, near, plazaTex }
}

/** RGBA verisinin G (+0.5·B) kanalını 256²'ye küçültüp 3× kutu bulanıklığıyla (~gauss σ≈110 m) A kanalına yazar */
async function blurToAlpha(d: Uint8ClampedArray, res: number, small = 256, radius = 3) {
  const f = res / small
  let a = new Float32Array(small * small), b = new Float32Array(small * small)
  for (let j = 0; j < small; j++) {
    await tick()
    for (let i = 0; i < small; i++) {
      let sum = 0
      for (let y = 0; y < f; y += 2)
        for (let x = 0; x < f; x += 2) {
          const k = ((j * f + y) * res + i * f + x) * 4
          sum += d[k + 1] + 0.5 * d[k + 2]
        }
      a[j * small + i] = sum
    }
  }
  const win = radius * 2 + 1
  for (let pass = 0; pass < 6; pass++) {
    const hor = (pass & 1) === 0
    for (let l = 0; l < small; l++) {
      let acc = 0
      const at = (t: number) => {
        const c = Math.min(small - 1, Math.max(0, t))
        return hor ? a[l * small + c] : a[c * small + l]
      }
      for (let t = -radius; t <= radius; t++) acc += at(t)
      for (let t = 0; t < small; t++) {
        if (hor) b[l * small + t] = acc / win
        else b[t * small + l] = acc / win
        acc += at(t + radius + 1) - at(t - radius)
      }
    }
    ;[a, b] = [b, a]
  }
  let max = 1e-6
  for (const v of a) max = Math.max(max, v)
  for (let y = 0; y < res; y++) {
    if ((y & 31) === 0) await tick()
    const fy = Math.min(small - 1.001, Math.max(0, (y + 0.5) / f - 0.5))
    const j = Math.floor(fy), v = fy - j
    for (let x = 0; x < res; x++) {
      const fx = Math.min(small - 1.001, Math.max(0, (x + 0.5) / f - 0.5))
      const i = Math.floor(fx), u = fx - i
      const k = j * small + i
      const s = (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + small] * (1 - u) + a[k + small + 1] * u) * v
      d[(y * res + x) * 4 + 3] = Math.round(255 * Math.pow(s / max, 0.7))
    }
  }
}

function dataTex(data: Uint8Array, res: number) {
  const t = new DataTexture(data, res, res, RGBAFormat)
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.generateMipmaps = true
  t.flipY = false
  t.needsUpdate = true
  return t
}

/** zemin ızgarası: arazi yüksekliği gömülü; merkezde (stadyum çevresi) daha sık */
async function buildGround(isLand: (x: number, z: number) => boolean, heightAt: (x: number, z: number) => number, seg = 300) {
  const g = new BufferGeometry()
  const n = seg + 1
  const p = new Float32Array(n * n * 3)
  const idx = new Uint32Array(seg * seg * 6)
  // eksen başına yoğunluk: merkez çevresinde ~2.2x sık (monoton warp, uçlar sabit)
  const f = (s: number) => s * (0.45 + 0.55 * s * s)
  const cx = -MAP.x0 / MAP.size, cz = -MAP.z0 / MAP.size
  const axis = (c: number) => {
    const out = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const s = (i / seg) * 2 - 1
      out[i] = s < 0 ? c + c * f(s) : c + (1 - c) * f(s)
    }
    return out
  }
  const ax = axis(cx), az = axis(cz)
  for (let j = 0; j < n; j++) {
    if ((j & 15) === 0) await tick()
    for (let i = 0; i < n; i++) {
      const x = MAP.x0 + ax[i] * MAP.size, z = MAP.z0 + az[j] * MAP.size
      const k = (j * n + i) * 3
      p[k] = x; p[k + 1] = isLand(x, z) ? heightAt(x, z) - 0.15 : 0.6; p[k + 2] = z
    }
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

// ---------------------------------------------------------------- dışa açılan
let pending: Promise<WorldAssets> | null = null
let users = 0
let releaseTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Tek seferlik (StrictMode çift mount'ta tekrar üretmez), boşta aşamalı üretim.
 * Hata: console.warn + 1 kez yeniden dene; yine başarısızsa önbellek sıfırlanır ve Promise reddedilir
 * (World sade çevreye düşer; sonraki mount yeniden dener).
 */
export function loadWorld(): Promise<WorldAssets> {
  if (!pending) {
    const run = () => idle().then(generate)
    const p: Promise<WorldAssets> = run().catch((e: unknown) => {
      console.warn('[world] çevre üretimi başarısız, 1 kez yeniden deneniyor', e)
      return run()
    })
    p.catch((e: unknown) => {
      console.warn('[world] çevre üretilemedi; sade çevre kullanılıyor', e)
      if (pending === p) pending = null
    })
    pending = p
  }
  return pending
}

/** World mount: önbelleği kullanmaya başla (sahiplik sayacı) */
export function acquireWorld(): Promise<WorldAssets> {
  users++
  if (releaseTimer !== undefined) { clearTimeout(releaseTimer); releaseTimer = undefined }
  return loadWorld()
}

/**
 * World unmount: son tüketici ayrılınca GPU kaynakları (2×2048² DataTexture, geometriler) bırakılır.
 * Kısa gecikme: StrictMode / HMR'de hemen yeniden mount olursa üretim tekrarlanmaz.
 */
export function releaseWorld() {
  users = Math.max(0, users - 1)
  if (users > 0 || releaseTimer !== undefined) return
  releaseTimer = setTimeout(() => {
    releaseTimer = undefined
    if (users > 0 || !pending) return
    const p = pending
    pending = null
    p.then((w) => {
      for (const g of [w.ground, w.buildings, w.lights, w.trees, w.plaza]) g.dispose()
      for (const t of [w.map, w.near, w.plazaTex]) t.dispose()
    }).catch(() => {})
  }, 500)
}
