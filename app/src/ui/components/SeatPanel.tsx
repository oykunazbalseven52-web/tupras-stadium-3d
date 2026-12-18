import { useDesktop } from '../useDesktop'
import { BLOCKS, getBlock } from '../../data/blocks'
import { useState } from 'react'
import { TicketSheet } from './TicketSheet'
import { seatViewLabel, adjacentSeats, audienceLabel } from './seatDetails'
import { WORLD } from '../../config/world'
import { useStore } from '../../store'
import { getSeatInfo } from '../../scene/stadium/api'
import { seatsText, tl } from './format'
import { useDb } from '../../db'
import { ValidationError, ticketTotal, type Ticket } from '../../data/repo'
import { Modal } from './Modal'

export function SeatPanel() {
  const desktop = useDesktop()
  const [count, setCount] = useState(1)
  const [step, setStep] = useState<'idle' | 'form'>('idle')
  const [saved, setSaved] = useState<{ ticket: Ticket; updated: boolean } | null>(null)
  const [holder, setHolder] = useState('')
  const [holderError, setHolderError] = useState('')
  const seat = useStore(s => s.selectedSeat)
  const match = useDb(s => s.matches.find(m => m.id === s.activeMatchId))
  const editing = useDb(s => s.tickets.find(t => t.id === s.editingTicketId))
  // bu koltuk aktif maçta kullanıcının bir biletine aitse (Biletlerim → Koltuğa git)
  const owned = useDb(s => seat ? s.tickets.find(t => t.matchId === s.activeMatchId && t.blockId === seat.blockId && t.row === seat.row && t.seats.includes(seat.seat) && t.id !== s.editingTicketId) : undefined)
  useDb(s => s.reserved)
  const info = seat ? getSeatInfo(seat) : undefined
  const viewLabel = seat ? seatViewLabel(seat) : ''
  const b = seat ? getBlock(seat.blockId) : undefined
  const party = editing && !owned ? editing.seats.length : count
  const group = b && seat && !owned ? adjacentSeats(b, seat, party) : []
  const total = b && seat && match ? ticketTotal(match, b.id, seat.row, group.length) : 0
  const save = (h: string) => {
    if (!b || !seat || !match || !group.length) return
    const db = useDb.getState()
    try {
      if (editing) {
        const t = db.editTicket(editing.id, { matchId: match.id, blockId: b.id, row: seat.row, seats: group.map(g => g.seat) })
        setSaved({ ticket: t, updated: true })
      } else {
        const t = db.addTicket({ matchId: match.id, blockId: b.id, row: seat.row, seats: group.map(g => g.seat), holder: h })
        setSaved({ ticket: t, updated: false })
      }
      setStep('idle')
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err
      if (err.fields.holder) setHolderError(err.fields.holder)
      else { setStep('idle'); useStore.getState().notify(err.message) }
    }
  }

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
        {owned ? <p className="mono owned-note" role="status">Bu koltuk biletinizde: {owned.id} · {seatsText(owned)} · {owned.holder}</p>
        : editing ? <p className="mono owned-note" role="status">Koltuk değiştirme: {editing.id} ({editing.seats.length} kişi) bu koltuktan başlayarak taşınacak</p>
        : <label className="party-size mono">Kişi sayısı <select value={count} onChange={e => setCount(Number(e.target.value))}>{[1,2,3,4].map(n => <option key={n} value={n}>{n}</option>)}</select></label>}
        {!owned && !match && <p role="alert" className="seat-warning">Fikstürde maç yok. Üst bardan bir maç ekleyin.</p>}
        {!owned && !group.length && <p role="alert" className="seat-warning">Bu koltuktan başlayarak {party} kişilik yan yana müsait yer bulunamadı. {editing ? 'Başka koltuk seçin.' : 'Kişi sayısını azaltın veya başka koltuk seçin.'}</p>}
      </div>
      <div className="sp-price"><span className="mono dim total-label">{owned ? 'BİLET TUTARI' : `TOPLAM · ${group.length} kişi`}</span>{owned ? tl(owned.total) : group.length ? tl(total) : '—'}</div>
      <div className="sp-actions">{owned
        ? <button className="btn primary" onClick={() => useStore.getState().setPanel('tickets')}>Biletlerim</button>
        : editing
          ? <><button className="btn ghost" onClick={() => useDb.getState().setEditingTicket(null)}>Vazgeç</button><button className="btn primary" disabled={!group.length || !match} onClick={() => save(editing.holder)}>Koltukları güncelle</button></>
          : <button className="btn primary" disabled={!group.length || !match} onClick={() => { setHolderError(''); setStep('form') }}>Bileti Al</button>}</div>
    </section>
    {step === 'form' && b && seat && match && <Modal title="Bilet bilgileri" onClose={() => setStep('idle')} className="confirm" labelId="buy-title">
      <form className="crud-form" noValidate onSubmit={e => { e.preventDefault(); save(holder) }}>
        <p className="wide mono dim">{b.standName} · Blok {b.id} · {seatsLabel} · {tl(total)}</p>
        <label className="field wide"><span className="mono dim">Bilet sahibi adı soyadı</span>
          <input autoFocus value={holder} onChange={e => { setHolder(e.target.value); setHolderError('') }} maxLength={60} name="holder" aria-invalid={!!holderError} placeholder="ör. Ayşe Yılmaz"/>
          {holderError && <span className="field-error" role="alert">{holderError}</span>}</label>
        <div className="form-actions wide"><button type="button" className="btn ghost" onClick={() => setStep('idle')}>Vazgeç</button><button type="submit" className="btn primary">Bileti kaydet</button></div>
      </form>
    </Modal>}
    {saved && <TicketSheet ticket={saved.ticket} match={useDb.getState().matches.find(m => m.id === saved.ticket.matchId)} updated={saved.updated} onClose={() => setSaved(null)}/>}
  </>
}
