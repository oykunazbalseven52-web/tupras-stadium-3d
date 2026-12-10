import { useEffect, useMemo } from 'react'
import type { ThreeEvent } from '@react-three/fiber'
import { BoxGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three'
import { GB, type RGB } from './build'
import { BLOCKS, BLOCK_INDEX, TOTAL_SEATS } from '../../data/blocks'
import { isSeatSold } from '../../data/seats'
import type { Block, SeatRef } from '../../data/types'
import { useStore } from '../../store'
import { SEAT_D, TIERS, arcTable, rowD, seatFloor } from './layout'
import { seatMaterial } from './materials'

// ---------- koltuk formu: oturak + geriye yatık sırt (yerel +z = sahaya bakış), 10 üçgen ----------
function seatGeometry() {
  const gb = new GB()
  const w = 0.22
  const c: RGB = [1, 1, 1]
  // oturak üstü ve ön kenarı
  gb.quad([-w, 0.44, 0.23], [w, 0.44, 0.23], [w, 0.44, -0.17], [-w, 0.44, -0.17], c)
  gb.quad([-w, 0.37, 0.23], [w, 0.37, 0.23], [w, 0.44, 0.23], [-w, 0.44, 0.23], c)
  // sırt: ön, arka, üst
  gb.quad([-w, 0.44, -0.17], [w, 0.44, -0.17], [w, 0.86, -0.24], [-w, 0.86, -0.24], c)
  gb.quad([w, 0.44, -0.215], [-w, 0.44, -0.215], [-w, 0.86, -0.285], [w, 0.86, -0.285], c)
  gb.quad([-w, 0.86, -0.24], [w, 0.86, -0.24], [w, 0.86, -0.285], [-w, 0.86, -0.285], c)
  const g = gb.build(true)
  g.deleteAttribute('color')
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
  base: Float32Array
  blockOf: Uint16Array
  offsets: number[]
  sold: Uint8Array
  matrices: Float32Array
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
          const r0 = b.tier === 'lower' ? 5 : 5
          const r1 = b.tier === 'lower' ? 17 : 16
          const tv = (r - r0) / (r1 - r0)
          if (m && m((u - 0.08) / 0.84, tv)) white = b.tier !== 'lower'
        }
        const c = white ? WHITE : BLACK
        base[i * 3] = c[0]
        base[i * 3 + 1] = c[1]
        base[i * 3 + 2] = c[2]
      }
    }
  })
  const mesh = new InstancedMesh(seatGeometry(), seatMaterial(), N)
  ;(mesh.instanceMatrix.array as Float32Array).set(matrices)
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(base), 3)
  mesh.computeBoundingSphere()
  mesh.raycast = () => {}
  return { mesh, base, blockOf, offsets, sold, matrices }
}

// durum renkleri
const AVAIL = [0.9, 0.93, 0.97]
const SOLD = [0.07, 0.07, 0.08]
const HOVER = [1.55, 1.75, 2.0]
const SELECTED = [2.0, 2.0, 2.0]
const DIM = 0.12

export function Seats() {
  const data = useMemo(buildSeats, [])
  const phase = useStore((s) => s.phase)
  const selectedBlockId = useStore((s) => s.selectedBlockId)
  const selIdx = selectedBlockId ? (BLOCK_INDEX.get(selectedBlockId) ?? -1) : -1

  // renk yazıcı
  const api = useMemo(() => {
    const col = data.mesh.instanceColor!
    const arr = col.array as Float32Array
    const st = { phase: 'intro' as string, sel: -1, hover: -1, chosen: -1 }
    const write = (i: number) => {
      const b = data.blockOf[i]
      const o = i * 3
      let r = data.base[o]
      let g = data.base[o + 1]
      let bl = data.base[o + 2]
      if (st.phase === 'seatmap' && st.sel >= 0) {
        if (b === st.sel) {
          const c = i === st.chosen ? SELECTED : i === st.hover ? HOVER : data.sold[i] ? SOLD : AVAIL
          r = c[0]
          g = c[1]
          bl = c[2]
        } else {
          r *= DIM
          g *= DIM
          bl *= DIM
        }
      }
      arr[o] = r
      arr[o + 1] = g
      arr[o + 2] = bl
    }
    const all = () => {
      for (let i = 0; i < TOTAL_SEATS; i++) write(i)
      col.clearUpdateRanges()
      col.needsUpdate = true
    }
    const one = (i: number) => {
      if (i < 0) return
      write(i)
      col.addUpdateRange(i * 3, 3)
      col.needsUpdate = true
    }
    return { st, all, one }
  }, [data])

  // faz / seçili blok değişimi: tüm renkler (satılmışları tazele)
  useEffect(() => {
    if (phase === 'seatmap' && selIdx >= 0) {
      const b = BLOCKS[selIdx]
      const o = data.offsets[selIdx]
      for (let r = 1; r <= b.rows; r++)
        for (let s = 1; s <= b.seatsPerRow; s++) data.sold[o + (r - 1) * b.seatsPerRow + s - 1] = isSeatSold({ blockId: b.id, row: r, seat: s }) ? 1 : 0
    }
    api.st.phase = phase
    api.st.sel = selIdx
    api.st.hover = -1
    api.st.chosen = -1
    api.all()
  }, [phase, selIdx, api, data])

  // koltuk hover: yalnız değişen iki koltuk
  useEffect(
    () =>
      useStore.subscribe((s, p) => {
        if (s.hoveredSeat !== p.hoveredSeat) {
          const prev = api.st.hover
          api.st.hover = s.hoveredSeat ? seatIndex(data.offsets, s.hoveredSeat) : -1
          api.one(prev)
          api.one(api.st.hover)
        }
      }),
    [api, data],
  )

  return (
    <group>
      <primitive object={data.mesh} />
      {phase === 'seatmap' && selIdx >= 0 && <SeatPicker key={selIdx} data={data} blockIdx={selIdx} />}
    </group>
  )
}

// ---------- seçili bloğun koltukları için görünmez seçim hacmi ----------
const pickGeo = new BoxGeometry(0.46, 0.95, 0.78).translate(0, 0.47, -0.02)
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
    if (data.sold[off + k]) {
      if (st.hoveredSeat) st.hoverSeat(null)
      document.body.style.cursor = 'not-allowed'
      return
    }
    document.body.style.cursor = 'pointer'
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
    if (k === undefined || data.sold[off + k]) return
    document.body.style.cursor = ''
    useStore.getState().selectSeat(refOf(k))
  }
  useEffect(() => () => void (document.body.style.cursor = ''), [])
  return <primitive object={mesh} onPointerMove={onMove} onPointerOut={onOut} onClick={onClick} />
}
