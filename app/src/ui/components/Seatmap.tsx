import { useDesktop } from '../useDesktop'
import { useEffect, useRef } from 'react'
import { getBlock } from '../../data/blocks'
import { isSeatSold, seatPrice } from '../../data/seats'
import { isSeatReserved, useDb, useMultiplier, withMultiplier } from '../../db'
import type { SeatRef } from '../../data/types'

const seatStatus = (s: SeatRef) => isSeatReserved(s) ? 'Biletinizde' : isSeatSold(s) ? 'Satılmış' : 'Müsait'
import { useStore } from '../../store'
import { tl } from './format'

export function SeatmapPanels() {
  const desktop = useDesktop()
  const blockId = useStore(s => s.selectedBlockId)
  const hs = useStore(s => s.hoveredSeat)
  const b = blockId ? getBlock(blockId) : undefined
  const phase = useStore(s => s.phase)
  const transitioning = useStore(s => s.transitioning)
  const tooltip = useRef<HTMLDivElement>(null)
  const mult = useMultiplier()
  useDb(s => s.reserved)
  const editing = useDb(s => s.editingTicketId)
  useEffect(() => {
    if (phase !== 'seatmap' || transitioning || !hs) return
    let frame = 0
    let x = 0, y = 0
    const move = (e: PointerEvent) => {
      x = e.clientX; y = e.clientY
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (!tooltip.current) return
        tooltip.current.style.left = `${Math.max(8, Math.min(x+16, window.innerWidth-275))}px`
        tooltip.current.style.top = `${Math.max(8, Math.min(y+18, window.innerHeight-90))}px`
        tooltip.current.style.visibility = 'visible'
      })
    }
    window.addEventListener('pointermove', move, {passive:true})
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(frame) }
  }, [phase, transitioning, !!hs])
  return <>
    <div className="seatmap-tl">
      <button className="btn ghost" onClick={() => useStore.getState().back()}>← Bloklara dön · Esc</button>
      <details open={desktop || undefined} className="card blockinfo"><summary>Blok {blockId} · {b?.standName}</summary><p className="mono">{b ? `${b.tier === 'lower' ? 'Alt kat' : 'Üst kat'} · ${tl(withMultiplier(b.price,mult))}’den başlayan · Görüş ${b.viewScore}` : ''}</p></details>
    </div>
    <div className="seatmap-bc">
      <div className="seat-keyboard card" data-focus-panel tabIndex={0} role="group" aria-label="Koltuk seçimi. Oklarla gezin, Enter ile seçin." onKeyDown={e => {
        if (!b || useStore.getState().transitioning) return
        if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter'].includes(e.key)) return
        e.preventDefault(); if (tooltip.current) tooltip.current.style.visibility = 'hidden'
        const current = hs?.blockId === b.id ? hs : {blockId:b.id,row:1,seat:1}
        if (e.key === 'Enter') { if (isSeatReserved(current)) useStore.getState().notify('Bu koltuk zaten biletinizde'); else if (isSeatSold(current)) useStore.getState().notify('Bu koltuk dolu'); else useStore.getState().selectSeat(current); return }
        useStore.getState().hoverSeat({...current, row:Math.max(1,Math.min(b.rows,current.row + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0))),seat:Math.max(1,Math.min(b.seatsPerRow,current.seat + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0)))})
      }}>
        <span className="mono keyboard-seat-detail" aria-live="polite">{hs && b ? `Sıra ${hs.row} · Koltuk ${hs.seat} · ${tl(withMultiplier(seatPrice(b.price,hs.row,b.rows),mult))} · ${seatStatus(hs)}` : 'Ok tuşlarıyla gezin · Enter ile seçin'}</span><span className="mono keyboard-seat-hint">Ok tuşlarıyla gezin · Enter ile seçin</span>
      </div>
      <ul className="seat-legend mono"><li><i className="sw avail"/>Müsait</li><li><i className="sw sold"/>Dolu</li><li><i className="sw sel"/>Seçili</li><li><i className="sw mine"/>Biletiniz</li></ul>
      {editing && <p className="card mono edit-banner" role="status">Koltuk değiştirme: {editing} için yeni koltuk seçin <button className="btn ghost small" onClick={() => useDb.getState().setEditingTicket(null)}>Vazgeç</button></p>}
    </div>
    {hs && b && <div ref={tooltip} className={'seat-tooltip mono' + (seatStatus(hs) !== 'Müsait' ? ' is-sold' : '')} style={{visibility:'hidden'}}>Sıra {hs.row} · Koltuk {hs.seat}<br/>{tl(withMultiplier(seatPrice(b.price,hs.row,b.rows),mult))} · {seatStatus(hs)}</div>}
  </>
}
