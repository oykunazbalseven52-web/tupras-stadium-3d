/**
 * B — Çevre & Işık: gece İstanbul (gerçek OSM kıyı + bina tabanları + yol ağı), Boğaz suyu,
 * şehir ışıkları, köprü, saray; stadyum projektörleri ve prosedürel env map.
 * İlk kare yalnız gökyüzü + ışıklarla gelir; çevre geometrisi boşta aşamalı üretilir (geo.ts loadWorld)
 * ve ~0.9 sn'de gökyüzü renginden belirir.
 * Çevre draw call: gök 1 + zemin 1 + su 1 + binalar 1 + meydan 1 + ağaçlar 1 + ışık noktaları 1 = 7.
 */
import { useEffect, useMemo, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { AdditiveBlending, BackSide, Mesh, Object3D, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { acquireWorld, MAP, NEAR, PLAZA, releaseWorld, type WorldAssets } from './geo'
import { WATER_MARCH } from './quality'
import {
  buildingFrag, buildingVert, envFrag, groundFrag, lightsFrag, lightsVert, plazaFrag, skyFrag, skyVert, treeFrag, treeVert,
  waterFrag, worldVert,
} from './shaders'

export { QUALITY } from './quality'

/** projektör hedefi: saha merkezi */
const PITCH_TARGET = new Object3D()
const WATER_DEFINES = {
  WATER_STEPS: WATER_MARCH.steps,
  WATER_GROW: WATER_MARCH.grow.toFixed(3),
  WATER_FIRST: WATER_MARCH.first.toFixed(2),
  /** ışın erişimi (m): ilk adım geometrik dizisinin toplamı */
  WATER_REACH: (WATER_MARCH.first * (WATER_MARCH.grow ** WATER_MARCH.steps - 1) / (WATER_MARCH.grow - 1)).toFixed(1),
}
const FADE_S = 0.9

export function World() {
  const [a, setA] = useState<WorldAssets | null>(null)
  const [failed, setFailed] = useState(false)
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)

  // önbellek sahipliği: son World unmount'ta dokular/geometriler bırakılır (geo.ts releaseWorld)
  useEffect(() => {
    let alive = true
    acquireWorld().then(
      (w) => {
        if (!alive) return
        const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy())
        for (const t of [w.near, w.plazaTex]) if (t.anisotropy !== aniso) { t.anisotropy = aniso; t.needsUpdate = true }
        setA(w)
      },
      () => { if (alive) setFailed(true) }, // uyarı geo.ts'te; sade çevre (gök + ışıklar + koyu zemin)
    )
    return () => { alive = false; releaseWorld() }
  }, [gl])

  // geliştirme: sabit kamera ile görsel kontrol için store'a erişim
  const get = useThree((s) => s.get)
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __r3f?: typeof get }).__r3f = get
  }, [get])

  const shared = useMemo(() => ({
    uTime: { value: 0 },
    uFade: { value: 0 },
    uViewH: { value: 1000 },
    uMinPx: { value: 1.5 },
    uMap: { value: null as WorldAssets['map'] | null },
    uNear: { value: null as WorldAssets['near'] | null },
    uPlaza: { value: null as WorldAssets['plazaTex'] | null },
    uMapB: { value: new Vector3(MAP.x0, MAP.z0, MAP.size) },
    uNearB: { value: new Vector3(NEAR.x0, NEAR.z0, NEAR.size) },
    uPlazaB: { value: new Vector3(PLAZA.x0, PLAZA.z0, PLAZA.size) },
  }), [])
  if (a) { shared.uMap.value = a.map; shared.uNear.value = a.near; shared.uPlaza.value = a.plazaTex }

  // malzemeler elle kurulur: uniform nesnesi tüm malzemelerde ORTAK kalmalı (zaman / fade tek yerden)
  const mats = useMemo(() => ({
    ground: new ShaderMaterial({ vertexShader: worldVert, fragmentShader: groundFrag, uniforms: shared }),
    water: new ShaderMaterial({ vertexShader: worldVert, fragmentShader: waterFrag, uniforms: shared, defines: WATER_DEFINES }),
    buildings: new ShaderMaterial({ vertexShader: buildingVert, fragmentShader: buildingFrag, uniforms: shared }),
    plaza: new ShaderMaterial({ vertexShader: worldVert, fragmentShader: plazaFrag, uniforms: shared, transparent: true }),
    trees: new ShaderMaterial({ vertexShader: treeVert, fragmentShader: treeFrag, uniforms: shared }),
    lights: new ShaderMaterial({
      vertexShader: lightsVert, fragmentShader: lightsFrag, uniforms: shared,
      transparent: true, depthWrite: false, blending: AdditiveBlending,
    }),
  }), [shared])
  useEffect(() => () => { for (const m of Object.values(mats)) m.dispose() }, [mats])

  // prosedürel ortam haritası (PMREM): MeshStandard yansımaları için gece göğü + şehir halkası
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl)
    const envScene = new Scene()
    const sky = new Mesh(new SphereGeometry(100, 32, 16), new ShaderMaterial({ side: BackSide, vertexShader: skyVert, fragmentShader: envFrag, depthWrite: false }))
    envScene.add(sky)
    const rt = pmrem.fromScene(envScene, 0.02)
    const prevEnv = scene.environment, prevInt = scene.environmentIntensity
    scene.environment = rt.texture
    scene.environmentIntensity = 1.6
    return () => {
      scene.environment = prevEnv
      scene.environmentIntensity = prevInt
      rt.dispose(); pmrem.dispose(); sky.geometry.dispose(); (sky.material as ShaderMaterial).dispose()
    }
  }, [gl, scene])

  useFrame((s, dt) => {
    const step = Math.min(dt, 0.05)
    shared.uTime.value += step
    if (shared.uMap.value && shared.uFade.value < 1) shared.uFade.value = Math.min(1, shared.uFade.value + step / FADE_S)
    const dpr = s.viewport.dpr
    shared.uViewH.value = s.size.height * dpr
    shared.uMinPx.value = 1.25 * dpr
  })

  return <>
    <hemisphereLight args={['#3a4c70', '#0b0c10', 0.8]} />
    <primitive object={PITCH_TARGET} />
    {([-1, 1] as const).flatMap((x) => ([-1, 1] as const).map((z) => (
      <spotLight key={`${x}:${z}`} position={[x * 34, 150, z * 24]} target={PITCH_TARGET} color="#e6eeff"
        intensity={52000} angle={0.42} penumbra={0.7} decay={2} castShadow={false} />
    )))}

    <mesh renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[4000, 32, 16]} />
      <shaderMaterial side={BackSide} depthWrite={false} vertexShader={skyVert} fragmentShader={skyFrag} />
    </mesh>

    {failed && !a && (
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.2, 0]}>
        <circleGeometry args={[3000, 48]} />
        <meshBasicMaterial color="#05080d" />
      </mesh>
    )}
    {a && <>
      <mesh geometry={a.ground} material={mats.ground} />
      <mesh rotation-x={-Math.PI / 2} position={[MAP.x0 + MAP.size / 2, 0, MAP.z0 + MAP.size / 2]} material={mats.water}>
        <planeGeometry args={[MAP.size, MAP.size]} />
      </mesh>
      <mesh geometry={a.buildings} material={mats.buildings} />
      <mesh geometry={a.plaza} material={mats.plaza} />
      <mesh geometry={a.trees} material={mats.trees} />
      <points geometry={a.lights} material={mats.lights} frustumCulled={false} />
    </>}
  </>
}
