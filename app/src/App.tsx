import { Canvas } from '@react-three/fiber'
import { Stadium } from './scene/stadium'
import { World } from './scene/environment'
import { PostFX } from './scene/post'
import { CameraDirector } from './scene/camera'
import { HUD } from './ui'

export default function App() {
  return (
    <>
      <Canvas
        className="stage"
        dpr={[1, 2]}
        gl={{ antialias: false, powerPreference: 'high-performance' }}
        camera={{ fov: 35, near: 0.1, far: 6000, position: [260, 220, 260] }}
      >
        <World />
        <Stadium />
        <CameraDirector />
        <PostFX />
      </Canvas>
      <HUD />
    </>
  )
}
