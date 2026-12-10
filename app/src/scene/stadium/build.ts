/** Prosedürel geometri inşacıları (bileşenlerden bağımsız, saf). */
import { BufferAttribute, BufferGeometry, Color } from 'three'
import { arcTable, ringPoint, thetaAtLength } from './layout'

export type RGB = [number, number, number]
export const lin = (hex: string, k = 1): RGB => {
  const c = new Color(hex)
  return [c.r * k, c.g * k, c.b * k]
}
export type V3 = [number, number, number]

/** Basit geometri biriktirici (pozisyon + renk + uv + indeks) */
export class GB {
  pos: number[] = []
  col: number[] = []
  uv: number[] = []
  idx: number[] = []
  extra: number[] = [] // isteğe bağlı 1 bileşenli öznitelik
  get count() {
    return this.pos.length / 3
  }
  v(x: number, y: number, z: number, c: RGB, u = 0, w = 0, e = 0) {
    this.pos.push(x, y, z)
    this.col.push(c[0], c[1], c[2])
    this.uv.push(u, w)
    this.extra.push(e)
    return this.count - 1
  }
  quad(a: V3, b: V3, c: V3, d: V3, col: RGB) {
    const i = this.v(a[0], a[1], a[2], col)
    this.v(b[0], b[1], b[2], col)
    this.v(c[0], c[1], c[2], col)
    this.v(d[0], d[1], d[2], col)
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  build(normals = true, extraName?: string) {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2))
    if (extraName) g.setAttribute(extraName, new BufferAttribute(new Float32Array(this.extra), 1))
    const I = this.count > 65535 ? Uint32Array : Uint16Array
    g.setIndex(new BufferAttribute(new I(this.idx), 1))
    if (normals) g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }
}

const _r = [0, 0, 0, 0]
/** Halka noktası (dünya) */
export function rp(theta: number, d: number, y: number): V3 {
  ringPoint(theta, d, _r)
  return [_r[0], y, _r[1]]
}

export type Profile = [number, number][] // (d, y)
/**
 * Profili θ boyunca süpür. Her profil segmenti ayrı şerit (keskin kenarlar).
 * prof θ'ya bağlı olabilir (nokta sayısı sabit kalmalı).
 */
export function sweep(gb: GB, thA: number, thB: number, segs: number, prof: Profile | ((th: number) => Profile), color: RGB | ((seg: number) => RGB), uvMode = false) {
  const P: Profile[] = []
  const T: number[] = []
  for (let j = 0; j <= segs; j++) {
    const th = thA + ((thB - thA) * j) / segs
    T.push(th)
    P.push(typeof prof === 'function' ? prof(th) : prof)
  }
  const np = P[0].length
  for (let i = 0; i < np - 1; i++) {
    const c = typeof color === 'function' ? color(i) : color
    const base = gb.count
    for (let j = 0; j <= segs; j++) {
      ringPoint(T[j], 0, _r)
      const fx = _r[0]
      const fz = _r[1]
      const nx = _r[2]
      const nz = _r[3]
      const a = P[j][i]
      const b = P[j][i + 1]
      const u = uvMode ? j / segs : 0
      gb.v(fx + nx * a[0], a[1], fz + nz * a[0], c, u, 0)
      gb.v(fx + nx * b[0], b[1], fz + nz * b[0], c, u, 1)
    }
    for (let j = 0; j < segs; j++) {
      const k = base + j * 2
      gb.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  }
}

/** p0→p1 eksenli dikdörtgen kesitli kiriş (flat normal) */
export function beam(gb: GB, p0: V3, p1: V3, w: number, h: number, col: RGB) {
  let ax = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]
  const L = Math.hypot(ax[0], ax[1], ax[2]) || 1
  ax = ax.map((v) => v / L)
  let up = [0, 1, 0]
  if (Math.abs(ax[1]) > 0.9) up = [1, 0, 0]
  let sd = [ax[1] * up[2] - ax[2] * up[1], ax[2] * up[0] - ax[0] * up[2], ax[0] * up[1] - ax[1] * up[0]]
  const sl = Math.hypot(sd[0], sd[1], sd[2])
  sd = sd.map((v) => v / sl)
  const u2 = [sd[1] * ax[2] - sd[2] * ax[1], sd[2] * ax[0] - sd[0] * ax[2], sd[0] * ax[1] - sd[1] * ax[0]]
  const corner = (p: V3, s: number, t: number): V3 => [p[0] + sd[0] * s * w * 0.5 + u2[0] * t * h * 0.5, p[1] + sd[1] * s * w * 0.5 + u2[1] * t * h * 0.5, p[2] + sd[2] * s * w * 0.5 + u2[2] * t * h * 0.5]
  const a = [corner(p0, -1, -1), corner(p0, 1, -1), corner(p0, 1, 1), corner(p0, -1, 1)]
  const b = [corner(p1, -1, -1), corner(p1, 1, -1), corner(p1, 1, 1), corner(p1, -1, 1)]
  for (let i = 0; i < 4; i++) {
    const n = (i + 1) % 4
    gb.quad(a[i], a[n], b[n], b[i], col)
  }
  gb.quad(a[3], a[2], a[1], a[0], col)
  gb.quad(b[0], b[1], b[2], b[3], col)
}

/** Eksen hizalı kutu, yatay yönü (fx,fz) ile döndürülmüş. center taban merkezi. */
export function orientedBox(gb: GB, cx: number, cy: number, cz: number, fx: number, fz: number, w: number, h: number, dpt: number, col: RGB) {
  // f: yerel +z (ileri), s: yerel +x
  const sx = fz
  const sz = -fx
  const P = (x: number, y: number, z: number): V3 => [cx + sx * x + fx * z, cy + y, cz + sz * x + fz * z]
  const hw = w / 2
  const hd = dpt / 2
  const c = [P(-hw, 0, -hd), P(hw, 0, -hd), P(hw, 0, hd), P(-hw, 0, hd), P(-hw, h, -hd), P(hw, h, -hd), P(hw, h, hd), P(-hw, h, hd)]
  gb.quad(c[3], c[2], c[6], c[7], col) // ön (+z)
  gb.quad(c[1], c[0], c[4], c[5], col) // arka
  gb.quad(c[2], c[1], c[5], c[6], col)
  gb.quad(c[0], c[3], c[7], c[4], col)
  gb.quad(c[7], c[6], c[5], c[4], col) // üst
}

/** Halka boyunca eşit yay aralıklı θ listesi (tam tur) */
export function evenThetas(d: number, count: number, offset = 0.5) {
  const tab = arcTable(0, Math.PI * 2, d, 1024)
  const out: number[] = []
  for (let i = 0; i < count; i++) out.push(thetaAtLength(tab, ((i + offset) * tab.length) / count))
  return { thetas: out, length: tab.length }
}
export function ringLength(d: number) {
  return arcTable(0, Math.PI * 2, d, 1024).length
}
export function segsFor(thA: number, thB: number, d: number, step: number) {
  return Math.max(2, Math.ceil(arcTable(thA, thB, d, 16).length / step))
}
