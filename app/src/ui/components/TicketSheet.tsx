import { useEffect, useRef } from 'react'
import { getBlock } from '../../data/blocks'
import { formatMatchDate, matchTitle, type Match, type Ticket } from '../../data/repo'
import { useStore } from '../../store'
import { seatsText, tl } from './format'

export function TicketSheet({ticket, match, updated, onClose}: {ticket: Ticket; match?: Match; updated?: boolean; onClose: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const block = getBlock(ticket.blockId)
  const code = `${ticket.id}:${ticket.blockId}:${ticket.row}:${ticket.seats.join(',')}`
  let hash = 2166136261
  for (const char of code) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  const cells = []
  for (let y=0; y<25; y++) for (let x=0; x<25; x++) {
    const finder = [[0,0],[18,0],[0,18]].find(([a,b]) => x>=a && x<a+7 && y>=b && y<b+7)
    const filled = finder ? (() => { const dx=x-finder[0], dy=y-finder[1]; return dx===0 || dx===6 || dy===0 || dy===6 || (dx>=2 && dx<=4 && dy>=2 && dy<=4) })() : ((Math.imul(x+1, 73856093) ^ Math.imul(y+1,19349663) ^ hash) >>> ((x+y)%23)) % 2 === 0
    if (filled) cells.push(<rect key={`${x}-${y}`} x={x+2} y={y+2} width="1" height="1"/> )
  }
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="ticket-sheet" aria-labelledby="ticket-title" onCancel={e => {e.preventDefault(); onClose()}} onKeyDown={e => e.stopPropagation()}>
    <h2 id="ticket-title">{updated ? 'Biletiniz güncellendi' : 'Biletiniz kaydedildi'}</h2>
    <p className="mono dim">{ticket.id}</p>
    <p>{match ? `${matchTitle(match)} · ${match.competition}` : ''}<br/>{match ? formatMatchDate(match) : ''}</p>
    <svg viewBox="0 0 29 29" role="img" aria-label="Demo bilet deseni; geçerli QR kodu değildir"><rect width="29" height="29" fill="white"/><g fill="black">{cells}</g></svg>
    <p>{block?.standName} · Blok {ticket.blockId}</p><p>{seatsText(ticket)} · {ticket.holder}</p>
    <p className="sp-price"><span className="mono total-label">TOPLAM</span>{tl(ticket.total)}</p>
    <p className="mono">Demo — gerçek satış yok · Biletlerim'den düzenleyebilir veya iptal edebilirsiniz</p>
    <div className="form-actions center">
      <button className="btn ghost" onClick={() => { onClose(); useStore.getState().setPanel('tickets') }}>Biletlerim</button>
      <button autoFocus className="btn primary" onClick={onClose}>Kapat</button>
    </div>
  </dialog>
}
