import { CanvasTexture, ClampToEdgeWrapping, Color, DoubleSide, LinearMipmapLinearFilter, MeshBasicMaterial, MeshStandardMaterial, RepeatWrapping, ShaderMaterial, Vector2, type Texture } from 'three'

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
 * uHB/uHBAmt: overview blok hover'ı (aBlk = blok indeksi) — CPU renk yazımı yok.
 */
export function seatMaterial() {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, metalness: 0.0, vertexColors: true })
  const u = { uHB: { value: -1 }, uHBAmt: { value: 0 }, uLift: { value: 0 }, uSel: { value: -1 }, uMapAmt: { value: 0 } }
  m.userData.u = u
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAvg;\nattribute float aBlk;\nattribute float aState;\nuniform float uHB;\nuniform float uHBAmt;\nuniform float uSel;\nuniform float uMapAmt;')
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
#ifdef USE_INSTANCING
{
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float lod = smoothstep(140.0, 330.0, distance(ip, cameraPosition)) * 0.8;
  float hi = step(1.001, max(vColor.r, max(vColor.g, vColor.b)));
  vColor.rgb = mix(vColor.rgb, vec3(aAvg) * color.rgb, lod * (1.0 - hi));
  // seatmap paleti (uMapAmt ile yumuşak): seçili blok durum renkleri (geometri gölgesi × durum), diğerleri kısık
  if (uMapAmt > 0.0) {
    float isSel = 1.0 - step(0.5, abs(aBlk - uSel));
    // aState: bit0 dolu, bit1 hover, bit2 kullanıcının bileti (kırmızı)
    float mine = step(3.5, aState);
    float st = aState - 4.0 * mine;
    float sold = mod(st, 2.0);
    float hov = step(1.5, st);
    vec3 sc = mix(vec3(0.74, 0.75, 0.78), vec3(0.045, 0.045, 0.052), sold);
    sc = mix(sc, mix(vec3(1.6, 1.6, 1.62), vec3(0.16, 0.16, 0.18), sold), hov);
    sc = mix(sc, mix(vec3(0.78, 0.07, 0.09), vec3(1.3, 0.22, 0.24), hov), mine);
    vec3 mapC = mix(vColor.rgb * 0.07, color.rgb * sc, isSel);
    vColor.rgb = mix(vColor.rgb, mapC, uMapAmt);
  }
  // overview blok hover: blok koltukları soğuk beyaz (emissive ~0.3-0.45, bloom'a hafif değer), diğerleri hafif kısılır
  float isHB = 1.0 - step(0.5, abs(aBlk - uHB));
  vColor.rgb = mix(vColor.rgb, mix(vColor.rgb * 0.72, vec3(1.22, 1.28, 1.38), isHB), uHBAmt);
}
#endif`,
      )
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLift;').replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance += max(vColor.rgb - vec3(1.0), vec3(0.0)) * 1.4 + vColor.rgb * (0.04 + uLift);\n#endif',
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
 *  - uOpacity: genel (kamera/faz) opaklık; uXray: overview (~0.86 opak beyaz PTFE + fresnel); uHover*: yalnız hover bloğu üstündeki dilim ~0.3
 * uv = (s: şerit enine 0..1, t: dış→iç 0..1); aTheta = halka parametresi θ.
 */
/**
 * Çatı üstü yazıları (gerçek çatıya 2024'te eklenen baskı; havadan fotoğrafa göre):
 * uzun kenarda "Tüpraş Stadyumu" (cümle düzeni), köşede kalkan, kale arkası ucunda "BEŞİKTAŞ" (büyük harf).
 * Koyu harfler; harf üstleri dışa, yazı yukarıdan bakınca saat yönünde okunur.
 * Doku: u = 1 − θ/2π (sağa doğru saat yönü), v = 1 − t (CanvasTexture flipY: tuval üstü = dış kenar). Yalnız alfa kullanılır.
 * Yön/konum: fotoğraftaki düzen (uzun kenar + bitişik uç) — hangi tribün olduğu doğrulanmadı; Numaralı (+Z) ve Yeni Açık (−X) seçildi.
 */
function roofLettersTexture() {
  const W = 4096
  const H = 320
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const tex = new CanvasTexture(c)
  tex.wrapS = RepeatWrapping
  tex.wrapT = ClampToEdgeWrapping
  tex.minFilter = LinearMipmapLinearFilter
  tex.anisotropy = 8
  const draw = () => {
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const text = (str: string, u: number, px: number, sx: number, track: number) => {
      ctx.save()
      ctx.translate(u * W, H * 0.5)
      ctx.scale(sx, 1)
      ctx.font = `600 ${px}px "Inter Tight", "Helvetica Neue", Arial, sans-serif`
      ;(ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${track}px`
      ctx.fillText(str, 0, 0)
      ctx.restore()
    }
    // θ = 3π/2 (+Z, Numaralı) → u = 0.25; θ = π (−X, Yeni Açık) → u = 0.5
    text('Tüpraş Stadyumu', 0.24, 118, 1.0, 2)
    text('BEŞİKTAŞ', 0.525, 140, 1.02, 12)
    // köşe kalkanı (sade): siyah kalkan, içinde beyaz şerit ve BJK
    ctx.save()
    ctx.translate(0.392 * W, H * 0.5)
    const sh = 96
    ctx.beginPath()
    ctx.moveTo(-sh * 0.62, -sh)
    ctx.lineTo(sh * 0.62, -sh)
    ctx.lineTo(sh * 0.62, sh * 0.25)
    ctx.quadraticCurveTo(sh * 0.55, sh * 0.8, 0, sh * 1.05)
    ctx.quadraticCurveTo(-sh * 0.55, sh * 0.8, -sh * 0.62, sh * 0.25)
    ctx.closePath()
    ctx.fill()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.font = `600 ${sh * 0.42}px "Inter Tight", Arial, sans-serif`
    ctx.fillText('BJK', 0, -sh * 0.55)
    ctx.fillRect(-sh * 0.5, -sh * 0.2, sh, sh * 0.12)
    ctx.font = `600 ${sh * 0.3}px "Inter Tight", Arial, sans-serif`
    ctx.fillText('1903', 0, sh * 0.42)
    ctx.restore()
    tex.needsUpdate = true
  }
  draw()
  // web fontu yüklenince yeniden çiz (ilk çizim yedek fontla olabilir)
  document.fonts?.load('600 150px "Inter Tight"').then(draw, () => {})
  return tex
}

export function membraneMaterial() {
  const m = new MeshStandardMaterial({ color: '#e4e4e0', roughness: 0.72, metalness: 0, side: DoubleSide, transparent: true, emissive: new Color('#7d8086') })
  const u = {
    uOpacity: { value: 1 },
    uXray: { value: 0 },
    uHover0: { value: 0 },
    uHoverSpan: { value: 0 },
    uHoverAmt: { value: 0 },
    uLetters: { value: roofLettersTexture() as Texture },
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
uniform sampler2D uLetters;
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
  float isUnder = gl_FrontFacing ? 0.0 : 1.0;
  // çatı baskısı (üst yüz): koyu antrasit harfler; PTFE dokusu hafif geçer
  float letter = texture2D(uLetters, vec2(1.0 - fract(vTheta / 6.2831853), 1.0 - vSt.y)).a;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.058, 0.064) * (0.9 + 0.1 * pillow), letter * 0.94 * (1.0 - isUnder));`,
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
  float xa = clamp(0.86 + 0.12 * fres + 0.05 * seam, 0.0, 1.0);
  float a = mix(1.0, xa, uXray);
  // hover dilimi
  float rel = mod(vTheta - uHover0 + 6.2831853, 6.2831853);
  float edge = 0.03;
  float inS = smoothstep(-edge, edge, rel) * (1.0 - smoothstep(uHoverSpan - edge, uHoverSpan + edge, rel));
  inS = max(inS, 1.0 - smoothstep(0.0, edge, 6.2831853 - rel));
  a = mix(a, min(a, 0.3 + 0.08 * seam), uHoverAmt * inS);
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

/**
 * Blok kenar çizgisi (hover/seçili): ekran-uzayı kalın çizgi (her segment 4 köşe; position=A, aB=B, aEnd 0/1, aSide ±1).
 * aBlock: blok indeksi. depthTest açık. uRes: CSS piksel boyutu. Renk bloom eşiğinin hemen üstünde (ince hale).
 */
export function outlineMaterial() {
  return new ShaderMaterial({
    toneMapped: false,
    transparent: true,
    depthWrite: false,
    uniforms: { uHover: { value: -1 }, uSel: { value: -1 }, uTime: { value: 0 }, uRes: { value: new Vector2(1440, 900) } },
    vertexShader: `attribute float aBlock; attribute vec3 aB; attribute float aEnd; attribute float aSide;
      uniform float uHover; uniform float uSel; uniform vec2 uRes; varying float vH; varying float vS;
      void main(){
        vH = 1.0 - step(0.5, abs(aBlock - uHover));
        vS = 1.0 - step(0.5, abs(aBlock - uSel));
        if (vH + vS < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        mat4 pmv = projectionMatrix * modelViewMatrix;
        vec4 a = pmv * vec4(position, 1.0);
        vec4 b = pmv * vec4(aB, 1.0);
        vec4 p = mix(a, b, aEnd);
        vec2 sa = a.xy / max(a.w, 1e-3) * uRes;
        vec2 sb = b.xy / max(b.w, 1e-3) * uRes;
        vec2 d = sb - sa;
        d = length(d) < 1e-4 ? vec2(1.0, 0.0) : normalize(d);
        float w = vH * 3.2 + vS * 2.0;
        p.xy += vec2(-d.y, d.x) * aSide * w / uRes * p.w;
        gl_Position = p;
      }`,
    fragmentShader: `uniform float uTime; varying float vH; varying float vS;
      void main(){
        float a = vH * (0.88 + 0.12 * sin(uTime * 4.0)) + vS * 0.6;
        gl_FragColor = vec4(vec3(1.0, 1.04, 1.1) * a, a);
      }`,
  })
}

/**
 * Katlar arası loca bandı: koyu antrasit fasya + camlı loca sırası (içi sıcak ama loş, perdeli, silüetli) + alt/üst ince LED.
 * uv.x = yay (m), uv.y = alt kenardan yükseklik (m). Tüm değerler bloom eşiğinin (0.9) altında, LED'ler hariç.
 */
export function locaMaterial(height: number) {
  return new ShaderMaterial({
    side: DoubleSide,
    toneMapped: false,
    uniforms: { uH: { value: height } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float uH; varying vec2 vUv;
      float h1(float n){ return fract(sin(n * 91.3458) * 47453.5453); }
      float box(float v, float lo, float hi, float f){ return smoothstep(lo - f, lo + f, v) * (1.0 - smoothstep(hi - f, hi + f, v)); }
      void main(){
        float x = vUv.x; float y = vUv.y;
        float fx = fwidth(x) * 0.8 + 1e-4; float fy = fwidth(y) * 0.8 + 1e-4;
        vec3 fascia = vec3(0.011, 0.011, 0.013);
        // ince yatay panel derzleri
        fascia += vec3(0.012) * box(fract(y / 0.6), 0.0, 0.04, fy / 0.6);
        float W = 4.2;
        float id = floor(x / W);
        float lx = fract(x / W) * W;
        float r1 = h1(id), r2 = h1(id + 17.0), r3 = h1(id + 41.0), r4 = h1(id + 73.0);
        float g0 = 0.62; float g1 = uH - 0.78;
        float inGlass = box(lx, 0.09, W - 0.09, fx) * box(y, g0, g1, fy);
        float gy = clamp((y - g0) / (g1 - g0), 0.0, 1.0);
        // iç: sıcak tavan ışığı (üst parlak), bazı localar karanlık
        float lit = step(0.32, r1);
        vec3 warm = mix(vec3(0.30, 0.16, 0.06), vec3(0.34, 0.22, 0.11), r2) * (0.22 + 0.85 * gy * gy * gy) * (0.55 + 0.55 * r3);
        vec3 inside = mix(vec3(0.016, 0.017, 0.022), warm, lit);
        // perdeler: iki yanda, kıvrımlı
        float cw = (0.25 + 0.9 * r3) * step(0.3, r4);
        float cur = max(1.0 - smoothstep(cw - fx, cw + fx, lx), smoothstep(W - cw - fx, W - cw + fx, lx));
        vec3 curtain = vec3(0.26, 0.18, 0.11) * (0.6 + 0.4 * sin(lx * 31.0)) * (0.5 + 0.5 * gy) * (0.35 + 0.65 * lit);
        inside = mix(inside, curtain, cur);
        // silüetler: oturan/ayakta seyirci (baş + gövde)
        float sil = 0.0;
        for (int k = 0; k < 3; k++) {
          float fk = float(k);
          float rk = h1(id * 3.1 + fk * 7.7);
          if (rk > 0.42) {
            float px = 0.75 + fk * 1.35 + (h1(id + fk * 13.0) - 0.5) * 0.5;
            float hy = g0 + 0.95 + 0.35 * step(0.8, rk);
            float head = 1.0 - smoothstep(0.11, 0.11 + fx * 1.5, length(vec2(lx - px, (y - hy) * 0.9)));
            float body = box(lx, px - 0.23, px + 0.23, fx) * box(y, g0 - 0.1, hy - 0.12, fy);
            sil = max(sil, max(head, body));
          }
        }
        inside = mix(inside, inside * 0.1, sil * lit);
        // cam: koyu yeşilimsi füme + üstten soğuk yansıma çizgisi
        vec3 glass = inside * 0.62 + vec3(0.010, 0.013, 0.017) + vec3(0.03, 0.035, 0.045) * smoothstep(0.75, 1.0, gy);
        // cam ortasında korkuluk (iç), ince kayıt
        glass *= 1.0 - 0.55 * box(y, g0 + 1.02, g0 + 1.07, fy);
        vec3 c = mix(fascia, glass, inGlass);
        // LED şeritler: altta (bloğun üst sırası hizası) ve üstte
        float ledB = box(y, 0.26, 0.34, fy);
        float ledT = box(y, uH - 0.36, uH - 0.30, fy);
        c += vec3(0.95, 0.96, 1.0) * ledB + vec3(0.8, 0.82, 0.86) * ledT;
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
}

/**
 * Saha çevresi LED pano halkası: siyah-beyaz kayan reklam (yalnız kulüp/stadyum metni ve desen).
 * uv.x = yay (m, sahadan okunur yönde), uv.y = 0..1 (pano yüksekliği). Saha tarafı ekran, arka yüz koyu kasa.
 */
export function boardMaterial(tex: Texture, aspect: number) {
  return new ShaderMaterial({
    side: DoubleSide,
    toneMapped: false,
    uniforms: { uTex: { value: tex }, uTime: { value: 0 }, uAspect: { value: aspect } },
    vertexShader: `varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D uTex; uniform float uTime; uniform float uAspect; varying vec2 vUv; varying vec3 vP;
      void main(){
        float y = vUv.y;
        float inside = step(dot(cameraPosition.xz - vP.xz, normalize(vP.xz)), 0.0);
        float scr = smoothstep(0.06, 0.09, y) * (1.0 - smoothstep(0.91, 0.94, y));
        // sayfa sayfa akış: 9 sn'de bir 1.2 sn kayar
        float t = uTime / 9.0;
        float page = floor(t) + smoothstep(0.86, 1.0, fract(t));
        float x = vUv.x + page * uAspect * 0.25;
        float ty = (y - 0.09) / 0.82;
        float lum = texture2D(uTex, vec2(x / uAspect, ty)).r;
        // LED piksel ızgarası (uzakta söner, moiré yok)
        vec2 g = abs(fract(vec2(vUv.x / 0.025, y * 36.0)) - 0.5);
        float fw = fwidth(vUv.x / 0.025);
        float grid = mix(0.78 + 0.22 * step(max(g.x, g.y), 0.36), 0.9, smoothstep(0.25, 0.6, fw));
        vec3 c = vec3(0.012) + vec3(0.86) * lum * grid;
        c = mix(vec3(0.018, 0.018, 0.02), c, scr);
        c = mix(vec3(0.03, 0.031, 0.034), c, inside);
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
}

/** Seçili / hover koltuk halkası */
export const ringMaterial = () => new MeshBasicMaterial({ color: new Color(2.2, 2.2, 2.3), toneMapped: false, transparent: true, depthWrite: false, side: DoubleSide })
