import { Color, DoubleSide, MeshBasicMaterial, MeshStandardMaterial, ShaderMaterial, type Texture } from 'three'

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
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0,0.9,0.74) * (0.10 + 0.95*exp(-vUpY/5.5) + 0.35*smoothstep(15.0,21.0,vUpY)*exp(-(21.5-vUpY)));',
      )
  }
  return m
}

/**
 * Koltuk: instanceColor > 1 olan kısım kendinden ışıklı (hover/seçim/müsait parlaması).
 * Uzakta (moiré azaltma) siyah-beyaz mozaik, blok ortalama tonuna (aAvg) yaklaşır — yalnız ≤1 renklerde.
 */
export function seatMaterial() {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, metalness: 0.0, vertexColors: true })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAvg;')
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
#ifdef USE_INSTANCING
{
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float lod = smoothstep(140.0, 330.0, distance(ip, cameraPosition)) * 0.8;
  float hi = step(1.001, max(vColor.r, max(vColor.g, vColor.b)));
  vColor.rgb = mix(vColor.rgb, vec3(aAvg) * color.rgb, lod * (1.0 - hi));
}
#endif`,
      )
    s.fragmentShader = s.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance += max(vColor.rgb - vec3(1.0), vec3(0.0)) * 1.4 + vColor.rgb * 0.04;\n#endif',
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

/**
 * Çatı membranı (PTFE): tek mesh, iki yüz.
 *  - üst yüz: açık gri-beyaz, ışık alır; radyal yastık dikişleri shader'da (fwidth AA, moiré yok)
 *  - alt yüz: saha ışığıyla krem aydınlanmış (unlit, içe doğru parlak)
 *  - uOpacity: genel (faz) opaklık; uXray: overview x-ray (0.35 + fresnel kenar); uHover*: hover bloğu üstündeki dilim daha şeffaf
 * uv = (s: şerit enine 0..1, t: dış→iç 0..1); aTheta = halka parametresi θ.
 */
export function membraneMaterial() {
  const m = new MeshStandardMaterial({ color: '#e4e4e0', roughness: 0.72, metalness: 0, side: DoubleSide, transparent: true, emissive: new Color('#7d8086') })
  const u = {
    uOpacity: { value: 1 },
    uXray: { value: 0 },
    uHover0: { value: 0 },
    uHoverSpan: { value: 0 },
    uHoverAmt: { value: 0 },
  }
  m.userData.u = u
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTheta;\nvarying float vTheta;\nvarying vec2 vSt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTheta = aTheta; vSt = uv;')
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uOpacity; uniform float uXray; uniform float uHover0; uniform float uHoverSpan; uniform float uHoverAmt;
varying float vTheta; varying vec2 vSt;
float aaLine(float d, float w){ float f = fwidth(d) * 1.2 + 1e-5; return 1.0 - smoothstep(w, w + f, d); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  // dikişler: şerit kenarı (s=0/1) ve 4 enine dikiş (t=k/4); kalınlık ekran-uzayı AA
  float ds = min(vSt.x, 1.0 - vSt.x);
  float tt = vSt.y * 4.0;
  float dt = abs(tt - floor(tt + 0.5)) * 0.25;
  float seamS = aaLine(ds, 0.035);
  float seamT = aaLine(dt, 0.004) * step(0.02, vSt.y) * step(vSt.y, 0.98);
  float seam = max(seamS, seamT);
  // yastık ortası hafif açık, kenarlar gri
  float pillow = sin(3.14159 * vSt.x) * sin(3.14159 * fract(tt));
  diffuseColor.rgb *= (0.86 + 0.14 * pillow) * (1.0 - 0.28 * seam);
  float isUnder = gl_FrontFacing ? 0.0 : 1.0;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  // gece okunurluğu: sahte ay/şehir ışığı ile yastık kabartması (desen × kabartma), açık gri-beyaz PTFE
  {
    vec3 Lv = normalize((viewMatrix * vec4(0.35, 0.85, 0.4, 0.0)).xyz);
    float relief = 0.5 + 0.75 * max(dot(normal, Lv), 0.0);
    totalEmissiveRadiance *= diffuseColor.rgb * relief;
  }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `// alt yüz: saha ışığı krem; iç kenara doğru parlak
  vec3 under = vec3(1.0, 0.9, 0.72) * (0.42 + 0.55 * smoothstep(0.0, 1.0, vSt.y)) * (0.88 + 0.12 * pillow) * (1.0 - 0.45 * seam);
  outgoingLight = mix(outgoingLight, under, isUnder);
  // x-ray: yarı saydam, fresnel kenarı ve dikişler daha opak
  float fres = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 4.0);
  float xa = clamp(0.36 + 0.6 * fres + 0.12 * seam, 0.0, 1.0);
  float a = mix(1.0, xa, uXray);
  // hover dilimi
  float rel = mod(vTheta - uHover0 + 6.2831853, 6.2831853);
  float edge = 0.012;
  float inS = smoothstep(-edge, edge, rel) * (1.0 - smoothstep(uHoverSpan - edge, uHoverSpan + edge, rel));
  inS = max(inS, 1.0 - smoothstep(0.0, edge, 6.2831853 - rel));
  a *= 1.0 - uHoverAmt * inS * (0.8 - 0.4 * seam);
  diffuseColor.a = a * uOpacity;
#include <opaque_fragment>`,
      )
  }
  return m
}

/**
 * Üst kat arkasındaki cam bant (cephe ile çatı arası).
 * Dışarıdan: içten 2700K sıcak yanan şeffaf bant (çatı altı + kafes silüeti) — gece en belirgin öğe.
 * İçeriden: koyu cam, ince kayıtlar, hafif yansıma.
 */
export function glassBandMaterial() {
  return new ShaderMaterial({
    side: DoubleSide,
    toneMapped: false,
    uniforms: {},
    vertexShader: `varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vP;
      float aaL(float d, float w){ float f = fwidth(d) * 1.2 + 1e-5; return 1.0 - smoothstep(w, w + f, d); }
      void main(){
        vec2 rad = normalize(vP.xz);
        float outside = step(0.0, dot(cameraPosition.xz - vP.xz, rad));
        float u = atan(vP.z, vP.x) * 96.0;
        float mull = aaL(abs(fract(u / 2.4) - 0.5) * 2.4, 0.07);
        float trans = aaL(abs(fract((vP.y - 1.0) / 4.5) - 0.5) * 4.5, 0.06);
        // dışarıdan görülen çatı altı kafesi (çapraz çubuklar)
        float k1 = abs(fract((u + vP.y * 1.3) / 7.8) - 0.5) * 7.8;
        float k2 = abs(fract((u - vP.y * 1.3) / 7.8) - 0.5) * 7.8;
        float truss = max(aaL(k1, 0.09), aaL(k2, 0.09)) * smoothstep(24.0, 30.0, vP.y);
        vec3 warm = vec3(1.0, 0.70, 0.36) * (0.55 + 0.75 * smoothstep(20.0, 34.0, vP.y));
        warm *= 1.0 - 0.55 * max(mull, trans) - 0.35 * truss;
        vec3 inner = vec3(0.028, 0.034, 0.045) + vec3(0.05, 0.06, 0.075) * smoothstep(20.0, 36.0, vP.y);
        inner += vec3(0.05) * max(mull, trans);
        gl_FragColor = vec4(mix(inner, warm, outside), 1.0);
      }`,
  })
}

/** Katlar arası LED şerit: siyah zemin + kayan beyaz yazı, bazı paneller ters (beyaz zemin). uv.x = metre (yay), uv.y = 0..1 */
export function ribbonMaterial(tex: Texture, aspect: number) {
  return new ShaderMaterial({
    side: DoubleSide,
    toneMapped: false,
    uniforms: { uTex: { value: tex }, uTime: { value: 0 }, uAspect: { value: aspect } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D uTex; uniform float uTime; uniform float uAspect; varying vec2 vUv;
      void main(){
        float y = vUv.y;
        float band = step(0.30, y) * step(y, 0.78);
        float ty = (y - 0.30) / 0.48;
        float x = vUv.x - uTime * 3.2;
        float panel = floor(x / 46.0);
        float inv = step(0.66, fract(sin(panel * 12.9898) * 43758.5453));
        float tu = x / uAspect;
        float txt = texture2D(uTex, vec2(tu, ty)).r * band;
        float lum = mix(txt, 1.0 - txt, inv * band);
        vec3 c = vec3(0.012) + vec3(1.15) * lum;
        // ince üst/alt beyaz LED çizgisi
        float fw = fwidth(y) * 1.5;
        float line = (1.0 - smoothstep(0.03, 0.03 + fw, abs(y - 0.92))) + (1.0 - smoothstep(0.02, 0.02 + fw, abs(y - 0.12)));
        c += vec3(0.9) * line;
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
}

/** Blok kenar çizgisi (hover/seçili). aBlock: blok indeksi. depthTest açık. */
export function outlineMaterial() {
  return new ShaderMaterial({
    toneMapped: false,
    transparent: true,
    depthWrite: false,
    uniforms: { uHover: { value: -1 }, uSel: { value: -1 }, uTime: { value: 0 } },
    vertexShader: `attribute float aBlock; varying float vB; void main(){ vB = aBlock; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float uHover; uniform float uSel; uniform float uTime; varying float vB;
      void main(){
        float isH = 1.0 - step(0.5, abs(vB - uHover));
        float isS = 1.0 - step(0.5, abs(vB - uSel));
        if (isH + isS < 0.5) discard;
        float a = isH * (0.85 + 0.15 * sin(uTime * 4.0)) + isS * 0.55;
        gl_FragColor = vec4(vec3(1.6, 1.7, 1.85) * a, a);
      }`,
  })
}

/** Seçili / hover koltuk halkası */
export const ringMaterial = () => new MeshBasicMaterial({ color: new Color(2.2, 2.2, 2.3), toneMapped: false, transparent: true, depthWrite: false, side: DoubleSide })
