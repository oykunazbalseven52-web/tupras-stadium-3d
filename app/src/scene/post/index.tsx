import { forwardRef, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer, Noise, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, BloomEffect, Effect, EffectAttribute, ToneMappingMode } from 'postprocessing'
import { Uniform, Vector3 } from 'three'
import { QUALITY } from '../environment/quality'
import { useStore } from '../../store'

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
        // soğuk petrol-lacivert hava perspektifi (eski sıcak gri → "dumanlı kahve" görünümü)
        ['hazeColor', new Uniform(new Vector3(0.009, 0.015, 0.024))],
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
 * Gece grading (ton eşlemeden sonra, lineer [0,1]): gölgeler soğuk lacivert-petrol, ışıklar sıcak (split-tone),
 * hafif kontrast eğrisi. Basit LUT yerine analitik; tek effect, EffectPass içinde birleşir.
 */
const gradeFrag = /* glsl */ `
uniform float strength;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
  vec3 c = inputColor.rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // algısal parlaklık (≈ sRGB) üzerinden bölge maskeleri
  float pl = sqrt(max(l, 0.0));
  float sh = 1.0 - smoothstep(0.05, 0.42, pl);
  float hi = smoothstep(0.40, 0.85, pl);
  vec3 cool = vec3(0.80, 0.95, 1.32);
  vec3 warm = vec3(1.10, 1.00, 0.84);
  vec3 g = c * mix(vec3(1.0), cool, sh * strength) ;
  g = mix(g, g * warm, hi * strength);
  // hafif S-eğrisi (siyah noktayı derinleştir, orta tonlara kontrast)
  float pg = sqrt(max(dot(g, vec3(0.2126, 0.7152, 0.0722)), 1e-6));
  float pc = mix(pg, smoothstep(0.0, 1.0, pg), 0.25 * strength);
  g *= (pc * pc) / (pg * pg);
  outputColor = vec4(g, inputColor.a);
}`
class GradeEffect extends Effect {
  constructor() {
    super('NightGrade', gradeFrag, { uniforms: new Map([['strength', new Uniform(1.0)]]) })
  }
}
const Grade = forwardRef<GradeEffect>(function Grade(_, ref) {
  const effect = useMemo(() => new GradeEffect(), [])
  return <primitive ref={ref} object={effect} dispose={null} />
})

/** faz bazlı bloom: seatmap'te alt kat ön sıraların (beyaz koltuk + dolgu ışığı) beyaz lekeye dönüşmesini önler */
const BLOOM_BY_PHASE: Record<string, { i: number; th: number; glare: number }> = {
  seatmap: { i: 0.32, th: 1.25, glare: 0.7 },
  seat: { i: 0.85, th: 0.95, glare: 1.8 },
}
const BLOOM_DEFAULT = { i: 1.05, th: 0.9, glare: 2.2 }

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
  useFrame((_, dt) => {
    const t = BLOOM_BY_PHASE[useStore.getState().phase] ?? BLOOM_DEFAULT
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 4)
    const b = bloom.current, g = glare.current
    if (b) {
      b.intensity += ((low ? t.i * 0.86 : t.i) - b.intensity) * k
      b.luminanceMaterial.threshold += (t.th - b.luminanceMaterial.threshold) * k
    }
    if (g) g.intensity += (t.glare - g.intensity) * k
  })
  return <EffectComposer multisampling={0}>
    <Haze />
    <Bloom ref={bloom} mipmapBlur luminanceThreshold={0.9} luminanceSmoothing={0.15}
      intensity={low ? 0.9 : 1.05} radius={0.8} levels={low ? 5 : 7} />
    {/* projektör "patlaması": yalnız çok parlak (HDR > ~1.6) kaynaklar; çatı membranı/koltuklar eşik altında */}
    {!low && <Bloom ref={glare} mipmapBlur luminanceThreshold={1.6} luminanceSmoothing={0.4}
      intensity={2.2} radius={0.62} levels={5} />}
    <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    <Grade />
    <Vignette eskil={false} offset={0.3} darkness={0.55} />
    {!low && <Noise premultiply blendFunction={BlendFunction.ADD} opacity={0.35} />}
    <SMAA />
  </EffectComposer>
}
