import { useEffect, useMemo } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { BoxGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PointLight, RingGeometry, type Material } from 'three'
import { getBlockAnchor } from './api'
import { GB, type RGB } from './build'
import { BLOCKS, BLOCK_INDEX, TOTAL_SEATS } from '../../data/blocks'
import { isSeatSold } from '../../data/seats'
import type { Block, SeatRef } from '../../data/types'
import { useStore } from '../../store'
import { isSeatReserved, useDb } from '../../db'
import { SEAT_D, TIERS, arcTable, rowD, seatFloor } from './layout'
import { ringMaterial, seatMaterial } from './materials'

// ---------- koltuk formu: oturak + geriye yatık sırt (yerel +z = sahaya bakış), 10 üçgen ----------
function seatGeometry() {
  const gb = new GB()
  const w = 0.2 // 0.40 m genişlik, 0.46 aralık → koltuklar arası görünür boşluk
  const top: RGB = [1, 1, 1]
  const edge: RGB = [0.55, 0.55, 0.55]
  const backF: RGB = [0.88, 0.88, 0.88]
  const backR: RGB = [0.5, 0.5, 0.5]
  const backT: RGB = [0.75, 0.75, 0.75]
  // oturak üstü ve ön kenarı
  gb.quad([-w, 0.44, 0.23], [w, 0.44, 0.23], [w, 0.44, -0.17], [-w, 0.44, -0.17], top)
  gb.quad([-w, 0.37, 0.23], [w, 0.37, 0.23], [w, 0.44, 0.23], [-w, 0.44, 0.23], edge)
  // sırt: ön, arka, üst
  gb.quad([-w, 0.44, -0.17], [w, 0.44, -0.17], [w, 0.86, -0.24], [-w, 0.86, -0.24], backF)
  gb.quad([w, 0.44, -0.215], [-w, 0.44, -0.215], [-w, 0.86, -0.285], [w, 0.86, -0.285], backR)
  gb.quad([-w, 0.86, -0.24], [w, 0.86, -0.24], [w, 0.86, -0.285], [-w, 0.86, -0.285], backT)
  const g = gb.build(true)
  g.deleteAttribute('uv')
  return g
}

/** Uzak LOD: yalnız oturak üstü + sırt önü (4 üçgen) — overview'da üçgen sayısı %60 azalır */
function seatGeometryLow() {
  const gb = new GB()
  const w = 0.2
  gb.quad([-w, 0.44, 0.23], [w, 0.44, 0.23], [w, 0.44, -0.17], [-w, 0.44, -0.17], [1, 1, 1])
  gb.quad([-w, 0.44, -0.17], [w, 0.44, -0.17], [w, 0.86, -0.24], [-w, 0.86, -0.24], [0.88, 0.88, 0.88])
  const g = gb.build(true)
  g.deleteAttribute('uv')
  return g
}

// ---------- mozaik (gerçek fotoğraflardaki gibi): alt kat beyaz ağırlıklı, üst kat siyah ağırlıklı,
// Kapalı'da alt katta "BEŞİKTAŞ JK", üst katta "TÜPRAŞ STADYUMU" koltuk yazısı ----------
const WHITE: [number, number, number] = [0.74, 0.74, 0.73]
const BLACK: [number, number, number] = [0.022, 0.022, 0.026]

function textMask(text: string, w: number, h: number) {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  let size = h * 0.95
  ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`
  const mw = ctx.measureText(text).width
  if (mw > w * 0.98) {
    size *= (w * 0.98) / mw
    ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`
  }
  ctx.fillText(text, w / 2, h / 2 + size * 0.05)
  const data = ctx.getImageData(0, 0, w, h).data
  return (u: number, v: number) => {
    if (u < 0 || u > 1 || v < 0 || v > 1) return false
    const x = Math.min(w - 1, Math.floor(u * w))
    const y = Math.min(h - 1, Math.floor((1 - v) * h))
    return data[(y * w + x) * 4] > 110
  }
}

const hash = (a: number, b: number, c: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453
  return s - Math.floor(s)
}

export interface SeatData {
  mesh: InstancedMesh
  low: InstancedMesh
  base: Float32Array
  blockOf: Uint16Array
  offsets: number[]
  sold: Uint8Array
  /** aktif maçta kullanıcının biletindeki koltuk */
  mine: Uint8Array
  matrices: Float32Array
  /** seatmap durum: 0 müsait, 1 dolu, +2 hover, +4 kullanıcının bileti */
  state: InstancedBufferAttribute
}

export function seatIndex(offsets: number[], ref: SeatRef) {
  const bi = BLOCK_INDEX.get(ref.blockId)
  if (bi === undefined) return -1
  const b = BLOCKS[bi]
  return offsets[bi] + (ref.row - 1) * b.seatsPerRow + (ref.seat - 1)
}

function buildSeats(): SeatData {
  const N = TOTAL_SEATS
  const matrices = new Float32Array(N * 16)
  const base = new Float32Array(N * 3)
  const blockOf = new Uint16Array(N)
  const sold = new Uint8Array(N)
  const offsets: number[] = []
  const kapLower = BLOCKS.filter((b) => b.stand === 'kapali' && b.tier === 'lower')
  const kapUpper = BLOCKS.filter((b) => b.stand === 'kapali' && b.tier === 'upper')
  const maskL = textMask('BEŞİKTAŞ JK', 640, 64)
  const maskU = textMask('TÜPRAŞ STADYUMU', 760, 64)
  const f = [0, 0, 0, 0, 0]
  let i = 0
  BLOCKS.forEach((b: Block, bi) => {
    offsets.push(i)
    const tier = TIERS[b.tier]
    const kList = b.tier === 'lower' ? kapLower : kapUpper
    const kIdx = b.stand === 'kapali' ? kList.indexOf(b) : -1
    for (let r = 1; r <= b.rows; r++) {
      const tab = arcTable(b.angleStart, b.angleEnd, rowD(tier, r) + SEAT_D)
      const v = (r - 1) / Math.max(1, b.rows - 1)
      for (let s = 1; s <= b.seatsPerRow; s++, i++) {
        seatFloor(b.tier, b.angleStart, b.angleEnd, b.seatsPerRow, r, s, f, tab)
        const fx = f[3]
        const fz = f[4]
        const o = i * 16
        matrices[o] = fz
        matrices[o + 2] = -fx
        matrices[o + 5] = 1
        matrices[o + 8] = fx
        matrices[o + 10] = fz
        matrices[o + 12] = f[0]
        matrices[o + 13] = f[1]
        matrices[o + 14] = f[2]
        matrices[o + 15] = 1
        blockOf[i] = bi
        sold[i] = isSeatSold({ blockId: b.id, row: r, seat: s }) ? 1 : 0
        // desen
        const h = hash(bi, r, s)
        let white: boolean
        if (b.tier === 'lower') white = h > 0.03 + 0.34 * v * v
        else white = h < 0.16 + 0.2 * (1 - v)
        if (kIdx >= 0) {
          const u = 1 - (kIdx + (s - 0.5) / b.seatsPerRow) / kList.length
          const m = b.tier === 'lower' ? maskL : maskU
          const r0 = 5
          const r1 = b.tier === 'lower' ? 17 : 16
          const tv = (r - r0) / (r1 - r0)
          const lu = (u - 0.08) / 0.84
          // yazı bandında rastgele benek yok: zemin düz (alt beyaz / üst siyah), harfler ters renk
          if (m && tv > -0.12 && tv < 1.12 && lu > -0.02 && lu < 1.02) white = b.tier === 'lower'
          if (m && m(lu, tv)) white = b.tier !== 'lower'
        }
        const c = white ? WHITE : BLACK
        base[i * 3] = c[0]
        base[i * 3 + 1] = c[1]
        base[i * 3 + 2] = c[2]
      }
    }
  })
  // blok ortalama tonu (uzak LOD, moiré azaltma)
  const geo = seatGeometry()
  const avg = new Float32Array(N)
  for (let bi = 0; bi < BLOCKS.length; bi++) {
    const o = offsets[bi]
    const n = BLOCKS[bi].rows * BLOCKS[bi].seatsPerRow
    let sum = 0
    for (let k = 0; k < n; k++) sum += base[(o + k) * 3]
    avg.fill(sum / n, o, o + n)
  }
  const aAvg = new InstancedBufferAttribute(avg, 1)
  const blkF = new Float32Array(N)
  for (let k = 0; k < N; k++) blkF[k] = blockOf[k]
  const aBlk = new InstancedBufferAttribute(blkF, 1)
  const state = new InstancedBufferAttribute(new Float32Array(N), 1)
  for (let k = 0; k < N; k++) state.array[k] = sold[k]
  geo.setAttribute('aAvg', aAvg)
  geo.setAttribute('aBlk', aBlk)
  geo.setAttribute('aState', state)
  const mat = seatMaterial()
  const mesh = new InstancedMesh(geo, mat, N)
  ;(mesh.instanceMatrix.array as Float32Array).set(matrices)
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(base), 3)
  mesh.computeBoundingSphere()
  mesh.raycast = () => {}
  // uzak LOD: aynı matris/renk/öznitelik tamponları paylaşılır (tek yükleme), yalnız taban geometri farklı
  const lowGeo = seatGeometryLow()
  lowGeo.setAttribute('aAvg', aAvg)
  lowGeo.setAttribute('aBlk', aBlk)
  lowGeo.setAttribute('aState', state)
  const low = new InstancedMesh(lowGeo, mat, N)
  low.instanceMatrix = mesh.instanceMatrix
  low.instanceColor = mesh.instanceColor
  low.boundingSphere = mesh.boundingSphere
  low.raycast = () => {}
  low.visible = false
  const mine = new Uint8Array(N)
  return { mesh, low, base, blockOf, offsets, sold, mine, matrices, state }
}

// Seatmap paleti shader'da (materials.ts seatMaterial): aState 0 müsait, 1 dolu, 2 hover, 3 dolu+hover.
// Faz geçişinde uMapAmt 0↔1 (~0.5 sn) karışır → palet pop'u yok, 40k CPU renk yazımı yok.
const HOVER_SCALE = 1.15

const isMapPhase = (p: string) => p === 'seatmap' || p === 'block'

export function Seats() {
  const data = useMemo(buildSeats, [])
  const phase = useStore((s) => s.phase)
  const selectedBlockId = useStore((s) => s.selectedBlockId)
  const selIdx = selectedBlockId ? (BLOCK_INDEX.get(selectedBlockId) ?? -1) : -1

  // primitive R3F tarafından dispose edilmez: gerçek unmount'ta temizle (StrictMode'da tekrar mount olursa three tamponları yeniden yükler)
  useEffect(
    () => () => {
      data.mesh.geometry.dispose()
      data.low.geometry.dispose()
      ;(data.mesh.material as Material).dispose()
      data.mesh.dispose()
    },
    [data],
  )

  // durum yazıcı (yalnız tek koltuk / tek blok aralığı)
  const api = useMemo(() => {
    const stAttr = data.state
    const sarr = stAttr.array as Float32Array
    const mat = data.mesh.instanceMatrix
    const marr = mat.array as Float32Array
    const st = { phase: 'intro' as string, hover: -1 }
    const one = (i: number) => {
      if (i < 0) return
      sarr[i] = (data.sold[i] ? 1 : 0) + (i === st.hover ? 2 : 0) + (data.mine[i] ? 4 : 0)
      stAttr.addUpdateRange(i, 1)
      stAttr.needsUpdate = true
    }
    const block = (bi: number) => {
      const b = BLOCKS[bi]
      const o = data.offsets[bi]
      const n = b.rows * b.seatsPerRow
      for (let r = 1; r <= b.rows; r++)
        for (let q = 1; q <= b.seatsPerRow; q++) {
          const ref = { blockId: b.id, row: r, seat: q }
          const k = o + (r - 1) * b.seatsPerRow + q - 1
          data.mine[k] = isSeatReserved(ref) ? 1 : 0
          data.sold[k] = data.mine[k] || isSeatSold(ref) ? 1 : 0
        }
      for (let k = 0; k < n; k++) sarr[o + k] = (data.sold[o + k] ? 1 : 0) + (o + k === st.hover ? 2 : 0) + (data.mine[o + k] ? 4 : 0)
      stAttr.addUpdateRange(o, n)
      stAttr.needsUpdate = true
    }
    /** hover koltuğu hafif büyüt / eskisini geri al */
    const scale = (i: number, k: number) => {
      if (i < 0) return
      const o = i * 16
      for (let c = 0; c < 11; c++) marr[o + c] = data.matrices[o + c] * (c % 4 === 3 ? 1 : k)
      mat.addUpdateRange(o, 16)
      mat.needsUpdate = true
    }
    return { st, one, block, scale }
  }, [data])

  // faz / seçili blok: yalnız seçili bloğun doluluk durumu tazelenir; renk karışımı useFrame'de (uMapAmt)
  useEffect(() => {
    const st = api.st
    api.scale(st.hover, 1)
    const prev = st.hover
    st.hover = -1
    api.one(prev)
    st.phase = phase
    if (isMapPhase(phase) && selIdx >= 0) api.block(selIdx)
  }, [phase, selIdx, api])

  // bilet ekleme / iptal / koltuk değiştirme / maç değişimi: açık bloğun doluluğu anında tazelenir
  useEffect(
    () =>
      useDb.subscribe((d, p) => {
        if (d.reserved === p.reserved) return
        const s = useStore.getState()
        const bi = s.selectedBlockId ? (BLOCK_INDEX.get(s.selectedBlockId) ?? -1) : -1
        if (bi >= 0) api.block(bi)
      }),
    [api],
  )

  // koltuk hover (yalnız değişen iki koltuk). Overview blok hover'ı shader'da (uHB): CPU yazımı yok
  useEffect(
    () =>
      useStore.subscribe((s, p) => {
        if (s.hoveredSeat !== p.hoveredSeat) {
          const prev = api.st.hover
          api.st.hover = s.hoveredSeat ? seatIndex(data.offsets, s.hoveredSeat) : -1
          api.scale(prev, 1)
          api.one(prev)
          api.one(api.st.hover)
          if (api.st.hover >= 0 && !data.sold[api.st.hover] && isMapPhase(api.st.phase)) api.scale(api.st.hover, HOVER_SCALE)
        }
      }),
    [api, data],
  )

  // overview blok hover (shader) + uzak LOD seçimi (kamera uzaklığı, histerezisli)
  useFrame((state, dt) => {
    const s = useStore.getState()
    const u = (data.mesh.material as Material).userData.u
    const hb = s.phase === 'overview' && s.hoveredBlockId ? (BLOCK_INDEX.get(s.hoveredBlockId) ?? -1) : -1
    if (hb >= 0) {
      if (u.uHB.value !== hb) u.uHBAmt.value = Math.min(u.uHBAmt.value, 0.5)
      u.uHB.value = hb
    }
    // seatmap paleti karışımı: seçili blok uSel'de kalır, söndükten sonra -1
    const mapOn = isMapPhase(s.phase) && s.selectedBlockId ? (BLOCK_INDEX.get(s.selectedBlockId) ?? -1) : -1
    if (mapOn >= 0) u.uSel.value = mapOn
    const mt = mapOn >= 0 ? 1 : 0
    u.uMapAmt.value += (mt - u.uMapAmt.value) * (1 - Math.exp(-dt * 7))
    if (Math.abs(u.uMapAmt.value - mt) < 0.003) u.uMapAmt.value = mt
    if (u.uMapAmt.value === 0) u.uSel.value = -1
    const t = hb >= 0 ? 1 : 0
    u.uHBAmt.value += (t - u.uHBAmt.value) * (1 - Math.exp(-dt * 12))
    if (Math.abs(u.uHBAmt.value - t) < 0.003) u.uHBAmt.value = t
    if (u.uHBAmt.value === 0) u.uHB.value = -1
    // seatmap: çatı altındaki üst katta saha ışığı az → koltuk renginin bir kısmı kendinden ışıklı (eşik altı)
    const sb = isMapPhase(s.phase) && s.selectedBlockId ? BLOCKS[BLOCK_INDEX.get(s.selectedBlockId) ?? -1] : undefined
    const lift = sb ? (sb.tier === 'upper' ? 0.34 : 0.1) : 0
    u.uLift.value += (lift - u.uLift.value) * (1 - Math.exp(-dt * 4))
    const c = state.camera.position
    const dist = Math.hypot(c.x, c.y, c.z)
    const far = data.low.visible ? dist > 110 : dist > 130
    data.low.visible = far
    data.mesh.visible = !far
  })

  return (
    <group>
      <primitive object={data.mesh} />
      <primitive object={data.low} />
      <SeatRing data={data} />
      <SeatmapLight />
      {isMapPhase(phase) && selIdx >= 0 && <SeatPicker key={selIdx} data={data} blockIdx={selIdx} />}
    </group>
  )
}

// ---------- hover (sabit) / seçili (yanıp sönen) koltuk halkası ----------
const ringGeo = new RingGeometry(0.26, 0.33, 40).rotateX(-Math.PI / 2)
function SeatRing({ data }: { data: SeatData }) {
  const mesh = useMemo(() => {
    const m = new Mesh(ringGeo, ringMaterial())
    m.visible = false
    m.raycast = () => {}
    m.renderOrder = 5
    return m
  }, [])
  useEffect(() => () => (mesh.material as Material).dispose(), [mesh])
  useFrame((state) => {
    const s = useStore.getState()
    const ref = s.phase === 'seat' && s.transitioning ? s.selectedSeat : s.phase === 'seatmap' ? s.hoveredSeat : null
    const i = ref ? seatIndex(data.offsets, ref) : -1
    mesh.visible = i >= 0
    if (i < 0) return
    const o = i * 16
    mesh.position.set(data.matrices[o + 12], data.matrices[o + 13] + 0.92, data.matrices[o + 14])
    const mat = mesh.material as MeshBasicMaterial
    mat.opacity = s.phase === 'seat' ? 0.45 + 0.55 * Math.abs(Math.sin(state.clock.elapsedTime * 6)) : data.sold[i] ? 0.22 : 0.6
  })
  return <primitive object={mesh} />
}

// ---------- seatmap: seçili blok üstüne yumuşak dolgu ışığı (ışık sayısı sabit → shader yeniden derlenmez) ----------
function SeatmapLight() {
  const light = useMemo(() => {
    const l = new PointLight('#f2f4ff', 0, 0, 2)
    return l
  }, [])
  useFrame((_, dt) => {
    const s = useStore.getState()
    const on = isMapPhase(s.phase) && !!s.selectedBlockId
    if (on && s.selectedBlockId !== light.userData.block) {
      const a = getBlockAnchor(s.selectedBlockId!)
      // yüksek ve uzak: blok boyunca eşit, ön sıraları yakmayan yumuşak dolgu (ışığın görünür geometrisi yok)
      light.position.copy(a.center).addScaledVector(a.outward, -10)
      light.position.y += 42
      light.userData.block = s.selectedBlockId
    }
    const target = on ? 420 : 0
    light.intensity += (target - light.intensity) * (1 - Math.exp(-dt * 3))
    if (light.intensity < 0.01 && !on) light.intensity = 0
  })
  return <primitive object={light} />
}

// ---------- seçili bloğun koltukları için görünmez seçim hacmi ----------
// Kutu oturak kotunu (0.44) çok aşmamalı: daha yüksek kutu eğik bakışta ön sıranın kutusunun arkadaki koltuğu örtmesine yol açıyordu
const pickGeo = new BoxGeometry(0.46, 0.5, 0.8).translate(0, 0.25, 0)
const pickMat = new MeshBasicMaterial({ visible: false })
const _m = new Matrix4()

function SeatPicker({ data, blockIdx }: { data: SeatData; blockIdx: number }) {
  const b = BLOCKS[blockIdx]
  const count = b.rows * b.seatsPerRow
  const off = data.offsets[blockIdx]
  const mesh = useMemo(() => {
    const m = new InstancedMesh(pickGeo, pickMat, count)
    for (let k = 0; k < count; k++) {
      _m.fromArray(data.matrices, (off + k) * 16)
      m.setMatrixAt(k, _m)
    }
    m.computeBoundingSphere()
    return m
  }, [count, off, data])
  useEffect(() => () => mesh.dispose(), [mesh])

  const refOf = (k: number): SeatRef => ({ blockId: b.id, row: Math.floor(k / b.seatsPerRow) + 1, seat: (k % b.seatsPerRow) + 1 })
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    const k = e.instanceId
    if (k === undefined) return
    const st = useStore.getState()
    // dolu koltukta da hoverSeat (UI "Satılmış" kartı); imleç not-allowed
    document.body.style.cursor = data.sold[off + k] ? 'not-allowed' : 'pointer'
    const h = st.hoveredSeat
    const ref = refOf(k)
    if (!h || h.blockId !== ref.blockId || h.row !== ref.row || h.seat !== ref.seat) st.hoverSeat(ref)
  }
  const onOut = () => {
    document.body.style.cursor = ''
    useStore.getState().hoverSeat(null)
  }
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return
    e.stopPropagation()
    const k = e.instanceId
    if (k === undefined) return
    if (data.sold[off + k]) {
      useStore.getState().notify(data.mine[off + k] ? 'Bu koltuk zaten biletinizde' : 'Bu koltuk satılmış')
      return
    }
    document.body.style.cursor = ''
    useStore.getState().selectSeat(refOf(k))
  }
  useEffect(() => () => void (document.body.style.cursor = ''), [])
  return <primitive object={mesh} onPointerMove={onMove} onPointerOut={onOut} onClick={onClick} />
}
