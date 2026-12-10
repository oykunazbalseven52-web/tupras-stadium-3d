import { AdditiveBlending, BackSide, Color, DoubleSide, MeshBasicMaterial, MeshStandardMaterial, ShaderMaterial } from 'three'

/** Beton / çelik vb. — vertex renkli, ışık alan */
export const litVC = (roughness = 0.85, metalness = 0) =>
  new MeshStandardMaterial({ vertexColors: true, roughness, metalness, side: DoubleSide })

/** Alttan görülen çelik: saha ışığının membrandan yansımasını taklit eden dolgu ışığı */
export function litVCFill(fill = 0.35, roughness = 0.6, metalness = 0.3) {
  const m = litVC(roughness, metalness)
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${fill.toFixed(3)};`,
    )
  }
  return m
}

/** Işıklı (unlit) yüzeyler: loca camı, LED, cephe camı. Bloom için tonemap kapalı. */
export const emissiveVC = () => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: DoubleSide })

/** Taş: aşağıdan yukarı gece projektör yıkaması (yerel y'ye göre sahte uplight) */
export function stoneMaterial(vertexColors: boolean) {
  const m = new MeshStandardMaterial({ color: vertexColors ? '#ffffff' : '#dcd4c3', vertexColors, roughness: 0.88, side: DoubleSide })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vUpY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUpY = position.y;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vUpY;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0,0.93,0.82) * (0.06 + 0.42*exp(-vUpY/4.5));',
      )
  }
  return m
}

/** Koltuk: instanceColor > 1 olan kısım kendinden ışıklı (hover/seçim parlaması) */
export function seatMaterial() {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, metalness: 0.0 })
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance += max(vColor.rgb - vec3(1.0), vec3(0.0)) * 1.6 + vColor.rgb * 0.04;\n#endif',
    )
  }
  return m
}

/** Çim: biçme şeritleri + saha çizgileri (dünya XZ, SDF, fwidth AA) */
export function grassMaterial() {
  const m = new MeshStandardMaterial({ color: '#3d7a2a', roughness: 0.92 })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position.xz;')
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vP;
float sdBox(vec2 p, vec2 b){ vec2 d = abs(p)-b; return length(max(d,0.0)) + min(max(d.x,d.y),0.0); }
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float lineMask(float dist, float w){ float fw = fwidth(dist)*1.2; return 1.0 - smoothstep(w - fw, w + fw, dist); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 p = vP;
  // biçme şeritleri: X boyunca 18 bant
  float band = floor((p.x + 52.5) / 5.8333);
  float stripe = mod(band, 2.0) < 0.5 ? 1.08 : 0.9;
  float n = h21(floor(p * 3.0)) * 0.06 + h21(floor(p * 0.5)) * 0.05;
  diffuseColor.rgb *= stripe * (0.95 + n);
  vec2 a = vec2(abs(p.x), abs(p.y));
  float w = 0.06;
  float d = abs(sdBox(p, vec2(52.5, 34.0)));
  d = min(d, (abs(p.x) < 0.5 && a.y < 34.0) ? abs(p.x) : 1e3);
  d = min(d, abs(length(p) - 9.15));
  d = min(d, length(p) - 0.16 + w);
  d = min(d, abs(sdBox(vec2(a.x - 44.25, p.y), vec2(8.25, 20.16))));
  d = min(d, abs(sdBox(vec2(a.x - 49.75, p.y), vec2(2.75, 9.16))));
  d = min(d, length(vec2(a.x - 41.5, p.y)) - 0.16 + w);
  float arc = abs(length(vec2(a.x - 41.5, p.y)) - 9.15);
  if (a.x < 36.0) d = min(d, arc);
  float ca = abs(length(vec2(a.x - 52.5, a.y - 34.0)) - 1.0);
  if (a.x < 52.5 && a.y < 34.0) d = min(d, ca);
  float L = lineMask(d, w);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86), L);
}`,
      )
  }
  return m
}

/** Membran üst yüzü (gri-beyaz PTFE). Opaklık seatmap'te düşürülür. */
export function membraneTop() {
  const m = new MeshStandardMaterial({ color: '#cfd0cd', vertexColors: true, roughness: 0.75, emissive: new Color('#4a4c50'), transparent: true, opacity: 1 })
  // yastık gölgelemesi (vertex renginde pişmiş) zayıf gece ışığında da okunsun
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif')
  }
  return m
}
/** Membran alt yüzü: saha ışığıyla aydınlanan sıcak krem (vertex renk), unlit */
export const membraneUnder = () => new MeshBasicMaterial({ vertexColors: true, side: BackSide, transparent: true, opacity: 1 })

/** Blok hover/seçim kaplaması */
export function overlayMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false, // çatı altındaki bloklar da membran üstünden parlasın
    blending: AdditiveBlending,
    toneMapped: false,
    side: DoubleSide,
    uniforms: { uHover: { value: -1 }, uSel: { value: -1 }, uTime: { value: 0 } },
    vertexShader: `attribute float aBlock; varying float vB; varying vec2 vUv;
      void main(){ vB = aBlock; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float uHover; uniform float uSel; uniform float uTime; varying float vB; varying vec2 vUv;
      void main(){
        float isH = 1.0 - step(0.5, abs(vB - uHover));
        float isS = 1.0 - step(0.5, abs(vB - uSel));
        if (isH + isS < 0.5) discard;
        float e = min(min(vUv.x, 1.0 - vUv.x) * 6.0, min(vUv.y, 1.0 - vUv.y) * 3.0);
        float edge = 1.0 - smoothstep(0.0, 0.18, e);
        float pulse = 0.85 + 0.15 * sin(uTime * 3.0);
        vec3 c = vec3(0.78, 0.88, 1.0);
        float a = isH * (0.42 * pulse + edge * 1.4) + isS * edge * 0.6;
        gl_FragColor = vec4(c * a, 1.0);
      }`,
  })
}
