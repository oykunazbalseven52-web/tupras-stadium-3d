import { useEffect, useMemo } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, MeshBasicMaterial, Quaternion, SRGBColorSpace, Sprite, SpriteMaterial, Vector3, type Object3D, type PerspectiveCamera } from 'three'
import { BLOCKS, BLOCK_INDEX, getBlock } from '../../data/blocks'
import type { Tier } from '../../data/types'
import { useStore } from '../../store'
import { getBlockAnchor, getBlockAtAngle } from './api'
import { GB, rp } from './build'
import { FACADE, ROOF, TIERS, pointToRing, roofOuterY, roofPlan, roofY, roofYt, rowD, rowY } from './layout'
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

/** Blok kenar çizgileri (ön, arka, iki yan) — ekran-uzayı kalın çizgi (segment başına 4 köşe), aBlock ile shader'da filtrelenir */
function buildOutline() {
  const pos: number[] = []
  const pb: number[] = []
  const end: number[] = []
  const side: number[] = []
  const blk: number[] = []
  const idx: number[] = []
  const seg = (a: number[], b: number[], bi: number) => {
    const base = pos.length / 3
    for (const [e, sd] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
      pos.push(a[0], a[1], a[2])
      pb.push(b[0], b[1], b[2])
      end.push(e)
      side.push(sd)
      blk.push(bi)
    }
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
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
    for (const th of [a0, a1]) seg(rp(th, dF, yF), rp(th, dB, yB), bi)
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('aB', new BufferAttribute(new Float32Array(pb), 3))
  g.setAttribute('aEnd', new BufferAttribute(new Float32Array(end), 1))
  g.setAttribute('aSide', new BufferAttribute(new Float32Array(side), 1))
  g.setAttribute('aBlock', new BufferAttribute(new Float32Array(blk), 1))
  g.setIndex(idx)
  g.computeBoundingSphere()
  return g
}

/** Hover edilen bloğun üstünde 3B blok numarası: canvas dokulu sprite (siyah zemin, beyaz büyük rakam) */
function makeLabel() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 160
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 4
  // renk ≤0.85: bloom eşiğinin altında, net okunur
  const mat = new SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, color: new Color(0.85, 0.85, 0.85), opacity: 0 })
  const sprite = new Sprite(mat)
  sprite.center.set(0.5, 0)
  sprite.renderOrder = 20
  sprite.raycast = () => {}
  sprite.visible = false
  const draw = (id: string, sub: string) => {
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, 256, 160)
    // pim: alt orta üçgen
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.moveTo(112, 128)
    ctx.lineTo(144, 128)
    ctx.lineTo(128, 158)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.roundRect(4, 4, 248, 126, 14)
    ctx.fill()
    ctx.fillStyle = '#050506'
    ctx.beginPath()
    ctx.roundRect(10, 10, 236, 114, 10)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.font = '800 92px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'
    ctx.fillText(id, 128, 94)
    ctx.font = '600 20px "Inter Tight", Arial, sans-serif'
    ctx.fillStyle = '#bfc1c6'
    ctx.fillText(sub, 128, 116)
    tex.needsUpdate = true
  }
  return { sprite, mat, tex, draw }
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
  const r = useMemo(() => ({ overlay: buildOverlay(), outline: buildOutline(), proxy: buildProxy(), mat: outlineMaterial(), label: makeLabel() }), [])
  const hoverInside = useMemo(() => ({ v: false }), [])
  const phase = useStore((s) => s.phase)
  const active = phase === 'overview'

  useEffect(
    () => () => {
      r.label.tex.dispose()
      r.label.mat.dispose()
      r.outline.dispose()
    },
    [r],
  )

  const camMoved = useMemo(() => ({ p: new Vector3(), q: new Quaternion(), t: 0 }), [])
  useFrame((state, dt) => {
    const s = useStore.getState()
    const u = r.mat.uniforms
    u.uTime.value += dt
    u.uRes.value.set(state.size.width, state.size.height)
    u.uHover.value = s.phase === 'overview' && s.hoveredBlockId ? (BLOCK_INDEX.get(s.hoveredBlockId) ?? -1) : -1
    u.uSel.value = (s.phase === 'seatmap' || s.phase === 'block') && s.selectedBlockId ? (BLOCK_INDEX.get(s.selectedBlockId) ?? -1) : -1

    // blok etiketi
    const L = r.label
    const id = s.phase === 'overview' ? s.hoveredBlockId : null
    if (id && id !== L.sprite.userData.id) {
      const b = getBlock(id)
      if (b) {
        L.draw(b.id, `${b.standName.toLocaleUpperCase('tr-TR')} · ${b.tier === 'lower' ? 'ALT' : 'ÜST'}`)
        const a = getBlockAnchor(id)
        // uzak taraf: bloğun hemen üstü (derinlik testi yok)
        L.sprite.userData.farPos = a.center.clone().addScaledVector(a.outward, -5).setY(a.center.y + 7)
        // yakın taraf (blok çatı/üst kat altında görünmez): bloğun çatı dilimi üstü, saçağa yakın
        const mid = (b.angleStart + b.angleEnd) / 2
        const dN = ROOF.outerD - 5
        const q = rp(mid, dN, roofY(mid, dN) + 1.5)
        L.sprite.userData.nearPos = new Vector3(q[0], q[1], q[2])
        L.sprite.userData.out = a.outward.clone()
        L.sprite.userData.id = id
      }
    }
    const target = id ? 1 : 0
    L.mat.opacity += (target - L.mat.opacity) * (1 - Math.exp(-dt * 12))
    if (Math.abs(L.mat.opacity - target) < 0.01) L.mat.opacity = target
    L.sprite.visible = L.mat.opacity > 0
    // sabit ekran boyu (~44 px yükseklik): uzaklığa göre ölçek
    if (L.sprite.visible && L.sprite.userData.farPos) {
      const cam = state.camera as PerspectiveCamera
      // kameraya bakan (yakın) taraftaki bloklarda etiket çatı dilimine kayar — sürüklemede yumuşak
      const o = L.sprite.userData.out as Vector3
      const ch = Math.hypot(cam.position.x, cam.position.z) || 1
      const facing = (o.x * cam.position.x + o.z * cam.position.z) / ch
      const w = Math.min(1, Math.max(0, (facing - 0.05) / 0.4))
      L.sprite.position.lerpVectors(L.sprite.userData.farPos as Vector3, L.sprite.userData.nearPos as Vector3, w * w * (3 - 2 * w))
      const dist = cam.position.distanceTo(L.sprite.position)
      const hWorld = (2 * dist * Math.tan(((cam.fov || 40) * Math.PI) / 360) * 52) / Math.max(1, state.size.height)
      L.sprite.scale.set(hWorld * 1.6, hWorld, 1)
    }

    // Kamera (idle nefes / parallax / sürükleme) fare oynamadan da hareket eder → hover bayatlar ve tıklanan blok
    // hover'dan farklı çıkardı (106→107 kök nedeni). Overview'da kamera kıpırdadıysa son imleç konumuyla yeniden raycast.
    if (s.phase === 'overview' && !s.transitioning && hoverInside.v) {
      camMoved.t += dt
      const moved = camMoved.p.distanceToSquared(state.camera.position) > 1e-4 || 1 - Math.abs(camMoved.q.dot(state.camera.quaternion)) > 1e-7
      if (moved && camMoved.t > 0.08) {
        camMoved.t = 0
        camMoved.p.copy(state.camera.position)
        camMoved.q.copy(state.camera.quaternion)
        state.events.update?.()
      }
    }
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
    // sol tuş basılıyken kamera sürükleniyor: vurgu/etiket zıplamasın
    if (e.buttons & 1) {
      if (useStore.getState().hoveredBlockId) useStore.getState().hoverBlock(null)
      return
    }
    hoverInside.v = true
    const id = resolve(e)
    const st = useStore.getState()
    document.body.style.cursor = id ? 'pointer' : ''
    if (id !== st.hoveredBlockId) st.hoverBlock(id)
  }
  const onOut = () => {
    hoverInside.v = false
    document.body.style.cursor = ''
    useStore.getState().hoverBlock(null)
  }
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return
    e.stopPropagation()
    // tıklanan = ekranda vurgulanan/etiketlenen blok (hover ile aynı kaynak); hover yoksa aynı çözümleyici
    // dokunmatikte hover yok/eskimiş olabilir → olaydan çöz; farede ekranda vurgulanan blok, yoksa olaydan
    const touch = (e.nativeEvent as PointerEvent).pointerType === 'touch' || (e.nativeEvent as PointerEvent).pointerType === 'pen'
    const id = touch ? resolve(e) : (useStore.getState().hoveredBlockId ?? resolve(e))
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
      <mesh geometry={r.outline} material={r.mat} renderOrder={1} raycast={() => null} frustumCulled={false} />
      <primitive object={r.label.sprite} />
    </group>
  )
}
