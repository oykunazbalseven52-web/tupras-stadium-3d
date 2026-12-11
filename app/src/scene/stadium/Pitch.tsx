import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, RepeatWrapping, LineBasicMaterial, MeshStandardMaterial, Shape, ShapeGeometry, Vector2 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GB, type RGB } from './build'
import { arcTable, ringPoint, thetaAtLength } from './layout'
import { boardMaterial, emissiveVC, grassMaterial } from './materials'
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

/** Saha çevresi LED pano halkası: kase ön kenarına paralel (2.2 m içeride), 0.95 m yükseklik, üst kapak. uv.x = yay (m) */
const BOARD_H = 0.95
function boardsGeo() {
  const gb = new GB()
  const d = -2.2
  const SEG = 720
  const tab = arcTable(0, Math.PI * 2, d, 1024)
  const r = [0, 0, 0, 0]
  const col: RGB = [1, 1, 1]
  for (let j = 0; j <= SEG; j++) {
    const s = (tab.length * j) / SEG
    ringPoint(thetaAtLength(tab, s), d, r)
    // sahadan okunur yön: yay ters (ribbon ile aynı)
    gb.v(r[0], 0, r[1], col, tab.length - s, 0)
    gb.v(r[0], BOARD_H, r[1], col, tab.length - s, 1)
  }
  for (let j = 0; j < SEG; j++) {
    const k = j * 2
    gb.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
  }
  return gb.build(false)
}
function boardsCapGeo() {
  const gb = new GB()
  const SEG = 360
  const r = [0, 0, 0, 0]
  const q = [0, 0, 0, 0]
  const c: RGB = [0.03, 0.03, 0.034]
  for (let j = 0; j <= SEG; j++) {
    const th = (j / SEG) * Math.PI * 2
    ringPoint(th, -2.2, r)
    ringPoint(th, -1.75, q)
    gb.v(r[0], BOARD_H, r[1], c)
    gb.v(q[0], BOARD_H - 0.05, q[1], c)
  }
  for (let j = 0; j < SEG; j++) {
    const k = j * 2
    gb.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
  }
  return gb.build(false)
}

/** 4 panel × 8:1 siyah-beyaz reklam dokusu (yalnız kulüp/stadyum metni + desen) */
function boardTexture() {
  const PW = 1024
  const H = 128
  const c = document.createElement('canvas')
  c.width = PW * 4
  c.height = H
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, c.width, H)
  const font = (px: number) => `800 ${px}px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif`
  const text = (x0: number, txt: string, inv: boolean) => {
    ctx.fillStyle = inv ? '#fff' : '#000'
    ctx.fillRect(x0, 0, PW, H)
    ctx.fillStyle = inv ? '#000' : '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = font(104)
    const w = ctx.measureText(txt).width
    if (w > PW * 0.9) ctx.font = font(Math.floor((104 * PW * 0.9) / w))
    ctx.fillText(txt, x0 + PW / 2, H / 2 + 5)
  }
  text(0, 'BEŞİKTAŞ', false)
  text(PW, 'TÜPRAŞ STADYUMU', true)
  text(PW * 2, 'BJK  ★  1903', false)
  // desen paneli: çapraz siyah-beyaz şeritler + ortada kartal yerine yıldız
  ctx.save()
  ctx.beginPath()
  ctx.rect(PW * 3, 0, PW, H)
  ctx.clip()
  ctx.fillStyle = '#fff'
  for (let x = PW * 3 - H; x < PW * 4 + H; x += 64) {
    ctx.beginPath()
    ctx.moveTo(x, H)
    ctx.lineTo(x + 32, H)
    ctx.lineTo(x + 32 + H, 0)
    ctx.lineTo(x + H, 0)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = '#000'
  ctx.fillRect(PW * 3 + PW * 0.3, 14, PW * 0.4, H - 28)
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = font(84)
  ctx.fillText('BJK', PW * 3.5, H / 2 + 4)
  ctx.restore()
  const tex = new CanvasTexture(c)
  tex.wrapS = RepeatWrapping
  tex.anisotropy = 8
  return tex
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
      cap: boardsCapGeo(),
      capMat: emissiveVC(),
      tex: boardTexture(),
    }),
    [],
  )
  // ekran: 0.82·H yükseklik, 4 panel × 8:1 → doku boyu (m)
  const boardMat = useMemo(() => boardMaterial(p.tex, 4 * 8 * 0.82 * BOARD_H), [p.tex])
  useEffect(() => () => p.tex.dispose(), [p.tex])
  useFrame((_, dt) => {
    boardMat.uniforms.uTime.value += dt
  })
  return (
    <group>
      <mesh geometry={p.ground} material={p.grass} raycast={noRaycast} />
      <mesh geometry={p.goals} material={p.goalMat} raycast={noRaycast} />
      <lineSegments geometry={p.net} material={p.netMat} raycast={noRaycast} />
      <mesh geometry={p.boards} material={boardMat} raycast={noRaycast} />
      <mesh geometry={p.cap} material={p.capMat} raycast={noRaycast} />
    </group>
  )
}
