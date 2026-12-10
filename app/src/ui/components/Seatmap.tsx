import { getBlock } from '../../data/blocks'
import { useStore } from '../../store'
import { tl } from './format'

export function SeatmapPanels() {
  const back = useStore((s) => s.back)
  const blockId = useStore((s) => s.selectedBlockId)
  const hs = useStore((s) => s.hoveredSeat)
  const b = blockId ? getBlock(blockId) : undefined
  return (
    <>
      <div className="seatmap-tl">
        <button className="btn ghost" onClick={back}>← Geri</button>
        <section className="card blockinfo">
          <span className="mono dim">Blok</span>
          <div className="bignum sm">{blockId ?? '—'}</div>
          <div className="bc-name">{b?.standName ?? 'Tribün'}</div>
          <div className="mono dim">
            {b ? `${b.tier === 'lower' ? 'Alt kat' : 'Üst kat'} · ${tl(b.price)} · Görüş ${b.viewScore.toFixed(1)}` : ''}
          </div>
        </section>
      </div>
      <div className="seatmap-bc" aria-live="polite">
        <div className="seat-hover mono">
          {hs ? <>Sıra {hs.row} · Koltuk {hs.seat}{b ? ` · ${tl(b.price)}` : ''}</> : <span className="dim">Bir koltuk seçin</span>}
        </div>
        <ul className="seat-legend mono">
          <li><i className="sw avail" />Müsait</li>
          <li><i className="sw sold" />Dolu</li>
          <li><i className="sw sel" />Seçili</li>
        </ul>
      </div>
    </>
  )
}
