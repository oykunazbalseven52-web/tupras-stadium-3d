import { Bloom, EffectComposer, Noise, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode } from 'postprocessing'

/** Bloom (ölçülü, yalnız gerçekten parlak kaynaklar) → ACES → vinyet → çok hafif grain → SMAA */
export function PostFX() {
  return <EffectComposer multisampling={0}>
    <Bloom mipmapBlur luminanceThreshold={0.9} luminanceSmoothing={0.2} intensity={0.75} radius={0.72} levels={7} />
    <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    <Vignette eskil={false} offset={0.3} darkness={0.55} />
    <Noise premultiply blendFunction={BlendFunction.ADD} opacity={0.35} />
    <SMAA />
  </EffectComposer>
}
