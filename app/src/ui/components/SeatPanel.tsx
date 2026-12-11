import { useDesktop } from '../useDesktop'
import { BLOCKS, getBlock } from '../../data/blocks'
import { useState } from 'react'
import { TicketSheet } from './TicketSheet'
import { seatViewLabel, adjacentSeats, audienceLabel } from './seatDetails'
import { seatPrice } from '../../data/seats'
import { WORLD } from '../../config/world'
import { useStore } from '../../store'
import { getSeatInfo } from '../../scene/stadium/api'
import { tl } from './format'

export function SeatPanel() {
  const desktop = useDesktop()
  const [count, setCount] = useState(1)
  const [confirmed, setConfirmed] = useState(false)
  const seat = useStore(s => s.selectedSeat)
  const info = seat ? getSeatInfo(seat) : undefined
  const viewLabel = seat ? seatViewLabel(seat) : ''
  const b = seat ? getBlock(seat.blockId) : undefined
  const group = b && seat ? adjacentSeats(b, seat, count) : []
  const total = b && seat ? group.length * seatPrice(b.price, seat.row, b.rows) : 0
  const seatsLabel = group.length ? `Sıra ${seat?.row} · Koltuk ${group[0].seat}${group.length > 1 ? `–${group[group.length - 1].seat}` : ''}` : ''
  const [dx,dz] = WORLD.bosphorusDir
  const polar = (a:number,rx:number,ry:number) => [100+Math.cos(a)*rx,65-Math.sin(a)*ry]
  const angle = b && seat ? b.angleStart+(b.angleEnd-b.angleStart)*(seat.seat-.5)/b.seatsPerRow : 0
  const fraction = b && seat ? (seat.row-.5)/b.rows : .5
  const dot = polar(angle,b?.tier === 'upper' ? 72+fraction*12 : 57+fraction*13,b?.tier === 'upper' ? 40+fraction*8 : 29+fraction*8)
  return <>
    <button className="btn ghost seat-back" data-focus-panel onClick={() => useStore.getState().back()}>← Koltuk haritası · Esc</button>
    <details open={desktop || undefined} className="card seat-location"><summary className="mono">Konum · {viewLabel}</summary><div className="location-content">
      <svg viewBox="0 0 200 155" role="img" aria-label={`Blok ${seat?.blockId}, Boğaz yönüne göre konum`}>
        <ellipse cx="100" cy="65" rx="88" ry="51" fill="none" stroke="#777"/>
        {BLOCKS.map(block => {
          const upper = block.tier === 'upper'
          const start = polar(block.angleStart,upper ? 80 : 65,upper ? 45 : 35)
          const end = polar(block.angleEnd,upper ? 80 : 65,upper ? 45 : 35)
          return <path key={block.id} d={`M ${start[0]} ${start[1]} A ${upper ? 80 : 65} ${upper ? 45 : 35} 0 0 0 ${end[0]} ${end[1]}`} fill="none" stroke={block.id === b?.id ? '#fff' : '#555'} strokeWidth={block.id === b?.id ? 9 : 5}/>
        })}
        <rect x="61" y="43" width="78" height="44" fill="none" stroke="#aaa"/><path d="M100 43v44" stroke="#777"/>
        <circle cx={dot[0]} cy={dot[1]} r="3" fill="#fff" stroke="#05070a"/>
        <path d={`M100 126 l${dx*24} ${dz*12}`} stroke="#fff"/>
        <text x="100" y="151" textAnchor="middle" fill="#eee" fontSize="11">BOĞAZ</text>
      </svg><div className="mono">{b?.standName} · {viewLabel}</div>
    </div></details>
    <section className="card seatpanel" aria-label="Seçili koltuk">
      <div className="sp-info"><span className="mono dim">Bu koltuktan görünüm</span>
        <h2 className="sp-title">{seat ? `Blok ${seat.blockId} · ${seatsLabel || `Sıra ${seat.row} · Koltuk ${seat.seat}`}` : '—'}</h2>
        {info && <div className="seat-facts mono dim">
          <span>Sahaya {Math.round(info.distanceToPitch)} m</span>
          <span>Saha üstünden {Math.round(info.heightAboveField + 0.78)} m</span>
          <span className="roof-badge">{info.underRoof ? 'Çatı altında' : 'Açık tribün'}</span>
          <span>{viewLabel}</span>
        </div>}
        {b && seat && <p className="mono dim">{audienceLabel(b, seat)}</p>}
        {seat && seat.row <= 2 && <p className="seat-warning mono">Ön sıra: korkuluk alt görüşü kısmen kesebilir</p>}
        <label className="party-size mono">Kişi sayısı <select value={count} onChange={e => setCount(Number(e.target.value))}>{[1,2,3,4].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
        {!group.length && <p role="alert" className="seat-warning">Bu koltuktan başlayarak {count} kişilik yan yana müsait yer bulunamadı. Kişi sayısını azaltın veya başka koltuk seçin.</p>}
      </div>
      <div className="sp-price"><span className="mono dim total-label">TOPLAM · {group.length} kişi</span>{group.length ? tl(total) : '—'}</div>
      <div className="sp-actions"><button className="btn primary" disabled={!group.length} onClick={() => setConfirmed(true)}>Bileti Al</button></div>
    </section>
    {confirmed && b && seat && <TicketSheet block={b} seatsLabel={seatsLabel} total={total} onClose={() => setConfirmed(false)}/>}
  </>
}
