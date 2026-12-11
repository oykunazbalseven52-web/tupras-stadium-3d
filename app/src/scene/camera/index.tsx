import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CatmullRomCurve3, MathUtils, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import gsap from 'gsap'
import { useStore, type Phase } from '../../store'
import { getBlockAnchor, getSeatTransform } from '../stadium/api'
import { getBlock } from '../../data/blocks'
import { FACADE, ROOF, TIERS, ringPoint, roofOuterY, roofY, rowD, rowY } from '../stadium/layout'
import { WORLD } from '../../config/world'

/*
 * CameraDirector — sinematik kamera yönetmeni (Tur 2).
 *  - Sabit modda (overview / seatmap / seat) taban poz canlıdır: idle nefes, parallax, sürükleme, bakınma.
 *  - Overview kadrajı çözücüyle kurulur: bakış eğimi ufku ekranın üst ~%22'sine koyar, mesafe ise stadyum
 *    gövdesinin (cephe + çatı halkası) ekranın alt-orta bölgesine sığacağı en küçük değerdir. Sürüklemede de
 *    her kare yeniden çözülür → stadyum kadrajdan çıkmaz.
 *  - Seatmap: bloğun köşe noktaları ekran kutusuna sığdırılır; dikeyde blok üst yarıya kaydırılır (UI kartı altta).
 *  - Geçişler: konum CatmullRom yolundan (kase profiline göre güvenli koridor: çatı açıklığından in/çık,
 *    çatı altında sıra yüzeyinin üstünde kal), yönelim yaw/pitch enterpolasyonuyla (üstten geçişte takla yok).
 *  - Intro: Boğaz suyunun alçak üstünden kıyıya yükselen, stadyumun yanından süzülüp overview'a oturan uçuş.
 */

type Mode = 'overview' | 'seatmap' | 'seat'
type Kind = 'generic' | 'toSeatmap' | 'toOverview' | 'toSeat' | 'fromSeat'

const DEG = Math.PI / 180
const UP = new Vector3(0, 1, 0)

// --- Overview --------------------------------------------------------------
/** Yörünge merkezi (stadyum gövdesinin ortası) */
const ORBIT_CENTER = new Vector3(0, 10, 0)
/** Intro uçuşunda kıyıdan sonra bakılan nokta */
const INTRO_FOCUS = new Vector3(0, 14, 0)
/** overview yatay açısı = Boğaz yönü + bu ofset (kara tarafından Boğaz'a 3/4 bakış) */
const OVERVIEW_AZ_OFFSET = Math.PI + 0.18
const OV = {
  elevDesk: 19 * DEG,
  elevPort: 28 * DEG,
  horizonDesk: 0.55, // ufuk NDC y (0.55 → ekranın üstünden %22.5)
  horizonPort: 0.5,
  boxX: 0.9,
  boxXPort: 0.96, // dikeyde stadyum genişliğin ~%90+'ını doldurur
  boxBottom: -0.86,
  boxBottomPort: -0.76, // alttaki UI kartının üstünde kalır → stadyum ekranın orta-alt yarısında
  topGap: 0.1, // stadyum üstü ile ufuk arası (NDC) — Boğaz şeridi
  minR: 140,
  maxR: 1500,
  horizonDist: 4000, // görünür ufuk mesafesi (ufuk alçalması için)
}
const _cPos = new Vector3()
const _cTgt = new Vector3()
const smoothstep01 = (x: number) => x * x * (3 - 2 * x)
const ZOOM_MIN = 0.5
const ZOOM_MAX = 1.3
/** iç görünümde ek yükseklik açısı: tribünler ve saha yukarıdan net */
const INTERIOR_EL = 24 * DEG
/** kuş bakışı: neredeyse dik (sürükleme ile en fazla ~86°) */
const TOP_EL = 60 * DEG
const DRAG_EL_MIN = -5 * DEG
const DRAG_EL_MAX = 14 * DEG

// --- Seatmap / seat --------------------------------------------------------
const SM_ELEV = 62 * DEG
/** Tur 2 sözleşmesi: göz = oturak yüzeyi + 0.78 m */
const SEAT_EYE_H = 0.78
const SEAT_YAW_LIMIT = 60 * DEG
const SEAT_PITCH_LIMIT = 25 * DEG

const DUR = {
  intro: 5.8,
  introSkip: 0.8,
  toSeatmap: 1.8,
  toSeat: 2.4,
  seatToSeatmap: 2.0,
  toOverview: 1.8,
  generic: 1.4,
}

const easePos = gsap.parseEase('power3.inOut')
const easeTarget = gsap.parseEase('power2.inOut')
const easeIntro = gsap.parseEase('sine.out')

const modeOf = (p: Phase): Mode => (p === 'seat' ? 'seat' : p === 'seatmap' || p === 'block' ? 'seatmap' : 'overview')
const smooth = (k: number, dt: number) => 1 - Math.exp(-k * dt)
/** Sınırın dışına doğru hareket edildikçe artan direnç (1 → ~0.1) */
const rubber = (v: number, d: number, lo: number, hi: number) => {
  const over = d > 0 ? v - hi : d < 0 ? lo - v : 0
  return over <= 0 ? 1 : 1 / (1 + over / (1.5 * DEG))
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const portraitK = (aspect: number) => MathUtils.clamp((1.2 - aspect) / 0.6, 0, 1) // 0 yatay, 1 dikey

// Stadyum gövdesi (kadraj çözücüsü için): cephe tabanı, çatı dış halkası, çatı iç kenarı
const HULL: Vector3[] = []
{
  const r = [0, 0, 0, 0]
  const N = 28
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2
    ringPoint(th, FACADE.pillarD + 3.5, r)
    HULL.push(new Vector3(r[0], 0, r[1]))
    ringPoint(th, ROOF.outerD + 1, r)
    HULL.push(new Vector3(r[0], roofOuterY(th) + ROOF.ringH / 2 + 0.6, r[1]))
    ringPoint(th, ROOF.innerD, r)
    HULL.push(new Vector3(r[0], roofY(th, ROOF.innerD) + 1.2, r[1]))
  }
}

const _r = [0, 0, 0, 0]
function profilePt(theta: number, d: number, y: number, out: Vector3) {
  ringPoint(theta, d, _r)
  return out.set(_r[0], y, _r[1])
}
/** Çatı iç kenarında alt yüz (kafes + bakım yolu dahil) */
const roofUnder = (th: number) => roofY(th, ROOF.innerD) - 2.8
/** Çatı iç kenarı üst yüzü (yastık kabarması dahil) */
const roofTop = (th: number) => roofY(th, ROOF.innerD) + 1.6

export function CameraDirector() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const gl = useThree((s) => s.gl)

  // Tüm durum tek ref'te: render tetiklemez, useFrame'de allocation yok.
  const st = useRef<ReturnType<typeof createState> | null>(null)
  if (!st.current) st.current = createState()
  if (import.meta.env.DEV) (window as unknown as { __cam?: unknown }).__cam = st.current

  useEffect(() => {
    const s = st.current!
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    s.reduced = reduced.matches
    const onRM = (e: MediaQueryListEvent) => (s.reduced = e.matches)
    reduced.addEventListener('change', onRM)

    const el = gl.domElement
    el.style.touchAction = 'none'

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        s.mouseX = (e.clientX / window.innerWidth) * 2 - 1
        s.mouseY = -((e.clientY / window.innerHeight) * 2 - 1)
        if (s.mode === 'seat' && !s.lookDrag) {
          s.lookTX = s.mouseX
          s.lookTY = s.mouseY
        }
      }
      if (s.lookDrag && e.pointerId === s.dragId) {
        // dokunmatik bakınma: basılı sürükleme farkı (içerik parmağı izler)
        const dx = (e.clientX - s.lastX) / (window.innerWidth * 0.5)
        const dy = (e.clientY - s.lastY) / (window.innerHeight * 0.5)
        s.lookTX = MathUtils.clamp(s.lookBaseX - dx * 0.9, -1, 1)
        s.lookTY = MathUtils.clamp(s.lookBaseY + dy * 0.9, -1, 1)
        return
      }
      if (s.dragging && e.pointerId === s.dragId) {
        const dx = e.clientX - s.lastX
        const dy = e.clientY - s.lastY
        s.lastX = e.clientX
        s.lastY = e.clientY
        const now = e.timeStamp
        const dtE = Math.max(4, now - s.lastT) / 1000
        s.lastT = now
        const k = 0.0038
        const da = -dx * k
        const de = dy * k * 0.6
        // sınır dışında lastik direnci (sert duvar yok)
        s.dragAzT += da // yatayda sınırsız: 360° tur
        s.dragElT += de * rubber(s.dragElT, de, DRAG_EL_MIN, DRAG_EL_MAX)
        // hız: olay zamanına göre, alçak geçiren (düzensiz olay aralıklarında fırlatma olmaz)
        s.velAz += (da / dtE - s.velAz) * 0.35
        s.velEl += (de / dtE - s.velEl) * 0.35
      }
    }
    const onDown = (e: PointerEvent) => {
      if (s.tween || s.intro.active) return
      if (s.mode === 'seat') {
        if (e.pointerType === 'mouse') return
        s.lookDrag = true
        s.dragId = e.pointerId
        s.lastX = e.clientX
        s.lastY = e.clientY
        s.lookBaseX = s.lookTX
        s.lookBaseY = s.lookTY
        return
      }
      if (s.mode !== 'overview') return
      s.dragging = true
      s.dragId = e.pointerId
      s.lastX = e.clientX
      s.lastY = e.clientY
      s.lastT = e.timeStamp
      s.velAz = s.velEl = 0
      s.dragAzT = s.dragAz
      s.dragElT = s.dragEl
      el.style.cursor = 'grabbing'
    }
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== s.dragId) return
      if (s.dragging) {
        // bırakmadan önce durduysa savrulma yok; hız sınırlı
        if (e.timeStamp - s.lastT > 70) s.velAz = s.velEl = 0
        s.velAz = MathUtils.clamp(s.velAz, -1.2, 1.2)
        s.velEl = MathUtils.clamp(s.velEl, -0.6, 0.6)
        el.style.cursor = ''
      }
      s.dragging = s.lookDrag = false
    }
    const onWheel = (e: WheelEvent) => {
      if (s.mode !== 'overview' || s.tween || s.intro.active) return
      e.preventDefault()
      const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      s.zoomT = MathUtils.clamp(s.zoomT * Math.exp(d * 0.0012), ZOOM_MIN, ZOOM_MAX)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    const onSkip = () => skipIntro(s)
    window.addEventListener('pointermove', onMove)
    el.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('stadium:skip-intro', onSkip)

    const unsub = useStore.subscribe((state, prev) => {
      if (state.phase === prev.phase) return
      if (prev.phase === 'intro') {
        // UI intro'yu erken bitirdiyse uçuşu hızlandır
        if (s.intro.active) skipIntro(s)
        return
      }
      startTransition(s, camera, state.phase)
    })

    const phase0 = useStore.getState().phase
    if (phase0 === 'intro') startIntro(s, camera)
    else snapTo(s, camera, modeOf(phase0))

    return () => {
      unsub()
      s.tween?.kill()
      s.tween = null
      s.intro.active = false
      reduced.removeEventListener('change', onRM)
      window.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('wheel', onWheel)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('stadium:skip-intro', onSkip)
    }
  }, [camera, gl])

  useFrame((_, rawDt) => {
    const s = st.current!
    const dt = Math.min(rawDt, 0.05)
    s.time += dt
    const aspect = camera.aspect || 1
    const amp = s.reduced ? 0 : 1

    // Girdi yumuşatma (parallax yalnız fare; reduced-motion'da kapalı)
    const pk = smooth(3, dt)
    s.parX += (s.mouseX * amp - s.parX) * pk
    s.parY += (s.mouseY * amp - s.parY) * pk
    if (!s.dragging) {
      s.dragAzT += s.velAz * dt
      s.dragElT += s.velEl * dt
      const damp = Math.exp(-5 * dt)
      s.velAz *= damp
      s.velEl *= damp
      // sınır dışındaysa yaya geri dön
      const sk = smooth(7, dt)
      const ce = MathUtils.clamp(s.dragElT, DRAG_EL_MIN, DRAG_EL_MAX)
      if (ce !== s.dragElT) { s.dragElT += (ce - s.dragElT) * sk; s.velEl *= 0.5 }
    }
    // iç görünüm ve tekerlek yakınlaştırması yumuşak
    const view = useStore.getState().view
    const vk = smooth(2.5, dt)
    s.elAdd += ((view === 'top' ? TOP_EL : view === 'interior' ? INTERIOR_EL : 0) - s.elAdd) * vk
    // iç ve kuş bakışında bakış ufuktan stadyum merkezine döner
    s.topMix += ((view === 'normal' ? 0 : 1) - s.topMix) * vk
    s.inMix += ((view === 'interior' ? 1 : 0) - s.inMix) * smooth(1.6, dt)
    s.zoom += (s.zoomT - s.zoom) * smooth(8, dt)
    // kamera hedefe yumuşak yaklaşır: olay titremesi kareye taşınmaz
    const dk = smooth(14, dt)
    s.dragAz += (s.dragAzT - s.dragAz) * dk
    // birlikte sar: tam turlarda sayı büyümesin (fark korunur, görüntü değişmez)
    if (Math.abs(s.dragAz) > Math.PI * 2) {
      const w = Math.sign(s.dragAz) * Math.PI * 2
      s.dragAz -= w
      s.dragAzT -= w
    }
    s.dragEl += (s.dragElT - s.dragEl) * dk
    if (s.mode === 'seat' && !s.tween) {
      const lk = smooth(4, dt)
      s.lookYaw += (-s.lookTX * SEAT_YAW_LIMIT - s.lookYaw) * lk
      s.lookPitch += (s.lookTY * SEAT_PITCH_LIMIT - s.lookPitch) * lk
    }

    const liveMode = s.tween || s.intro.active ? s.toMode : s.mode
    livePose(s, liveMode, aspect, s.livePos, s.liveTarget)
    // saha ortasında daha geniş açı: iki tribün katı birlikte görünsün
    const liveFov = fovFor(liveMode, aspect) + (liveMode === 'overview' ? smoothstep01(s.inMix) * 22 : 0)

    let near = nearFor(s.mode)
    if (s.intro.active) {
      const it = s.intro
      if (it.pending > 0) it.pending--
      else {
        it.clock += dt
        if (it.skipping) {
          it.skipClock += dt
          const k = Math.min(1, it.skipClock / DUR.introSkip)
          s.ep = it.skipEp0 + (1 - it.skipEp0) * (1 - (1 - k) * (1 - k))
        } else s.ep = easeIntro(Math.min(1, it.clock / it.dur))
      }
      const ep = s.ep
      s.curve.getPointAt(ep, s.pos)
      s.tmp.subVectors(s.livePos, s.snapEnd).multiplyScalar(ep)
      s.pos.add(s.tmp)
      // bakış: önce Boğaz boyunca ileri, kıyıya yaklaşırken stadyuma, sonda overview hedefine
      const a = MathUtils.smoothstep(ep, 0.16, 0.5)
      const b = MathUtils.smoothstep(ep, 0.6, 1)
      introBridge(s.tmp)
      s.target.lerpVectors(s.tmp, INTRO_FOCUS, a).lerp(s.liveTarget, b)
      s.fov = MathUtils.lerp(s.startFov, liveFov, ep)
      near = nearFor('overview')
      if (ep >= 1 && it.pending === 0) finishIntro(s)
    } else if (s.tween) {
      const p = s.progress
      // üst kat dalışı: T çatı izdüşümünde, çatı faz değişiminde görünür olur → T'den hızlı ayrıl, bakışı erken açıklığa çevir
      const fast = s.kind === 'toSeat' && s.smD > -1
      const ep = fast ? easeTarget(p) : easePos(p)
      const et = easeTarget(Math.min(1, p * 1.12))
      s.curve.getPointAt(ep, s.pos)
      s.tmp.subVectors(s.livePos, s.snapEnd).multiplyScalar(ep)
      s.pos.add(s.tmp)
      // yönelim: yaw/pitch enterpolasyonu (canlı varış yönüyle)
      s.tmp.subVectors(s.liveTarget, s.livePos)
      const yaw1 = Math.atan2(s.tmp.x, s.tmp.z)
      const pitch1 = Math.asin(MathUtils.clamp(s.tmp.y / (s.tmp.length() || 1), -1, 1))
      let yaw: number
      let pitch: number
      if (s.kind === 'toOverview' || s.kind === 'fromSeat') {
        // dönüş: bakış hedefi yol boyunca blok / stadyum merkezine kilitli; yaw her zaman en kısa yoldan
        const over = s.kind === 'toOverview'
        s.tmp.copy(s.blockCenter)
        if (over) s.tmp.lerp(ORBIT_CENTER, MathUtils.smoothstep(p, 0, 0.75))
        s.tmp.sub(s.pos)
        const hd = Math.hypot(s.tmp.x, s.tmp.z)
        const yawL = hd > 4 ? Math.atan2(s.tmp.x, s.tmp.z) : s.yaw0
        const pitchL = Math.atan2(s.tmp.y, Math.max(hd, 1e-3))
        const wl = over ? MathUtils.smoothstep(et, 0, 0.3) : MathUtils.smoothstep(et, 0.12, 0.6)
        const we = MathUtils.smoothstep(et, over ? 0.55 : 0.7, 1)
        const yawA = s.yaw0 + wrap(yawL - s.yaw0) * wl
        const yawE = s.yaw0 + s.yawDelta0 + wrap(yaw1 - s.yaw1Snap)
        yaw = yawA + wrap(yawE - yawA) * we
        pitch = MathUtils.lerp(MathUtils.lerp(s.pitch0, pitchL, wl), pitch1, we)
        pitch = MathUtils.clamp(pitch - s.pitchDip * Math.sin(Math.PI * we), -84 * DEG, 60 * DEG)
      } else {
        const w = s.kind === 'toSeat' ? MathUtils.smoothstep(et, fast ? 0 : 0.15, fast ? 0.6 : 0.9) : et
        yaw = s.yaw0 + (s.yawDelta0 + wrap(yaw1 - s.yaw1Snap)) * w
        pitch = MathUtils.clamp(MathUtils.lerp(s.pitch0, pitch1, w) - s.pitchDip * Math.sin(Math.PI * w), -84 * DEG, 60 * DEG)
      }
      const cp = Math.cos(pitch)
      s.target.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp).multiplyScalar(30).add(s.pos)
      const bump = s.reduced ? 0 : s.fovBump * Math.sin(Math.PI * ep) * (1 - ep * 0.35)
      s.fov = MathUtils.lerp(s.startFov, liveFov, ep) + bump
      near = Math.min(nearFor(s.fromMode), nearFor(s.toMode))
    } else {
      s.pos.copy(s.livePos)
      s.target.copy(s.liveTarget)
      s.fov += (liveFov - s.fov) * smooth(5, dt)
    }

    camera.position.copy(s.pos)
    if (Math.abs(camera.fov - s.fov) > 1e-3 || camera.near !== near) {
      camera.fov = s.fov
      camera.near = near
      camera.updateProjectionMatrix()
    }

    // Yönelim: dik bakışta up = ileri yatay yön (tepeden geçişte takla/dejenerasyon yok)
    s.dir.subVectors(s.target, s.pos).normalize()
    const hl = Math.hypot(s.dir.x, s.dir.z)
    if (hl > 0.02) s.lastH.set(s.dir.x / hl, 0, s.dir.z / hl)
    const v = MathUtils.smoothstep(-s.dir.y, 0.8, 0.98)
    s.up.copy(UP).multiplyScalar(1 - v).addScaledVector(s.lastH, v).normalize()
    s.mat.lookAt(s.pos, s.target, s.up)
    s.qDesired.setFromRotationMatrix(s.mat)
    if (s.snapOrient) {
      camera.quaternion.copy(s.qDesired)
      s.snapOrient = false
    } else camera.quaternion.slerp(s.qDesired, smooth(s.tween || s.intro.active ? 22 : 14, dt))
  })

  return null
}

// ---------------------------------------------------------------------------

function createState() {
  const curve = new CatmullRomCurve3([new Vector3(), new Vector3(1, 0, 0), new Vector3(2, 0, 0)], false, 'centripetal')
  return {
    mode: 'overview' as Mode,
    fromMode: 'overview' as Mode,
    toMode: 'overview' as Mode,
    kind: 'generic' as Kind,
    tween: null as gsap.core.Tween | null,
    progress: 0,
    ep: 0,
    intro: { active: false, pending: 0, clock: 0, dur: DUR.intro, skipping: false, skipClock: 0, skipEp0: 0 },
    introDone: false,
    reduced: false,
    time: 0,
    snapOrient: false,
    // poz
    pos: new Vector3(),
    target: new Vector3().copy(ORBIT_CENTER),
    fov: 40,
    startFov: 40,
    fovBump: 0,
    snapEnd: new Vector3(),
    endTargetSnap: new Vector3(),
    livePos: new Vector3(),
    liveTarget: new Vector3(),
    curve,
    // yönelim enterpolasyonu
    yaw0: 0,
    pitch0: 0,
    yaw1Snap: 0,
    yawDelta0: 0,
    pitchDip: 0,
    // blok / koltuk önbelleği
    blockId: '' as string,
    blockTheta: 0,
    blockCenter: new Vector3(),
    blockOutward: new Vector3(1, 0, 0),
    blockPts: Array.from({ length: 6 }, () => new Vector3()),
    smPos: new Vector3(0, 120, 0),
    smTarget: new Vector3(),
    smAspect: -1,
    ovCache: { aspect: -1, fov: -1, az: 0, el: 0, tm: 0, R: 400, Rs: -1 },
    smD: 0, // seatmap kamerasının blok profilindeki d (ön kenardan dışarı)
    seatEye: new Vector3(),
    seatTheta: 0,
    seatFront: new Vector3(-1, 0, 0), // yatay, sahaya
    seatDir: new Vector3(-1, 0, 0), // taban bakış yönü (birim)
    seatAspect: -1,
    // girdi
    mouseX: 0,
    mouseY: 0,
    parX: 0,
    parY: 0,
    dragging: false,
    lookDrag: false,
    dragId: -1,
    lastX: 0,
    lastY: 0,
    dragAz: 0,
    dragEl: 0,
    zoom: 1, // overview tekerlek yakınlaştırması (R çarpanı)
    zoomT: 1,
    elAdd: 0, // iç/kuş bakışı görünümü ek yükseklik açısı (yumuşak)
    inMix: 0, // iç görünüm: kamera saha ortasında (0 dış yörünge, 1 saha merkezi)
    topMix: 0, // kuş bakışı: bakış ufuktan stadyum merkezine döner
    dragAzT: 0, // sürükleme hedefi (olaylar yazar); dragAz kare başına buna yumuşakça yaklaşır
    dragElT: 0,
    lastT: 0,
    velAz: 0,
    velEl: 0,
    lookTX: 0,
    lookTY: 0,
    lookBaseX: 0,
    lookBaseY: 0,
    lookYaw: 0,
    lookPitch: 0,
    // geçici
    tmp: new Vector3(),
    tmp2: new Vector3(),
    f: new Vector3(),
    r: new Vector3(),
    u: new Vector3(),
    dir: new Vector3(),
    up: new Vector3(),
    lastH: new Vector3(1, 0, 0),
    mat: new Matrix4(),
    qDesired: new Quaternion(),
  }
}
type State = ReturnType<typeof createState>

function fovFor(mode: Mode, aspect: number) {
  const k = portraitK(aspect)
  if (mode === 'seat') return MathUtils.lerp(58, 72, k)
  if (mode === 'seatmap') return MathUtils.lerp(38, 52, k)
  return MathUtils.lerp(40, 58, k)
}
const nearFor = (m: Mode) => (m === 'seat' ? 0.05 : m === 'seatmap' ? 0.3 : 0.6)

/** f'ten (birim) kamera sağ/üst eksenleri (dünya yukarısıyla). */
function basis(f: Vector3, r: Vector3, u: Vector3) {
  r.crossVectors(f, UP)
  if (r.lengthSq() < 1e-8) r.set(1, 0, 0)
  r.normalize()
  u.crossVectors(r, f)
}

/** Tüm noktalar NDC kutusunda mı? */
function fits(s: State, pos: Vector3, tanV: number, tanH: number, pts: Vector3[], xMax: number, yMin: number, yMax: number) {
  const { f, r, u, tmp2 } = s
  for (let i = 0; i < pts.length; i++) {
    tmp2.subVectors(pts[i], pos)
    const z = tmp2.dot(f)
    if (z < 1) return false
    const x = tmp2.dot(r) / (z * tanH)
    const y = tmp2.dot(u) / (z * tanV)
    if (x > xMax || x < -xMax || y < yMin || y > yMax) return false
  }
  return true
}

/** Overview çerçevesi: R mesafesinde (az, el) yörüngesi; ufuk sabit. s.f/r/u ve outPos'u yazar. (Modül kapsamı: closure yok) */
function ovFrame(s: State, R: number, az: number, el: number, lookDown: number, outPos: Vector3) {
  el = Math.min(el, 86 * DEG)
  const ce = Math.cos(el)
  outPos.set(Math.cos(az) * ce * R, Math.sin(el) * R, Math.sin(az) * ce * R).add(ORBIT_CENTER)
  // normalde ufuk sabit; kuş bakışında bakış yörünge merkezine (pitch = el)
  const pitch = MathUtils.lerp(lookDown + Math.atan(outPos.y / OV.horizonDist), el, s.topMix)
  const cp = Math.cos(pitch)
  s.f.set(-Math.cos(az) * cp, -Math.sin(pitch), -Math.sin(az) * cp)
  basis(s.f, s.r, s.u)
}

/**
 * Overview: ufuk sabit, stadyum kutuya sığan en küçük mesafe. 16 adımlı çözüm yalnız aspect / taban az-el
 * (sürükleme dahil) değişince çalışır; idle nefes / parallax çözülen R üstüne bindirilir.
 */
function overviewPose(s: State, aspect: number, azBase: number, elBase: number, az: number, el: number, rMul: number, outPos: Vector3, outTarget: Vector3) {
  const k = portraitK(aspect)
  const tanV = Math.tan((fovFor('overview', aspect) * DEG) / 2)
  const hz = MathUtils.lerp(OV.horizonDesk, OV.horizonPort, k)
  const lookDown = Math.atan(hz * tanV)
  const c = s.ovCache
  const Q = 1 * DEG
  azBase = Math.round(azBase / Q) * Q
  elBase = Math.round(elBase / Q) * Q
  const resized = c.aspect !== aspect || c.fov !== tanV
  if (resized || Math.abs(c.az - azBase) > 1e-5 || Math.abs(c.el - elBase) > 1e-5 || Math.abs(c.tm - s.topMix) > 0.01) {
    const tanH = tanV * aspect
    const bx = MathUtils.lerp(OV.boxX, OV.boxXPort, k)
    const bb = MathUtils.lerp(OV.boxBottom, OV.boxBottomPort, k)
    let lo = OV.minR
    let hi = OV.maxR
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2
      ovFrame(s, mid, azBase, elBase, lookDown, outPos)
      if (fits(s, outPos, tanV, tanH, HULL, bx, bb, MathUtils.lerp(hz - OV.topGap, 0.82, s.topMix))) hi = mid
      else lo = mid
    }
    c.aspect = aspect
    c.fov = tanV
    c.az = azBase
    c.el = elBase
    c.tm = s.topMix
    c.R = hi
    if (resized || c.Rs < 0) c.Rs = hi
  }
  c.Rs += (c.R - c.Rs) * 0.06
  const R = c.Rs * rMul
  ovFrame(s, R, az, el, lookDown, outPos)
  outTarget.copy(s.f).multiplyScalar(R).add(outPos)
}

/** Modun canlı (idle hareketli) pozunu yazar. Allocation yok. */
function livePose(s: State, mode: Mode, aspect: number, outPos: Vector3, outTarget: Vector3) {
  const amp = s.reduced ? 0 : 1
  const t = s.time
  if (mode === 'overview') {
    const k = portraitK(aspect)
    const baseAz = Math.atan2(WORLD.bosphorusDir[1], WORLD.bosphorusDir[0]) + OVERVIEW_AZ_OFFSET
    const azB = baseAz + s.dragAz
    const elB = MathUtils.lerp(OV.elevDesk, OV.elevPort, k) + s.dragEl + s.elAdd
    const az = azB + amp * Math.sin(t * 0.09) * 3 * DEG + s.parX * 2.5 * DEG
    const el = elB + amp * Math.sin(t * 0.13 + 1.3) * 0.8 * DEG + s.parY * 1.5 * DEG
    const rMul = (s.inMix > 0.999 ? 1 : s.zoom) * (1 + amp * Math.sin(t * 0.21) * 0.006)
    overviewPose(s, aspect, azB, elB, az, el, rMul, outPos, outTarget)
    if (s.inMix > 0.001) {
      // saha ortası: yörünge kamerasının baktığı yöne bak; sürükleme = 360° bakınma, tekerlek = göz yüksekliği
      const m = smoothstep01(s.inMix)
      const yaw = az + Math.PI
      const pitch = (4 * DEG + s.dragEl * 1.4) * 1
      const cp = Math.cos(pitch)
      const h = MathUtils.lerp(4, 16, MathUtils.clamp((s.zoom - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN), 0, 1))
      _cPos.set(0, h, 0)
      _cTgt.set(Math.cos(yaw) * cp, Math.sin(pitch), Math.sin(yaw) * cp).multiplyScalar(60).add(_cPos)
      outPos.lerp(_cPos, m)
      outTarget.lerp(_cTgt, m)
    }
    return
  }
  if (mode === 'seatmap') {
    if (Math.abs(s.smAspect - aspect) > 1e-3) seatmapPose(s, aspect)
    outTarget.copy(s.smTarget)
    outPos.copy(s.smPos)
    outPos.x += amp * (Math.sin(t * 0.5) * 0.3 + s.parX * 0.7)
    outPos.z += amp * (Math.cos(t * 0.37) * 0.3 - s.parY * 0.7)
    outPos.y += amp * Math.sin(t * 0.6) * 0.2
    return
  }
  // seat: taban yöne yaw/pitch ofseti + nefes
  if (Math.abs(s.seatAspect - aspect) > 1e-3) seatPitch(s, aspect)
  const d = s.seatDir
  const yaw = Math.atan2(d.x, d.z) + s.lookYaw
  const pitch = MathUtils.clamp(Math.asin(MathUtils.clamp(d.y, -1, 1)) + s.lookPitch, -80 * DEG, 80 * DEG)
  const cp = Math.cos(pitch)
  outPos.copy(s.seatEye)
  outPos.y += amp * Math.sin(t * 1.1) * 0.01
  outTarget.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp).multiplyScalar(40).add(outPos)
}

function cacheBlock(s: State) {
  const id = useStore.getState().selectedBlockId
  if (!id) return
  const b = getBlock(id)
  if (!b) return
  s.blockId = id
  const a = getBlockAnchor(id)
  s.blockCenter.copy(a.center)
  s.blockOutward.set(a.outward.x, 0, a.outward.z)
  if (s.blockOutward.lengthSq() < 1e-6) s.blockOutward.set(1, 0, 0)
  s.blockOutward.normalize()
  s.blockTheta = (b.angleStart + b.angleEnd) / 2
  const t = TIERS[b.tier]
  const ths = [b.angleStart, s.blockTheta, b.angleEnd]
  for (let i = 0; i < 3; i++) {
    profilePt(ths[i], rowD(t, 1) - 0.2, rowY(t, 1) + 0.3, s.blockPts[i * 2])
    profilePt(ths[i], rowD(t, b.rows) + t.depth, rowY(t, b.rows) + 1.0, s.blockPts[i * 2 + 1])
  }
  s.smAspect = -1
}

/** Seatmap: bloğu saha tarafından ~62° eğimle, ekran kutusunu dolduracak mesafeden gösterir. */
function seatmapPose(s: State, aspect: number) {
  s.smAspect = aspect
  const k = portraitK(aspect)
  const tanV = Math.tan((fovFor('seatmap', aspect) * DEG) / 2)
  const tanH = tanV * aspect
  const yc = MathUtils.lerp(0.04, 0.34, k) // blok merkezinin NDC y'si (dikeyde üst yarı)
  const xMax = MathUtils.lerp(0.8, 0.92, k)
  const yMin = MathUtils.lerp(-0.78, -0.02, k)
  const yMax = MathUtils.lerp(0.84, 0.76, k)
  const back = s.tmp.copy(s.blockOutward).multiplyScalar(-Math.cos(SM_ELEV))
  back.y = Math.sin(SM_ELEV)
  // f0 = -back; görüş ofseti: bakışı aşağı eğ → blok ekranda yukarı
  s.f.copy(back).negate()
  basis(s.f, s.r, s.u)
  const dl = Math.atan(yc * tanV)
  s.f.multiplyScalar(Math.cos(dl)).addScaledVector(s.u, -Math.sin(dl)).normalize()
  basis(s.f, s.r, s.u)
  let lo = 6
  let hi = 260
  const pos = s.smPos
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2
    pos.copy(back).multiplyScalar(mid).add(s.blockCenter)
    if (fits(s, pos, tanV, tanH, s.blockPts, xMax, yMin, yMax)) hi = mid
    else lo = mid
  }
  pos.copy(back).multiplyScalar(hi).add(s.blockCenter)
  s.smTarget.copy(s.f).multiplyScalar(hi).add(pos)
  // profil d'si (güvenli koridor için)
  profilePt(s.blockTheta, 0, 0, s.tmp2)
  s.smD = (pos.x - s.tmp2.x) * s.blockOutward.x + (pos.z - s.tmp2.z) * s.blockOutward.z
}

function cacheSeat(s: State, aspect: number) {
  const ref = useStore.getState().selectedSeat
  if (!ref) return
  const b = getBlock(ref.blockId)
  const t = getSeatTransform(ref)
  s.seatEye.copy(t.position)
  s.seatEye.y += SEAT_EYE_H
  s.seatTheta = b ? b.angleStart + ((b.angleEnd - b.angleStart) * (ref.seat - 0.5)) / b.seatsPerRow : Math.atan2(-t.position.z, t.position.x)
  // yatay bakış: koltuk yönü ile saha merkezine yön yarı yarıya
  const f = s.tmp.set(t.facing.x, 0, t.facing.z)
  if (f.lengthSq() < 1e-6) f.set(-s.seatEye.x, 0, -s.seatEye.z)
  f.normalize()
  const c = s.tmp2.set(-s.seatEye.x, 0, -s.seatEye.z)
  if (c.lengthSq() < 1e-6) c.copy(f)
  c.normalize()
  s.seatFront.copy(f).multiplyScalar(0.5).addScaledVector(c, 0.5).normalize()
  s.seatAspect = -1
  seatPitch(s, aspect)
}

/** Eğim: ön sıra korkuluğu kadrajın altında (NDC ~-0.72), saha merkezi civarı ufka yakın. */
function seatPitch(s: State, aspect: number) {
  s.seatAspect = aspect
  const ref = useStore.getState().selectedSeat
  const b = ref ? getBlock(ref.blockId) : undefined
  const tier = TIERS[b?.tier ?? 'lower']
  const e = s.seatEye
  profilePt(s.seatTheta, tier.d0 - 0.1, tier.y0 + 1.0, s.tmp)
  const railDist = Math.max(0.3, Math.hypot(e.x - s.tmp.x, e.z - s.tmp.z))
  const a = Math.atan2(e.y - s.tmp.y, railDist)
  const cDep = Math.atan2(e.y, Math.max(1, Math.hypot(e.x, e.z)))
  const tanV = Math.tan((fovFor('seat', aspect) * DEG) / 2)
  const p = MathUtils.clamp(a - Math.atan(0.72 * tanV), 0.45 * cDep, 1.05 * cDep)
  s.seatDir.copy(s.seatFront).multiplyScalar(Math.cos(p))
  s.seatDir.y = -Math.sin(p)
  s.seatDir.normalize()
}

function snapTo(s: State, camera: PerspectiveCamera, mode: Mode) {
  const aspect = camera.aspect || 1
  if (mode !== 'overview') cacheBlock(s)
  if (mode === 'seat') cacheSeat(s, aspect)
  s.mode = s.toMode = s.fromMode = mode
  livePose(s, mode, aspect, s.pos, s.target)
  s.fov = fovFor(mode, aspect)
  camera.position.copy(s.pos)
  s.snapOrient = true
  s.introDone = true
}

function runTween(s: State, duration: number, onDone: () => void) {
  s.tween?.kill()
  s.progress = 0
  const d = s.reduced ? duration * 0.45 : duration
  s.tween = gsap.to(s, {
    progress: 1,
    duration: d,
    ease: 'none', // eğriler useFrame'de ayrı ayrı uygulanır
    onComplete: () => {
      s.tween = null
      onDone()
    },
  })
}

function setCurve(curve: CatmullRomCurve3, n: number) {
  const pts = curve.points
  pts.length = n
  // çakışık noktalar arc-length'i bozmasın
  for (let i = 1; i < n; i++) if (pts[i].distanceToSquared(pts[i - 1]) < 1e-4) pts[i].y += 0.05 * i
  curve.updateArcLengths()
}
function ensurePts(curve: CatmullRomCurve3, n: number) {
  while (curve.points.length < n) curve.points.push(new Vector3())
}

/** Intro: Boğaz suyunun alçak üstünden (karşı kıyı yanda) kıyıya yükselip stadyumun yanından süzülerek overview'a. */
function startIntro(s: State, camera: PerspectiveCamera) {
  const aspect = camera.aspect || 1
  s.tween?.kill()
  s.tween = null
  const it = s.intro
  it.active = true
  it.pending = 2 // sahne ilk kez çizildikten sonra 2 kare bekle (shader derleme takılması uçuşu yemesin)
  it.clock = 0
  it.skipping = false
  it.skipClock = 0
  it.dur = s.reduced ? DUR.intro * 0.45 : DUR.intro
  s.ep = 0
  s.introDone = false
  s.mode = s.fromMode = 'overview'
  s.toMode = 'overview'
  livePose(s, 'overview', aspect, s.snapEnd, s.endTargetSnap)
  const bx = WORLD.bosphorusDir[0]
  const bz = WORLD.bosphorusDir[1]
  const px = -bz // Boğaz boyunca yön (kıyıya paralel)
  const pz = bx
  ensurePts(s.curve, 5)
  const P = s.curve.points
  // Boğaz Köprüsü (Ortaköy) overview bakışının ~85° solunda (-p yönü): uçuş +p tarafından başlar, köprüye bakarak
  // su üstünden (≥70 m) ilerler, kıyıya yaklaşırken stadyuma döner, çatının yanından süzülür.
  P[0].set(bx * 760 + px * 430, 72, bz * 760 + pz * 430)
  P[1].set(bx * 620 + px * 180, 76, bz * 620 + pz * 180)
  P[2].set(bx * 430 + px * 20, 96, bz * 430 + pz * 20) // kıyıya yaklaşırken yükseliş (kıyı binalarının üstünde)
  P[3].set(bx * 70 - px * 125, 125, bz * 70 - pz * 125) // çatının yanından süzülüş
  P[4].copy(s.snapEnd)
  setCurve(s.curve, 5)
  s.startFov = fovFor('overview', aspect) + 10
  s.fov = s.startFov
  s.pos.copy(P[0])
  introBridge(s.target)
  camera.position.copy(P[0])
  s.snapOrient = true
  useStore.getState().setTransitioning(true)
}

/** Boğaz Köprüsü yaklaşık konumu: stadyumdan Boğaz boyunca ~2.8 km (overview bakışının ~85° solu), tabliye kotu */
function introBridge(out: Vector3) {
  const bx = WORLD.bosphorusDir[0]
  const bz = WORLD.bosphorusDir[1]
  return out.set(bx * 250 + bz * 2800, 55, bz * 250 - bx * 2800)
}

function skipIntro(s: State) {
  const it = s.intro
  if (!it.active || it.skipping) return
  it.skipping = true
  it.pending = 0
  it.skipClock = 0
  it.skipEp0 = s.ep
}

function finishIntro(s: State) {
  s.intro.active = false
  s.mode = 'overview'
  s.introDone = true
  const st = useStore.getState()
  st.setTransitioning(false)
  if (st.phase === 'intro') st.setPhase('overview')
}

function startTransition(s: State, camera: PerspectiveCamera, to: Phase) {
  const aspect = camera.aspect || 1
  const fromMode: Mode | null = s.tween || s.intro.active ? null : s.mode
  if (s.intro.active) {
    s.intro.active = false
    s.introDone = true
  }
  const toMode = modeOf(to)
  s.dragging = s.lookDrag = false
  s.velAz = s.velEl = 0

  if (toMode !== 'overview') cacheBlock(s)
  if (toMode === 'seatmap') seatmapPose(s, aspect)
  if (toMode === 'seat') {
    cacheSeat(s, aspect)
    s.lookTX = s.lookTY = s.lookYaw = s.lookPitch = 0
    s.lookBaseX = s.lookBaseY = 0
  }
  if (toMode === 'overview') s.velAz = s.velEl = 0
  s.fromMode = fromMode ?? s.mode
  s.toMode = toMode
  livePose(s, toMode, aspect, s.snapEnd, s.endTargetSnap)

  // yönelim başlangıcı / varışı
  s.tmp.subVectors(s.target, s.pos).normalize()
  s.yaw0 = Math.atan2(s.tmp.x, s.tmp.z)
  s.pitch0 = Math.asin(MathUtils.clamp(s.tmp.y, -1, 1))
  s.tmp.subVectors(s.endTargetSnap, s.snapEnd).normalize()
  s.yaw1Snap = Math.atan2(s.tmp.x, s.tmp.z)
  s.yawDelta0 = wrap(s.yaw1Snap - s.yaw0)
  s.pitchDip = 0

  s.startFov = s.fov
  const P0 = s.pos
  const E = s.snapEnd
  ensurePts(s.curve, 6)
  const pts = s.curve.points
  let n = 3
  let dur = DUR.generic
  s.fovBump = 0
  s.kind = 'generic'
  const thB = s.blockTheta
  const rTopB = roofTop(thB)

  if (toMode === 'seatmap' && fromMode === 'overview') {
    // dalış: bloğun önündeki çatı açıklığının üstüne gel, oradan bloğa in
    s.kind = 'toSeatmap'
    pts[0].copy(P0)
    profilePt(thB, -10, Math.max(E.y + 18, rTopB + 22), pts[1])
    pts[2].copy(E)
    dur = DUR.toSeatmap
    s.fovBump = 14
  } else if (toMode === 'overview' && fromMode === 'seatmap') {
    // önce saha üstüne yüksel (çatı açıklığından çık), sonra geniş plana
    s.kind = 'toOverview'
    pts[0].copy(P0)
    profilePt(thB, -14, Math.max(P0.y, rTopB) + 26, pts[1])
    // açıklıktan sonra kordun ortasında ek nokta: Catmull-Rom'un yana taşmasını (savrulma) azaltır
    pts[2].lerpVectors(pts[1], E, 0.45)
    pts[2].y = Math.max(pts[2].y, pts[1].y + 4)
    pts[3].copy(E)
    n = 4
    dur = DUR.toOverview
    s.fovBump = 10
  } else if (toMode === 'seat' && fromMode === 'seatmap') {
    // açıklıktan saha kenarına in, çatı altında sıraların üstünden koltuğa (arkaya doğru) yerleş
    s.kind = 'toSeat'
    n = seatCorridor(s, P0, E, pts, false)
    dur = DUR.toSeat
    s.fovBump = 8
    s.pitchDip = 14 * DEG
  } else if (toMode === 'seatmap' && fromMode === 'seat') {
    s.kind = 'fromSeat'
    n = seatCorridor(s, P0, E, pts, true)
    dur = DUR.seatToSeatmap
    s.fovBump = 6
    s.pitchDip = 14 * DEG
  } else {
    // beklenmeyen kombinasyon: çatının üstünden güvenli kavis
    pts[0].copy(P0)
    pts[1].lerpVectors(P0, E, 0.5)
    pts[1].y = Math.max(pts[1].y + P0.distanceTo(E) * 0.12, rTopB + 12)
    pts[2].copy(E)
    dur = MathUtils.clamp(P0.distanceTo(E) / 180, 0.9, DUR.generic + 0.3)
    s.fovBump = 6
  }
  setCurve(s.curve, n)

  useStore.getState().setTransitioning(true)
  runTween(s, dur, () => {
    s.mode = toMode
    s.fromMode = toMode
    useStore.getState().setTransitioning(false)
  })
}

/**
 * Seatmap ⇄ koltuk güvenli koridoru (kase profiline göre):
 *  T (seatmap) → [D: açıklık üstü, çatının üstünde — T çatı izdüşümündeyse] → C: saha kenarı, çatı iç kenarının
 *  altında → B: koltuğun 2 m önü, 0.5 m üstü (ön sıraların üstünde) → göz.
 */
function seatCorridor(s: State, P0: Vector3, E: Vector3, pts: Vector3[], reverse: boolean) {
  const T = reverse ? E : P0
  const eye = s.seatEye
  const thS = s.seatTheta
  const list: Vector3[] = []
  list.push(pts[0].copy(T))
  let i = 1
  if (s.smD > -1) list.push(profilePt(s.blockTheta, -8, roofTop(s.blockTheta) + 8, pts[i++]))
  const yC = Math.min(roofUnder(thS) - 3, Math.max(eye.y + 3.5, 7))
  list.push(profilePt(thS, -6, yC, pts[i++]))
  const B = pts[i++].copy(eye).addScaledVector(s.seatFront, 2)
  B.y += 0.5
  list.push(B)
  list.push(pts[i++].copy(reverse ? P0 : E))
  const n = list.length
  if (reverse) {
    // ters sıra: göz → B → C → [D] → T  (kopyalarla, aynı Vector3 havuzu içinde)
    for (let a = 0, b = n - 1; a < b; a++, b--) {
      s.tmp.copy(pts[a])
      pts[a].copy(pts[b])
      pts[b].copy(s.tmp)
    }
  }
  return n
}
