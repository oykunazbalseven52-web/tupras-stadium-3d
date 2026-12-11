import { useEffect, useState } from 'react'
import { getBlock } from '../../data/blocks'
import { isSeatSold, seatPrice } from '../../data/seats'
import { useStore } from '../../store'
import { tl } from './format'

export function SeatmapPanels() {
  const blockId = useStore(s => s.selectedBlockId)
  const hs = useStore(s => s.hoveredSeat)
  const b = blockId ? getBlock(blockId) : undefined
  const [point, setPoint] = useState<{x:number;y:number} | null>(null)
  useEffect(() => {
    const move = (e: PointerEvent) => setPoint({x:e.clientX, y:e.clientY})
    window.addEventListener('pointermove', move)
    return () => window.removeEventListener('pointermove', move)
  }, [])
  return <>
    <div className="seatmap-tl">
      <button className="btn ghost" onClick={() => useStore.getState().back()}>← Bloklara dön · Esc</button>
      <details className="card blockinfo"><summary>Blok {blockId} · {b?.standName}</summary><p className="mono">{b ? `${b.tier === 'lower' ? 'Alt kat' : 'Üst kat'} · ${tl(b.price)}’den başlayan · Görüş ${b.viewScore}` : ''}</p></details>
    </div>
    <div className="seatmap-bc">
      <div className="seat-keyboard card" data-focus-panel tabIndex={0} role="group" onFocus={() => { if (b && !useStore.getState().hoveredSeat) useStore.getState().hoverSeat({blockId:b.id,row:1,seat:1}) }} aria-label="Koltuk seçimi. Oklarla gezin, Enter ile seçin." onKeyDown={e => {
        if (!b || useStore.getState().transitioning) return
        if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter'].includes(e.key)) return
        e.preventDefault(); setPoint(null)
        const current = hs?.blockId === b.id ? hs : {blockId:b.id,row:1,seat:1}
        if (e.key === 'Enter') { if (isSeatSold(current)) useStore.getState().notify('Bu koltuk dolu'); else useStore.getState().selectSeat(current); return }
        useStore.getState().hoverSeat({...current, row:Math.max(1,Math.min(b.rows,current.row + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0))),seat:Math.max(1,Math.min(b.seatsPerRow,current.seat + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0)))})
      }}>
        <span className="mono" aria-live="polite">{hs && b ? `Sıra ${hs.row} · Koltuk ${hs.seat} · ${tl(seatPrice(b.price,hs.row,b.rows))} · ${isSeatSold(hs) ? 'Dolu' : 'Müsait'}` : 'Ok tuşlarıyla gezin · Enter ile seçin'}</span>
      </div>
      <ul className="seat-legend mono"><li><i className="sw avail"/>Müsait</li><li><i className="sw sold"/>Dolu</li><li><i className="sw sel"/>Seçili</li></ul>
    </div>
    {hs && b && point && <div className="seat-tooltip mono" style={{left:Math.max(8,Math.min(point.x+16,window.innerWidth-275)),top:Math.max(8,Math.min(point.y+18,window.innerHeight-80))}}>Sıra {hs.row} · Koltuk {hs.seat}<br/>{tl(seatPrice(b.price,hs.row,b.rows))} · {isSeatSold(hs) ? 'Dolu' : 'Müsait'}</div>}
  </>
}
