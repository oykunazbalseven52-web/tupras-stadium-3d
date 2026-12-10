/**
 * B — Çevre & Işık: gece İstanbul (gerçek OSM kıyı + bina tabanları), Boğaz suyu,
 * şehir ışıkları, köprü, saray; stadyum projektörleri ve prosedürel env map.
 * Çevre draw call: gök 1 + zemin 1 + su 1 + binalar 1 + ışık noktaları 1 = 5.
 */
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { AdditiveBlending, BackSide, Mesh, Object3D, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { buildBuildings, buildGround, buildLights, buildMapTexture, buildNearTexture, MAP, NEAR } from './geo'
import {
  buildingFrag, buildingVert, envFrag, groundFrag, lightsFrag, lightsVert, skyFrag, skyVert, waterFrag, worldVert,
} from './shaders'

/** modül düzeyinde bir kez kurulur (StrictMode çift mount'ta tekrar hesaplanmaz) */
let assets: ReturnType<typeof createAssets> | null = null
function createAssets() {
  return {
    ground: buildGround(),
    buildings: buildBuildings(),
    lights: buildLights(),
    map: buildMapTexture(),
    near: buildNearTexture(),
  }
}

/** projektör hedefi: saha merkezi */
const PITCH_TARGET = new Object3D()

export function World() {
  const a = (assets ??= createAssets())
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)

  const shared = useMemo(() => ({
    uTime: { value: 0 },
    uViewH: { value: 1000 },
    uMinPx: { value: 1.5 },
    uMap: { value: a.map },
    uNear: { value: a.near },
    uMapB: { value: new Vector3(MAP.x0, MAP.z0, MAP.size) },
    uNearB: { value: new Vector3(NEAR.x0, NEAR.z0, NEAR.size) },
  }), [a])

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
    shared.uTime.value += Math.min(dt, 0.05)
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

    <mesh geometry={a.ground}>
      <shaderMaterial vertexShader={worldVert} fragmentShader={groundFrag} uniforms={shared} />
    </mesh>

    <mesh rotation-x={-Math.PI / 2} position={[MAP.x0 + MAP.size / 2, 0, MAP.z0 + MAP.size / 2]}>
      <planeGeometry args={[MAP.size, MAP.size]} />
      <shaderMaterial vertexShader={worldVert} fragmentShader={waterFrag} uniforms={shared} />
    </mesh>

    <mesh geometry={a.buildings}>
      <shaderMaterial vertexShader={buildingVert} fragmentShader={buildingFrag} />
    </mesh>

    <points geometry={a.lights} frustumCulled={false}>
      <shaderMaterial vertexShader={lightsVert} fragmentShader={lightsFrag} uniforms={shared}
        transparent depthWrite={false} blending={AdditiveBlending} />
    </points>
  </>
}
