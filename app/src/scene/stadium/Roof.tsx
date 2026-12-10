import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, MeshBasicMaterial, SRGBColorSpace, type Material } from 'three'
import { useStore } from '../../store'
import { GB, beam, evenThetas, lin, orientedBox, rp, sweep, type RGB } from './build'
import { FACADE, ROOF, arcTable, phaseToTheta, ringPoint, roofOuterY, roofY, thetaAtLength } from './layout'
import { emissiveVC, litVC, litVCFill, membraneTop, membraneUnder } from './materials'
import { noRaycast } from './Bowl'

const STEEL_DARK = lin('#2b2e32')
const STEEL_LIGHT = lin('#c4c5c1')
const LED: RGB = [2.2, 2.4, 2.7]
const FLOOD: RGB = [5.5, 5.6, 6.0]
const TAU = Math.PI * 2
const RING_SEGS = 520

function buildRoof() {
  const steel = new GB()
  const inner = new GB()
  const emis = new GB()
  const o = ROOF.outerD
  const hh = ROOF.ringH / 2
  // dış basınç halkası (koyu çelik), dalgalı
  sweep(steel, 0, TAU, RING_SEGS, (th) => {
    const Y = roofOuterY(th)
    return [
      [o - 0.9, Y - hh],
      [o + 0.9, Y - hh],
      [o + 0.9, Y + hh],
      [o - 0.9, Y + hh],
      [o - 0.9, Y - hh],
    ]
  }, STEEL_DARK)
  // dış halka üstünde ince ışık çizgisi
  sweep(emis, 0, TAU, RING_SEGS, (th) => {
    const Y = roofOuterY(th)
    return [
      [o + 0.93, Y + hh - 0.45],
      [o + 0.93, Y + hh - 0.2],
    ]
  }, LED)
  // iç kenar: bakım yolu / çekme halkası (açık gri çelik) + LED bantları
  const ci = ROOF.innerD
  sweep(inner, 0, TAU, RING_SEGS, (th) => {
    const Y = roofY(th, ci)
    return [
      [ci, Y - 1.9],
      [ci + 2.6, Y - 1.9],
      [ci + 2.6, Y + 0.25],
      [ci, Y + 0.25],
      [ci, Y - 1.9],
    ]
  }, STEEL_LIGHT)
  sweep(emis, 0, TAU, RING_SEGS, (th) => {
    const Y = roofY(th, ci)
    return [
      [ci - 0.03, Y - 1.85],
      [ci - 0.03, Y - 1.4],
    ]
  }, LED)
  sweep(emis, 0, TAU, RING_SEGS, (th) => {
    const Y = roofY(th, ci)
    return [
      [ci - 0.02, Y + 0.28],
      [ci + 0.6, Y + 0.28],
    ]
  }, LED)

  // 82 kolon + 82 radyal kiriş
  const { thetas } = evenThetas(o, ROOF.columns, 0)
  for (const th of thetas) {
    const Y = roofOuterY(th)
    beam(steel, rp(th, FACADE.pillarD + 0.4, FACADE.beamTop), rp(th, o, Y - hh), 0.55, 0.55, STEEL_DARK)
    beam(inner, rp(th, o - 0.9, Y - 0.55), rp(th, ci + 2.6, roofY(th, ci + 2.6) - 0.7), 0.35, 1.0, STEEL_LIGHT)
    // alt başlık (kafes hissi)
    beam(inner, rp(th, o - 1.2, Y - 2.2), rp(th, ci + 2.6, roofY(th, ci + 2.6) - 1.9), 0.18, 0.18, STEEL_LIGHT)
  }
  // ara çevresel aşıklar (3 halka)
  for (const t of [0.27, 0.52, 0.76]) {
    const d = o + (ci - o) * t
    sweep(inner, 0, TAU, RING_SEGS, (th) => {
      const Y = roofY(th, d)
      return [
        [d - 0.15, Y - 0.5],
        [d + 0.15, Y - 0.5],
      ]
    }, STEEL_LIGHT)
  }
  // projektörler: iç kenar altında
  const fl = evenThetas(ci + 1.3, 150, 0.5)
  const r4 = [0, 0, 0, 0]
  for (const th of fl.thetas) {
    ringPoint(th, ci + 1.3, r4)
    const Y = roofY(th, ci) - 2.35
    orientedBox(emis, r4[0], Y, r4[1], -r4[2], -r4[3], 0.8, 0.42, 0.5, FLOOD)
  }

  // membran: 82 bölme × 4 yastık (PTFE)
  const mem = new GB()
  const SU = 8
  const SV = 40
  for (let i = 0; i < thetas.length; i++) {
    const tA = thetas[i]
    let tB = thetas[(i + 1) % thetas.length]
    if (tB <= tA) tB += TAU
    const base = mem.count
    for (let a = 0; a <= SU; a++) {
      const s = a / SU
      const th = tA + (tB - tA) * s
      for (let b = 0; b <= SV; b++) {
        const t = b / SV
        const d = o + (ci - o) * t
        const bulge = 0.95 * Math.sin(Math.PI * s) * Math.pow(Math.abs(Math.sin(Math.PI * t * 4)), 0.6)
        const p = rp(th, d, roofY(th, d) + bulge)
        const k = (0.16 + 0.8 * Math.pow(t, 1.5)) * (0.72 + 0.28 * Math.sin(Math.PI * s) * Math.pow(Math.abs(Math.sin(Math.PI * t * 4)), 0.5))
        mem.v(p[0], p[1], p[2], [1.0 * k, 0.94 * k, 0.82 * k], s, t)
      }
    }
    for (let a = 0; a < SU; a++)
      for (let b = 0; b < SV; b++) {
        const p0 = base + a * (SV + 1) + b
        const p1 = p0 + SV + 1
        mem.idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1)
      }
  }
  const memG = mem.build(true)
  // yukarı bakan yüz ön yüz olsun
  const nrm = memG.getAttribute('normal')
  let sum = 0
  for (let i = 0; i < nrm.count; i += 97) sum += nrm.getY(i)
  if (sum < 0) {
    const ix = memG.getIndex()!
    for (let i = 0; i < ix.count; i += 3) {
      const t = ix.getX(i + 1)
      ix.setX(i + 1, ix.getX(i + 2))
      ix.setX(i + 2, t)
    }
    memG.computeVertexNormals()
  }
  // alt yüz: ayrı renk (sıcak, içe doğru parlak); üst yüz: sabit yönlü sahte ışıkla pişmiş yastık gölgesi
  const under = new BufferGeometry()
  under.setIndex(memG.getIndex())
  under.setAttribute('position', memG.getAttribute('position'))
  under.setAttribute('normal', memG.getAttribute('normal'))
  under.setAttribute('color', memG.getAttribute('color'))
  under.boundingSphere = memG.boundingSphere
  const n2 = memG.getAttribute('normal')
  const shade = new Float32Array(n2.count * 3)
  const lx = 0.35
  const ly = 0.88
  const lz = 0.32
  for (let i = 0; i < n2.count; i++) {
    const dd = Math.max(0, n2.getX(i) * lx + n2.getY(i) * ly + n2.getZ(i) * lz)
    const v = 0.35 + 0.75 * Math.pow(dd, 3)
    shade[i * 3] = v
    shade[i * 3 + 1] = v
    shade[i * 3 + 2] = v * 1.02
  }
  memG.setAttribute('color', new BufferAttribute(shade, 3))
  return { steel: steel.build(), inner: inner.build(), emis: emis.build(false), membrane: memG, membraneUnder: under }
}

/** Çatı kenarındaki ışıklı isim (canvas dokusu, çalışma zamanında üretilir) */
function buildName() {
  const W = 2048
  const H = 192
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '700 150px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'
  const txt = 'TÜPRAŞ STADYUMU'
  const tw = ctx.measureText(txt).width
  if (tw > W * 0.96) ctx.font = `700 ${Math.floor((150 * W * 0.96) / tw)}px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif`
  ctx.fillText(txt, W / 2, H / 2 + 6)
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 8
  const gb = new GB()
  const h = 4.6
  const len = (h * W) / H
  const d = ROOF.outerD + 0.97
  for (const ph of [0, 90, 180, 270]) {
    const tc = phaseToTheta((ph * Math.PI) / 180)
    const tab = arcTable(tc - 0.6, tc + 0.6, d, 128)
    const s0 = tab.length / 2 - len / 2
    const SEG = 48
    const base = gb.count
    for (let j = 0; j <= SEG; j++) {
      const th = thetaAtLength(tab, s0 + (len * j) / SEG)
      const Y = roofOuterY(th)
      const a = rp(th, d, Y - 1.45)
      const b = rp(th, d, Y - 1.45 + h)
      gb.v(a[0], a[1], a[2], [1, 1, 1], j / SEG, 0)
      gb.v(b[0], b[1], b[2], [1, 1, 1], j / SEG, 1)
    }
    for (let j = 0; j < SEG; j++) {
      const k = base + j * 2
      gb.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  }
  const mat = new MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, side: DoubleSide, depthWrite: false, color: new Color(2.4, 2.4, 2.5) })
  return { geo: gb.build(false), mat }
}

export function Roof() {
  const r = useMemo(() => {
    const g = buildRoof()
    const top = membraneTop()
    const under = membraneUnder()
    const inner = litVCFill(0.32)
    inner.transparent = true
    const emis = emissiveVC()
    emis.transparent = true
    return { ...g, top, under, mInner: inner, mSteel: litVC(0.55, 0.4), mEmis: emis, name: buildName() }
  }, [])
  useEffect(() => () => r.name.mat.map?.dispose(), [r])

  // seatmap/blok fazında çatı yarı saydamlaşır (tepeden görünüm için)
  const fading: Material[] = useMemo(() => [r.top, r.under, r.mInner, r.mEmis], [r])
  useFrame((_, dt) => {
    const ph = useStore.getState().phase
    const hide = ph === 'seatmap' || ph === 'block'
    const k = 1 - Math.exp(-dt * 4)
    for (let i = 0; i < fading.length; i++) {
      const m = fading[i]
      const target = hide ? (m === r.mEmis ? 0 : 0.04) : 1
      const op = m.opacity + (target - m.opacity) * k
      m.opacity = Math.abs(op - target) < 0.002 ? target : op
      m.depthWrite = m.opacity > 0.98
      m.visible = m.opacity > 0.001
    }
  })

  return (
    <group>
      <mesh geometry={r.membrane} material={r.top} raycast={noRaycast} />
      <mesh geometry={r.membraneUnder} material={r.under} raycast={noRaycast} />
      <mesh geometry={r.inner} material={r.mInner} raycast={noRaycast} />
      <mesh geometry={r.steel} material={r.mSteel} raycast={noRaycast} />
      <mesh geometry={r.emis} material={r.mEmis} raycast={noRaycast} />
      <mesh geometry={r.name.geo} material={r.name.mat} raycast={noRaycast} renderOrder={2} />
    </group>
  )
}
