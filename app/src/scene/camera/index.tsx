import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CatmullRomCurve3, MathUtils, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import gsap from 'gsap'
import { useStore, type Phase } from '../../store'
import { getBlockAnchor, getSeatTransform } from '../stadium/api'
import { WORLD } from '../../config/world'

/*
 * CameraDirector — sinematik kamera yönetmeni.
 * Mantık: her kare "taban poz" (pos + target + fov) hesaplanır.
 *  - Sabit modda (overview / seatmap / seat) taban poz canlıdır: idle nefes, parallax, sürükleme, bakınma.
 *  - Geçişte GSAP 0→1 ilerleme tweenler; pozisyon CatmullRom yolundan, hedef ayrı eğriyle,
 *    FOV önce açılıp sonra daralır. Varış pozu canlı olduğundan bitişte sıçrama olmaz
 *    (snapshot ile canlı varış farkı ilerleme oranında eklenir).
 *  - Yönelim: lookAt matrisinden hedef quaternion, kamera quaternion'u ona slerp (titremesiz).
 */

type Mode = 'overview' | 'seatmap' | 'seat'

const DEG = Math.PI / 180
const UP = new Vector3(0, 1, 0)

// --- Ayarlar ---------------------------------------------------------------
const OVERVIEW_TARGET = new Vector3(60, 8, 27) // Boğaz yönüne hafif kaydırılmış
const OVERVIEW_ELEV = 24 * DEG
/** overview yatay açısı = Boğaz yönü + bu ofset (Boğaz tarafından 3/4 bakış) */
const OVERVIEW_AZ_OFFSET = Math.PI + 0.18 // kara tarafından Boğaz'a bakış
const OVERVIEW_MIN_R = 270
const OVERVIEW_MAX_R = 1100
const FIT_HALF_WIDTH = 150 // stadyumun ekrana sığması gereken yarı genişlik (m)
const FIT_HALF_HEIGHT = 85 // 35° eğik bakışta izdüşüm yarı yükseklik (m)
const DRAG_AZ_LIMIT = 70 * DEG
const DRAG_EL_MIN = -15 * DEG
const DRAG_EL_MAX = 22 * DEG
const SEAT_EYE_H = 1.15
const SEAT_YAW_LIMIT = 60 * DEG
const SEAT_PITCH_LIMIT = 25 * DEG

const DUR = {
  intro: 3.5,
  toSeatmap: 1.6,
  toSeat: 1.8,
  seatToSeatmap: 1.5,
  toOverview: 1.6,
  generic: 1.4,
}

const easePos = gsap.parseEase('power3.inOut')
const easeTarget = gsap.parseEase('power2.inOut')
const easeIntro = gsap.parseEase('power2.inOut')

const modeOf = (p: Phase): Mode => (p === 'seat' ? 'seat' : p === 'seatmap' || p === 'block' ? 'seatmap' : 'overview')
const smooth = (k: number, dt: number) => 1 - Math.exp(-k * dt)

export function CameraDirector() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const gl = useThree((s) => s.gl)

  // Tüm durum tek ref'te: render tetiklemez, useFrame'de allocation yok.
  const st = useRef<ReturnType<typeof createState> | null>(null)
  if (!st.current) st.current = createState()

  useEffect(() => {
    const s = st.current!
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    s.reduced = reduced.matches
    const onRM = (e: MediaQueryListEvent) => (s.reduced = e.matches)
    reduced.addEventListener('change', onRM)

    const el = gl.domElement
    el.style.touchAction = 'none'

    const onMove = (e: PointerEvent) => {
      s.mouseX = (e.clientX / window.innerWidth) * 2 - 1
      s.mouseY = -((e.clientY / window.innerHeight) * 2 - 1)
      if (s.dragging && e.pointerId === s.dragId) {
        const dx = e.clientX - s.lastX
        const dy = e.clientY - s.lastY
        s.lastX = e.clientX
        s.lastY = e.clientY
        const k = 0.0045
        s.velAz = -dx * k * 60 // rad/sn ölçeğine yakın
        s.velEl = dy * k * 60
        s.dragAz = MathUtils.clamp(s.dragAz - dx * k, -DRAG_AZ_LIMIT, DRAG_AZ_LIMIT)
        s.dragEl = MathUtils.clamp(s.dragEl + dy * k * 0.6, DRAG_EL_MIN, DRAG_EL_MAX)
      }
    }
    const onDown = (e: PointerEvent) => {
      if (s.mode !== 'overview' || s.tween) return
      s.dragging = true
      s.dragId = e.pointerId
      s.lastX = e.clientX
      s.lastY = e.clientY
      s.velAz = s.velEl = 0
    }
    const onUp = (e: PointerEvent) => {
      if (e.pointerId === s.dragId) s.dragging = false
    }
    window.addEventListener('pointermove', onMove)
    el.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)

    // Faz dinleyicisi
    const unsub = useStore.subscribe((state, prev) => {
      if (state.phase === prev.phase) return
      if (prev.phase === 'intro' && state.phase === 'overview' && s.introDone) return
      startTransition(s, camera, prev.phase, state.phase)
    })

    // İlk faz
    const phase0 = useStore.getState().phase
    if (phase0 === 'intro') startIntro(s, camera)
    else snapTo(s, camera, modeOf(phase0))

    return () => {
      unsub()
      s.tween?.kill()
      s.tween = null
      reduced.removeEventListener('change', onRM)
      window.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [camera, gl])

  useFrame((_, rawDt) => {
    const s = st.current!
    const dt = Math.min(rawDt, 0.05)
    s.time += dt
    const aspect = camera.aspect || 1

    // Girdi yumuşatma
    const pk = smooth(3, dt)
    s.parX += (s.mouseX - s.parX) * pk
    s.parY += (s.mouseY - s.parY) * pk
    if (!s.dragging) {
      // eylemsizlik
      s.dragAz = MathUtils.clamp(s.dragAz + s.velAz * dt, -DRAG_AZ_LIMIT, DRAG_AZ_LIMIT)
      s.dragEl = MathUtils.clamp(s.dragEl + s.velEl * dt * 0.6, DRAG_EL_MIN, DRAG_EL_MAX)
      const damp = Math.exp(-4 * dt)
      s.velAz *= damp
      s.velEl *= damp
    }
    if (s.mode === 'seat' && !s.tween) {
      const lk = smooth(4, dt)
      s.lookYaw += (-s.mouseX * SEAT_YAW_LIMIT - s.lookYaw) * lk
      s.lookPitch += (s.mouseY * SEAT_PITCH_LIMIT - s.lookPitch) * lk
    }

    // Canlı poz (aktif mod veya geçişin varış modu)
    livePose(s, s.tween ? s.toMode : s.mode, aspect, s.livePos, s.liveTarget)
    const liveFov = fovFor(s.tween ? s.toMode : s.mode, aspect)

    if (s.tween) {
      const p = s.progress
      const ep = s.isIntro ? easeIntro(p) : easePos(p)
      const et = easeTarget(Math.min(1, p * 1.12))
      s.curve.getPointAt(ep, s.pos)
      // canlı varış düzeltmesi
      s.tmp.subVectors(s.livePos, s.snapEnd).multiplyScalar(ep)
      s.pos.add(s.tmp)
      s.target.lerpVectors(s.startTarget, s.endTargetSnap, et)
      s.tmp.subVectors(s.liveTarget, s.endTargetSnap).multiplyScalar(et)
      s.target.add(s.tmp)
      const bump = s.reduced ? 0 : s.fovBump * Math.sin(Math.PI * ep) * (1 - ep * 0.35)
      s.fov = MathUtils.lerp(s.startFov, liveFov, ep) + bump
    } else {
      s.pos.copy(s.livePos)
      s.target.copy(s.liveTarget)
      s.fov += (liveFov - s.fov) * smooth(5, dt)
    }

    camera.position.copy(s.pos)
    if (Math.abs(camera.fov - s.fov) > 1e-3) {
      camera.fov = s.fov
      camera.updateProjectionMatrix()
    }

    // Yönelim: up vektörü dik bakışta bloğun iç yönüne kayar (tepeden bakışta dejenerasyon yok)
    s.dir.subVectors(s.target, s.pos).normalize()
    const v = MathUtils.smoothstep(-s.dir.y, 0.75, 0.97)
    s.up.copy(UP).multiplyScalar(1 - v).addScaledVector(s.inward, v).normalize()
    s.mat.lookAt(s.pos, s.target, s.up)
    s.qDesired.setFromRotationMatrix(s.mat)
    camera.quaternion.slerp(s.qDesired, smooth(s.tween ? 22 : 14, dt))
  })

  return null
}

// ---------------------------------------------------------------------------

function createState() {
  const curve = new CatmullRomCurve3(
    [new Vector3(), new Vector3(1, 0, 0), new Vector3(2, 0, 0)],
    false,
    'centripetal',
  )
  return {
    mode: 'overview' as Mode,
    toMode: 'overview' as Mode,
    tween: null as gsap.core.Tween | null,
    progress: 0,
    isIntro: false,
    introDone: false,
    reduced: false,
    time: 0,
    // poz
    pos: new Vector3(),
    target: new Vector3().copy(OVERVIEW_TARGET),
    fov: 35,
    startTarget: new Vector3(),
    startFov: 35,
    fovBump: 0,
    snapEnd: new Vector3(),
    endTargetSnap: new Vector3(),
    livePos: new Vector3(),
    liveTarget: new Vector3(),
    curve,
    // blok / koltuk önbelleği
    blockCenter: new Vector3(),
    blockTop: new Vector3(0, 120, 0),
    blockOutward: new Vector3(1, 0, 0),
    inward: new Vector3(-1, 0, 0),
    seatEye: new Vector3(),
    seatDir: new Vector3(-1, 0, 0), // taban bakış yönü (birim)
    // girdi
    mouseX: 0,
    mouseY: 0,
    parX: 0,
    parY: 0,
    dragging: false,
    dragId: -1,
    lastX: 0,
    lastY: 0,
    dragAz: 0,
    dragEl: 0,
    velAz: 0,
    velEl: 0,
    lookYaw: 0,
    lookPitch: 0,
    // geçici
    tmp: new Vector3(),
    tmp2: new Vector3(),
    dir: new Vector3(),
    up: new Vector3(),
    mat: new Matrix4(),
    qDesired: new Quaternion(),
  }
}
type State = ReturnType<typeof createState>

function fovFor(mode: Mode, aspect: number) {
  const portrait = MathUtils.clamp((1.2 - aspect) / 0.6, 0, 1) // 0 yatay, 1 dikey
  if (mode === 'seat') return MathUtils.lerp(58, 72, portrait)
  return MathUtils.lerp(35, 55, portrait)
}

function overviewDistance(aspect: number) {
  const fov = fovFor('overview', aspect)
  const tanV = Math.tan((fov * DEG) / 2)
  const tanH = tanV * aspect
  return MathUtils.clamp(Math.max(OVERVIEW_MIN_R, FIT_HALF_WIDTH / tanH, FIT_HALF_HEIGHT / tanV), OVERVIEW_MIN_R, OVERVIEW_MAX_R)
}

/** Modun canlı (idle hareketli) pozunu yazar. Allocation yok. */
function livePose(s: State, mode: Mode, aspect: number, outPos: Vector3, outTarget: Vector3) {
  const amp = s.reduced ? 0.3 : 1
  const t = s.time
  if (mode === 'overview') {
    const baseAz = Math.atan2(WORLD.bosphorusDir[1], WORLD.bosphorusDir[0]) + OVERVIEW_AZ_OFFSET
    const az = baseAz + s.dragAz + amp * Math.sin(t * 0.09) * 4 * DEG + s.parX * 3 * DEG
    const el = OVERVIEW_ELEV + s.dragEl + amp * Math.sin(t * 0.13 + 1.3) * 1.2 * DEG + s.parY * 2 * DEG
    const r = overviewDistance(aspect) * (1 + amp * Math.sin(t * 0.21) * 0.008)
    const ce = Math.cos(el)
    outTarget.copy(OVERVIEW_TARGET)
    outPos.set(Math.cos(az) * ce * r, Math.sin(el) * r, Math.sin(az) * ce * r).add(outTarget)
    return
  }
  if (mode === 'seatmap') {
    outTarget.copy(s.blockCenter)
    outPos.copy(s.blockTop)
    outPos.x += amp * (Math.sin(t * 0.5) * 0.35 + s.parX * 0.8)
    outPos.z += amp * (Math.cos(t * 0.37) * 0.35 - s.parY * 0.8)
    outPos.y += amp * Math.sin(t * 0.6) * 0.25
    return
  }
  // seat: taban yöne yaw/pitch ofseti + nefes
  const d = s.seatDir
  const yaw = Math.atan2(d.x, d.z) + s.lookYaw
  const pitch = MathUtils.clamp(Math.asin(MathUtils.clamp(d.y, -1, 1)) + s.lookPitch, -80 * DEG, 80 * DEG)
  const cp = Math.cos(pitch)
  outPos.copy(s.seatEye)
  outPos.y += amp * Math.sin(t * 1.1) * 0.012
  outTarget.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp).multiplyScalar(40).add(outPos)
}

function cacheBlock(s: State) {
  const id = useStore.getState().selectedBlockId
  if (!id) return
  const a = getBlockAnchor(id)
  s.blockCenter.copy(a.center)
  s.blockTop.copy(a.topViewPos)
  s.blockOutward.set(a.outward.x, 0, a.outward.z)
  if (s.blockOutward.lengthSq() < 1e-6) s.blockOutward.set(1, 0, 0)
  s.blockOutward.normalize()
  s.inward.copy(s.blockOutward).negate()
}

function cacheSeat(s: State) {
  const ref = useStore.getState().selectedSeat
  if (!ref) return
  const t = getSeatTransform(ref)
  s.seatEye.copy(t.position)
  s.seatEye.y += SEAT_EYE_H
  // facing (yatay) ile saha merkezine yön karışımı, hafif aşağı (saha merkezine eğim * 0.75)
  const f = s.tmp.set(t.facing.x, 0, t.facing.z)
  if (f.lengthSq() < 1e-6) f.set(-s.seatEye.x, 0, -s.seatEye.z)
  f.normalize()
  const c = s.tmp2.set(-s.seatEye.x, 0, -s.seatEye.z)
  const horiz = Math.max(c.length(), 1)
  c.normalize()
  f.multiplyScalar(0.65).addScaledVector(c, 0.35).normalize()
  const down = Math.atan2(s.seatEye.y, horiz) * 0.75
  s.seatDir.copy(f).multiplyScalar(Math.cos(down))
  s.seatDir.y = -Math.sin(down)
  s.seatDir.normalize()
}

function snapTo(s: State, camera: PerspectiveCamera, mode: Mode) {
  if (mode !== 'overview') cacheBlock(s)
  if (mode === 'seat') cacheSeat(s)
  s.mode = s.toMode = mode
  livePose(s, mode, camera.aspect || 1, s.pos, s.target)
  s.fov = fovFor(mode, camera.aspect || 1)
  camera.position.copy(s.pos)
  camera.lookAt(s.target)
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
      s.isIntro = false
      onDone()
    },
  })
}

function startIntro(s: State, camera: PerspectiveCamera) {
  const aspect = camera.aspect || 1
  s.isIntro = true
  s.introDone = false
  s.toMode = 'overview'
  livePose(s, 'overview', aspect, s.snapEnd, s.endTargetSnap)
  // Boğaz üzerinden, yüksekten başla
  const bx = WORLD.bosphorusDir[0]
  const bz = WORLD.bosphorusDir[1]
  const p0 = s.curve.points[0].set(bx * 1500, 520, bz * 1500)
  // hafif yana kayan, alçalan ara nokta
  const m = s.curve.points[1]
  m.lerpVectors(p0, s.snapEnd, 0.55)
  m.y = Math.max(s.snapEnd.y + 60, m.y)
  m.x += -bz * 120
  m.z += bx * 120
  s.curve.points[2].copy(s.snapEnd)
  s.curve.points.length = 3
  s.curve.updateArcLengths()
  s.startTarget.set(bx * 250, 0, bz * 250)
  s.startFov = fovFor('overview', aspect) + 8
  s.fovBump = 0
  s.pos.copy(p0)
  s.target.copy(s.startTarget)
  s.fov = s.startFov
  camera.position.copy(p0)
  camera.lookAt(s.startTarget)
  useStore.getState().setTransitioning(true)
  runTween(s, DUR.intro, () => {
    s.mode = 'overview'
    s.introDone = true
    const st = useStore.getState()
    st.setTransitioning(false)
    if (st.phase === 'intro') st.setPhase('overview')
  })
}

function startTransition(s: State, camera: PerspectiveCamera, from: Phase, to: Phase) {
  const aspect = camera.aspect || 1
  const fromMode = s.tween ? null : modeOf(from) // geçiş ortasıysa "serbest" başlangıç
  const toMode = modeOf(to)
  s.isIntro = false
  s.introDone = true
  s.dragging = false

  if (toMode !== 'overview') cacheBlock(s)
  if (toMode === 'seat') {
    cacheSeat(s)
    s.lookYaw = s.lookPitch = 0
  }
  if (toMode === 'overview') {
    s.velAz = s.velEl = 0
  }
  s.toMode = toMode
  livePose(s, toMode, aspect, s.snapEnd, s.endTargetSnap)

  // Başlangıç = mevcut kamera durumu (kesintiye dayanıklı)
  s.startTarget.copy(s.target)
  s.startFov = s.fov
  const P0 = s.pos
  const E = s.snapEnd
  const pts = s.curve.points
  while (pts.length < 4) pts.push(new Vector3())
  let n = 3
  let dur = DUR.generic
  s.fovBump = 0

  if (toMode === 'seatmap' && fromMode === 'overview') {
    // dalış: bloğun dış-üstünden geçen tek kavis
    pts[0].copy(P0)
    pts[1].lerpVectors(P0, E, 0.5).addScaledVector(s.blockOutward, 40)
    pts[1].y = Math.max(E.y + 45, MathUtils.lerp(P0.y, E.y, 0.4))
    pts[2].copy(E)
    dur = DUR.toSeatmap
    s.fovBump = 16
  } else if (toMode === 'seat') {
    // koltuk sıralarının üstünden (arkadan) alçalarak iniş
    const back = s.tmp.set(-s.seatDir.x, 0, -s.seatDir.z).normalize()
    pts[0].copy(P0)
    pts[1].copy(s.seatEye).addScaledVector(back, 16)
    pts[1].y += 16
    pts[2].copy(s.seatEye).addScaledVector(back, 3.5)
    pts[2].y += 2.2
    pts[3].copy(E)
    n = 4
    dur = DUR.toSeat
    s.fovBump = 8
  } else if (toMode === 'seatmap' && fromMode === 'seat') {
    // ters: geriye-yukarı süzülüp tepeye
    const back = s.tmp.set(-s.seatDir.x, 0, -s.seatDir.z).normalize()
    pts[0].copy(P0)
    pts[1].copy(P0).addScaledVector(back, 4)
    pts[1].y += 4
    pts[2].copy(P0).addScaledVector(back, 14)
    pts[2].y += 20
    pts[3].copy(E)
    n = 4
    dur = DUR.seatToSeatmap
    s.fovBump = 6
  } else if (toMode === 'overview') {
    // ters dalış: bloğun dışına doğru yükselerek geniş plana
    pts[0].copy(P0)
    pts[1].lerpVectors(P0, E, 0.45).addScaledVector(s.blockOutward, 50)
    pts[1].y = Math.max(P0.y + 40, MathUtils.lerp(P0.y, E.y, 0.6))
    pts[2].copy(E)
    dur = DUR.toOverview
    s.fovBump = 12
  } else {
    // geçiş ortasında kesinti veya beklenmeyen kombinasyon: düz, yumuşak kavis
    pts[0].copy(P0)
    pts[1].lerpVectors(P0, E, 0.5)
    pts[1].y += P0.distanceTo(E) * 0.12
    pts[2].copy(E)
    dur = MathUtils.clamp(P0.distanceTo(E) / 180, 0.9, DUR.generic + 0.3)
    s.fovBump = 6
  }
  pts.length = n
  // çakışık noktalar arc-length'i bozmasın
  if (pts[0].distanceToSquared(pts[n - 1]) < 1e-4) pts[1].y += 0.5
  s.curve.updateArcLengths()

  useStore.getState().setTransitioning(true)
  runTween(s, dur, () => {
    s.mode = toMode
    useStore.getState().setTransitioning(false)
  })
}
