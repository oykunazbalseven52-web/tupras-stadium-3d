/**
 * B — Çevre & Işık: gece İstanbul (gerçek OSM kıyı + bina tabanları + yol ağı), Boğaz suyu,
 * şehir ışıkları, köprü, saray; stadyum projektörleri ve prosedürel env map.
 * İlk kare yalnız gökyüzü + ışıklarla gelir; çevre geometrisi boşta aşamalı üretilir (geo.ts loadWorld)
 * ve ~0.9 sn'de gökyüzü renginden belirir.
 * Çevre draw call: gök 1 + zemin 1 + su 1 + binalar 1 + ışık noktaları 1 = 5.
 */
import { useEffect, useMemo, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { AdditiveBlending, BackSide, Mesh, Object3D, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { loadWorld, MAP, NEAR, type WorldAssets } from './geo'
import { WATER_MARCH } from './quality'
import {
  buildingFrag, buildingVert, envFrag, groundFrag, lightsFrag, lightsVert, skyFrag, skyVert, waterFrag, worldVert,
} from './shaders'

export { QUALITY } from './quality'

/** projektör hedefi: saha merkezi */
const PITCH_TARGET = new Object3D()
const WATER_DEFINES = {
  WATER_STEPS: WATER_MARCH.steps,
  WATER_GROW: WATER_MARCH.grow.toFixed(3),
  WATER_FIRST: WATER_MARCH.first.toFixed(2),
}
const FADE_S = 0.9

export function World() {
  const [a, setA] = useState<WorldAssets | null>(null)
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)

  useEffect(() => {
    let alive = true
    loadWorld().then((w) => { if (alive) setA(w) })
    return () => { alive = false }
  }, [])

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
    uMapB: { value: new Vector3(MAP.x0, MAP.z0, MAP.size) },
    uNearB: { value: new Vector3(NEAR.x0, NEAR.z0, NEAR.size) },
  }), [])
  if (a) { shared.uMap.value = a.map; shared.uNear.value = a.near }

  // malzemeler elle kurulur: uniform nesnesi tüm malzemelerde ORTAK kalmalı (zaman / fade tek yerden)
  const mats = useMemo(() => ({
    ground: new ShaderMaterial({ vertexShader: worldVert, fragmentShader: groundFrag, uniforms: shared }),
    water: new ShaderMaterial({ vertexShader: worldVert, fragmentShader: waterFrag, uniforms: shared, defines: WATER_DEFINES }),
    buildings: new ShaderMaterial({ vertexShader: buildingVert, fragmentShader: buildingFrag, uniforms: shared }),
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
    <hemisphereLight args={['#3a4868', '#0d0a08', 0.8]} />
    <primitive object={PITCH_TARGET} />
    {([-1, 1] as const).flatMap((x) => ([-1, 1] as const).map((z) => (
      <spotLight key={`${x}:${z}`} position={[x * 34, 150, z * 24]} target={PITCH_TARGET} color="#e6eeff"
        intensity={52000} angle={0.42} penumbra={0.7} decay={2} castShadow={false} />
    )))}

    <mesh renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[4000, 32, 16]} />
      <shaderMaterial side={BackSide} depthWrite={false} vertexShader={skyVert} fragmentShader={skyFrag} />
    </mesh>

    {a && <>
      <mesh geometry={a.ground} material={mats.ground} />
      <mesh rotation-x={-Math.PI / 2} position={[MAP.x0 + MAP.size / 2, 0, MAP.z0 + MAP.size / 2]} material={mats.water}>
        <planeGeometry args={[MAP.size, MAP.size]} />
      </mesh>
      <mesh geometry={a.buildings} material={mats.buildings} />
      <points geometry={a.lights} material={mats.lights} frustumCulled={false} />
    </>}
  </>
}
