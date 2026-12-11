import { useMemo } from 'react'
import { GB, evenThetas, lin, orientedBox, ringLength, sweep, type RGB } from './build'
import { FACADE, ringPoint, phaseToTheta, roofY } from './layout'
import { emissiveVC, glassBandMaterial, stoneMaterial } from './materials'
import { noRaycast } from './Bowl'

const STONE = lin('#ddd6c6')
const STONE_OLD = lin('#cdbfa6')
const PAVING = lin('#9a9893') // B'nin açık gri taş plazasıyla uyumlu
const WARM: RGB = [0.7, 0.5, 0.25]
const SLAB: RGB = [0.04, 0.035, 0.03]

const WIN: RGB = [1.25, 0.86, 0.45]
const LAMP: RGB = [2.4, 2.1, 1.7]
export const TOWER = { w: 15, h: 21, d: 12, dC: FACADE.pillarD + 5.2 }

/** Tarihi kule (eski İnönü girişi): büyük taş kütle, korniş, aydınlatılmış dikey pencere yarıkları, giriş portalı + saçak */
function tower(gb: GB, emis: GB, theta: number) {
  const r = [0, 0, 0, 0]
  ringPoint(theta, TOWER.dC, r)
  const fx = r[2]
  const fz = r[3] // dışa bakan
  const sx = fz
  const sz = -fx
  const at = (x: number, z: number): [number, number] => [r[0] + sx * x + fx * z, r[1] + sz * x + fz * z]
  const box = (g: GB, x: number, y: number, z: number, w: number, h: number, d: number, c: RGB) => {
    const [px, pz] = at(x, z)
    orientedBox(g, px, y, pz, fx, fz, w, h, d, c)
  }
  const { w, h, d } = TOWER
  box(gb, 0, 0, 0, w, h, d, STONE_OLD)
  box(gb, 0, h, 0, w + 0.9, 0.8, d + 0.9, STONE) // korniş
  box(gb, 0, h + 0.8, 0, w - 1.6, 1.6, d - 1.6, STONE_OLD) // atik
  // ön yüz: 4 uzun pencere yarığı (içeriden sıcak), yan yüzler 2'şer
  for (const x of [-4.8, -1.6, 1.6, 4.8]) box(emis, x, 8.5, d / 2 + 0.02, 1.0, 9.5, 0.08, WIN)
  for (const z of [-2.6, 2.0]) {
    box(emis, w / 2 + 0.02, 8.5, z, 0.08, 9.5, 1.0, WIN)
    box(emis, -w / 2 - 0.02, 8.5, z, 0.08, 9.5, 1.0, WIN)
  }
  // giriş portalı + saçak, saçak altında aplikler
  box(emis, 0, 0, d / 2 + 0.02, 6.0, 4.6, 0.1, [0.7, 0.48, 0.25])
  box(gb, 0, 4.7, d / 2 + 1.0, 10.5, 0.4, 2.2, STONE)
  for (const x of [-4, -1.3, 1.3, 4]) box(emis, x, 4.5, d / 2 + 1.9, 0.5, 0.18, 0.3, LAMP)
  // korniş altı ışık çizgisi
  box(emis, 0, h - 0.18, d / 2 + 0.03, w - 0.4, 0.14, 0.06, LAMP)
  // köşe pilastrları (taş, hafif çıkıntı)
  for (const x of [-w / 2 + 0.6, w / 2 - 0.6]) box(gb, x, 0, d / 2 + 0.25, 1.2, h, 0.5, STONE)
}

export function buildFacade() {
  const stone = new GB()
  const emis = new GB()
  const g = FACADE.glassD
  // cam cephe (içerisi sıcak ışıklı, kat döşemeleri koyu)
  const bands: [number, number, RGB][] = [
    [0, 0.5, SLAB],
    [0.5, 5.6, [WARM[0] * 0.75, WARM[1] * 0.75, WARM[2] * 0.75]],
    [5.6, 6.5, SLAB],
    [6.5, 12.1, WARM],
    [12.1, 13.0, SLAB],
    [13.0, 18.6, [WARM[0] * 1.1, WARM[1] * 1.05, WARM[2] * 0.95]],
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
  // zemin kaplaması: yalnız cam hattı → plaza başlangıcı (47.6 m) arası dar şerit; dışı B'nin plazası
  sweep(stone, 0, Math.PI * 2, 480, [
    [g, 0.05],
    [47.7, 0.05],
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
      if (Math.hypot(q[0] - r[0], q[1] - r[1]) < TOWER.w / 2 + 1.5) skip = true
    }
    if (skip) continue
    orientedBox(stone, r[0], 0, r[1], r[2], r[3], 1.7, FACADE.beamBottom, 1.1, STONE)
  }
  for (const t of towers) tower(stone, emis, t)
  // saçak üstü ile çatı arası şeffaf bant (kolonların arkasında): dışarıdan içten sıcak yanar
  const band = new GB()
  const BD = FACADE.pillarD - 0.2
  sweep(band, 0, Math.PI * 2, 480, (th) => [
    [BD, FACADE.beamTop - 0.05],
    [BD, roofY(th, BD) + 0.2],
  ], [1, 1, 1])
  return { stone: stone.build(), emis: emis.build(false), band: band.build(false) }
}

export function Facade() {
  const f = useMemo(() => ({ ...buildFacade(), mStone: stoneMaterial(true), mEmis: emissiveVC(), mBand: glassBandMaterial() }), [])
  return (
    <group>
      <mesh geometry={f.stone} material={f.mStone} raycast={noRaycast} />
      <mesh geometry={f.emis} material={f.mEmis} raycast={noRaycast} />
      <mesh geometry={f.band} material={f.mBand} raycast={noRaycast} />
    </group>
  )
}
