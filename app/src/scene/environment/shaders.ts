/**
 * Çevre shader'ları. Hepsi lineer HDR çıkarır; ton eşleme PostFX'te (ACES).
 * Not: GLSL'de smoothstep(edge0, edge1) için edge0 < edge1 şart; azalan maskeler 1.0 - smoothstep(küçük, büyük, x).
 * uFade (0→1): çevre üretimi bitince arkadaki gökyüzü renginden yumuşak geçiş.
 */

const common = /* glsl */ `
/** ufuk pusu rengi — uzak arazi bu renge karışır; gök ufku bunun üstüne şehir ışığı bandı ekler */
// gece İstanbul mavi saati: zenit derin lacivert, ufuk petrol/lacivert; şehir ışığı yalnız ince sıcak bant
const vec3 HAZE = vec3(0.0080, 0.0140, 0.0230);
const vec3 ZENITH = vec3(0.0018, 0.0036, 0.0115);
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}
float hazeAmt(float d){ float k = d * 0.000215; return 1.0 - exp(-k*k*1.35 - d*0.00003); }
vec3 skyColor(vec3 d){
  float h = d.y;
  vec3 c = mix(HAZE, ZENITH, smoothstep(-0.01, 0.34, h));
  // şehir ışığı pusu: ufka yapışık ince sodyum bandı + çok sönük soğuk kubbe (kahverengi pus yok)
  float hh = max(h, 0.0);
  c += vec3(0.040, 0.017, 0.006) * exp(-hh * 70.0);
  c += vec3(0.0030, 0.0042, 0.0062) * exp(-hh * 7.0);
  return c;
}
`

export const skyVert = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`
export const skyFrag = /* glsl */ `
${common}
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d);
  vec2 p = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 700.0;
  vec2 cell = floor(p);
  float star = step(0.9975, hash(cell)) * (1.0 - smoothstep(0.0, 0.55, length(fract(p) - 0.5))) * smoothstep(0.15, 0.6, d.y);
  c += star * 0.05 * (0.5 + hash(cell + 3.1));
  gl_FragColor = vec4(c, 1.0);
}`

/** env map (PMREM) kaynağı: aynı gökyüzü + şehir ışık halkası */
export const envFrag = /* glsl */ `
${common}
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d);
  c += vec3(0.9, 0.5, 0.22) * 0.04 * exp(-abs(d.y + 0.02) * 30.0);
  if (d.y < -0.05) c = vec3(0.004, 0.0048, 0.0065) + vec3(0.04, 0.022, 0.010) * exp(d.y * 6.0);
  gl_FragColor = vec4(c, 1.0);
}`

export const worldVert = /* glsl */ `
varying vec3 vWorld; varying vec3 vN;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`

export const groundFrag = /* glsl */ `
${common}
uniform sampler2D uMap; uniform sampler2D uNear; uniform vec3 uMapB; uniform vec3 uNearB; uniform float uFade;
varying vec3 vWorld; varying vec3 vN;
void main(){
  vec2 muv = (vWorld.xz - uMapB.xy) / uMapB.z;
  vec4 m = texture2D(uMap, muv);
  if (m.r < 0.5) discard;
  vec3 col = vec3(0.0042, 0.0046, 0.0056) * (0.55 + 0.45 * vN.y);
  // ağaçlık / park dokusu (çok hafif)
  col *= 0.75 + 0.5 * vnoise(vWorld.xz * 0.08);
  // uzak şehir zemini: önceden bulanıklaştırılmış ışıma (A) — leke/blok değil, sis gibi
  col += vec3(1.0, 0.6, 0.32) * m.a * 0.010;
  // yakın: OSM yollarından ince sokak ışık hatları (R sodyum, G LED, B saray önü) + asfalt (A)
  vec2 nuv = (vWorld.xz - uNearB.xy) / uNearB.z;
  float inNear = step(0.0, nuv.x) * step(nuv.x, 1.0) * step(0.0, nuv.y) * step(nuv.y, 1.0);
  float edge = smoothstep(0.0, 0.06, min(min(nuv.x, 1.0 - nuv.x), min(nuv.y, 1.0 - nuv.y)));
  vec4 nt = texture2D(uNear, nuv) * inNear * edge;
  vec3 r = nt.rgb;
  col = mix(col, vec3(0.0105, 0.0105, 0.0110), nt.a);
  col += vec3(1.0, 0.46, 0.15) * r.r * 0.42 + vec3(0.62, 0.74, 1.0) * r.g * 0.36 + vec3(1.0, 0.6, 0.3) * r.b * 0.22;
  // stadyum ışığının çevreye taşması: yalnız kase dışında, yumuşak soğuk-beyaz
  float e = length(vWorld.xz / vec2(118.0, 92.0));
  float halo = smoothstep(0.97, 1.3, e) * exp(-(e - 1.0) * 1.5);
  col += vec3(0.62, 0.72, 0.9) * halo * 0.045;
  vec3 toFrag = vWorld - cameraPosition;
  float d = length(toFrag);
  col = mix(col, HAZE, hazeAmt(d));
  col = mix(skyColor(toFrag / d), col, uFade);
  gl_FragColor = vec4(col, 1.0);
}`

/** WATER_STEPS / WATER_GROW / WATER_FIRST: kalite kademesinden define olarak gelir */
export const waterFrag = /* glsl */ `
${common}
uniform sampler2D uMap; uniform vec3 uMapB; uniform float uTime; uniform float uFade;
varying vec3 vWorld;
float land(vec2 q){ return textureLod(uMap, (q - uMapB.xy) / uMapB.z, 0.0).r; }
void main(){
  if (land(vWorld.xz) > 0.5) discard;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 p = vWorld.xz;
  float t = uTime;
  // hafif dalga normalleri (mesafeyle sönümlenir)
  float att = 1.0 / (1.0 + dist * 0.0025);
  vec2 g = vec2(0.0);
  g += vec2(0.11, 0.05) * cos(dot(p, vec2(0.11, 0.05)) + t * 1.3) * 0.16;
  g += vec2(-0.07, 0.13) * cos(dot(p, vec2(-0.07, 0.13)) + t * 1.05) * 0.14;
  g += vec2(0.23, -0.17) * cos(dot(p, vec2(0.23, -0.17)) + t * 1.9) * 0.05;
  g += vec2(-0.31, -0.29) * cos(dot(p, vec2(-0.31, -0.29)) + t * 2.4) * 0.03;
  g *= att;
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  float ndv = max(dot(n, V), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, n);
  // ufka yapışık sodyum bandını sıyırarak yansıt (dalgalı su bandı dağıtır) → su kahverengi değil lacivert-petrol
  R.y = max(abs(R.y), 0.022);
  // gece göğü + şehir pus bandı yansıması: su asla saf siyah olmaz
  // koyu lacivert-petrol su gövdesi
  vec3 col = vec3(0.0012, 0.0030, 0.0046) + skyColor(R) * (0.10 + fres * 0.95);

  // karşı kıyı ışıklarının uzun titrek yansıma şeritleri:
  // kameradan bu noktaya gelen yatay ışını kıyıya (veya köprüye) kadar izle, oradaki ışığı örnekle
  vec2 dir = normalize(p - cameraPosition.xz);
  float wob = (vnoise(p * 0.035 + vec2(t * 0.25, -t * 0.18)) - 0.5) * 0.012 + g.x * 0.03;
  float cw = cos(wob), sw = sin(wob);
  dir = vec2(dir.x * cw - dir.y * sw, dir.x * sw + dir.y * cw);
  // piksel başına titreşimli başlangıç (interleaved gradient noise): adım bantlaşmasını kırar
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float tt = 2.0 + WATER_FIRST * ign, st = WATER_FIRST, hit = -1.0;
  for (int i = 0; i < WATER_STEPS; i++) {
    tt += st; st *= WATER_GROW;
    if (land(p + dir * tt) > 0.3) { hit = tt; break; }
  }
  if (hit > 0.0) {
    float a = hit - st / WATER_GROW, b = hit;
    for (int i = 0; i < 5; i++) { float m = 0.5 * (a + b); if (land(p + dir * m) > 0.3) b = m; else a = m; }
    vec2 h = p + dir * b;
    vec2 uv = (h - uMapB.xy) / uMapB.z;
    vec2 du = dir / uMapB.z;
    // kıyıyı sıyırarak geçen ışınlar (kıyının bittiği teğet doğrultu) sönümlenir: ekranda keskin dikey kesik olmasın
    vec2 sideV = vec2(-dir.y, dir.x) * (14.0 / uMapB.z);
    vec2 nrm = vec2(textureLod(uMap, uv + sideV, 1.0).r - textureLod(uMap, uv - sideV, 1.0).r,
                    textureLod(uMap, uv + du * 14.0, 1.0).r - textureLod(uMap, uv - du * 14.0, 1.0).r);
    float graze = smoothstep(0.08, 0.45, abs(nrm.y) / (length(nrm) + 1e-3));
    // kaynak: kıyıdan içeri birkaç örnek, 1. mip (≈12 m) → texel blokları yok
    float L = textureLod(uMap, uv + du * 3.0, 0.6).b * 0.45
            + textureLod(uMap, uv + du * 9.0, 0.8).b * 0.35
            + textureLod(uMap, uv + du * 18.0, 1.4).b * 0.30;
    L *= 1.5;
    // geniş, yumuşak ışıma (CPU'da bulanıklaştırılmış A kanalı)
    float wash = textureLod(uMap, uv + du * 40.0, 0.0).a;
    // erişim sınırına yumuşak sönüm (keskin kesik çizgi olmasın)
    float fall = graze * exp(-b / 650.0) * smoothstep(0.0, 10.0, b) * (1.0 - smoothstep(WATER_REACH * 0.55, WATER_REACH, b));
    // uzun titrek şerit: görüş ışını boyunca ince kırılma (ekranda yatay dalga parıltıları), yanlamasına sürekli
    vec2 side = vec2(-dir.y, dir.x);
    float al = dot(p, dir), sd = dot(p, side);
    // yanlamasına da kırık: kamera çevresinde düzenli halkalar (plak çizgisi) yerine kısa parıltı tireleri
    float r1 = vnoise(vec2(al * 0.42 - t * 1.5, sd * 0.32 + t * 0.08));
    float r2 = vnoise(vec2(al * 1.1 + t * 2.1, sd * 0.75 - t * 0.25));
    float chopHF = smoothstep(0.32, 0.86, r1 * 0.62 + r2 * 0.38 + g.x * 0.5);
    // mesafeyle antialias: frekans piksel ayak izini aşınca ortalamaya geç (kum gibi titreşme yok)
    // uzakta: ışık sütunları yanlamasına ayrık (dikey şeritler), boyuna çok yavaş değişir — düz "ışık perdesi" değil
    float fw = fwidth(al) * 1.1;
    float cols = smoothstep(0.38, 0.82, vnoise(vec2(sd * 0.13 + t * 0.04, al * 0.006 - t * 0.12)));
    float chop = mix(chopHF, cols * 0.34 + 0.03, smoothstep(0.35, 1.2, fw));
    vec3 tint = mix(vec3(1.0, 0.58, 0.26), vec3(0.78, 0.86, 1.0), step(0.86, hash(floor(h / 9.0))));
    col += tint * L * fall * chop * 2.4;
    col += vec3(1.0, 0.58, 0.28) * wash * graze * exp(-b / 1500.0) * (0.35 + 0.65 * chop) * 0.018 * smoothstep(0.0, 40.0, b);
  }
  col = mix(col, HAZE, hazeAmt(dist));
  col = mix(skyColor(-V), col, uFade);
  gl_FragColor = vec4(col, 1.0);
}`

export const buildingVert = /* glsl */ `
attribute vec2 aFace; attribute vec4 aInfo;
varying vec3 vWorld; varying vec3 vN; varying vec2 vFace; varying vec4 vInfo;
void main(){
  vWorld = position; vN = normal; vFace = aFace; vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`

/**
 * aFace: duvarda (cephe boyu m, sokak seviyesinden yükseklik m), çatıda (x, z).
 * aInfo: (tohum, aydınlık pencere olasılığı, tip, görünür yükseklik H).
 */
export const buildingFrag = /* glsl */ `
${common}
uniform float uFade;
varying vec3 vWorld; varying vec3 vN; varying vec2 vFace; varying vec4 vInfo;
void main(){
  float seed = vInfo.x, litP = vInfo.y, type = vInfo.z, H = vInfo.w;
  bool roof = vN.y > 0.5;
  // görüş hattı temizliği: kamera ile stadyum arasındaki binaları ditherla gizle.
  // Yalnız binanın tepesi kamera→stadyum görüş çizgisine yaklaşıyorsa (alçak binalar kalır, sahne zemine oturur).
  {
    vec2 c = cameraPosition.xz, p = vWorld.xz;
    float segL = length(c);
    if (segL > 200.0 && length(p) > 110.0) {
      vec2 d = c / segL;
      float t = clamp(dot(p, d), 0.0, segL);
      float lateral = length(p - d * t);
      float clearR = mix(60.0, 140.0, t / segL);
      float topY = roof ? vWorld.y : vWorld.y + (H - vFace.y);
      float lineY = 8.0 + (cameraPosition.y - 8.0) * (t / segL);
      float hide = (1.0 - smoothstep(clearR, clearR + 25.0, lateral)) * smoothstep(60.0, 160.0, t)
                 * smoothstep(lineY - 18.0, lineY - 4.0, topY);
      if (hide > hash(floor(gl_FragCoord.xy))) discard;
    }
  }
  float y = vFace.y;
  vec3 col;
  // stadyumdan gelen soğuk ışık (yakın cepheler)
  float sd = length(vWorld.xz);
  vec3 toS = normalize(vec3(-vWorld.x, 18.0 - vWorld.y, -vWorld.z));
  float spill = max(dot(vN, toS), 0.0) / (1.0 + pow(sd / 210.0, 2.0));
  // ince çatı kenarı çizgisi (parapet şehir ışığını yakalar) ve taban AO + sokak ışığı yıkaması
  float yw = max(fwidth(y), 0.001);
  float rimW = max(0.45, yw * 1.3);
  float rim = roof ? 0.0 : (1.0 - smoothstep(0.0, rimW, H - y)) * (0.45 / rimW);
  float ao = roof ? 1.0 : mix(0.25, 1.0, smoothstep(-0.2, 1.4, y));
  float streetWash = roof ? 0.0 : exp(-max(y, 0.0) / 3.5) * smoothstep(-0.3, 0.6, y);
  if (type < 0.5) {
    col = vec3(0.0080, 0.0086, 0.0108);
    if (roof) col *= 0.55;
    else {
      float s = seed * 91.7;
      col += vec3(1.0, 0.5, 0.2) * 0.014 * streetWash;
      col *= ao;
      vec3 em = vec3(0.0);
      if (y < 4.3) {
        // sokak seviyesi: dükkan vitrinleri (geniş cam, sıcak/beyaz)
        float cx = vFace.x / 5.4;
        float cell = floor(cx), fx = fract(cx);
        float pOn = min(0.3 + litP * 2.2, 0.88);
        float on = step(hash(vec2(cell, s)), pOn);
        float glass = smoothstep(0.05, 0.11, fx) * (1.0 - smoothstep(0.89, 0.95, fx))
                    * smoothstep(0.3, 0.55, y) * (1.0 - smoothstep(3.0, 3.35, y));
        float hc = hash(vec2(cell, s + 2.0));
        vec3 tint = hc < 0.5 ? vec3(1.0, 0.62, 0.30) : hc < 0.84 ? vec3(0.98, 0.92, 0.80) : vec3(0.72, 0.84, 1.0);
        vec3 pat = on * glass * tint * (0.9 + 0.9 * hash(vec2(cell, s + 5.0)));
        float aa = smoothstep(0.3, 0.85, fwidth(cx));
        vec3 avg = pOn * 0.75 * vec3(1.0, 0.72, 0.42) * glass;
        em = mix(pat, avg, aa) * 1.2;
      } else {
        vec2 gq = vec2(vFace.x / 3.7, (y - 4.3) / 3.25);
        vec2 cell = floor(gq), f = fract(gq);
        float r = hash(cell + s);
        float lit = step(r, litP) * step(1.0, H - y);
        float hc = hash(cell * 1.37 + s + 4.0);
        vec3 tint = hc < 0.62 ? vec3(1.0, 0.56, 0.24) : hc < 0.8 ? vec3(1.0, 0.42, 0.13) : hc < 0.93 ? vec3(0.74, 0.84, 1.0) : vec3(0.95, 0.93, 0.8);
        float inten = 0.35 + 1.3 * pow(hash(cell + s + 9.0), 2.5);
        float win = smoothstep(0.2, 0.27, f.x) * (1.0 - smoothstep(0.73, 0.8, f.x)) * smoothstep(0.24, 0.32, f.y) * (1.0 - smoothstep(0.76, 0.84, f.y));
        vec3 pat = lit * win * tint * inten * 1.1;
        vec3 avg = litP * 0.3 * vec3(1.0, 0.56, 0.26) * 0.8;
        vec2 fw = fwidth(gq);
        float aa = smoothstep(0.3, 0.85, max(fw.x, fw.y));
        em = mix(pat, avg, aa);
      }
      col += em;
      col += vec3(0.30, 0.30, 0.34) * 0.06 * rim;
    }
    col += vec3(0.55, 0.65, 0.85) * spill * 0.05;
  } else if (type < 1.5) {
    // saray / anıt: aşağıdan projektörle yıkanmış sıcak krem cephe
    vec3 cream = vec3(1.0, 0.60, 0.30);
    if (roof) col = vec3(0.022, 0.020, 0.022) + cream * 0.02;
    else {
      float hn = clamp(y / max(H, 1.0), 0.0, 1.0);
      float up = 0.30 + 0.85 * exp(-hn * 2.3);
      vec2 gq = vec2(vFace.x / 4.6, y / 5.4);
      vec2 f = fract(gq);
      float pil = 1.0 - smoothstep(0.0, 0.06, abs(f.x - 0.5) - 0.44);
      float arch = step(length((f - vec2(0.5, 0.62)) * vec2(1.0, 1.25)), 0.21);
      float win = max(step(0.32, f.x) * step(f.x, 0.68) * step(0.18, f.y) * step(f.y, 0.62), arch);
      vec3 facade = cream * up * (0.62 + 0.25 * pil);
      vec3 w = vec3(1.0, 0.66, 0.34) * (0.9 + 0.6 * hash(floor(gq) + seed * 7.0));
      vec2 fw = fwidth(gq);
      float aa = smoothstep(0.35, 0.9, max(fw.x, fw.y));
      col = mix(mix(facade, w, win * 0.85), facade * 1.05, aa);
      col *= 1.0 + 0.5 * smoothstep(0.93, 0.97, hn);
      col *= 0.55 * mix(0.45, 1.0, smoothstep(-0.2, 1.0, y));
      col += cream * 0.05 * rim;
    }
  } else {
    col = vec3(0.010, 0.011, 0.014);
  }
  vec3 toFrag = vWorld - cameraPosition;
  float d = length(toFrag);
  col = mix(col, HAZE, hazeAmt(d));
  col = mix(skyColor(toFrag / d), col, uFade);
  gl_FragColor = vec4(col, 1.0);
}`

export const lightsVert = /* glsl */ `
${common}
attribute vec3 color; attribute float aSize; attribute vec4 aMove;
uniform float uTime; uniform float uViewH; uniform float uMinPx; uniform float uFade;
varying vec3 vColor;
void main(){
  vec3 p = position;
  if (aMove.z > 0.0) p.xz += aMove.xy * mod(uTime * aMove.z, aMove.w);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = max(-mv.z, 1.0);
  float px = aSize * projectionMatrix[1][1] * uViewH * 0.5 / dist;
  float ps = max(px, uMinPx);
  float energy = pow(px / ps, 1.25);
  float tw = 0.85 + 0.15 * sin(uTime * (1.5 + hash(p.xz) * 3.0) + hash(p.zx) * 40.0);
  float fog = hazeAmt(dist);
  vColor = color * max(energy, 0.05) * tw * (1.0 - fog * 0.9) * uFade;
  gl_PointSize = min(ps * 4.0, 64.0);
  gl_Position = projectionMatrix * mv;
}`
export const lightsFrag = /* glsl */ `
varying vec3 vColor;
void main(){
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float core = 1.0 - smoothstep(0.12, 0.30, d);
  float halo = exp(-d * d * 7.0) * 0.16;
  vec3 c = vColor * (core + halo);
  if (core + halo < 0.004) discard;
  gl_FragColor = vec4(c, 1.0);
}`

/** stadyum meydanı: açık gri taş döşeme, lamba havuzları (G), cephe dibi sıcak yıkama (B) */
export const plazaFrag = /* glsl */ `
${common}
uniform sampler2D uPlaza; uniform sampler2D uNear; uniform vec3 uPlazaB; uniform vec3 uNearB; uniform float uFade;
varying vec3 vWorld; varying vec3 vN;
void main(){
  vec4 q = texture2D(uPlaza, (vWorld.xz - uPlazaB.xy) / uPlazaB.z);
  float a = smoothstep(0.25, 0.65, q.r);
  if (a < 0.01) discard;
  // 1.2 × 0.6 m döşeme derzleri; mesafeyle (fwidth) sönümlenir
  vec2 tq = vWorld.xz / vec2(1.2, 0.6);
  vec2 gq = abs(fract(tq) - 0.5) * 2.0;
  vec2 w = fwidth(tq) * 2.0;
  float near = 1.0 - smoothstep(0.15, 0.5, max(w.x, w.y));
  vec2 l = smoothstep(1.0 - max(w * 1.2, vec2(0.05)), vec2(1.0), gq);
  float joint = max(l.x, l.y) * near;
  float alb = (0.30 + 0.07 * vnoise(vWorld.xz * 0.3) + 0.05 * (hash(floor(tq)) - 0.5) * near) * (1.0 - 0.4 * joint);
  vec3 nt = texture2D(uNear, (vWorld.xz - uNearB.xy) / uNearB.z).rgb;
  // genel meydan aydınlığı (çok sayıda direk + stadyum) + direk altı havuzları
  vec3 illum = vec3(0.034, 0.031, 0.030)
    + vec3(1.0, 0.80, 0.58) * q.g * 0.30
    + vec3(1.0, 0.74, 0.48) * q.b * 0.50
    + (vec3(1.0, 0.5, 0.2) * nt.r + vec3(0.6, 0.75, 1.0) * nt.g) * 0.4;
  float e = length(vWorld.xz / vec2(118.0, 92.0));
  illum += vec3(0.62, 0.72, 0.9) * exp(-max(e - 1.0, 0.0) * 4.0) * 0.05;
  vec3 col = alb * illum;
  vec3 toFrag = vWorld - cameraPosition;
  float d = length(toFrag);
  col = mix(col, HAZE, hazeAmt(d));
  col = mix(skyColor(toFrag / d), col, uFade);
  gl_FragColor = vec4(col, a);
}`

/** ağaç kütleleri: instanced ikosahedron taç. aTree = (x, taç merkez y, z, yarıçap), aTree2 = (dikey oran, tohum) */
export const treeVert = /* glsl */ `
attribute vec4 aTree; attribute vec2 aTree2;
varying vec3 vWorld; varying vec3 vN; varying float vSeed;
void main(){
  vec3 n = normalize(position);
  vec3 pos = position * vec3(aTree.w, aTree.w * aTree2.x, aTree.w);
  pos.y = max(pos.y, -aTree.w * aTree2.x * 0.6);
  vWorld = aTree.xyz + pos;
  vN = normalize(n * vec3(1.0, 1.0 / aTree2.x, 1.0));
  vSeed = aTree2.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`
export const treeFrag = /* glsl */ `
${common}
uniform sampler2D uNear; uniform sampler2D uPlaza; uniform vec3 uNearB; uniform vec3 uPlazaB; uniform float uFade;
varying vec3 vWorld; varying vec3 vN; varying float vSeed;
void main(){
  vec3 leaf = mix(vec3(0.045, 0.095, 0.052), vec3(0.068, 0.105, 0.045), vSeed);
  float up = max(vN.y, 0.0);
  float tex = 0.6 + 0.8 * vnoise(vWorld.xz * 0.8 + vWorld.y * 0.9 + vSeed * 17.0);
  // gece göğü (soğuk, üstten) + sokak / meydan ışığı (sıcak, alttan)
  vec3 light = vec3(0.030, 0.040, 0.060) * (0.3 + 0.7 * up);
  vec2 nuv = (vWorld.xz - uNearB.xy) / uNearB.z;
  vec3 r = textureLod(uNear, nuv, 3.5).rgb;
  vec3 street = vec3(1.0, 0.5, 0.18) * r.r + vec3(0.6, 0.75, 1.0) * r.g + vec3(1.0, 0.6, 0.3) * r.b;
  vec2 puv = (vWorld.xz - uPlazaB.xy) / uPlazaB.z;
  if (puv.x > 0.0 && puv.x < 1.0 && puv.y > 0.0 && puv.y < 1.0) street += vec3(1.0, 0.78, 0.55) * textureLod(uPlaza, puv, 2.5).g * 0.7;
  light += street * 5.0 * (0.25 + 0.75 * (1.0 - up));
  // stadyumdan gelen soğuk ışık
  float sd = length(vWorld.xz);
  vec3 toS = normalize(vec3(-vWorld.x, 20.0 - vWorld.y, -vWorld.z));
  light += vec3(0.55, 0.65, 0.85) * max(dot(vN, toS), 0.0) / (1.0 + pow(sd / 180.0, 2.0)) * 0.5;
  vec3 col = leaf * tex * light;
  vec3 toFrag = vWorld - cameraPosition;
  float d = length(toFrag);
  col = mix(col, HAZE, hazeAmt(d));
  col = mix(skyColor(toFrag / d), col, uFade);
  gl_FragColor = vec4(col, 1.0);
}`
