import { useMemo } from 'react'
import { BufferAttribute, BufferGeometry, CylinderGeometry, LineBasicMaterial, MeshStandardMaterial, Shape, ShapeGeometry, Vector2 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GB, type RGB } from './build'
import { ringPoint } from './layout'
import { emissiveVC, grassMaterial } from './materials'
import { noRaycast } from './Bowl'

const HL = 52.5
const GW = 3.66
const GH = 2.44

function groundGeo() {
  const pts: Vector2[] = []
  const r = [0, 0, 0, 0]
  for (let i = 0; i < 256; i++) {
    ringPoint((i / 256) * Math.PI * 2, 0, r)
    pts.push(new Vector2(r[0], -r[1]))
  }
  const g = new ShapeGeometry(new Shape(pts), 1)
  g.rotateX(-Math.PI / 2)
  return g
}

function goalsGeo() {
  const parts: BufferGeometry[] = []
  for (const sx of [-1, 1]) {
    const x = sx * (HL + 0.06)
    for (const z of [-GW - 0.06, GW + 0.06]) {
      const p = new CylinderGeometry(0.06, 0.06, GH + 0.06, 10)
      p.translate(x, (GH + 0.06) / 2, z)
      parts.push(p)
    }
    const c = new CylinderGeometry(0.06, 0.06, 2 * GW + 0.24, 10)
    c.rotateX(Math.PI / 2)
    c.translate(x, GH, 0)
    parts.push(c)
  }
  const g = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return g
}

/** Ağ: çizgi ızgarası (üst 1 m yatay, sonra yere eğimli) */
function netGeo() {
  const v: number[] = []
  const seg = (a: number[], b: number[]) => v.push(...a, ...b)
  const prof = (t: number): [number, number] => (t < 0.4 ? [t * 2.5 * 1.0, GH] : [1.0 + (t - 0.4) / 0.6, GH * (1 - (t - 0.4) / 0.6)])
  for (const sx of [-1, 1]) {
    const X = (dx: number) => sx * (HL + 0.1 + dx)
    for (let z = -GW; z <= GW + 1e-3; z += 0.25) {
      for (let k = 0; k < 20; k++) {
        const a = prof(k / 20)
        const b = prof((k + 1) / 20)
        seg([X(a[0]), a[1], z], [X(b[0]), b[1], z])
      }
    }
    for (let k = 0; k <= 20; k++) {
      const a = prof(k / 20)
      seg([X(a[0]), a[1], -GW], [X(a[0]), a[1], GW])
    }
    for (const z of [-GW, GW]) {
      for (let y = 0; y <= GH; y += 0.25) {
        const dx = y >= GH - 1e-3 ? 1 : 1 + (1 - y / GH)
        seg([X(0), y, z], [X(dx), y, z])
      }
      for (let dx = 0; dx <= 2; dx += 0.25) {
        const h = dx <= 1 ? GH : GH * (2 - dx)
        seg([X(dx), 0, z], [X(dx), h, z])
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(v), 3))
  return g
}

/** Saha kenarı LED reklam panoları */
function boardsGeo() {
  const gb = new GB()
  const H = 0.9
  const A: RGB = [0.55, 0.58, 0.62]
  const B: RGB = [0.08, 0.08, 0.09]
  const run = (x0: number, z0: number, x1: number, z1: number) => {
    const L = Math.hypot(x1 - x0, z1 - z0)
    const n = Math.max(1, Math.round(L / 6))
    for (let i = 0; i < n; i++) {
      const t0 = i / n
      const t1 = (i + 0.97) / n
      const ax = x0 + (x1 - x0) * t0
      const az = z0 + (z1 - z0) * t0
      const bx = x0 + (x1 - x0) * t1
      const bz = z0 + (z1 - z0) * t1
      const c = i % 3 === 0 ? A : B
      const dk: RGB = [0.03, 0.03, 0.035]
      gb.quad([ax, 0, az], [bx, 0, bz], [bx, H * 0.25, bz], [ax, H * 0.25, az], dk)
      gb.quad([ax, H * 0.25, az], [bx, H * 0.25, bz], [bx, H * 0.75, bz], [ax, H * 0.75, az], c)
      gb.quad([ax, H * 0.75, az], [bx, H * 0.75, bz], [bx, H, bz], [ax, H, az], dk)
    }
  }
  const zs = 34 + 4.2
  run(-50, -zs, 50, -zs)
  run(-50, zs, 50, zs)
  const xs = HL + 4.6
  run(xs, -26, xs, -5)
  run(xs, 5, xs, 26)
  run(-xs, -26, -xs, -5)
  run(-xs, 5, -xs, 26)
  return gb.build(false)
}

export function Pitch() {
  const p = useMemo(
    () => ({
      ground: groundGeo(),
      grass: grassMaterial(),
      goals: goalsGeo(),
      goalMat: new MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.4 }),
      net: netGeo(),
      netMat: new LineBasicMaterial({ color: '#e8eaec', transparent: true, opacity: 0.35, depthWrite: false }),
      boards: boardsGeo(),
      boardMat: emissiveVC(),
    }),
    [],
  )
  return (
    <group>
      <mesh geometry={p.ground} material={p.grass} raycast={noRaycast} />
      <mesh geometry={p.goals} material={p.goalMat} raycast={noRaycast} />
      <lineSegments geometry={p.net} material={p.netMat} raycast={noRaycast} />
      <mesh geometry={p.boards} material={p.boardMat} raycast={noRaycast} />
    </group>
  )
}
