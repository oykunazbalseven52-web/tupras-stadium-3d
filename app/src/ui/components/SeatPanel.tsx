import { useEffect, useRef, useState } from 'react'
import { getBlock } from '../../data/blocks'
import { useStore } from '../../store'
import { tl } from './format'

export function SeatPanel() {
  const back = useStore((s) => s.back)
  const seat = useStore((s) => s.selectedSeat)
  const [toast, setToast] = useState(false)
  const t = useRef<number>(0)
  useEffect(() => () => window.clearTimeout(t.current), [])
  const b = seat ? getBlock(seat.blockId) : undefined
  const buy = () => {
    setToast(true)
    window.clearTimeout(t.current)
    t.current = window.setTimeout(() => setToast(false), 3200)
  }
  return (
    <>
      <section className="card seatpanel" aria-label="Seçili koltuk">
        <div className="sp-info">
          <span className="mono dim">Bu koltuktan görünüm</span>
          <h2 className="sp-title">
            {seat ? `Blok ${seat.blockId} · Sıra ${seat.row} · Koltuk ${seat.seat}` : '—'}
          </h2>
          <div className="mono dim">{b ? `${b.standName} · ${b.tier === 'lower' ? 'Alt kat' : 'Üst kat'}` : ''}</div>
        </div>
        <div className="sp-price">{b ? tl(b.price) : '—'}</div>
        <div className="sp-actions">
          <button className="btn primary" onClick={buy}>Bileti Al</button>
          <button className="btn ghost" onClick={back}>Başka koltuk</button>
        </div>
      </section>
      <div className={'toast' + (toast ? ' on' : '')} role="status" aria-live="polite">
        {toast ? 'Demo — gerçek satış yok' : ''}
      </div>
    </>
  )
}
