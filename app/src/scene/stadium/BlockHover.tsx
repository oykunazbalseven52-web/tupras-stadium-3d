import { useEffect, useMemo } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { BLOCKS, BLOCK_INDEX } from '../../data/blocks'
import { useStore } from '../../store'
import { GB, rp } from './build'
import { TIERS, rowD, rowY } from './layout'
import { overlayMaterial } from './materials'

/** Her blok için koltukların üstünden geçen eğik yüzey: hem raycast hacmi hem vurgu kaplaması (tek mesh). */
function buildOverlay() {
  const gb = new GB()
  const COLS = 12
  BLOCKS.forEach((b, bi) => {
    const t = TIERS[b.tier]
    const dF = rowD(t, 1) - 0.05
    const yF = rowY(t, 1) + 0.95
    const dB = rowD(t, b.rows) + t.depth
    const yB = rowY(t, b.rows) + 0.95 + t.rise
    const inset = (b.angleEnd - b.angleStart) * 0.004
    const base = gb.count
    for (let j = 0; j <= COLS; j++) {
      const u = j / COLS
      const th = b.angleStart + inset + (b.angleEnd - b.angleStart - 2 * inset) * u
      const f = rp(th, dF, yF)
      const k = rp(th, dB, yB)
      gb.v(f[0], f[1], f[2], [1, 1, 1], u, 0, bi)
      gb.v(k[0], k[1], k[2], [1, 1, 1], u, 1, bi)
    }
    for (let j = 0; j < COLS; j++) {
      const a = base + j * 2
      gb.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
  })
  return gb.build(false, 'aBlock')
}

export function BlockHover() {
  const geo = useMemo(buildOverlay, [])
  const mat = useMemo(overlayMaterial, [])
  const phase = useStore((s) => s.phase)
  const active = phase === 'overview'
  const aBlock = geo.getAttribute('aBlock')

  useFrame((_, dt) => {
    const s = useStore.getState()
    const u = mat.uniforms
    u.uTime.value += dt
    u.uHover.value = s.phase === 'overview' && s.hoveredBlockId ? (BLOCK_INDEX.get(s.hoveredBlockId) ?? -1) : -1
    u.uSel.value = s.phase === 'seatmap' && s.selectedBlockId ? (BLOCK_INDEX.get(s.selectedBlockId) ?? -1) : -1
  })

  useEffect(() => {
    if (!active) document.body.style.cursor = ''
  }, [active])

  const blockAt = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const f = e.face
    if (!f) return null
    return BLOCKS[Math.round(aBlock.getX(f.a))] ?? null
  }
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    const b = blockAt(e)
    const st = useStore.getState()
    document.body.style.cursor = b ? 'pointer' : ''
    if ((b?.id ?? null) !== st.hoveredBlockId) st.hoverBlock(b ? b.id : null)
  }
  const onOut = () => {
    document.body.style.cursor = ''
    useStore.getState().hoverBlock(null)
  }
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return
    e.stopPropagation()
    const b = blockAt(e)
    if (!b) return
    document.body.style.cursor = ''
    useStore.getState().selectBlock(b.id)
  }

  return (
    <mesh
      geometry={geo}
      material={mat}
      renderOrder={10}
      onPointerMove={active ? onMove : undefined}
      onPointerOut={active ? onOut : undefined}
      onClick={active ? onClick : undefined}
    />
  )
}
