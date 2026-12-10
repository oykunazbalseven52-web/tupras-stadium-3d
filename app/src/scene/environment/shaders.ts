/** Çevre shader'ları. Hepsi lineer HDR çıkarır; ton eşleme PostFX'te (ACES). */

/** ufuk pusu rengi — gökyüzü ufku ile aynı olmalı ki uzak arazi göğe karışsın */
const common = /* glsl */ `
const vec3 HAZE = vec3(0.025, 0.022, 0.025);
const vec3 ZENITH = vec3(0.0006, 0.0010, 0.0034);
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}
float hazeAmt(float d){ float k = d * 0.000215; return 1.0 - exp(-k*k*1.35 - d*0.00003); }
vec3 skyColor(vec3 d){
  float h = d.y;
  vec3 c = mix(HAZE, ZENITH, smoothstep(-0.01, 0.30, h));
  c += vec3(0.048, 0.027, 0.012) * exp(-max(h, 0.0) * 32.0);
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
  float star = step(0.9975, hash(cell)) * smoothstep(0.55, 0.0, length(fract(p) - 0.5)) * smoothstep(0.15, 0.6, d.y);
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
  c += vec3(0.9, 0.5, 0.22) * 0.06 * exp(-abs(d.y + 0.02) * 30.0);
  if (d.y < -0.05) c = vec3(0.006, 0.005, 0.005) + vec3(0.06,0.035,0.016) * exp(d.y * 6.0);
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
uniform sampler2D uMap; uniform sampler2D uNear; uniform vec3 uMapB; uniform vec3 uNearB;
varying vec3 vWorld; varying vec3 vN;
void main(){
  vec4 m = texture2D(uMap, (vWorld.xz - uMapB.xy) / uMapB.z);
  if (m.r < 0.5) discard;
  vec3 col = vec3(0.0042, 0.0046, 0.0056) * (0.55 + 0.45 * vN.y);
  // ağaçlık / park dokusu (çok hafif)
  col *= 0.75 + 0.5 * vnoise(vWorld.xz * 0.08);
  vec2 nuv = (vWorld.xz - uNearB.xy) / uNearB.z;
  float inNear = step(0.0, nuv.x) * step(nuv.x, 1.0) * step(0.0, nuv.y) * step(nuv.y, 1.0);
  float edge = smoothstep(0.0, 0.08, min(min(nuv.x, 1.0 - nuv.x), min(nuv.y, 1.0 - nuv.y)));
  float pool = mix(m.g * 0.45, texture2D(uNear, nuv).r, inNear * edge);
  col += vec3(1.0, 0.40, 0.12) * pool * 0.12;
  // stadyum ışığının çevreye taşması: yalnız kase dışında, yumuşak soğuk-beyaz
  float e = length(vWorld.xz / vec2(118.0, 92.0));
  float halo = smoothstep(0.97, 1.3, e) * exp(-(e - 1.0) * 1.5);
  col += vec3(0.62, 0.72, 0.9) * halo * 0.045;
  float d = length(cameraPosition - vWorld);
  col = mix(col, HAZE, hazeAmt(d));
  gl_FragColor = vec4(col, 1.0);
}`

export const waterFrag = /* glsl */ `
${common}
uniform sampler2D uMap; uniform vec3 uMapB; uniform float uTime;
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
  R.y = abs(R.y);
  vec3 col = vec3(0.0016, 0.0024, 0.0038) + skyColor(R) * fres * 1.15;

  // karşı kıyı ışıklarının uzun titrek yansıma şeritleri:
  // kameradan bu noktaya gelen yatay ışını kıyıya kadar izle, kıyıdaki ışığı örnekle
  vec2 dir = normalize(p - cameraPosition.xz);
  float wob = (vnoise(p * 0.035 + vec2(t * 0.25, -t * 0.18)) - 0.5) * 0.012 + g.x * 0.03;
  float cw = cos(wob), sw = sin(wob);
  dir = vec2(dir.x * cw - dir.y * sw, dir.x * sw + dir.y * cw);
  float tt = 2.0, st = 5.0, hit = -1.0;
  for (int i = 0; i < 28; i++) {
    tt += st; st *= 1.16;
    if (land(p + dir * tt) > 0.5) { hit = tt; break; }
  }
  if (hit > 0.0) {
    float a = hit - st / 1.16, b = hit;
    for (int i = 0; i < 4; i++) { float m = 0.5 * (a + b); if (land(p + dir * m) > 0.5) b = m; else a = m; }
    vec2 h = p + dir * b;
    vec2 uv = (h - uMapB.xy) / uMapB.z;
    vec2 du = dir / uMapB.z;
    float L = textureLod(uMap, uv + du * 3.0, 0.0).b + 0.7 * textureLod(uMap, uv + du * 11.0, 0.0).b + 0.4 * textureLod(uMap, uv - du * 2.0, 0.0).b;
    float fall = exp(-b / 650.0) * smoothstep(0.0, 12.0, b);
    vec2 side = vec2(-dir.y, dir.x);
    float chop = vnoise(vec2(dot(p, dir) * 0.11 - t * 1.1, dot(p, side) * 0.22 + t * 0.2));
    chop = 0.06 + 0.94 * smoothstep(0.35, 0.85, chop);
    vec3 tint = mix(vec3(1.0, 0.55, 0.22), vec3(0.72, 0.84, 1.0), step(0.8, hash(floor(h / 22.0))));
    col += tint * L * fall * chop * 1.8;
  }
  col = mix(col, HAZE, hazeAmt(dist));
  gl_FragColor = vec4(col, 1.0);
}`

export const buildingVert = /* glsl */ `
attribute vec2 aFace; attribute vec4 aInfo;
varying vec3 vWorld; varying vec3 vN; varying vec2 vFace; varying vec4 vInfo;
void main(){
  vWorld = position; vN = normal; vFace = aFace; vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`

export const buildingFrag = /* glsl */ `
${common}
varying vec3 vWorld; varying vec3 vN; varying vec2 vFace; varying vec4 vInfo;
void main(){
  float seed = vInfo.x, litP = vInfo.y, type = vInfo.z, H = vInfo.w;
  // görüş hattı temizliği: kamera ile stadyum arasındaki binaları ditherla gizle
  {
    vec2 c = cameraPosition.xz, p = vWorld.xz;
    float segL = length(c);
    if (segL > 200.0 && length(p) > 110.0) {
      vec2 d = c / segL;
      float t = clamp(dot(p, d), 0.0, segL);
      float lateral = length(p - d * t);
      float clearR = mix(60.0, 140.0, t / segL);
      float hide = smoothstep(clearR + 25.0, clearR, lateral) * smoothstep(60.0, 160.0, t);
      if (hide > hash(floor(gl_FragCoord.xy))) discard;
    }
  }
  bool roof = vN.y > 0.5;
  vec3 col;
  // stadyumdan gelen soğuk ışık (yakın cepheler)
  float sd = length(vWorld.xz);
  vec3 toS = normalize(vec3(-vWorld.x, 18.0 - vWorld.y, -vWorld.z));
  float spill = max(dot(vN, toS), 0.0) / (1.0 + pow(sd / 210.0, 2.0));
  if (type < 0.5) {
    col = vec3(0.0075, 0.0082, 0.0105);
    if (roof) col *= 0.55;
    else {
      vec2 cs = vec2(3.7, 3.25);
      vec2 gq = vFace / cs;
      vec2 cell = floor(gq), f = fract(gq);
      float s = seed * 91.7;
      float r = hash(cell + s);
      float shop = step(cell.y, 0.5);
      float lp = mix(litP, min(litP * 2.6 + 0.15, 0.9), shop);
      float lit = step(r, lp) * step(1.0, H - vFace.y);
      float hc = hash(cell * 1.37 + s + 4.0);
      vec3 tint = hc < 0.62 ? vec3(1.0, 0.56, 0.24) : hc < 0.8 ? vec3(1.0, 0.42, 0.13) : hc < 0.93 ? vec3(0.74, 0.84, 1.0) : vec3(0.95, 0.93, 0.8);
      float inten = 0.35 + 1.3 * pow(hash(cell + s + 9.0), 2.5);
      float win = smoothstep(0.2, 0.27, f.x) * smoothstep(0.8, 0.73, f.x) * smoothstep(0.24, 0.32, f.y) * smoothstep(0.84, 0.76, f.y);
      vec3 pat = lit * win * tint * inten * 1.1;
      vec3 avg = lp * 0.3 * vec3(1.0, 0.56, 0.26) * 0.8;
      vec2 fw = fwidth(gq);
      float aa = smoothstep(0.3, 0.85, max(fw.x, fw.y));
      col += mix(pat, avg, aa);
    }
    col += vec3(0.55, 0.65, 0.85) * spill * 0.05;
  } else if (type < 1.5) {
    // saray / anıt: aşağıdan projektörle yıkanmış sıcak krem cephe
    vec3 cream = vec3(1.0, 0.60, 0.30);
    if (roof) col = vec3(0.022, 0.020, 0.022) + cream * 0.02;
    else {
      float hn = clamp(vFace.y / max(H, 1.0), 0.0, 1.0);
      float up = 0.30 + 0.85 * exp(-hn * 2.3);
      vec2 gq = vec2(vFace.x / 4.6, vFace.y / 5.4);
      vec2 f = fract(gq);
      float pil = smoothstep(0.06, 0.0, abs(f.x - 0.5) - 0.44);
      float arch = step(length((f - vec2(0.5, 0.62)) * vec2(1.0, 1.25)), 0.21);
      float win = max(step(0.32, f.x) * step(f.x, 0.68) * step(0.18, f.y) * step(f.y, 0.62), arch);
      vec3 facade = cream * up * (0.62 + 0.25 * pil);
      vec3 w = vec3(1.0, 0.66, 0.34) * (0.9 + 0.6 * hash(floor(gq) + seed * 7.0));
      vec2 fw = fwidth(gq);
      float aa = smoothstep(0.35, 0.9, max(fw.x, fw.y));
      col = mix(mix(facade, w, win * 0.85), facade * 1.05, aa);
      col *= 1.0 + 0.5 * smoothstep(0.93, 0.97, hn);
      col *= 0.55;
    }
  } else {
    col = vec3(0.010, 0.011, 0.014) + vec3(0.6, 0.65, 0.8) * max(vN.y, 0.0) * 0.0;
  }
  float d = length(cameraPosition - vWorld);
  col = mix(col, HAZE, hazeAmt(d));
  gl_FragColor = vec4(col, 1.0);
}`

export const lightsVert = /* glsl */ `
${common}
attribute vec3 color; attribute float aSize; attribute vec4 aMove;
uniform float uTime; uniform float uViewH; uniform float uMinPx;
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
  vColor = color * max(energy, 0.05) * tw * (1.0 - fog * 0.92);
  gl_PointSize = min(ps * 4.0, 64.0);
  gl_Position = projectionMatrix * mv;
}`
export const lightsFrag = /* glsl */ `
varying vec3 vColor;
void main(){
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float core = smoothstep(0.30, 0.12, d);
  float halo = exp(-d * d * 7.0) * 0.16;
  vec3 c = vColor * (core + halo);
  if (core + halo < 0.004) discard;
  gl_FragColor = vec4(c, 1.0);
}`
