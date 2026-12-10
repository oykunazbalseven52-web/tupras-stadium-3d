import { useMemo } from 'react'
import { GB, evenThetas, lin, orientedBox, ringLength, sweep, type RGB } from './build'
import { FACADE, ringPoint, phaseToTheta } from './layout'
import { emissiveVC, stoneMaterial } from './materials'
import { noRaycast } from './Bowl'

const STONE = lin('#ddd6c6')
const STONE_OLD = lin('#cdbfa6')
const DARK = lin('#18191b')
const PAVING = lin('#5d5d5a')
const WARM: RGB = [0.5, 0.39, 0.24]
const SLAB: RGB = [0.04, 0.035, 0.03]

/** Tarihi kule (eski İnönü girişi): taş kütle, korniş, dikey pencere yarıkları, giriş portalı */
function tower(gb: GB, theta: number) {
  const r = [0, 0, 0, 0]
  const dC = FACADE.pillarD + 3.2
  ringPoint(theta, dC, r)
  const fx = r[2]
  const fz = r[3] // dışa bakan
  const sx = fz
  const sz = -fx
  const at = (x: number, z: number): [number, number] => [r[0] + sx * x + fx * z, r[1] + sz * x + fz * z]
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: RGB) => {
    const [px, pz] = at(x, z)
    orientedBox(gb, px, y, pz, fx, fz, w, h, d, c)
  }
  box(0, 0, 0, 11, 16, 8.5, STONE_OLD)
  box(0, 16, 0, 11.8, 0.7, 9.3, STONE)
  box(0, 16.7, 0, 10.2, 1.5, 7.6, STONE_OLD)
  for (const x of [-3.2, 0, 3.2]) box(x, 7, 4.25, 0.9, 7.5, 0.12, DARK)
  box(0, 0, 4.25, 4.2, 4.4, 0.14, DARK)
  box(0, 4.5, 4.9, 7.5, 0.35, 1.6, STONE)
  // yan yüzde de yarıklar
  for (const z of [-2, 1.5]) {
    box(5.5, 7, z, 0.12, 7.5, 0.9, DARK)
    box(-5.5, 7, z, 0.12, 7.5, 0.9, DARK)
  }
}

export function buildFacade() {
  const stone = new GB()
  const emis = new GB()
  const g = FACADE.glassD
  // cam cephe (içerisi sıcak ışıklı, kat döşemeleri koyu)
  const bands: [number, number, RGB][] = [
    [0, 0.5, SLAB],
    [0.5, 5.6, WARM],
    [5.6, 6.5, SLAB],
    [6.5, 12.1, WARM],
    [12.1, 13.0, SLAB],
    [13.0, 18.6, [WARM[0] * 0.8, WARM[1] * 0.8, WARM[2] * 0.8]],
    [18.6, FACADE.beamBottom, SLAB],
  ]
  const prof: [number, number][] = [[g, 0]]
  for (const b of bands) prof.push([g, b[1]])
  sweep(emis, 0, Math.PI * 2, 480, prof, (i) => bands[i][2])
  // saçak kirişi (taş)
  sweep(stone, 0, Math.PI * 2, 480, [
    [g - 0.2, FACADE.beamBottom],
    [FACADE.pillarD + 0.75, FACADE.beamBottom],
    [FACADE.pillarD + 0.75, FACADE.beamTop],
    [g - 0.2, FACADE.beamTop],
  ], STONE)
  // zemin kaplaması
  sweep(stone, 0, Math.PI * 2, 480, [
    [g, 0.05],
    [g + 16, 0.05],
  ], PAVING)
  // dikey taş pilastrlar (Roma kolonadı ritmi)
  const towers = [phaseToTheta((28 * Math.PI) / 180), phaseToTheta((-28 * Math.PI) / 180 + Math.PI * 2)]
  const L = ringLength(FACADE.pillarD)
  const count = Math.round(L / 4.4)
  const { thetas } = evenThetas(FACADE.pillarD, count, 0.5)
  const r = [0, 0, 0, 0]
  for (const th of thetas) {
    ringPoint(th, FACADE.pillarD, r)
    let skip = false
    for (const t of towers) {
      const q = [0, 0, 0, 0]
      ringPoint(t, FACADE.pillarD, q)
      if (Math.hypot(q[0] - r[0], q[1] - r[1]) < 7) skip = true
    }
    if (skip) continue
    orientedBox(stone, r[0], 0, r[1], r[2], r[3], 1.7, FACADE.beamBottom, 1.1, STONE)
  }
  for (const t of towers) tower(stone, t)
  return { stone: stone.build(), emis: emis.build(false) }
}

export function Facade() {
  const f = useMemo(() => ({ ...buildFacade(), mStone: stoneMaterial(true), mEmis: emissiveVC() }), [])
  return (
    <group>
      <mesh geometry={f.stone} material={f.mStone} raycast={noRaycast} />
      <mesh geometry={f.emis} material={f.mEmis} raycast={noRaycast} />
    </group>
  )
}
