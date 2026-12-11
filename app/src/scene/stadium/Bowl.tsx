import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { CanvasTexture, RepeatWrapping } from 'three'
import { BLOCKS } from '../../data/blocks'
import { GB, lin, orientedBox, rp, segsFor, sweep, type Profile, type RGB } from './build'
import { FACADE, LOCA, LOWER_ROWS, TIERS, arcTable, ringPoint, roofY, rowD, rowY, thetaAtLength } from './layout'
import { glassBandMaterial, litVC, locaMaterial, ribbonMaterial } from './materials'

const CONC = lin('#a9a9a5')
const CONC_DARK = lin('#6d6e6c')
const CONC_WALL = lin('#8c8c88')
const AISLE = lin('#d68a1e')
const PORTAL = lin('#141516')

const GLAZE: RGB = [0.05, 0.06, 0.08]

const L = TIERS.lower
const U = TIERS.upper
const LOWER_TOP = rowY(L, LOWER_ROWS) // son alt sıra basamak kotu
const LOCA_BACK = LOCA.glassD + 6

/** Tribün kesit profili (bir blok sütunu için): alt kat + loca tavanı + üst kat + arka */
function lowerProfile(): Profile {
  const p: Profile = [
    [0, 0],
    [0, 1.5],
    [0.25, 1.5],
    [0.25, 0.5],
    [L.d0, 0.5],
    [L.d0, L.y0],
  ]
  for (let r = 1; r <= LOWER_ROWS; r++) {
    const d = rowD(L, r) + L.depth
    const y = rowY(L, r)
    p.push([d, y])
    if (r < LOWER_ROWS) p.push([d, y + L.rise])
  }
  p.push([LOCA.glassD, LOWER_TOP])
  return p
}
function upperProfile(rows: number): Profile {
  // fasya ön yüzü emissive ayrı; burada parapet üstünden başlar
  const p: Profile = [
    [LOCA.fasciaD, U.y0 + 1.0],
    [U.d0, U.y0 + 1.0],
    [U.d0, U.y0],
  ]
  for (let r = 1; r <= rows; r++) {
    const d = rowD(U, r) + U.depth
    const y = rowY(U, r)
    p.push([d, y])
    if (r < rows) p.push([d, y + U.rise])
  }
  const dEnd = rowD(U, rows) + U.depth
  const yL = rowY(U, rows)
  p.push([dEnd + 1.4, yL], [dEnd + 1.4, yL + 1.1], [dEnd + 1.6, yL + 1.1])
  return p
}

export function buildBowl() {
  const conc = new GB()
  const glass = new GB()
  const n = BLOCKS.length / 2
  const lowP = lowerProfile()
  for (let k = 0; k < n; k++) {
    const lo = BLOCKS[k]
    const up = BLOCKS[n + k]
    const thA = lo.angleStart
    const thB = lo.angleEnd
    const rowsU = up.rows
    const segs = segsFor(thA, thB, 30, 2.5)
    // alt kat
    sweep(conc, thA, thB, segs, lowP, (i) => (i < 3 ? CONC_WALL : CONC))
    // loca arka duvarı + tavan
    sweep(conc, thA, thB, segs, [
      [LOCA_BACK, LOWER_TOP],
      [LOCA_BACK, LOCA.top],
      [LOCA.fasciaD, LOCA.top],
    ], CONC_DARK)
    // üst kat
    sweep(conc, thA, thB, segs, upperProfile(rowsU), CONC)
    // üst kat alt yüzü (soffit) ve teras
    const dEnd = rowD(U, rowsU) + U.depth + 1.6
    const yL = rowY(U, rowsU)
    sweep(conc, thA, thB, segs, [
      [LOCA_BACK, LOCA.top],
      [dEnd, yL - 0.9],
      [dEnd, yL + 1.1],
    ], CONC_DARK)
    const tCross = (FACADE.beamTop - LOCA.top) / (yL - 0.9 - LOCA.top)
    const dCross = LOCA_BACK + (dEnd - LOCA_BACK) * Math.min(1, Math.max(0, tCross))
    sweep(conc, thA, thB, segs, [
      [dCross, FACADE.beamTop],
      [FACADE.glassD, FACADE.beamTop],
    ], CONC_DARK)
    // arka cam bandı (üst sıra → çatı altı), dalgalı üst kenar
    sweep(glass, thA, thB, segs, (th) => [
      [dEnd, yL + 1.1],
      [dEnd, roofY(th, dEnd)],
    ], GLAZE)

    // blok sınırında merdiven (turuncu) — alt ve üst
    const o = [0, 0, 0, 0]
    ringPoint(thB, 0, o)
    const tx = -o[3]
    const tz = o[2]
    const aisle = (tier: typeof L, rows: number) => {
      for (let r = 1; r <= rows; r++) {
        const d0 = rowD(tier, r)
        const d1 = d0 + tier.depth
        const y = rowY(tier, r) + 0.012
        const a = rp(thB, d0, y)
        const b = rp(thB, d1, y)
        const hw = 0.62
        conc.quad(
          [a[0] - tx * hw, y, a[2] - tz * hw],
          [a[0] + tx * hw, y, a[2] + tz * hw],
          [b[0] + tx * hw, y, b[2] + tz * hw],
          [b[0] - tx * hw, y, b[2] - tz * hw],
          AISLE,
        )
        // ara basamak (sıra yarısında)
        const ym = y + tier.rise / 2
        const m0 = rp(thB, d0 + tier.depth / 2, ym)
        const m1 = rp(thB, d1, ym)
        conc.quad(
          [m0[0] - tx * hw, ym, m0[2] - tz * hw],
          [m0[0] + tx * hw, ym, m0[2] + tz * hw],
          [m1[0] + tx * hw, ym, m1[2] + tz * hw],
          [m1[0] - tx * hw, ym, m1[2] - tz * hw],
          AISLE,
        )
      }
    }
    aisle(L, LOWER_ROWS)
    aisle(U, rowsU)

    // vomitory portalları (blok sınırında)
    const vom = (tier: typeof L, r: number) => {
      const p = rp(thB, rowD(tier, r), rowY(tier, r))
      orientedBox(conc, p[0], p[1], p[2], -o[2], -o[3], 1.5, 2.2, 0.25, PORTAL)
      const q = rp(thB, rowD(tier, r) + 1.6, rowY(tier, r))
      orientedBox(conc, q[0], q[1] + 2.2, q[2], -o[2], -o[3], 1.9, 0.3, 3.4, CONC_WALL)
    }
    vom(L, 17)
    if (rowsU > 12) vom(U, 7)

    // komşu sütunla üst sıra farkı: yan kapak + yan cam
    const nb = BLOCKS[n + ((k + 1) % n)]
    if (nb.rows !== rowsU) {
      const tall = Math.max(nb.rows, rowsU)
      const short = Math.min(nb.rows, rowsU)
      const yBase = rowY(U, short) - 0.9
      for (let r = short + 1; r <= tall; r++) {
        const d0 = rowD(U, r)
        const d1 = d0 + U.depth
        const yt = rowY(U, r)
        conc.quad(rp(thB, d0, yBase), rp(thB, d1, yBase), rp(thB, d1, yt), rp(thB, d0, yt), CONC_DARK)
      }
      const dS = rowD(U, short) + U.depth + 1.6
      const dT = rowD(U, tall) + U.depth + 1.6
      const steps = Math.max(1, Math.ceil((dT - dS) / 0.8))
      for (let s = 0; s < steps; s++) {
        const da = dS + ((dT - dS) * s) / steps
        const db = dS + ((dT - dS) * (s + 1)) / steps
        const ya = Math.min(roofY(thB, da), rowY(U, short) + 1.1 + (da - dS) * 0.78)
        const yb = Math.min(roofY(thB, db), rowY(U, short) + 1.1 + (db - dS) * 0.78)
        glass.quad(rp(thB, da, ya), rp(thB, db, yb), rp(thB, db, roofY(thB, db)), rp(thB, da, roofY(thB, da)), GLAZE)
      }
    }
  }
  return { conc: conc.build(), glass: glass.build(false), ribbon: buildRibbon(), loca: buildLoca() }
}

/** Loca bandı (koyu fasya + camlı localar): tam halka, uv.x = yay (m, içeriden okunur), uv.y = alt kenardan yükseklik (m) */
export const LOCA_H = LOCA.top - LOWER_TOP
function buildLoca() {
  const gb = new GB()
  const d = LOCA.glassD
  const SEG = 900
  const tab = arcTable(0, Math.PI * 2, d, 1024)
  for (let j = 0; j <= SEG; j++) {
    const sArc = (tab.length * j) / SEG
    const th = thetaAtLength(tab, sArc)
    const a = rp(th, d, LOWER_TOP)
    const b = rp(th, d, LOCA.top)
    gb.v(a[0], a[1], a[2], [1, 1, 1], tab.length - sArc, 0)
    gb.v(b[0], b[1], b[2], [1, 1, 1], tab.length - sArc, LOCA_H)
  }
  for (let j = 0; j < SEG; j++) {
    const k = j * 2
    gb.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
  }
  return gb.build(false)
}

/** Katlar arası LED şerit: tam halka, uv.x = yay uzunluğu (m, içeriden okunur yönde), uv.y = 0..1 */
function buildRibbon() {
  const gb = new GB()
  const d = LOCA.fasciaD
  const SEG = 900
  const tab = arcTable(0, Math.PI * 2, d, 1024)
  const y0 = LOCA.top
  const y1 = U.y0 + 1.0
  for (let j = 0; j <= SEG; j++) {
    const sArc = (tab.length * j) / SEG
    const th = thetaAtLength(tab, sArc)
    const a = rp(th, d - 0.02, y0)
    const b = rp(th, d - 0.02, y1)
    gb.v(a[0], a[1], a[2], [1, 1, 1], tab.length - sArc, 0)
    gb.v(b[0], b[1], b[2], [1, 1, 1], tab.length - sArc, 1)
  }
  for (let j = 0; j < SEG; j++) {
    const k = j * 2
    gb.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
  }
  return gb.build(false)
}
export const RIBBON_H = TIERS.upper.y0 + 1.0 - LOCA.top

function ribbonTexture() {
  const W = 2048
  const H = 128
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#fff'
  ctx.textBaseline = 'middle'
  ctx.font = '800 104px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'
  const txt = 'BEŞİKTAŞ   •   TÜPRAŞ STADYUMU   •   BEŞİKTAŞ JK 1903   •   '
  const tw = ctx.measureText(txt).width
  ctx.setTransform(W / tw, 0, 0, 1, 0, 0)
  ctx.fillText(txt, 0, H / 2 + 6)
  const tex = new CanvasTexture(c)
  tex.wrapS = RepeatWrapping
  tex.anisotropy = 8
  return tex
}

export function Bowl() {
  const r = useMemo(() => {
    const g = buildBowl()
    const tex = ribbonTexture()
    // doku metre uzunluğu = bant yüksekliği (0.48·H) × en/boy (16)
    const mRibbon = ribbonMaterial(tex, 0.48 * RIBBON_H * 16)
    return { ...g, tex, mConc: litVC(0.88), mGlass: glassBandMaterial(), mRibbon, mLoca: locaMaterial(LOCA_H) }
  }, [])
  useEffect(() => () => r.tex.dispose(), [r])
  useFrame((_, dt) => {
    r.mRibbon.uniforms.uTime.value += dt
  })
  return (
    <group>
      <mesh geometry={r.conc} material={r.mConc} raycast={noRaycast} />
      <mesh geometry={r.glass} material={r.mGlass} raycast={noRaycast} />
      <mesh geometry={r.ribbon} material={r.mRibbon} raycast={noRaycast} />
      <mesh geometry={r.loca} material={r.mLoca} raycast={noRaycast} />
    </group>
  )
}
export const noRaycast = () => null
