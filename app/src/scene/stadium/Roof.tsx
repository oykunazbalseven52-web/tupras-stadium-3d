import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, CanvasTexture, Color, DoubleSide, MeshBasicMaterial, SRGBColorSpace } from 'three'
import { getBlock } from '../../data/blocks'
import { useStore } from '../../store'
import { GB, beam, evenThetas, lin, orientedBox, rp, sweep, type RGB, type V3 } from './build'
import { FACADE, ROOF, arcTable, phaseToTheta, roofOuterY, roofPlan, roofYt, thetaAtLength } from './layout'
import { emissiveVC, litVC, litVCFill, membraneMaterial } from './materials'
import { noRaycast } from './Bowl'

const STEEL_DARK = lin('#2a2d31')
const STEEL_LIGHT = lin('#d9d6cc')
const LED: RGB = [2.2, 2.4, 2.7]
const FLOOD: RGB = [9, 9.2, 10]
const TAU = Math.PI * 2
const RING_SEGS = 520

const _pl = [0, 0]
/** Membran taban yüzeyi noktası (θ, t) + dikey ofset */
function mp(theta: number, t: number, dy = 0): V3 {
  roofPlan(theta, t, _pl)
  return [_pl[0], roofYt(theta, t) + dy, _pl[1]]
}

/** Çatı yüzeyini izleyen çevresel şerit (t sabit): y0..y1 dikey ofsetler, isteğe bağlı plan kayması dt */
function ringStrip(gb: GB, t: number, y0: number, y1: number, col: RGB, t1 = t, segs = RING_SEGS) {
  const base = gb.count
  for (let j = 0; j <= segs; j++) {
    const th = (j / segs) * TAU
    const a = mp(th, t, y0)
    const b = mp(th, t1, y1)
    gb.v(a[0], a[1], a[2], col, j / segs, 0)
    gb.v(b[0], b[1], b[2], col, j / segs, 1)
  }
  for (let j = 0; j < segs; j++) {
    const k = base + j * 2
    gb.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
  }
}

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

  // iç kenar: bakım yolu / çekme halkası kutusu (açık krem çelik) + LED bantları
  ringStrip(inner, 1, -2.0, 0.3, STEEL_LIGHT)
  ringStrip(inner, 1, -2.0, -2.0, STEEL_LIGHT, 0.955)
  ringStrip(inner, 0.955, -2.0, 0.0, STEEL_LIGHT)
  ringStrip(emis, 1.004, -1.95, -1.5, LED)
  ringStrip(emis, 1.004, 0.32, 0.32, LED, 0.985)

  // 82 kolon + 82 radyal kafes kiriş (üst/alt başlık + diyagonaller)
  const { thetas } = evenThetas(o, ROOF.columns, 0)
  const NS = 8
  for (const th of thetas) {
    const Y = roofOuterY(th)
    beam(steel, rp(th, FACADE.pillarD + 0.4, FACADE.beamTop), rp(th, o, Y - hh), 0.42, 0.42, STEEL_DARK)
    let pTop = mp(th, 0.02, -0.45)
    let pBot = mp(th, 0.02, -2.9)
    for (let k = 1; k <= NS; k++) {
      const t = 0.02 + (0.955 - 0.02) * (k / NS)
      const depth = 2.9 - 1.4 * (k / NS)
      const nTop = mp(th, t, -0.45)
      const nBot = mp(th, t, -depth)
      beam(inner, pTop, nTop, 0.3, 0.5, STEEL_LIGHT)
      beam(inner, pBot, nBot, 0.16, 0.16, STEEL_LIGHT)
      beam(inner, k % 2 ? pTop : pBot, k % 2 ? nBot : nTop, 0.1, 0.1, STEEL_LIGHT)
      pTop = nTop
      pBot = nBot
    }
  }
  // çevresel aşıklar (enine dikiş hatlarında)
  for (const t of [0.25, 0.5, 0.75]) ringStrip(inner, t, -0.85, -0.3, STEEL_LIGHT)

  // projektörler: iç kenar altında, sahaya dönük
  const NF = 150
  for (let i = 0; i < NF; i++) {
    const th = ((i + 0.5) / NF) * TAU
    const p = mp(th, 0.985, -2.4)
    const l = Math.hypot(p[0], p[2]) || 1
    orientedBox(emis, p[0], p[1], p[2], -p[0] / l, -p[2] / l, 0.8, 0.42, 0.5, FLOOD)
  }

  // membran: 82 radyal şerit × 4 yastık (PTFE). uv = (s, t); aTheta = θ
  const mem = new GB()
  const SU = 8
  const SV = 48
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
        roofPlan(tA, t, _pl)
        const ax = _pl[0]
        const az = _pl[1]
        roofPlan(tB, t, _pl)
        const w = Math.hypot(_pl[0] - ax, _pl[1] - az)
        const cush = 0.42 + 0.58 * Math.pow(Math.sin(Math.PI * ((t * 4) % 1)), 0.55)
        const ends = Math.min(1, t / 0.03) * Math.min(1, (1 - t) / 0.03)
        const bulge = 0.12 * w * Math.pow(Math.sin(Math.PI * s), 0.75) * cush * ends
        const p = mp(th, t, bulge)
        mem.v(p[0], p[1], p[2], [1, 1, 1], s, t, th)
      }
    }
    for (let a = 0; a < SU; a++)
      for (let b = 0; b < SV; b++) {
        const p0 = base + a * (SV + 1) + b
        const p1 = p0 + SV + 1
        mem.idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1)
      }
  }
  const memG = mem.build(true, 'aTheta')
  memG.deleteAttribute('color')
  // yukarı bakan yüz ön yüz olsun
  const nrm = memG.getAttribute('normal')
  let sum = 0
  for (let i = 0; i < nrm.count; i += 97) sum += nrm.getY(i)
  if (sum < 0) {
    const ix = memG.getIndex()! as BufferAttribute
    for (let i = 0; i < ix.count; i += 3) {
      const t = ix.getX(i + 1)
      ix.setX(i + 1, ix.getX(i + 2))
      ix.setX(i + 2, t)
    }
    memG.computeVertexNormals()
  }
  return { steel: steel.build(), inner: inner.build(), emis: emis.build(false), membrane: memG }
}

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** Çatı kenarındaki ışıklı isim (canvas dokusu, çalışma zamanında üretilir) */
function buildName() {
  const W = 2048
  const H = 192
  const tex = canvasTex(W, H, (ctx) => {
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '700 150px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'
    const txt = 'TÜPRAŞ STADYUMU'
    const tw = ctx.measureText(txt).width
    if (tw > W * 0.96) ctx.font = `700 ${Math.floor((150 * W * 0.96) / tw)}px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif`
    ctx.fillText(txt, W / 2, H / 2 + 6)
  })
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

/** İki kale arkasında, çatı iç kenarından asılı skor ekranı (emissive) */
function buildScoreboards(steel: GB) {
  const tex = canvasTex(1024, 448, (ctx) => {
    ctx.fillStyle = '#030304'
    ctx.fillRect(0, 0, 1024, 448)
    ctx.fillStyle = '#0d0e10'
    ctx.fillRect(0, 0, 1024, 96)
    ctx.fillStyle = '#d9dade'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '700 54px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'
    ctx.fillText('TÜPRAŞ STADYUMU', 512, 50)
    ctx.fillStyle = '#ffffff'
    ctx.font = '800 170px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'
    ctx.fillText('BJK  0 - 0  FB', 512, 236)
    ctx.fillStyle = '#b8bac0'
    ctx.font = '600 64px "JetBrains Mono", monospace'
    ctx.fillText("00:00", 512, 378)
    ctx.fillStyle = '#c8102e'
    ctx.fillRect(0, 440, 1024, 8)
  })
  const gb = new GB()
  const W = 16
  const H = 7
  for (const th of [0, Math.PI]) {
    const c = mp(th, 0.9, -3.2 - H / 2)
    const l = Math.hypot(c[0], c[2])
    const fx = -c[0] / l
    const fz = -c[2] / l // sahaya dönük
    const rx = fz
    const rz = -fx
    const cx = c[0] + fx * 0.32
    const cz = c[2] + fz * 0.32
    const base = gb.count
    gb.v(cx - rx * W / 2, c[1] - H / 2, cz - rz * W / 2, [1, 1, 1], 0, 0)
    gb.v(cx + rx * W / 2, c[1] - H / 2, cz + rz * W / 2, [1, 1, 1], 1, 0)
    gb.v(cx + rx * W / 2, c[1] + H / 2, cz + rz * W / 2, [1, 1, 1], 1, 1)
    gb.v(cx - rx * W / 2, c[1] + H / 2, cz - rz * W / 2, [1, 1, 1], 0, 1)
    gb.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    // kasa + askı
    orientedBox(steel, c[0], c[1] - H / 2 - 0.3, c[2], fx, fz, W + 0.6, H + 0.6, 0.6, STEEL_DARK)
    for (const sgn of [-1, 1]) {
      const ax = c[0] + rx * sgn * W * 0.35
      const az = c[2] + rz * sgn * W * 0.35
      beam(steel, [ax, c[1] + H / 2 + 0.3, az], [ax, roofYt(th, 0.9) - 0.4, az], 0.12, 0.12, STEEL_DARK)
    }
  }
  const mat = new MeshBasicMaterial({ map: tex, toneMapped: false, color: new Color(1.5, 1.5, 1.55) })
  return { geo: gb.build(false), mat }
}

export function Roof() {
  const r = useMemo(() => {
    const g = buildRoof()
    const scoreSteel = new GB()
    const score = buildScoreboards(scoreSteel)
    const membrane = membraneMaterial()
    const inner = litVCFill(0.38)
    inner.transparent = true
    const emis = emissiveVC()
    emis.transparent = true
    return { ...g, membrane: g.membrane, mMem: membrane, mInner: inner, mSteel: litVC(0.55, 0.4), mEmis: emis, name: buildName(), score, scoreSteel: scoreSteel.build() }
  }, [])
  useEffect(
    () => () => {
      r.name.mat.map?.dispose()
      r.score.mat.map?.dispose()
    },
    [r],
  )

  useFrame((state, dt) => {
    const st = useStore.getState()
    const ph = st.phase
    const k = 1 - Math.exp(-dt * 4)
    const u = r.mMem.userData.u
    // faz hedefleri: seatmap/blok → tamamen gizli (alt yüz dahil); overview → x-ray; diğer → opak
    let opT = ph === 'seatmap' || ph === 'block' || (ph === 'seat' && st.transitioning) ? 0 : 1
    // seatmap → overview dönüşünde kamera çatı kotunu geçene kadar gizli kalsın (clipping yok)
    if (ph === 'overview' && st.transitioning) opT *= Math.min(1, Math.max(0, (state.camera.position.y - 40) / 14))
    const xrT = ph === 'overview' ? 1 : 0
    const hb = ph === 'overview' && st.hoveredBlockId ? getBlock(st.hoveredBlockId) : undefined
    if (hb) {
      if (u.uHoverAmt.value < 0.02 || u.uHover0.value !== hb.angleStart) {
        u.uHover0.value = hb.angleStart
        u.uHoverSpan.value = hb.angleEnd - hb.angleStart
      }
    }
    const step = (v: number, t: number, kk = k) => {
      const n = v + (t - v) * kk
      return Math.abs(n - t) < 0.002 ? t : n
    }
    u.uOpacity.value = step(u.uOpacity.value, opT)
    u.uXray.value = step(u.uXray.value, xrT)
    u.uHoverAmt.value = step(u.uHoverAmt.value, hb ? 1 : 0, 1 - Math.exp(-dt * 10))
    const op = u.uOpacity.value
    const m = r.mMem
    m.opacity = op
    m.depthWrite = op > 0.98 && u.uXray.value < 0.02
    m.visible = op > 0.001
    const io = op * (1 - 0.82 * u.uXray.value)
    r.mInner.opacity = io
    r.mInner.depthWrite = io > 0.98
    r.mInner.visible = io > 0.001
    // overview'da (tepeden) projektör halkası parlamasın; koltuk görünümünde tam parlak (bloom)
    r.mEmis.color.setScalar(1 - 0.55 * u.uXray.value)
    r.mEmis.opacity = op
    r.mEmis.depthWrite = op > 0.98
    r.mEmis.visible = op > 0.001
    r.score.mat.visible = op > 0.5
  })

  return (
    <group>
      <mesh geometry={r.membrane} material={r.mMem} raycast={noRaycast} renderOrder={3} />
      <mesh geometry={r.inner} material={r.mInner} raycast={noRaycast} renderOrder={2} />
      <mesh geometry={r.steel} material={r.mSteel} raycast={noRaycast} />
      <mesh geometry={r.scoreSteel} material={r.mSteel} raycast={noRaycast} />
      <mesh geometry={r.score.geo} material={r.score.mat} raycast={noRaycast} />
      <mesh geometry={r.emis} material={r.mEmis} raycast={noRaycast} />
      <mesh geometry={r.name.geo} material={r.name.mat} raycast={noRaycast} renderOrder={4} />
    </group>
  )
}
