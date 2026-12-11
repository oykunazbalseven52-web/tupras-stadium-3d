import { forwardRef, useLayoutEffect, useMemo, useRef } from 'react'
import { Bloom, EffectComposer, Noise, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, BloomEffect, Effect, EffectAttribute, ToneMappingMode } from 'postprocessing'
import { Uniform, Vector3 } from 'three'
import { QUALITY } from '../environment/quality'

/**
 * Atmosferik pus: derinliğe göre hafif şehir pusu (stadyum dahil tüm sahneye ortak hava perspektifi)
 * + parlak kaynakların çevresinde ince saçılma. Gökyüzü (derinlik=1) etkilenmez.
 */
const hazeFrag = /* glsl */ `
uniform vec3 hazeColor;
uniform float density;
void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
  if (depth >= 0.99999) { outputColor = inputColor; return; }
  float z = -getViewZ(depth);
  float f = (1.0 - exp(-z * density)) * 0.55;
  // yere yakın / uzak pus hafif sıcak (şehir ışığı), yakında yok denecek kadar az
  outputColor = vec4(mix(inputColor.rgb, hazeColor, f), inputColor.a);
}`

class HazeEffect extends Effect {
  constructor() {
    super('HazeEffect', hazeFrag, {
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, Uniform>([
        ['hazeColor', new Uniform(new Vector3(0.034, 0.029, 0.03))],
        ['density', new Uniform(0.00055)],
      ]),
    })
  }
}
const Haze = forwardRef<HazeEffect>(function Haze(_, ref) {
  const effect = useMemo(() => new HazeEffect(), [])
  return <primitive ref={ref} object={effect} dispose={null} />
})

/**
 * Pus → Bloom (yarım çözünürlük) + yüksek eşikli projektör parlaması (çatı membranı eşik altında) → ACES → vinyet → grain → SMAA.
 * Kalite 'low' (mobil): daha az bloom seviyesi, grain yok.
 */
export function PostFX() {
  const bloom = useRef<BloomEffect>(null)
  const glare = useRef<BloomEffect>(null)
  useLayoutEffect(() => {
    // parlaklık süzgeci yarım çözünürlükte (mip zinciri zaten bunun yarısından başlar)
    for (const b of [bloom.current, glare.current]) if (b) b.luminancePass.resolution.scale = 0.5
  }, [])
  const low = QUALITY === 'low'
  return <EffectComposer multisampling={0}>
    <Haze />
    <Bloom ref={bloom} mipmapBlur luminanceThreshold={0.9} luminanceSmoothing={0.15}
      intensity={low ? 0.9 : 1.05} radius={0.8} levels={low ? 5 : 7} />
    {/* projektör "patlaması": yalnız çok parlak (HDR > ~1.6) kaynaklar; çatı membranı/koltuklar eşik altında */}
    {!low && <Bloom ref={glare} mipmapBlur luminanceThreshold={1.6} luminanceSmoothing={0.4}
      intensity={2.2} radius={0.62} levels={5} />}
    <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    <Vignette eskil={false} offset={0.3} darkness={0.55} />
    {!low && <Noise premultiply blendFunction={BlendFunction.ADD} opacity={0.35} />}
    <SMAA />
  </EffectComposer>
}
