import { useEffect, useMemo } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, DoubleSide, MeshBasicMaterial, type Object3D } from 'three'
import { BLOCKS, BLOCK_INDEX } from '../../data/blocks'
import type { Tier } from '../../data/types'
import { useStore } from '../../store'
import { getBlockAtAngle } from './api'
import { GB, rp } from './build'
import { FACADE, ROOF, TIERS, pointToRing, roofOuterY, roofPlan, roofYt, rowD, rowY } from './layout'
import { outlineMaterial } from './materials'

const COLS = 12
const LIFT = 0.95 // koltuk sırtlarının üstü

/** Her blok için koltukların üstünden geçen eğik yüzey: yalnız raycast hacmi (görünmez). */
function buildOverlay() {
  const gb = new GB()
  BLOCKS.forEach((b, bi) => {
    const t = TIERS[b.tier]
    const dF = rowD(t, 1) - 0.05
    const yF = rowY(t, 1) + LIFT
    const dB = rowD(t, b.rows) + t.depth
    const yB = rowY(t, b.rows) + LIFT + t.rise
    const base = gb.count
    for (let j = 0; j <= COLS; j++) {
      const u = j / COLS
      const th = b.angleStart + (b.angleEnd - b.angleStart) * u
      const f = rp(th, dF, yF)
      const k = rp(th, dB, yB)
      gb.v(f[0], f[1], f[2], [1, 1, 1], u, 0, bi)
      gb.v(k[0], k[1], k[2], [1, 1, 1], u, 1, bi)
    }
    for (let j = 0; j < COLS; j++) {
      const a = base + j * 2
      gb.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
  })
  return gb.build(false, 'aBlock')
}

/** Blok kenar çizgileri (ön, arka, iki yan) — LineSegments, aBlock ile shader'da filtrelenir */
function buildOutline() {
  const pos: number[] = []
  const blk: number[] = []
  const seg = (a: number[], b: number[], bi: number) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2])
    blk.push(bi, bi)
  }
  BLOCKS.forEach((b, bi) => {
    const t = TIERS[b.tier]
    const dF = rowD(t, 1) - 0.1
    const yF = rowY(t, 1) + LIFT - 0.2
    const dB = rowD(t, b.rows) + t.depth
    const yB = rowY(t, b.rows) + LIFT + t.rise * 0.5
    const inset = 0.0025
    const a0 = b.angleStart + inset
    const a1 = b.angleEnd - inset
    const N = 24
    for (let j = 0; j < N; j++) {
      const ta = a0 + ((a1 - a0) * j) / N
      const tb = a0 + ((a1 - a0) * (j + 1)) / N
      seg(rp(ta, dF, yF), rp(tb, dF, yF), bi)
      seg(rp(ta, dB, yB), rp(tb, dB, yB), bi)
    }
    for (const th of [a0, a1]) {
      // yan kenar: sıra basamaklarını izleyen eğik çizgi
      const R = 6
      for (let j = 0; j < R; j++) {
        const fa = j / R
        const fb = (j + 1) / R
        seg(rp(th, dF + (dB - dF) * fa, yF + (yB - yF) * fa), rp(th, dF + (dB - dF) * fb, yF + (yB - yF) * fb), bi)
      }
    }
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('aBlock', new BufferAttribute(new Float32Array(blk), 1))
  g.computeBoundingSphere()
  return g
}

/** Çatı yüzeyi + cephe duvarı: düşük poligonlu görünmez raycast vekili. aKind: 0 çatı, 1 cephe */
function buildProxy() {
  const gb = new GB()
  const S = 192
  const TAU = Math.PI * 2
  const pl = [0, 0]
  const strip = (pt: (th: number, k: number) => number[], kind: number) => {
    const base = gb.count
    for (let j = 0; j <= S; j++) {
      const th = (j / S) * TAU
      const a = pt(th, 0)
      const b = pt(th, 1)
      gb.v(a[0], a[1], a[2], [1, 1, 1], 0, 0, kind)
      gb.v(b[0], b[1], b[2], [1, 1, 1], 0, 0, kind)
    }
    for (let j = 0; j < S; j++) {
      const k = base + j * 2
      gb.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  }
  // çatı: 4 radyal halka
  for (let q = 0; q < 4; q++) {
    strip((th, k) => {
      const t = (q + k) / 4
      roofPlan(th, t, pl)
      return [pl[0], roofYt(th, t) + 0.5, pl[1]]
    }, 0)
  }
  // cephe: zemin → saçak → çatı halkası
  strip((th, k) => rp(th, FACADE.pillarD + 0.9, k ? FACADE.beamTop : 0), 1)
  strip((th, k) => rp(th, k ? ROOF.outerD + 0.9 : FACADE.pillarD + 0.9, k ? roofOuterY(th) + ROOF.ringH / 2 : FACADE.beamTop), 1)
  return gb.build(false, 'aKind')
}

const invisible = new MeshBasicMaterial({ visible: false, side: DoubleSide })
const _r = [0, 0]
const TAU = Math.PI * 2
const angDist = (a: number, b: number) => {
  const d = (((a - b) % TAU) + TAU) % TAU
  return Math.min(d, TAU - d)
}

export function BlockHover() {
  const r = useMemo(() => ({ overlay: buildOverlay(), outline: buildOutline(), proxy: buildProxy(), mat: outlineMaterial() }), [])
  const phase = useStore((s) => s.phase)
  const active = phase === 'overview'

  useFrame((_, dt) => {
    const s = useStore.getState()
    const u = r.mat.uniforms
    u.uTime.value += dt
    u.uHover.value = s.phase === 'overview' && s.hoveredBlockId ? (BLOCK_INDEX.get(s.hoveredBlockId) ?? -1) : -1
    u.uSel.value = (s.phase === 'seatmap' || s.phase === 'block') && s.selectedBlockId ? (BLOCK_INDEX.get(s.selectedBlockId) ?? -1) : -1
  })

  useEffect(() => {
    if (!active) document.body.style.cursor = ''
  }, [active])

  const refs = useMemo(() => ({ overlay: null as Object3D | null, proxy: null as Object3D | null }), [])
  const aBlock = r.overlay.getAttribute('aBlock')
  const aKind = r.proxy.getAttribute('aKind')

  /** Önce doğrudan blok yüzeyi; çatı/cephe önce vurulduysa x-ray altındaki blok (aynı açı) ya da açı+kat ile blok */
  const resolve = (e: ThreeEvent<PointerEvent | MouseEvent>): string | null => {
    let proxyTheta = -1
    let tier: Tier = 'upper'
    for (const h of e.intersections) {
      if (h.object === refs.overlay && h.face) {
        const b = BLOCKS[Math.round(aBlock.getX(h.face.a))]
        if (!b) continue
        if (proxyTheta < 0) return b.id
        if (angDist((b.angleStart + b.angleEnd) / 2, proxyTheta) < 0.4) return b.id
      } else if (h.object === refs.proxy && h.face && proxyTheta < 0) {
        pointToRing(h.point.x, h.point.z, _r)
        proxyTheta = _r[0]
        const kind = Math.round(aKind.getX(h.face.a))
        // çatıda: iç yarı (alt kat önü) → alt, dış yarı → üst; cephede: yüksekliğe göre
        tier = kind === 0 ? (_r[1] < TIERS.upper.d0 ? 'lower' : 'upper') : h.point.y > 13 ? 'upper' : 'lower'
      }
    }
    return proxyTheta >= 0 ? getBlockAtAngle(proxyTheta, tier) : null
  }
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    const id = resolve(e)
    const st = useStore.getState()
    document.body.style.cursor = id ? 'pointer' : ''
    if (id !== st.hoveredBlockId) st.hoverBlock(id)
  }
  const onOut = () => {
    document.body.style.cursor = ''
    useStore.getState().hoverBlock(null)
  }
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return
    e.stopPropagation()
    const id = resolve(e)
    if (!id) return
    document.body.style.cursor = ''
    useStore.getState().selectBlock(id)
  }

  return (
    <group>
      <group onPointerMove={active ? onMove : undefined} onPointerOut={active ? onOut : undefined} onClick={active ? onClick : undefined}>
        <mesh ref={(o) => void (refs.overlay = o)} geometry={r.overlay} material={invisible} />
        <mesh ref={(o) => void (refs.proxy = o)} geometry={r.proxy} material={invisible} />
      </group>
      <lineSegments geometry={r.outline} material={r.mat} renderOrder={1} raycast={() => null} />
    </group>
  )
}
