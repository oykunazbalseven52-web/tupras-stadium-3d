import { useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { PerformanceMonitor } from '@react-three/drei'
import { Stadium } from './scene/stadium'
import { World } from './scene/environment'
import { PostFX } from './scene/post'
import { CameraDirector } from './scene/camera'
import { HUD } from './ui'

const MAX_DPR = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio : 1, 1.75)

export default function App() {
  // Uyarlamalı çözünürlük: FPS düşerse DPR iner, yükselirse geri çıkar
  const [dpr, setDpr] = useState(Math.min(1.5, MAX_DPR))
  return (
    <>
      <Canvas
        className="stage"
        dpr={dpr}
        gl={{ antialias: false, powerPreference: 'high-performance' }}
        camera={{ fov: 35, near: 0.1, far: 6000, position: [260, 220, 260] }}
      >
        <PerformanceMonitor
          bounds={() => [50, 60]}
          flipflops={8}
          onFallback={() => setDpr(1)}
          onIncline={() => setDpr((d) => Math.min(MAX_DPR, +(d + 0.25).toFixed(2)))}
          onDecline={() => setDpr((d) => Math.max(1, +(d - 0.25).toFixed(2)))}
        />
        <World />
        <Stadium />
        <CameraDirector />
        <PostFX />
      </Canvas>
      <HUD />
    </>
  )
}
